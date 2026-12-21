Si un proceso de Node.js recorre páginas hasta encontrar una coincidencia, puede salir con `break` sin pedir la siguiente. Si la fuente es un generador asíncrono, `for await...of` llama a `return()` al salir anticipadamente y espera su resultado. Un `finally` que libera el recurso del productor termina antes de que el programa siga por debajo del bucle. Pero si sustituyes el bucle por una llamada suelta a `next()`, ese cierre deja de ser automático. Y ni siquiera un `return()` explícito interrumpe por sí solo un `await` que ya está esperando dentro de un generador nativo.

Las cuatro situaciones se probaron en Node.js 24.24.0 con dos páginas en memoria y una promesa controlada. No se usó una base de datos, un servidor HTTP ni una biblioteca de paginación: el resultado explica el protocolo del lenguaje, no demuestra cómo un controlador concreto libera sus conexiones.

## El generador es dueño del recurso que abre

Imagina una herramienta interna que lee un catálogo por páginas y busca el primer registro que cumple un predicado. El consumidor solo sabe que recibe páginas. No debería tener que entender los detalles de un cursor remoto, un descriptor o una suscripción para poder dejar de leer. El productor conoce cómo abrió el recurso y cómo cerrarlo; por eso encierra la producción en un `try` y hace el cierre en `finally`. La búsqueda puede terminar al encontrar un elemento sin exigir que el generador agote las páginas disponibles.

El punto de adquisición también importa. Al invocar una función `async function*`, obtienes el iterador sin ejecutar su cuerpo. Si abres un cursor dentro de ese cuerpo, no se abre hasta que alguien empieza a leerlo. Si lo abres antes, en la función que fabrica el iterador, ya tienes un recurso aunque no se llame a `next()`. En ese diseño, el cierre no puede depender solo de un `finally` que todavía no se ha alcanzado. El laboratorio verifica explícitamente el caso de un generador que se cierra sin arrancar.

No confundas la promesa que entrega una página con la que confirma el cierre. Una confirma que salió un valor; la otra, que ha terminado el paso de finalización solicitado. Si después de salir del bucle necesitas devolver la conexión al pool para atender otra tarea, espera el cierre de verdad. Lanzar la limpieza dentro de `finally` sin `await` deja ambas operaciones solapadas, incluso si usaste el bucle correcto.

## Laboratorio: cuatro rutas de salida sin red

Guarda este archivo como `cierre.mjs` y ejecuta `node cierre.mjs`. Las marcas de apertura y cierre representan el recurso; la comprobación con `setImmediate` da un turno al event loop sin depender de cuánto tarda una red imaginaria. Ninguna parte del laboratorio necesita instalar paquetes.

```js
import assert from 'node:assert/strict';

async function* pages(log, gate = Promise.resolve()) {
  log.push('open');
  try {
    await gate;
    log.push('page:1');
    yield 'A';
    log.push('page:2');
    yield 'B';
  } finally {
    log.push('closing');
    await Promise.resolve();
    log.push('closed');
  }
}

let log = [];
for await (const page of pages(log)) {
  assert.equal(page, 'A');
  break;
}
log.push('after');
assert.deepEqual(log, ['open','page:1','closing','closed','after']);
console.log('break', ...log);

log = [];
const manual = pages(log);
await manual.next();
assert.deepEqual(log, ['open','page:1']);
await manual.return();
assert.deepEqual(log, ['open','page:1','closing','closed']);
assert.equal((await manual.next()).done, true);
console.log('manual', ...log);

log = [];
const neverStarted = pages(log);
await neverStarted.return();
assert.deepEqual(log, []);
console.log('unstarted', log.length);

log = [];
const { promise, resolve } = Promise.withResolvers();
const blocked = pages(log, promise);
const reading = blocked.next();
let returned = false;
const closing = blocked.return().then(result => {
  returned = true;
  return result;
});
await new Promise(resolve => setImmediate(resolve));
assert.equal(returned, false);
assert.deepEqual(log, ['open']);
resolve();
assert.deepEqual(await reading, { value: 'A', done: false });
assert.equal((await closing).done, true);
assert.deepEqual(log, ['open','page:1','closing','closed']);
console.log('queued', ...log);
```

En Node.js 24.24.0 se imprimió:

```text
break open page:1 closing closed after
manual open page:1 closing closed
unstarted 0
queued open page:1 closing closed
```

