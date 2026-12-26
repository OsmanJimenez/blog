Una pantalla puede seguir mostrando «Cargando» aunque las consultas que necesita hayan terminado. En una combinación de resultados de TanStack Query, el problema puede estar en el estado derivado, no en el servidor ni en una promesa que nunca se resolvió. El parche **TanStack Query Core 5.108.10**, publicado el 25 de diciembre de 2026 a las 18:55 UTC, corrige una situación en la que `combine` podía leer una propiedad desactualizada de una consulta cuando otra produjo un cambio.

Comparamos las versiones 5.108.9 y 5.108.10 en Node.js 24.24.0 con datos sintéticos. En ambas, el número de consultas activas pasó de dos a cero. Con la anterior, una expresión de carga permaneció en `true`; con la nueva terminó en `false`. También encontramos una diferencia al observar una combinación cuyo contenido no cambia durante una recarga: dos notificaciones frente a ninguna después de la carga inicial. No medimos tiempos de renderizado ni ejecutamos los adaptadores React o Vue en esta prueba.

Este es un parche estable, no una nueva versión mayor ni una funcionalidad exclusiva de la v6. La decisión práctica es comprobar la versión efectiva de `@tanstack/query-core` y reproducir la combinación que utiliza tu aplicación antes de añadir condiciones adicionales al indicador de carga.

## Qué cambió en la versión 5.108.10

