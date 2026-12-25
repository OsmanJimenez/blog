Dos componentes Angular consultan el mismo catálogo. El primero desaparece al cambiar de ruta y el segundo lo solicita cuando el usuario regresa. Si ambos utilizan `shareReplay({ bufferSize: 1, refCount: true })`, podría parecer que la respuesta desaparece cuando ya no quedan suscriptores. Esa expectativa es incorrecta en RxJS 7: si la operación terminó correctamente, el valor permanece disponible mientras se conserve la instancia compartida.

**El contador de suscriptores controla la conexión a una fuente activa, no la caducidad de una respuesta ya completada.** Por eso conviene distinguir la cancelación de trabajo pendiente, la reutilización de solicitudes terminadas y la política explícita de vigencia de los datos.

El 25 de diciembre de 2026 ejecutamos un laboratorio con Node.js 24.24.0 y RxJS 7.8.2. Veinticuatro aserciones comprobaron el número de conexiones y desconexiones, la reutilización de una respuesta completada, el reinicio después de error y el efecto de una ventana temporal. La fuente de datos del laboratorio es controlada y sintética: no utilizamos un servidor HTTP, el compilador de Angular ni un navegador. El ejemplo de integración con Angular que sigue constituye una propuesta, no una prueba de extremo a extremo.

## Dos consumidores no equivalen a dos conexiones

