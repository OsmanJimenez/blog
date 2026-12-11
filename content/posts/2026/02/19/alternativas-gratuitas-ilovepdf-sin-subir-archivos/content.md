Si necesitas unir, dividir, rotar, firmar o comprimir documentos PDF sin enviar contratos, nóminas, historiales médicos o estados de cuenta a servidores de terceros, las mejores alternativas gratuitas a iLovePDF que operan 100 % en local son **PDF24 Creator** (escritorio en Windows), **Stirling-PDF** (aplicación web autoalojada en Docker o máquina local), **BentoPDF** (procesamiento en el navegador mediante WebAssembly y JavaScript), **PDF Arranger** (reorganización visual ligera y open source), **PDFgear** (editor de escritorio gratuito para uso sin conexión) y la dupla de línea de comandos **QPDF + Ghostscript** para automatización y precisión estructural.

El atractivo de servicios en la nube como iLovePDF radica en la inmediatez: abres una pestaña, arrastras un archivo y obtienes el resultado en segundos. Sin embargo, ese flujo implica transferir el documento completo a infraestructura remota. Aunque la mayoría de las plataformas comerciales declaran cifrar el tránsito mediante TLS y eliminar los archivos tras unas horas, la privacidad verificable desaparece en el momento en que el archivo abandona tu dispositivo. Para organizaciones sujetas a políticas de cumplimiento, profesionales independientes que manejan información confidencial o usuarios que simplemente prefieren no ceder el control de sus archivos, el procesamiento local dejó de ser un sacrificio en comodidad.

## Por qué el modelo de procesamiento importa más que la interfaz

Al evaluar alternativas a iLovePDF, el criterio decisivo no es solo cuántas herramientas aparecen en el menú principal, sino **dónde ocurren la lectura, transformación y escritura del archivo**. Existen cuatro arquitecturas locales bien diferenciadas, cada una con compromisos claros en rendimiento, privacidad verificable e instalación:

1. **Aplicaciones de escritorio nativas:** se instalan en el sistema operativo y acceden directamente al sistema de archivos, la memoria RAM y todos los núcleos de CPU. No sufren las restricciones de memoria del navegador y manejan archivos de cientos de megabytes sin fricción.
2. **Herramientas web client-side (WebAssembly / JavaScript):** se abren en una pestaña del navegador como cualquier sitio web, pero descargan la lógica compilada al cliente y procesan el PDF en la memoria local del navegador. Como se analiza en detalle en nuestra investigación sobre [procesar PDF, imágenes y videos directamente desde el navegador](/posts/procesar-pdf-imagenes-videos-navegador-limites/), este enfoque elimina la instalación, aunque impone límites en archivos muy pesados o flujos con OCR complejo.
3. **Suites web autoalojadas (Docker / binario local):** ofrecen una interfaz web idéntica a la de un SaaS, pero el servidor corre en `localhost` o en la red interna de tu oficina. Combinan la comodidad de un navegador con la potencia de motores nativos en segundo plano (LibreOffice, Tesseract, Ghostscript, QPDF).
4. **Utilidades de línea de comandos (CLI):** carecen de interfaz gráfica, pero ofrecen reproducibilidad absoluta, procesamiento por lotes sobre miles de documentos y auditoría exacta de cada parámetro aplicado.

:::note
Ninguna herramienta web client-side ni ninguna aplicación de escritorio "gratuita" garantiza privacidad solo por su discurso comercial. La forma más directa de comprobar que un flujo realmente no sube archivos es abrir el panel de Red (*Network*) en las herramientas de desarrollador del navegador —o desconectar temporalmente el Wi-Fi— y ejecutar la operación completa.
:::

## Matriz comparativa de capacidades y privacidad

La siguiente tabla resume las diferencias prácticas entre las principales alternativas locales gratuitas, separando modelo de licencia, plataforma, arquitectura de ejecución y casos donde destacan.

