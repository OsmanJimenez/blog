Para añadir subtítulos activables a un vídeo web sin recodificarlo, sirve un archivo WebVTT y decláralo con `<track>` dentro de `<video>`. El archivo de vídeo no cambia. La pista tiene su propia cronología y se puede cambiar de idioma o desactivar en un reproductor compatible. Esto funciona cuando controlas la página que reproduce el vídeo; no convierte por sí solo el archivo MP4 en un paquete con subtítulos para enviarlo a otra plataforma.

La diferencia se nota cuando haces una corrección de última hora. Si una palabra cambió, editar el VTT basta para tu reproductor web. Si incrustaste texto permanente en los píxeles, hay que regenerar el vídeo para corregirlo. Si el destino exige recibir subtítulos internos o un archivo de acompañamiento en otro formato, necesitarás adaptar la entrega sin prometer que todos los reproductores tratan igual los tres caminos.

## Qué pista necesita el público

Para que el público comprenda un vídeo en su idioma cuando el audio no se oye, escribe `captions`: además del diálogo, incluye sonidos que cambian el significado, quién habla cuando no es evidente y avisos contextuales breves. Usa `subtitles` para una pista de traducción o para transcribir diálogo sin asumir esa función de accesibilidad completa. [La técnica H95 de W3C WAI](https://www.w3.org/WAI/WCAG22/Techniques/html/H95.html) muestra la relación entre captions y el elemento HTML. El atributo nombra el propósito; no hace que un texto incompleto se convierta en captions útiles.

Usa `srclang` para identificar el idioma de la pista y `label` para darle un nombre legible en el selector. Si hay dos variantes del mismo idioma para diferentes propósitos, distingue sus nombres. No añadas `default` a todas. Ese atributo propone una elección inicial, pero las preferencias del reproductor o del navegador también pueden intervenir. Una interfaz debería permitir cambiar de pista y apagarla sin perder el punto de reproducción.

```html
<video controls preload="metadata" width="640" height="360">
  <source src="./demo.webm" type="video/webm" />
  <track kind="captions" src="./video.vtt"
         srclang="es" label="Español" default />
</video>
```

```text title="video.vtt"
WEBVTT

00:00:00.000 --> 00:00:01.000
[Suena una campana]

00:00:01.400 --> 00:00:02.600
Lina: Ya podemos salir.
```

Este es un ejemplo sintético: no reproduce una conversación real y deja un hueco explícito entre las marcas 1,000 y 1,400 segundos. La primera línea identifica el formato y la línea en blanco separa los bloques. Los milisegundos usan punto y el fichero debe guardarse en UTF-8. Un SRT típico usa coma y no lleva la cabecera `WEBVTT`: cambiar la extensión no convierte la gramática. El [formato WebVTT del W3C](https://www.w3.org/TR/webvtt1/) documenta marcas, cues y sintaxis; no necesitas colocación manual de texto para reproducir este caso.

Para generar un vídeo de tres segundos como el del laboratorio, se puede usar una fuente de color de FFmpeg. El archivo no tiene sonido: el cue de campana solo es un dato sintético para comprobar el parser y la sincronización, no una recomendación de describir un sonido inexistente en contenidos reales.

```sh
ffmpeg -f lavfi -i 'color=c=blue:s=320x180:r=24:d=3' \
  -an -c:v libvpx-vp9 -pix_fmt yuv420p demo.webm
python -m http.server 8000
```

Guarda el HTML como `index.html` en la misma carpeta que los dos archivos. El servidor de desarrollo debe enviar el VTT con `Content-Type: text/vtt`; compruébalo en Network. Si el servidor genérico de tu plataforma no tiene asociado ese tipo, configúralo de forma explícita o usa uno de prueba que sí lo haga. No abras el documento con `file://` para concluir que la pista está rota: no reproduce la forma en que lo servirá el sitio.

## El orden de diagnóstico ahorra reexportaciones

En el laboratorio con FFmpeg 7.1.6 y Chromium 158.0.8127.0, un WebM de tres segundos cargó los dos cues. Durante la reproducción, Playwright observó el primer texto, un hueco sin cue y el segundo texto, y pudo deshabilitar la pista. El servidor de prueba envió MIME explícito. La prueba comprobó estado del navegador, no una evaluación visual ni reproducción en iOS.

1. **¿Se pidió la pista?** Un navegador puede esperar hasta seleccionarla. Actívala desde los controles y observa la petición de `video.vtt`, no solo el archivo de vídeo.
2. **¿Qué respondió el servidor?** Un HTTP 200 con una página HTML del fallback de la SPA sigue siendo una respuesta incorrecta. Abre la respuesta, revisa la cabecera `WEBVTT`, el MIME y si tu URL termina donde esperas. Si solo falla tras desplegar en un subdirectorio, comprueba cómo resolviste la ruta relativa.
3. **¿Se parsearon los cues?** Revisa el estado del elemento `track` o consulta `video.textTracks[0].cues` después de que cargue. Una lista vacía al inicio no prueba que todo el fichero sea inválido: la pista podría estar deshabilitada o seguir cargando.
4. **¿Hay un cue activo ahora?** Cambia el tiempo a un punto interior de un cue, no exactamente al límite, y espera a que termine la búsqueda. Un cuadro sin texto durante un hueco es correcto. Con modo `hidden`, se pueden procesar cues sin mostrarlos; para comprobar presentación, la pista debe estar en `showing`.
5. **¿Se ve y se entiende en el reproductor real?** Abre controles de teclado, visualiza el vídeo reducido y en pantalla completa, revisa que una banda de subtítulos no tape la información que se anuncia en voz. Una extracción de cues no certifica que el subtítulo sea legible.

El [estándar HTML para el elemento track](https://html.spec.whatwg.org/multipage/media.html#the-track-element) explica la carga y la asociación al elemento multimedia. Si vídeo, página y VTT viven en orígenes distintos, revisa CORS y la configuración `crossorigin` del vídeo antes de cambiar el formato: activar un modo CORS del elemento puede afectar también las solicitudes del propio vídeo. Valida los encabezados en ambos recursos. Para un proyecto pequeño preferiría servir página y pistas desde el mismo origen: menos configuraciones cruzadas y más fácil probar la ruta final.

Si el navegador interpreta correctamente el VTT pero no logra saltar a otro punto del vídeo en un fixture, verifica el rango buscable del medio. La posibilidad de leer los cues y la de cambiar `currentTime` dependen de archivos distintos. Comprueba si el servidor responde a peticiones Range de forma apropiada, o deja que la reproducción natural atraviese la marca para aislar la pista. Esto evita culpar al subtítulo por un servidor de vídeo de pruebas que no permite buscar. En producción revisa el CDN o el origen de vídeo si el fallo sigue ocurriendo con la pista apagada.

Para depurar un VTT generado por un exportador, guarda un caso mínimo versionado con dos entradas y un hueco. Comprueba primero que llega con la cabecera adecuada y que el navegador lo parsea. Añade casos con una tilde, un signo de apertura, más de una línea y una voz que cambia. No supongas que todos los subtítulos del editor llevan la misma puntuación o caben como la muestra de dos palabras. Si enlazas texto de un editor al formato final, conserva las marcas numéricas fuera del texto visible y serialízalas después de decidir cómo redondear. Evita producir marcas negativas o un final anterior al inicio al recortar archivos.

Una prueba basada en `activeCues` no necesita tener en cuenta píxeles, fuente o controles nativos. Esa es su ventaja y también su límite. Usa un recorrido separado para verificar contraste, volumen de texto y colocación en los dispositivos donde lo publicas. Cuando haya un elemento incrustado que cambie la interfaz del reproductor, prueba también en ese contexto: las opciones visibles y el comportamiento de pantalla completa pueden diferir del elemento de vídeo suelto.

Si los subtítulos están desfasados tras una edición, anota si la diferencia es constante o crece. Un corte inicial puede producir un desplazamiento fijo; un montaje con tramos retirados requiere volver a mapear marcas dentro de cada tramo. Un texto correcto con marcas de la versión anterior no se arregla con `default` ni cambiando CDN. Comprueba un cue al inicio, uno en el medio y uno cerca del final antes de corregir todo el archivo de la misma forma.

## Qué conviene entregar cuando la web no es el único destino

Un VTT externo es lo más flexible para una página que controlas: es pequeño, puedes añadir idiomas y el lector puede apagarlo. El coste es que la pista se puede perder si solo descargan el vídeo o un empaquetador no copia los archivos. Si permites descargar contenidos para verlos después, entrega también la pista con una relación intacta entre ambas versiones o documenta que la descarga no la incluye.

Una pista en el contenedor conserva el vídeo y el texto en una entrega, pero la compatibilidad depende de los códecs, el contenedor y el reproductor. Remultiplexar sin recodificar vídeo puede ser posible para algunas combinaciones; no debería asumirse que la pista resultante se verá automáticamente en un reproductor web. La [guía de Ritvena sobre conservar la pista de vídeo al añadir audio](/posts/anadir-musica-mp4-sin-recodificar-video-ritvena/) muestra cómo distinguir copiar un stream de transformar un contenedor. Los resultados de aquella prueba de audio no demuestran soporte para subtítulos: comprueba la combinación de tu destino.

Los subtítulos quemados en imagen son más difíciles de corregir, pero pueden ser la única opción si la plataforma de destino no admite pistas que el usuario pueda activar. Al dibujarlos permanentemente hay que generar una nueva imagen de cada fotograma afectado, y el público no puede cambiar ni el idioma ni el tamaño con los controles. La transcripción separada ayuda a quien necesita buscar o leer a su ritmo, pero no sustituye los cues sincronizados para seguir la acción visual. Puedes entregar ambas si cumplen propósitos distintos.

La presentación también forma parte del mantenimiento. Aplica estilos a las pistas con prudencia y verifica el contraste sobre el fotograma más claro y el más oscuro: una muestra sobre fondo azul uniforme no revela dónde deja de leerse. Prueba que los controles permiten escoger pista con teclado y que no aparece más texto del que se puede leer en el tiempo disponible. Si el editor necesita exportar captions y una traducción, guarda un identificador de revisión del montaje en ambos archivos o en su manifiesto. Después de un recorte es fácil sincronizar solo el idioma principal y subir accidentalmente un VTT antiguo para el segundo. Distinguir los dos desde la generación vale más que corregir nombres cuando ya llegaron quejas.

Haz que tu revisión editorial reproduzca el artefacto final: selecciona la pista, comprueba sonidos y voces en tres puntos, apágala y revisa que sigue siendo la misma versión de vídeo. Registra el archivo de origen utilizado para sincronizar, sobre todo si tienes varias resoluciones o montajes. Si al corregir un nombre puedes publicar solo un VTT actualizado sin tocar los binarios, la separación cumplió su función.