Según la [documentación de HttpClient](https://angular.dev/guide/http/making-requests), los observables de petición empiezan el trabajo de red al suscribirse. Suscripciones separadas a una petición no compartida pueden iniciar solicitudes independientes. Considera un componente que presenta un resumen de categorías, mientras otro construye un menú con la misma lista.

Compartir significa conectar ambos consumidores con una sola ejecución de la operación subyacente. Repetir el último valor, en cambio, significa conservar una emisión para alguien que se suscriba más tarde. Son responsabilidades relacionadas pero diferentes. Una transmisión que únicamente comparte emisiones futuras no tiene que guardar los datos anteriores.

`shareReplay` combina estas responsabilidades mediante un sujeto con memoria. El sujeto distribuye las emisiones a los consumidores existentes y conserva una cantidad determinada para suscriptores posteriores. El tamaño del búfer no es una cantidad de suscripciones; es una cantidad de valores. Si la fuente emite una lista completa, una sola posición del búfer puede guardar toda esa lista.

El contador de referencias agrega otra decisión: qué hacer si el último consumidor se marcha mientras la fuente continúa activa. En una pantalla con una conexión periódica, por ejemplo, cerrar la pantalla podría eliminar la necesidad de seguir recibiendo eventos. En una pantalla que consulta una lista estática, es posible que interese terminar una solicitud iniciada incluso si no queda nadie para mostrarla inmediatamente.

## Tres momentos que debes probar por separado

La implementación de [shareReplay en RxJS 7.8.2](https://github.com/ReactiveX/rxjs/blob/7.8.2/src/internal/operators/shareReplay.ts) configura `share` con un conector `ReplaySubject`, reinicio ante error, conservación después de completar y reinicio al quedarse sin consumidores condicionado por `refCount`. Estas opciones no son equivalentes a una invalidación general de la caché.

| Situación | refCount: true | refCount: false |
| --- | --- | --- |
| Consumidores simultáneos | Comparten la fuente | Comparten la fuente |
| Todos se van antes de completar | Desconecta y reinicia | Conserva la conexión activa |
| Se completó conservando el dato | Repite el resultado | Repite el resultado |
| La fuente falla | Permite una ejecución posterior | Permite una ejecución posterior |

Primero, si la descarga aún está pendiente y todos los componentes se desuscriben, `refCount: true` termina la conexión compartida. Si vuelven más adelante, el sujeto anterior ya no conserva los datos; una nueva suscripción vuelve a conectar con la fuente. En HttpClient, desuscribirse de una petición activa permite abortarla. Eso no garantiza que se deshagan efectos que un servidor haya iniciado antes de recibir la cancelación.

Segundo, si la fuente sigue activa y elegiste `refCount: false`, el operador no desconecta por ese motivo. Un nuevo suscriptor puede recibir el último valor almacenado y continuar con las emisiones siguientes. Para un observable que nunca termina, como un temporizador sin límite, esto podría dejar trabajo ejecutándose después de que la interfaz se haya desmontado. No equivale a una fuga probada en todas las aplicaciones: la clase de fuente y la vida de sus referencias determinan el coste.

Tercero, después de completar, ya no existe una conexión activa que cancelar. El sujeto todavía conserva el último valor y el estado de finalización. En esa situación el contador no convierte el siguiente acceso en una consulta nueva. Si la aplicación retiene una referencia al observable compartido, conserva también la posibilidad de reproducir su respuesta. Si pierde todas las referencias relevantes, ya no debería confundirse esa retención con una memoria permanente de Angular.

## La ubicación de la instancia compartida importa

Una aplicación puede añadir correctamente el operador y aun así repetir solicitudes de forma accidental. Por ejemplo, un servicio que construye el observable dentro de cada llamada a un método entrega una instancia distinta a cada consumidor. Aunque todas tengan la misma URL, sus sujetos y contadores son independientes.

En este ejemplo de integración, la propiedad del servicio conserva una instancia concreta. Usa `defer` para dejar claro qué operación se construye al establecer una nueva conexión.

```ts title="catalogo.service.ts"
import { inject, Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { defer, shareReplay } from 'rxjs';

interface Categoria {
  id: string;
  nombre: string;
}

@Injectable({ providedIn: 'root' })
export class CatalogoService {
  private readonly http = inject(HttpClient);
  readonly categorias$ = defer(() =>
    this.http.get<Categoria[]>('/api/categorias')
  ).pipe(
    shareReplay({ bufferSize: 1, refCount: true })
  );
}
```

Crear un observable sin suscribirse no envía una petición. El campo conserva la receta compartida, y una suscripción la ejecuta cuando sea necesario. Si dos componentes se suscriben simultáneamente a ese mismo campo, comparten el trabajo. Si el catálogo se recibió y completó, volver a usar el campo permite recuperar ese resultado.

No conviertas la propiedad en un getter que construya la cadena cada vez. Tampoco retornes `this.http.get(...).pipe(shareReplay(...))` desde un método invocado por distintos componentes esperando que la dirección del recurso se use como clave de agrupación. El operador no identifica peticiones equivalentes por URL o parámetros; solo conoce su conexión particular.

El [AsyncPipe](https://angular.dev/api/common/AsyncPipe) puede administrar la suscripción de una plantilla y retirarla cuando se destruye el componente o cambia su expresión de origen. Pero esa desuscripción es solo una salida de un consumidor. No controla qué referencias conserva el servicio ni cómo decide completar la fuente compartida.

## Laboratorio reproducible: desconexión frente a finalización

Usaremos un observable que registra cuántas veces se establece el trabajo y cuántas veces se ejecuta su función de limpieza. Así no necesitamos depender del tiempo de una red real ni introducir pausas para intentar reproducir una carrera. El método `emit` controla manualmente el instante de una emisión; `complete` y `fail` permiten distinguir los estados terminales.

Instala la versión exacta:

```bash
mkdir rx-cache-lab
cd rx-cache-lab
npm install --save-exact rxjs@7.8.2
```

Guarda y ejecuta este archivo:

```js title="lab.mjs"
import assert from 'node:assert/strict';
import { Observable, ReplaySubject, share, shareReplay } from 'rxjs';

function fixture() {
  let starts = 0, stops = 0, current;
  const source = new Observable(s => {
    starts++;
    current = s;
    return () => stops++;
  });
  return {
    source,
    counts: () => [starts, stops],
    emit: v => current.next(v),
    complete: () => current.complete(),
    fail: () => current.error(new Error('fallo'))
  };
}
function collect(o) {
  const seen = [];
  const sub = o.subscribe({
    next: v => seen.push(v),
    complete: () => seen.push('complete'),
    error: () => seen.push('error')
  });
  return { seen, sub };
}
for (const refCount of [true, false]) {
  const f = fixture();
  const shared = f.source.pipe(shareReplay({bufferSize: 1, refCount}));
  const a = collect(shared), b = collect(shared);
  assert.deepEqual(f.counts(), [1,0]);
  f.emit('dato');
  a.sub.unsubscribe(); b.sub.unsubscribe();
  assert.deepEqual(f.counts(), [1, refCount ? 1 : 0]);
  const c = collect(shared);
  assert.deepEqual(c.seen, refCount ? [] : ['dato']);
  assert.deepEqual(f.counts(), refCount ? [2,1] : [1,0]);
  f.complete();
  c.sub.unsubscribe();
  const g = fixture();
  const http = g.source.pipe(shareReplay({bufferSize: 1, refCount}));
  const first = collect(http);
  g.emit('respuesta'); g.complete();
  assert.deepEqual(first.seen, ['respuesta','complete']);
  assert.deepEqual(g.counts(), [1,1]);
  assert.deepEqual(collect(http).seen, ['respuesta','complete']);
  assert.deepEqual(g.counts(), [1,1]);
  console.log({refCount, during: f.counts(), afterComplete: g.counts()});
}
const e = fixture();
const cached = e.source.pipe(shareReplay({bufferSize:1, refCount:true}));
const first = collect(cached);
e.fail();
assert.deepEqual(first.seen,['error']);
const second = collect(cached);
assert.deepEqual(e.counts(),[2,1]);
e.emit('ok'); e.complete();
assert.deepEqual(second.seen,['ok','complete']);

const f = fixture();
const immediate = f.source.pipe(share({
  connector: () => new ReplaySubject(1),
  resetOnComplete: true,
  resetOnError: true,
  resetOnRefCountZero: true
}));
collect(immediate); f.emit('a'); f.complete();
const next = collect(immediate);
assert.deepEqual(next.seen,[]);
assert.deepEqual(f.counts(),[2,1]);
next.sub.unsubscribe();
const ttl = fixture();
let now = 0;
const expiring = ttl.source.pipe(shareReplay({bufferSize:1, windowTime:10, refCount:true, scheduler:{now:()=>now}}));
collect(expiring); ttl.emit("dato"); ttl.complete();
assert.deepEqual(collect(expiring).seen,["dato","complete"]);
now=11;
assert.deepEqual(collect(expiring).seen,["complete"]);
assert.deepEqual(ttl.counts(),[1,1]);
console.log("24 assertions passed");
```

```bash
node lab.mjs
```

En la ejecución observamos:

```text
{ refCount: true, during: [ 2, 2 ], afterComplete: [ 1, 1 ] }
{ refCount: false, during: [ 1, 1 ], afterComplete: [ 1, 1 ] }
24 assertions passed
```

Cada pareja contiene las conexiones iniciadas y sus limpiezas. En el primer caso se producen dos conexiones durante la prueba de la fuente activa porque ambos consumidores se retiran y la siguiente suscripción reinicia el trabajo. Con `refCount: false` se mantiene una sola conexión hasta la finalización explícita de la fuente.

En ambos ejercicios de respuesta completada se produce una única conexión; se ejecuta la limpieza una sola vez y el consumidor posterior recibe exactamente la respuesta seguida por la notificación de finalización. Esto demuestra directamente por qué no basta con activar el contador para volver a solicitar un recurso al regresar a una vista.

La prueba también fuerza un error. Tras recibir la notificación de error el primer consumidor termina. Una nueva suscripción provoca una segunda conexión, que puede completar correctamente. No significa que el operador reintente automáticamente la primera suscripción: la decisión de crear esa segunda suscripción permanece en la aplicación. Colocar `catchError` antes del operador y transformar un fallo en un valor seguido de finalización, por ejemplo, puede conservar ese valor alternativo como si fuera una respuesta válida.

La fuente de este laboratorio emite y completa de forma controlada mientras queda un observador suscrito. No extrapoles los resultados a fuentes con interferencias, como operadores que cancelan la suscripción inmediatamente después del primer valor antes de que el origen termine. Con `take(1)` colocado después del operador compartido, el contador puede alcanzar cero en el instante de dicha emisión; el orden de esos momentos importa. Si ese es tu flujo real, reproduce esa secuencia específicamente en tus pruebas.

## Por qué windowTime no es un TTL de consulta

En el último caso del laboratorio se pasa un proveedor de tiempo sintético y una ventana de diez unidades. Tras avanzar el reloj de cero a once, el consumidor tardío ya no recibe el valor original, pero sí la notificación de finalización. No aparece una segunda conexión.

Este detalle invalida un patrón frecuente: confiar en `windowTime` para que el valor se descargue automáticamente al pasar un plazo. La ventana controla cuáles emisiones conserva el [ReplaySubject](https://rxjs.dev/api/index/class/ReplaySubject). No elimina por sí sola la finalización del sujeto compartido. Un consumidor tardío puede recibir una secuencia vacía que termina inmediatamente.

La diferencia es particularmente importante cuando se convierte el flujo a una promesa que exige recibir al menos un valor. Una secuencia completada sin emisiones no equivale a una respuesta HTTP vacía: la aplicación no realizó la consulta. Conviene revisar el estado de finalización además de los datos mostrados, especialmente si el componente interpreta una lista todavía no cargada como una lista sin elementos.

Para expresar un plazo de reutilización de respuesta necesitas una transición que permita establecer otra conexión después de expirar. El operador [share](https://rxjs.dev/api/operators/share) separa esa política de la elección del conector. Por ejemplo, puedes definir un reinicio inmediato tras completar:

```ts
const compartido$ = fuente$.pipe(
  share({
    connector: () => new ReplaySubject(1),
    resetOnComplete: true,
    resetOnError: true,
    resetOnRefCountZero: true
  })
);
```

En el laboratorio esta variante inicia otra conexión cuando llega un consumidor después de completar. Si en cambio quieres conservar una respuesta durante treinta segundos, la API permite expresar un reinicio diferido mediante una función notificadora, por ejemplo `resetOnComplete: () => timer(30000)`. Esa variante es una propuesta de integración, no se ejecutó en el experimento. El plazo se refiere al momento de finalización, no al último acceso del consumidor. Y el reinicio elimina el estado compartido anterior; solo una suscripción posterior vuelve a activar la operación. No es una actualización en segundo plano.

## Cómo elegir una política de datos

Para catálogos de referencia poco cambiantes, compartir un resultado completado puede ser suficiente. La responsabilidad del servicio es saber cuándo deja de ser válida la información. En lugar de guardar siempre el resultado por el resto de la sesión, puedes exponer una operación de actualización que reemplace la instancia compartida. Las suscripciones que ya existen no se transfieren automáticamente a la nueva instancia. Si la interfaz necesita continuar escuchando actualizaciones, debe recibir una secuencia que represente esos cambios.

En un recurso controlado por un filtro de búsqueda, una política más explícita es mantener el filtro como flujo de entradas y utilizar `switchMap` para crear una nueva operación cuando cambie. En ese diseño, el operador compartido normalmente se coloca después de la selección de solicitudes para compartir la operación completa. A diferencia del caso de una petición única que completa, el flujo que escucha filtros puede permanecer abierto. Un cambio puede cancelar el trabajo anterior. Encontrarás un ejemplo complementario en la [guía de búsqueda remota con Angular y RxJS](/posts/angular-signals-rxjs-busqueda-remota-switchmap/).

Cuando necesites conservar múltiples consultas por clave, la identidad de los recursos también debe ser explícita. Considera idioma, parámetros, permisos y cualquier otra dimensión que cambie la respuesta. No permitas que una estructura compartida a nivel de aplicación reproduzca datos de una sesión previa después de cambiar de usuario. Invalidar un catálogo visible no es lo mismo que vaciar todas las respuestas derivadas de una identidad anterior. Define el límite del servicio, el de sus claves y el momento de invalidación de acuerdo con estos requisitos.

En sistemas con información sensible o variable, una política de reenviar una petición después de terminar puede ser más útil que guardar toda respuesta. Si el servidor ofrece validación de caché HTTP, el cliente puede delegar cierta parte de la vigencia al protocolo; eso no elimina la necesidad de controlar referencias ya almacenadas en JavaScript.

## Comprobaciones para una revisión de código

Empieza por identificar si la fuente es realmente finita. Una llamada a HttpClient generalmente completa después de entregar la respuesta, pero envolverla en un observable de filtros o recargas puede producir una fuente que permanece abierta. Comprueba el comportamiento de los interceptores o transformaciones de tu aplicación antes de establecer una regla general.

A continuación, instrumenta el lado anterior al operador compartido. Registrar una suscripción después del operador solo indica cuántos consumidores hay, no cuántas veces se ejecuta la operación de origen. En una prueba Angular con su backend de testing puedes contar solicitudes esperadas, provocar la respuesta o un error y controlar cuándo se retiran los componentes. Es una extensión propuesta para adaptar el laboratorio al código real; aquí no se ejecutaron esas pruebas Angular.

Incluye al menos cinco secuencias: consumidores simultáneos, salida de todos antes de responder, regreso después de completar, regreso después de fallar y retorno después del plazo de vigencia. No basta con ver que ambas pantallas muestran el mismo dato: también interesa que la conexión se abra y cierre en los momentos esperados.

Finalmente, documenta la vida del resultado y no solo los operadores que lo producen. Una cadena con `shareReplay` puede ahorrar conexiones duplicadas y ser completamente apropiada. La decisión de mantener en memoria un valor completado, cancelar trabajo pendiente o volver a consultar cuando se vence un plazo pertenece a la política del servicio. Una prueba de conexiones y finalizaciones permite comprobar cada una sin confundirla con las otras.
