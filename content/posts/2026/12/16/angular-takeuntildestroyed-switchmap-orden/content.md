Un panel de actividad carga un canal al seleccionarlo. Al cambiar de canal, los eventos del anterior dejan de aparecer: `switchMap` parece hacer su trabajo. Pero al navegar fuera del panel, el canal actual sigue recibiendo eventos. Si el código usa `takeUntilDestroyed` **antes** de `switchMap`, la destrucción completa la entrada del operador, no necesariamente cancela el observable interno activo. Si toda la suscripción pertenece al componente, aplica la frontera de vida **después** de los operadores que abren trabajo interno.

La diferencia se puede comprobar sin router, peticiones reales ni temporizadores: abre un flujo interno que no termina por sí solo, activa la señal de destrucción y observa si corre su función de limpieza. No basta con comprobar si el componente desapareció del DOM. La pregunta es qué suscripción siguió abierta y quién es su dueño.

## Por qué el cambio de canal sí funciona, pero salir de la pantalla no

`switchMap` responde de forma distinta a dos eventos. Cuando la fuente externa emite un nuevo valor, da de baja la suscripción interna previa antes de crear la nueva. Cuando la fuente externa **se completa**, no hay nuevo valor con el que sustituir el último; en RxJS 7.8.2 el resultado espera que ese observable interno termine. El [código de switchMap](https://github.com/ReactiveX/rxjs/blob/7.8.2/src/internal/operators/switchMap.ts) distingue explícitamente esas dos ramas. En cambio, cancelar la suscripción al resultado de `switchMap` sí da de baja el trabajo que cuelga de ella.

`takeUntilDestroyed` compone el ciclo de vida de Angular con el mecanismo de `takeUntil`. Si se coloca antes de `switchMap`, su salida se completa y eso se convierte en una finalización **de la fuente** para el operador siguiente. Si va después, completa su propia salida y desuscribe **la cadena anterior**, que incluye a `switchMap` y su interno activos. El [contrato de la API](https://angular.dev/api/core/rxjs-interop/takeUntilDestroyed) dice qué observable completa al destruirse el contexto; no promete que un operador posterior interprete esa finalización como una orden de cancelar todo.

| Señal | Qué hace el operador | Qué pasa con el canal activo |
| --- | --- | --- |
| Selección de un canal nuevo | `switchMap` reemplaza el interno | Se limpia el anterior |
| Se completa la fuente externa | `switchMap` deja de recibir selecciones | El interno puede seguir hasta terminar |
| Se desuscribe el resultado de `switchMap` | Termina la suscripción que contiene el interno | Se ejecuta su función de limpieza |

Esta explicación no exige que todos los flujos se comporten como un canal infinito. Una petición que devuelve un único valor y termina puede ocultar el problema: el interno se cierra más tarde, por su cuenta. Aun así, durante ese intervalo podría llegar una respuesta o ejecutarse una acción que ya no le corresponde a la pantalla. Un flujo de eventos, un temporizador de sondeo o un adaptador que mantiene un listener hacen más fácil observar la diferencia.

## Caso mínimo: separar dos suscripciones sin esperar a la red

Crea un directorio de prueba, instala `rxjs@7.8.2`, guarda el siguiente archivo como `teardown.mjs` y ejecútalo con `node teardown.mjs`. La señal `destroy$` sustituye a la notificación de Angular para aislar el comportamiento de RxJS; la integración con `DestroyRef` se muestra después. Cada interno registra dos momentos: el alta y la ejecución real de la función devuelta al instalar el recurso. La colección de emisores permite simular un evento tardío de una fuente activa.

```js title="teardown.mjs"
import assert from 'node:assert/strict';
import { Observable, Subject, switchMap, takeUntil } from 'rxjs';

function simulate(boundaryAfter) {
  const selected$ = new Subject();
  const destroy$ = new Subject();
  const open = new Map();
  const log = [];
  const values = [];

  const updates = (id) => new Observable(subscriber => {
    log.push('abre ' + id);
    open.set(id, subscriber);
    return () => {
      log.push('cierra ' + id);
      open.delete(id);
    };
  });

  const result$ = boundaryAfter
    ? selected$.pipe(switchMap(updates), takeUntil(destroy$))
    : selected$.pipe(takeUntil(destroy$), switchMap(updates));

  const sub = result$.subscribe({
    next: value => values.push(value),
    complete: () => log.push('completado')
  });
  selected$.next('A');
  selected$.next('B');
  destroy$.next();
  destroy$.complete();
  open.get('B')?.next('evento tardío');
  const observed = { log: [...log], values, closed: sub.closed };
  sub.unsubscribe(); // limpieza del control negativo
  return observed;
}

const before = simulate(false);
const after = simulate(true);
assert.deepEqual(before, {
  log: ['abre A', 'cierra A', 'abre B'],
  values: ['evento tardío'],
  closed: false
});
assert.deepEqual(after, {
  log: ['abre A', 'cierra A', 'abre B', 'completado', 'cierra B'],
  values: [],
  closed: true
});
console.log({ before, after });
```

Ambas variantes cierran A al llegar B. Comprobar solo ese paso no detecta el defecto. El caso que distingue los órdenes es destruir mientras B sigue activo. En la variante anterior al aplanamiento, el evento de B todavía llega al suscriptor y la función de limpieza solo se invoca al cancelar explícitamente al final del ejercicio. En la otra, la salida completa y B se cierra sin hallar un nuevo canal. El orden concreto de las entradas de la traza pertenece a este ejemplo síncrono; en una prueba de producto suele ser más estable exigir que la limpieza haya ocurrido, no fijar todos los pasos intermedios.

El adaptador de prueba cumple una condición importante: al desuscribirse, retira el emisor. RxJS puede dejar de entregar emisiones a un suscriptor cerrado, pero eso no basta para liberar un recurso cuya implementación nunca devolvió una limpieza. Si construyes un `Observable` sobre un SDK, devuelve su función de baja. Si es un listener nativo llama a `removeEventListener` con el mismo handler. No uses `finalize` como prueba única de que el socket remoto terminó: demuestra que acabó la suscripción observada, no que el productor compartido haya cerrado su transporte.

Al ejecutar la prueba en Node.js 24.24.0 con RxJS 7.8.2, ambas aserciones pasaron: antes del aplanamiento llegó el evento tardío y la suscripción seguía abierta; después, no llegaron más valores y sí se registró «cierra B». No se ejecutó un componente Angular ni se abrió una conexión real. Para el caso distinto de cancelar por una nueva entrada, consulta la [guía de búsqueda remota con Signals y RxJS](https://blog.osmanjimenez.dev/posts/angular-signals-rxjs-busqueda-remota-switchmap/).


## Llevar la frontera al componente correcto

La integración idiomática inyecta la referencia al destruirse en el componente; no fabrica un `Subject` adicional. Aquí se supone que `canalSeleccionado$` contiene los identificadores y que `servicio.escuchar(id)` devuelve el observable de cada canal. La conexión a la propiedad `actividad` ilustra una suscripción imperativa; si solo necesitas presentar datos, normalmente puedes evitarla.

```ts
import { DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { switchMap } from 'rxjs';

// Campos y método de un componente Angular.
private readonly destroyRef = inject(DestroyRef);

iniciarEscucha() {
  this.canalSeleccionado$.pipe(
    switchMap(id => this.servicio.escuchar(id)),
    takeUntilDestroyed(this.destroyRef)
  ).subscribe(evento => this.actividad.set(evento));
}
```

El método debe llamarse una vez por instancia, por ejemplo desde `ngOnInit`; llamarlo por cada selección abriría cadenas paralelas antes de que actúe el cierre. Para selección repetida, emite al flujo existente; no vuelvas a suscribirte. Si el mismo ID se puede emitir varias veces sin que quieras reiniciar el canal, pon `distinctUntilChanged()` sobre las selecciones antes del aplanamiento. Eso resuelve una cuestión diferente de la vida del componente: una conexión válida no debería desaparecer solo porque el filtro volvió a emitir su valor actual.

La [guía de interoperabilidad de Angular](https://angular.dev/ecosystem/rxjs-interop/take-until-destroyed) explica que sin argumento el operador obtiene `DestroyRef` del contexto de inyección. Llamarlo en un método ordinario, o desde una función asíncrona después de un `await`, no garantiza ese contexto. Captura la referencia en el inicializador de campo, como arriba, y pásala explícitamente. Tampoco la captures a ciegas en un servicio con alcance de aplicación: [DestroyRef](https://angular.dev/api/core/DestroyRef) se vincula al contexto donde se inyecta. Si quien debe dejar de escuchar es la pantalla, el cierre no puede depender exclusivamente de un servicio que seguirá vivo cuando la pantalla desaparezca.

Mover la frontera no implica ordenar siempre el operador al final absoluto. Un `map` que transforma cada evento o un `finalize` que registra métricas pueden convivir después si se entiende su contrato. La revisión debe buscar qué ocurre **aguas abajo** de la frontera: ¿pueden `mergeMap`, `concatMap` o una recuperación con `catchError` dejar una suscripción activa en ese tramo? Con `concatMap` también importa el trabajo en cola cuando la entrada termina. No apliques automáticamente al resto de operadores la política de reemplazo de `switchMap`; revisa las garantías de cada flujo y prueba con al menos un interno activo.

## Dos diseños según quién consume los eventos

Si el canal alimenta una vista y no dispara otras acciones, expón el observable como campo estable y usa [AsyncPipe](https://angular.dev/api/common/AsyncPipe). La tubería del template se desuscribe de **su suscripción al flujo final** cuando se destruye la vista que la aloja o cambia la referencia de entrada. Eso evita repartir suscripciones manuales por métodos del componente. Importa que la referencia sea estable: no crees toda la cadena cada vez que Angular evalúa una expresión del template. Y si tienes varias instancias de la tubería sobre un observable frío, revisa si cada una abre un productor independiente; aprovechar una única expresión con alias puede ser más claro que compartir todo un flujo desde el servicio.

Si el efecto no se dibuja, por ejemplo mantener actualizado un contador interno mientras el panel vive, una única suscripción imperativa con el `DestroyRef` de la pantalla deja explícita su duración. Otra decisión válida es que **la aplicación completa** mantenga la conexión y que cada vista se limite a consumir eventos mientras está montada. En ese caso, el teardown de la vista no tiene por qué cerrar la conexión global; debe retirar su suscripción local. Esa separación permite mantener una sola conexión para varios consumidores, pero exige que el servicio tenga su propia política de apertura y cierre.

No mezcles esas dos arquitecturas al depurar. Si el flujo se comparte con `shareReplay`, observa su configuración y cuántos consumidores quedan. Con `refCount: true`, una fuente activa puede quedar viva mientras tenga otro suscriptor; con la referencia desactivada, eliminar el último suscriptor no implica que la fuente se desuscriba en ese momento. Ninguna posición de `takeUntilDestroyed` puede limpiar una segunda suscripción creada con otro `subscribe()` independiente. En un código con suscripciones anidadas, la solución habitual es expresar el trabajo dependiente mediante composición o registrar explícitamente qué instancia es dueña de cada alta y cada baja.

También vale la pena distinguir «abortar la espera del navegador» de «revertir una operación del servidor». [HttpClient documenta](https://angular.dev/guide/http/making-requests#http-observables) el aborto de una solicitud en curso al desuscribirse. Si el servidor ya recibió una escritura, que el cliente abandone la respuesta no demuestra que la escritura se revirtió. No uses cambiar de orden como mecanismo para garantizar consistencia de una mutación. El ejemplo de canales se concentra deliberadamente en la propiedad del trabajo de lectura.

## Cómo revisar el cambio sin confundir cuatro causas distintas

1. **Reproduce la salida, no solo el cambio de selección.** Monta la vista, abre A, cambia a B y registra la baja de A. Destruye la vista con B vivo y confirma que se retira también B. No envíes otro ID antes de destruir: la baja por reemplazo escondería el error que buscas.
2. **Comprueba que de verdad se destruye la instancia.** En un test de componente, destruye el fixture con un interno sintético activo y cuenta llamadas a la limpieza. En navegación real, verifica si la vista fue destruida o solamente ocultada. Una estrategia de reutilización o un contenedor que retiene la vista puede postergar la destrucción. Si necesitas dejar de escuchar al ocultarla, modela ese estado con una señal independiente; no asumas que el router llamó al ciclo de destrucción.
3. **Controla el efecto tardío.** Después de destruir, intenta enviar otro evento desde el doble de prueba. Comprueba que el contador, el registro o el estado de presentación no cambien. Mide por separado que la función de baja del productor se invocó. La primera aserción verifica aislamiento; la segunda, liberación de recursos.
4. **Haz una segunda apertura.** Recrea la pantalla, vuelve a seleccionar B y espera un alta nueva. Si recibes dos eventos por cada emisión, rastrea cuántas suscripciones manuales existen y quién las inició. Si el transporte deliberadamente es compartido, cuenta listeners del panel, no conexiones globales. Sin esa distinción puedes corregir un contador equivocado y romper a otro consumidor.

El criterio de aceptación no es que el código contenga `takeUntilDestroyed`. Es que la destrucción de su dueño alcance al interno que realmente sostiene la operación. Si la prueba de sustitución pasa pero la de destrucción falla, inspecciona primero en qué lado de `switchMap` quedó la frontera. Si ambas pasan y el transporte continúa, revisa la implementación de la limpieza y el alcance del productor compartido antes de añadir otro operador.
