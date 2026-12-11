Para comprimir un PDF sin arruinar la nitidez del texto ni dejar las imágenes borrosas, la estrategia correcta depende del contenido interno del archivo: si el documento es **nativo digital** (generado desde Word, LibreOffice, Figma o LaTeX), primero aplica **optimización estructural sin pérdida** con **QPDF** y, si contiene fotografías sobredimensionadas, remuestrea solo las imágenes a **150–200 DPI** (para pantalla) o **300 DPI** (para impresión) con **Ghostscript** (`-dPDFSETTINGS=/ebook` o `/printer`), **PDF24 Creator** o **Stirling-PDF**. Si el archivo es un **PDF escaneado**, la mayor reducción sin pérdida de legibilidad viene de bajar el exceso de resolución (de 600 DPI a 200–300 DPI), convertir texto en blanco y negro a escalas de grises o compresión **JBIG2** especializada, y nunca rasterizar texto vectorial innecesariamente.

El error más común al reducir el peso de un PDF es arrastrarlo a un compresor genérico en modo "compresión extrema". Esa opción suele desplomar todas las imágenes a 72 DPI con compresión JPEG agresiva: el archivo pasa de 18 MB a 900 KB, pero las firmas escaneadas, las tablas con tipografía pequeña y los gráficos técnicos se vuelven ilegibles. Entender qué ocupa realmente espacio dentro de un archivo PDF permite ahorrar entre un 40 % y un 85 % del tamaño cuando existe margen real, sin sacrificar calidad visual.

## Qué ocupa realmente espacio dentro de un PDF

Un archivo PDF no es una imagen plana ni un documento de texto simple: es un **contenedor de objetos** (flujos de contenido vectorial, fuentes tipográficas incrustadas, imágenes rasterizadas, perfiles de color ICC, metadatos XMP, anotaciones e historial de guardados incrementales). Cuatro factores explican casi siempre por qué un PDF pesa demasiado:

1. **Imágenes rasterizadas sobredimensionadas:** es el culpable en la gran mayoría de los casos. Insertar una fotografía de 4000 × 3000 píxeles en un recuadro de 5 centímetros dentro de un informe incrusta millones de píxeles innecesarios que el lector nunca distinguirá ni en pantalla ni en papel.
2. **Escaneos a color cuando el documento es texto en blanco y negro:** escanear 30 páginas de un contrato en RGB a 600 DPI sin compresión optimizada genera archivos de 50 a 150 MB que podrían ocupar menos de 3 MB manteniendo cada letra nítida.
3. **Fuentes incrustadas completas y objetos duplicados:** algunos programas incrustan familias tipográficas enteras (en lugar de crear subconjuntos con solo los glifos usados) o repiten el mismo logotipo de encabezado como un objeto independiente en cada página.
4. **Flujos sin comprimir, metadatos de edición y versiones previas:** editores de diseño como Illustrator, InDesign o Photoshop suelen guardar datos privados de edición y miniaturas embebidas para poder reabrir el archivo editable más tarde. Además, cuando modificas un PDF varias veces, el formato añade actualizaciones incrementales al final del archivo en lugar de reescribirlo limpio.

## PDFs digitales vs. PDFs escaneados: dos problemas distintos

Antes de tocar ninguna herramienta, abre tu PDF y haz zoom al 400 % sobre un párrafo de texto e intenta seleccionarlo con el cursor:

- **Si el texto permanece perfectamente nítido al hacer zoom y puedes seleccionarlo:** es un **PDF digital (vectorial)**. El texto apenas ocupa unos pocos kilobytes; si el archivo pesa mucho, el problema son las imágenes incrustadas, las fuentes completas o los metadatos de edición. Aquí la compresión debe **conservar el texto como vectores** y remuestrear únicamente las imágenes.
- **Si el texto se pixela al hacer zoom (como una fotografía):** es un **PDF escaneado**. Cada página completa es una imagen rasterizada (a veces con una capa invisible de texto OCR encima). Reducirlo exige optimizar esas imágenes de página completa con la resolución y el espacio de color adecuados, no solo limpiar metadatos.

## Métodos recomendados por escenario (todos locales y gratuitos)

Todas las herramientas siguientes operan en tu propio equipo sin subir documentos confidenciales a servidores externos. Si buscas un panorama completo de utilidades locales para otras operaciones sobre PDF, revisa nuestra comparativa de [alternativas gratuitas a iLovePDF sin subir documentos a Internet](/posts/alternativas-gratuitas-ilovepdf-sin-subir-archivos/).

