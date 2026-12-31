Un panel de inventario muestra el detalle de un producto. El usuario selecciona A, después B, y la respuesta de A llega cuando ya se está viendo B. Una implementación ingenua puede sobrescribir el detalle correcto con información de una selección anterior. Si además el panel comparte un único booleano de carga, el final de la petición antigua puede ocultar el indicador de la nueva.

Con `resource`, Angular administra estas transiciones alrededor de una petición reactiva. Cuando cambia el parámetro, invalida la carga anterior, entrega una señal de cancelación al código que obtiene datos y solo acepta el resultado correspondiente a la carga vigente. Pero hay dos responsabilidades diferentes: impedir que un resultado obsoleto se publique en la señal del recurso y lograr que la operación subyacente realmente deje de consumir recursos.

El API actual de `resource` está marcado como estable desde Angular 22.0. Se ejecutó un laboratorio sintético con Angular 22.3.4 el 31 de diciembre de 2026: una promesa ignoró deliberadamente la señal de aborto y terminó tarde, sin sobrescribir el resultado nuevo. También se comprobó la recarga, su error posterior, el reintento y la destrucción del recurso. No hubo servidor real ni mediciones de latencia; el objetivo era verificar las transiciones del modelo, no comparar la velocidad de distintas bibliotecas.

## Params describe qué dato se necesita

El primer paso es definir un parámetro que identifique la consulta y separar esa identidad del trabajo asíncrono. Si todavía no hay un producto seleccionado, no hay razón para iniciar una petición.

```ts
import { Component, resource, signal } from '@angular/core';

interface Product {
  id: string;
  title: string;
  stock: number;
}

@Component({
  selector: 'inventory-detail',
  template: '',
})
export class InventoryDetail {
  readonly selectedId = signal<string | undefined>(undefined);

  readonly product = resource({
    params: () => this.selectedId(),
    loader: async ({ params: id, abortSignal }): Promise<Product> => {
      const response = await fetch(
        '/api/products/' + encodeURIComponent(id),
        { signal: abortSignal },
      );
      if (!response.ok) {
        throw new Error('HTTP ' + response.status);
      }
      return await response.json() as Product;
    },
  });
}
```

El código usa un endpoint ficticio y la última línea ilustra únicamente la conversión de la respuesta en un ejemplo. La aserción de TypeScript no verifica el contrato JSON en ejecución; para un servicio real hay que incorporar la validación apropiada. La guía de [contratos HTTP en Angular](/posts/angular-pruebas-contratos-http-validar-json/) profundiza en esa frontera.

La función `params` lee una señal y devuelve el identificador. Cuando devuelve `undefined`, el recurso queda inactivo y el loader no se invoca. Es diferente de devolver un objeto como `{ id: undefined }`: un objeto sigue siendo un parámetro definido y puede activar una carga no deseada. Mantener una política clara de cuándo existe una consulta evita peticiones con rutas incompletas, filtros todavía sin inicializar o identificadores vacíos.

La función que obtiene datos recibe el parámetro capturado para esa carga. No debería volver a consultar la selección actual después de esperar una promesa: en ese instante podría corresponder a otro producto. El valor que recibió al empezar es la identidad del trabajo que está ejecutando.

En consultas más complejas se puede devolver un objeto con varios campos, por ejemplo identificador y almacén. Conviene evitar dependencias reactivas ajenas a la consulta, como la preferencia de tema visual o que esté abierto un cuadro de ayuda. Una construcción nueva de parámetros puede provocar una carga adicional al reevaluarse la función. Antes de añadir una comparación personalizada, define con precisión qué cambios deben producir otra lectura y qué estado es puramente visual.

## AbortSignal no es una instrucción para detener cualquier promesa

La señal que Angular entrega al loader funciona como comunicación de cancelación. Las operaciones que la admiten reaccionan a ella. El ejemplo pasa el mismo objeto a `fetch`, lo que permite interrumpir la petición y la lectura de su respuesta cuando se cancela. No es necesario crear un controlador adicional por cada cambio de identificador.

Una promesa arbitraria, en cambio, no dispone de un mecanismo universal para detener su ejecución. Si una biblioteca de análisis de archivos expone su propia función de cancelación, el adaptador debe conectar esa función al evento de aborto. Si el trabajo consiste en un temporizador, debe limpiar ese temporizador. Si es una operación local con varias fases, puede comprobar la señal en los límites entre fases.

Cuando hay cálculos síncronos largos que monopolizan el hilo principal, una comprobación aislada al inicio tampoco basta para una cancelación receptiva. El hilo necesita recuperar el control para que se procese el cambio del usuario. En ese escenario interesa repartir el trabajo o ejecutarlo en un worker que soporte cancelación.

Angular protege el resultado que controla el recurso, pero eso no convierte un efecto externo en reversible. Una llamada que ya llegó a un servidor puede haber iniciado trabajo antes de que el navegador la cancele. Un archivo que ya se escribió no se deshace automáticamente. Un mensaje enviado a otro servicio conserva sus consecuencias. Por ello, los recursos están concebidos para lecturas, no para crear pedidos, efectuar pagos o guardar cambios automáticamente cada vez que se recalcula una señal.