| Herramienta | Arquitectura | Licencia / Modelo | Plataformas | ¿Requiere Internet? | Fortalezas principales | Limitación clave |
| --- | --- | --- | --- | --- | --- | --- |
| **Stirling-PDF** | Web autoalojada (Docker / local) | Open source (modelo híbrido con extras empresariales) | Linux, Windows, macOS (vía Docker o binario) | No (tras instalar) | Más de 50 herramientas, OCR, redacción, API REST y flujos encadenados | Requiere levantar un contenedor o servicio local |
| **PDF24 Creator** | Escritorio nativo | Freeware propietario (100 % gratuito) | Windows | No | Interfaz tipo caja de herramientas igual a iLovePDF, impresora PDF virtual, muy liviano | Solo disponible para Windows; código cerrado |
| **BentoPDF** | Navegador (WebAssembly / JS) o Docker | Open source | Cualquier navegador moderno | Solo para cargar la app (offline en PWA/Docker) | Cero instalación, interfaz moderna, procesamiento 100 % en el navegador | Limitado por la RAM de la pestaña en PDFs masivos |
| **PDF Arranger** | Escritorio nativo (Python + GTK) | Open source (GPLv3) | Windows, Linux, BSD | No | Extremadamente rápido para reordenar, rotar, recortar y unir páginas | No edita texto ni comprime imágenes agresivamente |
| **PDFgear** | Escritorio nativo | Freeware propietario (gratuito sin marca de agua) | Windows, macOS, iOS, Android | No para tareas locales | Editor visual completo de texto, anotaciones y formularios sin suscripción | Código cerrado; sus funciones de IA requieren nube |
| **QPDF + Ghostscript** | CLI nativa | Open source (Apache 2.0 / AGPL) | Windows, Linux, macOS | No | Control total sobre compresión, cifrado, desencriptado y lotes masivos | Curva de aprendizaje técnica en terminal |

## Análisis detallado de cada alternativa

### 1. Stirling-PDF: el reemplazo más completo para equipos y usuarios avanzados

**Stirling-PDF** nació precisamente como la respuesta autoalojada a iLovePDF. En lugar de depender de una nube pública, despliegas una interfaz web moderna en tu propio equipo o servidor doméstico mediante Docker. Bajo el capó orquesta herramientas consolidadas del ecosistema open source —como PDFBox, LibreOffice, Tesseract OCR y QPDF— y las expone en un tablero con más de cincuenta operaciones: unir, dividir, reorganizar, convertir desde y hacia formatos de Office, aplicar OCR a documentos escaneados, firmar digitalmente, censurar texto de forma permanente (*redaction*) y encadenar múltiples pasos en pipelines reutilizables.

Su mayor ventaja frente a soluciones de navegador puro es que no choca contra los topes de memoria de WebAssembly y puede aprovechar motores pesados como LibreOffice para conversiones fieles de `.docx` o `.xlsx` a PDF. Además, incluye una API documentada que permite automatizar tareas desde scripts internos.

Levantar una instancia estrictamente local que solo escuche en tu máquina toma un único comando con Docker:

```bash
docker run -d \
  --name stirling-pdf \
  -p 127.0.0.1:8080:8080 \
  -e DOCKER_ENABLE_SECURITY=false \
  stirlingtools/stirling-pdf:latest
```

Al vincular el puerto exclusivamente a `127.0.0.1:8080`, te aseguras de que el servicio sea accesible solo desde tu equipo y no quede expuesto a la red local.

### 2. PDF24 Creator: la opción más directa y sin fricción en Windows

Para quien trabaja en Windows y no quiere saber nada de contenedores ni terminal, **PDF24 Creator** es probablemente la transición más cómoda desde iLovePDF. Su pantalla de inicio replica la cuadrícula de iconos a la que están acostumbrados los usuarios de herramientas en línea: unir, dividir, comprimir, convertir imágenes a PDF, extraer páginas, añadir marcas de agua, proteger con contraseña y firmar.

