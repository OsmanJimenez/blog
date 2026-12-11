Quieres poner música debajo de una narración grabada en MP4. No necesitas cambiar resolución, encuadre ni velocidad. Entonces, ¿por qué volver a comprimir cada fotograma? [Ritvena](https://osmanjimenez.github.io/Ritvena/#/music), el editor local de Osman Jimenez, ofrece una alternativa: si el formato de salida y la configuración lo permiten, conserva los paquetes de vídeo y codifica únicamente la nueva mezcla de sonido. El MP4 resultante es un archivo distinto; la imagen no pasa por otra generación de compresión.

La distinción importa porque copiar, mezclar y recodificar no son la misma operación. Aquí seguimos el código público de Ritvena en la revisión [64d7558](https://github.com/OsmanJimenez/Ritvena/tree/64d75586728d9f322798ec90265da4d07330922f) y proponemos un ejercicio para comprobar el resultado con tu propio material o con archivos sintéticos. El ejercicio no es un benchmark ni una afirmación de compatibilidad con todos los navegadores.

## Dos controles que no deben ser uno

Imagina un vídeo de 12 segundos con voz y una canción cuyo motivo principal empieza en el segundo 5. Quieres que ese motivo entre cuando aparece el producto, en el segundo 3 del vídeo. Eso requiere escribir dos valores distintos: **Inicio en el vídeo** = 00:03 e **Inicio dentro de la canción** = 00:05. Si intercambias los valores, el motivo no llega cuando lo necesitas: se toma otra parte de la canción y se coloca en otro punto del clip.

El [componente de música](https://github.com/OsmanJimenez/Ritvena/blob/64d75586728d9f322798ec90265da4d07330922f/src/app/features/music/music.component.ts#L147-L177) explica esa diferencia junto a cada campo y la mantiene al [enviar los parámetros al motor](https://github.com/OsmanJimenez/Ritvena/blob/64d75586728d9f322798ec90265da4d07330922f/src/app/features/music/music.component.ts#L435-L470). El mismo formulario permite mezclar con el audio original o reemplazarlo. Para una voz, la primera opción tiene sentido: por ejemplo, dejar la voz al 70 %, la música al 20 % y aplicarle fundidos de un segundo. Esas cifras son puntos de partida, no una medida de sonoridad ni una garantía contra saturación. Si grabaste una voz muy baja, dos porcentajes distintos no garantizan que la voz se entienda.

Prueba también el modo reemplazo con el mismo clip. Antes de 00:03 deberías oír silencio; con mezcla, la voz puede sonar desde 00:00. Esa comparación detecta un error que mirar el tamaño del archivo no revelaría: conservar la imagen no dice nada sobre qué pistas acabaron audibles.

## El plan se decide antes de codificar

Un MP4 es un contenedor: guarda pistas, tiempos y metadatos. H.264, por ejemplo, es un códec de vídeo. Al cambiar el sonido se puede escribir un contenedor nuevo con los paquetes comprimidos del vídeo existente y una pista de audio recién codificada. El reproductor sigue decodificando la imagen al reproducir el resultado, pero el exportador no necesita reconstruir y volver a comprimir cada fotograma para producirlo.

El [planificador de Ritvena](https://github.com/OsmanJimenez/Ritvena/blob/64d75586728d9f322798ec90265da4d07330922f/src/app/domain/export/export-planner.ts#L119-L162) convierte esa idea en condiciones verificables. Decide por separado qué hace con el vídeo y qué hace con el audio. Para música, el audio siempre va por mezcla y codificación; el vídeo solo va por copia si se conservan resolución y FPS, el códec encaja con el contenedor efectivo y el perfil no pide alta calidad ni máxima compatibilidad sobre un original con frecuencia de fotogramas variable (VFR). El formato efectivo se calcula según las capacidades detectadas, no se deduce del nombre del archivo de entrada.

| Petición de exportación | Decisión en el planificador |
| --- | --- |
| H.264 a MP4, resolución y FPS originales, perfil Conservar original | Copiar vídeo y codificar la mezcla. |
| H.264 a WebM, si WebM es el formato efectivo | Elegir un códec de vídeo que admita el contenedor y recodificar. |
| Clip VFR con Máxima compatibilidad | Recodificar con objetivo de fotogramas constantes; no copiar la cadencia variable. |
| Cambiar resolución, cambiar FPS o elegir Alta calidad | Recodificar el vídeo conforme al plan. |

Estas son decisiones del código, no promesas de que cualquier archivo se abrirá o exportará. Que el [planificador admita un códec en un contenedor](https://github.com/OsmanJimenez/Ritvena/blob/64d75586728d9f322798ec90265da4d07330922f/src/app/domain/export/export-planner.ts#L294-L309) no confirma que el editor al que vas a importar ese archivo lo acepte. Si estás preparando material para otro editor y ese paso falla, compara primero con un archivo que sí importe; hay una [guía de diagnóstico de MP4 y cadencia en este blog](/posts/video-mp4-se-traba-al-importar/).

## Cómo sale una pista nueva sin tocar los fotogramas

Primero, el [motor de audio](https://github.com/OsmanJimenez/Ritvena/blob/64d75586728d9f322798ec90265da4d07330922f/src/app/engines/audio/audio-mixer.engine.ts#L29-L125) construye una mezcla estéreo a 48 kHz con `OfflineAudioContext`. En modo mezcla, intenta decodificar el audio de origen y añade un nodo de ganancia. Después decodifica la canción, limita el punto de entrada a la duración disponible y programa su fragmento en el tiempo del vídeo. Si activas la repetición, comienza por el fragmento seleccionado y programa las repeticiones posteriores desde el inicio de la canción. Los fundidos son cambios de ganancia en el tiempo del audio, no modificaciones de la pista visual. El contexto renderiza un `AudioBuffer` sin tener que reproducir la pieza en tiempo real; «offline» en el nombre de esta API describe ese modo de renderizado, no el estado de la conexión.

Después, el [motor de exportación](https://github.com/OsmanJimenez/Ritvena/blob/64d75586728d9f322798ec90265da4d07330922f/src/app/engines/video/mediabunny.engine.ts#L661-L756) abre el vídeo como un `BlobSource` y configura una conversión componible de Mediabunny. Para la copia, pasa la opción de copia y no solicita transformaciones de vídeo; cuando hay que recodificar, [sí construye opciones de codificación](https://github.com/OsmanJimenez/Ritvena/blob/64d75586728d9f322798ec90265da4d07330922f/src/app/engines/video/mediabunny.engine.ts#L1377-L1394). En los dos casos descarta la pista de audio original de esa conversión. No se pierde la voz por ese descarte si ya se incorporó a la mezcla: se evita escribir la pista original por separado junto a la mezcla. La pista final se alimenta con un `AudioBufferSource`. Ambas se integran en la misma salida antes de finalizarla. La [documentación de Mediabunny](https://mediabunny.dev/guide/converting-media-files) explica cómo combinar la conversión con pistas propias, y [Web Audio](https://www.w3.org/TR/webaudio/#OfflineAudioContext) define el contexto de renderizado.

Hay una diferencia práctica entre los dos decodificadores de entrada: si el navegador no decodifica el archivo de música, la exportación muestra un error; si no decodifica el audio original en modo mezcla, el mezclador puede seguir con solo la canción. Por eso conviene escuchar un tramo donde deba oírse la voz antes de dar por buena la entrega. Al finalizar, el motor comprueba que haya vídeo, audio y una duración esperada; esa verificación no sustituye la escucha ni compara los paquetes del original con los de salida.

## Compruébalo con un archivo que puedas repetir

Puedes usar un clip y música propios. Si quieres una entrada controlada, estos comandos generan 12 segundos de patrón visual y dos tonos de prueba. Necesitas una instalación de FFmpeg con `libx264`. El patrón visual hace que haya distintos fotogramas; el tono grave representa el audio original y el agudo, la música. Nada de esto requiere material de terceros.

```bash
ffmpeg -f lavfi -i "testsrc2=size=640x360:rate=30" \
  -f lavfi -i "sine=frequency=440:sample_rate=48000" \
  -t 12 -c:v libx264 -pix_fmt yuv420p -c:a aac base.mp4

ffmpeg -f lavfi -i "sine=frequency=880:sample_rate=48000" \
  -t 15 -c:a pcm_s16le musica.wav
```

1. Abre [Agregar música en Ritvena](https://osmanjimenez.github.io/Ritvena/#/music), selecciona ambos archivos y usa los inicios 00:03 y 00:05. Los tonos sirven para comprobar la entrada y la mezcla, pero como la pista sintética suena igual de principio a fin no sirven para distinguir el desplazamiento dentro de la canción. Para verificar ese segundo control, graba dos sonidos claramente distintos antes y después del segundo 5.
2. Exporta como MP4 con **Conservar original** y con resolución y FPS originales. Guarda el resultado como `resultado.mp4`. Comprueba que el resultado dure aproximadamente 12 segundos y que aparezca el tono agudo cerca de 00:03, contando el fundido.
3. Compara los paquetes de vídeo, no el hash de todo el MP4:

```bash
for archivo in base resultado; do
  ffprobe -v error -select_streams v:0 -show_packets \
    -show_entries packet=data_hash -show_data_hash sha256 \
    -of csv=p=0 "$archivo.mp4" > "$archivo.video.sha256"
done

diff -u base.video.sha256 resultado.video.sha256
```

Sin diferencias en esas listas y con paquetes presentes en ambas, tienes evidencia de que los datos comprimidos comparados coinciden en orden. No demuestra que los tiempos, la rotación u otros metadatos sean idénticos: si alguno importa en tu flujo, inspecciónalo por separado. Que cambie solo el hash del archivo completo es normal, ya que has sustituido una pista y vuelto a empaquetar el contenedor. Si las listas de paquetes difieren, revisa primero el plan y la configuración; un cambio de representación de paquetes al volver a empaquetar también puede afectar la comparación, así que la diferencia por sí sola no distingue todos los casos. Consulta las opciones en la [documentación de FFprobe](https://ffmpeg.org/ffprobe.html).

Como control, repite la prueba pidiendo 720p en lugar de resolución original. El plan ya no debe copiar la pista. Comprueba la resolución efectiva de salida con FFprobe y vuelve a comparar los paquetes. La utilidad del control es detectar un procedimiento de verificación que diera por buena cualquier salida, no medir cuánto tarda el navegador.

**Qué se comprobó.** Validamos el método de comparación con el patrón sintético anterior en FFmpeg, fuera de Ritvena. Los 360 hashes de vídeo coincidieron al copiar la pista (`-c:v copy`) y la lista cambió al reescalar a 720p y recodificar. Eso comprueba que el procedimiento distingue esos dos casos de control; la exportación desde la demo de Ritvena queda como el paso reproducible de arriba.

## Local no significa memoria ilimitada

La ruta de copia evita el trabajo de recodificar la imagen, pero todavía lee el vídeo, decodifica el audio y construye un archivo nuevo. Esta implementación renderiza la mezcla como un búfer de audio en memoria y usa `BufferTarget` para el resultado. Solo el PCM estéreo de una mezcla de una hora a 48 kHz y cuatro bytes por muestra ocupa unos **1,38 GB decimales**, antes de contar los archivos de entrada, otras copias o el MP4 final. Es una estimación aritmética del búfer, no una medición del pico de memoria ni un límite universal.

Si estás editando un clip corto y no quieres recomprimir la imagen, empieza por el plan de copia. Si el destino exige cambiar códec, tamaño o cadencia, elige la recodificación con intención y prueba el archivo en ese destino. Si trabajas con grabaciones largas o necesitas normalización y detección de picos, considera un flujo nativo o una implementación por bloques que no retenga la mezcla y la salida completas. La decisión útil que deja Ritvena no es que todo deba hacerse en el navegador: es tratar **qué cambia en cada pista** como una decisión explícita antes de exportar.
