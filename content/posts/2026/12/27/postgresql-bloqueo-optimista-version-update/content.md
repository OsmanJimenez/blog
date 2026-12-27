Dos personas abren el mismo borrador, revisan sus textos y pulsan Guardar. Ambas reciben una respuesta exitosa. Cuando vuelven al documento, solo queda el cambio de la última persona. No falló el esquema, tampoco hubo una excepción en la base de datos. El problema fue que una edición sobrescribió otra sin comprobar qué versión estaba modificando.

En PostgreSQL puedes detectar ese conflicto con un `UPDATE` que incluya tanto el identificador como la versión que leyó el cliente. Si la modificación se realiza, incrementa la versión y devuelve la nueva fila mediante `RETURNING`. Si no afecta ninguna fila, no debes anunciar que guardaste correctamente.

```sql
UPDATE draft
SET title = $1,
    version = version + 1
WHERE id = $2 AND version = $3
RETURNING id, title, version;
```

La condición crítica y la escritura forman parte de la misma sentencia. No necesitas mantener una transacción abierta durante los minutos que alguien tarda en editar un formulario. Pero tampoco has conseguido eliminar los bloqueos internos de PostgreSQL: cuando dos actualizaciones coinciden, una todavía puede tener que esperar.

El laboratorio de esta guía ejecutó PostgreSQL 18.7 real con conexiones independientes y Node.js 24.24.0, utilizando el cliente `pg` 8.23.1. Las 27 comprobaciones automatizadas verificaron la sobrescritura original, la actualización condicional, una reversión, la ausencia de una fila, el incremento atómico y una alternativa pesimista. No se trata de un benchmark de latencia, ni de un sistema de edición colaborativa completo.

## El escenario: dos formularios y un título que desaparece

Utilizaremos una fila de borrador con campos deliberadamente sencillos. El contador nos permitirá después comprobar una operación que no requiere enviar desde el cliente el valor final.

```sql
CREATE TABLE draft (
    id integer PRIMARY KEY,
    title text NOT NULL,
    version integer NOT NULL DEFAULT 1 CHECK (version > 0),
    counter integer NOT NULL DEFAULT 0
);

INSERT INTO draft (id, title, version, counter)
VALUES (1, 'Initial', 1, 10);
```

Ambos editores parten del mismo estado anterior. Este patrón también aparece en descripciones de catálogo y preferencias de documentos.

La consulta solo usa el identificador. Incluso si incrementa un contador de versiones, no exige que la versión actual siga coincidiendo con la del borrador que se editó:

```sql
UPDATE draft
SET title = 'A revision', version = version + 1
WHERE id = 1
RETURNING title, version;
```

El segundo cliente ejecuta la misma estructura con su propio valor de título. El resultado reproducido fue el siguiente:

| Operación | Resultado |
| --- | --- |
| A lee el borrador | Initial, versión 1 |
| B lee el borrador | Initial, versión 1 |
| A guarda y confirma | A revision, versión 2 |
| B guarda sobre su copia anterior y confirma | B stale revision, versión 3 |
| Una tercera conexión consulta el título | B stale revision, versión 3 |

El incremento de versión registró que hubo dos escrituras, pero no protegió su contenido. El título de A dejó de ser el vigente y, como en este ejemplo no existe un historial separado, tampoco puede recuperarse a partir del contador.

Para PostgreSQL son dos cambios válidos de una fila. La intención de modificar solo el documento visto debe expresarse en la escritura.

## Comprobar la versión en la operación de escritura

Hay una implementación que parece razonable, pero deja una ventana de carrera: consultar la versión con `SELECT`, compararla en el servidor y ejecutar luego un `UPDATE` que únicamente filtra por ID. Entre la comparación y el cambio, otra transacción puede modificar la fila.

El control optimista evita esa separación. Tanto el identificador como la revisión que el usuario abrió forman parte del predicado de actualización.

```sql
UPDATE draft
SET title = 'A revision',
    version = version + 1
WHERE id = 1 AND version = 1
RETURNING title, version;
```

Si dos clientes parten de la revisión 1, solo el primero que confirma la modificación de la fila con esa revisión puede hacer que la transición a la revisión 2 quede persistida. Si la otra operación llega tarde, el predicado deja de ser cierto.

