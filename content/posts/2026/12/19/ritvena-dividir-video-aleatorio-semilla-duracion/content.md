Dividir un vídeo en clips aleatorios de entre 4,2 y 7,4 segundos no consiste en escoger duraciones hasta que el archivo se agote. Si al final quedan dos segundos, acabamos de incumplir el mínimo. Si eliminamos esos dos segundos sin avisar, cambiamos el contenido. Y si queremos repetir una distribución que salió bien, depender de `Math.random()` nos obliga a guardar toda la lista de cortes.

Ritvena, el editor multimedia local de Osman Jimenez, separa la planificación de los cortes del procesamiento multimedia. Su división aleatoria calcula primero si es posible cubrir la duración completa respetando sus límites, y después elige duraciones mediante un generador con semilla. La parte interesante es que no necesita leer los píxeles del vídeo ni codificar un archivo para responder si existe una partición.

Revisamos el código de la [versión pública fijada en este commit](https://github.com/OsmanJimenez/Ritvena/tree/4f94af8d78cb98f15970fc680fd1896068600a8b). Compilamos sus funciones de dominio sin modificarlas con TypeScript 6.0.3 (versión declarada en el proyecto), las ejecutamos en Node.js 24.24.0 y comprobamos 432 combinaciones de duración, límites y semilla. Son pruebas de los rangos temporales que preceden a la exportación; no verificamos archivos MP4 o WebM generados, ni ejecutamos la interfaz en un navegador. La [aplicación pública](https://osmanjimenez.github.io/Ritvena/) permite acceder al proyecto, pero no usamos su despliegue como prueba de la revisión de código.

## La última fracción del vídeo cambia el problema

Considera un vídeo de 25 segundos y una división fija cada diez segundos. Hay dos cortes completos de 10 segundos y sobran 5. Si tu herramienta los conserva, el último clip es más corto. Si los descarta, omite parte de la grabación. Si los incorpora al clip anterior, aquel clip ya no dura diez segundos.

En la división aleatoria aparecen condiciones adicionales. Queremos que todos los clips estén dentro de un intervalo, no solo que la duración promedio cumpla una condición. Por ejemplo, con diez segundos de vídeo y fragmentos de seis a ocho segundos, ni siquiera hay una respuesta válida: un solo clip excedería el máximo, mientras que dos necesitarían al menos doce segundos. Probar más semillas no soluciona una contradicción entre requisitos.

La interfaz puede responder de distintas maneras según el tipo de operación. En una división total, la cobertura de la fuente es una condición esencial. En una extracción de fragmentos para un montaje de momentos seleccionados, pueden existir huecos deliberados; lo importante es que los segmentos seleccionados respeten sus límites, que no se solapen si así se requiere y que el usuario pueda revisar qué quedó fuera. Son problemas de planificación distintos.

Ritvena tiene ambos modos y también permite cortes fijos, por cantidad o por marcas de tiempo. Este análisis se concentra en la división aleatoria consecutiva: no hay huecos, no hay superposición en la lista de rangos y se cubre toda la duración modelada. No estamos evaluando un algoritmo de detección de escenas ni afirmando que un fragmento escogido por azar coincida con una transición narrativa.

## Antes de elegir duraciones, demuestra que caben

El algoritmo trabaja internamente con milisegundos enteros, según el [módulo de tiempo](https://github.com/OsmanJimenez/Ritvena/blob/4f94af8d78cb98f15970fc680fd1896068600a8b/src/app/domain/time/timecode.ts). Denotemos por T la duración total, por a el mínimo y por b el máximo de cada segmento. Los tres valores representan milisegundos.

Para k segmentos hay una condición necesaria:

- La suma mínima posible es k × a y no puede superar T.
- La suma máxima posible es k × b y no puede quedar por debajo de T.

Si a y b son positivos, estas desigualdades se transforman en un intervalo de cantidades válidas:

```text
kMin = ceil(T / b)
kMax = floor(T / a)
kMin <= k <= kMax
```

La cantidad mínima dice cuántos clips necesitamos si todos fueran lo más largos posible. La máxima dice cuántos podrían caber si fueran lo más cortos posible. Si el límite inferior supera al superior, no hay un entero que satisfaga ambos.

Con 25.001 milisegundos y límites de 4.200 y 7.400 milisegundos, obtenemos kMin = 4 y kMax = 5. Son compatibles tanto cuatro clips como cinco. En cambio, para 10.000, 6.000 y 8.000, obtenemos kMin = 2 y kMax = 1. La configuración se puede rechazar inmediatamente, antes de invertir trabajo en un codificador de vídeo.

La condición también es suficiente para este problema discreto: comenzamos mentalmente con k clips de duración a. La diferencia T - k × a es no negativa y no supera k × (b - a), es decir, la capacidad total disponible para alargarlos. Podemos repartir esos milisegundos adicionales hasta cubrir el total sin exceder b.

Hay una distinción que conviene preservar en las APIs: una regla inviable no equivale a un fallo inesperado del proceso de exportación. El [módulo de segmentación](https://github.com/OsmanJimenez/Ritvena/blob/4f94af8d78cb98f15970fc680fd1896068600a8b/src/app/domain/segments/segmentation.ts) devuelve `feasible: false`, una lista vacía, un mensaje de error y propuestas alternativas cuando no existe una partición exacta. No modifica silenciosamente los límites. El mínimo aceptado en ese modo también tiene una condición propia del producto: 200 milisegundos.

## Cómo escoger cada duración sin arruinar las siguientes

Supongamos que el generador eligió una cantidad válida k. Al seleccionar la próxima duración, queda por distribuir un total R y después de esa elección habrá m segmentos pendientes. Tenemos que reservar al menos m × a y, a la vez, no dejar más de m × b.

Si x representa la duración seleccionada, el rango admisible es:

```text
lo = max(a, R - m * b)
hi = min(b, R - m * a)
lo <= x <= hi
```

Este detalle permite avanzar sin tener que volver atrás. Si el primer clip de una partición de cuatro partes es demasiado largo, los tres restantes podrían no alcanzar el mínimo. Si es demasiado corto, podrían no llegar al total ni siquiera usando la duración máxima. Los límites dinámicos excluyen ambas situaciones.

En Ritvena, el generador produce un valor dentro de ese rango, redondeado a un entero de milisegundos. Después resta lo escogido de R y vuelve a calcular los límites con un segmento menos. La asociación entre longitud y posición temporal se realiza al terminar: baraja las duraciones usando el mismo generador y construye los rangos acumulando sus longitudes. El último extremo se fija en T.

La semilla tiene un papel muy concreto. La función `createSeededRng` transforma una cadena mediante un hash FNV-1a y utiliza un generador Mulberry32. Con la misma duración, los mismos límites, una semilla explícita igual y la misma implementación, podemos obtener el mismo plan. Cuando no se especifica una semilla, la función usa una generada a partir del reloj y la incluye en `seedUsed`.

No confundas esta reproducibilidad con una distribución uniforme sobre todas las particiones válidas. El algoritmo elige una cantidad y luego duraciones condicionadas por lo que queda; barajarlas altera su orden, pero no demuestra que cada partición factible tenga idéntica probabilidad. La utilidad es poder repetir un plan admisible, no producir una muestra estadística equiprobable ni generar secretos criptográficos.

## Ejecuta el módulo público y revisa los resultados

Para repetir el experimento no hace falta instalar Angular, abrir un vídeo ni levantar el servidor de desarrollo. Las funciones de dominio usadas en esta prueba se pueden compilar de forma aislada. Desde una carpeta de trabajo temporal, descarga la revisión exacta y copia el siguiente ejemplo.

```bash
git clone https://github.com/OsmanJimenez/Ritvena.git
cd Ritvena
git checkout 4f94af8d78cb98f15970fc680fd1896068600a8b

npx --yes --package typescript@6.0.3 tsc --ignoreConfig \
  --target es2022 --module commonjs \
  --rootDir src/app/domain --outDir /tmp/ritvena-lab \
  src/app/domain/segments/segmentation.ts
```

El camino de salida corresponde a un entorno Linux. Si el sistema no tiene `/tmp`, utiliza otra carpeta temporal y ajusta las rutas de importación en el ejemplo. En nuestra ejecución utilizamos el compilador instalado aparte de la aplicación con la misma versión fijada.

Guarda el siguiente código como archivo `ritvena-lab.cjs` y ejecútalo con Node:

```js title="ritvena-lab.cjs"
const assert = require('node:assert/strict');
const {
  splitByRandomInterval,
  splitByFixedInterval,
  splitByCount,
} = require('/tmp/ritvena-lab/segments/segmentation.js');
const { secondsToMs: ms } =
  require('/tmp/ritvena-lab/time/timecode.js');

function check(result, total, min, max) {
  assert.equal(result.feasible, true);
  assert.equal(ms(result.segments[0].start), 0);
  assert.equal(ms(result.segments.at(-1).end), ms(total));
  let sum = 0;
  for (const [i, s] of result.segments.entries()) {
    const d = ms(s.duration);
    assert.equal(d, ms(s.end) - ms(s.start));
    assert.ok(d >= ms(min) && d <= ms(max));
    if (i) {
      assert.equal(ms(s.start), ms(result.segments[i-1].end));
    }
    sum += d;
  }
  assert.equal(sum, ms(total));
}

const plan = (seed) =>
  splitByRandomInterval(25.001, 4.2, 7.4, seed);
const a = plan('editorial-1');
const b = plan('editorial-1');
const c = plan('editorial-2');
check(a, 25.001, 4.2, 7.4);
check(c, 25.001, 4.2, 7.4);
assert.deepEqual(a, b);
assert.notDeepEqual(a.segments, c.segments);

console.log(a.segments.map(s => s.duration));
console.log(c.segments.map(s => s.duration));

const impossible = splitByRandomInterval(10, 6, 8, 'x');
assert.equal(impossible.feasible, false);
assert.deepEqual(impossible.segments, []);

assert.deepEqual(
  splitByCount(25.001, 3).segments.map(s => s.duration),
  [8.334, 8.334, 8.333],
);
```

Resultados observados al ejecutar las funciones exactas:

| Configuración | Duraciones devueltas (s) | Total (s) |
| --- | --- | --- |
| editorial-1 | 6,935; 6,239; 5,151; 6,676 | 25,001 |
| editorial-1, repetición | 6,935; 6,239; 5,151; 6,676 | 25,001 |
| editorial-2 | 4,407; 6,644; 4,294; 5,275; 4,381 | 25,001 |
| 10 s, rango 6–8 s | Sin segmentos, inviable | — |

El error devuelve sugerencias concretas; para el último caso propuso ajustar el rango a 8–12 segundos o dividir en una sola parte de aproximadamente 10 segundos. Son parámetros que el usuario puede aceptar o descartar, no una segunda distribución aplicada automáticamente.

Además recorrimos 432 configuraciones combinando nueve duraciones totales (entre 199 y 90.423 ms), cuatro mínimos, cuatro amplitudes del rango y tres semillas. Hubo 192 casos factibles, todos con extremos, sumas, límites y continuidad comprobados en milisegundos; y 240 rechazados, todos con lista vacía.

Este es el conjunto exacto de entradas del barrido; añade este bloque al script anterior si quieres reproducirlo:

```js
let valid = 0, rejected = 0;
for (const t of [199, 200, 999, 1000, 1001, 1999, 2000, 25001, 90423]) {
  for (const lo of [200, 500, 1000, 4200]) {
    for (const span of [0, 1, 199, 3200]) {
      for (const seed of ['0', '1', 'corte']) {
        const hi = lo + span;
        const r = splitByRandomInterval(t / 1000, lo / 1000, hi / 1000, seed);
        const possible = Math.ceil(t / hi) <= Math.floor(t / lo)
          && Math.floor(t / lo) >= 1;
        assert.equal(r.feasible, possible);
        if (possible) {
          check(r, t / 1000, lo / 1000, hi / 1000);
          valid++;
        } else {
          assert.deepEqual(r.segments, []);
          rejected++;
        }
      }
    }
  }
}
assert.equal(valid, 192);
assert.equal(rejected, 240);
```

El propio repositorio contiene [pruebas unitarias y basadas en propiedades](https://github.com/OsmanJimenez/Ritvena/blob/4f94af8d78cb98f15970fc680fd1896068600a8b/src/app/domain/segments/segmentation.spec.ts) con invariantes semejantes. Nuestro barrido adicional no sustituye la suite del proyecto ni constituye una demostración de rendimiento: son casos sintéticos, no mediciones de exportaciones.

## Elegir modo y política sin esconder el sobrante

La división con semilla no es necesariamente el modo correcto para preparar una colección de vídeos. Una campaña puede requerir clips idénticos en duración; una demostración puede seguir divisiones narrativas, no arbitrarias; y algunos canales tienen límites estrictos de tiempo. En cada caso conviene hacer visible cómo se administrará la fuente.

Probamos también las cuatro políticas del código para 25 segundos con un intervalo fijo de 10 segundos:

| Política | Duraciones obtenidas (s) | Decisión |
| --- | --- | --- |
| Conservar | 10; 10; 5 | Mantiene todo el material y el sobrante separado |
| Descartar | 10; 10 | Omite 5 segundos con advertencia |
| Unir anterior | 10; 15 | Mantiene todo, pero alarga el último clip |
| Redistribuir | 8,334; 8,333; 8,333 | Mantiene todo y aproxima duraciones iguales |

Si el intervalo representa un máximo contractual de diez segundos, unir el sobrante con el último segmento no cumple la restricción. Si el producto tiene un mínimo estricto, conservar el resto por separado puede producir un clip demasiado corto. Y redistribuir no equivale a dividir al azar: es la elección útil cuando interesa que todas las partes tengan una duración parecida.

La división por cantidad reparte los milisegundos de diferencia entre los primeros clips. Por ejemplo, 25,001 segundos en tres partes resulta en dos de 8,334 y una de 8,333. No hay tres duraciones idénticas con precisión de milisegundos que sumen exactamente 25.001. La decisión razonable consiste en admitir esa diferencia mínima, no redondear las tres hacia arriba y extender el plan más allá de la duración de la fuente.

Si el objetivo es un montaje que utilice solo algunas partes, el modo de extracción no consecutiva es otra posibilidad. Esa función reserva espacio para los demás clips, distribuye huecos y admite ordenar aleatoriamente los fragmentos. No está sujeta a la condición de cobertura total que comprobamos aquí. Conviene elegir esa operación solo cuando perder contenido forme parte de la intención.

## El motor de vídeo tiene otro contrato

Si todas las duraciones suman el total, ¿significa eso que el vídeo exportado tendrá exactamente esos cortes? No necesariamente. La lista de segmentos describe dónde se solicita cortar, pero el medio tiene fotogramas, muestras de audio, marcas temporales y una representación codificada. Los puntos de corte solicitados pueden quedar entre dos fotogramas.

El [componente de división](https://github.com/OsmanJimenez/Ritvena/blob/4f94af8d78cb98f15970fc680fd1896068600a8b/src/app/features/split/split.component.ts) refleja la separación. Su método de cálculo invoca las funciones de dominio con la duración de los metadatos y actualiza un modelo de segmentos, advertencias y alternativas. Más adelante, al exportar, filtra los segmentos seleccionados y pasa sus rangos al motor, que puede recibir una tarea de unión, de exportación individual o de ZIP según el modo.

En un corte rápido por fotograma clave, el intervalo realmente exportado puede depender de dónde están las imágenes necesarias para decodificar el contenido. En un corte preciso puede ser necesario decodificar y volver a codificar. La [documentación del segmentador de FFmpeg](https://ffmpeg.org/ffmpeg-formats.html#segment) también distingue los tiempos de corte solicitados de los fotogramas clave disponibles. Citamos ese comportamiento como una referencia independiente del problema multimedia, no porque Ritvena ejecute FFmpeg para dividir los vídeos: su motor público está basado en Mediabunny.

El límite de la evidencia de este artículo termina en las listas de tiempo, por lo que no garantiza persistencia exacta de cada fotograma, compatibilidad de códecs ni calidad de los resultados multimedia. Para completar esa verificación, proponemos exportar un vídeo sintético que tenga un contador visible de fotogramas, comprobar los timestamps de cada archivo y comparar los intervalos reales con los solicitados. Habría que probar por separado los modos rápido y preciso, con y sin audio.

Si trabajas sobre el procesamiento de una pista sin cambiar la imagen, es una decisión distinta a la de planificar los cortes; puedes consultar la guía complementaria de [cómo añadir música a MP4 sin recodificar vídeo](https://blog.osmanjimenez.dev/posts/anadir-musica-mp4-sin-recodificar-video-ritvena/).

Para incorporar una planificación semejante a otra aplicación, nuestro criterio de revisión sería conservar la duración cuantizada, los límites originales, la semilla efectiva y los rangos escogidos. Así el usuario puede entender por qué un plan es inviable, reproducir el aprobado y distinguir después un problema de corte real de un problema matemático. La ventaja de separar ambos contratos es poder detectar errores incluso sin disponer de un archivo multimedia.

## Fuentes

- [Ritvena: algoritmo público de segmentación](https://github.com/OsmanJimenez/Ritvena/blob/4f94af8d78cb98f15970fc680fd1896068600a8b/src/app/domain/segments/segmentation.ts)
- [Ritvena: pruebas de segmentación](https://github.com/OsmanJimenez/Ritvena/blob/4f94af8d78cb98f15970fc680fd1896068600a8b/src/app/domain/segments/segmentation.spec.ts)
- [Ritvena: conversión y formato de tiempo](https://github.com/OsmanJimenez/Ritvena/blob/4f94af8d78cb98f15970fc680fd1896068600a8b/src/app/domain/time/timecode.ts)
- [Ritvena: componente de división](https://github.com/OsmanJimenez/Ritvena/blob/4f94af8d78cb98f15970fc680fd1896068600a8b/src/app/features/split/split.component.ts)
- [Ritvena: dependencias bloqueadas](https://github.com/OsmanJimenez/Ritvena/blob/4f94af8d78cb98f15970fc680fd1896068600a8b/package-lock.json)
- [Aplicación pública de Ritvena](https://osmanjimenez.github.io/Ritvena/)
- [FFmpeg: documentación del segmentador](https://ffmpeg.org/ffmpeg-formats.html#segment)
