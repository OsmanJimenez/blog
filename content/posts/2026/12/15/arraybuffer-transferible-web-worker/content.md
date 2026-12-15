Si un Web Worker necesita todos los bytes y la interfaz ya terminó de usarlos, transfiere el `ArrayBuffer` con `worker.postMessage({ buffer }, [buffer])`. Si ambos lados necesitan conservar esos bytes, clona. Y si el worker solo debe ver un fragmento de un búfer compartido por varias vistas, copia ese intervalo a un búfer propio y transfiere la copia. La diferencia no es solo de rendimiento: determina quién puede seguir leyendo qué memoria después del envío.

**Prueba ejecutada:** un worker dedicado en Chromium 158.0.8127.0 recibió un valor conocido bajo tres estrategias. Se midieron los tamaños observables y se verificó qué vistas seguían disponibles en el emisor. No se midieron tiempos, memoria total del proceso, límites del navegador ni compatibilidad con otros motores.

## El caso: previsualizar un archivo sin ceder el archivo completo

Imagina un editor que cargó un archivo binario en memoria para dibujar una vista previa. El editor le pide a un worker que valide una cabecera de cuatro bytes situada en el desplazamiento 100. La interfaz sigue disponiendo del archivo para renderizar miniaturas y para lanzar nuevas validaciones. Hay, por tanto, dos requisitos distintos: que la interfaz pueda conservar el archivo y que el mensaje contenga únicamente los bytes necesarios.

El error habitual es obtener esa cabecera con `subarray(100, 104)` y suponer que `view.buffer` es una asignación nueva de cuatro bytes. En realidad, la vista solo cambia los límites de lectura que presenta al código que la usa. Su propiedad `buffer` sigue apuntando al archivo completo. Si se clonara la vista misma, el receptor también tendría acceso al búfer subyacente clonado a través de `.buffer`. Y si se transfiriera el búfer de esa vista, se desvincularía el almacenamiento que usan todas las demás vistas en el emisor.

No arregles el problema eliminando el offset del mensaje. Si el receptor interpreta los primeros cuatro bytes del búfer completo, leerá otra parte del archivo. El protocolo debe expresar si envía un intervalo dentro de un búfer mayor o si el propio búfer ya es el intervalo. El segundo contrato suele ser más práctico cuando el worker no necesita el resto: el desplazamiento siempre es cero, y la longitud del mensaje coincide con los bytes que puede leer.

## Tres opciones y sus consecuencias

| Estrategia | Acceso del emisor después de enviar | Bytes accesibles para el receptor en la prueba |
|---|---|---:|
| Clonar el búfer y enviar offset y longitud | Conserva el original y sus vistas | 1.024 |
| Transferir el búfer original y enviar offset y longitud | El búfer y las vistas quedan desvinculados | 1.024 |
| Copiar el fragmento con `slice()` y transferir su nuevo búfer | Conserva el original y sus vistas; pierde la copia enviada | 4 |

Clonar tiene sentido si el receptor necesita una copia independiente de todo el archivo. Puedes seguir mutando el original, pero no esperes que los cambios posteriores aparezcan en el worker. Si la UI necesita únicamente campos ya calculados para dibujar y el worker se quedará con el archivo durante el procesamiento, suele ser más sencillo enviarle el búfer completo y que devuelva esos campos. No hay motivo para mantener otra copia del archivo si la interfaz de verdad no la necesita.

Transferir expresa un traspaso. La serialización con transferencia desvincula el `ArrayBuffer` del emisor y el receptor obtiene otro objeto que representa los bytes. La vista tipada, por ejemplo `Uint8Array`, no es lo que va en la lista de transferencias: va su `.buffer`. El búfer debe estar incluido en el mensaje además de listado como transferible. La lista sola no crea una propiedad en el objeto que recibe el worker. Tampoco describas el comportamiento como «cero copias garantizadas»: lo que garantiza el contrato es la transferencia y la desvinculación, no un resultado medido de hardware, asignador o motor en cualquier contexto.