Las [notas de lanzamiento de Query Core 5.108.10](https://github.com/TanStack/query/releases/tag/%40tanstack/query-core%405.108.10) identifican dos cambios distintos que vale la pena analizar por separado:

- El [PR 12894](https://github.com/TanStack/query/pull/12894) ajustó la inicialización de `QueriesObserver` para conservar la función `combine` pasada al constructor. También modificó el tratamiento que hace el adaptador Vue de resultados combinados con funciones de recarga.
- El [PR 12896](https://github.com/TanStack/query/pull/12896) actualizó el conjunto de resultados de los observadores antes de ejecutar la combinación cuando corresponde. Resuelve un caso en el que leer por primera vez una propiedad de otra consulta podía devolver un estado anterior.

La [versión 5.108.9](https://github.com/TanStack/query/releases/tag/%40tanstack/query-core%405.108.9), publicada el 18 de diciembre, sirve de control para la comparación. No se enfrentan dos arquitecturas distintas: se cambia exclusivamente la versión del núcleo, manteniendo las consultas, el código que las combina y sus datos de prueba.

Los dos arreglos se relacionan con la misma primitiva, documentada en la [referencia de QueriesObserver](https://tanstack.com/query/latest/docs/framework/react/reference/classes/QueriesObserver), pero el primero afecta a cuándo debe notificarse un cambio y el segundo a cuál es la información disponible en ese momento. Si una aplicación tiene demasiadas actualizaciones y otra parece no actualizarse, no hay contradicción: son consecuencias diferentes de cómo se combinan y observan los resultados.

## Por qué puede quedarse visible el indicador de carga

Imagina una sección de reservas de salas. Para abrirla por primera vez necesitas obtener la lista de salas; además, haces una revalidación del número disponible de cupos, del que ya tienes un dato en caché.

La [API useQueries de TanStack Query](https://tanstack.com/query/latest/docs/framework/react/reference/functions/useQueries) permite observar las dos consultas y producir un valor derivado. Un ejemplo en React sería:

```tsx
const cargando = useQueries({
  queries: [
    { queryKey: ['salas'], queryFn: getSalas },
    { queryKey: ['cupos'], queryFn: getCupos },
  ],
  combine: ([salas, cupos]) =>
    salas.isPending || cupos.isFetching,
})
```

El ejemplo es ilustrativo, no forma parte de la prueba de React. Las funciones `getSalas` y `getCupos` representan los servicios de tu aplicación. La primera condición comprueba si la consulta inicial aún no tiene un resultado exitoso o de error. La segunda indica si se está ejecutando una obtención o recarga del dato de cupos.

Hay que notar el cortocircuito del operador `||`: cuando la primera condición es verdadera, JavaScript no evalúa la segunda. No es una decisión de TanStack Query. Es semántica del lenguaje. Sin embargo, sí afecta a las optimizaciones de seguimiento de propiedades que usa la biblioteca.

Al construir una combinación, la biblioteca puede evitar notificaciones por campos que el consumidor no leyó, como explica su [guía de optimizaciones de renderizado](https://tanstack.com/query/latest/docs/framework/react/guides/render-optimizations). En nuestro ejemplo, el indicador ya era verdadero por las salas, así que durante un intervalo no necesitaba consultar `cupos.isFetching`.

El escenario problemático requiere un orden concreto:

1. Las salas todavía están pendientes. Los cupos tienen valor en caché, pero se están revalidando.
2. Termina la recarga de cupos, conserva el mismo dato y su estado real pasa a inactivo.
3. Todavía no se ha observado su propiedad `isFetching` en la combinación, por lo que esa transición no necesariamente provoca una nueva notificación combinada.
4. Terminan las salas. La primera condición deja de ser verdadera; ahora sí se evalúa la segunda.
5. Si la combinación recibe la instantánea anterior de cupos, evalúa `false || true`, pese a que ya no se realizan peticiones.

El segundo arreglo del parche refresca los resultados relevantes antes de combinar cuando coincide la lista activa de observadores. El valor que cambia es el estado derivado disponible para ese cálculo. No se acelera la petición, ni se elimina la caché, ni se obliga a ejecutar siempre todas las consultas de nuevo.

Hay un matiz importante: la corrección no convierte cada lectura aislada de `getCurrentResult()` en una consulta fresca de todos los observadores. El PR conserva el coste constante de esa lectura directa y separa el caso en el que hay una lista optimista diferente de las consultas activas. No conviene usar el método como garantía genérica de consistencia absoluta entre dos notificaciones.

## Laboratorio: dos peticiones controladas, sin red

Para comprobar el caso creamos un proyecto Node aislado. No hubo solicitudes HTTP, navegador, datos de usuarios ni servidor de aplicación. Usamos promesas que se resuelven expresamente en el orden que interesa, evitando que la diferencia dependa de qué temporizador se ejecuta primero.

En una carpeta vacía, instala las dos versiones con alias npm. Esto permite importarlas juntas sin cambiar la versión de una aplicación existente:

```bash
npm init -y
npm install --ignore-scripts --no-audit --no-fund \
  query-old@npm:@tanstack/query-core@5.108.9 \
  query-new@npm:@tanstack/query-core@5.108.10
```

La primera parte de la prueba comprueba que una combinación registrada en el constructor no notifique al consumidor cuando una recarga devuelve exactamente el mismo valor. La segunda reproduce la lectura tardía de una propiedad. En ambos casos se utiliza la API del núcleo, no se simula el estado interno de la biblioteca.

Guarda el archivo como `probe.mjs`. El método `waitUntil` tiene un límite de dos segundos para hacer que una prueba inesperadamente bloqueada falle en lugar de esperar indefinidamente.

```js
import assert from 'node:assert/strict'
import * as old from 'query-old'
import * as fixed from 'query-new'

const deferred = () => {
  let resolve
  const promise = new Promise(r => { resolve = r })
  return { promise, resolve }
}

async function waitUntil(predicate) {
  const deadline = Date.now() + 2000
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('timeout')
    await new Promise(r => setImmediate(r))
  }
}

async function sameData(core) {
  const client = new core.QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  })
  const key = ['salas']
  let data = 'abierta', calls = 0, updates = 0
  const query = {
    queryKey: key,
    queryFn: async () => { calls++; return data },
    staleTime: Infinity,
  }
  const combine = xs => ({ estado: xs[0].data })
  const observer = new core.QueriesObserver(client, [query], { combine })
  const unsubscribe = observer.subscribe(() => updates++)

  await waitUntil(() => client.isFetching() === 0)
  assert.equal(client.getQueryData(key), 'abierta')
  updates = 0

  await client.refetchQueries({ queryKey: key })
  const equalUpdates = updates
  data = 'cerrada'
  await client.refetchQueries({ queryKey: key })
  const changedUpdates = updates - equalUpdates

  assert.equal(client.getQueryData(key), 'cerrada')
  assert.equal(client.isFetching(), 0)
  assert.equal(calls, 3)
  unsubscribe()
  client.clear()
  return { equalUpdates, changedUpdates, calls }
}

async function lateRead(core, eager = false) {
  const client = new core.QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  })
  const a = deferred(), b = deferred()
  client.setQueryData(['cupos'], 4)
  const queries = [
    { queryKey: ['salas'], queryFn: () => a.promise },
    { queryKey: ['cupos'], queryFn: () => b.promise },
  ]
  const combine = ([s, c]) => {
    if (eager) {
      const checking = c.isFetching
      return s.isPending || checking
    }
    return s.isPending || c.isFetching
  }
  const observer = new core.QueriesObserver(client, queries, { combine })

  // Aísla la segunda corrección de la del constructor.
  observer.setQueries(queries, { combine })
  const inspect = () => {
    const [, getCombinedResult, track] =
      observer.getOptimisticResult(queries, combine)
    return getCombinedResult(track())
  }

  const readings = []
  const unsubscribe = observer.subscribe(results => {
    readings.push(combine(results))
  })
  const initial = inspect()
  const start = client.isFetching()

  b.resolve(4)
  await b.promise
  await waitUntil(() => client.isFetching() === 1)
  const mid = client.isFetching()

  a.resolve('salas listas')
  await a.promise
  await waitUntil(() => client.isFetching() === 0)
  const end = client.isFetching()

  const raw = observer.getCurrentResult()
    .map(x => [x.status, x.fetchStatus])
  const latestChildren = observer.getObservers()
    .map(o => o.getCurrentResult().fetchStatus)
  const last = combine(observer.getCurrentResult())

  assert.equal(initial, true)
  assert.equal(start, 2)
  assert.equal(mid, 1)
  assert.equal(end, 0)
  assert.deepEqual(latestChildren, ['idle', 'idle'])

  unsubscribe()
  client.clear()
  return { initial, start, mid, end, last, readings, raw, latestChildren }
}

for (const [version, core, expectEqual, expectChanged, expectLate] of [
  ['5.108.9', old, 2, 2, true],
  ['5.108.10', fixed, 0, 1, false],
]) {
  const same = await sameData(core)
  const late = await lateRead(core)
  const eager = await lateRead(core, true)

  assert.equal(same.equalUpdates, expectEqual)
  assert.equal(same.changedUpdates, expectChanged)
  assert.equal(late.last, expectLate)
  assert.equal(eager.last, false)
  console.log(version, JSON.stringify({ same, late, eager }))
}
```

Ejecutamos `node probe.mjs` en Linux con Node.js 24.24.0 y npm 11.21.3. También verificamos las versiones instaladas leyendo ambos manifiestos. Las 36 aserciones de los dos recorridos por versión terminaron sin errores.

Fíjate en que la rutina de lectura tardía llama expresamente a `setQueries` con la función combinadora después de construir el observador. Si no lo hiciera, el fallo de inicialización de la versión antigua podría interferir con el experimento del cortocircuito. El objetivo es que cada comprobación distinga una corrección de la otra.

## Cómo leer los resultados

| Comprobación | 5.108.9 | 5.108.10 |
| --- | ---: | ---: |
| Llamadas a la función de consulta en la primera prueba | 3 | 3 |
| Notificaciones al recargar el mismo dato (sin carga inicial) | 2 | 0 |
| Notificaciones al recargar un dato que cambia | 2 | 1 |
| Consultas activas en lectura tardía (inicio, intermedio, fin) | 2, 1, 0 | 2, 1, 0 |
| Estado combinado al final con cortocircuito | `true` | `false` |
| Estado combinado al final leyendo ambas propiedades | `false` | `false` |

En la primera comprobación, las tres llamadas representan la carga inicial y las dos recargas que solicitamos explícitamente. Evitar dos notificaciones no evita dos peticiones. En realidad, ambas versiones obtuvieron exactamente la misma cantidad de respuestas, pero la nueva no notificó cambios de estado que no modificaban la combinación del dato.

La segunda comprobación es más reveladora. En 5.108.9, tras resolverse las promesas, `client.isFetching()` devolvió cero. Los observadores individuales informaron `idle` en ambos casos. No obstante, el conjunto que devolvió el observador múltiple tenía una consulta marcada como `fetching`. La combinación final quedó en verdadero. En 5.108.10, el conjunto se actualizó y ambas entradas indicaron `idle`.

La variante de control leyó primero `c.isFetching` y después evaluó la disyunción. Con esa variación, las dos versiones devolvieron falso al final. Esto permite separar el problema del orden habitual de finalización de peticiones: ambas versiones ejecutaron el mismo escenario, pero la propiedad leída tarde hizo visible un resultado obsoleto únicamente en la anterior.

La prueba cuenta notificaciones de un observador, no renders de un componente. React puede agrupar actualizaciones, volver a renderizar por razones ajenas a Query o aplicar optimizaciones adicionales. Tampoco se puede deducir una mejora de rendimiento global del número de notificaciones evitadas en este ejemplo.

## El caso adicional de Vue: refetch después de cambiar una clave

El PR 12894 describe un caso diferente en Vue que afecta a aplicaciones que devuelven funciones `refetch` dentro de un resultado combinado. Si cambia reactivamente la clave de consulta y acto seguido se invoca esa función en el mismo turno de ejecución, la recarga podía dirigirse a la consulta anterior.

Lo importante es distinguir los datos de la vista y la identidad de la consulta. Si el usuario cambia de una sala A a una sala B, una recarga que corresponde a B no debería volver a solicitar A porque se recuperó la función de un resultado combinado anterior.

Según el PR, el adaptador Vue conserva la combinación en su propia capa para que la función de recarga se corresponda con las consultas actuales, en lugar de usar directamente una función del resultado combinado de Core. No incluimos ese adaptador en el laboratorio: es una corrección descrita por los responsables del proyecto, no un comportamiento que hayamos comprobado ejecutando Vue.

Si mantienes una aplicación Vue, merece una prueba específica, distinta del caso React. Usa datos sintéticos de tres salas y registra qué clave llega a cada función de consulta. Cambia de A a B, deja que finalice, cambia a C e invoca `refetch` inmediatamente. El objetivo es verificar a qué clave se dirigió la operación, no solo qué etiqueta aparece después en la pantalla.

Los identificadores de los recursos deben participar en las claves; consulta la [guía de claves de consulta](https://tanstack.com/query/latest/docs/framework/react/guides/query-keys). Si no están ahí, puede existir un error de diseño independiente que ningún parche de `combine` solucionará.

## Qué revisar antes de cambiar dependencias

No toda pantalla que queda cargando tiene esta causa. Primero abre el código y comprueba qué estado define el indicador. En nuestro ejemplo se exigen dos condiciones diferentes según la consulta. En una aplicación que permite mostrar cupos almacenados mientras se revalidan, quizá no hace falta bloquear toda la interfaz con `isFetching`. Una pantalla puede ofrecer contenido disponible y una marca de actualización secundaria; esa decisión de experiencia de usuario es anterior a la versión de la biblioteca.

También conviene revisar si hay consultas en pausa, errores ignorados o claves que no incluyen los parámetros de la solicitud. Una petición que terminó con error tampoco debe quedar representada como una carga eterna: necesitará un estado visible de error y, si procede, un botón para intentar otra vez.

Inspecciona el gestor de paquetes y el archivo de bloqueo. Por ejemplo:

```bash
npm ls @tanstack/query-core @tanstack/react-query @tanstack/vue-query
pnpm why @tanstack/query-core
```

Escoge el comando que corresponda a tu gestor. No instales un adaptador de otro framework ni fuerces una versión del núcleo incompatible con el adaptador que ya usas. Para React y Vue hay versiones 5.108.10 publicadas en el mismo lote de lanzamiento, pero hay otros adaptadores con numeración distinta. El manifiesto y las dependencias resueltas identifican lo que realmente se ejecuta.

Si el cambio encaja en tu proyecto, actualiza el adaptador correspondiente en una rama de trabajo, conserva el archivo de bloqueo y ejecuta las pruebas con la misma secuencia de resoluciones que utiliza tu componente. Los casos que merecen protección adicional son estos:

| Riesgo | Prueba propuesta |
| --- | --- |
| La consulta secundaria termina antes que la principal | Ambos datos quedan listos y el indicador desaparece. |
| La consulta lenta termina primero | La combinación permanece activa hasta que termine la que realmente debe bloquearla. |
| Se obtiene otra vez el mismo dato | La aplicación conserva la salida y no depende de notificaciones redundantes. |
| La consulta secundaria falla | El error tiene representación propia y no aparece como carga infinita. |
| Se modifica una clave y se recarga inmediatamente | La operación se dirige al recurso actual. |

Solo ejecutamos las pruebas del núcleo expuestas arriba, incluida la variante de lectura anticipada. El orden contrario, el fallo del servicio y el cambio de clave en Vue son recomendaciones para una prueba de integración. No son resultados obtenidos de una aplicación real.

## Alternativas al cambiar una expresión combinada

Si todavía no puedes actualizar, la lectura anticipada de ambas propiedades es una opción limitada para diagnosticar y evitar el caso de cortocircuito que reprodujimos:

```ts
const combine = ([salas, cupos]) => {
  const actualizandoCupos = cupos.isFetching
  return salas.isPending || actualizandoCupos
}
```

Observa que no cambia la tabla de verdad de la disyunción; cambia el orden en que se leen las propiedades. En nuestra prueba corrigió el síntoma bajo la versión antigua. Puede causar más notificaciones si campos antes no observados pasan a formar parte del seguimiento. No sustituye la corrección del constructor ni asegura que desaparezca el caso Vue de recarga con una clave anterior.

Otra estrategia consiste en no reducir todas las consultas a un único booleano. Podemos conservar información separada para contenido inicial, recarga de datos disponibles y errores. Una composición con estructura estable facilita presentar cada transición donde tiene sentido y reduce el riesgo de que una única condición esconda hechos importantes. No necesitas replicar en un store global el estado que Query ya administra: añade únicamente información que tu interfaz utiliza.

Este criterio es similar a separar las condiciones que provocan una recomputación de las que solo se leen durante ella. En el blog ya exploramos una distinción en otro contexto: [dependencias dinámicas de Angular computed y lecturas no observadas](/posts/angular-computed-dependencias-dinamicas-untracked/). No son implementaciones equivalentes, pero ayudan a formular la pregunta correcta: cuando vuelve a calcularse un resultado, ¿la información consultada corresponde al estado que esperamos?

## Decisión para equipos que usan consultas combinadas

Si tu aplicación ya depende de `useQueries` con `combine`, y especialmente si calculas indicadores a partir de condiciones que no siempre leen todos los resultados, el parche proporciona una razón concreta para actualizar y añadir una prueba de regresión. No hay evidencia en este laboratorio para recomendar refactorizar todas las pantallas que usan una sola consulta, ni para afirmar que actualizar por sí solo elimine cualquier indicador bloqueado.

El resultado valioso es verificable: en una secuencia donde la red está inactiva, el indicador no debe quedarse activo por consultar datos anteriores. La siguiente vez que encuentres una carga que no termina, registra primero el estado real de las operaciones y después el valor derivado que consumes. Son dos observaciones distintas, y el contraste entre ellas puede ahorrar una investigación en la capa equivocada.