Un botón de guardado suele necesitar otra frontera: una acción explícita de escritura con estado de envío, tratamiento de errores, posible protección contra duplicación y confirmación del resultado. Después de guardar, sí puede recargarse el recurso de lectura para obtener el estado actualizado.

## Loading y reloading no deben verse igual

La representación del panel debe distinguir si está cambiando la entidad consultada o simplemente se está obteniendo una versión más reciente de la misma entidad. Con el recurso sin valor predeterminado, las señales tienen el siguiente comportamiento:

| Estado | Significado para el panel | Tratamiento de value |
| --- | --- | --- |
| idle | No hay consulta activa por falta de parámetro | No hay resultado |
| loading | Se está obteniendo otro resultado | No hay resultado vigente |
| reloading | Se está actualizando la misma consulta | Se conserva el resultado anterior mientras espera |
| resolved | Terminó correctamente | Se puede mostrar el resultado |
| error | La carga falló | Leer value puede lanzar una excepción |
| local | Se asignó el valor desde el cliente | Refleja esa asignación |

La opción `defaultValue` permite usar otro valor inicial. Eso no convierte sin más los datos de sustitución en resultados del servidor ni cambia el significado del error. En particular, un valor inicial que parece un registro válido puede hacer que el usuario piense que ha cargado un producto inexistente o que sus existencias son cero.

La carga nueva puede representarse con una estructura de espera en lugar de un detalle viejo. Durante la recarga, mostrar todavía la versión anterior, identificada como tal con un indicador discreto, evita que desaparezca una interfaz que no ha cambiado de entidad. Pero si la recarga falla, no debe suponerse que `value()` seguirá conservando ese objeto. La lectura directa en estado de error puede lanzar una excepción.

Un ejemplo de plantilla para el componente anterior sería:

```html
@if (product.error()) {
  <p role="alert">No se pudo obtener el producto.</p>
  <button type="button" (click)="product.reload()">Reintentar</button>
} @else if (product.hasValue()) {
  <section [attr.aria-busy]="product.isLoading()">
    @if (product.status() === 'reloading') {
      <p role="status">Actualizando el detalle…</p>
    }
    <h2>{{ product.value().title }}</h2>
    <p>Unidades: {{ product.value().stock }}</p>
    <button type="button" [disabled]="product.isLoading()"
      (click)="product.reload()">Actualizar</button>
  </section>
} @else if (product.isLoading()) {
  <p role="status">Cargando producto…</p>
} @else {
  <p>Selecciona un producto.</p>
}
```

Esta plantilla es una propuesta, no una prueba de accesibilidad en navegador. La condición `hasValue()` evita leer la señal errónea y permite distinguir ausencia de resultado. El error visible no necesita reproducir la excepción textual del servicio: es preferible una indicación comprensible, con información de diagnóstico separada. Si la interfaz debe conservar un resultado anterior incluso después de fallar la recarga, hay que diseñar explícitamente ese estado y asociarlo con su identificador; no simular que el recurso ya resolvió la consulta.

## Laboratorio: una respuesta vieja llega al final

Para verificar la carrera de peticiones se utilizó un entorno donde es posible elegir exactamente cuándo termina cada promesa, sin dormir durante un tiempo arbitrario ni depender de la red. El proceso se ejecutó con Node.js 24.24.0, Angular 22.3.4 y jsdom 31.3.0. Con un documento simulado se llamó a `createApplication()` y se creó el recurso en el contexto de su inyector.

El núcleo del loader conserva los controles de cada promesa en una colección. El listener registra el aborto, pero no rechaza la promesa intencionalmente. Esto representa una fuente que no coopera con la cancelación y permite simular su finalización tardía.

```ts
import { resource, signal, runInInjectionContext } from '@angular/core';
import { createApplication } from '@angular/platform-browser';

type Product = { id: string; revision: number };
type Job = {
  params: string;
  abortSignal: AbortSignal;
  resolve: (value: Product) => void;
  reject: (error: Error) => void;
};

const app = await createApplication();
const id = signal<string | undefined>(undefined);
const jobs: Job[] = [];
const r = runInInjectionContext(app.injector, () => resource({
  params: () => id(),
  loader: ({ params, abortSignal }) => new Promise<Product>(
    (resolve, reject) => {
      jobs.push({ params, abortSignal, resolve, reject });
    },
  ),
}));
```

La versión ejecutada usa JavaScript y el mismo contrato. Su flujo de pruebas arranca con `id` indefinido, cambia a A y luego a B. Después de cada acción procesa las tareas de Angular y las promesas pendientes. En el entorno Node se usó una función que llama a `app.tick()` y cede el turno con `setImmediate` cinco veces; no espera que una carga todavía sin resolver llegue al estado estable. A continuación se verifica la carga registrada, no solamente el aspecto de la plantilla.

