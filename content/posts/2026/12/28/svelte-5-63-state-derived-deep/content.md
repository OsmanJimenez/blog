Svelte 5.63.0, publicado el 20 de diciembre de 2026, incorpora dos runas explícitas para la reactividad profunda: `$state.deep` y `$derived.deep`. No significa que las listas y objetos hayan empezado a ser reactivos en Svelte recién con esta versión. El cambio es más específico: permite crear proxies profundamente reactivos en ciertas expresiones donde la forma original de `$state` no se podía utilizar y convertir en reactivos los objetos producidos o sustituidos por una derivación.

Para decidir si merece una actualización, hay que comprobar qué problema tienen los componentes actuales. Una aplicación que usa `let items = $state([...])` normalmente no necesita reescribir esa declaración. Un editor que crea borradores reactivos desde funciones o quiere modificar propiedades de un objeto derivado sí puede obtener una herramienta nueva.

Se ejecutó un laboratorio con los compiladores de Svelte 5.62.0 y 5.63.0 y el runtime de 5.63.0 en Node.js 24.24.0. Las dos sintaxis eran desconocidas para el compilador de la versión anterior y se comprobaron cuatro estados del modelo nuevo. No se realizó una actualización de una aplicación publicada ni una medición de rendimiento.

## El cambio no sustituye toda la reactividad de Svelte 5

Svelte 5 utiliza runas para expresar estado y derivaciones. En su forma habitual, `$state` convierte arreglos y objetos simples en proxies profundamente reactivos. Una escritura como `items[0].done = true` puede invalidar las lecturas reactivas de esa propiedad; no hace falta cambiar todo el arreglo únicamente para notificar el cambio.

Las runas no son funciones corrientes de JavaScript que se puedan importar o trasladar a otra biblioteca. Son construcciones reconocidas por el compilador. Esto explica por qué la misma expresión puede ser válida en un archivo Svelte o en un módulo `.svelte.ts` y no en un archivo TypeScript ordinario procesado solo por tsc.

En las versiones anteriores, cuando se necesitaba construir un objeto reactivo en el interior de una función, una opción era declararlo en una variable local y devolver esa variable.

```js
function makeFilter() {
  const filter = $state({
    text: '',
    enabled: true
  });
  return filter;
}
```

Ese modelo continúa siendo válido. Desde la 5.63, existe además la posibilidad de construir el proxy explícitamente dentro de una expresión.

```js
function makeFilter() {
  return $state.deep({
    text: '',
    enabled: true
  });
}

const controls = {
  active: makeFilter(),
  archived: $state.deep({ enabled: false })
};
```

La diferencia permite expresar la creación del estado con menos declaraciones intermedias en fábricas y objetos compuestos. No obliga a utilizar una clase ni a reemplazar todas las declaraciones existentes. La documentación de Svelte indica que, dentro de una declaración, la variante profunda se comporta como `$state`. Tampoco convierte por arte de magia instancias de cualquier clase o estructura nativa en proxies equivalentes a un objeto simple. Svelte ofrece implementaciones reactivas de algunas colecciones y conserva reglas diferentes para campos de clases.

## Un objeto calculado no siempre es un borrador reactivo

Considera una pequeña interfaz de edición donde la configuración del usuario proporciona un valor inicial y el componente construye una propuesta editable.

```js
let source = $state(1);
let shallow = $derived({ count: source });
let total = $derived(shallow.count * 2);
```

Cuando `source` cambia, la derivación puede producir un nuevo objeto y el total se vuelve a calcular cuando se lee de nuevo. El inconveniente aparece si alguien modifica directamente `shallow.count`: un `$derived` tradicional no convierte automáticamente el objeto recién creado en un nuevo proxy profundo. La propiedad de JavaScript sí puede recibir el nuevo valor, pero eso no garantiza que una derivación que leyó anteriormente esa propiedad quede invalidada.

La nueva runa permite hacer explícita esa intención:

```js
let source = $state(1);
let draft = $derived.deep({ count: source });
let total = $derived(draft.count * 2);

draft.count = 3;
```

La propiedad del objeto resultante es reactiva. Además, aunque se reemplace temporalmente el valor derivado, la nueva variante convierte los objetos y arreglos simples de esa asignación en proxies profundos. Es una diferencia útil cuando la vida del borrador incluye tanto actualizaciones desde el estado fuente como ediciones locales.

Sin embargo, no hay que interpretarlo como una política de preservación de cambios. Si `source` vuelve a cambiar, una derivación que depende de ese valor se recalcula y puede crear otra propuesta. Un usuario que estuviera editando el borrador podría perder sus cambios locales si la aplicación no define qué ocurre al recargar la fuente. La guía sobre [estado editable dependiente con linkedSignal en Angular](/posts/angular-linkedsignal-conservar-seleccion/) estudia el mismo problema de diseño con otra primitiva. La comparación no implica que ambos frameworks tengan la misma semántica.

Para una edición que debe sobrevivir a cambios arbitrarios de origen, puede ser más claro mantener un borrador separado y una función de reconciliación explícita. Cuando el valor calculado no debería ser editable, la derivación normal sigue comunicando mejor la intención: se obtiene un resultado de otras dependencias y no se crea una nueva superficie de cambios locales innecesaria.

## Una comprobación entre versiones

