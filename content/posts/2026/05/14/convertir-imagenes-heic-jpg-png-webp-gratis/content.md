Para convertir imágenes **HEIC** (el formato de alta eficiencia usado por defecto en iPhone y algunos dispositivos Android modernos) a **JPG, PNG o WebP** gratis y sin subir tus fotografías personales a páginas desconocidas, elige el método según tu dispositivo y volumen de archivos: en **Windows**, usa la aplicación **Fotos** junto a la **Extensión de imagen HEIF** de Microsoft Store para archivos sueltos, o **XnConvert** / **ImageMagick** para carpetas enteras; en **Android**, usa **Image Toolbox** (open source desde F-Droid o GitHub) para conversiones locales por lotes sin anuncios; y si solo necesitas transformar un par de fotos desde cualquier equipo sin instalar nada, recurre a una aplicación web client-side como **Squoosh** o a la conversión directa desde tu galería móvil.

El problema con `.heic` no es su calidad —de hecho, basado en el estándar HEIF con compresión HEVC, suele ofrecer archivos notablemente más ligeros que JPEG a igualdad visual—, sino su **compatibilidad desigual** con portales gubernamentales, sistemas de carga de documentos, editores antiguos, navegadores web que no decodifican HEVC por cuestiones de patentes y algunos flujos en Windows.

## Qué formato de destino elegir: JPG, PNG o WebP

Antes de convertir una carpeta de 200 fotografías, decide qué formato resuelve realmente tu necesidad para evitar archivos gigantescos o pérdidas innecesarias:

| Formato destino | Cuándo elegirlo | Ventaja clave | Desventaja principal |
| --- | --- | --- | --- |
| **JPG (JPEG)** | Portales web, trámites, impresión, envío a cualquier persona | Compatibilidad universal en el 100 % de sistemas | Compresión con pérdida; no soporta transparencia |
| **WebP** | Sitios web, blogs, documentación digital y archivo moderno | Mucho más ligero que JPG con buena calidad; soporta transparencia | Algunos formularios antiguos o apps legacy aún no lo aceptan |
| **PNG** | Capturas de texto, gráficos o cuando necesitas cero pérdida adicional | Compresión sin pérdida (*lossless*) y canal alfa | Archivos entre 3 y 10 veces más pesados que JPG en fotografías |

Como regla práctica: si vas a subir una foto a un trámite oficial o compartirla con alguien, elige **JPG (calidad 85–90 %)**; si va para una página web, elige **WebP (calidad 80–85 %)**; reserva **PNG** únicamente para capturas con texto nítido o imágenes donde requieras preservar cada píxel decodificado sin una segunda compresión con pérdida.

## Cómo convertir HEIC en Windows (individual y por lotes)

### Opción 1: Aplicación Fotos de Windows (para 1 a 5 imágenes)

Windows 10 y Windows 11 no siempre decodifican `.heic` recién instalados porque el códec se distribuye como complemento independiente.

1. Abre **Microsoft Store** y busca e instala **Extensión de imagen HEIF** (*HEIF Image Extensions*, oficial y gratuita de Microsoft). Si tus archivos provienen de iPhone con compresión HEVC y Windows indica que falta el decodificador de video, puede requerir las extensiones HEVC del fabricante del equipo o un conversor con decodificador propio como los de las opciones 2 y 3.
2. Haz doble clic sobre la imagen `.heic` para abrirla con la app **Fotos**.
3. Pulsa los tres puntos (`...`) en la barra superior y selecciona **Guardar como** (`Ctrl + S`).
4. En el campo **Tipo**, elige **JPEG (`.jpg`)** o **PNG (`.png`)** y guarda la copia.

Este método es cómodo para casos puntuales, pero tedioso si recibiste un álbum completo y no ofrece exportación directa a WebP.

### Opción 2: XnConvert (interfaz gráfica gratuita para carpetas enteras)

**XnConvert** es una utilidad de escritorio gratuita para uso personal (disponible en Windows, macOS y Linux) que trae sus propios decodificadores integrados, por lo que no depende de que tengas pagadas o instaladas las extensiones HEVC de Microsoft.

1. Instala y abre **XnConvert**.
2. En la pestaña **Entrada**, arrastra todas las fotos `.heic` o haz clic en **Añadir carpeta**.
3. (Opcional) En la pestaña **Acciones**, puedes redimensionar imágenes si las necesitas más ligeras o aplicar rotación automática según la orientación EXIF.
4. En la pestaña **Salida**, elige la carpeta de destino y selecciona el formato: **JPG - JPEG / JFIF**, **PNG - Portable Network Graphics** o **WEBP**.
5. Haz clic en **Ajustes** junto al formato para fijar la calidad (por ejemplo, `85` en JPG o `82` en WebP) y decide si deseas marcar o desmarcar **Preservar metadatos** (EXIF, GPS, fecha).
6. Pulsa **Convertir**.

### Opción 3: ImageMagick en PowerShell (rápido, reproducible y sin interfaz)

Si prefieres velocidad y control exacto desde la terminal —o automatizar carpetas completas—, **ImageMagick** (software libre) soporta HEIC, JPG, PNG y WebP de forma nativa en sus compilaciones modernas para Windows.

Para convertir una sola imagen a JPG con calidad 88:

```powershell
magick foto.heic -quality 88 foto.jpg
```

Para convertir todos los archivos `.heic` de la carpeta actual a **WebP** y guardarlos en una subcarpeta `webp` sin sobrescribir los originales:

```powershell
New-Item -ItemType Directory -Force -Path .\webp | Out-Null
magick mogrify -path .\webp -format webp -quality 82 *.heic
```