Copiar con `chunk.slice()` antes de transferir preserva el original y acota la entrega. Pagas una copia del fragmento, no estás prometiendo una operación gratuita. Es una buena decisión cuando quieres retener un archivo grande y entregar rangos pequeños, pero no un reflejo automático si esos rangos terminan cubriendo todo el archivo una y otra vez.

## Experimento reproducible: comprobar el dueño y el rango

Esta es una versión que puedes ejecutar en la consola de una página de prueba con una política que permita workers de URL `blob:`. Se usa un solo worker y se espera cada respuesta antes de iniciar la prueba siguiente. No lo pegues en una consola donde ya haya un procesamiento de archivos en curso. Para una aplicación real, usa un archivo de worker de tu proyecto y el mecanismo de empaquetado correspondiente, en lugar de relajar la política de contenido para aceptar el ejemplo.

```js
const url = URL.createObjectURL(new Blob([`
  onmessage = ({ data }) => {
    const { buffer, offset, size } = data;
    const chunk = new Uint8Array(buffer, offset, size);

    postMessage({
      received: buffer.byteLength,
      firstByte: chunk[0]
    });
  };
`], { type: 'text/javascript' }));

const worker = new Worker(url);

async function trial(mode) {
  const source = new ArrayBuffer(1024);
  const alias = new Uint8Array(source);
  const chunk = alias.subarray(100, 104);
  chunk.set([49, 50, 51, 52]);

  const payload = mode === 'isolated'
    ? { buffer: chunk.slice().buffer, offset: 0, size: 4 }
    : { buffer: source, offset: 100, size: 4 };

  return new Promise((resolve, reject) => {
    worker.onmessage = ({ data }) => resolve({
      mode,
      source: source.byteLength,
      alias: alias.byteLength,
      chunk: chunk.byteLength,
      ...data
    });
    worker.onerror = reject;

    worker.postMessage(
      payload,
      mode === 'clone' ? [] : [payload.buffer]
    );
  });
}

try {
  const results = [];
  for (const mode of ['clone', 'whole', 'isolated']) {
    results.push(await trial(mode));
  }
  console.table(results);
} finally {
  worker.terminate();
  URL.revokeObjectURL(url);
}
```

En las tres variantes se recibió el valor 49. Ese dato de control es importante: verificar solo tamaños habría permitido enviar cuatro bytes correctos en longitud pero equivocados en contenido. Al clonar, la vista completa seguía midiendo 1.024 bytes en el emisor y la cabecera seguía midiendo cuatro. Al transferir el original, `source.byteLength`, `alias.byteLength` y `chunk.byteLength` quedaron en cero. Al aislar el fragmento, los tamaños originales se conservaron y el worker recibió exactamente cuatro bytes.

El ejemplo muestra por qué una vista no constituye un límite de acceso. Una cosa es pasarle al worker instrucciones para que lea cuatro bytes; otra es pasarle solo esos cuatro bytes. Aislar el fragmento reduce los datos enviados, pero no hace que un worker con código no confiable se convierta en una frontera de seguridad. Es una propiedad del mensaje, no una evaluación de los permisos o las capacidades del código.

## Diseñar el protocolo antes de medir

Define un contrato por tipo de operación. Una tarea que analiza la cabecera puede tener una forma como `{ id, op: 'parse-header', bytes }`, en la que `bytes` es un `ArrayBuffer` que contiene solo la cabecera. Una tarea que hace una transformación global puede usar `{ id, op: 'transform-file', bytes }` y apropiarse de todo el archivo. No mezcles ambos casos en una función que convierta silenciosamente cualquier vista a `.buffer` sin revisar su rango. Si el componente llama a un adaptador, es mejor que el nombre distinga enviar una copia y ceder la propiedad: `inspectHeader(bytes)` y `transferFile(buffer)` prometen cosas distintas.

Comprueba el tamaño en ambos extremos. El límite del receptor evita crear vistas con offsets fuera del rango y ayuda a detectar cambios de esquema tras desplegar. El límite del emisor evita asignar fragmentos o meter demasiados bytes en cola antes de que el worker pueda responder. TypeScript describe el contrato en el código que compilas; no demuestra por sí solo que el mensaje en ejecución cumpla la forma esperada. Como mínimo, comprueba el identificador, la operación, el tipo de búfer, la longitud mínima y máxima y que cualquier offset más longitud que uses represente un intervalo válido.

