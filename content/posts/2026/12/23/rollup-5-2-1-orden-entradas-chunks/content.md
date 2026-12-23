Rollup 5.2.1, publicado como versión estable el 22 de diciembre de 2026, modifica el orden de los elementos que devuelve su API al generar o escribir varios archivos de salida. La primera parte del arreglo `output` respeta ahora el orden de las entradas definidas por el usuario. Es una mejora concreta para quien mantiene un generador de manifiestos, integra varias páginas HTML o consume el empaquetador desde una herramienta propia.

El cambio no consiste en ordenar todos los módulos de una aplicación ni en alterar el momento en que se ejecuta un archivo JavaScript. En una prueba editorial con Rollup 5.2.0 y 5.2.1 construimos un paquete de tres entradas con nombre, una entrada adicional de plugin, una dependencia compartida y un recurso de texto. Cambió el orden de los resultados, pero los seis nombres de archivo y sus contenidos coincidieron. No medimos velocidad ni probamos una aplicación real.

## Qué cambia en 5.2.1 y quién debería revisarlo

Las [notas del lanzamiento](https://github.com/rollup/rollup/releases/tag/v5.2.1) incluyen varias correcciones de empaquetado. Nos centraremos en el cambio [#6799](https://github.com/rollup/rollup/pull/6799), que ajusta cómo se presenta la colección de resultados de `bundle.generate()` y `bundle.write()`. La versión anterior podía devolver las entradas en una secuencia distinta de la declaración de `input`; cualquier consumidor que relacionara ambos arreglos por índice se exponía a asociaciones incorrectas.

La nueva garantía, explicada en la documentación y en el cambio de código, permite distinguir cuatro grupos:

- Los chunks de entrada declarados en `input`, según su orden.
- Las entradas adicionales generadas mediante plugins.
- Los demás chunks, como dependencias extraídas y ciertos módulos cargados dinámicamente.
- Los recursos de salida que no son chunks de JavaScript.

Cuando la configuración recibe un arreglo, una misma entrada resuelta más de una vez puede producir un único chunk, ubicado según la primera aparición correspondiente. Cuando `input` es un objeto con nombres, se usa el orden de sus claves tal como lo determina JavaScript. No hay una garantía nueva de que los chunks restantes se ordenen todos alfabéticamente o de que sus posiciones sean permanentes.

Esta distinción interesa sobre todo a quien emplea Rollup programáticamente. Si una aplicación invoca una configuración estándar sin inspeccionar el resultado, el cambio puede no requerir ninguna acción. La actualización sí merece una prueba si un script de construcción usa `output[0]`, comprueba un snapshot de todos los archivos o toma decisiones sobre HTML, manifiestos o distribución a partir del orden de ese arreglo.

## Caso concreto: tres nombres, dos módulos y un plugin

Imagina un sistema de documentación que construye un panel, un editor y una segunda presentación del panel con otro nombre. Los dos primeros comparten una utilidad; un plugin también emite un punto de entrada auxiliar y un recurso de texto. Lo relevante no es la función aleatoria de nuestro ejemplo sino que los dos módulos consumen el mismo valor, lo que facilita observar un chunk compartido.

La prueba usa módulos virtuales para que ningún archivo de una aplicación particular determine la resolución. Se ejecutó con Node.js 24.24.0, npm 11.21.3 y los paquetes publicados de Rollup 5.2.0 y 5.2.1. Ambos se instalaron mediante alias de npm en un directorio temporal:

```bash
mkdir rollup-orden
cd rollup-orden
npm install --no-audit --no-fund \
  rollup-old@npm:rollup@5.2.0 \
  rollup-new@npm:rollup@5.2.1
```

Guarda el siguiente archivo como `lab.mjs`. Dentro de cada ejecución comprobamos los resultados en memoria y después de escribirlos. Comparamos también el conjunto de archivos producido por las dos versiones sin depender de la posición.

```js title="lab.mjs"
import assert from 'node:assert/strict';
import * as old from 'rollup-old';
import * as next from 'rollup-new';

const input = {
  panel: 'virtual:panel',
  editor: 'virtual:editor',
  mirror: 'virtual:panel'
};

const files = {
  'virtual:panel':
    'import { n } from "virtual:shared"; console.log("panel", n);',
  'virtual:editor':
    'import { n } from "virtual:shared"; console.log("editor", n);',
  'virtual:shared': 'export const n = Math.random();',
  'virtual:extra': 'console.log("extra");'
};

const normalize = output => Object.fromEntries(
  output.map(x => [
    x.fileName,
    x.type === 'chunk' ? x.code : String(x.source)
  ])
);

async function run(api) {
  const b = await api.rollup({
    input,
    plugins: [{
      name: 'fixture',
      buildStart() {
        this.emitFile({
          type: 'chunk',
          id: 'virtual:extra',
          name: 'extra'
        });
        this.emitFile({
          type: 'asset',
          fileName: 'notice.txt',
          source: 'fixture'
        });
      },
      resolveId(id) {
        if (id in files) return id;
      },
      load(id) {
        return files[id];
      }
    }]
  });

  try {
    const opts = {
      format: 'es',
      entryFileNames: '[name]-[hash].js',
      chunkFileNames: 'shared-[hash].js'
    };

    const g = await b.generate(opts);
    const w = await b.write({
      ...opts, dir: 'out-' + api.VERSION
    });
    const order = x => x.output.map(y =>
      y.type === 'chunk' ? y.name : y.fileName
    );

    console.log(api.VERSION, 'generate', order(g), 'write', order(w));
    assert.deepEqual(order(g), order(w));
    assert.deepEqual(normalize(g.output), normalize(w.output));
    return g.output;
  } finally {
    await b.close();
  }
}

const a = await run(old);
const b = await run(next);
assert.deepEqual(normalize(a), normalize(b));
assert.deepEqual(
  b.filter(x => x.type === 'chunk' && x.isEntry).map(x => x.name),
  ['panel', 'editor', 'mirror', 'extra']
);
console.log('passed');
```

Ejecuta `node lab.mjs`. Se crearán dos directorios de salida en esta carpeta de prueba. El cierre del bundle en el bloque `finally` es importante: permite que los plugins liberen recursos aunque falle una comprobación.

### Lo que ocurrió realmente

| Versión | Primeros cuatro resultados (entradas) | Últimos dos | Coincidencia generate/write |
| --- | --- | --- | --- |
| 5.2.0 | editor, extra, mirror, panel | virtual_shared, notice.txt | Sí |
| 5.2.1 | panel, editor, mirror, extra | virtual_shared, notice.txt | Sí |

Las seis aserciones del programa pasaron. Las cuatro primeras comprueban secuencia y contenido entre las operaciones de generación y escritura de cada versión. La quinta compara el nombre final y contenido de los seis archivos sin contar el orden. La última comprueba la secuencia de los cuatro chunks de entrada de 5.2.1.

Obsérvese que `mirror` y `panel` corresponden al mismo identificador de módulo, pero tienen alias distintos en la configuración. Un proceso que agrupe exclusivamente por identificador puede perder esa diferenciación. En este caso conservamos ambos nombres. También comprobamos que la inclusión de `[hash]` en los nombres de archivo no impidió que el nuevo resultado respetara el orden.

Limitaciones: la comparación se hizo con un plugin sintético sencillo, formato ES y sin mapas de código fuente. Leemos los valores devueltos por ambas APIs, no inspeccionamos los archivos escritos en disco byte a byte. Tampoco ejecutamos el JavaScript emitido ni probamos al mismo tiempo varias compilaciones. No se puede extrapolar el resultado de los hashes a todos los proyectos: otros cambios de la misma actualización pueden afectar código y archivos finales.

## Evita que el manifiesto dependa de índices

El nuevo orden reduce sorpresas, pero conviene revisar los scripts que se construyeron suponiendo una relación uno a uno entre entradas y posiciones. Por ejemplo, esta forma resulta frágil:

```js
// No recomendado para construcciones con entradas adicionales
const manifest = Object.fromEntries(
  Object.keys(input).map((name, index) => [
    name, result.output[index].fileName
  ])
);
```

En la versión anterior de nuestra prueba, la clave `panel` habría recibido el archivo de `editor`. La segunda clave habría recibido el archivo auxiliar emitido por el plugin. Un HTML que use ese manifiesto puede cargar código que pertenece a otra página, incluso si el empaquetado terminó correctamente.

Con la configuración concreta del laboratorio, se puede usar la información de cada chunk en lugar del índice. No hace falta reconstruir nombres que incluyan hashes; se toma el nombre final calculado por Rollup.

```js
const manifest = Object.fromEntries(
  Object.keys(input).map(name => {
    const matches = result.output.filter(chunk =>
      chunk.type === 'chunk' &&
      chunk.isEntry &&
      chunk.name === name
    );
    if (matches.length !== 1) {
      throw new Error('Entrada ausente o ambigua: ' + name);
    }
    return [name, matches[0].fileName];
  })
);
```

Este segundo fragmento es una propuesta de adaptación, no una prueba ejecutada del laboratorio principal. Funciona como punto de partida si se utilizan nombres controlados, distintos y estables. Una integración con nombres sanitizados, entradas emitidas con el mismo nombre por plugins o nombres derivados de módulos debe comprobar sus propias convenciones. No conviertas automáticamente este ejemplo en una librería universal de manifiestos.

Si además importa saber qué módulo sirve un chunk, la API ofrece `facadeModuleId` en los objetos de salida de tipo chunk. El identificador tiene ventajas frente a un número de posición, pero no identifica necesariamente un alias único: en nuestra configuración existen dos alias para el mismo módulo. Por eso una selección de entradas debe tener en cuenta el contrato real (nombres lógicos, módulos resueltos o una combinación de ambos), no una suposición sobre la forma del arreglo.

## Qué no cambia y por qué no debes ordenar toda la salida

La descripción del cambio #6799 explica que la ordenación ocurre en la colección que se devuelve al consumidor. El mapa de módulos y el orden de los hooks de plugins no se transforman por esa modificación específica. Si necesitas que una dependencia se ejecute antes de otra, declara una dependencia en el grafo de importaciones; no intentes obtener esa propiedad recolocando los elementos de `output`.

Por la misma razón, ordenar externamente todos los resultados mediante `fileName.localeCompare()` no es equivalente a un manifiesto de entradas. El orden alfabético puede ser útil para comparar un conjunto de archivos o generar una representación estable en un informe, pero mezcla archivos con roles distintos. Un nombre con hash puede cambiar al modificarse el contenido, mientras la clave lógica de una página sigue siendo la misma. Si un consumidor externo exige un orden particular, conviene establecerlo en su propio contrato.

En [la API JavaScript](https://rollupjs.org/javascript-api/) se distinguen las operaciones de generación en memoria y de escritura. Los plugins, por su parte, disponen de hooks con la información del bundle. Un script que necesita inspeccionar un resultado final puede usar los objetos retornados; un plugin que necesita transformar o agregar recursos durante la compilación debe elegir el hook apropiado según [la documentación de plugins](https://rollupjs.org/plugin-development/). El cambio de secuencia no sustituye esa elección.

## Checklist de actualización para una integración existente

La publicación es un parche estable de Rollup, no una propuesta pendiente. Antes de concluir que todos los cambios llegan a un proyecto construido con otro empaquetador, comprueba la versión efectiva del árbol de dependencias. En proyectos con npm, por ejemplo, `npm ls rollup` permite localizar quién consume qué versión. No instales Rollup directamente sobre una aplicación si su herramienta principal gestiona la versión transitiva y no requiere esa dependencia adicional.

Para una integración propia:

1. Identifica operaciones que consumen `bundle.generate()` y `bundle.write()`.
2. Busca especialmente accesos por índice, comparaciones de snapshots sin clasificación por tipo y manifiestos escritos al iterar toda la salida.
3. Crea un conjunto de prueba con, al menos, dos entradas que usan una dependencia compartida; agrega una entrada generada por plugin si la integración admite plugins.
4. Ejecuta el empaquetado en ambas versiones con la misma entrada, opciones y dependencias y compara primero el mapa nombre-contenido. Evalúa por separado la secuencia.
5. Después comprueba que el HTML o manifiesto final apunta a los archivos de su entrada lógica, que todas las referencias existen y que el consumidor arranca correctamente. Estas pruebas de integración no se ejecutaron en este artículo.
6. Revisa el resto de correcciones de 5.2.1 si tus aplicaciones incluyen expresiones complejas durante tree-shaking, enlaces de exportación o formatos como SystemJS. Nuestra prueba no cubre esas correcciones.

Si el resultado esperado por tu integración es un listado ordenado de páginas, la nueva versión te proporciona una base más predecible. Si la consecuencia de una asociación equivocada es servir un archivo incorrecto, conviene mantener además una comprobación de identidad y unicidad. Es una diferencia pequeña en una API con un efecto directo en cómo se diseñan las herramientas de build.

La decisión no es actualizar para obtener una promesa de rendimiento. Es aprovechar una semántica de salida ahora documentada y eliminar las asociaciones implícitas que hacían peligroso consumir el resultado por posición.
