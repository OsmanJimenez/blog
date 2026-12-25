Una hoja de estilos puede contener exactamente la regla que necesitas y, sin embargo, el JavaScript generado no utilizar la clase correspondiente. Si el problema aparece solamente después de guardar un archivo durante el desarrollo, y desaparece al reiniciar el empaquetador, puede que estés ante un fallo de invalidación del código generado, no ante un conflicto de especificidad o de orden de las reglas CSS.

[Webpack 5.114.4](https://github.com/webpack/webpack/releases/tag/v5.114.4), publicado el 25 de diciembre de 2026 a las 06:33 UTC (01:33 en Colombia), incluye una reparación específica para ese escenario: la composición transitiva de clases mediante CSS Modules. Encontramos una diferencia reproducible comparando el parche anterior con el nuevo, sin instalar un framework, sin crear un DOM y sin utilizar loaders de terceros.

En cuatro sesiones reales de observación de archivos, con Node.js 24.24.0 y npm 11.21.3, comprobamos que webpack 5.114.3 con caché de memoria actualizaba el archivo CSS, pero conservaba una lista desactualizada de clases en JavaScript. Webpack 5.114.4 actualizó los dos artefactos. La versión anterior también funcionó correctamente al desactivar la caché. Doce aserciones verificaron las clases exportadas y la aparición de la nueva regla en el CSS. Este laboratorio no mide rendimiento ni verifica HMR en un navegador; su alcance es la compilación incremental.

## Qué significa componer una clase de manera transitiva

CSS Modules permite referirse a clases locales de un archivo sin tener que conocer su identificador final de producción. Los nombres exportados por el módulo son el contrato que consume la aplicación. Esto ayuda a reducir colisiones entre componentes escritos por distintos equipos, aunque las reglas generadas siguen siendo CSS y están sujetas a su cascada habitual.

Una tarjeta de interfaz puede reutilizar estilos de otro módulo. Pensemos en tres piezas independientes:

- Una clase de tarjeta añade el color de un elemento.
- Una clase intermedia aporta la tipografía y compone una clase de la capa base.
- La clase base contiene las reglas compartidas por varias partes de la interfaz.

Mediante `composes`, el primer módulo no necesita importar explícitamente cada detalle de la tercera capa. La composición no duplica las declaraciones dentro de cada selector: el empaquetador exporta una lista de clases que, aplicadas simultáneamente al elemento, permiten que actúen los estilos correspondientes.

Aunque para el autor del componente solo existe un nombre importado desde JavaScript, el empaquetador debe mantener la relación completa entre los nombres generados. Eso significa que cambiar la última capa puede afectar al resultado exportado por la primera, aun cuando ninguno de los archivos intermedios haya cambiado.

Una modificación de color en la última pieza no necesariamente altera los nombres exportados. En cambio, si esa pieza empieza a componer una clase adicional, la lista que recibe el componente debería incorporar dicha clase. Esta distinción hace que el problema sea fácil de ocultar en pruebas que solamente comprueban que el texto CSS cambia.

## Un fallo de invalidación, no una nueva regla de CSS

La [corrección #24469](https://github.com/webpack/webpack/pull/24469) modifica varias partes del generador de código. Una idea central es que los módulos cuyas referencias quedan incorporadas en el resultado de otro módulo también pueden influir en la clave utilizada para detectar si el código generado sigue siendo válido.

Si las referencias directas de un módulo conservan su identidad pero una dependencia más profunda cambia, comprobar solamente las primeras puede ser insuficiente. El resultado que se reutiliza de la caché depende, en realidad, de más información que el archivo original de ese módulo.

El parche incorpora una comprobación de los identificadores referenciados al evaluar si todavía es válido reutilizar determinados datos de compilación. El generador CSS considera los módulos alcanzados por composición o importación y añade información de sus compilaciones a la huella del módulo que utiliza esos resultados. El cambio también alcanza otros tipos de exportación CSS y referencias desde HTML. No todos esos caminos están cubiertos por el experimento de este artículo.

En esta serie de versiones ya habíamos abordado [una corrección de recursos SVG y fragmentos](/posts/webpack-5-114-3-fragmentos-svg-asset-inline/). La novedad de hoy es independiente: no afecta a cómo se conserva un fragmento de URL, sino a la coherencia entre las clases de CSS Modules que una aplicación importa y las hojas emitidas tras una modificación.

## Laboratorio: dos versiones y dos políticas de caché

La [documentación de CSS nativo](https://webpack.js.org/guides/native-css/) distingue este soporte de la configuración tradicional de loaders externos. Para aislar la regresión elegimos expresamente el tipo `css/module` y no usamos `css-loader`, `style-loader` ni complementos adicionales.

El nombre local será el nombre de la clase original, en lugar de un identificador más complejo. Esto simplifica la comparación en consola. No es una recomendación para desplegar aplicaciones reales: si se pierde la separación de nombres entre módulos, dos clases con el mismo nombre podrían colisionar.

Crea una carpeta temporal fuera de tu repositorio habitual. Los alias de npm permiten cargar ambas versiones en el mismo proceso, cada una con su implementación, mientras las pruebas crean directorios de entrada y salida independientes.

```bash
mkdir prueba-webpack-composes
cd prueba-webpack-composes
npm init -y
npm install --save-exact webpack-old@npm:webpack@5.114.3 webpack-new@npm:webpack@5.114.4
```

El siguiente script utiliza la API de Node.js de webpack. No modifica código de la aplicación bajo prueba, excepto el archivo que él mismo creó en un directorio temporal. El paquete JavaScript generado se exporta como CommonJS para poder leer la lista real desde Node.js. Sigue siendo una compilación con destino web; no es un servidor de producción.

En cada sesión se parte de tres archivos CSS, se espera al primer resultado y se guarda un cambio en el tercer archivo. En el segundo resultado se comprueba la lista de clases exportada por el primero y el contenido de la hoja de estilos emitida.

```js title="lab.cjs"
const { mkdtempSync, writeFileSync, readFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const assert = require('node:assert/strict');
async function run(webpack, useCache) {
  const dir = mkdtempSync(join(tmpdir(), 'css-chain-'));
  const put = (name, data) => writeFileSync(join(dir, name), data);
  put('index.js', 'import {a} from "./a.module.css"; export default a;');
  put('a.module.css', '.a { composes: b from "./b.module.css"; color: blue; }');
  put('b.module.css', '.b { composes: c from "./c.module.css"; font-weight: bold; }');
  put('c.module.css', '.c { color: red; }');
  const compiler = webpack({
    mode: 'development', target: 'web', context: dir,
    entry: './index.js', devtool: false,
    cache: useCache ? {type:'memory'} : false,
    output: {path:join(dir,'dist'), filename:'bundle.cjs',
      cssFilename:'main.css', uniqueName:'app',
      library:{type:'commonjs2'}, publicPath:''},
    experiments: {css:true},
    module:{generator:{'css/module':{localIdentName:'[local]'}},
      rules:[{test:/\.module\.css$/,type:'css/module'}]}
  });
  try {
    return await new Promise((resolve,reject)=>{
      const results = [];
      const timeout=setTimeout(()=>finish(new Error('Watch timeout')),15000);
      const watcher = compiler.watch({aggregateTimeout:50}, (err, stats)=>{
        if(err || stats.hasErrors()) return finish(err || new Error(stats.toString()));
        try {
          const path=join(dir,'dist','bundle.cjs');
          delete require.cache[require.resolve(path)];
          const names = require(path).default;
          const css = readFileSync(join(dir,'dist','main.css'),'utf8');
          results.push({names,hasD:/\.d\s*\{/.test(css)});
          if(results.length===1) {
            setTimeout(()=>put('c.module.css',
              '.d { padding: 8px; }\n.c { composes: d; color: red; }'),200);
          } else finish();
        } catch(e){finish(e);}
      });
      function finish(error){
        clearTimeout(timeout);
        watcher.close(()=>error ? reject(error) : resolve(results));
      }
    });
  } finally { rmSync(dir,{recursive:true,force:true}); }
}
(async()=>{
  for (const alias of ['webpack-old','webpack-new']) {
    const webpack=require(alias);
    for (const cache of [true,false]) {
      const results=await run(webpack,cache);
      console.log(webpack.version,cache,results);
      assert.deepEqual(results[0],{names:'a b c',hasD:false});
      assert.equal(results[1].hasD,true);
      assert.equal(results[1].names,
        alias==='webpack-old' && cache ? 'a b c' : 'a b c d');
    }
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
```

Ejecuta `node lab.cjs`. El límite de 15 segundos permite que el ensayo termine con un error si la observación de archivos no reacciona. Una espera agotada no confirma el fallo de webpack: puede indicar problemas de monitorización del sistema de archivos del entorno donde se ejecuta.

Estas son las observaciones obtenidas, usando exactamente el mismo cambio sobre los archivos:

| Versión | Caché | Clases antes | Clases después | Nueva regla `.d` |
| --- | --- | --- | --- | --- |
| 5.114.3 | Memoria | a b c | a b c | Sí |
| 5.114.3 | Desactivada | a b c | a b c d | Sí |
| 5.114.4 | Memoria | a b c | a b c d | Sí |
| 5.114.4 | Desactivada | a b c | a b c d | Sí |

Antes de guardar el cambio, todas las sesiones exportaron `a b c` y ninguna contenía la regla `.d`. Después de guardar, webpack 5.114.3 con caché de memoria generó la nueva regla, pero su exportación seguía sin incluir `d`. No se produjo un error de compilación. Esa es la diferencia decisiva: los dos resultados parecen válidos por separado, pero juntos incumplen el contrato esperado.

Con 5.114.4, la lista incluyó `d` incluso cuando la caché permaneció habilitada. La comparación sin caché sirve como control para ambas versiones. No aislamos cada cambio interno del PR y no probamos caché persistente en disco, loaders, CSS-in-JS, servidor de desarrollo ni estilos calculados.

## Cómo decidir dónde buscar en una aplicación existente

El resultado anterior no significa que todo estilo que desaparece o queda antiguo tenga este origen. Conviene revisar varios niveles antes de atribuir el problema al empaquetador.

Primero, comprueba qué clases hay en el elemento que se ve afectado. Si están todas las que deberían estar, inspecciona reglas, especificidad, condiciones de medios, capas y orden de hojas. Modificar la caché de compilación no arreglará una regla anulada por otra.

Segundo, comprueba si la lista exportada al código de tu aplicación coincide con la esperada después del cambio. Cuando uno de los nombres ya no existe en el programa, pero el selector sí está presente en la hoja de estilos, tienes una evidencia que apunta a la generación de código o a un artefacto de JavaScript antiguo.

Tercero, compara el contenido de los archivos servidos con los archivos recién generados. En un sistema con servidor de desarrollo, HMR y service workers, puede existir otro salto entre la salida de webpack y el navegador. Si los archivos generados son coherentes en cada compilación pero la pantalla no reacciona, debes investigar esa entrega o la actualización del runtime por separado. Nuestra prueba elimina esas capas para identificar el problema de webpack.

Finalmente, inspecciona qué versión se encuentra realmente en el árbol de dependencias. `npm ls webpack` puede revelar que un framework u otra herramienta depende de una versión distinta a la que instalaste directamente. No basta con observar una versión nueva en tu archivo de dependencias si no es esa la que efectúa la compilación.

## Actualizar, desactivar caché o simplificar la composición

Si tu configuración utiliza CSS nativo con composición entre módulos y reproduce el fallo, actualizar a 5.114.4 es la primera opción que merece comprobarse. Es un cambio de parche, pero sigue siendo una modificación de dependencias. Debe evaluarse con la configuración propia de cada proyecto, sobre todo si lo gestiona un framework que fija versiones compatibles.

La configuración `cache: false` es una salida provisional para un escenario como el evaluado. El coste es que se limita una optimización importante para el desarrollo incremental. No medimos cuánto se ralentiza la compilación: eso depende del número de módulos, transformaciones, equipo y patrón de edición. Por lo tanto, utilizarlo permanentemente no es una decisión que derive del laboratorio.

Otra alternativa consiste en aplicar explícitamente varias clases de módulos diferentes, en vez de delegar toda su composición a una cadena profunda. Esto vuelve visibles ciertas dependencias para quien mantiene el componente, pero puede introducir repetición y cambios en muchos consumidores al evolucionar los estilos compartidos. Sería una decisión de diseño, no un requisito para actualizar webpack.

Los proyectos que usan loaders externos pueden tener mecanismos de caché y de composición diferentes. La [guía nativa](https://webpack.js.org/guides/native-css/) permite determinar si el CSS de un proyecto realmente termina en esta ruta del generador. Migrar todo un diseño de estilos solo para intentar resolver esta regresión tendría un alcance desproporcionado sin una prueba previa.

## Qué conservar como prueba de regresión

Es habitual que una integración continua ejecute una sola compilación limpia. En ese caso, una regresión que necesita conservar datos de una compilación anterior puede pasar desapercibida incluso cuando la compilación inicial y el resultado final reconstruido desde cero son correctos.

Para cubrir este caso, una prueba útil no debe limitarse a construir un componente. Tiene que conservar el compilador entre dos cambios, modificar solo una dependencia profunda y verificar la coherencia entre las dos salidas, como hace el ejemplo. La [API de Node.js](https://webpack.js.org/api/node/) permite controlar ese proceso de observación sin levantar un servidor de desarrollo completo.

En una integración más cercana a producción puedes repetir la prueba con identificadores locales reales, caché de disco si la utilizas y los complementos que generan HTML o estilos. Una prueba posterior del navegador debe confirmar que el elemento presenta los estilos esperados tras una actualización, no solo que los archivos contienen ciertos nombres. Cada etapa responde una pregunta distinta.

El punto de partida para repasar la actualización es sencillo: si cambias la base de una composición, no basta con que la hoja CSS emitida refleje ese cambio. Los consumidores de la composición también tienen que recibir la lista correspondiente de clases. Con la configuración aislada que verificamos, webpack 5.114.4 recupera esa coherencia manteniendo habilitada la caché en memoria.
