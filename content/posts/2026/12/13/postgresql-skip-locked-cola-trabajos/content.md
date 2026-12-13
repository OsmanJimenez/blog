Cuando varios workers procesan una tabla de trabajos, un `SELECT` seguido de un `UPDATE` sin una reserva coordinada permite que dos workers lean el mismo trabajo. Si en cambio todos bloquean siempre la primera fila disponible y esperan, una sola reserva lenta puede detener a los demás. En PostgreSQL, `FOR UPDATE SKIP LOCKED` permite tomar otra fila elegible cuando la primera está bloqueada. Combínalo con una actualización en la misma transacción y confirma antes de ejecutar la tarea.

Verificamos el patrón en una instancia local desechable con el binario PostgreSQL 19.0 del paquete Embedded Postgres 19.0.0-beta.20 y dos conexiones reales. A reservó el trabajo 1, B tomó el 2 antes del commit de A, y el rollback de A dejó el 1 disponible con intento 1. Al quitar solo `SKIP LOCKED`, el control falló con SQLSTATE `55P03` bajo un `lock_timeout` de 500 ms. No es un benchmark ni una recomendación de adoptar ese entorno de laboratorio: las referencias del artículo son de PostgreSQL 18 y el ejemplo no usa sintaxis exclusiva de 19.

La decisión resuelve una carrera de **asignación**, no una garantía general de ejecución única. Si después del commit un proceso muere antes de comenzar el trabajo, otro debe poder recuperarlo. Si muere después de enviar una notificación pero antes de marcarla como finalizada, el siguiente intento puede volver a enviarla. El caso de esta guía es un generador ficticio de miniaturas. Sus resultados pueden publicarse con un nombre estable para el mismo trabajo; si tu efecto no es idempotente, tienes un problema adicional que el bloqueo de la cola no elimina.

## Define eligibilidad y reserva como cosas distintas

Una fila nueva tiene un identificador, su entrada, un estado y un instante desde el que se permite procesarla. El orden de cola se establece con `ready_at, id`. El ID rompe empates: sin él, dos filas con la misma marca de tiempo no tienen un orden útil para diagnosticar. Un trabajo reclamado conserva un número de intento. Ese número actúa como testigo de propiedad al escribir el estado final; no es en sí una clave de idempotencia del efecto externo.

```sql
CREATE TABLE jobs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  payload jsonb NOT NULL,
  state text NOT NULL DEFAULT 'ready'
    CHECK (state IN ('ready', 'running', 'done', 'failed')),
  ready_at timestamptz NOT NULL DEFAULT now(),
  lease_until timestamptz,
  attempt integer NOT NULL DEFAULT 0,
  CHECK ((state = 'running') = (lease_until IS NOT NULL))
);

CREATE INDEX jobs_poll_idx
  ON jobs (ready_at, id)
  WHERE state = 'ready';
```

El índice parcial sigue la consulta de candidatos. No predice cómo se comportará a gran escala: el número de filas no reclamables, la frecuencia de cambios de estado y autovacuum importan. Para dimensionarlo, primero verifica el plan con un conjunto representativo. La guía de [EXPLAIN ANALYZE y BUFFERS](/posts/postgresql-explain-analyze-buffers/) explica cómo distinguir cuántas filas se recorrieron de cuántas acabaron devueltas. Recuerda que `EXPLAIN ANALYZE` ejecuta de verdad una consulta; no uses un `UPDATE` real sobre trabajos vivos solo para obtener el plan.

## Una sola operación corta para reclamar

```sql
WITH picked AS (
  SELECT id
  FROM jobs
  WHERE state = 'ready' AND ready_at <= statement_timestamp()
  ORDER BY ready_at, id
  LIMIT 1
  FOR UPDATE SKIP LOCKED
)
UPDATE jobs AS j
SET state = 'running',
    lease_until = statement_timestamp() + interval '60 seconds',
    attempt = j.attempt + 1
FROM picked
WHERE j.id = picked.id
RETURNING j.id, j.payload, j.attempt, j.lease_until;
```

