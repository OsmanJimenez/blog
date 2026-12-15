Si el registro de la petición A termina con el identificador de la petición B, revisa quién **invoca** el callback, no solo dónde lo registraste. `AsyncLocalStorage.run()` propaga un contexto por los recursos asíncronos que se crean dentro de ese ámbito. No le asigna a cada función un contexto permanente. En un emisor compartido, registrar un callback desde A y emitir desde B puede hacer que el callback lea B. Eso no contradice que dos cadenas normales de promesas conserven sus contextos por separado.

En Node.js 24.24.0 se probaron, con datos sintéticos, tres comportamientos: dos tareas intercaladas mantuvieron sus IDs; un callback registrado en C y disparado en D leyó D sin vinculación y C con `AsyncResource.bind()`; y `enterWith()` dejó visible el contexto modificado al siguiente listener de un emisor síncrono. No se probó un framework HTTP, una biblioteca de terceros ni el costo de la solución bajo carga.

## Qué implica que un contexto esté equivocado

Pongamos que un servicio recibe un pedido, llama a otro sistema y registra el resultado al cerrar la operación. Si al registrar el pedido A aparece el ID de B, buscar A en el agregador de logs devuelve una historia incompleta. Buscar B devuelve también una operación que no le pertenece. El fallo resulta peor que un `undefined`: el identificador se ve bien formado y puede vincular registros falsamente.

Antes de corregirlo distingue tres resultados. Si el valor falta desde la entrada, el middleware quizá no abrió el contexto, llamó al manejador antes de `run()` o usa una instancia distinta de `AsyncLocalStorage`. Si el contexto existe en la entrada pero falta más adelante, hay que localizar la frontera que lo pierde. Si el valor cambia por el de otra petición, la frontera probablemente ejecutó el callback en un contexto que sí existe, solo que no corresponde al dueño de la operación. No son tres nombres del mismo defecto y no todos se corrigen vinculando callbacks.

La unidad a rastrear es la operación. En la entrada del servidor el ID puede ser generado localmente o derivado, de forma validada, de la información que ya maneja la aplicación. Conserva en este almacén solo los metadatos que necesitas, normalmente un ID y quizá un pequeño conjunto de campos no sensibles. Evita guardar el objeto de petición completo, el cuerpo, cookies o credenciales. Un callback retenido más allá de la respuesta puede prolongar la vida de lo que capture. Y jamás utilices la presencia de un ID de logging como prueba de autorización.

## Prueba 1: intercalar dos tareas sin temporizadores

Este fragmento es el primer control del laboratorio. Las compuertas permiten que B continúe antes de A, sin confiar en esperas en milisegundos. Guárdalo como ESM y ejecútalo con Node:

~~~js
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';

const context = new AsyncLocalStorage();
const id = () => context.getStore()?.requestId;

function gate() {
  let open;
  const promise = new Promise(resolve => { open = resolve; });
  return { open, promise };
}

const a = gate(), b = gate(), observed = [];
const taskA = context.run(Object.freeze({ requestId: 'A' }), async () => {
  await a.promise;
  observed.push(['A', id()]);
});
const taskB = context.run(Object.freeze({ requestId: 'B' }), async () => {
  await b.promise;
  observed.push(['B', id()]);
});

assert.equal(id(), undefined);
b.open(); await taskB;
a.open(); await taskA;
assert.deepEqual(observed, [['B', 'B'], ['A', 'A']]);
~~~

`run()` abre el contexto para ejecutar su función y devuelve lo que ella devuelve. Aunque las promesas de ambas tareas sigan pendientes, fuera de los ámbitos no quedó instalado un ID global. Cada continuación conservó su almacén. Crear almacenes nuevos y congelar objetos que solo tienen propiedades escalares facilita detectar mutaciones de prueba; congelar no hace una copia ni vuelve inmutable un árbol de objetos anidados. Las dos peticiones no deben compartir la misma referencia mutable de almacén.

Conviene mantener este control junto al caso que falla. Si una solución “arregla” el ejemplo aislado a costa de que ambas tareas lean el mismo valor, no arregló el problema; cambió un fallo visible por contaminación entre peticiones. Al incluir dos identificadores y un orden deliberado, la prueba distingue aislamiento de mera disponibilidad.

## Prueba 2: un callback lo registra C y otro ámbito lo llama

Añade este bloque al archivo anterior. El emisor es compartido y su entrega es síncrona. Los dos callbacks se registran dentro de C y se lanzan por la misma emisión dentro de D. La única diferencia es la vinculación de uno de ellos:

~~~js
import { AsyncResource } from 'node:async_hooks';
import { EventEmitter } from 'node:events';

const bus = new EventEmitter();
let plain, captured;
context.run(Object.freeze({ requestId: 'C' }), () => {
  bus.once('done', () => { plain = id(); });
  bus.once('done', AsyncResource.bind(() => { captured = id(); }));
});
context.run(Object.freeze({ requestId: 'D' }), () => bus.emit('done'));

assert.equal(plain, 'D');
assert.equal(captured, 'C');
assert.equal(id(), undefined);
assert.equal(bus.listenerCount('done'), 0);
~~~

El listener normal no perdió toda posibilidad de leer un ID: leyó el del emisor, D. El vinculado ejecutó su función en el contexto capturado al llamar a `bind()`. Si la entrega ocurriera sin un contexto activo, el valor del listener normal podría ser `undefined`; esa variante es una hipótesis para el caso real, no el resultado que se registró aquí. Para depurar una biblioteca similar conviene probar tanto un disparo sin contexto como uno desde otra petición.

