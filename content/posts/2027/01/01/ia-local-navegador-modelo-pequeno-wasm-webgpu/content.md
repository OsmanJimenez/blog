Un asistente que responde preguntas sobre los artículos o proyectos de una web no necesita empezar por un modelo generativo. Puede buscar información, mejorar la recuperación mediante embeddings o redactar respuestas mediante un modelo de lenguaje.

ONNX Runtime Web permite ejecutar inferencia mediante WebAssembly y WebGPU sin un servidor de procesamiento. Una página estática puede distribuir los recursos, pero ningún tamaño de modelo garantiza una respuesta instantánea.

El laboratorio de esta guía ejecuta un grafo ONNX de 180 bytes en Chromium. Los archivos del motor ocupan varios megabytes: conviene medir por separado el coste de cargarlo y ejecutarlo.

## Buscar, representar o generar: tres problemas distintos

Una pregunta sobre qué herramienta permite unir documentos PDF podría resolverse mostrando la ficha del proyecto adecuado, con su descripción y URL reales. No hace falta generar las palabras desde cero.

| Técnica | Qué devuelve | Coste particular | Cuándo elegirla |
|---|---|---|---|
| Búsqueda difusa (Fuse.js) | Registros ordenados por coincidencia textual | Descarga del corpus e indexación en JavaScript | Nombres, filtros, erratas, sinónimos propios del catálogo |
| Modelo de embeddings | Vectores que permiten comparar textos | Pesos del encoder, inferencia de la consulta e índice vectorial | Consultas que expresan una intención mediante palabras diferentes |
| Generador de texto | Una secuencia nueva de tokens | Pesos, procesamiento del contexto y decodificación sucesiva | Explicar o combinar información recuperada con condiciones explícitas |