A diferencia de la versión web de PDF24 (que sí procesa en sus servidores alemanes), **PDF24 Creator se ejecuta por completo en tu equipo sin conexión a Internet**. Incluye además una impresora virtual que convierte cualquier documento imprimible a PDF y una herramienta de compresión con previsualización del tamaño resultante. Su único punto en contra desde una perspectiva estrictamente auditable es que es software propietario gratuito (no open source) y no cuenta con versión nativa para macOS ni Linux.

### 3. BentoPDF: experiencia web inmediata con procesamiento client-side

Cuando trabajas desde un equipo corporativo donde no tienes permisos de administrador para instalar programas ni ejecutar Docker, las aplicaciones web que operan completamente en el cliente son la salida más práctica. **BentoPDF** pertenece a esta nueva generación de utilidades que siguen el principio de [aplicaciones web útiles sin backend ni base de datos](/posts/aplicaciones-web-utiles-sin-backend-ni-base-de-datos/): el navegador descarga el código estático y ejecuta las operaciones sobre los bytes del archivo directamente en tu memoria local.

Permite fusionar, dividir, rotar, reordenar, comprimir y convertir páginas sin que exista una petición `POST` enviando el documento a un servidor externo. Además, al ser de código abierto y poder autoalojarse si lo deseas, elimina la caja negra habitual de las páginas "100 % privadas" que en realidad ocultan un backend detrás de un discurso de marketing.

:::warning
Incluso con herramientas client-side bien construidas, ten presente el techo del navegador: manipular un PDF escaneado de 250 MB con cientos de páginas en alta resolución puede saturar la memoria asignada a la pestaña y provocar un cierre inesperado. Para archivos voluminosos, pasa siempre a una herramienta nativa o autoalojada.
:::

### 4. PDF Arranger: precisión quirúrgica para manipular páginas

Muchas veces no necesitas una suite monstruosa con cincuenta botones, sino una tarea muy concreta: abrir tres PDFs distintos, eliminar páginas en blanco, girar un anexo escaneado al revés, reordenar las hojas y guardar el documento limpio. En ese terreno, **PDF Arranger** es imbatible.

Desarrollado en Python con interfaz GTK y apoyado en la librería `pikepdf` (basada en QPDF), muestra todas las páginas como miniaturas en una cuadrícula fluida. Puedes arrastrar páginas entre ventanas, recortar márgenes, duplicar hojas y exportar el resultado en una fracción de segundo sin recomprimir innecesariamente las imágenes originales. Es software libre bajo licencia GPLv3, consume muy poca RAM y funciona sin problemas tanto en Windows como en Linux.

### 5. PDFgear: cuando necesitas editar texto real dentro del PDF

Un punto débil clásico de las alternativas gratuitas a iLovePDF es la **edición directa de texto existente** dentro de un documento PDF ya maquetado. Stirling-PDF y PDF Arranger se centran en manipulación estructural y conversión, no en reescribir párrafos como si fuera un procesador de textos.

**PDFgear** cubre exactamente ese hueco en escritorio (Windows y macOS) y dispositivos móviles sin cobrar suscripción ni estampar marcas de agua al guardar. Sus funciones principales —lectura, anotación, rellenado de formularios, edición de bloques de texto, inserción de imágenes, unión y división— operan de forma local y sin conexión.

Sin embargo, conviene trazar una línea clara respecto a la privacidad: PDFgear es software propietario y también ofrece un asistente conversacional con inteligencia artificial y ciertas conversiones avanzadas que sí dependen de conexión a Internet. Si vas a editar contratos confidenciales o documentación sensible, la buena práctica es utilizar únicamente sus herramientas locales y evitar activar las funciones de IA en la nube (o bloquear el acceso de red de la aplicación desde el firewall del sistema operativo).

### 6. QPDF y Ghostscript: control absoluto para lotes y automatización

