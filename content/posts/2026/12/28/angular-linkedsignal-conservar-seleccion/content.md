Un selector de productos recibe una lista del servidor. La persona elige el segundo producto. Cinco segundos después llega otra lista, con los mismos identificadores y etiquetas actualizadas, pero en distinto orden. ¿Debe conservarse la selección o volver al primer elemento? Si el producto desapareció, ¿qué debe ocurrir? La respuesta no es actualizar siempre un `signal` mediante un `effect`: la selección es un estado editable que, además, depende de otro estado. Angular tiene una primitiva específica para modelarlo, `linkedSignal`.

La regla que interesa en una interfaz real es conservar la identidad de la selección mientras siga siendo válida, incluso si cambian los objetos que la describen. Solo cuando deja de ser válida hay que aplicar una política de sustitución explícita. Este artículo desarrolla ese contrato, incluye una prueba ejecutada con Angular Core 20.3.0 y distingue la reconciliación de la selección de la obtención asincrónica del catálogo.

## Tres estados que parecen uno

En la representación de un catálogo, la lista de productos es el estado fuente. Puede venir de una entrada de componente, una consulta o un servicio que ya haya resuelto su actualización. La selección es otro estado: inicialmente suele depender de la lista, pero el usuario puede modificarla. Por último, el producto seleccionado es un valor derivado que debe reflejar el último objeto disponible para ese identificador.

Si se mezclan, aparecen comportamientos engañosos. Guardar directamente el objeto devuelto por la API puede mostrar datos obsoletos cuando la API entrega otro objeto para el mismo producto. Guardar un índice es aún más delicado: después de ordenar la lista, el índice dos puede corresponder a un producto distinto. Un formulario que conserve el índice sin revisar su significado puede enviar una operación sobre el elemento equivocado.

La primera decisión consiste en identificar qué dato tiene identidad estable. El servidor no necesita proporcionar un UUID necesariamente: puede ser una clave de dominio estable dentro del conjunto. Lo importante es declarar el alcance. Un identificador válido únicamente dentro de un almacén, por ejemplo, no debe conservarse automáticamente al cambiar a otro almacén donde se reutilizan los mismos identificadores.

El modelo de esta guía usa identificadores de cadena y una selección vacía representada por `null`. Esto separa claramente el estado sin selección de un identificador que podría ser una cadena vacía por un error de contrato. También obliga a decidir cómo se comporta la vista sin productos: no hay acción de confirmación disponible.

## La diferencia entre signal, computed y linkedSignal

Con un `signal(options()[0])`, la expresión se evalúa al crear la señal. La selección no queda vinculada a la lista. Es posible modificarla, pero no responde por sí misma a un cambio de catálogo.

Con `computed(() => options()[0])`, la vista se actualiza de acuerdo con las opciones. El inconveniente es que un valor calculado no se puede modificar libremente mediante `.set()`: cada nueva lectura representa la derivación, no una elección independiente del usuario.

`linkedSignal` permite expresar ambas cosas. El valor es editable y se vuelve a calcular según las dependencias de su función de reconciliación. La documentación actual de Angular distingue la forma sencilla de la avanzada, que recibe el estado fuente nuevo y, cuando existe, la información previa. La segunda es necesaria cuando la regla depende de conservar una decisión anterior.

| Necesidad | Primitiva |
|---|---|
| Estado elegido sin dependencia automática | `signal` |
| Valor determinado enteramente por otros datos | `computed` |
| Valor editable condicionado por otro estado | `linkedSignal` |
| Sincronizar con un recurso externo de forma imperativa | `effect` con limpieza cuando corresponda |

La tabla no prescribe reemplazar todos los efectos de una aplicación. Si el objetivo es enviar un cambio a almacenamiento o conectar con una biblioteca externa, puede seguir existiendo una sincronización imperativa legítima. La distinción es si se intenta modelar una relación entre valores del grafo reactivo o ejecutar un efecto sobre el entorno.

## Un contrato de selección que se puede leer

El siguiente modelo no necesita esperar a que un efecto corrija una señal independiente. Reacciona directamente al cambio de opciones y proporciona una forma de consultar los datos vigentes del producto seleccionado.

