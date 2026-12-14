Ves que una solicitud tarda más de lo esperado, pero el panel de red solo muestra cuánto esperó el navegador para empezar a recibir la respuesta. Añade **`Server-Timing`** si necesitas saber cuánto tiempo declara haber empleado el servidor en etapas concretas. La cabecera no sustituye el tiempo del navegador ni una traza distribuida. Pone lado a lado relojes que responden preguntas diferentes: «¿cuánto esperó la página?» y «¿qué trabajo instrumentó el servidor?».

Probamos la lectura en Chromium 158.0.8127.0 con dos servidores locales, ambos accesibles a JavaScript por CORS. Cuando la respuesta era del mismo origen, `serverTiming` devolvió la duración y el estado de caché de prueba. Para otro origen, la lista quedó vacía sin autorización de tiempos y volvió a aparecer con `Timing-Allow-Origin`. Los valores de cabecera usados en esa prueba eran constantes, no tiempos reales de un backend. Más abajo se muestra cómo medirlos antes de servirlos.

## Mide un tramo que puedas investigar

Empieza con una consulta sintética a un catálogo, donde distinguir recuperar datos y serializar la salida cambia la siguiente acción. Si recuperarlos es lento, puedes observar el caché, la base y la cola de conexiones. Si el costo está en serializar, compara el tamaño de la respuesta y el costo del trabajo en el runtime. No empieces agregando un nombre dinámico por consulta, usuario o tabla. El cliente no necesita todos los detalles operativos y acabarás publicando una cabecera difícil de leer y una colección de series imposible de comparar.

En un servidor Node, usa un reloj monotónico para calcular duraciones. Este handler es un esquema para instrumentar un punto real; `loadCatalog` es una función de tu aplicación, no una implementación que deba aparecer completa en el ejemplo. El punto importante es situar cada frontera después de que termine el trabajo que dice medir.

~~~js
import { performance } from 'node:perf_hooks';

async function handleCatalog(res, loadCatalog) {
  const start = performance.now();
  const items = await loadCatalog();
  const loaded = performance.now();
  const body = JSON.stringify(items);
  const serialized = performance.now();

  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Server-Timing', [
    'load;dur=' + (loaded - start).toFixed(1),
    'encode;dur=' + (serialized - loaded).toFixed(1)
  ].join(', '));
  res.end(body);
}
~~~

Esa cabecera describe solo lo ocurrido desde que empezó el handler hasta que terminó la serialización. No incluye el trabajo del proxy, una cola previa al handler, el tiempo para que el cliente reciba el cuerpo ni lo que pasa en el hilo principal una vez que llegan los datos. Si el framework envía cabeceras antes de completar el streaming, no puedes añadir allí una duración que todavía no existe. Puedes recoger internamente la duración completa y exponer solo un tramo conocido al enviar las cabeceras. No inventes un valor para rellenar el dato que falta.

Nombra métricas con sentido estable. Si `load` ya abarca el tiempo de `cache` o de `db`, sumar los tres es contar la misma espera varias veces. Si dos consultas corren en paralelo, sus duraciones pueden sumar más que el tiempo de pared. Documenta cuál es la unidad, dónde empiezan los intervalos y si se solapan. Puedes usar `desc` para una etiqueta breve de cardinalidad baja como `"hit"` o `"miss"`; no para imprimir consultas, trazas privadas, identificadores internos ni mensajes de error.

## Comprueba las dos superficies de acceso

Para ver qué llegó al cliente, empieza por las cabeceras de la respuesta en el panel de red. Para usar las métricas desde JavaScript, consulta la entrada de Resource Timing, no la cabecera del objeto `Response`. Los permisos de acceso no son idénticos: que `fetch` pueda consumir el cuerpo no implica que entregue los detalles de tiempos de otro origen.

Prueba este fragmento desde la consola de la página que realiza la solicitud. Esperar el cuerpo evita medir durante una transferencia en curso, y en la prueba automatizada esperamos también a que la entrada apareciera en la línea de tiempo.

~~~js
const url = new URL('/metrics', location.href).href;
const response = await fetch(url);
await response.text();

const entry = performance.getEntriesByName(url, 'resource').at(-1);
console.table(entry?.serverTiming.map(metric => ({
  name: metric.name,
  duration: metric.duration,
  description: metric.description
})));
~~~

En el fixture se enviaba `Server-Timing: app;dur=24.5, cache;desc="miss"`. Comprobamos tres respuestas:

| Recurso | Permiso de tiempos | Resultado observado desde la página |
| --- | --- | --- |
| Mismo origen | No se añadió | `app` con 24,5 ms y `cache` con descripción `miss` |
| Otro puerto de loopback | Sin TAO, pero con CORS | `serverTiming` vacío; el cuerpo sí se pudo leer |
| Otro puerto de loopback | Con TAO y CORS | Ambas métricas disponibles |

La duración 0 de `cache` en este ejemplo no significa «la consulta de caché tardó cero». La métrica solo envía una descripción; no incluyó `dur`. Si el código va a calcular percentiles, registra esa categoría como etiqueta y no como un 0 artificial. La prueba de otro origen usó `Timing-Allow-Origin: *` para un servidor sintético. En un sistema real, limita los orígenes si la información no debe ser general, y considera que la propia cabecera puede verse en la respuesta HTTP aunque JavaScript no tenga acceso a ella. No es un mecanismo para proteger secretos.

No necesitas `Access-Control-Expose-Headers` para que `PerformanceResourceTiming.serverTiming` funcione. Ese otro encabezado controla qué cabeceras puede leer JavaScript directamente desde una respuesta CORS. De hecho, nuestro fixture devolvió las entradas de tiempos para el segundo origen con TAO, pero `response.headers.get('server-timing')` siguió devolviendo `null`. Si falta el dato, identifica cuál de las dos interfaces estás comprobando. Confundirlas lleva a abrir permisos que no resuelven el problema.

## Sigue el dato por las capas antes de recogerlo masivamente

Primero comprueba una petición sin caché, luego otra normal y al final una que acierte un caché de forma intencionada. En cada una anota quién emitió la cabecera. Si tienes control de tu proxy, revisa qué ocurre cuando tanto el proxy como la aplicación definen una cabecera con el mismo nombre. Una capa podría sustituirla, combinarla o conservar solo la primera según su configuración. Si ambas emiten tiempos, usa nombres distintos por frontera y confirma que no hayas bautizado `app` a dos cosas diferentes. No recopiles esas entradas como si fueran una única serie hasta estabilizar su significado.

También prueba la ruta que falla. Un error generado por un proxy puede no llevar ninguna métrica de la aplicación porque nunca entró en ella. El valor que conviene registrar en ese caso suele ser «no disponible», no cero. Si recoges el dato en un cliente real, limita el conjunto de nombres conocidos, asocia la métrica a la familia de ruta y no incluyas la URL completa como etiqueta. Una búsqueda con términos libres o IDs en el path convierte una gráfica sencilla en una colección enorme de etiquetas y puede llevar datos del usuario donde no hacen falta.

Para una investigación puntual puedes quedarte en DevTools. Para agrupar varias peticiones, usa un observador de entradas de recursos o recoge solo las solicitudes que te interesan. La línea de tiempo del navegador tiene límites y una entrada puede no estar disponible inmediatamente; comprueba el resultado antes de acceder a sus propiedades. Mantén pruebas para cabeceras ausentes, métricas con solo descripción y estados servidos por caché. Separar «dato ausente» de «duración cero» es tan importante como añadir la cabecera.

## Interpreta lo que falta, no restes a ciegas

Imagina que observas una espera larga, pero `load` y `encode` son pequeñas. Eso no prueba «la red está lenta». Entre otras cosas, pueden existir redirecciones, un intento de conexión, trabajo en un CDN o un proxy, espera antes de ejecutar el handler y retrasos que no se instrumentaron. Usa primero una navegación o recurso concreto, confirma cuál respondió y comprueba que un caché no esté devolviendo una cabecera vieja. Si el emisor de la métrica es el origen y el CDN sirve un HIT reutilizando la respuesta, esos milisegundos pueden pertenecer a la generación del objeto cacheado, no a la solicitud que estás inspeccionando.

Agrega observabilidad distribuida si la decisión pasa por varias fronteras. Las métricas de cabecera orientan al frontend de manera ligera, pero no permiten seguir las relaciones entre llamadas, reintentos y workers. La guía para [correlacionar una petición con traceparent](/posts/rastrear-http-500-opentelemetry-traceparent/) aborda esa otra necesidad. Si el dato pertenece al backend, una métrica agregada interna suele ser mejor para tendencias y alertas: cuenta peticiones incluso cuando no hubo un navegador capaz de observarlas.

Acepta el cambio cuando puedas mostrar una respuesta local correcta, una respuesta de otro origen sin exposición y la misma respuesta con permiso explícito. Después confirma que los nombres conservan su significado a través del CDN y que el dato te llevó a elegir una investigación concreta. Si solo añadió más números al panel sin distinguir dos hipótesis, todavía no has elegido el tramo útil.
