Vite 8.4.5, publicado el 21 de diciembre de 2026, resuelve un problema concreto al construir aplicaciones con `build.target: 'es2026'`: la minificación de CSS mediante [Lightning CSS](https://lightningcss.dev/docs.html) ya puede convertir ese objetivo en versiones de navegador. En la versión anterior, el mismo ajuste podía detener una compilación que incluyera estilos, aunque el mensaje de error no señalara ningún problema en el código JavaScript.

Lo comprobamos en un proyecto mínimo con [Vite 8.4.4](https://github.com/vitejs/vite/releases/tag/v8.4.4) y 8.4.5, Node 24.24.0 y npm 11.21.3. La primera versión falló con el objetivo heredado y con `cssTarget: 'es2026'` explícito; la segunda construyó ambos casos. Las dos pudieron construir con `cssTarget: 'chrome61'`. No se ejecutó la aplicación resultante en navegadores antiguos: el resultado demuestra una diferencia en el compilador, no compatibilidad completa de una aplicación.

## El problema aparece al final de la compilación

Imagina un equipo que actualiza el objetivo JavaScript de una aplicación para aprovechar un conjunto de navegadores recientes. Conserva sus estilos habituales y no modifica el componente que muestra una tarjeta. El ajuste parece pequeño:

```js title="vite.config.js"
export default {
  build: {
    target: 'es2026'
  }
};
```

Sin embargo, si la compilación usa Lightning CSS para minificar las hojas de estilo, ese valor no afecta solamente al código JavaScript. La [documentación de opciones de compilación de Vite](https://es.vite.dev/config/build-options#build-csstarget) indica que `build.cssTarget` hereda el valor de `build.target` cuando no se especifica independientemente. No hace falta que los estilos usen una propiedad especialmente moderna para que aparezca el problema: el conversor de objetivos debe entender primero el valor recibido.

La [implementación incorporada en el PR 24533](https://github.com/vitejs/vite/pull/24533) amplía la tabla de equivalencias entre ediciones de ECMAScript y versiones de navegador que emplea la ruta de CSS. El paquete distribuido de Vite 8.4.5 contiene una entrada para 2026 que incluye Chrome y Edge 147, Firefox 147, Safari e iOS 26.4 y Opera 131. Esa entrada no estaba en 8.4.4. Se trata de una nueva traducción de un ajuste, no de un nuevo motor de renderizado ni de una garantía de que todas las funciones de CSS estén disponibles en esos navegadores.

La distinción importa porque CSS no se rige por ediciones anuales de ECMAScript. Decir que un proyecto utiliza un objetivo JavaScript de una edición concreta y decir que necesita una versión mínima de navegador para sus estilos son decisiones relacionadas, pero no idénticas.

## Reproduce los tres casos sin tocar tu aplicación real

El siguiente laboratorio puede ejecutarse en dos directorios independientes. Instala en cada uno una versión exacta:

```bash
mkdir vite-antes vite-despues
cd vite-antes
npm init -y
npm install --save-exact vite@8.4.4
cd ../vite-despues
npm init -y
npm install --save-exact vite@8.4.5
```

Crea estos tres archivos en ambos directorios. El HTML hace de entrada y JavaScript importa los estilos; no hay plugins ni framework adicionales.

```html title="index.html"
<!doctype html>
<html>
  <head><title>Demo</title></head>
  <body>
    <p class="card">Demo</p>
    <script type="module" src="/main.js"></script>
  </body>
</html>
```

```js title="main.js"
import './style.css';
console.log('demo');
```

```css title="style.css"
.card {
  color: rgba(255, 0, 0, 0.5);
  user-select: none;
}
```

Para repetir la prueba, usa la API de construcción desde un archivo `check.mjs`. Se desactiva la búsqueda del archivo de configuración para que otra configuración no cambie las condiciones del laboratorio. Guarda los resultados antes de pasar al siguiente escenario porque cada compilación sustituye el directorio de salida anterior.

```js title="check.mjs"
import { build, version } from 'vite';
import { readFile, readdir } from 'node:fs/promises';

for (const cssTarget of [undefined, 'chrome61', 'es2026']) {
  try {
    await build({
      configFile: false,
      logLevel: 'silent',
      build: {
        target: 'es2026',
        cssTarget,
        outDir: 'dist',
        emptyOutDir: true
      }
    });

    const names = await readdir('dist/assets');
    const css = names.find(n => n.endsWith('.css'));
    const result = await readFile('dist/assets/' + css, 'utf8');
    console.log(version, cssTarget ?? 'heredado', result.trim());
  } catch (error) {
    console.log(
      version, cssTarget ?? 'heredado', error.message
    );
  }
}
```

Ejecuta `node check.mjs` desde ambos directorios. Como el script captura los errores para continuar, no uses simplemente su código de salida como indicador de que todos los escenarios construyeron. Lee cada resultado. En el laboratorio se obtuvieron las mismas versiones de Lightning CSS (1.33.0) y Rolldown (1.5.1) en ambos árboles de dependencias.

| Vite | cssTarget | Resultado observado |
| --- | --- | --- |
| 8.4.4 | Heredado | Error: Unsupported target "es2026" |
| 8.4.4 | chrome61 | Compila, emite rgba |
| 8.4.4 | es2026 | Error: Unsupported target "es2026" |
| 8.4.5 | Heredado | Compila, emite hexadecimal de ocho dígitos |
| 8.4.5 | chrome61 | Compila, emite rgba |
| 8.4.5 | es2026 | Compila, emite hexadecimal de ocho dígitos |

En el archivo CSS también se observó una diferencia de prefijo: el objetivo 2026 agregó `-webkit-user-select:none` al lado de la declaración original en esta muestra, mientras que el objetivo Chrome 61 no lo agregó. No es una inconsistencia por sí sola: el conjunto moderno no es simplemente «Chrome y nada más», incluye varios motores. Las decisiones de transformación se toman respecto de los destinos solicitados. Si cambian las dependencias transitivas, puede cambiar el formato textual de la salida; conserva el archivo de bloqueo de cada prueba para reproducir exactamente el contexto.

No conviene utilizar estos resultados para deducir que el objetivo más reciente siempre produce archivos menores ni que un prefijo determinado debe aparecer en cualquier hoja de estilos. No se midió el tamaño de una aplicación real. Una comprobación que exija el texto exacto de todo el CSS puede empezar a fallar por un cambio legítimo de minificación que no afecta a la presentación.

## Cuándo mantener los dos objetivos separados

Un equipo puede tener una pequeña aplicación cuyo código JavaScript funciona en navegadores modernos, pero necesita conservar cierta representación CSS para una WebView concreta. La propia documentación de Vite utiliza el ejemplo de un navegador embebido que admite JavaScript moderno pero no acepta colores hexadecimales con alfa. En ese caso, el objetivo de CSS sirve para evitar una optimización que alteraría una representación compatible.

La muestra anterior hace visible la decisión: un caso conserva la llamada `rgba(255,0,0,.5)`, el otro expresa el mismo color mediante `#ff000080`. El objetivo `chrome61` no significa que el proyecto entero vaya a funcionar en Chrome 61; solo se usó como una opción explícita para el tratamiento de los estilos. El código JavaScript siguió configurado para ES2026. Si tu contrato de soporte incluye entornos más antiguos, define y valida ambos objetivos, además de comprobar APIs en ejecución.

También puedes configurar un conjunto explícito de navegadores para CSS. Esta opción resulta interesante cuando la política de soporte describe navegadores concretos en lugar de una edición ECMAScript:

```js
export default {
  build: {
    target: 'es2026',
    cssTarget: ['chrome147', 'firefox147', 'safari26.4']
  }
};
```

Esta variante es una propuesta de configuración, no una cuarta prueba del laboratorio. Revisa cuáles corresponden a tu contrato; los números del ejemplo no pretenden ser una recomendación universal. Tampoco confundas `build.cssTarget` con `css.lightningcss.targets`: en la etapa de minificación con Lightning CSS, las opciones de construcción prevalecen según la documentación de Vite.

## Qué comprobar al incorporar 8.4.5

Si ya usabas un objetivo de navegador explícito para CSS, no hace falta quitarlo por el solo hecho de que la nueva versión acepte ES2026. La decisión depende de qué navegadores debes sostener, no de si el compilador deja de lanzar la excepción.

Ejecuta una compilación con las dependencias fijadas antes de actualizar y otra después. Guarda los archivos generados y observa si aparecen cambios inesperados en colores, prefijos u otras propiedades que tu producto utiliza. Para validar una hoja de estilo pequeña, se puede inspeccionar la representación de una declaración como en el laboratorio. Para una aplicación real, la inspección del archivo no sustituye una prueba visual y funcional en los navegadores y WebViews definidos por el equipo.

Si tu compilación anterior fallaba, distingue el fallo que termina todo el proceso de un caso donde el CSS se generó correctamente pero luego se interpreta de forma distinta. La excepción del primer caso pide revisar la configuración y la versión de Vite; el segundo pide una reproducción en el navegador afectado. El principio de comparar el entorno de prueba con el de producción también se desarrolla en la [guía de revisiones de navegador en CI](/posts/playwright-1-66-1-revisiones-navegadores-ci/).

Las [notas de Vite 8.4.5](https://github.com/vitejs/vite/releases/tag/v8.4.5) describen otras correcciones relacionadas con el modo de observación, las actualizaciones en caliente de hojas de estilo y la generación de mapas de código. Esos cambios no formaron parte del laboratorio y deben validarse por separado si afectan a tu sistema. En este caso concreto, la mejora permite volver a una configuración heredada cuando expresa correctamente tu política de compatibilidad; evita eliminar una diferencia entre JavaScript y CSS que sí sea intencional.