La primera línea no solo dice que se ejecutó `finally`: comprueba que `closed` está antes de `after` y que nunca se pidió `page:2`. En la segunda línea el programa ejecuta el mismo cierre, pero la aserción intermedia constata que no sucede al recibir el primer valor: lo provoca `await manual.return()`. La tercera línea distingue un recurso que nunca se abrió de uno que se abrió y se cerró muy rápido. La última muestra una petición de cierre que espera su turno, no una operación que desaparece cuando se invoca el método.

## Qué está esperando realmente el bucle

Un iterador asíncrono entrega objetos con `value` y `done` mediante una promesa. Para el bucle, un valor con `done: false` significa que todavía puede pedir más; no significa que lo vaya a hacer. Si el cuerpo encuentra la coincidencia y ejecuta `break`, el algoritmo de cierre busca `return` en el iterador e invoca ese método si existe. El resultado asíncrono se espera antes de que el control continúe. Esta es la razón por la que el mismo patrón funciona cuando la devolución del recurso no es inmediata.

El caso de agotamiento es distinto: cuando `next()` señala `done: true`, el bucle termina normalmente. No interpreta el final natural como una orden independiente para llamar a `return()`. En un generador con el bucle de producción dentro de `try`, el cuerpo sale y ejecuta `finally` antes de terminar. En un iterador escrito a mano, ese desenlace debe quedar cubierto por su propia implementación. Si has delegado toda la limpieza al método `return`, comprueba también que la ruta que devuelve `done: true` libera lo que abrió.

Una excepción en la lógica del consumidor también es una salida anticipada del cuerpo. No la confundas con una promesa rechazada por `next()`: allí falla la obtención del valor, no el procesamiento de una página ya entregada. Un productor con recursos debe gestionar sus propios fallos, no contar con que el consumidor siempre alcance el cuerpo del bucle o que emita una segunda petición para limpiarlos. Además, en iteradores asíncronos escritos a mano, `return` es opcional: el consumidor puede pedir cierre, pero no agregar un mecanismo de limpieza que la fuente nunca implementó.


## Cerrar un generador no es interrumpir una lectura

En el último caso del laboratorio, `next()` llega a `await gate` y queda a la espera. La llamada a `return()` sucede mientras esa lectura está activa, pero el generador procesa sus peticiones en cola. En un turno posterior aún no se resolvió el cierre. Solo cuando el programa abre la compuerta, la lectura previa entrega `A`, la orden posterior pasa al frente y se ejecuta `finally`. No hay una segunda página porque no se pidió otro `next()`.

En un generador que espera un servicio remoto, esa distinción separa dos responsabilidades. `return()` expresa que ya no quieres seguir recorriendo la secuencia y permite completar la liberación. Un `AbortSignal`, si la API de lectura lo admite, solicita que se cancele la operación en curso. Si creas tu propio adaptador, pasa esa señal hasta la operación que realmente espera. Un controlador guardado solo en el componente superior no aporta nada si la consulta o la lectura no lo recibe. En el caso de una API que no ofrece cancelación, define un límite en esa capa si está disponible y documenta qué ocurre con la lectura que se queda en curso; no prometas un cierre inmediato con una herramienta que no lo puede producir.

Este caso también aclara por qué un `Promise.race` con un temporizador no sustituye la cancelación. La carrera decide qué promesa ve primero el consumidor; la otra operación puede seguir ocupando un recurso. Si abandonas la promesa de `next()` como si hubiera terminado, puedes dejar tanto una lectura pendiente como un cierre detrás de ella. Admite que un plazo controla la espera de tu código, no necesariamente el trabajo del proveedor, y observa ambos resultados por separado cuando diseñes una prueba.

La ruta práctica para un endpoint que ya no necesita resultados sería pedir primero la cancelación de la lectura cooperativa y luego esperar que finalice el productor. Aquí es una propuesta de integración, no un resultado medido con un cliente HTTP. Comprueba en el adaptador real qué ocurre si se cancela antes de abrir, durante la consulta y después de recibir una página. En el caso de un recurso compartido, no uses la misma señal para abortar inadvertidamente las búsquedas de otros consumidores.

## Cuándo tomar el control manual del iterador

Elige `for await...of` si basta con consumir en orden hasta que se agoten los datos o se cumpla una condición. No hay necesidad de duplicar a mano el protocolo de cierre para buscar la primera coincidencia o para procesar páginas hasta un límite. Una devolución desde la función que contiene el bucle también sale anticipadamente. Si pasas el iterador a otra capa que solo lo almacena y nunca lo consume, en cambio, no hay un bucle que se encargue de nada.

