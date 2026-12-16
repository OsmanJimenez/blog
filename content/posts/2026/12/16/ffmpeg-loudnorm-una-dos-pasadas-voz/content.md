Para que una voz no quede notablemente más baja al pasar de un vídeo al siguiente, no basta con llevar el pico al mismo valor. Un golpe corto puede dominar el medidor de picos aunque casi toda la narración esté baja. Con FFmpeg, una forma de resolverlo es medir el archivo de audio terminado con `loudnorm`, renderizar con un objetivo explícito y volver a medir el archivo que vas a entregar. Dos pasadas te permiten intentar una ganancia lineal y comprobar si se conservó; una sola es más sencilla cuando necesitas resolver un flujo rápido o no puedes releer la entrada.

El ejemplo usa una señal mono sintética de 16 segundos con armónicos, una envolvente y pausas. No es una voz humana; sirve para comprobar números y comportamiento con una entrada que cualquiera puede generar. Se ejecutó con FFmpeg 7.1.6 en WAV PCM. Los objetivos de −16 LUFS y −1,5 dBTP son decisiones del laboratorio, no requisitos de YouTube, TikTok ni recomendaciones universales para publicar.

## Qué indicador responde a cada problema

El campo `input_i` es la sonoridad integrada de toda la pieza, medida con ponderación y puertas de sonoridad según el procedimiento que implementa el filtro. No es el promedio aritmético de las muestras ni el promedio simple de los valores de cada tramo. Si quieres comparar clips ya editados, usa este dato junto con una escucha: una voz cercana y una música grave pueden arrojar resultados parecidos sin competir de igual manera con el resto de la mezcla.

`input_tp` es el pico verdadero, expresado en dBTP. Estima picos entre muestras y responde a otra pregunta: cuánto margen queda antes de alcanzar el límite de pico que escogiste. Un valor de pico no te dice si se entiende una palabra. `input_lra` describe el rango de sonoridad, en LU; no representa la diferencia entre la muestra más alta y la más baja. En un clip muy corto o uniforme, no lo tomaría como base suficiente para decidir una compresión. En este laboratorio aparece alrededor de medio LU porque la fuente se repite, no porque las voces deban ajustarse a ese rango.

Hay un cuarto dato que suele causar confusión: `input_thresh` es el umbral de la medición reportado por el filtro, no un umbral de compresor que hayas de elegir a oído. Se reutiliza al alimentar la segunda pasada. Los valores `output_*` que aparecen cuando mandas la salida a `null` describen lo que hizo el filtro en esa ejecución, pero no un archivo entregado: en esa primera pasada no se ha guardado ninguno.

## Un archivo pequeño para repetir el ejercicio

El comando crea un WAV mono a 48 kHz. La frecuencia principal y dos armónicos dan una forma más rica que una sola senoide. Cada ciclo alterna una parte activa con una pausa. La amplitud elegida deja margen suficiente para el primer objetivo; el tercer experimento, más abajo, reduce deliberadamente ese margen sin cambiar la fuente.

```bash
ffmpeg -hide_banner -f lavfi \
  -i 'aevalsrc=0.08*(sin(2*PI*180*t)+0.45*sin(2*PI*360*t)+0.2*sin(2*PI*720*t))*(0.40+0.60*abs(sin(2*PI*3.4*t)))*gt(mod(t\,2.7)\,0.52):s=48000:d=16' \
  voz-lab.wav
```

Si la fuente real cambia, los números que siguen no se pueden copiar. Mide la misma pista con el mismo recorte, selección de canales y filtros previos que llegarán a la segunda pasada. Lo más fácil para un lote pequeño es hacer primero la edición, fundidos y balance con música, exportar una mezcla PCM provisional y usarla como entrada fija para ambos pasos. Si normalizas la voz por separado y después agregas efectos, el resultado ya no tiene la sonoridad integrada de la voz aislada.

## Una pasada: renderizar sin valores previos