Decide también cómo recuperar el estado si falla el procesamiento. Una vez que se envía correctamente una transferencia, no puedes asumir que podrás reutilizar el búfer original cuando el worker devuelva un error o se cierre. Si necesitas reintentar tras una cancelación, guarda una fuente desde la que puedas reconstruirlo (por ejemplo un `Blob` original mientras siga disponible) o no transfieras la única copia. Un mensaje con el mismo identificador no resucita bytes que el emisor ya no posee.

Para procesamiento paralelo, aplica presión hacia atrás: fija un límite de mensajes en vuelo, asigna un identificador por tarea y libera el cupo cuando haya respuesta, cancelación efectiva o error. Una interfaz que se mantiene fluida al enviar un bloque único no necesariamente seguirá así al generar cien bloques disponibles simultáneamente. Aunque la transferencia reduzca el trabajo de duplicar bytes que requiere la clonación, todavía hay que adquirir los datos, serializar el resto del mensaje, ejecutar el worker y manejar los resultados.

## Cuándo no usar una transferencia

- **Dos consumidores necesitan modificar el archivo por separado.** Clona el búfer completo si ambos requieren una copia independiente y el costo cabe en tu presupuesto. Si trabajan en rangos disjuntos, envía fragmentos independientes en vez de duplicar toda la asignación.
- **Necesitas entregar solo unos pocos valores.** Leer una cabecera pequeña y mandar los campos ya extraídos puede simplificar el contrato. Úsalo si el trabajo del hilo principal es breve, la validación es segura y al receptor no le sirven los bytes originales.
- **El archivo no cabe cómodamente en memoria.** Cargarlo entero para después transferirlo no elimina ese pico inicial. Según el caso, lee ventanas de un `Blob` con `slice()`, analiza por bloques y evita acumular toda la entrada y toda la salida al mismo tiempo. El [artículo sobre exportar CSV grandes con Blob y streaming](/posts/exportar-csv-grandes-javascript-blob-streaming/) trata la decisión complementaria: cómo evitar que la salida incremental vuelva a reunirse entera antes de escribirla.
- **Ambos hilos necesitan memoria compartida de verdad.** `SharedArrayBuffer` tiene un modelo diferente, exige condiciones de seguridad para su exposición en la Web y no convierte una aplicación en un sistema correcto sin sincronización. Una cola pequeña de mensajes y un contrato de propietario único suelen ser más fáciles de razonar. Evalúa memoria compartida solo si puedes justificar y probar el costo de esa complejidad.

## Qué medir si cambias una aplicación real

Primero prueba la corrección con un búfer conocido que tenga valores diferentes antes, dentro y después del intervalo. Verifica el primer y el último byte del rango, los bytes accesibles desde `.buffer` en el worker y el estado de todas las vistas que la UI conserva. Incluye un control donde el worker devuelve un error: si la UI pretende reintentar, comprueba que sabe reconstruir la entrada. Añade también un caso de vista vacía y otro en el que el offset apunta al final de un fragmento, porque son límites fáciles de confundir con una transferencia rota.

Después mide adquisición de bytes, tiempo hasta la respuesta, tiempo de cómputo y capacidad de la interfaz para responder mientras se procesan lotes. Un tiempo alrededor de `postMessage` y el evento `message` suma espera de cola, procesamiento y comunicación; sirve como latencia de ida y vuelta, no como medida aislada del mecanismo de transferencia. Compara las tres rutas en el navegador y el dispositivo reales con el mismo archivo, el mismo worker y el mismo grado de concurrencia. Distingue ejecuciones frías de calientes y no compares una ruta que procesa solo una cabecera con otra que analiza cada bloque del archivo.

La regla para la revisión de código es concreta: cuando veas una vista en un mensaje, pregunta **quién conserva el búfer y qué bytes quedan accesibles al otro lado**. Si la respuesta habla de cuatro bytes pero el mensaje lleva la asignación entera, el problema está en el contrato. Corregirlo suele valer más que cambiar un indicador de rendimiento sin comprobarlo.