El control manual puede valer la pena cuando intercalas avances de varias fuentes o cuando la aplicación necesita pedir exactamente un paso por interacción. Si esa capa es la que adquiere y conserva el iterador, también tiene que decidir cuándo deja de utilizarlo, incluso al fallar una operación entre páginas. Un bloque de limpieza explícito puede esperar `return()` cuando la fuente lo ofrece. No lo pongas alrededor de un solo paso si la interfaz necesita reutilizar el mismo iterador más adelante: eso lo cerraría justo cuando intentas mantenerlo para la siguiente interacción. Expresa el ciclo de vida en la interfaz, por ejemplo mediante operaciones distintas para avanzar y para abandonar.

Una alternativa es no devolver un iterador y ofrecer una función que busque la primera coincidencia, con el recurso completamente contenido en esa llamada. Conviene si la mayoría de los consumidores solo quiere un resultado y no hace falta coordinar la paginación externamente. Mantiene la cancelación y el cierre cerca del proveedor, a cambio de una interfaz menos flexible. Otra es ofrecer una lectura paginada sin sesión retenida entre solicitudes, si el proveedor lo permite. Elimina la necesidad de cerrar un cursor compartido, pero obliga a definir orden, continuidad y comportamiento frente a cambios en los datos. Cambiar el protocolo no arregla por sí solo esos requisitos.

## Cómo revisar el contrato en una prueba de integración

Prueba el caso en el que el primer resultado es suficiente. El éxito no es solo devolver el dato correcto: la fuente no debería emitir otra petición, el recurso debería quedar liberado una sola vez y la operación no debería terminar antes de que el cierre concluya. En una prueba con un adaptador real puedes contar lecturas y cierres sin depender de una duración exacta, retrasando la liberación con un mecanismo controlable y verificando que la operación de arriba todavía no ha terminado. Añade también un caso que consume hasta el final; exigir un `return()` allí prueba la forma del algoritmo equivocado en vez de la propiedad que importa.

Prueba por separado la cancelación con una lectura ya iniciada. Haz visible la marca de «lectura iniciada» antes de activar la señal para no probar por accidente un aborto anterior a la adquisición. Después comprueba el error o resultado documentado por tu API y que la sesión se libera. No llames a `return()` varias veces para simular que el cierre es fiable; comprueba qué hace tu adaptador si el consumidor y otra capa lo intentan simultáneamente, sobre todo si su método no es el nativo del generador. Decide también qué error conservar si falla tanto el trabajo principal como la liberación. El cierre fallido debe poder observarse sin sustituir silenciosamente la causa del fallo original.

Evita emitir valores desde el `finally` destinado a liberar recursos. Un `yield` allí puede suspender el generador otra vez, y un único `return()` puede entregar un resultado con `done: false` en lugar de terminar todo el generador. Registra lo necesario y espera la limpieza, sin introducir una segunda etapa de consumo. Si necesitas informar qué se descartó o por qué se interrumpió el trabajo, hazlo mediante un resultado o evento explícito, no a través de páginas entregadas después de que el consumidor pidió dejar de leer.

El [artículo sobre `pipeline()` y cancelación de streams](/posts/node-stream-pipeline-backpressure-cancelar/) aborda otra capa: el ciclo de vida de un canal de Node que conecta productores y destinos. Aquí, la decisión precede a elegir un stream: determina quién libera un generador al dejar de consumir y cómo se cancela la operación subyacente si ya está esperando. Un buen caso de prueba demuestra las dos propiedades por separado. Si solo comprueba que llegó la primera página, todavía no dice nada sobre el recurso que quedó detrás.

## Fuentes y referencias

- [ECMAScript: AsyncIteratorClose](https://tc39.es/ecma262/2026/multipage/abstract-operations.html#sec-asynciteratorclose)
- [ECMAScript: semántica de la iteración](https://tc39.es/ecma262/2026/multipage/ecmascript-language-statements-and-declarations.html#sec-runtime-semantics-forinofbodyevaluation)
- [ECMAScript: return de un generador asíncrono](https://tc39.es/ecma262/2026/multipage/control-abstraction-objects.html#sec-asyncgenerator-prototype-return)
- [Node.js 24: AbortSignal](https://nodejs.org/docs/latest-v24.x/api/globals.html#class-abortsignal)
