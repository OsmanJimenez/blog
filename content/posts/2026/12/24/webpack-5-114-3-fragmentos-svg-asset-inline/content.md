Si una aplicación importa dos vistas diferentes de un mismo SVG con `#id`, ambas deberían poder conservar la referencia a la vista seleccionada aunque el empaquetador incruste el archivo en JavaScript. Hasta Webpack 5.114.2, el mecanismo integrado de `asset/inline` podía eliminar ese fragmento. Webpack 5.114.3 corrige esa situación: conserva el sufijo después de codificar el recurso.

La [versión estable 5.114.3](https://github.com/webpack/webpack/releases/tag/v5.114.3) se publicó el 24 de diciembre a las 03:00 UTC, todavía 23 de diciembre a las 22:00 en Colombia. Entre sus correcciones para la minificación, los módulos y la compilación incremental está la [modificación #24336](https://github.com/webpack/webpack/pull/24336), que afecta a la generación de URL de datos para archivos con fragmento. Es especialmente relevante si una biblioteca de imágenes utiliza referencias a vistas SVG y el proyecto cambia el tipo de recurso en función de su tamaño.

En un laboratorio editorial compilamos un SVG propio con seis importaciones usando Webpack 5.114.2 y 5.114.3, Node.js 24.24.0 y npm 11.21.3. Ejecutamos los dos bundles en Node: doce aserciones comprobaron las URL exportadas. No probamos el renderizado de vistas SVG en navegadores, ni el impacto del parche sobre tiempos de compilación o tamaño comprimido.

## Qué problema resuelve realmente

Imagina un recurso vectorial panorámico que contiene varias vistas nombradas. El archivo completo tiene 80 unidades de ancho, pero una vista llamada `left` define un encuadre de 40 unidades. La URL del archivo y la URL con ese identificador apuntan al mismo documento, aunque la segunda incluye información adicional que puede seleccionar una vista según el elemento y el contexto de uso.

La distinción también interesa cuando se trabaja con fragmentos de documentos, identificadores que señalan recursos dentro de una imagen y componentes que reciben URL de SVG como propiedades. No se trata de añadir caracteres arbitrarios al nombre del archivo. El fragmento pertenece a la referencia que se entrega al consumidor del recurso.

En Webpack existen varios tipos de módulos integrados para gestionar archivos:

| Tipo | Resultado de la importación | Consideración |
|---|---|---|
| `asset/resource` | URL de un archivo emitido | Configuración de nombre, ruta pública y caché |
| `asset/inline` | URL de datos que incorpora el contenido | No se descarga un archivo separado |
| `asset` | Uno de los dos anteriores según condiciones | El resultado puede variar con el tamaño |
| `asset/source` | Contenido como texto | La aplicación debe decidir cómo interpretarlo |

El problema corregido se ubica en la segunda fila y alcanza la tercera cuando el recurso entra en la rama de incrustación automática. Una modificación aparentemente inocente del SVG puede cambiar la decisión de tamaño y, con ella, exponer el fallo.

El fragmento no debe mezclarse con el contenido codificado. El formato de URL de datos Base64 contiene el tipo de medio, un indicador de codificación, una coma y los bytes codificados. El sufijo `#left` va después de esos datos. Si lo insertamos dentro del SVG antes de codificarlo, modificamos el archivo; si lo eliminamos, alteramos la URL que necesitan los consumidores.

## Una prueba antes y después sin frameworks

Instalamos dos versiones independientes de Webpack mediante alias de npm. Esto permite conservar el mismo recurso, configuración y assertions sin cambiar un archivo lock entre comparaciones. Se trata de una carpeta de laboratorio aislada, no de una recomendación para instalar ambas versiones en producción.

```bash
mkdir prueba-fragmentos
cd prueba-fragmentos
npm init -y
npm install --save-dev --save-exact webpack-old@npm:webpack@5.114.2 webpack-new@npm:webpack@5.114.3
```

Guardamos un pequeño SVG de 80 por 40 unidades con dos rectángulos de distinto color. La vista izquierda se llama `left` y delimita la primera mitad de la imagen.

```xml title="icons.svg"
<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40" viewBox="0 0 80 40"><view id="left" viewBox="0 0 40 40"/><rect width="40" height="40" fill="#a0f"/><rect x="40" width="40" height="40" fill="#09a"/></svg>
```

Este SVG es código de ejemplo propio, no una imagen insertada como HTML del artículo. El objetivo es identificar una vista conocida, no comprobar si existen símbolos de un determinado set de iconos.

La entrada del bundle importa el mismo archivo con distintas consultas. Las consultas permiten elegir una regla y el fragmento permite distinguir la vista. No son intercambiables.

```js title="entry.js"
import plain from './icons.svg';
import fragment from './icons.svg#left';
import automatic from './icons.svg?auto#left';
import textual from './icons.svg?text#left';
import custom from './icons.svg?custom#left';
import file from './icons.svg?file#left';
export { plain, fragment, automatic, textual, custom, file };
```

El script usa la API de Webpack para compilar ambas versiones y emplea `assert` de Node para inspeccionar sus exportaciones. Configuramos salida CommonJS y objetivo Node exclusivamente para facilitar la comprobación sin levantar un servidor. No estamos midiendo el comportamiento de un cliente web.


```js title="lab.cjs"
const path = require('node:path');
const assert = require('node:assert/strict');
(async () => {
const svg = require('node:fs').readFileSync('icons.svg','utf8');
for (const pkg of ['webpack-old', 'webpack-new']) {
 const webpack = require(pkg);
 const output = path.resolve('out-'+pkg);
 await new Promise((resolve,reject)=>{
  const compiler=webpack({
   context:__dirname, mode:'development', devtool:false, target:'node',
   entry:'./entry.js', output:{path:output,filename:'bundle.cjs',library:{type:'commonjs2'},publicPath:'/assets/',assetModuleFilename:'[name][ext][query][fragment]'},
   module:{rules:[{test:/\.svg$/,oneOf:[
     {resourceQuery:/auto/,type:'asset',parser:{dataUrlCondition:{maxSize:1024}}},
     {resourceQuery:/text/,type:'asset/inline',generator:{dataUrl:{encoding:false}}},
     {resourceQuery:/custom/,type:'asset/inline',generator:{dataUrl:()=> 'data:text/plain,custom'}},
     {resourceQuery:/file/,type:'asset/resource'},
     {type:'asset/inline'}
   ]}]}
  });
  compiler.run((e,s)=>compiler.close(c=>e||c||s.hasErrors()?reject(e||c||Error(s.toString())):resolve()));
 });
 const x=require(path.join(output,'bundle.cjs'));
 const fixed=webpack.version==='5.114.3';
 assert.equal(Buffer.from(x.plain.split(',')[1], 'base64').toString(), svg);
 assert.equal(x.fragment,x.plain+(fixed?'#left':''));
 assert.equal(x.automatic,x.fragment);
 assert.equal(x.textual.endsWith('#left'),fixed);
 assert.equal(x.custom,'data:text/plain,custom');
 assert.equal(x.file,'/assets/icons.svg?file#left');
 console.log(webpack.version, JSON.stringify({plain:x.plain,fragment:x.fragment,automatic:x.automatic,textual:x.textual,custom:x.custom,file:x.file}));
}
})().catch(e=>{console.error(e);process.exitCode=1});
```

Ejecuta el script con `node lab.cjs`. Cada iteración construye su directorio de salida, cierra el compilador, carga el módulo resultante y comprueba seis propiedades. Las expectativas se adaptan a la versión deliberadamente para documentar la diferencia entre ambas. En una prueba de regresión para una aplicación ya actualizada, lo normal sería exigir siempre el comportamiento corregido.

## Resultados de las doce aserciones

Abreviamos como B la URL Base64 completa sin fragmento, y como P el resultado con codificación porcentual. Ambas contienen el mismo SVG del laboratorio, no versiones distintas de la imagen.

| Exportación | Webpack 5.114.2 | Webpack 5.114.3 |
|---|---|---|
| plain | B | B |
| fragment | B | B seguido de #left |
| automatic | B | B seguido de #left |
| textual | P | P seguido de #left |
| custom | data:text/plain,custom | data:text/plain,custom |
| file | /assets/icons.svg?file#left | /assets/icons.svg?file#left |

En ambas versiones la decodificación de B devuelve exactamente los bytes de nuestro archivo SVG, incluyendo el salto de línea que guardamos al final. Las seis aserciones de cada compilación terminaron sin error. La diferencia observada no exige cambiar el contenido fuente: el dato de la vista permanece en la referencia después de la actualización.

El caso automático utiliza un límite de 1024 bytes y nuestro archivo ocupa 218 bytes. Eso permite garantizar que se elige la rama inline sin depender de una condición implícita de la configuración. Si el límite fuese menor, esta importación podría salir como archivo individual, y no reproduciría el problema.

El caso textual confirma que el cambio no está restringido a Base64. Los caracteres del SVG, incluyendo los colores hexadecimales, aparecen escapados dentro de la URL de datos cuando usamos la otra codificación. El identificador de la vista queda al final sin confundirse con esos caracteres escapados.

El generador personalizado devuelve una cadena deliberadamente sencilla para demostrar el límite de la corrección. El parche no transforma automáticamente todo lo que retorna una función de generación de URL. Si este generador pierde un identificador que tu aplicación necesita, su propia implementación sigue siendo responsable de ello.

Finalmente, el archivo externo usa un patrón con `[query]` y `[fragment]` explícitos. En ambas versiones conserva el nombre visible, la consulta y el identificador. Si cambias ese patrón a uno que no incluya el fragmento, no debes esperar que este parche de generación inline corrija esa decisión de tu configuración.

Los resultados son de la ejecución del bundle, no una comparación visual. Las pruebas que acompañan la modificación oficial también revisan usos desde CSS y `new URL()`; esas rutas no se ejecutaron en nuestro laboratorio. Para confirmar que tu proyecto reproduce o corrige el problema, usa exactamente la forma con la que importa sus recursos.

## Cómo detectarlo en una aplicación existente

No todos los proyectos que tienen SVG necesitan actualizar de inmediato por esta corrección en particular. Si tus iconos se renderizan desde componentes que construyen directamente nodos SVG, nunca se importan como URL de datos y no comparten vistas nombradas, quizás esa ruta de generación no intervenga.

Por el contrario, revisaría las bibliotecas que cuentan con imágenes vectoriales reutilizadas desde archivos compartidos, recursos referenciados a través de hojas de estilo y reglas automáticas que permiten alternar entre un archivo emitido y una URL de datos.

Comienza por identificar la versión realmente resuelta. Un rango de dependencias en el manifiesto no indica necesariamente la versión que el CI está usando:

```bash
npm ls webpack
```

Si el empaquetador llega como dependencia de una herramienta superior, puede haber más de una instalación. La salida del comando ayuda a descubrir cuál utiliza cada plugin o herramienta. No fuerces una versión transitiva sin comprender las compatibilidades del proyecto: revisa si el framework o la integración ya ofrece una actualización soportada.

Después localiza reglas con `asset` o `asset/inline` y referencias de archivo que utilicen el carácter almohadilla. En configuraciones que todavía emplean loaders externos, la generación final puede pertenecer a esos loaders, no a la implementación nativa de Webpack. El comportamiento depende de cuál de ellos procese efectivamente el archivo.

La validación más barata consiste en capturar la cadena exportada en la prueba de un recurso representativo y exigir que conserve el sufijo esperado. Es importante tener también una referencia sin fragmento: no sería correcto añadir el mismo identificador a todas las importaciones. Para complementar las comprobaciones de cadenas, abre la interfaz y compara ambas vistas en el contexto final que usa la aplicación. Con una imagen embebida como fondo CSS y un elemento SVG que referencia un símbolo, las restricciones y mecanismos de renderizado no necesariamente coinciden.

El empaquetado también puede ocurrir en un entorno de desarrollo con una configuración distinta de producción. Los plugins que optimizan recursos o aplican transformaciones posteriores necesitan su propia comprobación. Que el resultado de Webpack conserve el fragmento no garantiza que otra transformación de la URL o del documento mantenga ese identificador disponible.

## ¿Incrustar o emitir el archivo?

Mantener un recurso como archivo externo es una opción cuando sus vistas, símbolos o metadatos deben estar disponibles mediante referencias estables. Puede favorecer la reutilización de un archivo que comparten múltiples páginas, especialmente si tienen una estrategia de caché que invalida el recurso cuando cambia su contenido. La aplicación también puede evitar duplicar la carga binaria en bundles que cambian con mayor frecuencia.

Incrustar una imagen pequeña puede evitar una solicitud adicional y tiene la ventaja de que el recurso viaja junto a su consumidor. Sin embargo, aumenta el tamaño de la representación JavaScript o CSS, y la imagen no cuenta con la misma caché independiente. El coste real en bytes de red depende de cómo se compriman los bundles, de la repetición y de la distribución de las visitas. No lo confundas con el simple aumento de longitud de Base64 respecto de los bytes originales.

Con el tipo automático, conviene verificar ambos lados del umbral o utilizar una regla explícita cuando la identidad de la URL resulte esencial. Una imagen pequeña hoy puede crecer mañana a causa de un nuevo diseño. Si el cambio de ruta de compilación modifica las referencias disponibles, la regresión puede pasar desapercibida hasta que alguien retoca el archivo.

Como alternativa temporal mientras actualizas, puedes optar por `asset/resource` con un patrón que preserve el fragmento, de manera localizada para las imágenes que lo necesitan. Evalúa esa modificación con el mismo caso de prueba y teniendo en cuenta la ruta pública, el despliegue y los requisitos de caché. Evitaría una transformación global que concatene fragmentos indiscriminadamente: puede duplicarlos en rutas ya correctas o interferir con generadores personalizados.

La mejora de Webpack 5.114.3 permite conservar la elección de incorporar o emitir un recurso cuando esa elección tiene sentido para el producto. La prueba clave no es que la compilación termine, sino que la referencia que usa el consumidor conserve la semántica que le asignaste. Un archivo puede seguir siendo válido y la URL puede seguir pareciendo válida aunque haya perdido el encuadre que seleccionaba la aplicación.