```ts
import { computed, linkedSignal, signal } from '@angular/core';

interface Product {
  id: string;
  name: string;
}

const options = signal<readonly Product[]>([
  { id: 'a', name: 'Alfa' },
  { id: 'b', name: 'Beta' },
]);

const selectedId = linkedSignal<readonly Product[], string | null>({
  source: options,
  computation: (next, previous) =>
    next.some(item => item.id === previous?.value)
      ? previous!.value
      : next[0]?.id ?? null,
});

const selectedProduct = computed(
  () => options().find(item => item.id === selectedId()) ?? null
);

function select(id: string): boolean {
  if (!options().some(item => item.id === id)) return false;
  selectedId.set(id);
  return true;
}
```

La función `select` no es un detalle cosmético: el hecho de que la señal admita escrituras no significa que cualquier valor escrito sea válido. La reconciliación ocurre ante cambios reactivos; no reemplaza la validación de la entrada de un usuario, un parámetro de ruta o un mensaje externo. Exponer una función de dominio a la vista reduce las escrituras arbitrarias.

La regla de conservación no depende de la referencia del objeto. Si el producto Beta aparece como otro objeto con el mismo identificador, se conserva la cadena `b`, y `selectedProduct` obtiene su nombre actualizado. No se necesita una comparación profunda de todo el catálogo.

Si desaparece el producto elegido, la implementación usa el primero disponible. Eso es una decisión del ejemplo, no una propiedad universal de Angular. Para una aplicación cuya acción sea costosa o irreversible, puede ser preferible regresar a `null` y pedir una elección nueva, aunque todavía haya otros productos disponibles. Renovar automáticamente una selección no debe interpretarse como autorización para guardar, comprar o confirmar nada.

## Lo que sucede en una recarga

Las listas suelen recargarse mientras el usuario interactúa. Hay que decidir si una lista vacía significa realmente que ya no existen elementos o si es un estado intermedio de una petición en curso.

Supongamos que la consulta anterior contenía Alfa y Beta. El usuario eligió Beta. La nueva petición todavía no responde y una capa superior hace `options.set([])`. La regla anterior descarta Beta y, cuando finalmente llega otra lista con Beta, ya no recuerda la decisión anterior. El comportamiento es coherente con el contrato pero posiblemente contrario a la intención del producto.

La solución es representar el estado de recuperación en otro valor. Se mantiene el último catálogo confirmado mientras la nueva consulta está pendiente y se deshabilitan las acciones que dependan de una confirmación vigente, si corresponde. Cuando llega una respuesta exitosa, se reemplaza el catálogo. Si llega una respuesta vacía definitiva, se acepta como tal y la selección pasa a `null`.

Es distinto cambiar de contexto: al navegar de una colección de productos a otra, conservar la lista anterior puede mostrar opciones ajenas durante unos segundos. En ese caso el estado fuente puede ser un objeto que incluya el identificador de la colección, los datos confirmados y la política de selección. La función de reconciliación revisa también `previous.source`: si cambió la colección, reinicia la selección aunque exista la misma clave.

No basta con usar `linkedSignal` para cancelar solicitudes antiguas. La reconciliación funciona con lo que se escribe en el estado fuente. Si dos peticiones compiten y llega al final una respuesta obsoleta, actualizará correctamente un catálogo incorrecto. El flujo de red requiere su propia solución, como la descrita en [búsqueda remota con Signals y RxJS](/posts/angular-signals-rxjs-busqueda-remota-switchmap/).

## Vincular la selección a una vista accesible

Una vista debe mostrar la ausencia de selección y no fabricar una opción real con el mismo significado. Este ejemplo usa controles nativos en lugar de simular un selector mediante elementos genéricos.

```html
<label for="product">Producto</label>
<select id="product"
        [value]="selectedId() ?? ''"
        (change)="select($any($event.target).value)">
  @if (selectedId() === null) {
    <option value="" disabled>No hay producto seleccionado</option>
  }
  @for (item of options(); track item.id) {
    <option [value]="item.id">{{ item.name }}</option>
  }
</select>

<button [disabled]="!selectedProduct()">Continuar</button>
```

Este fragmento ilustra la conexión; en un componente real conviene tipar el evento en un método en lugar de usar `$any`. Si se aplica una política de no seleccionar por defecto, una opción de marcador debe estar disponible y poder representarse claramente. Con formularios reactivos, también hay que mantener coherente el estado del formulario: no crear un segundo dueño de la selección que pueda guardar una clave antigua mientras la vista muestra otra.

El uso de `track item.id` facilita mantener la identidad de las opciones durante el redibujado. Sin embargo, el seguimiento del DOM no ejecuta reglas de reconciliación del dominio. La explicación de [Angular y NG0956](/posts/angular-ng0956-track-id/) aborda ese coste específico de renderizar identidades inestables.