Si tu trabajo implica procesar decenas o cientos de PDFs de forma repetitiva —por ejemplo, quitar contraseñas conocidas de facturas mensuales, unir reportes generados automáticamente o reducir el tamaño de expedientes antes de archivarlos—, ninguna interfaz gráfica compite con **QPDF** y **Ghostscript**.

- **QPDF** realiza transformaciones estructurales sin pérdida: fusionar documentos, extraer rangos de páginas, rotar hojas, linealizar para visualización web rápida y recomprimir flujos internos.
- **Ghostscript** interpreta el contenido del PDF y permite remuestrear imágenes y reconstruir el documento según perfiles de calidad, tema que abordamos paso a paso en nuestra guía sobre [cómo comprimir un PDF sin perder demasiada calidad](/posts/comprimir-pdf-sin-perder-calidad/).

Por ejemplo, para unir dos documentos tomando solo las páginas 1 a 5 del primero y el segundo completo con QPDF en Windows PowerShell o Bash:

```bash
qpdf --empty --pages contrato.pdf 1-5 anexos.pdf 1-z -- expediente-final.pdf
```

No hay límite de tamaño de archivo, no hay colas de espera y el mismo comando produce un resultado idéntico hoy y dentro de cinco años.

## Cómo verificar que una herramienta realmente no sube tus archivos

Confiar en un sello de "Privacidad garantizada" en una página web es insuficiente. Si adoptas una alternativa basada en navegador como BentoPDF o cualquier utilidad web que afirme trabajar en local, dedica dos minutos a auditarla una sola vez:

1. Abre la herramienta en tu navegador y pulsa `F12` para desplegar las herramientas de desarrollador.
2. Ve a la pestaña **Red (*Network*)** y limpia el registro actual.
3. Activa el filtro de peticiones `Fetch/XHR` y, si quieres una prueba aún más contundente, activa el modo **Sin conexión (*Offline*)** dentro de la misma pestaña de Red una vez que la aplicación haya cargado por completo.
4. Carga un PDF de prueba y ejecuta la operación (unir, dividir o comprimir).

Si la herramienta genera el archivo descargable con la red desconectada y sin registrar subidas salientes de varios kilobytes o megabytes hacia dominios externos, el procesamiento es genuinamente local. Si falla al perder conexión o muestra peticiones `POST` con el tamaño del documento, el archivo está saliendo de tu equipo.

## Guía rápida de elección según tu escenario

No existe una única herramienta ganadora para todos los perfiles; elegir bien depende del sistema operativo, del tipo de tarea y del nivel de control técnico que tengas sobre tu máquina:

- **Uso diario en Windows sin complicaciones técnicas:** instala **PDF24 Creator**. Cubre prácticamente el mismo catálogo de funciones que iLovePDF con una curva de aprendizaje nula y cero tráfico hacia la nube.
- **Oficina, equipo pequeño o usuario técnico que busca todo en uno:** despliega **Stirling-PDF** en Docker. Te da OCR, conversiones de Office, redacción de datos sensibles y flujos automatizados bajo tu propio control.
- **Equipo corporativo bloqueado donde no puedes instalar software:** usa **BentoPDF** desde el navegador y verifica que opera en local para documentos pequeños y medianos.
- **Reordenar, rotar y recortar páginas a máxima velocidad (Windows o Linux):** instala **PDF Arranger**.
- **Editar texto e imágenes dentro de un PDF sin pagar Acrobat:** recurre a **PDFgear** en modo estrictamente offline (sin usar sus funciones de IA en la nube).
- **Procesamiento masivo por lotes o integración en scripts:** combina **QPDF** (estructura sin pérdida) y **Ghostscript** (remuestreo y compresión avanzada).

Abandonar los conversores PDF en la nube ya no implica volver a programas lentos ni pagar licencias anuales costosas. Entre el ecosistema open source local, las utilidades nativas gratuitas y WebAssembly en el navegador, hoy puedes cubrir prácticamente cualquier operación cotidiana sobre documentos PDF manteniendo cada byte bajo tu control.
