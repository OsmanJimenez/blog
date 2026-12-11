En un catálogo ficticio, el usuario escribe «teclado», borra parte del texto y busca «teclado mecánico». Una respuesta lenta del primer término puede llegar justo después de que cambió el campo. Si el componente la muestra como si perteneciera a la consulta actual, el problema no es cosmético: el usuario podría elegir un producto que no estaba buscando.

La solución no consiste en escoger entre Signals y RxJS. Un signal representa lo que se escribe y permite derivar qué debe mostrar la vista. RxJS gobierna lo que ocurre en el tiempo: esperar una pausa, reemplazar la petición activa y contener el error de un intento sin apagar el buscador entero.

## Primero decide qué significa «consulta actual»

En esta demo, la consulta es el texto después de aplicar `trim()`. Dos espacios al final no constituyen una búsqueda nueva y no hay consulta válida con menos de dos caracteres. No se cambia a minúsculas ni se eliminan tildes: si el servidor distingue esos casos, el cliente no debería asumir que son equivalentes. Aplicar una normalización más fuerte es una decisión del contrato de búsqueda, no un reemplazo automático de `trim()`.

La regla de interacción es: **al cambiar la consulta válida, deja de aceptar resultados de la anterior; después espera un instante para empezar la nueva**. También podrías conservar los resultados anteriores durante la espera, pero tendrías que etiquetarlos como resultados previos y decidir si siguen siendo seleccionables. Aquí los ocultamos para que no se puedan confundir.

| Estado    | Qué representa                                | Qué mostrar                                |
| --------- | --------------------------------------------- | ------------------------------------------ |
| `idle`    | No hay suficientes caracteres                 | Sugerencia para escribir más               |
| `editing` | Cambió la consulta y está pasando el debounce | Nada seleccionable para el término nuevo   |
| `loading` | La nueva consulta ya salió a la red           | Indicación de carga                        |
| `success` | Respondió la consulta actual                  | Resultados o mensaje de cero coincidencias |
| `error`   | Falló la consulta actual                      | Mensaje y opción de reintentar             |

Es tentador tener tres signals sueltos para `loading`, `rows` y `error`. Sin una regla adicional pueden contradecirse: un indicador girando sobre el error anterior, o una lista no vacía que pertenece a otro término. Una unión discriminada obliga a representar un estado coherente, y guardar el término junto con él permite cotejarlo con el campo.

## El orden del debounce cambia cuándo cancelas

El patrón `debounceTime(250)` seguido de `switchMap(http)` no manda una petición por cada tecla. Sin embargo, el `switchMap` solo recibe el término nuevo **después** de que pasan los 250 ms. Durante ese intervalo, la búsqueda anterior sigue suscrita y podría responder. Es razonable si quieres conservar resultados mientras el usuario escribe. No implementa por sí solo la política más estricta que definimos arriba.

Para reemplazar el trabajo anterior cuando se observa el término nuevo, pon la espera **dentro** del `switchMap`. Su suscripción interna representa todo el intento, tanto la espera como el HTTP posterior. Cambiar el término cancela cualquiera de las dos fases. El siguiente fragmento es un componente de ejemplo; la ruta `/api/catalog` y el formato de su respuesta son inventados. Configura `provideHttpClient()` en la aplicación antes de usarlo.

```ts title="catalog-search.ts"
import { HttpClient } from "@angular/common/http";
import { Component, computed, inject, signal } from "@angular/core";
import { toObservable, toSignal } from "@angular/core/rxjs-interop";
import {
  catchError,
  distinctUntilChanged,
  map,
  of,
  startWith,
  switchMap,
  timer,
  type Observable,
} from "rxjs";

type Product = { id: string; name: string };
type RequestKey = { term: string; attempt: number };

type State =
  | { kind: "idle" | "editing" | "loading" | "error"; key: RequestKey }
  | { kind: "success"; key: RequestKey; rows: Product[] };

@Component({
  selector: "app-catalog-search",
  templateUrl: "./catalog-search.html",
})
export class CatalogSearch {
  private readonly http = inject(HttpClient);
  readonly input = signal("");
  private readonly attempt = signal(0);
  private readonly key = computed<RequestKey>(() => ({
    term: this.input().trim(),
    attempt: this.attempt(),
  }));

  private readonly remote = toSignal(
    toObservable(this.key).pipe(
      distinctUntilChanged((a, b) => a.term === b.term && a.attempt === b.attempt),
      switchMap((key): Observable<State> => {
        if (key.term.length < 2) return of({ kind: "idle", key });

        return timer(250).pipe(
          switchMap(() =>
            this.http
              .get<Product[]>("/api/catalog", {
                params: { q: key.term },
              })
              .pipe(
                map((rows): State => ({ kind: "success", key, rows })),
                startWith({ kind: "loading", key } satisfies State),
                catchError(() => of<State>({ kind: "error", key }))
              )
          ),
          startWith({ kind: "editing", key } satisfies State)
        );
      })
    ),
    { initialValue: { kind: "idle", key: { term: "", attempt: 0 } } as State }
  );

  readonly state = computed<State>(() => {
    const key = this.key();
    if (key.term.length < 2) return { kind: "idle", key };

    const remote = this.remote();
    if (remote.key.term !== key.term || remote.key.attempt !== key.attempt) {
      return { kind: "editing", key };
    }
    return remote;
  });

  retry(): void {
    if (this.state().kind === "error") this.attempt.update((n) => n + 1);
  }
}
```

