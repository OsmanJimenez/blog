Si una ruta de Angular tiene un `canActivate` que devuelve `false`, su resolver no necesita solicitar los datos de la pantalla: el permiso se decide antes de la resolución. Si el guard permite entrar y el resolver queda esperando, una nueva navegación puede cancelar esa transición y desuscribir el observable pendiente. Eso no significa que cualquier operación subyacente se deshaga. Una promesa ya iniciada puede seguir ejecutándose aunque el Router haya descartado su resultado.

En un laboratorio con **Angular Router 22.3.4, RxJS 7.8.2, Node.js 24.24.0 y JSDOM 28.1.0** comprobamos estas distinciones mediante 37 aserciones: rechazo del guard, primera emisión sin completar, sustitución de una navegación, resolver vacío, error, emisión de `null`, redirección y promesa tardía. Se ejecutó el Router real con componentes mínimos y un DOM emulado, no una función que imita el Router. No se hicieron solicitudes de red ni se evaluaron gestos, historial real de un navegador, renderizado en servidor o WebViews.

## Dos decisiones que no deberían confundirse

Imagina una aplicación de catálogo donde se puede abrir el detalle de una pieza reservada para usuarios autorizados. Hay una consulta ligera de sesión y otra que devuelve el detalle de la pieza. Aunque las dos puedan ser asíncronas, contestan preguntas diferentes:

| Pregunta | Lugar | Resultado esperado |
|---|---|---|
| ¿El usuario puede intentar abrir esta ruta? | Guard | Permitir, impedir o redirigir |
| ¿Qué datos imprescindibles hacen falta para entrar? | Resolver | Entregar un valor o redirigir |
| ¿Qué información puede aparecer después de entrar? | Componente o servicio de carga reactiva | Estados de carga, datos, vacío y error |
| ¿La API concede acceso a ese recurso? | Servidor | Autorizar cada operación según sus propias reglas |