El primer camino aplica directamente `loudnorm` y guarda un WAV. Sirve para probar rápidamente un material sin gestionar el resultado de un análisis anterior. Elige explícitamente la frecuencia de salida: la [documentación del filtro](https://ffmpeg.org/ffmpeg-filters.html#loudnorm) explica que en modo dinámico el audio se sobremuestrea a 192 kHz para estimar el pico verdadero y recomienda fijar la frecuencia de salida con `-ar` o `aresample`.

```bash
ffmpeg -hide_banner -i voz-lab.wav \
  -af 'loudnorm=I=-16:LRA=7:TP=-1.5:print_format=json' \
  -ar 48000 -c:a pcm_s16le una.wav
```

En el registro, `normalization_type` fue `dynamic`. No deduzcas de ahí que «comprimió demasiado»: el modo y su efecto audible son cosas distintas. Si trabajas con vídeo en tiempo real o con una entrada que no puedes repetir, este camino evita almacenar una copia temporal. En un flujo por lotes deja constancia de cuándo lo escogiste y mide el resultado si vas a reutilizar el archivo. Tener menos pasos no debería significar renunciar a comprobar si eligió la pista correcta o si el archivo final conserva margen.

## Dos pasadas: medir y pedir ganancia lineal

Primero ejecuta el mismo filtro, con los mismos objetivos, pero sin crear un archivo. Conserva el bloque JSON completo. FFmpeg escribe ese informe en el registro, normalmente en la salida de error, no como un archivo JSON independiente.

```bash
ffmpeg -hide_banner -i voz-lab.wav \
  -af 'loudnorm=I=-16:LRA=7:TP=-1.5:print_format=json' \
  -f null - 2> medicion.log
```

Enunciado de otro modo: este proceso aplica el filtro mientras lee la entrada y descarta las muestras resultantes. El bloque que interesa reportó `input_i=-27.45`, `input_tp=-20.66`, `input_lra=0.50` e `input_thresh=-37.60`; `target_offset` fue `-0.16`. No sustituí ninguno por su par `output_*`. Para el segundo comando, los cuatro datos `input_*` se pasan a los cuatro `measured_*`, y `target_offset` va a `offset`. Una desviación negativa no se vuelve positiva por buscar un objetivo más alto: conserva el signo que devuelve la primera pasada.

```bash
ffmpeg -hide_banner -i voz-lab.wav \
  -af 'loudnorm=I=-16:LRA=7:TP=-1.5:measured_I=-27.45:measured_LRA=0.50:measured_TP=-20.66:measured_thresh=-37.60:offset=-0.16:linear=true:print_format=json' \
  -ar 48000 -c:a pcm_s16le dos.wav
```

Con este ajuste, el registro del filtro indicó `linear`. Pedir `linear=true` es una preferencia condicionada, no una orden infalible: la documentación explica que se necesitan las cuatro mediciones, que el LRA objetivo no puede ser inferior al medido y que la ganancia necesaria no puede llevar el pico por encima de TP. Si no se satisfacen las condiciones, vuelve al modo dinámico. La comparación que importa es entre el modo solicitado, el modo que de verdad ejecutó el filtro y el resultado que puedes medir después.

El número TP funciona como techo, no como una segunda cifra que la salida deba alcanzar. De hecho, en el resultado lineal el pico quedó muy por debajo de −1,5 dBTP: había margen y no era necesario gastarlo. Como estimación rápida, subir desde −27,45 hasta −16 requiere alrededor de 11,45 dB; sumarlos al pico inicial de −20,66 da aproximadamente −9,21 dBTP. Para pedir −7, harían falta unos 20,45 dB y el pico estimado sería −0,21 dBTP, por encima del techo. Eso ayuda a predecir que la opción lineal ya no es viable con ese material.

## Observa la diferencia en el archivo guardado

Para verificar, mide cada WAV de salida con el primer comando, cambiando únicamente el archivo de entrada, y lee los campos `input_i` e `input_tp`. Los campos `output_*` de esa lectura corresponderían a una hipotética tercera transformación, no al WAV que estás inspeccionando. Es fácil cruzarlos si se automatiza la extracción de informes sin conservar su origen.

| Render sobre la misma fuente | Modo registrado | Sonoridad medida en el WAV | Pico verdadero medido en el WAV |
| --- | --- | --- | --- |
| Una pasada, objetivo −16 | Dinámico | −15,84 LUFS | −8,35 dBTP |
| Dos pasadas, objetivo −16 | Lineal | −15,99 LUFS | −9,21 dBTP |
| Dos pasadas, objetivo de control −7 y techo −1,5 | Dinámico | −8,30 LUFS | −1,49 dBTP |

La tercera fila reutiliza las estadísticas iniciales de la misma fuente para un control de viabilidad y cambia el objetivo de salida a −7; no pretende ser un flujo normal ni reutilizar un ajuste de primera pasada como receta para otro objetivo. Aun pidiendo `linear=true`, se activó el modo dinámico, y el WAV quedó más bajo de lo pedido. El pico reestimado de −1,49 también ilustra que no conviene diseñar con cero tolerancia entre un valor reportado por el filtro y el medido en el archivo posterior. No medí recodificación AAC ni el audio servido por una plataforma.

## Lleva estas comprobaciones a una producción real

Si el archivo va dentro de un MP4, aplica la decisión al máster sonoro que realmente estás publicando; no al primer archivo que diga «voz» en el proyecto. Selecciona de forma explícita la pista, en especial si el contenedor conserva audios alternativos, una referencia o un micrófono de reserva. Con varias pistas, separa el análisis por pista o mezcla primero según el diseño del vídeo. Si después codificas a AAC, vuelve a analizar el archivo codificado: el render PCM no comprueba lo que pueden hacer el códec, la conversión de frecuencia ni la codificación posterior del servicio.

Documenta además si tu salida es realmente mono o si la tratas como mono reproducido por dos canales. FFmpeg ofrece `dual_mono` para compensar la medición en ese segundo caso. No lo activé en el laboratorio. No cambies la interpretación del canal entre medir, renderizar y comprobar porque convertirías las tres cifras en mediciones de configuraciones distintas. Si dudas, inspecciona la pista de salida y escucha en los dispositivos que más se parezcan a los de tu audiencia.

Para automatizar, guarda junto al resultado la versión de FFmpeg, la pista seleccionada, los objetivos, las mediciones, el modo aplicado y la comprobación final. No pases valores que no se hayan podido leer como si fueran cero. Una pista sin señal útil, mal seleccionada o recortada puede producir valores no finitos o un resultado impracticable; en ese caso detén el lote y revisa el material. Si el lote exige conservar la dinámica y el modo vuelve a dinámico, conviene señalarlo como excepción. Comprueba que no estás sobrescribiendo el original y guarda una muestra sin procesar para comparar a volumen parecido. Un resultado ligeramente más alto puede parecer mejor simplemente por la diferencia de volumen.

Cuando el problema es un grito aislado o una frase tapada por música, primero ajustaría la mezcla. Una ganancia lineal conserva proporciones: también levanta la respiración, la música o el ruido que ya estaba. Un compresor o automatización de ganancia por fragmento puede cambiar esas relaciones; obliga a escuchar y añade una decisión de mezcla, pero es más directo que exigir al normalizador que «entienda» dónde está la voz. Si la narración solo necesita una subida uniforme y existe margen de pico, las dos pasadas son una forma comprobable de hacerlo. Si solo puedes leer el audio una vez, usa la vía dinámica y acepta sus límites en vez de copiar mediciones de otro clip.

## Elige una tolerancia y separa las excepciones

Una comprobación de lote suele resultar más útil si compara contra un intervalo decidido de antemano, no contra el decimal exacto del objetivo. Fija por separado la tolerancia de sonoridad y el margen de pico que necesitas downstream. Si una pieza supera tu tolerancia integrada pero conserva margen, mira primero que análisis y render hayan usado el mismo material. Si el problema es el pico, verifica qué etapa lo introdujo: compara PCM y entrega codificada y revisa cuándo ocurrieron el remuestreo y la codificación. No vuelvas a normalizar ciegamente hasta que el registro parezca coincidir.

Para decidir si el clip encaja con otros, alterna varios fragmentos del lote y anota qué cambió además de la sonoridad: distancia aparente del locutor, ruido de fondo, densidad musical o transiciones abruptas. Normalizar con un objetivo común ayuda a quitar una variable de esa comparación. No reemplaza la revisión de clips que empiezan con silencios largos o tienen un efecto breve mucho más fuerte que la narración. Conserva los casos que no pasan como ejemplos para ajustar la mezcla o la tolerancia, no como motivo para retocar automáticamente todos los demás.

## Fuentes

- [FFmpeg: filtro loudnorm](https://ffmpeg.org/ffmpeg-filters.html#loudnorm)
- [FFmpeg: fuentes de audio aevalsrc](https://ffmpeg.org/ffmpeg-filters.html#aevalsrc)
- [FFmpeg: opciones de audio y selección de flujos](https://ffmpeg.org/ffmpeg.html)