[Fuse.js](https://www.fusejs.io/getting-started.html) permite buscar campos de objetos JavaScript y ordenarlos por puntuación. No interpreta semánticamente una pregunta. Puedes añadir metadatos y sinónimos propios, como muestra el [caso de la búsqueda de productos y herramientas en Orbit](https://blog.osmanjimenez.dev/posts/orbit-busqueda-difusa-fusejs-productos-herramientas/). Esta capa es valiosa incluso cuando incorporas un modelo más adelante.

Un encoder de embeddings transforma texto en una representación numérica. Puedes calcular los vectores de los documentos durante la compilación del sitio y generar solo el vector de la consulta en el dispositivo. Una comparación directa es una línea base para una colección pequeña. En un índice de 1.000 vectores de 384 dimensiones Float32, los valores numéricos ocupan 1.536.000 bytes, sin contar los metadatos ni el encoder. Es un cálculo de almacenamiento, no una prueba de rendimiento.

Usa el mismo encoder y convenciones de preprocesamiento y normalización para la consulta y el índice. Si cambias de encoder, regenera y versiona el índice. Comprueba la recuperación en español. La comparación entre [BM25 y embeddings en documentos locales](https://blog.osmanjimenez.dev/posts/bm25-vs-embeddings-busqueda-local-documentos/) desarrolla criterios de evaluación para dar ese paso.

## Una arquitectura que no obliga a cargar un LLM

Una aplicación podría ofrecer búsqueda de fichas primero y activar la semántica cuando el usuario lo decida. Para generar, la recuperación proporciona pasajes y URL; el generador recibe un contexto limitado y su respuesta debe contrastarse con las fuentes.

Ni la coincidencia ni la similitud certifican que un documento responda a una pregunta. No inventes enlaces a partir del texto del LLM: conserva los identificadores reales y ofrece los registros recuperados cuando no haya evidencia suficiente.

Evalúa consultas representativas, erratas, paráfrasis, ambigüedades y preguntas sin respuesta. Mide la recuperación de una fuente válida entre los primeros resultados y las afirmaciones sin evidencia. Si Fuse.js ya cubre esas tareas, un generador puede aportar más costes que utilidad.

## ONNX Runtime Web, Transformers.js y los proveedores de ejecución

[ONNX Runtime Web](https://onnxruntime.ai/docs/tutorials/web/) ejecuta grafos de modelos ONNX mediante APIs de JavaScript. El modelo proporciona operadores y pesos; un proveedor implementa sus cálculos. Para lenguaje suelen hacer falta tokenizadores, configuración y preprocesamiento.

[Transformers.js](https://huggingface.co/docs/transformers.js/index) integra esa lógica para tareas como clasificación, extracción de características y generación, utilizando ONNX Runtime. Ofrece pipelines de alto nivel y permite seleccionar dispositivo y formato de pesos. Un checkpoint para Python no garantiza compatibilidad con la web.

WASM utiliza la CPU. WebGPU proporciona otra ruta para efectuar cálculos en el adaptador gráfico disponible. La viabilidad depende del navegador, controlador, contexto de seguridad, adaptador y operadores soportados.

La [especificación WebGPU](https://www.w3.org/TR/2026/CRD-webgpu-20260820/) permite que la solicitud de adaptador devuelva un valor nulo. Por tanto, comprobar que existe `navigator.gpu` no es suficiente. La selección de una ruta de ejecución debe incluir la creación de la sesión y una inferencia de prueba. Si falla WebGPU, intenta abrir una sesión WASM con el formato compatible; si también falla, conserva la búsqueda básica en vez de bloquear la aplicación. Una sesión con GPU tampoco demuestra que todos los operadores se ejecutaron en ella.

Según las [opciones de ONNX Runtime Web](https://onnxruntime.ai/docs/tutorials/web/env-flags-and-session-options.html), los hilos WASM dependen, entre otras condiciones, de que el navegador admita la ejecución multihilo y el sitio esté aislado entre orígenes. Empieza por medir una configuración sencilla. Si activas el aislamiento, comprueba los recursos de otros orígenes. Utiliza un Worker para cálculos pesados compatibles y controla errores, cancelaciones y respuestas obsoletas.

## Los pesos no representan toda la memoria

Estima el almacenamiento ideal de pesos cuantizados multiplicando parámetros por bits por parámetro y dividiendo por ocho:

| Parámetros ilustrativos | Representación de los pesos | Tamaño aritmético sin sobrecostes |
|---|---|---:|
| 100 millones | 32 bits | 400 MB |
| 100 millones | 8 bits | 100 MB |
| 500 millones | 4 bits | 250 MB |

Son megabytes decimales ideales, no tamaños medidos. El modelo real puede incluir varias precisiones, escalas, tensores auxiliares y configuración; también hay que descargar el runtime.

La [guía de cuantización de Transformers.js](https://huggingface.co/docs/transformers.js/en/guides/dtypes) contiene un ejemplo de Qwen2.5-0.5B-Instruct con `dtype: "q4"` y dispositivo WebGPU. Es un ejemplo documentado, no un modelo medido aquí. Antes de utilizarlo, comprueba la descarga real y memoria máxima.

Durante la inferencia se necesitan buffers, activaciones y quizá copias de datos entre CPU y GPU. En generación autoregresiva, la caché de claves y valores evita recomputar parte de la atención para tokens anteriores, pero ocupa memoria que depende de la arquitectura y del contexto; las [estrategias de caché de Transformers](https://huggingface.co/docs/transformers/kv_cache) explican esa contrapartida. No equivale a la caché de archivos de la aplicación.

Menos bytes no garantizan más velocidad si faltan kernels o se necesitan conversiones. Inspecciona los archivos y mide.

## Laboratorio: calcular una transformación afín en el navegador

Construimos Y = XW + b, con cuatro entradas y tres salidas conocidas, para comprobar el runtime y sus costes fijos. No interpreta lenguaje ni mide un LLM.

Reprodúcelo en una carpeta independiente con Node.js y Python. Python solo construye el archivo ONNX; el visitante no lo necesita.

```bash
python -m pip install onnx==1.20.1
npm install --save-exact onnxruntime-web@1.31.1
python modelo.py
python -m http.server 8000 --bind 127.0.0.1
```

El generador verifica el grafo. Guárdalo como `modelo.py` antes de ejecutar los dos últimos comandos.

```python title="modelo.py"
import onnx
from onnx import helper, TensorProto

W = helper.make_tensor(
    "W", TensorProto.FLOAT, [4, 3],
    [1, 0, -1,   0, 1, 1,   1, 1, 0,   -1, 2, 1]
)
b = helper.make_tensor("b", TensorProto.FLOAT, [3], [.5, -.5, 2])
graph = helper.make_graph(
    [helper.make_node("MatMul", ["X", "W"], ["M"]),
     helper.make_node("Add", ["M", "b"], ["Y"])],
    "affine",
    [helper.make_tensor_value_info("X", TensorProto.FLOAT, [1, 4])],
    [helper.make_tensor_value_info("Y", TensorProto.FLOAT, [1, 3])],
    [W, b]
)
model = helper.make_model(
    graph, ir_version=10, opset_imports=[helper.make_opsetid("", 18)]
)
onnx.checker.check_model(model)
onnx.save(model, "modelo.onnx")
```

Este módulo comprueba tres entradas, mide la primera inferencia y treinta posteriores. Usa los archivos del mismo runtime y origen. La caché contiene exclusivamente el modelo.

```javascript title="lab.mjs"
const base = "/node_modules/onnxruntime-web/dist/";
const cases = [
  { x: [1, 2, 3, 4], y: [.5, 12.5, 7] },
  { x: [0, 0, 0, 0], y: [.5, -.5, 2] },
  { x: [-1, 0, 2, -2], y: [3.5, -2.5, 1] }
];
let ort, session;
const modelURL = new URL("./modelo.onnx", location.href).href;
const ms = () => performance.now();
export async function probe() {
  if (!navigator.gpu) return { api: false, adapter: false };
  try {
    const a = await navigator.gpu.requestAdapter();
    return { api: true, adapter: !!a,
      info: a ? { vendor: a.info.vendor, architecture: a.info.architecture,
        device: a.info.device, description: a.info.description,
        fallback: a.info.isFallbackAdapter ?? null } : null };
  } catch (e) { return { api: true, adapter: false, error: String(e) }; }
}
async function check(c) {
  const X = new ort.Tensor("float32", Float32Array.from(c.x), [1, 4]);
  let Y;
  try {
    ({ Y } = await session.run({ X }));
    const result = Array.from(await Y.getData());
    if (result.length !== c.y.length ||
        result.some((v, i) => Math.abs(v - c.y[i]) > 1e-6)) {
      throw new Error("Unexpected result: " + result);
    }
    return result;
  } finally {
    X.dispose();
    Y?.dispose();
  }
}
export async function measure(provider = "wasm") {
  const t0 = ms();
  const name = provider === "webgpu" ? "ort.webgpu.min.mjs" : "ort.wasm.min.mjs";
  ort = await import(base + name);
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = base;
  const t1 = ms();
  const bytes = await (await fetch(modelURL, { cache: "no-store" })).arrayBuffer();
  const t2 = ms();
  session = await ort.InferenceSession.create(bytes, {
    executionProviders: [provider]
  });
  const t3 = ms();
  const first = await check(cases[0]);
  const t4 = ms();
  const results = [first, await check(cases[1]), await check(cases[2])];
  const warm = [];
  const warmStart = ms();
  for (let i = 0; i < 30; i++) {
    const start = ms();
    await check(cases[i % 3]);
    warm.push(ms() - start);
  }
  const warmTotal = ms() - warmStart;
  warm.sort((a, b) => a - b);
  const cache = await caches.open("affine-lab-v1");
  await cache.put(modelURL, new Response(bytes));
  return { provider, runtimeVersion: ort.env.versions.web, modelBytes: bytes.byteLength,
    importMs: t1 - t0, modelMs: t2 - t1, createMs: t3 - t2, firstMs: t4 - t3,
    warmTotalMs: warmTotal, warmP50: (warm[14] + warm[15]) / 2,
    warmP95: warm[28], warm,
    outputs: results, warmChecks: warm.length,
    resources: performance.getEntriesByType("resource")
      .map(e => ({ path: new URL(e.name).pathname, decodedBodySize: e.decodedBodySize,
        encodedBodySize: e.encodedBodySize, transferSize: e.transferSize })) };
}
export async function verifyOffline() {
  const bytes = await (await (await caches.open("affine-lab-v1")).match(modelURL))
    .arrayBuffer();
  const results = [];
  for (const c of cases) results.push(await check(c));
  return { cachedBytes: bytes.byteLength, results };
}
export async function dispose() { await session?.release(); }
```

Abre `http://127.0.0.1:8000/` y ejecuta en la consola del navegador:

```javascript
const lab = await import("/lab.mjs");
await lab.probe();
await lab.measure("wasm");
```

Sin recargar la página, activa el modo sin conexión del panel de red de DevTools y ejecuta `await lab.verifyOffline()`. Termina con `await lab.dispose()`. Si otro equipo tiene un adaptador disponible, inicia una sesión nueva en una página separada y prueba `measure("webgpu")`, registrando fallos si no puede inicializarse. No lo presentes como aceleración comprobada sin examinar su ejecución.

### Resultados observados y limitaciones

El laboratorio se ejecutó el 1 de enero de 2027 en Chromium Headless 158.0.8127.0, Linux x86-64 sobre Intel Xeon Platinum 8573C, con Python 3.12.16, ONNX 1.20.1 y ONNX Runtime Web 1.31.1. El contexto de localhost era seguro, pero no estaba aislado entre orígenes; se fijó un hilo WASM. El navegador expuso la API WebGPU, pero la solicitud de adaptador devolvió nulo. No hubo una medición de GPU.

Dos ejecuciones con contextos nuevos y servidor estático en loopback midieron tiempos de reloj de pared, con otros procesos activos. No son extrapolables a Internet ni teléfonos.

| Etapa | Primera ejecución | Segunda ejecución |
|---|---:|---:|
| Importar el módulo del runtime | 14,3 ms | 12,1 ms |
| Recuperar y leer el ONNX | 5,1 ms | 3,9 ms |
| Crear la sesión (incluida la inicialización y carga WASM) | 494,6 ms | 373,9 ms |
| Primera transformación y comprobación | 8,4 ms | 22,4 ms |

Las tres entradas produjeron los resultados esperados: [0,5; 12,5; 7], [0,5; -0,5; 2] y [3,5; -2,5; 1]. El bucle de treinta inferencias posteriores verificó cada salida. En la segunda ejecución, el bucle completo tardó 1,5 ms. La mediana individual fue 0 según el reloj, lo que refleja que la resolución de la medición es insuficiente para muchas operaciones pequeñas, no una latencia física nula.

El modelo ocupó 180 bytes. Resource Timing registró 14.927.315 bytes de cuerpo decodificado correspondientes a los componentes JavaScript y WASM del runtime, sin compresión en este servidor. Los tiempos de transferirlos con una conexión real serían diferentes. La [documentación de despliegue de ONNX Runtime Web](https://onnxruntime.ai/docs/tutorials/web/deploy.html) describe qué archivos son necesarios para los distintos proveedores y cómo reducir el tamaño de la distribución.

Con la sesión ya creada y la conexión del contexto desactivada mediante Playwright, recuperamos los 180 bytes desde Cache Storage y comprobamos nuevamente las tres inferencias. No hubo nuevas solicitudes de red. Todas las peticiones fueron al servidor estático local. No se probó una recarga offline completa ni otros modelos.

## Para texto generado, separa la espera del ritmo de salida

Mide el tiempo hasta el primer token (TTFT) desde que se solicita una generación. Registra separadamente la descarga, inicialización y procesamiento del contexto.

En la fase posterior, mide el tiempo entre tokens de salida o la tasa de tokens generados. La [referencia de métricas de inferencia de NVIDIA](https://docs.nvidia.com/nim/benchmarking/llm/metrics) distingue ambos fenómenos. Para una interfaz local, puedes registrar desde que el usuario envía la pregunta hasta el primer resultado visible y después hasta la finalización. Si la API entrega grupos de tokens por mensaje, no cuentes cada mensaje de streaming como un token.

Fija versión, cuantización, contexto, límite de salida y dispositivo; repite pruebas en frío y con sesión reutilizada. Registra tamaño, errores y memoria cuando puedas medirla. No uses `navigator.deviceMemory` como una lectura de memoria libre o VRAM. Comprueba un móvil objetivo y qué sucede al dejar la aplicación en segundo plano. El laboratorio anterior solo mide una transformación numérica, no TTFT, tokens por segundo, consumo energético ni calidad lingüística.

## Privacidad, descargas y uso sin conexión

La inferencia puede ser local aunque los pesos, WASM y código se descarguen desde otros orígenes. Verifica las solicitudes y la telemetría. La [guía de modelos propios de Transformers.js](https://huggingface.co/docs/transformers.js/en/custom_usage) documenta controles como `allowRemoteModels`, `allowLocalModels` y `localModelPath`, que permiten definir desde dónde se cargan los recursos. No almacenes secretos ni documentos privados en un paquete estático de acceso público.

Ofrece descarga explícita con tamaño, versión, progreso y opción de continuar con búsqueda textual. Versiona pesos, tokenizer, índice y runtime; invalida solo la caché afectada.

El [estándar de almacenamiento web](https://storage.spec.whatwg.org/) permite consultar una estimación de cuota mediante `navigator.storage.estimate()`, pero no garantiza que todo el espacio estimado pueda utilizarse. Los navegadores pueden eliminar datos no persistentes o denegar una escritura. Mantén separados los archivos recuperables y los documentos del usuario, y maneja los fallos como enseña [la guía de QuotaExceededError en IndexedDB](https://blog.osmanjimenez.dev/posts/pwa-quota-exceeded-indexeddb/).

Prueba la aplicación después de recargar sin conexión, no solo con los pesos ya cargados en memoria. La recuperación local de documentos debe seguir disponible si el modelo no está instalado, pierde acceso a sus archivos o no encuentra un proveedor adecuado.

Para un portafolio público, empieza con Fuse.js y respuestas estructuradas; prueba embeddings y añade generación si resuelve una tarea que las otras capas no cubren. El modelo más pequeño es el que satisface esa tarea.
