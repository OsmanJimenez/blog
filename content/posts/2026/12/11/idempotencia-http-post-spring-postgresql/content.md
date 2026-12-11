El cliente envía `POST /v1/reservations`. El servidor guarda la reserva y confirma la transacción, pero la conexión se corta antes de que el cliente reciba el `201 Created`. Para el cliente se parece mucho a un fallo anterior al guardado. Si reintenta sin ninguna forma de identificar la operación, puede reservar dos veces. Si no reintenta, tal vez abandone una reserva que nunca se creó. Un timeout dice que falta una respuesta; no dice qué pasó con la escritura.

La solución no es envolver el controlador en un bucle de reintentos. Es darle a la API una manera durable de distinguir **otro intento de la misma operación** de **una operación nueva**. Veamos cómo hacerlo en una API Java con Spring, transacciones JDBC y PostgreSQL.

## Define primero qué significa «el mismo intento»

El [RFC 9110, sección 9.2.2](https://www.rfc-editor.org/rfc/rfc9110.html#section-9.2.2) define la idempotencia de un método por su efecto previsto en el servidor al repetir una solicitud idéntica, no por obtener siempre el mismo código o cuerpo. Un `DELETE` puede devolver éxito la primera vez y `404` después, sin dejar de ser idempotente. `PUT` es idempotente por su semántica; `POST` no tiene esa garantía general. Un endpoint concreto puede ofrecerla bajo su propio contrato.

Para este ejemplo, la API crea reservas de puestos. El cliente genera una clave aleatoria, como un UUID, cuando el usuario confirma la operación. La guarda antes de enviar y la reutiliza tras un timeout, incluso si se reinicia el cliente. Un nuevo clic deliberado para otra reserva crea otra clave.

El servidor autentica y autoriza cada solicitud, incluso si solo va a devolver una respuesta guardada. Después valida la clave y la solicitud y consulta un espacio de claves definido por **cuenta autenticada, operación y clave**. El identificador de cuenta sale de la identidad autenticada, no de un campo que el cliente puede escribir en el JSON. Si la política del producto exige aislamiento por usuario dentro de una cuenta compartida, incluye ese usuario en el alcance o comprueba la autorización del recurso antes de devolver el resultado. Un UUID difícil de adivinar no reemplaza ese control.

Este es el contrato del laboratorio:

| Situación | Respuesta de este endpoint |
| --- | --- |
| Falta la clave o es inválida | `400`; no guarda resultado |
| Clave nueva y solicitud válida | Crea la reserva y devuelve `201` con `Location` |
| Misma clave e intención, resultado confirmado | Repite `201`, `Location` y el cuerpo guardado |
| Misma clave pero los datos válidos representan otra reserva | `422`; no altera el resultado previo |
| Otro intento sigue bloqueando la escritura y se agota la espera | `409` con código `request-in-progress`; el cliente puede reintentar con la misma clave |
| La fila vencida ya se purgó | El servidor ya no puede reconocerla; el cliente no debe reintentar vencida la ventana |

El [Internet-Draft de la IETF sobre Idempotency-Key, revisión 09](https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/09/) propone el campo y ofrece guía para escenarios como `409` y `422`. **Es un borrador, no un RFC.** El ejemplo usa la forma de cadena estructurada entre comillas que propone esa revisión, con un UUID como política adicional del endpoint. Si integras una API externa, sigue su contrato: algunos proveedores usan un valor sin esas comillas o gestionan los fallos de otra manera.

## Compara la intención, no el texto del JSON

La petición contiene `roomId`, `startsAt` y `seats`. Después de validar, convierto `roomId` a UUID, `startsAt` a un `Instant` y `seats` a entero. Para estos tres campos, una representación estable puede ser una cadena UTF-8 con líneas de formato fijo: versión `reservation:v1`, UUID canónico, instante ISO y número de puestos. Tomo SHA-256 de esa representación. En este contrato, el orden de propiedades y los espacios del JSON no cambian la intención; tampoco dos marcas de tiempo con distinto desplazamiento que apunten al mismo instante. Cambiar de sala, hora o número de puestos sí la cambia.

Si un valor omitido toma un valor predeterminado, aplica ese valor antes de calcular la huella. Si algún dato cambia la reserva, debe participar en la comparación aunque llegue en otra parte de la solicitud. No mezcles en ella encabezados de observabilidad, el token ni la hora de recepción del intento. Y no cambies la normalización de las peticiones de una misma versión durante su ventana de reintentos: despliega el cambio como una evolución de contrato o conserva el algoritmo anterior mientras existan claves pendientes. De otro modo, un despliegue puede convertir reintentos válidos en falsos `422`.

## La restricción que decide quién escribe

Crea una tabla local de idempotencia con una clave primaria compuesta:

```sql title="Esquema simplificado para PostgreSQL"
CREATE TABLE api_idempotency (
    account_id   uuid        NOT NULL,
    operation    text        NOT NULL,
    idem_key     uuid        NOT NULL,
    fingerprint  bytea       NOT NULL,
    status_code  smallint,
    location     text,
    payload      jsonb,
    expires_at   timestamptz,
    PRIMARY KEY (account_id, operation, idem_key)
);

CREATE INDEX api_idempotency_expiry
  ON api_idempotency (expires_at)
  WHERE expires_at IS NOT NULL;
```

Los campos de resultado quedan vacíos mientras se prepara la reserva. En el diseño que sigue, esa fila incompleta **no se confirma** por separado: solo se vuelve visible cuando la reserva y el resultado se han guardado juntos. La clave primaria decide entre solicitudes concurrentes aunque entren por instancias distintas del servidor. Un `ConcurrentHashMap` o un bloqueo en memoria puede coordinar un proceso; no decide entre dos servidores ni conserva el resultado tras un reinicio.

## Una sola transacción: ganar, ejecutar y guardar la respuesta

Usa un servicio Spring llamado desde el controlador a través del contenedor de dependencias. La transacción empieza en el servicio, no en cada método individual del repositorio. El ejemplo supone `JdbcTemplate`, un único datasource PostgreSQL y aislamiento `READ COMMITTED`. Si la reserva y la tabla de idempotencia apuntan a conexiones de bases diferentes, este límite transaccional no las hace atómicas.

Al principio del método, reclama la clave con una sola sentencia:

```sql title="Reclamar una clave"
INSERT INTO api_idempotency (account_id, operation, idem_key, fingerprint)
VALUES (?, 'reservation:create:v1', ?, ?)
ON CONFLICT (account_id, operation, idem_key) DO NOTHING
RETURNING idem_key;
```

El [comportamiento de INSERT y ON CONFLICT](https://www.postgresql.org/docs/16/sql-insert.html) hace que solo un intento pueda insertar la fila. No se usa `DO UPDATE` para sobreescribir la huella: el resultado de la primera solicitud válida no se debe cambiar según el último reintento que llegue.

```java title="Servicio Spring · pseudocódigo del flujo"
@Transactional(isolation = Isolation.READ_COMMITTED)
public Reply create(UUID account, UUID key, NormalizedReservation input) {
    byte[] hash = fingerprint(input);
    store.setLockTimeoutForClaim();
    boolean acquired = store.claim(account, key, hash);
    store.restoreNormalLockTimeout();

    if (!acquired) {
        StoredReply previous = store.lookup(account, key)
            .orElseThrow(KeyTransitionException::new);
        if (!Arrays.equals(previous.fingerprint(), hash)) {
            throw new IdempotencyMismatchException();
        }
        return previous.reply();
    }

    Reservation reservation = reservations.insert(account, input);
    Reply reply = Reply.created(
        "/v1/reservations/" + reservation.id(),
        ReservationView.from(reservation)
    );
    store.complete(account, key, reply);
    return reply;
}
```

El controlador convierte `Reply` a respuesta HTTP solo después de que la llamada al servicio regresa y Spring confirma la transacción. Este fragmento presupone un servicio público invocado desde otro bean; en el modo proxy usual, una llamada interna de un método de la clase a su propio método anotado no aplica el interceptor. La [documentación de Spring sobre `@Transactional`](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/annotations.html) también explica las reglas de rollback. Para fallos que deben revertir todo, propaga una excepción no comprobada o configura expresamente el rollback de una excepción comprobada. Capturar el error dentro del servicio y devolver un éxito rompe la premisa.

Que la primera sentencia no devuelva filas no significa que se pueda leer la respuesta dentro de esa misma sentencia. En [`READ COMMITTED` de PostgreSQL](https://www.postgresql.org/docs/16/transaction-iso.html), una inserción puede detectar un conflicto con una fila que no era visible en su propia instantánea. Ejecuta `lookup` como **otra sentencia**, de manera que use una instantánea nueva. Si la fila desapareció entre el conflicto y la consulta, por ejemplo por una purga, nunca ejecutes la reserva desde esa rama: devuelve un conflicto transitorio y aplica la ventana documentada antes de aceptar un nuevo intento.

En el ejemplo, `complete` guarda código, `Location`, JSON y vencimiento, verifica que actualizó exactamente una fila y falla si no fue así. Decide si prometes un resultado semánticamente igual o bytes idénticos. `jsonb` sirve para la primera promesa; no conserva el orden ni el formato exacto del JSON. Si un contrato exige el cuerpo idéntico, almacena los bytes y el tipo de contenido. No repitas encabezados que pertenecen a otra petición, como cookies, fecha de respuesta o identificadores de diagnóstico.

### Qué ocurre si llegan dos reintentos a la vez

Si el intento A insertó la clave, B puede esperar en el índice aunque aún no vea la fila. Si A confirma, B no consigue insertar y consulta el resultado. Si A revierte, B puede ganar la inserción; la reserva de A nunca quedó confirmada. Por eso la respuesta correcta no sale de comparar el orden de llegada al controlador ni de marcar la clave como usada en una transacción independiente antes de escribir la reserva.

Acota cuánto espera B. Para esta política, aplica un `lock_timeout` local a la transacción únicamente durante `claim`, y restáuralo tras una adquisición o conflicto normal. Si ese paso supera [`lock_timeout`](https://www.postgresql.org/docs/16/runtime-config-client.html#GUC-LOCK-TIMEOUT) con SQLSTATE `55P03`, propaga una excepción del servicio, permite que Spring revierta la transacción y tradúcela **fuera** de ella a `409 request-in-progress`. No traduzcas a ese código todos los errores de base de datos ni todos los `55P03` del método: un timeout durante la escritura de la reserva no identifica necesariamente una clave ocupada. Vigila además la saturación de conexiones; poner a cientos de reintentos a esperar en el pool es otra forma de provocar una caída.

Un fallo transitorio antes del commit no queda guardado en esta política. El cliente puede repetir con la misma clave. Si el commit sí ocurre pero se pierde la respuesta, un nuevo intento puede recuperarla. [Stripe API v1](https://docs.stripe.com/api/idempotent_requests), en cambio, puede repetir incluso un `500` ya guardado.

## Vencimiento: una ventana de reintentos, no una garantía eterna

Para una API de reservas del laboratorio, documenta una ventana mínima de 24 horas desde que el servidor guarda el resultado. Dentro de ella conserva la fila y no permitas que el mantenimiento la purgue antes de tiempo. Después de esa ventana, el cliente deja de reenviar automáticamente y consulta el estado por la vía que establezca el producto. Si el job de limpieza aún no ha eliminado la fila, puede seguir recibiendo la respuesta anterior; si ya la eliminó, una misma clave puede volver a parecer nueva. El reloj de la base, y no el de varios servidores web, es una referencia razonable para calcular el vencimiento y ejecutar la purga.

No conviertas el vencimiento en «elimina la fila y vuelve a ejecutar» dentro del controlador. Divide la limpieza en lotes pequeños, usa el índice de vencimiento, ajusta la retención a tus reintentos móviles, colas y procesos de conciliación, y mide cuánto crece la tabla. Limita cuántas claves nuevas puede generar una cuenta en cierto periodo: cada clave incorpora estado persistente. Para minimizar lo almacenado puedes guardar un recibo compacto e inmutable. Si reconstruyes la respuesta desde el estado actual, una reserva que cambió después del primer `201` ya no representará fielmente ese resultado original.

Si crear dos reservas para una misma referencia de compra sería incorrecto incluso meses después, no confíes en una clave HTTP de 24 horas. Usa una restricción durable para esa **regla de negocio**, como una referencia de orden única por cuenta, o expón un recurso con un identificador estable que permita reconciliar. El identificador de la operación HTTP evita repetir un intento; el identificador de dominio decide si dos intentos distintos están autorizados a crear dos entidades.

## Prueba el caso que un reintento secuencial no encuentra

La comprobación central no consiste en mandar dos solicitudes con `curl` y confiar en que llegaron simultáneamente. Usa dos conexiones independientes y una barrera controlada en el entorno de pruebas. La guía de [pruebas de integración de Spring Boot con PostgreSQL y Testcontainers](/posts/spring-boot-testcontainers-postgresql-service-connection/) muestra cómo levantar el motor para verificar una restricción real. Aquí lo necesitas además para comprobar el arbitraje del índice entre transacciones.

Esta es una prueba propuesta, no un resultado de ejecución:

1. Intercepta el flujo en una configuración de pruebas y pausa A tras reclamar la clave. Lanza B con datos iguales desde otra conexión. Antes de agotar la espera, libera A y deja que confirme. Comprueba que ambos resultados tienen el mismo identificador y la misma `Location`; cuenta **una** reserva y **una** fila de idempotencia.
2. Repite con A forzado a lanzar una excepción justo antes del commit. Libera la barrera. B debe poder ganar; verifica que no quedó la reserva de A ni una fila incompleta.
3. Mantén A pausado más allá del límite del claim. B debe obtener el `409` transitorio. Después de que A confirme, repite B con la misma clave y verifica que obtiene el resultado del primer intento. El `409` no puede haber sustituido al `201` guardado.
4. Envía la misma clave con otro número de puestos, y luego desde otra cuenta autorizada. El primer caso debe ser `422`; el segundo no es un reintento en este contrato. Asegúrate de que la respuesta de una cuenta no exponga el identificador de la otra.
5. Simula una pérdida de respuesta **después** del commit descartando la respuesta en el cliente de prueba. El nuevo intento debe recuperar la reserva existente. Para vencimiento, prepara una fila con fecha pasada y ejecuta la purga; no esperes 24 horas ni metas un `sleep` en la prueba.

No envuelvas toda la prueba en una transacción: ocultaría el commit que quieres observar. Las barreras necesitan un tiempo límite.

## Cuándo elegir algo más simple

Si el cliente conoce de antemano el identificador del recurso y la operación significa «deja este recurso en este estado», considera `PUT /v1/reservations/{id}`, con las precondiciones adecuadas si no quieres sobreescribir una reserva existente. Si ya existe una referencia de negocio única y estable, úsala para reconciliar la operación. En ambos casos evita una capa genérica de deduplicación si el propio dominio resuelve la identidad. En cambio, para un `POST` que asigna el ID en el servidor y cuyos fallos de red dejan al cliente sin referencia de resultado, una clave explícita es una buena herramienta.

Una caché con expiración acelera lecturas, pero no sustituye por sí sola a la transacción que guarda la reserva. Si llamas a un proveedor externo en medio del flujo, tampoco basta con la clave local: el proveedor puede aceptar la solicitud y fallar tu commit, o puedes confirmar tu base y perder el siguiente envío. Para esos casos considera persistir una orden pendiente en el mismo commit local y enviar después con una clave estable aceptada por el proveedor, más un proceso de conciliación. Si el proveedor no ofrece forma de deduplicar o consultar el resultado, no puedes deducir «exactamente una vez» de tus propios logs.

Empieza con una única pregunta: **si se pierde la respuesta a un intento que sí se confirmó, ¿dónde encontrará el siguiente intento evidencia durable de lo que pasó?** Para esta reserva, la respuesta es una fila protegida por unicidad y confirmada junto al cambio de negocio. Las pruebas deben demostrar qué ocurre cuando dos instancias intentan crearla a la vez.