Hay dos protecciones distintas. `switchMap` se desuscribe del intento anterior cuando la nueva clave llega a RxJS. `state`, por su parte, compara la clave remota con el signal actual. Esa comprobación evita renderizar el estado anterior durante el intervalo antes de que el puente emita: Angular documenta que `toObservable` usa un efecto y que varios cambios síncronos pueden estabilizarse en una sola emisión. Si hace falta reaccionar a cada evento del DOM como evento independiente, usa una fuente de eventos apropiada en lugar de asumir que el signal es un historial.

En `HttpClient`, la desuscripción aborta una solicitud en curso desde el cliente. Eso no garantiza que el servidor deje de trabajar si ya la recibió. En esta búsqueda de lectura basta con impedir que una operación vieja actualice la pantalla. No traslades esa suposición a una escritura, un cobro o una operación con efectos externos.

## El error pertenece al intento, no al buscador

Observa dónde está `catchError`: dentro del HTTP que ejecuta el intento. Si el servidor devuelve un 500, se emite un estado `error` y el próximo texto puede iniciar otra búsqueda. Si colocas `catchError(() => of(...))` después del `switchMap` exterior, la emisión de reemplazo termina el flujo; el buscador podría quedar visible pero no responder a lo que se escribe después del primer fallo.

`retry()` incrementa el identificador del intento. Eso permite volver a buscar el mismo texto aunque se aplique `distinctUntilChanged`. También evita que un estado de error de la clave anterior permanezca visible durante el reintento. Esta demo aplica la misma espera de 250 ms al botón; en una versión de producto puedes distinguir un reintento manual y omitir esa espera con una clave que represente explícitamente el origen del cambio.

Un HTTP 200 con `[]` significa «sin coincidencias». Un error significa «no se pudo completar la búsqueda». No los conviertas en la misma lista vacía: confundirlos oculta fallos y sugiere que el catálogo no tiene el artículo. El ejemplo colapsa los errores a un mensaje de vista, pero puedes clasificar estados de autenticación, cuota o red cuando de verdad requieren acciones distintas. No muestres al usuario el cuerpo crudo que devuelve el backend.

El template puede leer el estado una vez y presentar solo lo que corresponda:

```html title="catalog-search.html"
<label for="catalog">Buscar un producto</label>
<input
  id="catalog"
  type="search"
  [value]="input()"
  (input)="input.set($any($event.target).value)"
/>
@let current = state();
<div role="status">
  @if (current.kind === 'idle') { Escribe al menos dos caracteres. } @else if (current.kind ===
  'loading') { Buscando… } @else if (current.kind === 'success') { {{ current.rows.length }}
  resultados. }
</div>
@if (current.kind === 'error') {
<p>No pudimos completar la búsqueda.</p>
<button type="button" (click)="retry()">Reintentar</button>
} @if (current.kind === 'success') {
<ul>
  @for (product of current.rows; track product.id) {
  <li>{{ product.name }}</li>
  }
</ul>
}
```

En un autocomplete con selección por teclado, esto no sustituye el diseño accesible del combobox: faltan el manejo de foco, los estados de expansión y la identificación de la opción activa. Si debes esperar a terminar la composición con un teclado de idiomas o un IME, trata esa fase de entrada de manera explícita; el debounce de red no la representa.

## Prueba con respuestas que llegan en el orden incómodo

La prueba más útil no es demostrar que una búsqueda exitosa dibuja una lista. Es reproducir las carreras de red y los estados que la UI no debería mostrar. Con el [backend HTTP de pruebas](https://angular.dev/guide/http/testing), registra `provideHttpClient()` antes de `provideHttpClientTesting()`, captura peticiones con `HttpTestingController` y controla el reloj compatible con tu runner.

| Escenario                                | Qué debe comprobar la prueba                                                                                                        |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Tres cambios antes del umbral            | No sale ninguna petición intermedia; tras la pausa sale solo la última.                                                             |
| A inició y luego se escribió B           | Después de estabilizar la actualización del signal, la petición A queda cancelada, incluso antes de que venza el temporizador de B. |
| Se borró todo mientras A estaba en curso | La vista pasa a `idle`, desaparece la lista y no sale una petición vacía.                                                           |
| A falla y luego se escribe B             | A emite error; B sigue pudiendo devolver resultados.                                                                                |
| B responde con cero coincidencias        | Se informa «0 resultados» y no aparece el botón de reintento.                                                                       |
| Se reintenta exactamente el mismo texto  | Sale otra petición, app y vista siguen asociadas al nuevo intento.                                                                  |

Al probar la cancelación, toma primero la petición A con `expectOne`, deja que el cambio a B se propague y consulta `TestRequest.cancelled`; no intentes responder con `flush` una petición que ya fue cancelada. Luego avanza el temporizador de B, captura esa petición y responde normalmente. Una prueba de integración del componente necesita hacer avanzar dos cosas por separado: el efecto que publica los cambios de Signals y el reloj del debounce. Si prefieres aislar el algoritmo temporal, extrae la función que construye el pipeline e inyéctale un scheduler de RxJS para una prueba sin el navegador.

## Cuándo elegir una versión más simple

Si el catálogo completo ya está en memoria y solo filtras unos pocos registros, empieza con `computed`: no necesitas HTTP, debounce ni RxJS para una lista local barata. Si el estado remoto ya lo consume una plantilla con `AsyncPipe`, tampoco es obligatorio convertir al final con `toSignal`. Y si la UX permite resultados anteriores durante la pausa, el patrón `debounceTime` antes de `switchMap` puede ser una alternativa más directa, siempre que la pantalla indique qué consulta corresponde a esos resultados.

El criterio es que el código haga visible la política del producto. **Cuándo sale una petición, cuándo deja de valer, y qué puede interpretar la persona mientras espera** son tres decisiones distintas. Si quedan escritas en tu estado y cubiertas por pruebas, cambiar de componentes o de estilo de presentación no cambia el significado del buscador.
