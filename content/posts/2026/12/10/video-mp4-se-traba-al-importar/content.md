Un MP4 puede reproducirse bien en la galería y congelarse al importarlo en un editor. La galería solo necesita mostrar el clip de principio a fin; la línea de tiempo también tiene que saltar entre fotogramas, generar miniaturas y sincronizar imagen y sonido. Compara el archivo problemático con uno que ya funcione en el mismo editor antes de recodificar todo.

## MP4 es el contenedor, no el códec

El mismo contenedor puede incluir H.264 o HEVC, distintos códecs de audio y marcas de tiempo con cadencia fija o variable. Cambiar la extensión no cambia esos datos. Incluso dos archivos H.264 pueden variar en perfil y profundidad de color. La [tabla de formatos de Android](https://developer.android.com/media/platform/supported-formats) distingue estas combinaciones, pero reproducir una no implica que un editor específico pueda importarla.

| Síntoma                                               | Primera comprobación                                                     |
| ----------------------------------------------------- | ------------------------------------------------------------------------ |
| No se importa o aparece una miniatura negra           | Copia descargada completa y códecs de ambas pistas.                      |
| Se detiene la imagen y sigue el audio                 | Pista de video, marcas de tiempo y desplazamiento en la línea de tiempo. |
| El sonido se desfasa                                  | Duración de pistas y cadencia de fotogramas.                             |
| También se traban clips pesados que antes funcionaban | Prueba una copia de menor resolución antes de culpar al códec.           |

Si estaba en la nube, copia el archivo al almacenamiento local. Reproduce el principio, la mitad y el final. Si se congela en el mismo punto en varios reproductores, comprueba el origen y la integridad de la copia. Si solo falla dentro del editor, sigue con las pruebas.

## Lee las pistas con FFprobe

Ejecuta este comando sobre el archivo problemático y uno de referencia:

```bash
ffprobe -v error -show_entries "format=format_name,duration,size:stream=index,codec_type,codec_name,profile,pix_fmt,width,height,r_frame_rate,avg_frame_rate,channels,sample_rate,color_transfer" -of json "entrada.mp4"
```

Compara `codec_name`, `profile`, `pix_fmt` y dimensiones. `hevc` no equivale a `h264`; `yuv420p10le` tampoco equivale a `yuv420p`. Si hay varias pistas de audio, identifica cuál necesitas editar. Un promedio de FPS distinto de `r_frame_rate` es una pista, no prueba definitiva de frecuencia variable; los intervalos reales se pueden comprobar con `vfrdet`:

```bash
ffmpeg -hide_banner -i "entrada.mp4" -map 0:v:0 -vf vfrdet -an -f null -
```

Interpreta el resumen `VFR` junto con la prueba de reproducción. Una pequeña variación no basta para declarar defectuoso el archivo. Si FFmpeg encuentra errores de decodificación en el mismo punto del atasco, una conversión no puede inventar los fotogramas perdidos.

## Cambia una cosa a la vez

### Prueba un empaquetado distinto antes de recomprimir

Este comando copia la primera pista de video y, si existe, la primera de audio:

```bash
ffmpeg -n -i "entrada.mp4" -map 0:v:0 -map "0:a:0?" -c copy -movflags +faststart "prueba-contenedor.mp4"
```

`+faststart` coloca el índice al principio. No convierte HEVC a H.264, no fija la cadencia y no repara una pista dañada. Tampoco conserva pistas secundarias ni subtítulos con esa selección. Si el nuevo MP4 importa correctamente, ya tienes una solución sin recomprimir el video.

### Si no basta, recodifica únicamente una muestra

Para una fuente SDR cercana a 30 FPS, prueba 20 segundos con H.264 en 8 bits, cadencia constante y audio AAC:

```bash
ffmpeg -n -i "entrada.mp4" -t 20 -map 0:v:0 -map "0:a:0?" -c:v libx264 -preset medium -crf 20 -pix_fmt yuv420p -r 30 -fps_mode cfr -c:a aac -b:a 160k -ac 2 -movflags +faststart "prueba-edicion.mp4"
```

Necesitas una versión de FFmpeg que incluya `libx264`. Para probar un atasco más adelante, añade `-ss 00:01:15` antes de `-i` y ajusta ese tiempo. Si la fuente usa 25, 50, 60 o 29,97 FPS, elige una frecuencia apropiada para la línea de tiempo; `30000/1001` expresa 29,97 sin redondear a 30. El comando comprime con pérdida, puede duplicar o descartar fotogramas y convierte el audio a estéreo. No es una conversión correcta de HDR a SDR: el color de un clip HDR requiere tratamiento aparte.

## Confírmalo en el editor que fallaba

Importa la muestra en un proyecto nuevo. Desplázate al tramo problemático, haz un corte y compara un evento visible, como una palmada, con el sonido. Que la recodificación funcione no identifica la causa exacta: cambiaste formato de píxel, códec, cadencia y audio. Si necesitas aislarla, parte del original y modifica una variable por prueba. Conserva el archivo original y convierte el proyecto completo solo después de que el tramo de prueba funcione.