## Prueba ejecutada: reordenar, reemplazar y vaciar

Se ejecutó el núcleo del modelo como un módulo de Node.js 24.24.0 con `@angular/core@20.3.0` y RxJS 7.8.2. No se usaron datos de una API, una aplicación publicada ni un navegador. La prueba usa las primitivas públicas de Angular, no una imitación de su comportamiento.

```js
import assert from 'node:assert/strict';
import { signal, linkedSignal, computed } from '@angular/core';

const options = signal([
  { id: 'a', name: 'Alfa' },
  { id: 'b', name: 'Beta' },
]);
const selected = linkedSignal({
  source: options,
  computation: (next, previous) =>
    next.some(x => x.id === previous?.value)
      ? previous.value : next[0]?.id ?? null,
});
const current = computed(
  () => options().find(x => x.id === selected()) ?? null
);

assert.equal(selected(), 'a');
selected.set('b');
assert.equal(current().name, 'Beta');
options.set([
  { id: 'b', name: 'Beta actualizada' },
  { id: 'a', name: 'Alfa' }
]);
assert.equal(selected(), 'b');
assert.equal(current().name, 'Beta actualizada');
options.set([{ id: 'c', name: 'Gamma' }]);
assert.equal(selected(), 'c');
options.set([]);
assert.equal(selected(), null);
assert.equal(current(), null);
options.set([{ id: 'a', name: 'Alfa' }]);
assert.equal(selected(), 'a');
```

Las ocho comprobaciones pasaron. La reproducción consiste en instalar las dos versiones indicadas en una carpeta vacía y ejecutar el archivo `*.mjs` con Node. Lo verificado es el modelo reactivo de selección. No se ejecutaron pruebas de teclado, accesibilidad o restauración de formularios; esas son necesarias para un componente de producción.

## Evitar que el estado fuente pierda significado

Las señales detectan cambios a través de sus mecanismos de escritura y comparación. Mutar el arreglo de opciones en sitio y seguir usando la misma referencia es una estrategia problemática: otras partes de la interfaz podrían no recibir una notificación de cambio. Un modelo que reemplace el arreglo y los objetos modificados hace observable la actualización y permite razonar sobre revisiones.

También importa que la opción siga siendo elegible. Un producto puede permanecer en el catálogo pero estar marcado como agotado. Si la regla solo comprueba su presencia, conservará una elección que ya no debería poder confirmarse. Se puede derivar primero la colección de opciones elegibles y utilizarla como fuente. Si la elegibilidad depende de permisos o contexto, esas dependencias tienen que llegar a la derivación, no consultarse de manera incidental desde una variable que nunca invalida el cálculo.

Una colección grande plantea otra cuestión: buscar por clave mediante dos recorridos en cada interacción puede ser perfectamente adecuado en veinte opciones; no necesariamente en diez mil. Si una medición muestra que es costoso, una derivación compartida que construya un mapa por identificador puede evitar búsquedas repetidas. No conviene introducir almacenamiento duplicado en el servicio antes de observar un coste relevante.

## Qué probar en el componente completo

Organiza pruebas alrededor de transiciones, no solo de fotografías estáticas de la vista:

- Elegir una opción mediante teclado y comprobar que llega el identificador correcto al modelo.
- Simular una recarga que conserva la clave y cambia su etiqueta.
- Simular una respuesta fuera de orden y verificar la política de la capa de consulta.
- Retirar la elegibilidad de la opción elegida y confirmar que la vista aplica la sustitución definida.
- Cambiar de colección si las claves tienen alcance local.
- Comprobar que una lista vacía muestra una explicación y desactiva la acción.
- Confirmar que ninguna recuperación automática ejecuta el comando de negocio.

Una alternativa válida es un estado de dominio con un reductor que reciba eventos explícitos, como `CATALOG_LOADED` o `SELECTION_CHANGED`. Ese enfoque permite registrar la transición o reutilizarla fuera de Angular y es atractivo para máquinas de estado más grandes. A cambio, exige que todos los productores utilicen los eventos correctos y que la vista consuma la misma fuente. Para una selección local subordinada a un catálogo, la señal enlazada suele representar el contrato con menos intermediación.

La pregunta que debe quedar resuelta antes de elegir la técnica es sencilla: ¿qué decisión del usuario permanece válida después de sustituir los datos? Cuando el contrato se expresa mediante identidades, alcance y política de sustitución, Angular puede mantener esa relación sin convertir la sincronización en una colección de efectos dispersos.