Si la conexión corre en autocommit, la sentencia marca el límite de esa transacción. Si estás dentro de una unidad de trabajo del framework, haz el commit explícito antes de invocar el procesamiento y evita que el runtime mantenga la transacción abierta durante una descarga o un cálculo largo. Un fallo antes del commit libera el bloqueo y deja el estado como estaba; un fallo después del commit deja una fila en ejecución que necesita recuperarse. Retorna campos tan pequeños como te permita el contrato: la fila puede referenciar una entrada pesada en vez de transportarla en cada sondeo.

Una respuesta vacía tampoco significa «se acabó la cola». Puede significar que aún no hay trabajos listos, que los pendientes son futuros o que otro consumidor mantiene bloqueos sobre las filas visibles. Espera con un intervalo acotado y algo de dispersión entre workers, en vez de sondear en un bucle inmediato. Una señal de notificación puede ayudar a despertar, pero conserva el sondeo periódico como mecanismo de recuperación si la señal se perdió o un trabajo se volvió elegible solo por el reloj.

La [referencia de SELECT](https://www.postgresql.org/docs/18/sql-select.html) delimita qué se salta: bloqueos de fila. No elimina esperas por bloqueos de tabla inherentes a la sentencia ni convierte `READ COMMITTED` en una vista consistente del orden global de la cola. No necesitas imponer serialización total para que dos workers no reclamen la misma fila a la vez. Si tu negocio exige orden estricto por cliente, añade una regla de exclusión por clave y verifica que los trabajos de clientes distintos todavía puedan avanzar. El orden del `ORDER BY` solo decide entre los candidatos que esa transacción puede tomar.

## Qué medir con dos conexiones

Empieza con tres filas que puedan correr y con una base desechable. La conexión A abre una transacción y reclama la primera fila, sin hacer commit todavía. La conexión B ejecuta la consulta completa y debe obtener otra fila sin esperar a la primera. Si A hace rollback, una tercera reclamación debe poder recuperar la primera fila con el mismo número de intento que habría tenido antes del rollback: su primera actualización no quedó persistida.

Para un control negativo, quita solo `SKIP LOCKED`, repite el montaje en otra tabla limpia y usa en B un `lock_timeout` breve. Si B falla por tiempo de espera con A sosteniendo la primera fila, has observado un bloqueo, no deducido uno a partir de tiempos de pared. No generalices ese tiempo a producción: el timeout se eligió para poner un límite al experimento. Para correrlo en `psql`, abre dos sesiones conectadas a la misma base, conserva el orden anterior y mantén configuraciones locales al comienzo de la transacción de prueba.

Registra qué pasó con cada `id`, qué se confirmó y qué se revirtió. Un test que invoca dos veces la misma consulta en una sola conexión no compite por el bloqueo de la primera transacción. Un test que lanza dos promesas simultáneas sin saber si A ya adquirió el bloqueo puede pasar porque las solicitudes se serializaron antes de encontrar la contención. La barrera aquí es la respuesta de `RETURNING` a A con su transacción todavía abierta.

## Recuperación sin permitir que un intento antiguo gane

En una comprobación adicional de base, el intento 1 fue devuelto a `ready` de forma controlada y reclamado como intento 2. Al intentar finalizar con el número anterior, la actualización afectó cero filas; usando el número vigente, afectó una. Se comprobó la protección del estado en la base, no la entrega de ningún efecto externo ni un recuperador programado.

Si expira el permiso de ejecución, un recuperador puede volver a poner el trabajo en estado `ready`, con un próximo `ready_at`. También necesita detener los reintentos después de un máximo. Define ese máximo para el tipo de operación, no para la cola entera: rehacer una miniatura local cuesta poco; invocar un proveedor facturado una y otra vez es distinto. Una tarea en `failed` necesita una forma de inspección o recuperación operacional, no un ciclo infinito de reencolado.

El trabajador escribe la marca de finalización solo si sigue siendo dueño del intento. Un fragmento para el final (con los parámetros enlazados por el driver) es:

```sql
UPDATE jobs
SET state = 'done', lease_until = NULL
WHERE id = $1
  AND attempt = $2
  AND state = 'running'
  AND lease_until > statement_timestamp()
RETURNING id;
```

Una respuesta sin fila significa que no se aceptó el cierre. No presupongas que es seguro ejecutar otra vez el efecto inmediatamente: tal vez el siguiente intento ya publicó el resultado. Si las tareas normalmente tardan más que el permiso, añade una renovación acotada que cumpla la misma comprobación de propiedad, observa duración real y define qué debe hacer el worker cuando ya no puede renovar. Usa el reloj de la base para comparar las marcas; relojes distintos en los contenedores complican el razonamiento sobre encolado y vencimientos.

Para trabajos de miniaturas, escribir bajo una clave estable por trabajo y versión de entrada permite consultar si el resultado ya existe. Para cobros o envío de mensajes, exige un contrato del destino que identifique la operación de forma idempotente, o diseña un flujo en el que se pueda reconciliar el resultado. El [artículo sobre idempotencia HTTP con PostgreSQL](/posts/idempotencia-http-post-spring-postgresql/) trata la diferencia entre volver a intentar una petición y volver a aplicar su efecto. La columna `attempt` protege la escritura de la cola; no protege un sistema externo que no conoce esa columna.

## Cuándo dejar de usar una tabla como cola

Antes de dimensionar trabajadores, define qué significaría estar al día. Si el producto espera una miniatura en un minuto, contabiliza desde que el trabajo se volvió elegible hasta que quedó terminado, no únicamente el tiempo del SQL. Separa la latencia de espera de la duración del procesamiento. Si la primera crece pero el sistema calcula cada imagen igual de rápido, quizá hay pocos workers o una clave de orden que los serializa. Si la segunda crece sin subir la primera al comienzo, la carga está en el procesamiento o en su dependencia. Examina trabajos concretos antes de ajustar el tamaño de la reserva.

Al añadir reservas en lote, piensa qué significa perder un worker inmediatamente después del commit. Si un solo proceso reclama cincuenta ítems y tarda varios minutos en tomar el último, los permisos empezaron a correr juntos; puedes crear duplicados por expiración aunque no hubiera una falla. Una reserva pequeña o un límite por capacidad inmediata sacrifica eficiencia de red pero facilita recuperación. Si lotes y renovación son indispensables, prueba el último ítem del lote bajo carga, no solo el primero.

Elige esta opción si debes encolar junto con cambios que ya viven en la misma transacción de PostgreSQL y puedes sostener el crecimiento, el sondeo y la limpieza. Los indicadores prácticos son la antigüedad de la fila elegible más vieja, la diferencia entre entradas y finalizaciones, reintentos por tipo, expiraciones de permisos y tiempos de reclamo. Una concentración de intentos en las filas antiguas puede indicar entradas problemáticas; una subida de consultas vacías con cola aparente pide investigar elegibilidad y contención antes de aumentar workers.

Un broker puede ser mejor cuando necesites patrones de entrega distribuidos a muchos consumidores, retención y repetición independiente por grupo, o separar la carga operacional de una base transaccional ya saturada. Pagas con otro componente, y la pregunta de idempotencia sigue en pie. Una única tarea programada serial evita gran parte del protocolo y puede ser suficiente si el volumen es pequeño. No adoptes cinco workers por diseño si uno cumple el tiempo de procesamiento que prometes.

Antes de entregar una cola a producción, simula tres sucesos por separado: dos reservas concurrentes, un proceso que muere justo después de reservar y otro que termina después de perder su permiso. Si el segundo no se recupera o el tercero puede sobreescribir el estado, la consulta de reclamo funciona pero tu cola todavía no. La [documentación de bloqueos explícitos](https://www.postgresql.org/docs/18/explicit-locking.html) explica su liberación y alcance; el resto de las garantías son decisiones de la aplicación.
