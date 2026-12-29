Una migración de `Observable` a señales parece sencilla: reemplazar `datos$ | async` por `datos()`. La diferencia se hace visible cuando el componente necesita leer el valor antes de que llegue la primera respuesta, cuando una segunda lectura provoca otra consulta o cuando se reconstruye la vista con otro parámetro.

`toSignal()` no espera a que se renderice una plantilla ni transforma un flujo asíncrono en uno síncrono. Se suscribe a la fuente al crear la señal y mantiene el último valor disponible. La decisión importante no es si usar `requireSync: true` para quitar `undefined` de TypeScript; es si el contrato del Observable garantiza ese valor inicial.

Vamos a resolver un caso concreto: una pantalla de catálogo que muestra categorías de un estado local, registros remotos y un total calculado. La solución diferencia tres clases de información: el estado ya conocido, el estado aún no cargado y un resultado vacío de verdad. El ejemplo utiliza las APIs documentadas en Angular moderno; más adelante se incluye un laboratorio mínimo con Observables sintéticos, sin depender de un servidor.

## Dos modelos reactivos y un contrato explícito

Un Observable representa la evolución de valores durante el tiempo. Puede no emitir nunca, emitir en el momento de la suscripción, completar sin valor o entregar un error. Una señal permite consultar un valor en el instante actual mediante una función.

El puente entre ambas abstracciones tiene que resolver qué devolver hasta que exista una primera emisión. Esto no es un problema exclusivamente de tipado. Supongamos que el catálogo remoto aún no terminó de cargar. Si se utiliza una lista vacía como valor inicial, la interfaz puede mostrar «No hay productos» antes de haber recibido respuesta. Es una representación incorrecta aunque compile.

Consideremos estos cuatro escenarios:

| Fuente | Estado inicial real | Opción razonable |
| --- | --- | --- |
| `BehaviorSubject` de preferencias activas | El valor actual está disponible | `requireSync: true` |
| Consulta HTTP | Resultado todavía desconocido | `undefined` o estado explícito de carga |
| Flujo con una emisión inicial definida | El dominio conoce un valor semilla | `requireSync` si la cadena conserva sincronía |
| Fuente que solo se consume en plantilla | Puede no necesitar una señal | `AsyncPipe` |

El patrón no es universal: un `BehaviorSubject` cuyo valor inicial es artificial puede seguir ocultando errores de dominio. Una fuente con operadores asíncronos después del subject tampoco conserva necesariamente su emisión síncrona. El contrato que debemos verificar corresponde al Observable final, no a su origen nominal.

## Una selección local con requireSync

Imagina un servicio que ya tiene cargadas las preferencias en memoria. El componente puede obtener una selección predeterminada desde ese estado y derivar información sin tener que inventar un valor inicial distinto.

```typescript title="categorias.store.ts"
import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

export type Category = 'todos' | 'libros' | 'mapas';

@Injectable({ providedIn: 'root' })
export class CategoryStore {
  private readonly state = new BehaviorSubject<Category>('todos');
  readonly category$ = this.state.asObservable();

  select(category: Category): void {
    this.state.next(category);
  }
}
```

```typescript title="catalogo.component.ts"
import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { CategoryStore } from './categorias.store';

@Component({
  selector: 'app-catalogo',
  template: '<h2>{{ heading() }}</h2>',
})
export class CatalogoComponent {
  private readonly store = inject(CategoryStore);

  readonly category = toSignal(this.store.category$, {
    requireSync: true,
  });
  readonly heading = computed(() =>
    this.category() === 'todos'
      ? 'Todas las publicaciones'
      : 'Categoría: ' + this.category()
  );
}
```

Aquí la señal no devuelve `undefined` antes de leer la categoría. La fuente entrega su estado inmediatamente después de la suscripción mientras permanece activa. Si otra parte de la aplicación selecciona «mapas», el siguiente acceso a la señal refleja esa selección. La elección del valor inicial pertenece al store, no a cada consumidor.