```ts
import assert from 'node:assert/strict';

async function flush() {
  for (let i = 0; i < 5; i++) {
    app.tick();
    await new Promise<void>(resolve => setImmediate(resolve));
  }
}

id.set('A');
await flush();
id.set('B');
await flush();
assert.equal(jobs[0].abortSignal.aborted, true);

jobs[1].resolve({ id: 'B', revision: 1 });
await flush();
jobs[0].resolve({ id: 'A', revision: 1 });
await flush();

assert.deepEqual(r.value(), { id: 'B', revision: 1 });
```

Para reproducirlo fuera de una aplicación Angular normal, instala las versiones mencionadas, configura jsdom antes de importar los paquetes de plataforma, carga `@angular/compiler` para la compilación JIT y deja que la aplicación gestione el contexto del inyector. Los fragmentos se pueden adaptar también a una prueba de integración del framework, usando su propia planificación y un loader controlable. Cuando se necesita liberar el entorno, se destruyen el recurso y la aplicación.

Estas transiciones fueron observadas:

| Paso ejecutado | Estado | Resultado importante |
| --- | --- | --- |
| Inicio sin identificador | idle | Cero cargas |
| Selección A | loading | Se registra la primera carga |
| Selección B mientras A espera | loading | La señal de A queda abortada |
| Resuelve B, revisión 1 | resolved | Se publica B |
| Resuelve A tardíamente | resolved | B continúa siendo el valor |
| Recarga B | reloading | Se conserva B, revisión 1 |
| Rechazo de esa recarga | error | hasValue falso; value lanza una excepción |
| Reintento de B | resolved | Se publica B, revisión 2 |
| Identificador indefinido | idle | No aparece otra carga |
| Nueva selección C y destrucción | idle | C queda abortada |

Todas las aserciones del laboratorio pasaron. Durante la recarga también se comprobó que `isLoading()` devolvía verdadero y que llamar otra vez a `reload()` durante esa operación devolvía falso. Esta última propiedad ayuda a evitar repetir innecesariamente la misma acción. No debe interpretarse como un candado universal de todas las peticiones emitidas por la aplicación.

La prueba observa el contrato público de las señales sin inspeccionar estructuras privadas. No demuestra una cancelación HTTP del lado del servidor: las promesas se resolvieron manualmente para verificar precisamente que el resultado anterior no podía contaminar el nuevo. Una prueba de red dedicada debe comprobar también que el transporte recibe y utiliza la señal.

## Elegir resource, rxResource o httpResource

`resource` con un loader que devuelve una promesa resulta apropiado para una lectura asíncrona personalizada. Es una opción natural cuando se usa una API del navegador, un adaptador propio o una fuente de datos que ya expone promesas.

Si el origen real es un Observable, `rxResource` permite mantener esa fuente de datos dentro del contrato del recurso. Es útil si la aplicación ya tiene servicios con RxJS y no se desea convertir cada lectura en una promesa manualmente. La [búsqueda remota con Signals y switchMap](/posts/angular-signals-rxjs-busqueda-remota-switchmap/) muestra otra composición válida cuando se necesita controlar directamente el flujo de eventos y sus operadores. No hay que sustituir una solución adecuada solo porque aparezca una API nueva.

Para una lectura HTTP que debe atravesar los interceptores de Angular, `httpResource` proporciona el contrato reactivo sobre el propio `HttpClient`. Un `fetch` nativo no pasa automáticamente por esos interceptores. Cambiar sin revisar este punto podría omitir configuración de cabeceras, tratamiento de respuestas o mecanismos comunes de diagnóstico. Además, una consulta HTTP reactiva se inicia según sus dependencias, mientras una llamada convencional de `HttpClient` mediante Observable empieza al suscribirse.

Por su parte, `toSignal` convierte un Observable en una señal, pero no significa que todo valor convertido tenga automáticamente el ciclo de vida de un recurso con identificación de petición, recarga y estado. En la guía de [toSignal y sus valores iniciales](/posts/angular-tosignal-requiresync-initialvalue-suscripcion/) se explica ese contrato diferente.

## Qué probar en un panel real

Una prueba de aceptación no debería depender de que las respuestas se reciban en el orden habitual. Configura primero el entorno para controlar la secuencia y observa tanto los valores como la carga y el error. Los escenarios más útiles son cambiar de entidad mientras la anterior espera, finalizar intencionalmente una respuesta vieja después de la nueva, recargar una entidad sin retirar el detalle vigente y simular un fallo de recarga seguido de un reintento.

En aplicaciones con renderizado en servidor, revisa además si se configura la opción `id` para transferir resultados hacia la hidratación. La documentación indica que los datos resueltos pueden serializarse en el HTML mediante esa opción; no debería emplearse para información específica de una persona en una página compartida o cacheada sin un análisis cuidadoso.

La garantía que interesa no es solamente que el loader termine. La pantalla debe mostrar el resultado asociado a la consulta vigente, conservarlo solo en las transiciones previstas y explicar de forma clara cuándo ya no está disponible. Con parámetros que describen una lectura, cancelación cooperativa y pruebas que invierten las respuestas, `resource` permite expresar ese contrato sin esconder carreras detrás de un booleano global.
