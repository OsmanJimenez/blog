La revisión 1.66.1 de Playwright tiene un detalle importante para quien mantiene pruebas de integración en CI: cambia las revisiones de los tres motores de navegador que usa la herramienta. No basta con actualizar el paquete de JavaScript si el entorno conserva una instalación de navegadores de la versión anterior. Incluso WebKit, anunciado como 27.2 en las dos versiones, pasa a utilizar una revisión distinta de sus binarios.

La [versión estable 1.66.1](https://github.com/microsoft/playwright/releases/tag/v1.66.1) se publicó en GitHub el 18 de diciembre de 2026 a las 00:10 UTC; el [registro npm](https://registry.npmjs.org/playwright) contiene el paquete desde la noche anterior en UTC. Es una revisión de mantenimiento de la serie 1.66, cuya primera entrega fue el 10 de diciembre. Las notas de la actualización incluyen nuevas compilaciones de Chromium, Firefox y WebKit, cambios en las imágenes Docker y una corrección relacionada con el idioma que expone WebKit en macOS.

En lugar de atribuir a la actualización un aumento de rendimiento o una solución a todos los fallos intermitentes, vamos a aislar un problema concreto: **cómo saber qué ejecutable necesita Playwright y por qué restaurar la caché antigua no garantiza que se pueda iniciar**.

## La versión del paquete y la revisión del navegador

Cuando Playwright necesita un navegador administrado por la propia herramienta, utiliza un catálogo de binarios que acompaña al paquete instalado. No resuelve esa dependencia consultando cada vez cuál es la última versión de Chrome disponible públicamente.

Por eso conviene distinguir tres datos:

- La versión del paquete JavaScript, por ejemplo 1.66.1.
- La versión del motor o navegador, como Chromium 161.0.8219.4.
- La revisión interna con la que Playwright identifica el directorio de descarga, por ejemplo 1260.

El caso de WebKit en esta actualización muestra por qué el segundo dato no siempre basta: el número de versión anunciado no cambió, pero sí la revisión interna. Si el directorio de instalación de la versión antigua contiene `webkit-2405`, eso no acredita la presencia de `webkit-2413`.

La [guía de navegadores del proyecto](https://github.com/microsoft/playwright/blob/v1.66.1/docs/src/browsers.md) explica este vínculo y la posible necesidad de repetir la instalación de navegadores al actualizar Playwright. También documenta otras formas de ejecución, como utilizar canales de Chrome o Edge instalados en el sistema. No es lo mismo ejecutar ese navegador de sistema que utilizar Chromium gestionado por Playwright.

## Prueba reproducible: qué instala realmente cada revisión

Se ejecutó el siguiente experimento en un entorno Linux aislado con Node.js 24.24.0. No se descargaron binarios de navegadores y no se ejecutaron páginas web. Se compararon el plan de instalación de dos paquetes npm exactos y el mensaje de inicio obtenido al buscar un binario en un directorio vacío.

Para reproducirlo en Linux con Bash:

```bash
mkdir playwright-browser-lab
cd playwright-browser-lab
npm init -y
PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm install --save-exact \
  old@npm:playwright@1.66.0 new@npm:playwright@1.66.1
```

Los alias permiten usar las dos versiones sin sustituir una por otra. Es un laboratorio desechable, no una recomendación de incorporar dos Playwright en el proyecto real.

Podemos pedir al instalador que nos indique la operación que haría, sin descargar los archivos:

```bash
export PLAYWRIGHT_BROWSERS_PATH="$PWD/cache-lab"

for pkg in old new; do
  node node_modules/"$pkg"/cli.js --version
  node node_modules/"$pkg"/cli.js install --dry-run chromium firefox webkit
done
```

En el experimento se utilizó una ruta temporal vacía en lugar de `cache-lab`. Se verificó además que cada alias cargara su propia versión exacta de `playwright-core`, para evitar confundir la salida con un paquete compartido por el gestor de dependencias.

Este es el resumen de los resultados observados:

| Binario | Playwright 1.66.0 | Playwright 1.66.1 |
| --- | --- | --- |
| Chromium | 160.0.8195.19, revisión 1259 | 161.0.8219.4, revisión 1260 |
| Chromium Headless Shell | 160.0.8195.19, revisión 1259 | 161.0.8219.4, revisión 1260 |
| Firefox | 162.0, revisión 1586 | 162.0.1, revisión 1589 |
| WebKit | 27.2, revisión 2405 | 27.2, revisión 2413 |
| FFmpeg auxiliar | revisión 1013 | revisión 1013 |

Los datos coinciden con los archivos de catálogo de [Playwright 1.66.0](https://github.com/microsoft/playwright/blob/v1.66.0/packages/playwright-core/browsers.json) y [Playwright 1.66.1](https://github.com/microsoft/playwright/blob/v1.66.1/packages/playwright-core/browsers.json). Esos archivos de código fuente están fijados a etiquetas de versión, lo que evita que cambie la documentación de la comparación cuando salga una nueva entrega.

El cambio de revisión no implica necesariamente una diferencia visible en cada prueba. Puede incluir cambios en el motor, en el empaquetado o en ajustes específicos de Playwright. Tampoco todos los binarios cambiaron: el FFmpeg auxiliar conserva la revisión 1013 en esta comparación. No es una comprobación de la versión de FFmpeg que pueda tener una aplicación instalada por separado.

## El fallo que ocurre antes de abrir una página

Ahora vamos a comprobar qué buscaría Chromium si intentáramos iniciar Playwright en esa caché vacía. Guarda este archivo como `missing.cjs`:

```js
const assert = require('node:assert/strict');

(async () => {
  for (const alias of ['old', 'new']) {
    const { chromium } = require(alias);
    try {
      const browser = await chromium.launch();
      await browser.close();
      throw new Error('No se esperaba que arrancase');
    } catch (error) {
      const line = String(error.message).split('\n')[0];
      assert.match(line, /Executable doesn't exist/);
      console.log(alias, line);
    }
  }
})();
```

Ejecuta el programa con la misma ruta de navegadores, sin instalar todavía ninguno:

```bash
node missing.cjs
```

En el entorno de prueba ambas operaciones fallaron como estaba previsto. Se omite aquí la ruta absoluta temporal, que será distinta en cada equipo:

```text
old browserType.launch: Executable doesn't exist at .../chromium_headless_shell-1259/chrome-headless-shell-linux64/chrome-headless-shell
new browserType.launch: Executable doesn't exist at .../chromium_headless_shell-1260/chrome-headless-shell-linux64/chrome-headless-shell
```

Esto también permite observar una diferencia que a veces complica el diagnóstico. El método `chromium.executablePath()` devolvía la ruta del Chromium completo, mientras que la llamada a `chromium.launch()` con sus opciones predeterminadas buscaba Headless Shell. Ambas rutas forman parte de la instalación prevista, pero no son el mismo archivo.

La prueba demuestra un cambio en la ruta que espera la herramienta y un fallo reproducible en ausencia del binario. No demuestra que exista una regresión al navegar, que hayan dejado de funcionar las capturas de pantalla ni que el navegador nuevo falle con una aplicación determinada. Para comprobar eso habría que instalar y ejecutar los motores reales.

## Qué cambiar en la integración continua

Un proceso de CI puede utilizar la caché de dependencias del gestor de paquetes, la caché de navegadores, o ambas. Una restauración exitosa de la primera no garantiza nada sobre la segunda. El directorio de `node_modules` y los binarios administrados de Playwright tienen ciclos de instalación diferentes.

Para un proyecto en npm que utiliza Playwright Test y una matriz de navegadores concentrada en Chromium, una secuencia explícita sería:

```bash
npm ci
npx playwright --version
npx playwright install --with-deps chromium
npx playwright test --project=chromium
```

El último comando supone que el proyecto se llama `chromium` en la configuración. Si la suite define otros nombres o necesita Firefox o WebKit, ajusta tanto la instalación como los proyectos seleccionados. La opción `--with-deps` solicita también las dependencias del sistema en las plataformas compatibles; no la ejecutes como una operación privilegiada imprevista en un entorno que no administras.

Si ya instalas los navegadores mediante un paso explícito y tienes las dependencias del sistema disponibles, no necesitas añadir otro instalador por el hecho de actualizar. Lo importante es que el que existe use la versión de Playwright resuelta por el mismo archivo de bloqueo que utilizará el proceso de pruebas.

La [guía del proyecto para CI](https://github.com/microsoft/playwright/blob/v1.66.1/docs/src/ci.md) advierte que guardar binarios de navegador en caché no siempre compensa el tiempo de restauración. Si decides conservarlos por razones de red o infraestructura, usa una clave que distinga el sistema operativo, la arquitectura y la versión de Playwright. En una matriz de ejecución también importa qué binarios están instalados. Mantener un paso normal de instalación permite completar lo que falte aunque se restaure una caché parcial.

Otra alternativa es utilizar una imagen de contenedor de Playwright que ya incorpore los navegadores y dependencias de sistema necesarios. La [documentación de Docker fijada a esta revisión](https://github.com/microsoft/playwright/blob/v1.66.1/docs/src/docker.md) recomienda mantener alineada la versión de la imagen con la versión de Playwright del proyecto, porque las rutas y revisiones esperadas pueden ser distintas entre entregas. Comprueba primero que la imagen correspondiente esté disponible en tu registro. En este laboratorio no se descargaron ni se ejecutaron contenedores.

## Cuándo actualizar el entorno de pruebas

Si mantienes pruebas con 1.66.0, 1.66.1 merece una evaluación específica porque modifica los tres motores. Una manera de hacerlo es separar la actualización del archivo de bloqueo de cualquier refactor de la suite.

1. Registra la versión anterior de Playwright y el resultado de la suite.
2. Actualiza el paquete que realmente utiliza tu proyecto, conserva el cambio de lockfile e instala los binarios correspondientes.
3. Comprueba primero un arranque y una navegación sencilla con cada navegador configurado.
4. Ejecuta los mismos casos de integración que en la revisión anterior. Revisa capturas y datos de trazas de las diferencias antes de regenerar snapshots.
5. Si utilizas WebKit para pruebas de localización, incluye un caso que compare el idioma del contexto con los valores observados en la página y la solicitud HTTP. La corrección anunciada para macOS no fue reproducida en esta prueba de Linux.

En caso de que la prueba falle antes de navegar, consulta primero la revisión que pide el instalador y si el directorio usado durante la instalación coincide con el que consulta el proceso de pruebas. Si el navegador sí inicia, investiga entonces la aplicación, los tiempos de espera y las diferencias visuales. Aumentar los reintentos no recupera un ejecutable que no está presente.

El valor de `install --dry-run` en una actualización como esta es ofrecer una comprobación barata de la configuración, antes de descargar archivos de gran tamaño o cambiar la suite de pruebas. Para confirmar que la nueva revisión funciona en producción hace falta la ejecución real. Lo que ya sabemos, sin ella, es qué motores solicita 1.66.1 y por qué no podemos asumir que una caché de 1.66.0 los contiene.

## Fuentes

- [Playwright: versión estable 1.66.1 del 18 de diciembre](https://github.com/microsoft/playwright/releases/tag/v1.66.1)
- [Playwright: versión estable 1.66.0](https://github.com/microsoft/playwright/releases/tag/v1.66.0)
- [Playwright 1.66.0: catálogo de navegadores](https://github.com/microsoft/playwright/blob/v1.66.0/packages/playwright-core/browsers.json)
- [Playwright 1.66.1: catálogo de navegadores](https://github.com/microsoft/playwright/blob/v1.66.1/packages/playwright-core/browsers.json)
- [Playwright 1.66.1: guía de navegadores](https://github.com/microsoft/playwright/blob/v1.66.1/docs/src/browsers.md)
- [Playwright 1.66.1: integración continua](https://github.com/microsoft/playwright/blob/v1.66.1/docs/src/ci.md)
- [Playwright 1.66.1: Docker](https://github.com/microsoft/playwright/blob/v1.66.1/docs/src/docker.md)
- [Registro npm de Playwright: versiones publicadas](https://registry.npmjs.org/playwright)
