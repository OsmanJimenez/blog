Una pegatina con bordes suaves y fondo transparente puede ocupar mucho menos en WebP que en PNG sin perder su máscara de transparencia. Pero comprobar que sigue siendo transparente no equivale a comprobar que toda la imagen es idéntica. Tampoco basta cambiar la extensión de la descarga: algunos navegadores pueden producir un PNG cuando se les solicita un formato que el codificador no admite.

Hay una manera de comprobar las dos cuestiones por separado. [PhotoLayra](https://osmanjimenez.github.io/PhotoLayra/), un editor fotográfico local con composición por capas, ofrece una implementación pública útil para estudiar ese recorrido. En una prueba aislada del renderizador con Chromium, una composición sintética de 800 × 600 píxeles pasó de 43.960 bytes en PNG a 6.656 en WebP con calidad 0,8. La máscara alfa decodificada era exactamente la misma. El JPEG correspondiente necesitó 4.815 bytes y convirtió todo el lienzo en una superficie opaca con relleno de color.

Se revisó el código público de la versión 1.5.0, commit [7b3b807](https://github.com/OsmanJimenez/PhotoLayra/tree/7b3b8070cab741be66d56e036af2056335f62615). La prueba utilizó directamente sus funciones de dominio y renderizado, sin modificar el repositorio. No demuestra que todas las plataformas, dispositivos Android o tipos de fotografía produzcan idénticos resultados. La aplicación pública respondió correctamente por HTTPS; las mediciones siguientes corresponden al laboratorio aislado, no a una comparación de prestaciones del producto desplegado.

## El formato de salida no determina por sí solo el contenido

En una imagen RGBA, cada píxel contiene componentes de color y un componente alfa. Un valor alfa igual a cero indica transparencia total; 255 representa opacidad completa. Entre ambos hay niveles que permiten suavizar un borde, fundir una sombra o componer una fotografía parcialmente transparente sobre cualquier fondo.

| Formato | Transparencia | Decisión al exportar |
| --- | --- | --- |
| PNG | Sí | Adecuado cuando interesa conservar la composición rasterizada sin pérdidas de compresión |
| WebP | Sí | Interesante para distribución web con opción de compresión con o sin pérdidas |
| JPEG convencional | No | Requiere decidir sobre qué color se aplanarán las zonas transparentes |

En particular, WebP puede combinar color comprimido con pérdida y una máscara alfa conservada sin pérdidas. Por ello, dos imágenes que recortan exactamente la misma silueta pueden tener pequeñas diferencias cromáticas. Afirmar que todo el archivo conserva su calidad intacta por haber comprobado el alfa sería ir más allá de la evidencia.

El tamaño depende del contenido. Una fotografía con colores complejos, un dibujo de pocos colores y una máscara con ruido tienen comportamientos distintos frente a un mismo codificador. El formato más pequeño en el ensayo de una pegatina no tiene por qué serlo para un dibujo pixelado, un texto pequeño superpuesto o una fotografía con textura. Tampoco debería usarse JPEG como sustitución automática de WebP: no ofrece la misma característica de transparencia.

En un editor por capas existe además una distinción previa. El fondo transparente del lienzo no oculta por sí solo una fotografía opaca situada debajo de todas las demás capas. Si esa fotografía sigue visible, aparecerá al exportar incluso en un formato con alfa. En PhotoLayra, desactivar una capa inferior que llena la composición permite comprobar si realmente hay regiones transparentes y si el objeto conserva sus transiciones de opacidad.

## Cómo separa PhotoLayra la composición de la codificación

El [modelo público de exportación](https://github.com/OsmanJimenez/PhotoLayra/blob/7b3b8070cab741be66d56e036af2056335f62615/src/app/core/export-format.ts#L4-L17) asocia a cada formato un tipo MIME, una extensión y una política de opacidad. PNG y WebP no necesitan aplanarse sobre un relleno; JPEG sí. Para JPEG y WebP se valida además que la calidad sea finita y esté comprendida entre 0,2 y 1. El parámetro de calidad no se aplica al PNG en este contrato.

El [renderizador público](https://github.com/OsmanJimenez/PhotoLayra/blob/7b3b8070cab741be66d56e036af2056335f62615/src/app/core/render.ts#L6-L28) ejecuta cuatro operaciones distintas:

1. Comprueba las dimensiones y que las capas raster visibles dispongan de un bitmap.
2. Crea un Canvas con la resolución de exportación solicitada, en lugar de usar obligatoriamente el tamaño actual de la vista previa.
3. Dibuja la composición escalada, sus fondos y capas visibles con sus transformaciones y opacidades.
4. Codifica mediante `toBlob`, comprueba que el formato obtenido sea el solicitado y reduce el lienzo temporal en un bloque de limpieza.

El tercer paso es el que determina si hay zonas transparentes. Cuando el proyecto ya tiene un fondo explícito, lo dibuja antes de las capas. Solamente con un fondo de proyecto nulo y un formato opaco se utiliza el color de relleno seleccionado para JPEG. Esta precedencia importa: cambiar el relleno JPEG no sustituye necesariamente el fondo elegido previamente para el proyecto.

También se distingue entre la imagen terminada y el proyecto editable. Un PNG o un WebP conserva un bitmap, no la lista de capas, las decisiones de edición, las transformaciones ni los originales por separado. Si se quiere cambiar posteriormente la ubicación de una pegatina o revertir un ajuste fotográfico, conviene conservar el proyecto editable y producir imágenes derivadas cuando haga falta.

## Prueba reproducible: una pegatina con alfa gradual

El experimento utiliza un gradiente radial de 160 × 160 píxeles: rojo opaco dentro de un radio de 24 y completamente transparente al llegar a 70. Se coloca centrado en un lienzo de 800 × 600 sin fondo y se fija la opacidad de la capa a 0,65. No requiere fotos externas ni datos de una persona.

Este es el núcleo de la prueba ejecutada. Los imports son de los módulos del proyecto público; el ejemplo se puede preparar como un archivo temporal junto a una copia del código anclada al commit indicado.

```ts
import { renderBlob } from './src/app/core/render';
import {
  addAsset, addLayer, createProject,
  createRasterLayer, updateLayer,
} from './src/app/domain/index';

const source = document.createElement('canvas');
source.width = source.height = 160;
const ctx = source.getContext('2d')!;
const g = ctx.createRadialGradient(80, 80, 24, 80, 80, 70);
g.addColorStop(0, '#fb5e46');
g.addColorStop(1, 'rgba(251,94,70,0)');
ctx.fillStyle = g;
ctx.fillRect(0, 0, 160, 160);

const original = await new Promise<Blob>(resolve =>
  source.toBlob(blob => resolve(blob!), 'image/png')
);
const bitmap = await createImageBitmap(original);
const asset = {
  id: 'overlay',
  name: 'overlay.png',
  mime: 'image/png' as const,
  width: 160,
  height: 160,
  bytes: original.size,
};

let project = createProject('demo', 'Demo', 800, 600, null);
project = addAsset(project, asset);
project = addLayer(project, createRasterLayer(project, asset, 'layer'));
project = updateLayer(project, 'layer', {
  width: 160, height: 160, opacity: .65,
});

const bitmaps = new Map([[asset.id, bitmap]]);
const png = await renderBlob(project, bitmaps, 'png', 800, 600);
const webp = await renderBlob(
  project, bitmaps, 'webp', 800, 600, '#FFFFFF', .8,
);
const jpg = await renderBlob(
  project, bitmaps, 'jpeg', 800, 600, '#FFDD9C', .92,
);
bitmap.close();
```

La prueba se empaquetó con esbuild 0.28.2 y se ejecutó usando Playwright Core 1.66.1, Chromium 158.0.8127.0 y Node.js 24.24.0. El navegador arrancó sin interfaz gráfica, entró en una página local y llamó a los módulos reales. Para repetir el ensayo con esbuild, se puede generar un archivo JavaScript para navegador con el comando siguiente y cargarlo como módulo en una página servida desde localhost:

```bash
npx esbuild@0.28.2 probe.ts --bundle --format=esm --outfile=probe.js
```

El comando presupone que el ejemplo se ha guardado en `probe.ts` en una copia del proyecto sin modificar sus módulos. El navegador debe disponer de Canvas 2D y del codificador WebP para obtener el tipo solicitado. En el laboratorio, el archivo envolvía el ejemplo en una función asíncrona y se verificaron las condiciones mediante aserciones en Node. Empaquetar el TypeScript por sí solo no realiza las pruebas.

Para productos con capas semitransparentes, la esquina del lienzo es una prueba rápida, pero no suficiente. Una imagen completamente transparente en las esquinas puede tener bordes deteriorados. Por eso se decodificaron los tres archivos y se leyó el alfa de todos los píxeles:

```ts
async function alphaStats(blob: Blob) {
  const image = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext('2d')!;
  context.drawImage(image, 0, 0);
  image.close();
  const pixels = context.getImageData(
    0, 0, canvas.width, canvas.height,
  ).data;
  const alpha = new Uint8Array(canvas.width * canvas.height);
  for (let i = 0; i < alpha.length; i++) {
    alpha[i] = pixels[i * 4 + 3];
  }
  const levels = new Set(alpha);
  const digest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', alpha),
  );
  return {
    width: canvas.width,
    height: canvas.height,
    min: Math.min(...levels),
    max: Math.max(...levels),
    levels: levels.size,
    hash: Array.from(digest, x => x.toString(16).padStart(2, '0')).join(''),
    corner: [...pixels.slice(0, 4)],
  };
}
```

Esta función permite verificar dimensiones y transparencia desde la imagen decodificada. No depende de la extensión ni de lo que el editor mostró en su panel. El hash se calcula sobre todos los valores alfa en orden, no sobre el archivo comprimido. Por ello es una comparación mucho más exigente que contar niveles: dos máscaras con igual histograma podrían ubicar la transparencia en píxeles completamente diferentes.

## Resultados observados con el motor real

| Resultado | PNG | WebP, 0,8 | JPEG, 0,92 |
| --- | ---: | ---: | ---: |
| Dimensiones | 800 × 600 | 800 × 600 | 800 × 600 |
| Tamaño (bytes) | 43.960 | 6.656 | 4.815 |
| Alfa mínimo | 0 | 0 | 255 |
| Alfa máximo | 166 | 166 | 255 |
| Niveles de alfa | 167 | 167 | 1 |

PNG y WebP produjeron el mismo SHA-256 de la máscara:

```text
eb22821cce955eb901a04105dd7d71ebc447b995b139d9a8540250e1e8dcec35
```

JPEG no conservó esa máscara: su esquina decodificada fue RGBA (255, 221, 157, 255), una aproximación al relleno solicitado #FFDD9C, como corresponde a una codificación con pérdida.

En este caso concreto WebP ocupó aproximadamente el 15,1 % del tamaño del PNG. La cifra no procede de una reducción de dimensiones: las tres imágenes se decodificaron a 800 × 600. Tampoco se atribuye toda la diferencia exclusivamente a la codificación del alfa, pues se escogieron métodos de compresión y niveles de calidad distintos.

¿Qué no se midió? La igualdad de todos los canales RGB, las diferencias perceptuales sobre fondos de colores variados, el comportamiento del codificador en otros navegadores ni el rendimiento de un dispositivo físico. Si la composición se va a reutilizar como activo de marca o para edición repetida, vale la pena comparar también el color, los contornos y el aspecto sobre un fondo claro y otro oscuro. El resultado de alfa no sustituye esa revisión. Si solo se necesita publicar la imagen en un sitio, el objetivo podría ser conseguir una apariencia suficiente con menos bytes, no obtener igualdad binaria.

La [prueba de integración del editor](https://github.com/OsmanJimenez/PhotoLayra/blob/7b3b8070cab741be66d56e036af2056335f62615/src/app/features/editor/editor-smoke.mjs#L203-L223) contempla una comprobación equivalente sobre archivos descargados después de cerrar y reabrir un proyecto. Es una prueba distinta del laboratorio: recorrer ese flujo permite detectar problemas en la persistencia, la selección de capas, el panel de exportación y la descarga, mientras que llamar al renderizador aísla la composición y la codificación. No se ejecutó todo ese recorrido de interfaz para este artículo.

## ¿Qué pasa si un navegador devuelve PNG bajo otro nombre?

El estándar HTML permite que Canvas use PNG para un tipo de imagen no admitido. Esto plantea una decisión de producto: si el usuario elige WebP y se descarga silenciosamente un PNG denominado foto.webp, el nombre y los bytes se contradicen. Un sistema que valide la firma del fichero puede rechazarlo. El tamaño y las propiedades prometidos también podrían ser incorrectos.

El código de PhotoLayra comprueba tanto el MIME del Blob como una firma corta del contenido. Los primeros bytes permiten identificar familias conocidas:

| Formato | Firma característica |
| --- | --- |
| PNG | `89 50 4E 47 0D 0A 1A 0A` |
| JPEG | `FF D8 FF` |
| WebP | ASCII RIFF al comienzo y WEBP desde el byte 8 |

RIFF por sí solo no identifica WebP, porque es un contenedor utilizado también para otras clases de datos. Es necesario comprobar el identificador adicional WEBP. La firma tampoco equivale a validar íntegramente el contenedor, detectar toda corrupción posible o comprobar las dimensiones finales; para esas tareas se necesitan otras verificaciones y un decodificador.

En el laboratorio se construyó deliberadamente un Blob que declaraba MIME WebP pero contenía los bytes PNG obtenidos en la exportación anterior:

```ts
import { validateEncodedImage } from './src/app/core/export-format';

const falseWebp = new Blob([png], { type: 'image/webp' });
await validateEncodedImage(falseWebp, 'image/webp');
// Resultado observado: rechazo.
```

Las tres pruebas unitarias del archivo público `tests/export-format.test.ts` también pasaron en Node 24.24.0: contrato, rechazo de codificaciones incompatibles y conservación de la extensión al sanear el nombre. Son comprobaciones útiles aunque no exista todavía el navegador objetivo. Sin embargo, la compatibilidad real en ese navegador solo se demuestra intentando codificar y decodificar.

Una política alternativa podría ofrecer guardar el PNG devuelto como PNG, pero tendría que informar al usuario del cambio y utilizar una extensión coherente. PhotoLayra prefiere rechazar la discrepancia en vez de entregar silenciosamente otro formato. El error permite elegir PNG o JPEG sin etiquetar incorrectamente el archivo.

## El tamaño comprimido no es el presupuesto de memoria

Un PNG de cuarenta kilobytes no ocupa necesariamente cuarenta kilobytes al dibujarlo. Un bitmap de 800 × 600 con cuatro componentes de un byte requiere 1.920.000 bytes solo para representar los píxeles. El formato final no evita por sí mismo crear el lienzo, decodificar las capas ni reservar búferes temporales para aplicar ajustes.

El modelo público del editor limita el lienzo de exportación a veinte millones de píxeles y 8192 por lado. Veinte millones multiplicados por cuatro bytes equivalen a 80 MB decimales para una representación RGBA sin contar otras superficies, copias y gestión interna. No es una medición del consumo del proceso ni una promesa de que todos los dispositivos pueden reservar esa cantidad. El renderizador libera su lienzo temporal tanto ante éxito como ante excepción; esto ayuda a que la superficie no se retenga más de lo necesario.

Al diseñar una herramienta similar, comprueba primero dimensiones y presupuesto de memoria; después codifica; finalmente inspecciona la salida. Si estás procesando imágenes completas desde archivos JPEG con metadatos de orientación, hay una comprobación adicional antes de fijar el tamaño del lienzo: la [orientación EXIF al exportar desde Canvas](/posts/exif-orientacion-jpeg-canvas-exportar/) explica esa etapa previa. No debe confundirse con la transparencia del archivo exportado.

En la entrega, distingue entre un resultado correctamente codificado y un archivo realmente guardado en la ubicación elegida. El usuario puede cancelar el selector de archivos, y en algunas plataformas habrá que descargarlo en lugar de guardar sobre una ruta existente. El artículo sobre [guardar archivos desde el navegador](/posts/guardar-archivo-navegador-selector-descarga/) desarrolla esas diferencias.

Si un equipo necesita preservar bordes transparentes, la prueba de aceptación debería exigir al menos el formato real, el área de píxeles solicitada, la inspección de valores alfa y la comprobación del resultado sobre fondos distintos. La comparación de peso viene después. Guarda la composición editable, ofrece PNG cuando el destinatario necesita un formato sin pérdida de compresión, prueba WebP cuando importa la distribución y el destino lo admite, y reserva JPEG para imágenes que deliberadamente deben ser opacas. El criterio es la función que tendrá el archivo, no solamente la extensión que aparece en el botón.