Ahora bien, añadir un operador como `delay(0)` al flujo puede destruir aquella garantía. También ocurre si el Observable comienza a depender de una carga externa. No sería correcto mantener `requireSync: true` y esperar que Angular invente una respuesta. La documentación de [toSignal](https://angular.dev/api/core/rxjs-interop/toSignal) establece una comprobación en tiempo de ejecución: si la primera emisión no se produce durante la suscripción, la creación falla.

Esta comprobación es valiosa cuando se utiliza como una aserción de arquitectura: si una refactorización transforma silenciosamente un estado conocido en una consulta remota, los tests pueden fallar antes de que llegue al usuario. Es una mala solución cuando se aplica a cualquier flujo solo para obtener un tipo más cómodo.

Un `ReplaySubject(1)` también requiere atención. Puede disponer de un valor si ya recibió una emisión, pero una instancia recién creada no garantiza que exista uno. Tras un reinicio o en una ruta que no ha precargado los datos, la garantía podría desaparecer. Por ello la presencia de un búfer es distinta a establecer un estado inicial real en el contrato.

## Una consulta HTTP no debe aparentar que ya respondió

Un resultado vacío significa que existe una respuesta cuya colección tiene cero registros. Mientras una solicitud está en curso, el estado es otro. En vez de convertir directamente la lista y elegir una semilla vacía por comodidad, podemos modelar esas fases como una unión discriminada.

```typescript title="catalogo-remoto.component.ts"
import { Component, computed, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { toSignal } from '@angular/core/rxjs-interop';
import { catchError, map, of, startWith } from 'rxjs';

interface Book {
  id: string;
  title: string;
}

type CatalogState =
  | { kind: 'loading' }
  | { kind: 'ready'; books: Book[] }
  | { kind: 'error'; message: string };

const loading: CatalogState = { kind: 'loading' };

@Component({
  selector: 'app-catalogo-remoto',
  template: `
    @switch (state().kind) {
      @case ('loading') { <p role="status">Cargando libros…</p> }
      @case ('error') { <p role="alert">No se pudo cargar.</p> }
      @case ('ready') { <p>{{ countLabel() }}</p> }
    }
  `,
})
export class CatalogoRemotoComponent {
  private readonly http = inject(HttpClient);

  private readonly state$ = this.http
    .get<Book[]>('/api/catalogo')
    .pipe(
      map((books): CatalogState => ({ kind: 'ready', books })),
      catchError(() =>
        of<CatalogState>({
          kind: 'error',
          message: 'No se pudo consultar el catálogo.',
        }),
      ),
      startWith(loading),
    );

  readonly state = toSignal(this.state$, { requireSync: true });

  readonly countLabel = computed(() => {
    const current = this.state();

    if (current.kind !== 'ready') return '';
    return current.books.length === 0
      ? 'No hay libros'
      : current.books.length + ' libros';
  });
}
```

¿No acabamos de recomendar que las llamadas HTTP no usen `requireSync`? La diferencia es que aquí no se exige una respuesta HTTP inicial. Se exige que el flujo de **estados** emita una fase de carga antes de ejecutar la consulta. El último `startWith(loading)` define esa primera emisión. Si después de él se agregara una operación asíncrona capaz de retrasarla, el contrato cambiaría.

Otra opción igualmente válida consiste en eliminar `startWith` y declarar `initialValue: loading` al convertir el Observable. En ese caso RxJS emite únicamente resultados y errores traducidos, mientras la señal representa la carga anterior a la primera emisión. La primera alternativa permite compartir el estado de carga con consumidores RxJS; la segunda evita incorporar ese detalle a un flujo que quizá deba permanecer limitado a resultados.

En un componente real no mostraríamos todos los errores mediante una cadena única si el usuario puede recuperar casos diferentes. Pero tampoco conviene exponer mensajes crudos de infraestructura ni inventar datos de respuesta cuando se produce una excepción. El tipo ayuda a dar significado a cada transición.

## Una señal por frontera, no una por lectura

El error de rendimiento más importante de `toSignal` suele encontrarse en el lugar donde se invoca. Por ejemplo, dos conversiones de la misma fuente fría crean dos suscripciones:

```typescript
readonly list = toSignal(this.http.get<Book[]>('/api/catalogo'));
readonly totalSource = toSignal(
  this.http.get<Book[]>('/api/catalogo')
);
```

Incluso si se declara una única variable `catalogo$` y se pasa a ambas conversiones, dos suscripciones de una fuente fría pueden desencadenar dos ejecuciones. La solución en un mismo propietario de estado consiste en construir una señal una vez y derivar el total mediante `computed`:

```typescript
readonly list = toSignal(this.catalogo$);
readonly total = computed(() => this.list()?.length);
```

El resultado de `total` es `undefined` mientras no se sabe el número de registros. No se confunde con una lista vacía. En una vista que necesite mostrar un total provisional, la presentación decide cómo representar ese estado.

No es necesario introducir `shareReplay` en todas las conversiones. Si existen varios consumidores independientes de una consulta, compartir el flujo puede ser una decisión de diseño válida, siempre que se defina la política de vida de la caché. Tenemos una guía específica sobre [shareReplay y refCount](/posts/angular-rxjs-sharereplay-refcount-cache/) que explica cuándo cambia el comportamiento de las suscripciones.

Evita también convertir una fuente dentro de una función llamada desde la plantilla o dentro de un `computed`. La conversión introduce una suscripción y un efecto sobre la vida de la fuente. Un cálculo reactivo debería limitarse a leer y derivar información, mientras una frontera explícita se encarga de suscribirse y limpiarse.

Si cambia el identificador de un recurso que consultamos, no conviene reconstruir la señal continuamente. Puedes mantener un Observable que represente el parámetro y aplicar `switchMap` a la consulta. Luego conviertes la cadena una sola vez. Esta separación se desarrolla con más detalle en la [guía de búsqueda remota con Signals y RxJS](/posts/angular-signals-rxjs-busqueda-remota-switchmap/).

## El contexto de DI decide cuánto vive la suscripción

La inicialización de campos de un componente construido por Angular dispone de contexto de inyección. La señal puede usar el `DestroyRef` asociado al propietario y limpiar la suscripción cuando desaparece dicho contexto.

En un callback ejecutado posteriormente, no hay necesariamente un contexto de inyección disponible. Una conversión hecha allí puede fallar incluso aunque el componente tenga acceso a otras dependencias. Cuando realmente necesitas crear ese vínculo fuera del contexto inmediato, puedes capturar el injector durante la construcción y pasarlo mediante la opción `injector`. Elige deliberadamente si corresponde al componente, a un proveedor local o al ámbito de aplicación.

Convertir la fuente dentro de un servicio raíz hace que la suscripción tenga una vida potencialmente tan larga como la aplicación. Eso puede ser adecuado para preferencias compartidas, pero no para un contador asociado a una pantalla que el usuario visita y cierra muchas veces. El propietario correcto depende de cuánto tiempo deben permanecer activos los recursos subyacentes.

`manualCleanup: true` evita la limpieza automática mediante ese contexto y permite la conversión sin él. No convierte la señal en un objeto con un método público de cancelación; su uso típico tiene una fuente que termina por sí misma. Para una fuente indefinida, como un temporizador o eventos globales, usarla para silenciar un error de inyección puede trasladar el problema a una fuga de recursos.

## Un laboratorio para descubrir qué fuente garantiza sincronía

Este laboratorio utiliza Angular Core, RxJS y aserciones de Node. En una carpeta vacía separada del proyecto, instala las versiones que usamos en la comprobación: Angular Core y compiler 22.3.4 con RxJS 7.8.2; ejecuta el archivo con Node. Las salidas están expresadas como aserciones, no como tiempos de rendimiento.

```bash
npm install --save-exact @angular/core@22.3.4 @angular/compiler@22.3.4 rxjs@7.8.2
node contrato.mjs
```

```javascript title="contrato.mjs"
import '@angular/compiler';
import assert from 'node:assert/strict';
import { toSignal } from '@angular/core/rxjs-interop';
import { BehaviorSubject, Subject, Observable, of } from 'rxjs';

const pref = new BehaviorSubject('todos');
const chosen = toSignal(pref, {
  requireSync: true,
  manualCleanup: true,
});
assert.equal(chosen(), 'todos');
pref.next('libros');
assert.equal(chosen(), 'libros');
pref.complete();
assert.equal(chosen(), 'libros');

const later = new Subject();
const pending = toSignal(later, { manualCleanup: true });
assert.equal(pending(), undefined);
later.next([]);
assert.deepEqual(pending(), []);
later.complete();

const noFirstValue = new Subject();
assert.throws(() => toSignal(noFirstValue, {
  requireSync: true,
  manualCleanup: true,
}));
noFirstValue.complete();

let calls = 0;
const cold$ = new Observable(subscriber => {
  subscriber.next(++calls);
  subscriber.complete();
});
const one = toSignal(cold$, { manualCleanup: true });
const two = toSignal(cold$, { manualCleanup: true });
assert.equal(one(), 1);
assert.equal(two(), 2);
assert.equal(calls, 2);

const seed = toSignal(of('ready'), {
  initialValue: 'loading',
  manualCleanup: true,
});
assert.equal(seed(), 'ready');

console.log('contratos verificados');
```

El laboratorio se ejecutó con Node 24.24.0, Angular 22.3.4 y RxJS 7.8.2: pasaron las diez aserciones anteriores. Añadimos cuatro comprobaciones en el mismo entorno: una fuente que falla produce el error al leer su señal, y una señal creada dentro de un EnvironmentInjector entrega el valor, conserva la suscripción antes de destruir el injector y ejecuta la función de limpieza una vez al destruirlo. En total, 14/14 aserciones de contrato. No se montó el componente de catálogo ni se realizó ninguna petición HTTP real.

La última aserción muestra que un Observable síncrono puede sustituir la semilla antes de la primera lectura. No hay garantía de que cada consumidor llegue a observar el valor inicial si la fuente tiene un resultado inmediatamente disponible. El laboratorio valida semántica de valores y suscripciones; no reemplaza tests reales del desmontaje de un componente ni del comportamiento de una red con cancelación.

## Qué probar antes de migrar un componente

Primero identifica dónde se produce la primera emisión. Después decide si `undefined` representa realmente una fase legítima del dominio. Si la fuente emite errores, traduce los recuperables dentro del Observable cuando la interfaz requiera un estado explícito; la señal lanzará al leerse cuando recibe un error no controlado. Si el Observable completa, se conserva su último valor.

Finalmente, mide el número de suscripciones durante una navegación real, cambia parámetros rápidamente, simula errores y desmonta el propietario. Un formulario que se abre y cierra sin acumular suscripciones es un criterio más útil que reemplazar todas las tuberías RxJS por señales.

Elige `AsyncPipe` cuando solo necesites consumir un Observable en una zona de plantilla, especialmente si su referencia puede cambiar. Elige `toSignal` para integrar un último valor compartido con cálculos síncronos. Mantén RxJS donde el problema sea combinar, reintentar o cancelar flujos en el tiempo. El objetivo no es cambiar de sintaxis, sino hacer visibles el estado inicial, los errores y la vida de las operaciones.

