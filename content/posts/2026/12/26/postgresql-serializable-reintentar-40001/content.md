Si PostgreSQL devuelve `40001` cuando confirmas una transacción `SERIALIZABLE`, no basta con volver a ejecutar el último `UPDATE`. Necesitas comenzar otra transacción y repetir también las lecturas, la validación de las reglas de negocio y cualquier cálculo que determine qué modificar. La operación puede terminar de forma diferente: una solicitud que parecía válida en el primer intento puede no serlo cuando se repite sobre el estado actual.

El caso de este artículo es una estación de señales con dos balizas. Solo se permite apagar una si queda al menos otra encendida. En un laboratorio aislado con PostgreSQL 18.7 nativo, Node.js 24.24.0 y el controlador `pg` 8.23.1, dos transacciones `REPEATABLE READ` consiguieron apagar ambas; con `SERIALIZABLE`, una confirmación falló con `40001`. Reintentar únicamente la escritura que había quedado pendiente volvió a violar la regla. Reejecutar la operación completa conservó una baliza activa. Las 14 aserciones corresponden a datos sintéticos y conexiones reales contra una instancia local; no son pruebas de rendimiento, de replicación ni de ninguna aplicación existente.

## El problema no empieza con dos escrituras de la misma fila

La tabla necesita un identificador por baliza y su estado:

```sql
CREATE TABLE cobertura (
    id integer PRIMARY KEY,
    activo boolean NOT NULL
);

INSERT INTO cobertura VALUES (1, true), (2, true);
```

El contrato exige al menos una baliza activa. La aplicación cuenta las encendidas y, si hay más de una, cambia exclusivamente la fila solicitada.

En ejecución secuencial, la primera solicitud encuentra dos balizas, apaga una y confirma. La siguiente encuentra solo una y rechaza el apagado, independientemente de quién haya actuado primero.

Ahora dos operadores actúan casi al mismo tiempo. Ambos leen dos balizas activas. A quiere apagar la número uno y B la número dos. Las claves primarias no chocan y cada modificación respeta el tipo booleano de la columna.

| Paso | Transacción A | Transacción B |
| --- | --- | --- |
| 1 | Lee 2 activas | |
| 2 | | Lee 2 activas |
| 3 | Apaga baliza 1 | |
| 4 | | Apaga baliza 2 |
| 5 | Intenta confirmar | |
| 6 | | Intenta confirmar |

Si ambas modificaciones se hacen permanentes, quedan cero activas. Ningún orden secuencial de las dos solicitudes, con sus respectivas lecturas y decisiones, habría producido ese resultado. Este patrón se conoce como *write skew*: una decisión basada en una lectura compartida conduce a escrituras disjuntas que, combinadas, invalidan una condición del conjunto.

No hay actualización perdida de una fila ni colisión de clave única. Añadir una restricción por fila o envolver cada operación en `BEGIN` y `COMMIT` no basta: la atomicidad y el aislamiento no son garantías equivalentes.

## REPEATABLE READ y SERIALIZABLE: la diferencia observable

En PostgreSQL, `REPEATABLE READ` proporciona una vista estable de los datos para la transacción, no una garantía de que todas las transacciones concurrentes equivalgan a algún orden secuencial. PostgreSQL puede detectar ciertos conflictos de actualización en este nivel, pero no todos los patrones que conducen a un resultado no serializable.