La [guía oficial de guards](https://angular.dev/guide/routing/route-guards) distingue, entre otros casos, `canActivate` para controlar el acceso a una ruta y `canDeactivate` para comprobar si es posible abandonar una pantalla. `canMatch` tiene otro propósito: puede excluir una configuración del proceso de reconocimiento y dejar que el Router pruebe otras rutas. Aquí nos centramos en `canActivate`; un rechazo de `canMatch` no tiene necesariamente el mismo desenlace.

El guard del cliente no constituye una autorización de seguridad. Una persona puede llamar directamente a la API sin pasar por tu aplicación Angular. El servidor sigue siendo responsable de comprobar identidad, permisos y alcance sobre la pieza solicitada. Tampoco conviene que un guard acceda a datos sensibles para decidir si el usuario debería poder recibirlos: esa verificación pertenece al servicio que los entrega.

Por su parte, la [guía de resolvers](https://angular.dev/guide/routing/data-resolvers) los utiliza para resolver información antes de activar la ruta. El beneficio es que el componente puede partir de un contrato de entrada conocido. El coste es que esa solicitud entra en el camino crítico de la navegación.

## Divide el contrato y deja que el Router controle la transición

Esta configuración representa el caso de catálogo. Los servicios son ilustrativos: `Sesion` devuelve el permiso de consulta y `Catalogo` obtiene un detalle del servidor. El ejemplo no define un modelo de autorización real.

```ts title="catalogo.routes.ts"
import { inject } from '@angular/core';
import { CanActivateFn, ResolveFn, Routes, Router } from '@angular/router';
import { map } from 'rxjs';
import { Sesion } from './sesion';
import { Catalogo, type Pieza } from './catalogo';
import { Detalle } from './detalle';

export const accesoCatalogo: CanActivateFn = () => {
  const sesion = inject(Sesion);
  const router = inject(Router);
  return sesion.puedeConsultar().pipe(
    map(permitido => permitido ? true : router.parseUrl('/inicio')),
  );
};

export const piezaResolver: ResolveFn<Pieza> = route => {
  return inject(Catalogo).obtener(route.paramMap.get('id')!);
};

export const rutas: Routes = [{
  path: 'piezas/:id',
  component: Detalle,
  canActivate: [accesoCatalogo],
  resolve: { pieza: piezaResolver },
}];
```

El guard devuelve el árbol de URL para que el Router decida el cambio de destino, en lugar de llamar a `navigate()` como efecto secundario y devolver un booleano contradictorio. El resolver devuelve la consulta al Router, sin suscribirse por su cuenta. Es importante que la API de `Catalogo` conserve ese contrato: si el servicio iniciara otra suscripción internamente y devolviera un observable independiente, la cancelación de este último no controlaría la operación original.

Angular ejecuta las comprobaciones de guard requeridas para esa navegación antes de iniciar su fase de resolución. Que exista ese orden entre fases no significa que sea seguro escribir varios guards en un arreglo y hacer que el segundo dependa de un efecto secundario del primero. Si dos verificaciones realmente dependen entre sí, conviene expresar esa relación en un único flujo o mediante un contrato de servicio bien definido.

## Qué muestran los eventos cuando se interrumpe el flujo

Registrar únicamente si `navigateByUrl()` devuelve `true` o `false` deja demasiadas situaciones sin distinguir. La [documentación del ciclo de vida](https://angular.dev/guide/routing/lifecycle-and-events) describe eventos de reconocimiento, comprobación y resolución, además de los desenlaces. Registra el identificador de navegación, no solo la URL: se puede visitar el mismo destino varias veces y obtener resultados distintos.

En los casos que probamos, estos son los finales que distinguen las causas:

- `NavigationCancel` con `GuardRejected`: un guard impidió la activación.
- `NavigationCancel` con `NoDataFromResolver`: una fuente de resolución terminó sin aportar el valor requerido.
- `NavigationCancel` con `SupersededByNewNavigation`: llegó una transición más reciente y sustituyó a esta.
- `NavigationCancel` con `Redirect`: existe otro destino de navegación, por ejemplo el que devuelve un guard mediante un `UrlTree`.
- `NavigationError`: la navegación encontró un error inesperado, como una excepción del resolver.

Los nombres corresponden a [NavigationCancellationCode](https://angular.dev/api/router/NavigationCancellationCode). No utilices el texto descriptivo de `reason` como contrato de negocio: puede cambiar entre versiones. Y no trates todos esos desenlaces como averías del servidor. Cuando alguien abre una pieza y cambia inmediatamente a otra, descartar la carga anterior suele ser el comportamiento que se busca.

Si muestras un indicador global durante la resolución, también debes cerrarlo al cancelar o fallar. No basta con apagarlo al recibir `ResolveEnd`, porque este no se emite en todas las cancelaciones. Además, vincular el estado al identificador evita que el desenlace de una transición antigua apague el indicador correspondiente a la nueva. En una interfaz que comienza a mostrar carga desde `NavigationStart`, considera igualmente los eventos terminales de navegación omitida; no hagas depender el indicador de que todos los intentos se activen.

## La primera emisión permite entrar; EMPTY no es null

El último dato no es necesariamente el que importa al Router. En nuestra versión probada, un observable que entrega una pieza y luego permanece abierto permite completar la navegación. El Router toma el primer resultado y libera su suscripción. La [distribución JavaScript de Angular Router 22.3.4](https://unpkg.com/@angular/router@22.3.4/fesm2022/_router-chunk.mjs), examinada en el paquete instalado, utiliza `first()` durante la resolución de cada clave.

Esto tiene consecuencias si se pretende utilizar un observable de estado de la aplicación como resolver. Si un `BehaviorSubject` empieza con un objeto que representa «todavía cargando», ese estado inicial podría considerarse el resultado. No debes esperar que el Router analice si el valor es adecuado para tu dominio. Si necesitas esperar por un dato definitivo, expresa esa condición explícitamente y define qué pasa cuando no llega.

Tampoco es equivalente devolver `of(null)` y devolver `EMPTY`. En el primer caso se produjo un valor válido desde el punto de vista del mecanismo de entrega, aunque para el componente quizá no represente una pieza utilizable. En el segundo, no se produjo ningún valor. Nuestra prueba confirmó que el primero permitió entrar y el segundo canceló la transición con `NoDataFromResolver`. Decide si la ausencia es un caso visible, un error recuperable o una redirección; no escondas la decisión tras nombres ambiguos.

Una fuente que nunca emite y tampoco termina puede mantener bloqueada la ruta hasta que ocurra una cancelación u otro evento que termine el flujo. No diseñes esa espera sin límite. Si es imprescindible cargar la pieza, establece una política de timeout, diagnóstico y recuperación acorde con las características de esa API.

## Laboratorio reproducible sin backend

Para repetir la prueba, crea un directorio independiente. Angular usa JIT y un DOM emulado en este ejemplo; no hace falta transformar tu propia aplicación a JSDOM. Mantén fijas las versiones para poder comparar.

```bash
mkdir angular-router-lab
cd angular-router-lab
npm init -y
npm install --save-exact @angular/core@22.3.4 \
  @angular/common@22.3.4 @angular/router@22.3.4 \
  @angular/platform-browser@22.3.4 @angular/compiler@22.3.4 \
  rxjs@7.8.2 jsdom@28.1.0 tslib@2.8.1
```

Guarda el siguiente programa como `lab.mjs`. No utiliza retrasos aleatorios para decidir cuándo cancelar: cada prueba espera una señal de que ya existe una suscripción o una promesa antes de iniciar el desplazamiento siguiente. Se desactiva la navegación inicial automática para comenzar siempre desde un punto explícito.

```js title="lab.mjs"
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';

const dom = new JSDOM('<app-root></app-root>', {url: 'http://localhost/'});
for (const key of ['window','document','Node','Element','HTMLElement','Event','history','location','navigator']) {
  Object.defineProperty(globalThis,key,{value:key==='window'?dom.window:dom.window[key], configurable:true});
}
await import('@angular/compiler');
const { Component, inject, provideZonelessChangeDetection } = await import('@angular/core');
const { bootstrapApplication } = await import('@angular/platform-browser');
const { Router, RouterOutlet, provideRouter, withDisabledInitialNavigation, NavigationCancel,
        NavigationCancellationCode, NavigationEnd, NavigationError, ResolveStart,
        ResolveEnd } = await import('@angular/router');
const { Observable, EMPTY, of } = await import('rxjs');

class Shell {}
Component({selector:'app-root',template:'<router-outlet />',imports:[RouterOutlet]})(Shell);
class Page {}
Component({selector:'app-page',template:'<p>ejemplo</p>'})(Page);

let calls = 0, subscribing = 0, disposals = 0, observer, ready, readyPromise;
const promiseValues = [];
let settle, promiseReady;
const promiseReadyPromise = new Promise(r => promiseReady = r);
const seen = [];
const app = await bootstrapApplication(Shell, {
  providers: [
    provideZonelessChangeDetection(),
    provideRouter([
    {path:'inicio',component:Page}, {path:'otra',component:Page},
    {path:'bloqueada',component:Page,canActivate:[()=>false],resolve:{data:()=>{calls++; return 1;}}},
    {path:'lenta',component:Page,canActivate:[()=>true],resolve:{data:()=>new Observable(s=>{
      subscribing++; observer=s; ready(); return ()=>{disposals++;}
    })}},
    {path:'vacia',component:Page,resolve:{data:()=>EMPTY}},
    {path:'nula',component:Page,resolve:{data:()=>of(null)}},
    {path:'redirigida',component:Page,canActivate:[()=>inject(Router).parseUrl('/inicio')],resolve:{data:()=>{calls++;return 1;}}},
    {path:'error',component:Page,resolve:{data:()=>{throw Error('fallo sintético');}}},
    {path:'promesa',component:Page,resolve:{data:()=>new Promise(r=>{settle=()=>{promiseValues.push('terminó');r('valor tardío')};promiseReady();})}},
    ], withDisabledInitialNavigation())
  ]
});
const router=app.injector.get(Router);
const unsubscribe=router.events.subscribe(e=>seen.push(e));
function lastEvent(type,url) {return seen.findLast(e=>e instanceof type && e.url===url);}
function assertCancel(url,code){assert.equal(lastEvent(NavigationCancel,url)?.code,code);}
const setReady=()=>{readyPromise=new Promise(r=>ready=r);};

try{
  // Explicit initialization; await actual completion.
  assert.equal(await router.navigateByUrl('/inicio'),true);
  assert.equal(router.url,'/inicio');

  // Guard prevents resolver execution.
  assert.equal(await router.navigateByUrl('/bloqueada'),false);
  assert.equal(calls,0);
  assertCancel('/bloqueada',NavigationCancellationCode.GuardRejected);
  assert.equal(lastEvent(ResolveStart,'/bloqueada'),undefined);

  // First value suffices; source does not need to complete.
  setReady();
  const first = router.navigateByUrl('/lenta');
  await readyPromise;
  assert.equal(router.url,'/inicio');
  observer.next('primero');
  assert.equal(await first,true);
  assert.equal(router.routerState.snapshot.root.firstChild.data.data,'primero');
  assert.equal(disposals,1);
  assert.equal(observer.closed,true);
  assert.ok(lastEvent(ResolveEnd,'/lenta'));

  // Cancel an in-flight resolver by requesting another route.
  await router.navigateByUrl('/inicio');
  setReady();
  const pending= router.navigateByUrl('/lenta');
  await readyPromise;
  const prev=observer;
  const next=router.navigateByUrl('/otra');
  assert.equal(await pending,false);
  assert.equal(await next,true);
  assertCancel('/lenta',NavigationCancellationCode.SupersededByNewNavigation);
  assert.equal(disposals,2);
  assert.equal(prev.closed,true);
  prev.next('ignorado');
  assert.equal(router.url,'/otra');
  assert.equal(lastEvent(NavigationEnd,'/lenta')?.id===lastEvent(NavigationCancel,'/lenta')?.id,false);

  // EMPTY and exceptions are different.
  assert.equal(await router.navigateByUrl('/vacia'),false);
  assertCancel('/vacia',NavigationCancellationCode.NoDataFromResolver);
  assert.equal(router.url,'/otra');
  await assert.rejects(router.navigateByUrl('/error'),/fallo sintético/);
  assert.ok(lastEvent(NavigationError,'/error'));
  assert.equal(router.url,'/otra');

  // A null emission is not the same as EMPTY.
  assert.equal(await router.navigateByUrl('/nula'),true);
  assert.equal(router.routerState.snapshot.root.firstChild.data.data,null);

  // Redirect returns a URL tree; the blocked target never resolves.
  assert.equal(await router.navigateByUrl('/redirigida'),true);
  assertCancel('/redirigida',NavigationCancellationCode.Redirect);
  assert.equal(calls,0);
  assert.equal(router.url,'/inicio');

  // Promise still produces its side effect after navigation superseded.
  const work=router.navigateByUrl('/promesa');
  await promiseReadyPromise;
  assert.equal(await router.navigateByUrl('/otra'),true);
  assert.equal(await work,false);
  assertCancel('/promesa',NavigationCancellationCode.SupersededByNewNavigation);
  assert.equal(promiseValues.length,0);
  settle();
  await Promise.resolve();
  assert.deepEqual(promiseValues,['terminó']);
  assert.equal(router.url,'/otra');
  console.log(JSON.stringify({subscriptions:subscribing,disposals,callBlockedResolver:calls,latePromise:promiseValues,finalUrl:router.url,events:seen.filter(e=>e instanceof NavigationEnd||e instanceof NavigationCancel||e instanceof NavigationError).map(e=>[e.constructor.name,e.url,e.code??null])},null,2));
} finally {unsubscribe.unsubscribe(); app.destroy(); dom.window.close();}
```

Ejecutamos `node lab.mjs` con Node.js 24.24.0. Terminó sin errores; el resumen incluyó dos suscripciones y dos liberaciones del resolver controlado, cero llamadas a los resolvers cuyo destino fue rechazado o redirigido, el efecto tardío de la promesa y la URL final `/otra`. Los eventos terminales corroboraron las causas en la siguiente tabla. En la consola también aparecieron navegaciones exitosas intermedias que preparaban el escenario siguiente.

| Caso | Resultado observado |
|---|---|
| `/bloqueada` | `false`, sin inicio de resolución ni llamada al resolver |
| Primera visita a `/lenta` | `true`, dato «primero», un teardown pese a no llamar a `complete()` |
| Segunda visita a `/lenta`, sustituida por `/otra` | `false`, segundo teardown, nueva ruta activada |
| `/vacia` | `false`, `NoDataFromResolver` |
| `/error` | Promesa de navegación rechazada, `NavigationError` |
| `/nula` | `true`, dato `null` |
| `/redirigida` | Cancelación del destino original y activación de `/inicio`, sin resolver el original |
| `/promesa`, sustituida por `/otra` | Cancelación del destino original; efecto de la promesa ejecutado más tarde |

Un detalle importante de la reproducción es que la nueva navegación apunta a un destino diferente del que estaba activo. En una exploración inicial, ordenarle al Router volver a la URL que ya estaba activa hizo que la promesa de esa nueva navegación devolviera `false`: no era el control que se quería evaluar. Conviene usar dos rutas distintas y capturar el evento asociado a cada identificador, en lugar de convertir cualquier devolución booleana en una prueba de éxito.

La prueba no midió latencia. Las señales controladas solo demuestran el orden, la liberación y el estado final de esta configuración. Un navegador real, una aplicación que reutiliza rutas o una estrategia de precarga pueden introducir otras fases que requieren pruebas adicionales.

## Cancelar la suscripción no es deshacer una operación

El observable de prueba dispone de una función de limpieza. Cuando el Router deja de usarlo, esa función se ejecuta. Pero la semántica de la operación queda en manos del productor. Considérense tres alternativas:

| Productor del resolver | Qué puede ocurrir al desuscribir |
|---|---|
| Observable creado por `HttpClient` sin otra suscripción que lo sostenga | La solicitud en curso se puede abortar desde el cliente |
| Observable de una fuente compartida con vida independiente | Se libera este consumidor; otros pueden conservar la fuente activa |
| Promesa ya iniciada | Se ignora la entrega de datos a esta navegación, pero el trabajo de la promesa puede continuar |

La [documentación de HttpClient](https://angular.dev/guide/http/making-requests) explica que cancelar la suscripción puede abortar una petición en curso. En este laboratorio no se usó HttpClient: comprobamos la desuscripción con un productor instrumentado. Para verificar tu propia capa HTTP, observa si se cancela efectivamente la petición y si hay algún observable compartido que la mantenga viva.

Incluso cuando se aborta la comunicación, el servidor puede haber recibido y procesado la solicitud. Por esa razón un resolver no es un sitio conveniente para iniciar operaciones de escritura irreversibles. Que la navegación haya sido cancelada no te entrega una transacción distribuida ni confirma que el servidor haya revertido sus efectos. Para una operación de escritura, expresa el consentimiento mediante una acción explícita y define cómo conocer el resultado cuando se perdió la respuesta. Mantén las consultas de resolución de carácter recuperable y evita efectos globales ajenos a su contrato.

Si lo que se desea es una carga única compartida entre pantallas, consulta también la guía sobre [shareReplay y refCount en Angular](/posts/angular-rxjs-sharereplay-refcount-cache/). Liberar la suscripción de un cliente del observable compartido no implica necesariamente que la fuente vuelva a conectarse o que se invalide un resultado ya completado. La duración del dato debe acordarse con la política de caché, no deducirse del guard.

## Cómo decidir cuándo bloquear y cuándo cargar después

Usar resolvers para todas las consultas de una página tiene una ventaja aparente: el componente puede reducir sus estados iniciales. Sin embargo, una petición lenta retrasa también la navegación, incluso si la parte que espera no es necesaria para mostrar el encabezado, los controles o contenido ya disponible. Si alguien cambia frecuentemente de destino, verá una pantalla anterior durante más tiempo.

Una solución intermedia es resolver solo el contrato mínimo imprescindible, por ejemplo el identificador válido y los datos que determinan la estructura de edición. La actividad auxiliar, el historial y otros paneles pueden cargarse en la pantalla con estados independientes. Así se puede mostrar progreso donde importa y proporcionar un reintento local sin reconstruir toda la navegación. Si la dirección del detalle cambia, controla el reemplazo de consultas como en el caso de [búsqueda remota con Signals y switchMap](/posts/angular-signals-rxjs-busqueda-remota-switchmap/).

También hay que decidir cuándo volver a ejecutar la resolución en una ruta reutilizada. Un cambio en los parámetros de consulta no dispara por defecto exactamente las mismas comprobaciones que un cambio de los parámetros de ruta. La [API RunGuardsAndResolvers](https://angular.dev/api/router/RunGuardsAndResolvers) documenta la política y sus variantes. Si el detalle depende de un filtro en la URL, elige si ese filtro pertenece al contrato de resolución completa o al flujo reactivo del componente. No actives `always` simplemente para arreglar datos obsoletos sin saber qué consultas adicionales provocará.

Los errores pueden tratarse de manera local cuando una fuente tiene una alternativa específica, o de forma central mediante [withNavigationErrorHandler](https://angular.dev/api/router/withNavigationErrorHandler) para coordinar fallos de navegación. No conviertas la falta de autorización en mensaje genérico de red, ni transformes todo error en `EMPTY`: esto cambiaría el desenlace observable y perdería información necesaria para diagnosticar. En particular, devolver `null` como fallback solo es correcto si los consumidores admiten explícitamente ese valor.

## Criterios de verificación antes de integrar

Una prueba de Router debería comenzar en una ruta conocida, iniciar una navegación concreta y observar tanto su promesa como sus eventos. Para comprobar cancelaciones, utiliza productores que permitan detectar el momento de la suscripción y su liberación. Introducir un temporizador fijo y esperar que la CI se comporte igual cada vez puede esconder una carrera. El tiempo de espera de la propia prueba debe impedir que una regresión deje colgado el proceso de pruebas.

Comprueba por separado si el resolver ha iniciado trabajo, si el componente de destino se activó, si el productor liberó recursos y si el resultado tardío modificó un estado compartido. Son propiedades distintas y, si solo se comprueba la URL, puede pasar inadvertido un efecto lateral después de cancelar. En tu aplicación, incluye una prueba de integración del servicio real y la de la interacción del navegador con el historial, además del laboratorio de arriba.

La decisión útil no es «guard o resolver» como si fueran intercambiables. El guard decide la entrada, el resolver aporta datos imprescindibles y la pantalla gestiona información que puede llegar después. La aplicación puede descartar el trabajo de una transición anterior sin detener todas las tareas que puso en marcha. Precisar ese límite desde el contrato del servicio permite diseñar tanto una navegación que responda al usuario como pruebas que distingan una cancelación esperada de un error genuino.
