Una captura pegada en un editor Markdown debería viajar junto a las instrucciones que explica. Una dirección temporal puede perderse al descargar el documento o moverlo a otro equipo; subir la captura a un servidor añade dependencias, permisos y exposición de datos.

[Markora](https://osmanjimenez.github.io/Markora/), un editor Markdown de funcionamiento local, permite incrustar imágenes rasterizadas compatibles dentro del texto del documento. En lugar de guardar un enlace al portapapeles o a un archivo remoto, guarda sus bytes codificados. La decisión es especialmente útil para reportes de ingeniería con capturas pequeñas, diagramas exportados como PNG y documentos que se archivan en un único archivo. También obliga a imponer límites de tamaño y a distinguir una imagen permitida de un enlace que ejecuta una navegación.

:::note
**Alcance de este caso.** Revisamos el código público en el commit `7284f80be1a9c87d17882b550a8719398ac0bf16`. En un Chromium 158.0.8127.0 real ejecutamos los servicios publicados de validación raster, render y sanitización, sustituyendo únicamente el decorador de inyección Angular en el arnés. 46 aserciones aprobadas; se decodificaron tres imágenes generadas localmente con Canvas, se verificaron sus bytes, tamaños, atributos y rechazos, con cero solicitudes externas observadas en ese laboratorio. No probamos el portapapeles del sistema operativo, una sesión completa de CodeMirror o IndexedDB, Android, ni la interoperabilidad con otros visores Markdown. El proyecto no fue modificado.
:::

## Tres maneras de asociar una imagen a un documento

Una ruta relativa es excelente si la unidad de trabajo real es un directorio: el documento y sus imágenes se guardan juntos y se distribuyen como una carpeta o archivo comprimido. Permite editar cada imagen independientemente y evitar duplicarla en varios documentos. Pero no basta con exportar el `.md` si la carpeta de recursos queda atrás. Además, una aplicación de navegador no obtiene acceso permanente al sistema de archivos únicamente porque el usuario haya pegado una ruta de su escritorio.

Una URL de objeto creada con `URL.createObjectURL` permite mostrar un Blob mientras existe una referencia apropiada en el navegador. Es útil para previsualizar un archivo o iniciar una descarga; no convierte al Blob en parte del documento. Revocar la URL libera la asociación. Una URL de esa clase no constituye un formato de archivo portable ni un identificador duradero al cerrar y reabrir el editor. Este problema guarda relación con la diferencia entre la copia de un archivo y el permiso para volver a leerlo que discutimos en [Android Photo Picker](/posts/android-photo-picker-permiso-uri-persistente/), aunque las API no son las mismas.

Una URL `data:` puede contener datos en lugar de señalar un recurso remoto. El [RFC 2397](https://www.rfc-editor.org/rfc/rfc2397.html) describe esta estructura y la posibilidad de codificar el contenido con base64. Al introducir esa dirección en una referencia de imagen Markdown, sus datos quedan físicamente en la cadena que se guarda y exporta. Un lector compatible puede reconstruirlos sin volver al directorio original ni contactar a un servidor de imágenes.

El beneficio existe donde el renderizador acepta esa representación. Algunos visores bloquean las URLs de datos o las muestran como texto. Un `.md` autocontenido no garantiza el mismo resultado en GitHub ni en cualquier aplicación tercera.

## El límite debe aplicarse a la imagen y al documento completo

La implementación de [local-raster-image.ts](https://github.com/OsmanJimenez/Markora/blob/7284f80be1a9c87d17882b550a8719398ac0bf16/src/app/core/io/local-raster-image.ts) limita el Blob de cada raster a 1.200.000 bytes. Acepta PNG, JPEG y WebP, dimensiones positivas hasta 4.096 por lado y hasta 16.000.000 píxeles. También descarta WebP con la bandera de animación en el encabezado extendido. El límite de longitud y el formato declarado son los primeros controles; decodificar una imagen arbitrariamente grande antes de comprobarlos sería invertir el orden de trabajo.

Base64 agrupa tres bytes en cuatro caracteres, con relleno según corresponda, como detalla el [RFC 4648](https://www.rfc-editor.org/rfc/rfc4648.html). El raster máximo aceptado genera 1.600.000 caracteres base64 sin contar el encabezado de la URL, el texto alternativo ni los demás caracteres del documento. En ASCII eso representa 1.600.000 bytes de contenido codificado. No es una compresión: dos imágenes cerca del máximo darían aproximadamente 3.200.000 bytes de base64, aunque cada una haya pasado su validación individual.

El [servicio de importación de Markora](https://github.com/OsmanJimenez/Markora/blob/7284f80be1a9c87d17882b550a8719398ac0bf16/src/app/core/io/file-import.service.ts) fija el tamaño por documento en `2 * 1024 * 1024`, es decir, 2.097.152 bytes. Y el método de pegado de [MarkdownEditorComponent](https://github.com/OsmanJimenez/Markora/blob/7284f80be1a9c87d17882b550a8719398ac0bf16/src/app/features/workspace/components/markdown-editor.component.ts) compone el texto candidato y comprueba `new Blob([candidate]).size` antes de insertar. Ese cálculo tiene en cuenta tanto las imágenes como el texto que ya contiene el documento; no se limita a sumar los bytes de entrada.

Por ejemplo, dos rasterizados de 800.000 bytes producirían 1.066.668 caracteres base64 cada uno, lo que ya supera el límite de 2 MiB al combinarlos, incluso sin títulos o etiquetas. En cambio, reducir una captura a 150.000 bytes produciría 200.000 caracteres. Son cálculos de codificación, no mediciones de cuánto ocupan los archivos en cualquier navegador. El espacio real de almacenamiento de una base de datos puede incluir otros objetos y sobrecargas que no se midieron aquí. Además, el documento puede contener caracteres UTF-8 de varios bytes; contar `string.length` no sustituye medir el Blob.

## Una cabecera compatible no garantiza una imagen decodificable

No basta con preguntar si un archivo tiene la extensión `.png`. `Blob.type` es un dato sobre el tipo declarado; comprobar elementos de los bytes ayuda a rechazar inconsistencias antes de enviar la información al decodificador. Markora comprueba la firma PNG y el chunk inicial de dimensiones, recorre los segmentos JPEG hasta encontrar sus dimensiones y examina los tipos de cabecera apropiados para WebP. De esta manera puede determinar si las dimensiones declaradas cumplen las restricciones, sin decodificar siempre el documento entero mientras se renderizan numerosas imágenes.

La función `isSafeRasterDataUrl` verifica además que el protocolo, el tipo permitido, la codificación, el alfabeto base64 y su longitud tengan la forma esperada. Rechaza rutas relativas, Blob URLs, referencias HTTP, SVG, parámetros adicionales y datos incompatibles. Para PNG y WebP utiliza un prefijo de bytes que permite consultar dimensiones; en JPEG puede necesitar revisar segmentos de metadatos, por lo que decodifica el contenido completo, ya acotado por tamaño.

Este control es un filtro de formato y límites, no una validación criptográfica, una revisión completa de los chunks ni una prueba de que la imagen no tiene errores. En el laboratorio, un PNG reducido a los primeros 33 bytes conservó una cabecera con dimensiones válidas: `isSafeRasterDataUrl` devolvió `true`. Cuando se pasó el mismo Blob al método de pegado `clipboardRasterMarkdown`, el navegador no pudo crear un bitmap y la operación rechazó el archivo. Es una diferencia importante si un documento procede de una fuente no confiable o si una escritura se interrumpió a mitad de camino.

Al pegar un raster válido, `clipboardRasterMarkdown` realiza la segunda comprobación con `createImageBitmap(file)` y vuelve a comprobar las dimensiones que obtuvo de la decodificación real. La [especificación HTML de ImageBitmap](https://html.spec.whatwg.org/multipage/imagebitmap-and-animations.html) define esa creación asíncrona y la liberación de la instancia mediante `close()`. El método de Markora cierra el bitmap después de revisarlo, incluso si la segunda comprobación falla. Luego codifica los bytes originales en bloques y construye la expresión Markdown.

Conservar los bytes originales evita una recodificación que podría cambiar calidad o transparencia. También significa que, si el JPEG o PNG contiene metadatos, esta operación no los elimina por el mero hecho de usar base64. No es una técnica de anonimización. Antes de compartir una captura o foto sensible, es necesario revisar también los datos visibles y los metadatos de archivo según el caso.

## Permitir una imagen no significa permitir cualquier enlace

Una política demasiado amplia para habilitar el nuevo caso sería admitir cualquier URL `data:` en todos los atributos. Esa modificación mezcla dos contextos con distinto comportamiento: una imagen rasterizada validada y un enlace que permite navegar hacia un recurso de otro tipo. El objetivo es mostrar datos de imagen propios sin ampliar innecesariamente otras superficies de interpretación.

En [MarkdownRenderService](https://github.com/OsmanJimenez/Markora/blob/7284f80be1a9c87d17882b550a8719398ac0bf16/src/app/core/markdown/markdown-render.service.ts), el parser mantiene el HTML arbitrario deshabilitado y se añade una regla específica de render de imágenes. Solo construye la etiqueta de imagen cuando `isSafeRasterDataUrl` acepta el origen; de lo contrario conserva una indicación de medio bloqueado. El texto alternativo se escapa para que no se convierta en un atributo adicional.

La segunda frontera es [html-sanitizer.ts](https://github.com/OsmanJimenez/Markora/blob/7284f80be1a9c87d17882b550a8719398ac0bf16/src/app/core/markdown/html-sanitizer.ts): usa DOMPurify con lista explícita de etiquetas y atributos, y vuelve a validar el origen de las imágenes mediante un hook de sanitización. Una imagen externa, relativa o de datos inválidos no se mantiene en el HTML final. Las etiquetas distintas de imagen pierden `src`. Los enlaces navegables admiten los protocolos que define `isSafeLinkHref`, no el raster `data:` aunque sus bytes sean válidos. También se retiran atributos de eventos y `srcset`, por lo que no queda una ruta alternativa hacia una imagen remota en esos casos.

El laboratorio comprobó esta separación con el renderer y el sanitizador reales, no únicamente llamando al filtro de cabeceras. Con tres rasterizados locales correctos, un enlace `data:` y tres referencias de imagen no permitidas, se devolvieron exactamente las tres imágenes con los bytes y textos alternativos originales. El enlace no conservó un destino `data:`; las tres otras referencias se mostraron como medios bloqueados. Tras sanitizar otra entrada dos veces, permaneció una única imagen local válida, sin atributos alternativos de origen ni eventos. No observar solicitudes externas en esta prueba no prueba por sí solo toda la seguridad de la aplicación ni que todas sus pantallas funcionen desconectadas.

## Un pegado asíncrono no debe escribir en el documento equivocado

Pegar no es siempre una operación inmediata. La lectura del Blob y la decodificación tardan un tiempo durante el cual puede ocurrir otro evento del editor. El usuario puede cambiar de documento, mover la selección o editar el texto antes de que terminen las imágenes. Guardar la posición inicial y usarla sin comprobar de nuevo el estado introduce un riesgo de insertar contenido en una nota distinta u ocasionar una edición inesperada.

El método `pasteImages` del componente público conserva la vista, el identificador del documento, su estado y la selección antes de leer los archivos. Limita a cuatro imágenes por operación y requiere un único rango de selección. Después de obtener las expresiones, construye el texto candidato, verifica su tamaño y comprueba nuevamente que coincidan las referencias y la selección. Solo entonces despacha la operación de reemplazo. Si cambió el contexto, emite un mensaje para que la persona repita el pegado. Es un control adicional a la validación de los rasterizados.

La arquitectura separa la lectura de archivos, el formateo del texto, la transacción de edición y la persistencia. Como la URL de datos forma parte del Markdown, el exportador de texto puede escribirla en el mismo Blob que el resto de la nota, en vez de reconstruir una carpeta de imágenes durante cada descarga. El [servicio de exportación](https://github.com/OsmanJimenez/Markora/blob/7284f80be1a9c87d17882b550a8719398ac0bf16/src/app/core/io/file-export.service.ts) crea ese archivo con el contenido actual. El proceso general de importación y exportación fue tratado antes en [importar y exportar Markdown sin subir archivos](/posts/markora-importar-exportar-markdown-local/); aquí la diferencia es que el contenido incluye un artefacto codificado.

No probamos en este laboratorio el cambio de selección durante una llamada pendiente ni la recuperación después de reiniciar la aplicación. Se trata de las condiciones observadas al leer el componente, cuya verificación end-to-end debe formar parte de un plan de regresión. Para el pegado de varios archivos, comprueba especialmente que un archivo inválido no produzca una inserción parcial, que la superación del límite de documento no cambie el texto y que la acción de deshacer retire las imágenes como corresponde.

## Laboratorio reproducible: del Blob al Markdown y de vuelta a HTML

En vez de usar capturas personales, dibujamos dos rectángulos en un Canvas de 16×12. Chromium generó los tres tipos de Blob con 148 bytes PNG, 864 JPEG y 588 WebP en esa ejecución; son tamaños de este ejemplo y pueden cambiar con el codificador. El arnés no llama a ningún servicio del proyecto, utiliza la clase de render real y las versiones exactas del lockfile: DOMPurify 3.5.1, markdown-it 14.3.3, markdown-it-footnote 4.0.0 y highlight.js 11.12.0. Un decorador mínimo sustituye la inyección Angular, porque aquí testamos métodos y DOM, no la inicialización del framework. Se creó una página de prueba vacía y se abortó cualquier solicitud a un recurso no local.

Para repetir el procedimiento, crea una carpeta de laboratorio, obtén exclusivamente las siguientes rutas del commit publicado y guárdalas bajo `src` como se muestra. Puedes usar las herramientas de Node.js y Chromium de cualquier entorno aislado equivalente. Si ya tienes un Chromium instalado, pasa su ruta mediante la variable `CHROME`. En caso contrario, instala el navegador de prueba que gestiona Playwright Core.

```bash
mkdir markora-raster-lab
cd markora-raster-lab
npm init -y
npm install --save-exact --ignore-scripts dompurify@3.5.1 markdown-it@14.3.3 markdown-it-footnote@4.0.0 highlight.js@11.12.0 esbuild@0.28.2 playwright-core@1.66.1
commit=7284f80be1a9c87d17882b550a8719398ac0bf16
for path in io/local-raster-image.ts markdown/markdown-render.service.ts markdown/html-sanitizer.ts markdown/document-transforms.ts models/markdown-document.model.ts; do
  mkdir -p "src/$(dirname "$path")"
  curl -fsSL "https://raw.githubusercontent.com/OsmanJimenez/Markora/$commit/src/app/core/$path" -o "src/$path"
done
```

El sustituto de Angular solo conserva la clase decorada, en `angular-stub.js`:

```js title="angular-stub.js"
export const Injectable = () => klass => klass;
```

Guarda el ensayo en `lab.ts`:

```ts title="lab.ts"
import { clipboardRasterMarkdown, isSafeRasterDataUrl, MAX_RASTER_BYTES } from './src/io/local-raster-image';
import { MarkdownRenderService } from './src/markdown/markdown-render.service';
import { sanitizeMarkdownHtml, isSafeLinkHref } from './src/markdown/html-sanitizer';
let checks = 0;
const messages: string[] = [];
const check = (value: unknown, name: string) => {
  if (!value) throw new Error(name);
  checks++;
  messages.push(name);
};
const rasterUrl = (bytes: Uint8Array, mime: string) => `data:${mime};base64,${btoa(String.fromCharCode(...bytes))}`;
const rejects = async (fn: () => Promise<unknown>, part: string, name: string) => {
  try { await fn(); } catch (err) { check(String(err).includes(part), name); return; }
  throw new Error('Expected rejection: ' + name);
};
async function run() {
  const canvas = document.createElement('canvas');
  canvas.width = 16; canvas.height = 12;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#266e82'; ctx.fillRect(0, 0, 16, 12);
  ctx.fillStyle = '#f0b260'; ctx.fillRect(3, 4, 10, 4);
  const urls: string[] = [], blobs: Blob[] = [], markdown: string[] = [];
  for (const mime of ['image/png','image/jpeg','image/webp']) {
    const blob = await new Promise<Blob>((yes, no) => canvas.toBlob(b=>b ? yes(b) : no(Error('encode failed')), mime));
    check(blob.type === mime, mime+' actual format');
    blobs.push(blob);
    const md = await clipboardRasterMarkdown(blob, 'Diagrama');
    markdown.push(md);
    const url = md.slice(md.indexOf('(') + 1, -1); urls.push(url);
    check(isSafeRasterDataUrl(url), mime+' header accepted');
    const original = new Uint8Array(await blob.arrayBuffer());
    const restored = Uint8Array.from(atob(url.split(',')[1]), x => x.charCodeAt(0));
    check(restored.length === original.length && restored.every((x,i)=>x===original[i]), mime+' exact bytes');
    const bmp = await createImageBitmap(new Blob([restored], {type:mime}));
    check(bmp.width===16 && bmp.height===12, mime+' browser decode'); bmp.close();
  }
  const png = urls[0], pngBytes = new Uint8Array(await blobs[0].arrayBuffer());
  const safe = await clipboardRasterMarkdown(blobs[0], '  Figura [A]\nB  ');
  check(safe.startsWith('![Figura \\[A\\] B]'), 'alt escaped and newline normalized');
  const fallback = await clipboardRasterMarkdown(blobs[0], '  ');
  check(fallback.startsWith('![Imagen pegada]'), 'empty alt fallback');
  for (const u of ['https://tracker.invalid/a.png','/a.png','blob:https://example.invalid/x','data:image/svg+xml;base64,PHN2Zy8+',png.replace('image/png','image/jpeg'),png.replace(';base64',';charset=utf-8;base64'),png+'%0a',png+' ',png.slice(0,-1),'data:image/png;base64,AAAA']) {
    check(!isSafeRasterDataUrl(u),'invalid raster: '+u.slice(0,45));
  }
  const huge = pngBytes.slice(); new DataView(huge.buffer).setUint32(16,4097);
  check(!isSafeRasterDataUrl(rasterUrl(huge,'image/png')), 'width bound');
  const pixels = pngBytes.slice(); const dims = new DataView(pixels.buffer); dims.setUint32(16,4096); dims.setUint32(20,4096);
  check(!isSafeRasterDataUrl(rasterUrl(pixels,'image/png')), 'pixel count bound');
  await rejects(()=>clipboardRasterMarkdown(new Blob([new Uint8Array(MAX_RASTER_BYTES+1)],{type:'image/png'})), '1,2 MB','byte limit before decode');
  await rejects(()=>clipboardRasterMarkdown(new Blob([pngBytes],{type:'image/jpeg'})), 'Imagen inválida','mislabeled MIME');
  await rejects(()=>clipboardRasterMarkdown(new Blob([pngBytes],{type:'image/gif'})), 'Formato no soportado','deny unsupported type');
  const headerOnly = pngBytes.slice(0,33);
  check(isSafeRasterDataUrl(rasterUrl(headerOnly,'image/png')),'header-only precheck is not full decode');
  await rejects(()=>clipboardRasterMarkdown(new Blob([headerOnly],{type:'image/png'})), 'dañada','truncated image browser decoding rejected');
  const renderer = new MarkdownRenderService();
  const result = renderer.render([...markdown, '[data hyperlink]('+png+')', '![Externa](https://tracker.invalid/a.png)', '![Ruta](/tracker.png)', '![Tipo incorrecto]('+png.replace('image/png','image/jpeg')+')'].join('\n\n'));
  const box = document.createElement('div'); box.innerHTML=result.html;
  const imgs = Array.from(box.querySelectorAll('img'));
  check(imgs.length===3,'render exactly three local images');
  check(imgs.every((i,j)=>i.getAttribute('src')===urls[j]&&i.alt==='Diagrama'),'exact URL and alt');
  check(box.querySelectorAll('.mk-blocked-media').length===3,'three blocked image references');
  check(!box.querySelector('a[href^="data:"]'),'data hyperlink disallowed');
  check(!isSafeLinkHref(png),'disallow data protocol in anchor');
  check(isSafeLinkHref('https://example.invalid'),'allow explicit HTTPS hyperlink');
  const dirty = '<img src="'+png+'" alt="Diagrama" onerror="bad()" srcset="https://tracker.invalid/x"><img src="/tracker.png"><img src="https://tracker.invalid/pixel.png"><a href="'+png+'" src="'+png+'">data link</a>';
  box.innerHTML=sanitizeMarkdownHtml(sanitizeMarkdownHtml(dirty));
  check(box.querySelectorAll('img').length===1,'repeated sanitizer keeps only local validated media');
  check(box.querySelector('img')?.getAttribute('src')===png,'local image src kept');
  check(!box.querySelector('img')?.hasAttribute('srcset'),'srcset removed');
  check(!box.querySelector('img')?.hasAttribute('onerror'),'event attribute removed');
  check(!box.querySelector('a')?.hasAttribute('href'),'data hyperlink href removed');
  check(!box.querySelector('a')?.hasAttribute('src'),'non-image src removed');
  const maxBase64=4*Math.ceil(MAX_RASTER_BYTES/3),docLimit=2*1024*1024;
  check(maxBase64===1600000,'base64 expands max bytes to 1600000');
  check(new Blob(['a'.repeat(maxBase64*2)]).size>docLimit,'two max payloads exceed 2 MiB');
  check(new Blob(['á']).size===2,'UTF8 document bytes not code points');
  return { checks, messages, sizes: blobs.map(b=>({mime:b.type,bytes:b.size})), maxBase64, docLimit };
}
run().then(result=>{(window as any).labResult=result},err=>{(window as any).labError=String(err.stack||err)});
```

El lanzador `run.mjs` usa Playwright y bloquea las peticiones externas durante la prueba:

```js title="run.mjs"
import { chromium } from 'playwright-core';
const browser=await chromium.launch({...(process.env.CHROME ? {executablePath:process.env.CHROME}: {}),headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
try {
 const page=await browser.newPage();
 page.on("pageerror",e=>console.error("PAGE ERROR",e)); page.on("console",m=>console.log("PAGE",m.text()));
 const remote=[];
 await page.route('**/*',r=>{remote.push(r.request().url());return r.abort()});
 await page.setContent('<!doctype html><html><body></body></html>');
 await page.addScriptTag({path:'./lab.js'});
 await page.waitForFunction(()=>window.labResult || window.labError,null,{timeout:30000});
 const r=await page.evaluate(()=>({result:window.labResult,error:window.labError}));
 if(r.error)throw Error(r.error);
 if(remote.length)throw Error('Unexpected remote requests: '+JSON.stringify(remote));
 console.log('Chromium',browser.version(),'result',JSON.stringify(r.result,null,2),'external attempts',remote.length);
} finally {await browser.close()}
```

Compila el arnés y ejecútalo en un entorno aislado. En el laboratorio Linux se usó Chromium 158 preinstalado, por lo que se indicó su ruta con `CHROME`; si el entorno dispone del navegador gestionado por Playwright, la variable se omite. Las opciones de sandbox mostradas corresponden al navegador de prueba desechable; no las utilices para navegar por sitios o documentos no confiables.

```bash
npx --no-install esbuild lab.ts --bundle --platform=browser --format=iife --target=chrome120 --tsconfig-raw='{"compilerOptions":{"experimentalDecorators":true}}' --alias:@angular/core=./angular-stub.js --outfile=lab.js
node run.mjs
```


Los resultados separan varios niveles de verificación: se aceptaron los tres formatos y los bytes restaurados fueron idénticos a los originales; las dimensiones decodificadas fueron 16×12; los límites de bytes, dimensión individual y número de píxeles rechazaron casos sintéticos; la cabecera truncada pasó la comprobación preliminar, pero no la segunda decodificación; el HTML posterior conservó tres imágenes locales y bloqueó enlaces, rutas externas y atributos no admitidos. Las 46 aserciones suman estos controles, no representan 46 navegaciones del producto ni un análisis de vulnerabilidades. La prueba de tamaño del documento reproduce la aritmética de la restricción, no el componente de edición completo.

## Cuándo preferir archivos separados

El raster incrustado aporta valor cuando el archivo de texto tiene que viajar solo y las imágenes son pocas y pequeñas. Para galerías, fotografías de alta resolución, documentación de repositorios con cientos de adjuntos o ediciones frecuentes del mismo material, los recursos separados mejoran el mantenimiento y evitan inflar los diffs de texto. Una aplicación puede ofrecer exportación como paquete comprimido con manifiesto, rutas relativas y archivos individuales. Ese flujo no es lo que demuestra el caso de Markora y debe implementarse con sus propias validaciones de rutas, integridad y permisos.

Para evaluar otro editor, exporta una nota con una captura, vuelve a importarla y ábrela en otro lector compatible. Prueba además un JPEG dañado, una selección modificada durante el pegado y un documento junto al límite. Después reinicia el editor sin conexión y observa sus solicitudes. Distingue la vista previa temporal del contenido que se preserva realmente.