### Escenario 1: Optimización 100 % sin pérdida estructural con QPDF

Cuando necesitas reducir el peso **sin tocar un solo píxel de ninguna imagen** (por ejemplo, entregables de imprenta, planos CAD o documentos ya ajustados que solo arrastran basura estructural), utiliza **QPDF**. Este motor recomprime los flujos internos usando `FlateDecode` (algoritmo zlib al nivel máximo) y empaqueta objetos pequeños dispersos dentro de flujos de objetos (*object streams*):

```bash
qpdf --compress-streams=y --recompress-flate --compression-level=9 --object-streams=generate entrada.pdf salida-lossless.pdf
```

Este comando es completamente seguro para la calidad visual: no degrada fotografías ni altera fuentes. El ahorro suele oscilar entre un 5 % y un 30 % en documentos mal empaquetados (a veces más si el PDF original tenía flujos sin comprimir o guardados incrementales acumulados).

### Escenario 2: Control preciso de calidad y resolución con Ghostscript

Cuando el PDF pesa 25 MB porque contiene fotos o páginas escaneadas a resolución excesiva, necesitas remuestrear imágenes. **Ghostscript** (`gs` en Linux/macOS, `gswin64c` en Windows) es el estándar industrial open source para esta tarea mediante su dispositivo `pdfwrite` y los perfiles predefinidos `-dPDFSETTINGS=`:

| Perfil de Ghostscript | Resolución objetivo típica | Cuándo usarlo | Impacto visual |
| --- | --- | --- | --- |
| `/screen` | ~72 DPI | Borradores rápidos o portales con límite extremo | Pérdida visible en texto escaneado y gráficos finos |
| `/ebook` | ~150 DPI | Lectura en pantalla, envío por correo y trámites web | Excelente equilibrio entre tamaño y nitidez |
| `/printer` | ~300 DPI | Documentos que se van a imprimir o contratos con firmas | Pérdida prácticamente imperceptible; ahorro moderado |
| `/prepress` | ~300 DPI (preserva color) | Imprenta profesional y archivo fiel | Mínima intervención; peso mayor |

En la práctica, `/ebook` es el punto de partida más equilibrado para la mayoría de los documentos digitales y escaneos modernos:

```bash
gs -sDEVICE=pdfwrite -dCompatibilityLevel=1.5 -dPDFSETTINGS=/ebook -dNOPAUSE -dQUIET -dBATCH -sOutputFile=salida-ebook.pdf entrada.pdf
```

En Windows PowerShell, sustituye `gs` por `gswin64c`:

```powershell
gswin64c -sDEVICE=pdfwrite -dCompatibilityLevel=1.5 -dPDFSETTINGS=/ebook -dNOPAUSE -dQUIET -dBATCH -sOutputFile=salida-ebook.pdf entrada.pdf
```

Si el resultado con `/ebook` ablanda demasiado algún diagrama técnico o letra muy pequeña, cambia únicamente `-dPDFSETTINGS=/ebook` por `-dPDFSETTINGS=/printer` y compara ambos archivos al 150 % de zoom.

:::tip
Puedes ajustar el parámetro de resolución de imágenes de forma manual en Ghostscript sin depender de los perfiles fijos, por ejemplo forzando 200 DPI en imágenes a color y en escala de grises (`-dDownsampleColorImages=true -dColorImageResolution=200 -dDownsampleGrayImages=true -dGrayImageResolution=200`). Es el punto intermedio ideal cuando `/ebook` (150 DPI) se queda corto y `/printer` (300 DPI) todavía supera el límite de tamaño de un portal.
:::

### Escenario 3: Interfaz visual rápida en Windows con PDF24 Creator o Stirling-PDF

Si no quieres usar la terminal, tanto **PDF24 Creator** (escritorio nativo en Windows) como **Stirling-PDF** (web autoalojada local) ofrecen compresión con controles explícitos sobre los dos parámetros que importan: **DPI** y **calidad de imagen**:

- En **PDF24 Creator**, abre la herramienta **Comprimir PDF**, desactiva la opción de convertir a escala de grises si tienes gráficos a color, establece **DPI en `150` o `200`** y **Calidad de imagen entre `75 %` y `85 %`**. La ventaja de PDF24 es que calcula el tamaño resultante antes de guardar y te permite abrir una vista previa para verificar la nitidez.
- En **Stirling-PDF**, el módulo **Compress PDF** permite elegir niveles de optimización graduales (combinando optimización de flujos y remuestreo progresivo de imágenes) e incluso fijar un tamaño objetivo sin salir de `localhost`.