Con `SERIALIZABLE`, PostgreSQL conserva las garantías anteriores y vigila las dependencias de lectura y escritura entre transacciones concurrentes para prevenir anomalías de serialización. Esta técnica, Serializable Snapshot Isolation (SSI), está descrita en [la documentación de aislamiento de PostgreSQL 18](https://www.postgresql.org/docs/18/transaction-iso.html).

El conteo de A depende de la fila que modifica B y viceversa. Para confirmar las dos, cada operador tendría que preceder al otro en el orden serial. Una operación debe volver a empezar.

El aislamiento no obliga a ejecutar las operaciones literalmente de una en una: admite concurrencia, siempre que las transacciones confirmadas sean compatibles con alguna ejecución serial.

Una sentencia puede devolver éxito y la transacción fallar después, incluso durante `COMMIT`. No anuncies éxito antes de la confirmación. Según la intercalación, puede abortarse otra transacción o fallar en otro momento.

Reconoce el fallo por SQLSTATE `40001` (`serialization_failure`), definido en los [códigos de error de PostgreSQL](https://www.postgresql.org/docs/18/errcodes-appendix.html), no por el texto del mensaje de detalle.

## Reproduce la colisión y verifica la regla

Utiliza una base exclusivamente de pruebas, desechable y sin otras aplicaciones conectadas. Puedes emplear una instalación local de PostgreSQL y fijar los parámetros de conexión del ejemplo. En nuestra ejecución el motor nativo 18.7 se obtuvo del paquete de binarios para Linux x64 `@embedded-postgres/linux-x64@18.7.0-beta.19`; el sufijo beta pertenece al empaquetado, no a la versión reportada por el servidor. La instancia escuchó únicamente en `127.0.0.1` y fue detenida al terminar. No se conectó a ningún servicio externo.

Para utilizar el controlador con una instalación local, crea un directorio de laboratorio e instala exactamente la versión probada:

```bash
npm init -y
npm install --save-exact pg@8.23.1
node --version
```

El siguiente archivo incluye la prueba de ambos niveles y el ejemplo de reintentos. Cambia los datos de conexión según tu instancia desechable. Utiliza conexiones separadas porque si todas las consultas se ejecutan por un único cliente no existen dos transacciones independientes. La documentación de [node-postgres sobre transacciones](https://node-postgres.com/features/transactions) explica por qué cada `BEGIN`, sus sentencias y su `COMMIT` deben usar el mismo cliente reservado del pool.

Forzamos la intercalación ordenando las instrucciones esperadas, sin temporizadores aleatorios. Los niveles de aislamiento son constantes y cada caso reinicializa las dos filas.

```js title="lab.mjs"
import assert from 'node:assert/strict'
import pg from 'pg'
import { setTimeout as sleep } from 'node:timers/promises'

const pool = new pg.Pool({
  host: '127.0.0.1', port: 54826, database: 'postgres',
  user: 'lab', max: 4
})
let assertions = 0
const eq = (x, y) => { assert.deepEqual(x, y); assertions++ }
const count = async c => (await c.query(
  'SELECT count(*)::int AS n FROM cobertura WHERE activo'
)).rows[0].n
const disable = (c, id) => c.query(
  'UPDATE cobertura SET activo = false WHERE id = $1', [id]
)
const reset = async () => {
  await pool.query('TRUNCATE cobertura')
  await pool.query('INSERT INTO cobertura VALUES (1, true), (2, true)')
}
async function collide(level) {
  await reset()
  const a = await pool.connect()
  const b = await pool.connect()
  const seen = []
  let failure
  let aOpen = false
  try {
    await a.query(`BEGIN ISOLATION LEVEL ${level}`)
    aOpen = true
    await b.query(`BEGIN ISOLATION LEVEL ${level}`)
    seen.push(await count(a), await count(b))
    eq(seen, [2, 2])
    if (seen[0] > 1) await disable(a, 1)
    let stage = 'UPDATE'
    try {
      if (seen[1] > 1) await disable(b, 2)
      await a.query('COMMIT')
      aOpen = false
      stage = 'COMMIT'
      await b.query('COMMIT')
    } catch (err) {
      failure = { stage, code: err.code }
      await b.query('ROLLBACK')
      if (aOpen) await a.query('COMMIT')
    }
    return { seen, failure, active: await count(pool) }
  } finally { a.release(); b.release() }
}

async function withRetry(work, { max = 4, delay = sleep } = {}) {
  for (let attempt = 1; ; attempt++) {
    const c = await pool.connect()
    let discard
    try {
      await c.query('BEGIN ISOLATION LEVEL SERIALIZABLE')
      const result = await work(c, attempt)
      await c.query('COMMIT')
      return result
    } catch (error) {
      try { await c.query('ROLLBACK') }
      catch (rollbackError) { discard = rollbackError }
      if (error.code !== '40001' || attempt >= max) throw error
    } finally {
      c.release(discard)
    }
    const cap = Math.min(500, 25 * 2 ** (attempt - 1))
    await delay(Math.floor(Math.random() * cap))
  }
}

async function main() {
  console.log(process.version, (await pool.query('SHOW server_version')).rows[0].server_version)
  await pool.query('CREATE TABLE IF NOT EXISTS cobertura (id integer PRIMARY KEY, activo boolean NOT NULL)')
  const rr = await collide('REPEATABLE READ')
  eq(rr.failure, undefined); eq(rr.active, 0)
  console.log('repeatable read', rr)
  const serial = await collide('SERIALIZABLE')
  eq(serial.failure?.code, '40001'); eq(serial.active, 1)
  console.log('serializable', serial)
  // Demonstrate why reusing the old decision in a new tx is unsafe.
  const remaining = (await pool.query('SELECT id FROM cobertura WHERE activo')).rows[0].id
  await withRetry(c => disable(c, remaining), {delay: async()=>{}})
  eq(await count(pool), 0)
  console.log('stale decision retried ->', await count(pool))
  await reset()
  let attempts = []
  let pauses = []
  const result = await withRetry(async (c, attempt) => {
    const n = await count(c)
    attempts.push([attempt, n])
    if (n <= 1) return 'rechazo'
    if (attempt === 1) {
      // Deterministic control of the interleaving. Another tx first reads,
      // updates a disjoint row and commits. Not production logic.
      const peer = await pool.connect()
      try {
        await peer.query('BEGIN ISOLATION LEVEL SERIALIZABLE')
        eq(await count(peer), 2)
        await disable(peer, 1)
        await peer.query('COMMIT')
      } catch (err) { await peer.query('ROLLBACK'); throw err }
      finally { peer.release() }
    }
    await disable(c, 2)
    return 'aceptado'
  }, {delay: async ms => { pauses.push(ms) }})
  eq(attempts, [[1,2],[2,1]])
  eq(result, 'rechazo')
  eq(await count(pool), 1)
  eq(pauses.length, 1)
  console.log('retry entire callback', {attempts, result, pauses:pauses.length, active:await count(pool)})
  let nonSerializationAttempts = 0
  try {
    await withRetry(async c => {
      nonSerializationAttempts++
      await c.query('INSERT INTO cobertura VALUES (1, true)')
    }, {delay: async()=>{}})
    assert.fail('should throw')
  } catch (err) { eq(err.code, '23505'); eq(nonSerializationAttempts, 1) }
  console.log('unique violation propagated without retry', nonSerializationAttempts)
  console.log('assertions', assertions)
}
try { await main() } finally { await pool.end() }
```

Ejecuta `node lab.mjs`. El resultado observado fue:

```text
v24.24.0 18.7
repeatable read { seen: [ 2, 2 ], failure: undefined, active: 0 }
serializable {
  seen: [ 2, 2 ],
  failure: { stage: 'COMMIT', code: '40001' },
  active: 1
}
stale decision retried -> 0
retry entire callback {
  attempts: [ [ 1, 2 ], [ 2, 1 ] ],
  result: 'rechazo',
  pauses: 1,
  active: 1
}
unique violation propagated without retry 1
assertions 14
```

La comprobación importante es que ninguna ejecución válida deje cero balizas. Después del conflicto, una transacción nueva apaga directamente la baliza restante, reutilizando la conclusión anterior: como omite la regla de negocio, deja cero activas aun con aislamiento serializable.

Intercalar otra transacción durante el primer callback fuerza un nuevo conflicto. Al reejecutarlo, el callback ya ve una baliza, rechaza la petición y confirma sin desactivar nada. La clave duplicada verifica que `23505` no activa el reintento.

El laboratorio comprueba que se solicitó una pausa entre intentos, no mide su duración efectiva: para eliminar esperas de la prueba inyectamos una función que registra el argumento en lugar de dormir. El helper usa `sleep` por defecto para una llamada ordinaria. Las 14 comprobaciones no incluyen caídas del proceso, agotamiento del pool, interrupciones de conexión o pruebas de carga.

## La unidad de reintento incluye la decisión y la confirmación

La función `withRetry` recibe la operación de negocio íntegra, mientras el mecanismo transaccional reconoce el fallo temporal, deshace el intento y comienza otro.

Hay cuatro fronteras que conviene conservar al trasladar este enfoque a una capa de persistencia propia:

- La reserva de cliente se realiza por intento y se mantiene hasta confirmar o deshacerlo. Los repositorios que participan en la operación deben aceptar ese cliente o el contexto transaccional correspondiente.
- El callback vuelve a ejecutar todas las consultas y las reglas que dependían de sus resultados. Una lectura hecha antes del bucle, bajo otro contexto, puede volver a introducir la decisión obsoleta.
- Cada intento tiene una salida de éxito que solo se devuelve después de completar `COMMIT`. Un error de serialización en esa última consulta también entra en la gestión de fallos.
- El intento libera el cliente antes de esperar. Si el rollback falla, el ejemplo comunica ese error al pool al liberar el cliente para descartarlo, en lugar de intentar reutilizar una conexión cuyo estado no pudo restablecer.

Los cuatro intentos por defecto son ilustrativos. La espera aleatoria crece con los intentos, con tope de 500 ms, para dispersar solicitudes bajo contención. Ajusta intentos y plazos al presupuesto de latencia del servicio: el ejemplo no implementa un tiempo máximo global, cancelación de espera ni telemetría.

La [guía oficial de fallos de serialización](https://www.postgresql.org/docs/18/mvcc-serialization-failure-handling.html) hace una distinción difícil de automatizar genéricamente: PostgreSQL sabe que existe un conflicto, pero no conoce todo el razonamiento de la aplicación para elegir los parámetros de las sentencias. La unidad de recuperación debe envolver esa lógica también.

En otros frameworks comprueba si el interceptor de reintento envuelve al gestor transaccional, incluidas sus confirmaciones. Reintentar dentro de la ejecución ya condenada al rollback no crea una transacción nueva. Aquí solo probamos las fronteras explícitas con node-postgres.

## No todos los fallos significan que debas volver a intentar

Reintentar cualquier excepción puede convertir un problema persistente de los datos en una cascada de operaciones inútiles.

| Señal | Qué representa | Decisión inicial |
| --- | --- | --- |
| `40001` | Fallo de serialización | Reintentar la transacción completa dentro del presupuesto |
| `40P01` | Interbloqueo detectado | Revisar orden de bloqueos y considerar un reintento completo controlado |
| `23505` | Violación de unicidad | Identificar la restricción y su significado para el contrato |
| Conexión caída durante confirmación | Resultado posiblemente desconocido | Consultar estado o reconciliar usando una identidad estable de operación |
| Rechazo de regla de negocio | El estado actual no admite la solicitud | Comunicar el resultado de negocio, no reintentar automáticamente |

Algunos conflictos de unicidad o de exclusión pueden estar vinculados a decisiones concurrentes que PostgreSQL no reconoce como un fallo de serialización. La documentación explica esas excepciones, pero no justifica tratar cada `23505` como transitorio. Por ejemplo, crear un nuevo recurso con un nombre que ya existe podría ser una entrada inválida que seguirá fallando mañana.

Hay otra distinción especialmente importante para una operación susceptible de reintentos. Si el primer intento envía un correo, invoca una API externa o publica un evento antes de confirmar, abortar la transacción de PostgreSQL no deshace necesariamente lo que sucedió fuera de PostgreSQL.

Para publicar una consecuencia externa, puedes guardar la intención junto con la modificación de negocio y procesarla después con un consumidor idempotente. Es una alternativa no probada aquí; véase la guía de [idempotencia de HTTP POST](/posts/idempotencia-http-post-spring-postgresql/) y el análisis de [reintentos de agentes y efectos duplicados](/posts/evaluar-reintentos-agentes-ia-efectos-duplicados/).

Un `40001` conocido indica que la transacción se rechazó. En cambio, una desconexión durante la confirmación puede dejar el resultado indeterminado; la reconciliación con identidad de operación es un problema distinto.

## ¿Podemos evitar SERIALIZABLE con otro diseño?

Analiza qué condición debes proteger y todas las operaciones que podrían invalidarla, antes de aumentar el aislamiento global.

Si el agregado tiene una fila padre persistente, puedes usar esa fila como punto de coordinación. En `READ COMMITTED`, una operación puede bloquear la estación antes de leer el conteo de balizas mediante un `SELECT ... FOR UPDATE` de la fila padre. Luego, con la fila padre ya bloqueada, ejecutar el conteo en otra sentencia y tomar la decisión. Para que sirva, todas las rutas que afectan esa cobertura deben adquirir ese mismo bloqueo con un orden coherente, incluidos cambios que añadan o eliminen balizas.

Este diseño, no implementado en el laboratorio, puede acotarse por estación. Las operaciones de una misma estación esperarían, aunque afecten balizas distintas. Si bloqueas varias entidades, define el orden y vigila interbloqueos; los [bloqueos explícitos de PostgreSQL](https://www.postgresql.org/docs/18/explicit-locking.html) detallan qué protege cada tipo.

El enfoque serializable es atractivo si muchas decisiones leen y modifican conjuntos de filas que no tienen un único punto de coordinación evidente. Delega la detección de determinados ciclos al motor, pero requiere que las transacciones relevantes usen un aislamiento compatible con el contrato, además de estar preparadas para reintentos. La [documentación de consistencia a nivel de aplicación](https://www.postgresql.org/docs/18/applevel-consistency.html) explica esa necesidad y las alternativas basadas en bloqueos.

Si la regla admite una restricción declarativa, estúdiala antes de crear un protocolo de aplicación. La guía para [evitar reservas solapadas con EXCLUDE](/posts/postgresql-evitar-reservas-solapadas-exclude/) muestra cómo impedir intervalos incompatibles. No expresa directamente la condición de mantener al menos una baliza activa.

La guía [BEGIN IMMEDIATE en SQLite](/posts/sqlite-begin-immediate-database-locked/) trata la adquisición anticipada de escritura de otro motor, no el seguimiento de dependencias de PostgreSQL.

## Cómo comprobar que el reintento sigue siendo correcto cuando cambie el código

En las pruebas de regresión, haz que dos operaciones sobre filas distintas lean el mismo conteo. Comprueba el estado final desde un tercer contexto; verifica la condición conservada y que el consumidor recibe el rechazo pertinente, no solo el código `40001`.

Como ampliaciones no ejecutadas, añade agotamiento de intentos, expiración durante la espera, desconexión con resultado desconocido y ausencia de consecuencias externas duplicadas. Incluye todas las rutas de escritura.

En telemetría, separa los fallos de serialización por intento de las operaciones que fueron abandonadas por agotar el presupuesto. Si una petición termina bien tras dos intentos, contarla como dos peticiones independientes ocultaría la diferencia entre contención interna y fallos visibles. Registra aislamiento, contador de intentos, duración total y resultado de negocio; no necesitas incluir parámetros sensibles o valores completos de las filas.

Para dirigir una revisión hacia el problema correcto, busca el identificador `40001` y las transacciones que leen el conjunto afectado antes de escribir. Una tasa creciente puede indicar transacciones largas, una región de datos especialmente disputada o un modelo que necesita otra granularidad de coordinación. Mídelo en condiciones reales antes de decidir entre aislamiento serializable, un bloqueo explícito o una representación diferente del agregado.

El motor puede garantizar un orden equivalente al secuencial, pero no inventa la condición omitida. Si repites solo la escritura, puede confirmar precisamente la operación equivocada.
