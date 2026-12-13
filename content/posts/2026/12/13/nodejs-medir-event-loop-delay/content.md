Una API de Node.js puede tardar 120 ms porque una dependencia responde despacio, o porque un callback ocupa el hilo principal 120 ms e impide avanzar a todas las demás peticiones. La duración de esa primera solicitud puede parecer idéntica. Lo que cambia es el efecto sobre una solicitud vecina. Para distinguir ambos casos, mide el retraso del event loop y su utilización durante la misma ventana en que observas la latencia HTTP.

Usa `monitorEventLoopDelay()` para detectar cuánto se demora el muestreo programado en volver a ejecutarse. Compara con `performance.eventLoopUtilization()`, que expresa la fracción de tiempo que el loop estuvo activo en vez de ocioso durante el intervalo. Ninguna cifra identifica una línea de código por sí sola. Juntas sirven para decidir si mirar un perfil de CPU, una dependencia o los límites de recursos del entorno.

## Una espera igual, dos efectos distintos

La comparación mínima usa el mismo tiempo aproximado en dos variantes. Una espera con un timer asíncrono; la otra ocupa el hilo con un bucle síncrono. No se simula una consulta real ni se ejecuta una API pública.

```js title="perf.mjs"
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { setTimeout as wait } from 'node:timers/promises';

async function observe(work) {
  const histogram = monitorEventLoopDelay({ resolution: 10 });
  histogram.enable();
  const before = performance.eventLoopUtilization();
  await wait(35);
  await work();
  await wait(35);
  const { utilization } = performance.eventLoopUtilization(before);
  histogram.disable();
  return {
    samples: histogram.count,
    p99Ms: histogram.percentile(99) / 1e6,
    maxMs: histogram.max / 1e6,
    elu: utilization,
  };
}

function blockFor(ms) {
  const end = performance.now() + ms;
  while (performance.now() < end) {
    // Bloqueo deliberado para este laboratorio.
  }
}

console.log(process.version);
console.log('espera', await observe(() => wait(120)));
console.log('bloqueo', await observe(() => blockFor(120)));
```

Ejecuta `node perf.mjs` en local con una versión que soporte estas APIs. Los intervalos de 35 ms antes y después del trabajo ayudan a que el monitor tome alguna muestra a ambos lados. Si inicias el muestreo, bloqueas inmediatamente y lo apagas sin ceder el hilo, puedes no recoger el retraso que querías mostrar. Ese falso negativo suele parecer una gran noticia en un tablero y solo revela que no hubo mediciones.

En una ejecución local con Node 24.24.0, la espera asíncrona dejó 18 muestras, máximo de 10,48 ms y una utilización cercana a 0,005. El bucle síncrono dejó 6 muestras, máximo de 126,75 ms y utilización de aproximadamente 0,643. Son números de un único fixture: dependen de la máquina, la resolución y los 120 ms elegidos. La conclusión demostrada es que ambos casos tardan aproximadamente lo mismo en el bloque de trabajo, pero uno retrasa el muestreo del loop. Ningún umbral de producción se desprende de esta ejecución.