### Escenario 4: Compresión desde el origen (LibreOffice y suites de diseño)

El momento más eficiente para evitar un PDF obeso es **antes de exportarlo**:

- En **LibreOffice Writer / Impress**: ve a **Archivo → Exportar como → Exportar como PDF**. En la pestaña **General**, activa **Compresión JPEG** al `80 %–85 %` y marca **Reducir la resolución de la imagen** a `150 DPI` (para lectura digital) o `300 DPI` (para impresión). Esta exportación genera desde cero un archivo limpio, con subconjuntos de fuentes y sin necesidad de re-procesarlo después.
- En **Adobe Illustrator / InDesign / Affinity**: al exportar a PDF de distribución final, desactiva la casilla **Conservar capacidades de edición** (que puede añadir decenas de megabytes de datos privados) y activa la creación de subconjuntos de fuentes.

### Escenario 5: Escaneos extensos en blanco y negro con OCRmyPDF y JBIG2

Para libros escaneados, expedientes administrativos o facturas de cientos de páginas en blanco y negro, el formato **JBIG2** (estándar soportado nativamente por la especificación PDF) supera con creces a JPEG y FlateDecode porque detecta patrones repetidos de formas y caracteres en imágenes bitonales. Herramientas open source como **OCRmyPDF** (que combina QPDF, Ghostscript, Tesseract y codificadores como `jbig2enc`) pueden optimizar escaneos masivos reduciendo su peso drásticamente a la vez que añaden una capa de texto buscable.

:::warning
En modo JBIG2 *con pérdida* (*lossy*), algoritmos demasiado agresivos de sustitución de símbolos han sido documentados en el pasado por confundir dígitos visualmente parecidos (como un `6` por un `8`) en escaneos de baja calidad. Para documentos financieros, legales o médicos, utiliza siempre **JBIG2 sin pérdida (*lossless*)** o escala de grises moderada a 200–300 DPI.
:::

## Cuándo NO es posible reducir mucho un PDF sin perder calidad

Conviene tener expectativas realistas frente a los límites físicos de la teoría de la información. Existen tres situaciones en las que ninguna herramienta —ni gratuita, ni de pago, ni basada en inteligencia artificial— logrará una reducción milagrosa sin degradar el documento:

1. **El PDF ya está optimizado:** si un archivo fue exportado desde LibreOffice o LaTeX con imágenes JPEG al 80 % a 150 DPI, fuentes en subconjunto y flujos FlateDecode ya comprimidos, intentar recomprimirlo apenas rascará un 2 % o incluso podría **aumentar su tamaño** al re-codificar datos ya comprimidos.
2. **Documentos compuestos exclusivamente por fotografías de alta densidad en color:** un portafolio fotográfico de 40 páginas a 300 DPI tiene una entropía muy alta. Si necesitas conservar la resolución de impresión y el detalle cromático, el peso no bajará a 2 MB por arte de magia; la única vía es reducir resolución (DPI), aumentar compresión con pérdida o dividir el documento en entregas separadas.
3. **Procesamiento en navegador con archivos muy grandes:** aunque existen utilidades client-side que intentan comprimir PDFs en WebAssembly, recomprimir flujos pesados y decodificar decenas de imágenes de alta resolución consume mucha memoria RAM. Como analizamos en [procesar PDF, imágenes y videos directamente desde el navegador](/posts/procesar-pdf-imagenes-videos-navegador-limites/), los PDFs de más de 50–100 MB se comprimen con mucha mayor fiabilidad y rapidez usando herramientas nativas como Ghostscript, QPDF o PDF24 Creator.

## Checklist rápido antes de entregar el PDF comprimido

Antes de enviar el archivo reducido por correo o subirlo a una plataforma, realiza una comprobación de 30 segundos:

- Abre el PDF resultante y haz zoom al **150 %–200 %** sobre la página más densa (tablas con números pequeños, notas al pie o firmas escaneadas).
- Comprueba que el **texto sigue siendo seleccionable y buscable** (`Ctrl + F`) si el original lo era.
- Verifica que los **enlaces internos, marcadores e hipervínculos** sigan funcionando (algunos perfiles muy agresivos o impresoras virtuales PDF eliminan la capa de enlaces).
- Conserva siempre el archivo original sin comprimir como copia maestra si el documento puede requerir impresión profesional o edición futura.