La corrección depende del dueño del evento. Si C inició una operación y ese callback representa su finalización, capturar C en el punto de registro refleja el contrato. Si el listener representa la operación de D y atiende eventos de distintos usuarios, anclarlo a quien lo registró una vez en el arranque sería un error. El contexto de emisión, o un campo explícito del evento, podría ser la fuente correcta. No conviene envolver todos los listeners indiscriminadamente.

El ejemplo utiliza `once` porque tiene una finalización. En uno persistente conserva la referencia a la función vinculada para que `off()` pueda quitarla; no intentes quitarla con la función sin envolver. Al abandonar una operación por cancelación o vencimiento, retira también los listeners que ya no deben actuar. Cargar contexto no reemplaza gestionar la vida del callback.

## Por qué no usar enterWith como parche

Con un `EventEmitter` y dos listeners, el laboratorio probó una variante para cada API. Dentro de un contexto exterior `outer`, el primer emisor ejecutó un listener bajo `run({requestId:'R'}, ...)`; el segundo listener vio `outer`. En el otro emisor, el primer listener llamó a `enterWith({requestId:'E'})`; el segundo vio `E`. El orden observado al juntar las dos emisiones fue `R, outer, E, E`. Al salir del `run()` exterior, el almacén volvió a ser `undefined`.

La diferencia importa en un middleware o gancho reutilizable: que un listener configure su propio contexto no debería decidir qué interpretan los siguientes. `enterWith()` instala el contexto para el resto del tramo síncrono actual y lo que se origine desde él. `run()` hace visible dónde comienza y termina la región síncrona que enciende el contexto. La [documentación de Node.js](https://nodejs.org/docs/latest-v24.x/api/async_context.html) prefiere `run()` salvo que exista una razón concreta para escoger el otro comportamiento. Un ID que “por fin sale” después de cambiar a `enterWith()` no es señal suficiente de que la reparación sea correcta.

## Cómo encontrar la frontera en una aplicación

Traza el identificador esperado al entrar en la petición, justo antes de registrar la continuación, justo antes de emitir o resolver y al ejecutar el callback. En un diagnóstico local usa los nombres de etapa y un ID generado para la prueba; en producción no hace falta registrar datos de la petición para ver dónde cambia el ámbito. Si dispones del ID esperado por separado, compara ambos, no solo `Boolean(getStore())`. Reproduce con dos peticiones, de modo que B finalice mientras A sigue esperando. Luego invierte el orden. Si solo pruebas una petición, un valor incorrecto puede coincidir por accidente con el único contexto activo.

En un servidor o una capa adaptadora, abre el ámbito alrededor de la invocación real del siguiente manejador. Si ejecutas el trabajo primero y luego lo envuelves, ya es tarde para cambiar la creación de recursos que disparó. Si el caso mínimo con promesas nativas funciona, no culpes a `await` por proximidad: recorre colas compartidas, callbacks llamados por emisores, adaptadores con implementaciones propias de promesas o recursos asíncronos creados fuera de la petición. Esas son fronteras candidatas, no una lista de componentes defectuosos.

Cierra el contrafactual: repite los dos IDs, el orden inverso, un fallo y una cancelación. Comprueba que una operación cancelada no emite éxito tardío, que se retira el listener y que el logger fuera de contexto no reutiliza el último ID conocido. El comportamiento sin ID puede ser legítimo para un cron o el arranque; asignarle silenciosamente el de otra tarea lo vuelve ambiguo. Si realmente es un trabajo nuevo, establece un contexto propio e incluye una referencia al trabajo que lo originó solo si el modelo lo requiere.

## Qué mecanismo elegir y qué no cruza la frontera

Para logs transversales dentro de una petición, un `run()` en la entrada y lecturas en una instancia compartida evita añadir el identificador a decenas de firmas. Para pocos pasos de dominio o servicios de los que depende el resultado, pasar un ID explícito vuelve el contrato más fácil de ver y de probar en otro runtime. Es perfectamente compatible usar `AsyncLocalStorage` en el adaptador de logging e identificadores explícitos en los mensajes. No conviertas el almacén en una fuente oculta de datos de negocio.

Si controlas una frontera puntual que invoca el callback en un ámbito ajeno, usa `AsyncResource.bind()` en el punto que conoce al dueño, no en un listener global agregado cuando inicia el proceso. Para una infraestructura de tareas propia donde importan la ejecución y vida del recurso, examina `AsyncResource.runInAsyncScope()` y las reglas de limpieza de Node. Es más explícito, pero añade un contrato que habrá que mantener y probar. Si puedes transportar contexto como parte de un mensaje con campos claros, suele ser más fácil de depurar que reconstruirlo a partir de callbacks guardados.

Finalmente, `AsyncLocalStorage` no envía nada por HTTP ni transporta el contexto al otro lado de un mensaje entre procesos. En esos puntos decide qué campo serializar, cómo validarlo y qué contexto nuevo abrir del lado receptor. El ID local de logging no es por sí mismo un encabezado `traceparent` válido. Para seguir una operación entre servicios, la diferencia entre ambos mecanismos se desarrolla en la [guía de trazas HTTP con OpenTelemetry y traceparent](https://blog.osmanjimenez.dev/posts/rastrear-http-500-opentelemetry-traceparent/).

La buena señal para dar el fallo por cerrado no es que desaparezca `undefined`, sino que puedas demostrar qué operación origina cada callback, que dos IDs intercalados no se pisan y que el camino de cancelación o error no hereda el de alguien más.