La [referencia versionada de Node.js](https://nodejs.org/download/release/v24.24.0/docs/api/perf_hooks.html) describe el histograma en nanosegundos. Por eso la conversión divide por un millón, no por mil. El dato no es el exceso por encima de la resolución configurada: una resolución de 10 ms suele dar muestras alrededor de esa base cuando no hay una detención grande. Tampoco indica que una petición haya tardado exactamente lo mismo. La prueba observa el proceso, no el ciclo de vida de un request.

## Cómo usarlo sin producir un tablero engañoso

Define una ventana de tiempo fija, por ejemplo un intervalo que el monitor pueda resolver varias veces y que puedas conectar con las métricas de tráfico. Inicializa un histograma por proceso de Node que te importa y reinícialo después de exportar la ventana. Para la utilización, guarda una lectura acumulada anterior y calcula la diferencia con la actual. No restes dos porcentajes ni uses como base el resultado ya calculado para un intervalo. Los contadores acumulados y los porcentajes por ventana tienen funciones distintas.

Al exportar, publica unidades y contexto: nombre del proceso, servicio, resolución y número de muestras. Un percentil de una ventana de seis observaciones es útil como demostración, no una estimación estable de producción. No promedies los p99 de varias réplicas para llamar al resultado «p99 global». Si las réplicas exponen distribuciones compatibles y el sistema permite combinarlas, calcula el percentil a partir del conjunto; de lo contrario muestra los valores por réplica o el peor valor con su alcance claro. Al lado del p99, un máximo puede señalar un bloqueo poco frecuente, pero no explica qué lo provocó ni qué usuarios coincidieron con él.

El cambio de resolución altera la observación. Si bajas el intervalo a 1 ms para ver más detalle, asegúrate de que el coste de medición sea aceptable y de no comparar directamente sus valores con un historial de una resolución diferente. Empezaría con una resolución moderada, una alerta sobre una referencia propia y datos por réplica. Para reproducir un incidente, guarda la versión del runtime y si la carga está centralizada en un solo proceso o repartida entre workers.

Un exportador mínimo puede enviar el valor de utilización y el retraso en una sola muestra por ventana. Si prometes intervalos de 30 segundos, registra la duración real de cada uno. El mismo retraso que investigas puede hacer que el timer de exportación llegue tarde, así que no tomes ese timer como reloj infalible. Usa un plazo fijo para leer y una marca real para saber qué cubrió. Para las tasas de peticiones, divide por la duración observada, no por la que esperabas. Para el histograma, limpia solo después de tomar su fotografía para no mezclar ventanas.

Por ejemplo, en un callback periódico sin solapar exportaciones, calcula `const latest = performance.eventLoopUtilization()` y luego `performance.eventLoopUtilization(latest, baseline)`; finalmente usa `baseline = latest` para la próxima lectura. Copia el número de muestras y los percentiles antes de llamar a `histogram.reset()`. Evita que un error de telemetría detenga la aplicación y que una exportación lenta dispare conexiones sin límite. Si saturas el loop tratando de emitir sus métricas, la medición ya está cambiando el fenómeno que quieres identificar.

En una app con workers, el proceso principal puede estar sano mientras se acumulan pedidos en un pool, o puede sufrir retraso aunque los workers tengan capacidad. Observa la cola del pool junto a la métrica del event loop que atiende HTTP. No agregues ambos como si fueran el mismo hilo. La primera pregunta es qué parte bloquea al usuario; las métricas del resto cobran sentido al responder esa pregunta.

Evita también reportar ceros cuando el proceso se reinicia y no hay una ventana completa. Una serie ausente tiene otro significado. En Kubernetes, compara mediana y extremos por instancia: un pod caliente que no recibe el mismo flujo que sus vecinos puede diluirse al juntar agregados. El contexto que acompaña la medición vuelve más útil la comparación que dejar cuatro decimales en el dashboard.

## Una matriz para elegir la siguiente herramienta

| Señales de una misma ventana | Primera hipótesis que vale la pena comprobar |
| --- | --- |
| Latencia HTTP alta y retraso alto en varias rutas | Bloqueo síncrono, GC, falta de CPU u otro retraso transversal. |
| Latencia alta en una ruta, retraso estable y spans externos largos | Dependencia, pool o espera de I/O en esa ruta. |
| Utilización alta, retraso bajo en la resolución elegida | Muchos trabajos breves; verifica saturación bajo carga y revisa distribución de tiempos. |
| Picos grandes solo en una réplica | Diferencias de tráfico, tareas periódicas, CPU asignada o presión local. |
| Cliente lento pero el servidor no muestra el síntoma | Observa cola previa, proxy, red y timeout del cliente antes de ajustar el proceso. |

Estas son hipótesis, no un clasificador. La utilización puede subir si una operación síncrona bloquea esperando, aunque el CPU de la aplicación no esté cerca de su máximo. La documentación de Node incluye un ejemplo con un hijo síncrono para ilustrar que las dos métricas no son equivalentes. Al contrario, una medición baja del event loop no demuestra que el sistema pueda aceptar más carga: el pool de conexiones o la cola de trabajo pueden estar llenos.

La [guía de trazas HTTP con OpenTelemetry](/posts/rastrear-http-500-opentelemetry-traceparent/) da un paso adicional: correlacionar la espera de una petición con el paso local o remoto que la causó. Si toda la instancia muestra retraso, captura un perfil de CPU breve en condiciones controladas y busca las pilas ocupadas. Si la latencia se concentra en una dependencia, revisa el span de conexión y cuánto esperó por un recurso del pool. Aumentar el timeout del cliente no libera un hilo ocupado ni corrige una dependencia saturada; solo desplaza cuándo se notifica el fallo.

## No arregles una sola ruta empeorando las demás

Para procesamiento CPU-bound, mover trabajo a un pool limitado de `worker_threads` puede mantener disponible el hilo que atiende peticiones. Crea un pool reutilizable en vez de un worker por request y mide cola, tiempo de transferencia y tamaño de datos. Si tienes un volumen grande que no necesita responder en línea, una tarea asíncrona con estado observable es una alternativa: añade otra etapa, pero desacopla la espera del cliente de la ejecución y facilita limitar el trabajo concurrente.

Para I/O, usar la API asíncrona del proveedor suele tener más sentido que crear un worker. Y si el problema son muchas operaciones pequeñas en la misma vuelta, evalúa repartirlas en lotes que realmente cedan al event loop. Un `await` sobre una promesa ya resuelta no es una estrategia general para dar paso a timers o sockets: una cadena de microtareas puede retrasarlos. Probar el efecto en una petición ligera concurrente evita celebrar una mejora en el tiempo de la tarea grande mientras todo lo demás sigue esperando.

Para comprobar una mejora, conserva dos recorridos: la petición que activa el trabajo y otra deliberadamente barata que debería seguir respondiendo durante él. Aplica la misma carga, ventana y tamaño de payload antes y después. Observa errores, latencia en ambas rutas, retraso, utilización y consumo de recursos. El objetivo no es bajar ELU por sí mismo: es que el proceso siga atendiendo las operaciones pequeñas sin retrasarlas innecesariamente y que el trabajo principal mantenga un presupuesto razonable.

Si necesitas localizar un bloqueo repetitivo ligado a una tarea periódica, emite una marca del inicio y el fin de esa tarea con un reloj monotónico en la misma instancia. Compara varios picos con sus ventanas de ejecución. La coincidencia temporal orienta dónde perfilar, pero no prueba causalidad si al mismo tiempo cambia la carga o el GC. Haz un control: en un entorno de pruebas, ejecuta la misma carga con esa tarea desplazada o desactivada y comprueba si el pico también se desplaza. Guarda también cuántas peticiones se procesaron. El resultado más útil es un pico que aparece al activar el camino concreto y desaparece al retirarlo, no una gráfica aislada con dos líneas parecidas.

Un cambio acertado deja una explicación comprobable: qué ocupaba el thread, en qué ventana, cómo se reprodujo y qué conducta cambió tras la corrección. Si solo tienes la frase «subió el p99», todavía falta saber de qué distribución, en qué proceso y qué otras señales cambiaron a la vez.
