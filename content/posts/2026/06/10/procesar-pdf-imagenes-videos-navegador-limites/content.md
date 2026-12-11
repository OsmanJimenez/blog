Procesar documentos PDF, convertir imágenes o recortar videos sin subir archivos a un servidor tiene un atractivo evidente: elimina costos de transferencia y cómputo en la nube, reduce latencia de subida y protege la privacidad del usuario porque los archivos nunca abandonan su equipo.

Sin embargo, el procesamiento multimedia en el navegador no es mágico ni uniforme. Entre **visualizar** un archivo, **editar** su estructura, **convertir** su contenedor y **recodificar** su flujo de video existen saltos de complejidad, consumo de memoria y compatibilidad que determinan si una herramienta será fluida o terminará cerrando la pestaña del navegador.

## Base de la plataforma: lectura binaria y concurrencia

Todo flujo multimedia local se apoya en cinco bloques fundamentales de la plataforma web:

1. **File API, `Blob` y `ArrayBuffer`:** permiten leer archivos seleccionados por el usuario (`<input type="file">`, *drag-and-drop* o *File System Access API*) en memoria binaria sin intermediarios de red.
2. **Streams API (`ReadableStream` / `WritableStream`):** evita cargar archivos gigantes por completo en RAM cuando el procesamiento admite lectura secuencial por bloques.
3. **Web Workers:** indispensable para mover el trabajo pesado fuera del hilo principal; sin Workers, cualquier compresión o codificación congela el scroll y los clics de la interfaz.
4. **Transferables (`postMessage(buffer, [buffer])`):** transfieren la propiedad de un `ArrayBuffer` al Worker en tiempo constante sin duplicar megabytes de memoria.
5. **WebAssembly (Wasm):** ejecuta bibliotecas nativas compiladas (como FFmpeg, codecs WebP/AVIF o motores PDF) con rendimiento predecible y sandbox de seguridad.

## Cuatro niveles distintos de operación multimedia

Antes de elegir herramientas conviene distinguir qué operación necesita realmente el producto:

- **Visualización:** decodificar y pintar contenido en pantalla (por ejemplo, renderizar páginas PDF en `<canvas>`).
- **Edición estructural sin recodificación:** unir, dividir, rotar páginas PDF o recortar metadatos EXIF. Suele ser rápido y de bajo consumo.
- **Conversión de imágenes:** redimensionar, cambiar formato (PNG/JPG → WebP/AVIF) o ajustar compresión.
- **Codificación / transcodificación de video y audio:** recomprimir fotogramas y pistas con códecs complejos (H.264, VP9, AV1, Opus). Es la operación más exigente en CPU, RAM y batería.

## Panorama por tipo de archivo

### Documentos PDF: `PDF.js` frente a `pdf-lib`

- **PDF.js (Mozilla):** estándar de facto para **renderizar** PDFs en el navegador mediante Canvas/SVG y extraer texto. No está diseñado para editar o generar nuevos PDFs.
- **pdf-lib:** biblioteca en TypeScript puro orientada a **crear y modificar** documentos PDF (unir archivos, extraer rangos de páginas, rotar, insertar imágenes, rellenar formularios o estampar texto) sin necesidad de binarios externos.

Limitación habitual: PDFs escaneados de cientos de páginas con imágenes sin comprimir pueden multiplicar el consumo de memoria al renderizar miniaturas simultáneamente. La solución es renderizar bajo demanda (*lazy rendering*) y liberar referencias de Canvas fuera de vista.

### Imágenes: `Canvas`, `OffscreenCanvas` y códecs Wasm

Para redimensionar, recortar y exportar a JPEG, PNG o WebP, las APIs nativas (`createImageBitmap` + `OffscreenCanvas` dentro de un Web Worker + `convertToBlob`) ofrecen excelente velocidad y cero peso extra de bundle.

Cuando se necesita soporte uniforme para formatos como AVIF, compresión avanzada tipo MozJPEG/Oxipng o lectura de formatos especializados donde el soporte nativo varía entre navegadores, los módulos WebAssembly (como los empleados por herramientas tipo Squoosh) cubren el vacío a cambio de descargar binarios de varios cientos de kilobytes o pocos megabytes.

### Audio y video: `WebCodecs` frente a `FFmpeg.wasm`

Aquí se encuentra la frontera más exigente del navegador:

- **FFmpeg.wasm:** compila FFmpeg a WebAssembly. Aporta compatibilidad amplísima con filtros, contenedores y operaciones conocidas de línea de comandos. Sus contrapartidas reales son importantes: descarga inicial pesada (decenas de megabytes en el núcleo Wasm), ejecución principalmente en CPU (sin aceleración por hardware GPU) y requisitos de aislamiento de origen (`Cross-Origin-Opener-Policy: same-origin` y `Cross-Origin-Embedder-Policy: require-corp`) cuando se usa su modo multihilo con `SharedArrayBuffer`.
- **WebCodecs API:** ofrece acceso de bajo nivel a los codificadores y decodificadores nativos del navegador —frecuentemente acelerados por hardware—. Permite procesar fotogramas (`VideoFrame`) y paquetes codificados (`EncodedVideoChunk`) con mucha mayor eficiencia que Wasm en CPU, pero **no incluye muxers/demuxers** (MP4/WebM deben gestionarse con librerías dedicadas) y el soporte de códecs concretos (por ejemplo, H.264 o HEVC) depende del sistema operativo y licencias del dispositivo.

## Matriz de capacidades y límites en el navegador

| Tipo de archivo | Operación | Tecnología recomendada | Viabilidad en cliente | Principal cuello de botella |
|---|---|---|---|---|
| **PDF** | Visualización y búsqueda de texto | `PDF.js` + Worker | Muy alta | RAM al renderizar muchas páginas simultáneas |
| **PDF** | Unir, dividir, rotar, estampar | `pdf-lib` | Muy alta | Archivos escaneados muy pesados (> 150–200 MB) |
| **Imágenes** | Redimensionar, recortar, WebP/JPG/PNG | `createImageBitmap` + `OffscreenCanvas` | Muy alta | Límites de dimensión máxima de Canvas en móvil |
| **Imágenes** | Compresión avanzada / AVIF uniforme | Códecs Wasm en Worker | Alta | Tamaño inicial del módulo Wasm |
| **Audio** | Recorte, conversión WAV/MP3/Opus | Web Audio API / `FFmpeg.wasm` | Alta | Archivos largos sin streaming |
| **Video** | Remux / recorte rápido / clips cortos | `FFmpeg.wasm` o `WebCodecs` + muxer | Media | Memoria lineal Wasm y falta de GPU en FFmpeg.wasm |
| **Video** | Transcodificación larga (4K / > 500 MB) | Servidor dedicado (FFmpeg nativo / GPU) | Baja en cliente | OOM en pestaña, lentitud en CPU y batería móvil |

## Restricciones críticas en producción

### 1. Límites de memoria y dispositivos móviles
WebAssembly de 32 bits (el objetivo más extendido en navegadores) tiene un techo teórico de espacio de direcciones de 4 GB, y en la práctica los navegadores imponen límites mucho menores por pestaña —especialmente en iOS Safari y teléfonos Android de gama media, donde superar unos pocos cientos de megabytes asignados puede provocar que el sistema operativo cierre la pestaña sin aviso—.

### 2. Cabeceras COOP/COEP para multihilo
El rendimiento de `FFmpeg.wasm` mejora notablemente con múltiples hilos mediante `SharedArrayBuffer`, pero activar `COOP/COEP` en toda la aplicación puede romper integraciones externas (iframes, scripts de terceros o recursos sin cabeceras `Cross-Origin-Resource-Policy`). Conviene aislar esas rutas o evaluar el modo monohilo para operaciones breves.

### 3. Variabilidad de formatos y códecs
Un flujo basado en `WebCodecs` que funciona sin problemas en Chrome sobre escritorio puede fallar con un perfil H.265/HEVC en otro navegador o sistema operativo. Toda herramienta cliente debe consultar capacidades en tiempo de ejecución (`VideoEncoder.isConfigSupported()` / `VideoDecoder.isConfigSupported()`) antes de iniciar el proceso.

:::warning
Nunca prometas "compatibilidad universal con cualquier formato" en una aplicación multimedia 100 % cliente. Valida tamaño máximo, códec soportado y memoria disponible antes de procesar, y comunica límites con transparencia.
:::

## Cuándo un servidor sigue siendo imprescindible

Conviene mover el procesamiento al backend (o a trabajos asíncronos en la nube) cuando:

- Los archivos de entrada superan regularmente varios cientos de megabytes o son videos largos en alta resolución.
- Necesitas procesamiento en lote desatendido mientras el usuario cierra el navegador.
- Exiges salida garantizada en códecs o perfiles idénticos sin depender del navegador del visitante.
- El flujo incluye marcas de agua protegidas, DRM o auditoría centralizada que no puede ejecutarse en un cliente no confiable.

El navegador moderno permite resolver localmente una enorme variedad de utilidades sobre PDF, imágenes y clips breves con excelente privacidad y cero costo de servidor. El éxito está en **conocer exactamente dónde termina el punto óptimo del cliente** y no forzar al navegador a sustituir una granja de transcodificación.