Esto es relevante incluso cuando las dos escrituras se solapan de verdad. En el aislamiento `READ COMMITTED`, que empleamos en la prueba, una actualización que encuentra una fila modificada por una transacción todavía abierta puede esperar su resolución. Después, si la primera confirma, PostgreSQL vuelve a aplicar las condiciones de la segunda sentencia sobre la versión actual de la fila para decidir si corresponde modificarla. Puedes contrastar ese comportamiento en la [documentación de aislamiento de PostgreSQL 18](https://www.postgresql.org/docs/18/transaction-iso.html).

El bloqueo optimista no significa que el motor escriba sin sincronizar. Significa que la aplicación no reserva la fila desde la lectura inicial hasta el momento de Guardar. El servidor detecta el conflicto cuando intenta escribir y el producto decide cómo resolverlo.

## Un laboratorio con dos conexiones y una observadora

En una base de datos de pruebas, conecta tres sesiones independientes A, B y C. No uses la base de producción y no ejecutes la demostración contra una tabla real. Puedes hacer la secuencia con dos clientes SQL y consultar el estado desde el tercero, o automatizarla mediante el cliente de tu lenguaje.

Reinicia los datos antes de cada escenario. Esta sentencia de preparación es exclusiva del laboratorio y elimina su contenido anterior.

```sql
TRUNCATE draft;
INSERT INTO draft VALUES (1, 'Initial', 1, 10);
```

Primero abre sendas transacciones en A y B, y lee sus revisiones.

```sql
-- Ejecutar en ambas conexiones
BEGIN ISOLATION LEVEL READ COMMITTED;
SELECT id, title, version FROM draft WHERE id = 1;
SELECT pg_backend_pid();
```

Ejecuta la primera actualización en A, pero no confirmes todavía.

```sql
-- Sesión A
UPDATE draft SET title = 'A revision',
                 version = version + 1
WHERE id = 1 AND version = 1
RETURNING title, version;
```

En B intenta guardar la otra revisión, siempre con la versión 1 que leyó al abrir el formulario.

```sql
-- Sesión B: esta sentencia espera mientras A retiene la fila
UPDATE draft SET title = 'B stale revision',
                 version = version + 1
WHERE id = 1 AND version = 1
RETURNING title, version;
```

Antes de confirmar A, C puede comprobar el bloqueo. Sustituye los identificadores del ejemplo por los devueltos en tu ejecución:

```sql
-- Sesión C (valores ilustrativos)
SELECT 12345 = ANY(pg_blocking_pids(12346)) AS waiting;
```

En este ejemplo 12345 representa A y 12346 representa B. La [función de información de sesiones](https://www.postgresql.org/docs/18/functions-info.html) permite observar qué procesos están impidiendo que otro consiga un bloqueo. Utilízala de forma acotada durante la prueba, no como un sondeo continuo de alta frecuencia en producción.

Confirma A. B debería finalizar su sentencia sin actualizar ninguna fila. Confirma también B y consulta desde C.

```sql
-- Sesión A
COMMIT;

-- Una vez resuelta la consulta de B, confirma B
COMMIT;

-- Sesión C
SELECT title, version, counter FROM draft WHERE id = 1;
```

La evidencia observada en el laboratorio fue concreta:

| Comprobación | Resultado |
| --- | --- |
| A y B parten de la revisión 1 | Ambas lecturas coinciden |
| A ejecuta el cambio sin confirmar | A revision, versión 2, aún sin confirmar |
| B intenta modificar la revisión 1 | C comprueba que B está bloqueado por A |
| A confirma | B termina con 0 filas afectadas y ninguna fila devuelta |
| C consulta el borrador | A revision, versión 2, contador 10 |

La comprobación mediante `pg_blocking_pids()` fue directa: no se dedujo el bloqueo de la duración de la consulta.

Se repitió con una diferencia: A ejecutó `ROLLBACK` en vez de `COMMIT`. Mientras la transacción estuvo abierta, B seguía esperando. Al revertirse A, B consiguió aplicar su edición y obtuvo la revisión 2. La modificación temporal de A no había invalidado de manera permanente la revisión 1.

Esto distingue la fila que se está intentando modificar de la fila cuya actualización queda finalmente confirmada. En especial, si el cambio condicional pertenece a una transacción más amplia, no devuelvas éxito al cliente antes de completar el `COMMIT`.

## Cero filas no es una excepción de PostgreSQL

El recuento de filas afectadas puede ser cero y la sentencia haber terminado normalmente. Así lo contempla el [contrato de UPDATE](https://www.postgresql.org/docs/18/sql-update.html). No esperes que el motor produzca una excepción personalizada de revisión desactualizada.

En Node.js, por ejemplo, el adaptador de persistencia puede devolver un resultado explícito. Esta función ilustra cómo traducir el resultado de la sentencia probada al contrato de un repositorio; no implementa un endpoint HTTP completo.

```js title="draft-repository.mjs"
export async function saveDraft(client, input) {
  const result = await client.query(
    `UPDATE draft
     SET title = $1, version = version + 1
     WHERE id = $2 AND version = $3
     RETURNING id, title, version`,
    [input.title, input.id, input.expectedVersion]
  );

  if (result.rowCount === 0) {
    return { kind: "not-applied" };
  }

  if (result.rowCount !== 1) {
    throw new Error("Unexpected number of updated rows");
  }

  return { kind: "updated", draft: result.rows[0] };
}
```

Consulta la [API de Result de node-postgres](https://node-postgres.com/apis/result) para distinguir `rowCount` del tamaño de `rows`: un `UPDATE` que no solicita filas de vuelta puede afectar una fila aunque el arreglo de resultados esté vacío. Aquí usamos deliberadamente `RETURNING` para obtener los datos actualizados por PostgreSQL.

Un resultado `not-applied` tampoco significa siempre «otra persona editó este documento». En el laboratorio eliminamos la fila y el siguiente intento condicional también devolvió cero. Con una condición adicional de propietario o reglas de acceso a nivel de fila, puede significar que el solicitante no tiene derecho a alcanzar esa fila. También puede haber disparadores que supriman modificaciones.

La capa de aplicación debe comunicar el resultado sin revelar información a quien no tenga permiso. Una lectura posterior para distinguir ausencia y conflicto no es una garantía permanente: otro actor puede modificar el documento.

En un modelo real, cada ruta que modifica los datos protegidos debe avanzar la versión, incluidos paneles administrativos, importadores y procesos en segundo plano. Si una de ellas modifica el título sin hacerlo, el cliente que recibió la revisión anterior puede seguir pasando la comprobación. Asegura también que una misma revisión no se reutilice para otro estado tras borrar y recrear una entidad; un identificador nuevo o una generación única previenen la confusión.

## Llevar el conflicto hasta la pantalla de edición

El contrato puede transportar la versión en JSON, o puedes modelar una precondición HTTP. Una posible secuencia, cuando se utiliza un identificador de representación fuerte que cambia con todas sus modificaciones relevantes, es:

```http
GET /drafts/1 HTTP/1.1
Host: example.org

HTTP/1.1 200 OK
ETag: "draft-1-v1"
Content-Type: application/json

{"id":1,"title":"Initial","version":1}
```

Al guardar, el cliente devuelve ese identificador mediante `If-Match`.

```http
PATCH /drafts/1 HTTP/1.1
Host: example.org
If-Match: "draft-1-v1"
Content-Type: application/json

{"title":"B stale revision"}
```

Si la revisión ya no corresponde a la representación actual, una respuesta `412 Precondition Failed` expresa que la precondición fue falsa. Si modelas el número de revisión como regla del negocio en el cuerpo de una petición, un `409 Conflict` puede representar un conflicto del estado de ese recurso. La elección no es intercambiable de manera automática: depende de si implementaste realmente la condición HTTP. Véanse [If-Match y las precondiciones de RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html#section-13.1.1).

No basta con generar un ETag a partir de la revisión del documento si otros datos de su representación cambian independientemente. Y `If-Match: *` comprueba la existencia del recurso, no la revisión exacta que abrió el usuario. Esta API es una propuesta de integración; el laboratorio ejecutó el SQL y no envió peticiones HTTP.

No descartes automáticamente la edición ante un conflicto. Conserva la copia, recupera los datos actuales y permite resolver sus diferencias. Envía la revisión que el usuario acaba de verificar junto con la nueva propuesta.

Un reintento ciego que obtenga el identificador actualizado y reenvíe el texto viejo vuelve a introducir el error que queríamos evitar. El laboratorio verificó que una edición basada conscientemente en la revisión 2 sí puede confirmar la transición a la 3. La base de datos no puede determinar si la combinación era apropiada; esa responsabilidad está fuera del adaptador SQL.

El [diseño de idempotencia HTTP en Spring](/posts/idempotencia-http-post-spring-postgresql/) resuelve otro problema: los duplicados de una acción al repetir una solicitud.

## Cuándo basta una actualización relativa

Ahora supongamos que A y B no necesitan reemplazar todo el título, sino sumar una unidad a un contador. Si el cliente lee 10 y después envía `SET counter = 11`, ambos clientes podrían producir el mismo resultado final. La intención es sumar dos unidades, no fijar el valor arbitrario 11.

Puedes expresar esa intención directamente en la consulta:

```sql
UPDATE draft
SET counter = counter + 1,
    version = version + 1
WHERE id = 1
RETURNING counter, version;
```

En la prueba con `READ COMMITTED`, A avanzó a 11 y B esperó al bloqueo de A. Después de la confirmación, B aplicó el incremento sobre el valor vigente y devolvió 12. El contador final contenía ambos incrementos. No se necesitó filtrar por la versión anterior para esta operación relativa, aunque sí avanzamos la versión para no dejar obsoletos otros editores sin señal.

Incluye en la sentencia las condiciones del incremento cuando sea posible. Si la decisión depende de varias filas, un predicado local puede ser insuficiente.

## Cuándo utilizar SELECT FOR UPDATE

La alternativa pesimista adquiere desde la lectura el bloqueo necesario para una transacción corta. Resulta apropiada cuando necesitas leer, tomar una decisión en el servidor y ejecutar varias operaciones dependientes de ese estado.

```sql
BEGIN ISOLATION LEVEL READ COMMITTED;

SELECT title, version
FROM draft
WHERE id = 1
FOR UPDATE;

-- Decidir el cambio a partir de lo que devolvió la consulta.
-- Aquí se ilustra una operación de negocio sobre el texto actual.
UPDATE draft
SET title = title || ' + B',
    version = version + 1
WHERE id = 1
RETURNING title, version;

COMMIT;
```

El laboratorio utilizó dos conexiones que solicitaron el bloqueo sobre la misma fila. C comprobó que B estaba bloqueada por A y, después de la confirmación de A, B leyó A revision con versión 2. A continuación guardó A revision + B como versión 3. Ambas ediciones quedaron reflejadas porque la lógica de B se ejecutó a partir de la lectura protegida y no de una copia externa anterior.

El bloqueo dura hasta el final de la transacción, tal como explica la [documentación de row locks](https://www.postgresql.org/docs/18/explicit-locking.html). Una lectura normal de otra conexión no tiene por qué esperar por ese bloqueo; la coordinación es relevante entre escrituras y operaciones de bloqueo incompatibles.

No mantengas la transacción abierta durante una interacción humana o llamadas de red ajenas al motor. Si necesitas varias filas, define el orden de adquisición y el tratamiento de interbloqueos y vencimientos.

Cuando emplees un pool, reserva un cliente para la transacción completa, tal como describe [node-postgres al trabajar con transacciones](https://node-postgres.com/features/transactions). Despachar cada sentencia a una conexión diferente hace que el supuesto bloqueo no proteja la decisión que querías tomar.

## Qué criterio usar antes de escribir el repositorio

| Intención | Patrón a considerar | Qué comprobar |
| --- | --- | --- |
| Un usuario edita una representación que leyó antes | Actualización por ID y revisión | Cero filas no puede significar éxito |
| Sumar un valor independiente | Actualización relativa | Expresión y condiciones sobre el valor actual |
| Leer y decidir varias acciones relacionadas sobre una fila | Transacción corta con bloqueo explícito | El cálculo utiliza lo que se leyó bajo bloqueo |
| Preservar una condición que afecta varias filas | Restricción o estrategia transaccional adecuada | Invariantes con escrituras concurrentes |

La guía de [SERIALIZABLE y el error 40001](/posts/postgresql-serializable-reintentar-40001/) trata un caso diferente: dos transacciones podían afectar filas distintas, y la condición que se rompía pertenecía al conjunto. Dos versiones individuales no detectarían necesariamente ese patrón. En PostgreSQL, con aislamientos más estrictos, una actualización concurrente también puede responder con un fallo de serialización; no extrapoles el caso de cero filas de `READ COMMITTED` a todos los niveles.

A la hora de probar el control optimista, incluye una lectura anterior seguida de un cambio ganador, un cambio desactualizado que realmente espera a una transacción, un caso de reversión y una fila que ya no existe. Comprueba tanto el resultado enviado al cliente como el estado confirmado en la base de datos. Una prueba en la que simplemente se llama dos veces al método no sustituye la prueba con dos conexiones: no permite observar el bloqueo real.

El laboratorio utilizó una tabla pequeña y un servidor local; no mide el comportamiento de réplicas ni de miles de ediciones concurrentes. En tu sistema de pruebas, registra los conflictos y los tiempos de espera por separado.

Si el usuario quiere editar lo que vio y no lo último que alguien escribió, el contrato de escritura debe representar esa expectativa. Un identificador decide **qué** fila se cambia; la versión decide **si todavía es la revisión que se pretendía cambiar**. Solo cuando ambas condiciones son válidas se confirma la operación.