Para reproducir la diferencia se instalaron las dos versiones del compilador en un directorio aislado, usando un alias para tener ambas disponibles al mismo tiempo.

```bash
npm install svelte@5.63.0 svelte-prev@npm:svelte@5.62.0
```

El módulo reactivo estudiado contiene una fuente numérica, un objeto compuesto creado mediante `$state.deep`, un derivado normal y otro profundo. Es un módulo de prueba, no un componente con renderizado de la vista.

```js title="example.svelte.js"
export function make() {
  let seed = $state(1);
  const preferences = { draft: $state.deep({ count: seed }) };
  let shallow = $derived({ count: seed });
  let deep = $derived.deep({ count: seed });
  let shallowDouble = $derived(shallow.count * 2);
  let deepDouble = $derived(deep.count * 2);
  let nested = $derived(preferences.draft.count * 2);

  return {
    read: () => [shallowDouble, deepDouble, nested],
    change: () => {
      shallow.count = 3;
      deep.count = 3;
      preferences.draft.count = 4;
    },
    next: () => { seed = 5; },
    replace: () => {
      deep = { count: 7 };
      deep.count = 8;
    }
  };
}
```

La prueba compiló el archivo mediante `compileModule` con la opción `generate: 'client'`, guardó el JavaScript resultante como módulo y lo importó con Node. Las lecturas se hicieron mediante los getters retornados por la función.

```js
import assert from 'node:assert/strict';
import { compileModule } from 'svelte/compiler';
import { readFile, writeFile } from 'node:fs/promises';

const source = await readFile('example.svelte.js', 'utf8');
const out = compileModule(source, {
  generate: 'client',
  filename: 'example.svelte.js'
});
await writeFile('fixture.mjs', out.js.code);
const { make } = await import('./fixture.mjs');

const m = make();
assert.deepEqual(m.read(), [2, 2, 2]);
m.change();
assert.deepEqual(m.read(), [2, 6, 8]);
m.next();
assert.deepEqual(m.read(), [10, 10, 8]);
m.replace();
assert.deepEqual(m.read(), [10, 16, 8]);
```

| Acción | Doble del derivado normal | Doble del derivado profundo | Doble del objeto compuesto |
|---|---:|---:|---:|
| Lectura inicial | 2 | 2 | 2 |
| Mutar las tres propiedades | 2 | 6 | 8 |
| Cambiar la fuente a 5 | 10 | 10 | 8 |
| Sustituir deep y modificar su campo | 10 | 16 | 8 |

Las cuatro comparaciones pasaron. El derivado normal conservó su cálculo anterior tras la mutación directa; el profundo volvió a calcularlo. Al cambiar la fuente, ambos derivados se recalcularon. El objeto creado mediante una expresión `$state.deep` no quedó enlazado automáticamente a la fuente: tomó su valor al crearse y conservó el cambio local posterior.

Por separado se intentó compilar una expresión `$state.deep` dentro de una función y una declaración `$derived.deep` con el compilador 5.62.0. Ambos ejemplos fueron rechazados con el código de diagnóstico `rune_invalid_name`. La prueba completa tiene seis aserciones; confirma un cambio concreto del compilador y del runtime de cliente. No compara tiempos de actualización ni demuestra comportamiento en SSR, hidratación o DOM.

## Cuándo conservar, usar raw o probar deep

| Caso | Elección razonable |
|---|---|
| Variable editable con objeto simple | `$state` tradicional |
| Creación de proxy dentro de una fábrica o una expresión | `$state.deep` desde 5.63 |
| Resultado derivado que se lee pero no necesita mutaciones propias | `$derived` |
| Objeto derivado que debe reaccionar también a mutaciones de sus propiedades y sustituciones | `$derived.deep` |
| Grandes colecciones que se reemplazan completas y no requieren proxies profundos | Considerar `$state.raw` |

El tipo de dato también importa. Si se construye una API que entrega una copia a otro módulo, pasar el proxy no tiene necesariamente la misma semántica que pasar un objeto estático. La documentación ofrece `$state.snapshot` para obtener una representación no proxy cuando corresponde. No hay que convertir cada flujo de datos en un objeto profundamente reactivo solo porque el compilador ahora lo acepta en más lugares.

Antes de introducir las dos runas en una biblioteca compartida, comprueba el intervalo de versiones que soportan sus aplicaciones consumidoras. Un paquete con código Svelte sin compilar que use la nueva sintaxis exige que el entorno que lo compile reconozca esas runas. Publicar esa modificación declarando compatibilidad con una versión anterior sin comprobarla sería una regresión de integración.

La actualización recomendable es acotada: fijar temporalmente la versión 5.63.0 en una rama de prueba, ejecutar la suite existente sin cambiar el código y después migrar únicamente un flujo donde el estado realmente lo necesite. Si la aplicación se renderiza también en servidor, añade pruebas de renderizado e hidratación, así como de cambios locales y recargas de la fuente del borrador. No mezcles esta evaluación con todas las demás novedades y avisos de migración de la rama 5.63.

Lo útil de esta versión no es que exista una nueva palabra para declarar estado. Es que el código puede distinguir la creación de un proxy profundo en una expresión de la creación de un valor derivado que, por decisión explícita, también admite cambios reactivos internos. Esa distinción permite hacer más visible el contrato de una interfaz editable, siempre que la política de recarga y conservación se diseñe aparte.