Si además quieres **eliminar todos los metadatos EXIF y ubicación GPS** antes de publicar las imágenes en Internet, añade `-strip`:

```powershell
magick mogrify -path .\jpg-limpios -format jpg -quality 85 -strip *.heic
```

:::tip
Para comprobar que tu instalación de ImageMagick tiene habilitado el soporte de lectura para HEIC antes de ejecutar un lote, corre `magick -list format | Select-String "HEIC"` en PowerShell. Deberías ver las letras `rw` o `r--` junto a `HEIC`.
:::

## Cómo convertir HEIC en Android sin anuncios ni nube

En Android, muchas aplicaciones gratuitas de la Play Store para convertir HEIC están plagadas de anuncios a pantalla completa, límites diarios artificiales o piden permisos innecesarios. Existen dos rutas limpias y locales:

### Opción 1: Image Toolbox (open source, por lotes y 100 % offline)

**Image Toolbox** (desarrollada por T8RIN y disponible gratis en **F-Droid** y **GitHub**) es una navaja suiza de código abierto para procesamiento local de imágenes en Android. No contiene rastreadores ni sube archivos a ningún servidor.

1. Instala **Image Toolbox** desde F-Droid o desde los lanzamientos oficiales en GitHub.
2. Abre la app y entra en **Conversión de formato** (*Format Conversion*).
3. Selecciona una o decenas de fotos `.heic` de tu galería.
4. Elige el formato de salida (**JPG**, **PNG** o **WEBP**), ajusta el deslizador de calidad y decide en las opciones si deseas conservar o borrar los metadatos EXIF.
5. Pulsa el botón de guardar. Todas las imágenes se procesan con la CPU de tu teléfono en segundos.

### Opción 2: Evitar generar nuevos HEIC desde la cámara o al compartir

Si los archivos HEIC te generan fricción constantemente y provienen de tu propio teléfono:

- **En teléfonos Android (como Samsung Galaxy o Pixel):** abre la app de **Cámara** → **Ajustes** → **Opciones avanzadas de imagen** (o **Formatos**) y desactiva **Imágenes de alta eficiencia (HEIF/HEIC)** para capturar directamente en JPG.
- **Al transferir desde un iPhone a un PC Windows:** en el iPhone, ve a **Ajustes** → **Fotos** → sección **Transferir a Mac o PC** y selecciona **Automático**. De ese modo, iOS convierte las fotos a JPG al vuelo cuando las copias por cable USB, sin ocupar espacio extra en el teléfono.

## Cómo convertir en el navegador sin subir tus fotos a ningún servidor

Cuando estás en un ordenador prestado o corporativo donde no puedes instalar programas, evita los primeros resultados genéricos de "convertir HEIC online" si las fotografías contienen documentos de identidad, recibos o fotos familiares. En su lugar, busca herramientas basadas en procesamiento **client-side** (WebAssembly y APIs del navegador), un modelo cuyos beneficios y límites explicamos en [procesar PDF, imágenes y videos directamente desde el navegador](/posts/procesar-pdf-imagenes-videos-navegador-limites/) y en nuestra guía sobre [aplicaciones web útiles sin backend ni base de datos](/posts/aplicaciones-web-utiles-sin-backend-ni-base-de-datos/).

**Squoosh** (`squoosh.app`) es la referencia más conocida para optimizar y convertir imágenes localmente en el navegador hacia **MozJPEG (JPG)**, **WebP**, **AVIF** u **OxiPNG** con comparación visual lado a lado. Ten en cuenta un matiz técnico importante: el soporte de entrada para `.heic` en aplicaciones web depende de si el navegador o la app incluye un decodificador HEVC compilado en WebAssembly (la mayoría de los navegadores de escritorio fuera de Safari no decodifican HEIC de forma nativa). Si Squoosh o una app web no abre tu `.heic` directamente en Windows/Linux, no insistas subiéndolo a un servidor desconocido: usa **XnConvert** portátil o **ImageMagick** en local.

## Qué pasa con la calidad y los metadatos EXIF al convertir

Dos detalles suelen pasar desapercibidos hasta que ya borraste los originales:

1. **Pérdida generacional al pasar de HEIC a JPG o WebP:** tanto HEIC como JPG y WebP (en modo estándar) utilizan compresión con pérdida. Re-codificar un archivo con pérdida hacia otro formato con pérdida siempre introduce una ligera degradación técnica, aunque con calidades entre **85 % y 92 %** en JPG o **80 % y 88 %** en WebP la diferencia es prácticamente imperceptible a simple vista. Evita guardar en JPG al `100 %`: apenas mejora la calidad respecto al `92 %` y multiplica el peso del archivo.
2. **Metadatos EXIF (fecha de captura, cámara, orientación y GPS):** algunas herramientas web o conversores básicos eliminan todos los metadatos al exportar, lo que provoca que tus fotos pierdan la fecha original en Google Fotos o aparezcan rotadas 90 grados. En cambio, si vas a subir esas imágenes a un anuncio público o foro, **sí conviene borrar los metadatos EXIF** (especialmente las coordenadas GPS) usando `-strip` en ImageMagick o la casilla de limpieza de EXIF en XnConvert e Image Toolbox.

:::warning
Nunca elimines los archivos `.heic` originales inmediatamente después de una conversión por lotes. Comprueba primero que la orientación, los colores (especialmente en fotos con perfil HDR o Display P3 tomadas en iPhone) y las fechas de captura se hayan conservado correctamente en los archivos exportados.
:::
