Al unir varios clips, el audio del tercer vídeo debe comenzar después de la duración del primero **y del segundo**, incluso si el segundo no tiene sonido. Si el mezclador solamente concatena las pistas que puede decodificar, el tercer sonido se adelanta y deja de coincidir con sus imágenes. La solución consiste en construir una línea temporal de salida a partir de los intervalos de los clips, no de las pistas de audio disponibles.

[Ritvena](https://osmanjimenez.github.io/Ritvena/) es un editor multimedia web que procesa archivos en el dispositivo. Su método de unión permite examinar una decisión concreta: generar primero una pista PCM con duración conocida, conservar los huecos para los clips cuyo audio no se pudo decodificar y dejar la codificación del contenedor a otra capa. El laboratorio verifica las muestras PCM y su posición, no la exportación audiovisual completa. Este artículo analiza una revisión pública concreta, `4f94af8d78cb98f15970fc680fd1896068600a8b`, y separa el comportamiento del mezclador de la exportación final del vídeo.

## Un clip silencioso ocupa tiempo

Supongamos que tenemos tres segmentos que se deben reproducir en orden. El primero utiliza el intervalo de 0,25 a 0,75 segundos de su archivo; el segundo dura medio segundo, pero su audio no está disponible; el tercero utiliza desde el segundo 0,5 hasta el 1,25 de otro archivo. Aunque esos intervalos provengan de archivos diferentes, los segmentos ocupan posiciones consecutivas en la salida.

| Segmento | Intervalo en el archivo | Intervalo en la salida |
| --- | --- | --- |
| Primero | 0,25–0,75 s | 0–0,5 s |
| Segundo | 0–0,5 s | 0,5–1 s |
| Tercero | 0,5–1,25 s | 1–1,75 s |

El último clip puede contener una pista de apenas un segundo. En ese caso, después de comenzar en 0,5 solo dispone de medio segundo de audio. El resto del intervalo seleccionado debe mantenerse como silencio, sin alargar artificialmente las muestras y sin reducir el espacio reservado al vídeo.

Si en cambio avanzamos el cursor únicamente cuando se reproduce sonido, el tercer segmento comenzaría en 0,5 segundos. Su imagen mantendría la posición de un segundo, pero el sonido correspondiente se escucharía medio segundo antes. En un vídeo de personas conversando el error se percibiría inmediatamente; en un montaje sin diálogo podría pasar inadvertido hasta que apareciera un sonido vinculado a una acción visible.

La separación entre duración reservada y duración reproducible es la idea esencial de esta implementación. No obliga a rellenar manualmente el hueco con un archivo WAV; basta con dejar una región sin fuentes activas en el grafo de audio.

## Qué hace el motor público de Ritvena

El [mezclador de audio de Ritvena](https://github.com/OsmanJimenez/Ritvena/blob/4f94af8d78cb98f15970fc680fd1896068600a8b/src/app/engines/audio/audio-mixer.engine.ts) contiene la función `renderMergedAudio`. Recibe clips con el archivo, el tiempo inicial y el tiempo final, en el orden de salida escogido. La aplicación calcula la duración total sumando la diferencia no negativa de cada intervalo. Después intenta decodificar todos los archivos en paralelo.

Para decodificar, otra función de la misma clase carga el archivo como `ArrayBuffer`, crea un `AudioContext`, llama a `decodeAudioData` y cierra el contexto al terminar. Si la llamada de decodificación falla, el método devuelve `null`. Eso no distingue un vídeo legítimamente silencioso de un archivo dañado o de un códec que el navegador no admita. Es una política de continuación, no una certificación de integridad de los archivos.

La función de unión utiliza una configuración explícita de 48.000 muestras por segundo y dos canales. Reserva el búfer de salida con una longitud redondeada hacia arriba. Si la duración agregada es menor o igual que 0,05 segundos, no genera una pista. Tampoco crea audio si todos los intentos de decodificación devuelven `null`.

Para los demás casos, crea un `OfflineAudioContext`: no necesita reproducir el montaje por los altavoces antes de guardar el resultado. El contexto recibe la descripción de cuándo deben empezar los sonidos y produce un `AudioBuffer` con el resultado. La [recomendación Web Audio del W3C](https://www.w3.org/TR/2021/REC-webaudio-20210617/) especifica tanto la construcción del contexto como la programación temporal de las fuentes.

El cursor comienza en cero y se incrementa por la duración reservada de cada clip. Para cada audio válido, el motor calcula el desplazamiento seguro dentro del búfer de origen y limita la reproducción a los datos disponibles. No hace falta iniciar una fuente para los clips con resultado nulo. Así cada fuente se puede conectar directamente al destino de salida sin que un fallo de decodificación mueva las posiciones posteriores.

Hay dos referencias temporales diferentes: el tiempo del archivo original y el tiempo acumulado del montaje. Una interfaz puede mostrar ambas en una línea temporal, pero el motor no debe intercambiarlas al programar un nodo. Si el usuario arrastra el inicio de una selección en el archivo, cambia la posición dentro del origen. Si reordena el clip, cambia la posición en el resultado. La duración seleccionada participa en las dos operaciones.

## Cómo reproducir el comportamiento sin exportar una película

Podemos comprobar la alineación con archivos sintéticos. No hace falta utilizar material personal ni depender de micrófonos o cámaras. Un WAV mono de un segundo, con todas sus muestras al mismo nivel, permite identificar de manera inequívoca la contribución de cada clip. Otro archivo que no represente audio sirve para examinar la ruta de decodificación fallida.

La prueba se concentra en el método del mezclador y en la implementación de Web Audio del navegador. No requiere iniciar Angular: se utiliza el archivo de la revisión pública fijada, eliminando solamente la importación y el decorador de Angular para el laboratorio. La lógica del método de mezcla y del decodificador se conserva.

Primero genera un archivo WAV PCM de 16 bits. El encabezado incluye un bloque RIFF, el formato PCM y el tamaño del bloque que contiene las muestras. Esta señal constante no pretende ser música ni una prueba de calidad sonora; funciona como marcador numérico para identificar qué fuente está presente en un instante determinado.

```js
function wave(value) {
  const rate = 48000;
  const n = rate;
  const ab = new ArrayBuffer(44 + n * 2);
  const v = new DataView(ab);
  const put = (at, s) => {
    for (let i = 0; i < s.length; i++) {
      v.setUint8(at + i, s.charCodeAt(i));
    }
  };
  put(0, 'RIFF');
  v.setUint32(4, 36 + n * 2, true);
  put(8, 'WAVE');
  put(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  put(36, 'data');
  v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    v.setInt16(44 + i * 2, Math.round(value * 32768), true);
  }
  return new File([ab], 'test.wav', { type: 'audio/wav' });
}
```

Una vez instalada la clase en el entorno del navegador, se puede invocar el método con tres archivos sintéticos. La primera señal utiliza el nivel 0,25; la segunda entrada no será decodificable; la tercera utiliza el nivel 0,5. La duración reservada para la tercera supera la duración de la parte de audio que queda tras aplicar el recorte inicial.

```js
const engine = new AudioMixerEngine();
const missing = new File(['not a waveform'], 'missing.bin');
const clip = (file, startSec, endSec) => ({
  file, startSec, endSec
});

const out = await engine.renderMergedAudio([
  clip(wave(0.25), 0.25, 0.75),
  clip(missing, 0, 0.5),
  clip(wave(0.5), 0.5, 1.25)
]);

const points = [0.25, 0.75, 1.25, 1.625];
for (let i = 0; i < out.numberOfChannels; i++) {
  console.log(points.map(t =>
    out.getChannelData(i)[Math.round(t * out.sampleRate)]
  ));
}
console.log(out.length, out.sampleRate, out.duration);
```

Se seleccionan puntos alejados de las fronteras de cada segmento. Así se comprueba qué zona está activa y no se confunde un ajuste de redondeo de una muestra con un error que desplace un clip entero.

El laboratorio se ejecutó con Node.js 24.24.0, Playwright Core 1.66.1 y Chromium sin interfaz gráfica 158.0.8127.0. El resultado fue:

| Instante | Canal izquierdo | Canal derecho | Interpretación |
| --- | ---: | ---: | --- |
| 0,25 s | 0,250006 | 0,250006 | Primer clip |
| 0,75 s | 0 | 0 | Hueco del clip no decodificable |
| 1,25 s | 0,500011 | 0,500011 | Tercer clip |
| 1,625 s | 0 | 0 | Final del intervalo sin muestras disponibles |

La prueba revisada el 23 de diciembre dio una duración de salida de 1,75 segundos: 84.000 fotogramas de audio a 48 kHz. Las aserciones comprobaron ambas pistas con una tolerancia de 0,0001 respecto a los niveles deseados. La primera comparación de igualdad exacta había fallado por la pequeña diferencia entre el valor ideal y la muestra decodificada; por eso no conviene exigir que un flujo de conversión produzca el mismo número de coma flotante en todas las implementaciones.

Además, se comprobaron dos condiciones de retorno nulo: el montaje de un segundo constituido únicamente por el archivo no decodificable y la selección de 0,05 segundos de un WAV válido. La ejecución no incluyó Angular, la codificación de vídeo ni la comprobación en un dispositivo móvil.

Para reproducirlo con Node, clona el repositorio público, fija la revisión citada y lee el archivo `audio-mixer.engine.ts`. En un proyecto aislado, transforma ese archivo con `stripTypeScriptTypes` de `node:module` (modo `transform`), tras retirar las dos importaciones, el decorador `Injectable` y el modificador `export` de la clase. Carga la cadena JavaScript resultante en una página en blanco; por ejemplo, con `page.evaluate` de Playwright, recuperando la clase mediante `new Function(codigo + ";return AudioMixerEngine")()`. Ejecuta los dos fragmentos anteriores en esa página, no en Node directamente: los contextos y la decodificación pertenecen al navegador. Esta adaptación aísla el motor sin alterar su lógica. En una prueba integrada de Angular es preferible importar e inyectar la clase normalmente.

## Por qué mantener el audio PCM separado del vídeo

La [implementación pública del motor de vídeo](https://github.com/OsmanJimenez/Ritvena/blob/4f94af8d78cb98f15970fc680fd1896068600a8b/src/app/engines/video/mediabunny.engine.ts) muestra cómo se consume este método. Antes de iniciar el contenedor de salida, obtiene los clips correspondientes a los archivos seleccionados y construye el audio de la unión. Si recibe un búfer, crea una fuente de audio para el formato de exportación; cuando no lo recibe, evita añadir esa fuente.

El vídeo se prepara de otro modo. Utiliza una fuente basada en canvas y recorre muestras de vídeo por cada intervalo seleccionado. Para obtener la marca temporal de salida, calcula la posición relativa de la muestra dentro del clip y la añade al desplazamiento acumulado del vídeo. El motor también controla el caso en que dos muestras sucesivas obtengan marcas temporales que no crezcan.

La existencia de estos dos recorridos da lugar a una obligación de integración: sus políticas de duración y sus posiciones deben coincidir. En la revisión analizada, el recorrido de vídeo aplica una duración mínima de 0,05 segundos al intervalo de cada clip, mientras que el mezclador calcula diferencias no negativas sin ese mínimo por segmento. No sería correcto garantizar sincronización hasta la última muestra para intervalos muy cortos solamente porque la función de audio preserve el silencio en el caso ordinario. Una prueba del contenedor debe comprobar también los límites seleccionables en la interfaz, la duración de los fotogramas y la de la pista codificada.

El método de audio devuelve un resultado PCM; no demuestra por sí solo que el archivo MP4 o WebM final esté correctamente multiplexado. Esa responsabilidad corresponde a las capas posteriores. Para validar la integración habría que exportar un proyecto sintético con un sonido identificable asociado a un cambio de imagen, abrir el archivo resultante y medir si ambos sucesos aparecen en la marca temporal prevista.

## Comparar con otras estrategias

Una alternativa sería concatenar bytes de los archivos. Puede tener poco coste computacional en formatos y configuraciones especiales, pero no equivale a concatenar su contenido multimedia: los contenedores pueden tener encabezados, metadatos y estructuras temporales diferentes. Tampoco crea automáticamente una región silenciosa donde no existe una pista.

Otra opción consiste en convertir cada audio a un búfer de salida con la misma frecuencia y el mismo número de canales, copiar sus muestras a una matriz de destino y avanzar manualmente un cursor de fotogramas. Esta estrategia puede hacer más fácil detectar diferencias de una muestra y conservar una política de cuantización común entre clips. Su coste es gestionar correctamente la conversión de frecuencias, el número de canales y las matrices de mezcla. El grafo de Web Audio delega parte de ese trabajo al navegador.

Un motor que procese bloques pequeños en una cola puede reducir el uso máximo de memoria y facilitar la cancelación entre segmentos. Para proyectos muy largos, esa opción puede ser más apropiada que generar un único `AudioBuffer`. A cambio, requiere gestionar los límites entre bloques, mantener marcas temporales coherentes y adaptar el codificador a la entrega incremental.

La implementación actual decodifica las pistas en paralelo con `Promise.all`. Es una solución útil para reducir la espera cuando hay pocos archivos, pero la concurrencia también permite que varios búferes completos y sus contextos existan a la vez. Si el proyecto tiene veinte archivos de diez minutos, recortar sus intervalos después de decodificar no evita cargar primero el archivo completo.

Un segundo de PCM estéreo de 48.000 muestras por segundo con números de 32 bits ocupa 384.000 bytes exclusivamente para los datos de muestras. Diez minutos equivalen aproximadamente a 230 MB decimales de PCM. Es una estimación matemática, no una medición de memoria del navegador: no incluye los búferes de entrada, la copia del `ArrayBuffer`, los objetos del grafo, las muestras de vídeo, ni el almacenamiento requerido para la salida comprimida. En teléfonos con memoria limitada, conviene estimar el tamaño antes de iniciar una exportación de gran duración.

## Casos que conviene incorporar a las pruebas

El criterio útil no es solo que el archivo final pueda abrirse. Una prueba de regresión puede especificar dónde debe comenzar y terminar cada fuente, incluyendo los intervalos donde no debe escucharse nada.

- Un clip sin audio entre dos clips válidos no debe reducir la duración reservada para el montaje.
- Una pista más corta que el recorte seleccionado no debe desplazar el siguiente clip.
- Cambiar el orden de los clips debe cambiar las posiciones acumuladas en el resultado, sin cambiar los desplazamientos dentro de cada archivo.
- Un archivo inválido no debe confundirse con una pista silenciosa sin que la interfaz tenga una forma de comunicar esa diferencia si resulta relevante.
- Una selección invertida o demasiado pequeña necesita una política común de duración entre el recorrido de audio y el de vídeo.
- Los archivos con diferentes frecuencias de muestreo y números de canales merecen casos adicionales de prueba para el formato de salida.
- El resultado con dos señales PCM constantes no demuestra calidad en las fronteras; para evaluar posibles clics son necesarios ejemplos con formas de onda reales y transiciones.

También importa separar las pruebas del algoritmo de las pruebas de compatibilidad. La decodificación depende del navegador y de los formatos de audio; que el laboratorio consiga leer WAV no demuestra que la misma operación funcione para cualquier archivo AAC, Opus u otro formato encapsulado en un vídeo. El rechazo de `decodeAudioData` confirma una incapacidad de esa ruta para decodificar ese archivo, pero no necesariamente que todo el archivo sea inválido. Antes de recomendar una conversión, conviene verificar el formato y la pista presente.

En el caso de clips con audio no decodificable, el silencio es una forma razonable de mantener la continuidad temporal, pero podría ocultar un problema importante para una persona que espera conservar todas las voces. Una posible mejora de producto sería generar un diagnóstico por clip y permitir que el usuario escoja si continúa o cambia de formato, sin eliminar silenciosamente el segmento visual. Esa propuesta no describe una función comprobada de la interfaz pública.

La sincronización comienza con una regla independiente del códec: todo clip que ocupa tiempo en una línea temporal debe reservar ese mismo tiempo para el audio, aunque no aporte muestras. Un búfer que ya contiene los huecos necesarios permite comprobar esa decisión antes de introducir las complejidades del formato de exportación.
