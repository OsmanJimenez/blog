Un PDF de 30 MB puede abrirse sin coste de subida y aun así dejar una pestaña sin memoria. El tamaño del archivo mide datos comprimidos; no dice cuántos píxeles va a reservar el visor. Si cada página de una lista recibe un canvas de alta resolución antes del primer desplazamiento, el cuello de botella lo elegimos nosotros.

Para previsualizar un PDF local con PDF.js, separa tres decisiones: cómo leer el documento, qué páginas merece la pena rasterizar ahora y cuánto detalle cabe en pantalla. El ejemplo es un visor de lectura, no un editor, y el PDF no se envía a un servidor. El worker se sirve como un recurso de la propia aplicación.

## Cuánto cuesta un canvas de PDF

La [FAQ oficial de PDF.js](https://github.com/mozilla/pdf.js/wiki/Frequently-Asked-Questions#i-want-to-render-all-100-pages-in-a-document-at-a-high-resolution-is-it-a-good-idea) recomienda dibujar las páginas visibles, no conservar todos los canvas de un documento largo. Una estimación para una superficie RGBA de 8 bits por canal es `ancho físico × alto físico × 4 bytes`. Si una página ocupa 800 × 1.100 píxeles CSS y se dibuja a DPR 2, el backing store mide 1.600 × 2.200: unos 13,4 MiB. Seis páginas iguales suman unos 80,6 MiB; cien se acercan a 1,31 GiB solo en superficies.

Es una cuenta teórica, no un benchmark ni una medida de RAM de la pestaña. Excluye el archivo de entrada, fuentes, imágenes decodificadas, transferencias y posibles superficies del compositor. Duplicar la escala de salida cuadruplica los píxeles. Por eso limitar el DPR mejora la situación, pero en un visor con zoom también conviene imponer un tope de píxeles por canvas. La misma página puede ocupar mucho más en zoom alto aunque el DPR siga fijo.

No conviene resolverlo guardando todas las páginas como miniatura y todas las vistas grandes a la vez. Las miniaturas son trabajos con su propio límite y prioridad. Y una miniatura no tiene por qué medirse ni dibujarse al nivel de detalle de una página que la persona está leyendo.

## Una demo local para probar la política de render

Crea un proyecto Vanilla con Vite, instala `pdfjs-dist` y añade el primer fragmento al cuerpo de `index.html` y reemplaza su `main.js` con los dos bloques JavaScript. Conserva la referencia al módulo que trae Vite y quita el HTML inicial que no necesites. Conserva el archivo de bloqueo de dependencias si quieres repetir la prueba con la misma versión. La ruta `?url` es de Vite: sirve el worker de la misma instalación que la API. No mezcles un worker de CDN con una versión distinta del paquete. La [guía de ejemplos de PDF.js](https://mozilla.github.io/pdf.js/examples/) muestra el flujo de documento, página, viewport y escalado para pantallas densas.

```html
<input id="file" type="file" accept="application/pdf,.pdf">
<p id="status" role="status"></p>
<div id="viewer" aria-label="Vista previa del PDF"
     style="height:75vh;overflow:auto;position:relative;background:#ddd">
  <div id="track" style="position:relative"></div>
</div>
```

El siguiente archivo usa filas de altura fija para que el rango visible se calcule sin pedir las dimensiones de las páginas no vistas. Dentro de cada fila, la página conserva sus proporciones. Prefiere una página visible antes que otra cercana y mantiene un margen de una fila por lado. Para un lector de producción con páginas a altura real, sustituye esta geometría por alturas estimadas y sumas acumuladas; al corregir la altura de una fila medida, conserva el ancla de scroll para que el texto no salte.

```js
import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
GlobalWorkerOptions.workerSrc = workerUrl;

const input = document.querySelector("#file");
const view = document.querySelector("#viewer");
const track = document.querySelector("#track");
const status = document.querySelector("#status");
const ROW = 680, MAX_PIXELS = 2_000_000;
let pdf, loading, running, active, raf;
let epoch = 0, failed = new Set();
const drawn = new Map();

function drop(canvas) {
  canvas.remove();
  canvas.width = canvas.height = 0;
}
function ask() {
  if (!raf) raf = requestAnimationFrame(() => { raf = 0; pump(); });
}
function range() {
  const first = Math.floor(view.scrollTop / ROW) + 1;
  const last = Math.min(pdf.numPages,
    Math.ceil((view.scrollTop + view.clientHeight) / ROW));
  return [Math.max(1, first - 1), Math.min(pdf.numPages, last + 1), first];
}

view.addEventListener("scroll", ask, { passive: true });
input.addEventListener("change", async () => {
  const file = input.files[0];
  if (!file) return;
  const current = ++epoch;
  active?.cancel();
  pdf = undefined;
  failed = new Set();
  for (const canvas of drawn.values()) drop(canvas);
  drawn.clear();
  track.style.height = "0px";
  view.scrollTop = 0;
  status.textContent = "Abriendo PDF…";
  const previous = loading;
  loading = undefined;
  if (previous) await previous.destroy().catch(console.error);
  try {
    const data = new Uint8Array(await file.arrayBuffer());
    if (current !== epoch) return;
    const task = getDocument({ data });
    loading = task;
    const doc = await task.promise;
    if (current !== epoch) return;
    pdf = doc;
    track.style.height = (doc.numPages * ROW) + "px";
    status.textContent = doc.numPages + " páginas";
    ask();
  } catch (error) {
    if (current === epoch) status.textContent = "No se pudo abrir el PDF.";
  }
});
```

Este ejemplo usa `file.arrayBuffer()`: carga el archivo entero como entrada. Virtualizar el visor reduce la memoria de las salidas; no convierte la lectura del archivo local en streaming. Si el producto necesita admitir archivos que no caben completos, debe diseñar también la lectura parcial; según la FAQ oficial, las solicitudes HTTP Range son una posibilidad cuando el origen es un servidor que las soporta, no un beneficio automático de este ejemplo.

Falta el planificador. Su decisión más importante ocurre **después** de `getPage`: para entonces la persona puede haber saltado muchas páginas o abierto otro archivo. Verificar el rango y la generación de documento antes de dibujar y antes de publicar el canvas evita reintroducir una página que ya quedó obsoleta.

```js
function wanted(n, generation) {
  if (!pdf || generation !== epoch) return false;
  const [lo, hi] = range();
  return lo <= n && n <= hi;
}

async function pump() {
  if (!pdf) return;
  const [lo, hi, first] = range();
  for (const [n, canvas] of drawn) {
    if (n < lo || n > hi) {
      drop(canvas);
      drawn.delete(n);
    }
  }
  if (running) {
    if (!wanted(running.n, running.generation)) active?.cancel();
    return;
  }

  const order = [];
  for (let n = Math.max(first, lo); n <= hi; n++) order.push(n);
  for (let n = first - 1; n >= lo; n--) order.push(n);
  const n = order.find(n => !drawn.has(n) && !failed.has(n));
  if (!n) return;

  const doc = pdf, generation = epoch;
  running = { n, generation };
  let canvas, page;
  try {
    page = await doc.getPage(n);
    if (!wanted(n, generation)) return;
    const raw = page.getViewport({ scale: 1 });
    const css = page.getViewport({
      scale: Math.min(Math.max(1, Math.min(560, view.clientWidth - 16)) / raw.width,
                      (ROW - 12) / raw.height)
    });
    const output = Math.min(window.devicePixelRatio || 1, 2,
      Math.sqrt(MAX_PIXELS / (css.width * css.height)));
    canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.floor(css.width * output));
    canvas.height = Math.max(1, Math.floor(css.height * output));
    Object.assign(canvas.style, {
      position: "absolute", top: ((n - 1) * ROW + 6) + "px",
      left: "50%", transform: "translateX(-50%)",
      width: css.width + "px", height: css.height + "px"
    });
    canvas.setAttribute("aria-label", "Página " + n);
    active = page.render({
      canvasContext: canvas.getContext("2d"),
      viewport: css,
      transform: [canvas.width / css.width, 0, 0,
                  canvas.height / css.height, 0, 0]
    });
    await active.promise;
    if (!wanted(n, generation)) return;
    track.append(canvas);
    drawn.set(n, canvas);
    canvas = undefined; // El mapa asume la propiedad del canvas.
  } catch (error) {
    if (error?.name !== "RenderingCancelledException" && wanted(n, generation)) {
      failed.add(n);
      status.textContent = "No se pudo dibujar la página " + n + ".";
    }
  } finally {
    if (canvas) drop(canvas);
    page?.cleanup();
    active = running = undefined;
    ask();
  }
}
```

Cada trabajo inicia un canvas distinto. Al salir del rango, las superficies publicadas se descartan; las que todavía se dibujan pasan por `cancel()` y se liberan después de que termine el trabajo. La [referencia de RenderTask](https://mozilla.github.io/pdf.js/api/draft/module-pdfjsLib-RenderTask.html) deja claro que cancelar puede no ser instantáneo y que la promesa rechaza. Cancelar no borra por sí solo los píxeles de un canvas ni reemplaza el cierre del documento. La [referencia de PDFDocumentLoadingTask](https://mozilla.github.io/pdf.js/api/draft/module-pdfjsLib-PDFDocumentLoadingTask.html) documenta `destroy()`, usado aquí al cambiar de archivo. En un componente con navegación interna también habría que llamar ese cierre al desmontar y retirar sus listeners.

Poner PDF.js en un worker no cambia cuántos canvas conserva el DOM. El worker y la ventana visible resuelven problemas distintos: uno ayuda a separar el trabajo de interpretación del PDF, la otra acota las salidas del visor. Ni el worker ni llamar a `cleanup()` garantizan que el navegador recupere inmediatamente toda la memoria reservada. Si el límite del producto es memoria, mide el navegador junto con tu contador de píxeles; no deduzcas el total por una sola de esas dos señales.

## Cómo someter el visor a presión

Usa el mismo PDF local de muchas páginas en dos pruebas. Puede ser un documento sintético creado imprimiendo a PDF un HTML con una sección numerada por página y `break-after: page`. Para la primera prueba deja solo texto; para la segunda introduce fotografías de prueba. Es una propuesta de comprobación reproducible, no una afirmación de rendimiento medido.

- **Abre el archivo arriba y salta al final.** Contabiliza los canvas montados y calcula su superficie con `width × height`. El número en pantalla debe depender del rango y su margen, no del total de páginas.
- **Desplázate rápidamente hacia abajo y vuelve.** Revisa que los trabajos de rangos viejos no reaparezcan. Si instrumentas cancelaciones, sepáralas de errores reales: cancelar trabajo innecesario es un resultado esperado.
- **Cambia de archivo mientras se dibuja.** La página del documento anterior no debe mezclarse con el nuevo. Haz la prueba también entre dos archivos con el mismo número de páginas; contar nodos no revelaría una mezcla.
- **Prueba con DPR 1 y 2.** Compara el contador teórico con la nitidez que obtienes, en vez de usar solo una captura de escritorio. Para observar pausas, graba una traza durante el scroll y anota navegador, equipo y PDF de prueba.

La demo tiene límites deliberados: no implementa selección de texto, enlaces, páginas con contraseña ni zoom. En un producto, el canvas tampoco sustituye una capa de texto accesible; al añadirla, pide su contenido al ritmo de la ventana y cancela o ignora resultados viejos con la misma identidad de trabajo. El ejemplo limita cada canvas al ancho del contenedor en el momento de dibujarlo. Para responder a rotación o redimensionamiento, observa el contenedor e invalida los trabajos y canvas de la geometría anterior. Para documentos de muchísimas páginas también necesitarás una estrategia de desplazamiento que no dependa de un único espaciador CSS interminable.

Hay una diferencia entre medir la demora de apertura y medir la del desplazamiento. Para la primera, separa la lectura del archivo, la resolución de `getDocument` y el primer render visible. Para la segunda, anota cuántas veces el visor tuvo que cancelar trabajo y cuánto tardó en mostrar la nueva página tras un salto. Si censas solo el tiempo hasta la primera página, un visor que genera miniaturas innecesarias después podría parecer perfecto.

También conviene comparar dos archivos del mismo tamaño aproximado pero distinta composición. Un PDF con fotos en todas sus páginas no ejercita la misma ruta que uno de texto y formas. El techo de canvas controla el tamaño de la salida, no el coste de decodificar la entrada de una sola página compleja.

Empieza activando un solo render en paralelo, una fila de margen y un tope por superficie. Aumenta el límite solo si una prueba concreta demuestra qué mejora. Ver la página correcta y poder desplazarse sin bloquearse aporta más que rasterizar páginas que nadie ha pedido.

El tope de píxeles solo resuelve una parte del problema. La guía sobre [procesar archivos en el navegador](/posts/procesar-pdf-imagenes-videos-navegador-limites/) cubre otros límites de memoria y de procesamiento local.
