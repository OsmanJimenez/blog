Si `JSON.parse()` lanza `Unexpected end of JSON input` durante el streaming de Ollama, no asumas que el servidor envió JSON inválido. Una lectura de la red puede llevar media línea, varias juntas o solo la primera mitad de los bytes de un emoji. Acumula el texto que decodificas, separa los registros por salto de línea y espera un evento con `done: true` antes de marcar la respuesta como completa. Un HTTP 200 solo dice que llegaron los encabezados de una respuesta exitosa; no garantiza que el modelo haya terminado de emitir.

**Qué se probó:** Node.js 24.24.0, flujos sintéticos de bytes con fragmentos de 1, 7 y 8.192 bytes, CRLF, línea vacía, carácter multibyte partido y último registro sin salto de línea. También se verificaron errores del protocolo, fin sin evento terminal, JSON truncado, UTF-8 inválido, límite por registro y cancelación del lector. **Qué no se probó:** un proceso real de Ollama, tiempos de inferencia, CORS ni el comportamiento visual de un frontend. Las pruebas aíslan el lector; no son una medición de rendimiento.

## Una llegada de bytes no equivale a un evento

En los endpoints nativos que transmiten por streaming, como `/api/generate`, la [API de Ollama](https://docs.ollama.com/api/streaming) usa NDJSON: una secuencia de objetos JSON delimitados por saltos de línea. Es distinto de recibir un solo documento JSON y también de Server-Sent Events, cuyo formato tiene campos como `data:`. Si tu app sirve varios proveedores, decide el parser por contrato de endpoint y tipo de respuesta; que todos impriman palabras de forma progresiva no significa que hablen el mismo formato.

Hay tres fronteras independientes. La primera es el transporte: un fragmento puede terminar en cualquier byte, incluso entre los cuatro bytes de un emoji UTF-8. La segunda es el registro: el texto que acabas de decodificar puede contener dos líneas y parte de una tercera. La última es la aplicación: un registro completo y válido puede traer una pieza de texto, un error o la marca terminal. Confundir la frontera del transporte con la de aplicación genera fallos que aparecen solo con determinados textos o tamaños de respuesta.

Imagina un generador que escribe «rápido 🚀» y luego « y claro». Con el flujo dividido de un byte en un byte, decodificar cada lectura como si fuera un archivo independiente puede reemplazar caracteres partidos. Unir todas las cadenas resultantes después no recupera bytes que el decodificador ya descartó. Por eso el lector conserva **un** `TextDecoder` por respuesta, llama a `decode(value, { stream: true })` mientras llegan bytes y llama una última vez a `decode()` al alcanzar el fin. El modo `fatal` hace visible UTF-8 inválido en lugar de sustituirlo silenciosamente por U+FFFD. Eso es coherente con mostrar un fallo claro; si tu producto permite mostrar texto dañado, define explícitamente otra política y no la confundas con éxito íntegro.

## Lector mínimo para /api/generate

El código separa el lector general de líneas del consumidor que conoce `response` y `done`. La distinción importa: para `/api/chat`, el contenido usa otra forma y este consumidor lo rechazaría; el lector de líneas se puede conservar con otro adaptador.

~~~js
export async function* readNDJSON(body, maxRecord = 262144) {
  const reader = body.getReader();
  const utf8 = new TextDecoder('utf-8', { fatal: true });
  let pending = '', eof = false;
  const parse = line => {
    if (line.length > maxRecord) throw new Error('Registro demasiado largo');
    return line.trim() ? JSON.parse(line) : undefined;
  };
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) eof = true;
      pending += done ? utf8.decode() : utf8.decode(value, { stream: true });
      let nl;
      while ((nl = pending.indexOf('\n')) !== -1) {
        const line = pending.slice(0, nl);
        pending = pending.slice(nl + 1);
        const event = parse(line);
        if (event !== undefined) yield event;
      }
      if (pending.length > maxRecord) throw new Error('Registro demasiado largo');
      if (done) {
        const last = parse(pending);
        if (last !== undefined) yield last;
        break;
      }
    }
  } finally {
    if (!eof) await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export async function consumeGenerate(body, onText) {
  for await (const e of readNDJSON(body)) {
    if (!e || typeof e !== 'object' || Array.isArray(e)) {
      throw new Error('Evento inválido');
    }
    if (typeof e.error === 'string') throw new Error(e.error);
    if (typeof e.done !== 'boolean' || typeof e.response !== 'string') {
      throw new Error('Evento inesperado para /api/generate');
    }
    if (e.response) onText(e.response);
    if (e.done === true) return e;
  }
  throw new Error('Respuesta truncada: falta done:true');
}
~~~

Al leer un salto, solo se despacha el registro anterior. El resto se queda en `pending`. Un documento JSON puede representar saltos dentro de las cadenas, pero en el flujo serializado esos saltos están escapados; no son los separadores físicos que busca el lector. `JSON.parse()` tolera el retorno de carro al final de una línea CRLF. En EOF el lector permite un último registro completo sin salto como decisión explícita; un fragmento que todavía no es JSON vuelve a fallar. Esa tolerancia es útil en un cliente controlado, pero no sustituye corroborar la presencia de `done: true`.

La protección `maxRecord` está en unidades UTF-16 de una cadena JavaScript, no en bytes de red ni en palabras del modelo. Impide acumular indefinidamente un registro sin salto en el caso habitual, pero **no** limita cuánto asigna en memoria una sola lectura: primero se decodifica el fragmento. Si el servidor lo opera un tercero o se necesita un límite estricto por bytes, es otro requisito de diseño. Controla el tamaño del cuerpo y de la línea antes de parsear, y revisa el máximo útil para tus respuestas, herramientas y clientes. Además, concatena texto en bloques o limita el tamaño visible si una conversación puede crecer mucho; limitar cada registro no limita la suma de todos.

`onText` se llama antes de devolver el evento terminal para no descartar el texto que pudiera llegar junto a él. La función devuelve el último objeto, disponible para extraer las métricas o razones de fin pertinentes al contrato. Al salir temprano de un generador que no agotó el flujo, se cancela el lector y se libera el bloqueo. Cancelar la lectura del lado cliente no demuestra por sí solo que se haya detenido la inferencia en el servidor. Si eso importa, pruébalo separadamente con un proceso real y observa el trabajo del servidor tras la desconexión.

## Reproduce la separación por bytes

Guarda el código como `lector.mjs`. Este control reduce la entrada a trozos, no a cadenas JavaScript ya decodificadas. Así reproduce de verdad el corte dentro del emoji:

~~~js
import assert from 'node:assert/strict';
import { consumeGenerate } from './lector.mjs';

const event = (response, done = false) => JSON.stringify({ response, done });
const bytes = new TextEncoder().encode(
  event('rápido 🚀') + '\r\n\n' + event(' y claro') + '\n' + event('', true)
);

for (const width of [1, 7, 8192]) {
  const stream = new ReadableStream({
    start(controller) {
      for (let i = 0; i < bytes.length; i += width) {
        controller.enqueue(bytes.slice(i, i + width));
      }
      controller.close();
    }
  });
  const chunks = [];
  const end = await consumeGenerate(stream, text => chunks.push(text));
  assert.equal(chunks.join(''), 'rápido 🚀 y claro');
  assert.equal(end.done, true);
}
~~~

Para corroborar el camino negativo, alimenta un primer evento válido seguido de `{"error":"generación falló"}`: el callback ya habrá recibido una parte y la promesa debe rechazar. Luego prueba un primer evento válido sin terminal. Ambos dejan texto parcial, pero por motivos distintos. Un error explícito es evidencia de un fallo del servidor; terminar sin marca revela que el cliente no puede confirmar la finalización, aunque todas las líneas anteriores fueran válidas. Por separado, `{"done"` sin completar debe fallar en la sintaxis, y un byte UTF-8 huérfano como `0xC3` debe fallar al cerrar el decodificador. El caso de límite se probó con seis caracteres sin salto y un máximo de cinco. Ningún control requiere un modelo, credenciales ni acceso a una base de datos.

## De la consola a la interfaz

Antes de pasar un cuerpo de `fetch()` al lector, comprueba el estado HTTP, que `body` exista y que el tipo de contenido corresponda al formato negociado. Ollama distingue [errores HTTP](https://docs.ollama.com/api/errors) de errores que ocurren a mitad de streaming: en el segundo caso, ya no puede cambiar el estado enviado al principio y emite un registro de error. Si tu proxy transforma ese cuerpo en HTML o en JSON no transmitido, no intentes rescatarlo con el parser NDJSON como si fuera válido; detecta el contrato incorrecto y registra el tipo esperado y el recibido, no el prompt ni el cuerpo completo.

En la vista conviene distinguir al menos «generando», «completado», «interrumpido» y «cancelado». El texto acumulado no debe saltar a «completado» porque desapareció el indicador de red. Puedes mantener visibles las frases parciales con un aviso o descartarlas según el flujo; lo importante es no guardarlas como respuesta definitiva si falta la confirmación. Si la persona cancela y abre una segunda petición, asocia la actualización visual con el ID de la petición que sigue activa. Cancelar una lectura y comprobar que la actualización aún pertenece al turno actual son controles distintos.

Evita llamar al render completo por cada fragmento recibido. El transporte no tiene ritmo fijo y un solo paquete puede entregar muchos registros; la interfaz puede agrupar actualizaciones con un intervalo corto o por fotograma, siempre que no oculte el cierre y preserve la secuencia. Prueba mensajes con tildes, emojis y fragmentos de código, y separa el tiempo al primer texto del tiempo al final. Para interpretar métricas de inferencia, consulta [cómo medir latencia y tokens por segundo en Ollama](/posts/ollama-medir-tokens-segundo-latencia/); mejorar el lector no equivale a acelerar el modelo.

## Cuándo desactivar streaming

Si el resultado solo puede usarse como una unidad, por ejemplo un informe que se valida entero antes de mostrarlo, enviar `"stream": false` puede ser mejor. Reduce estados intermedios y el consumidor lee un JSON único, a cambio de esperar a que el servidor termine. Si lo importante es que la persona vea pronto texto, tenga una cancelación clara o siga un resultado largo, el modo NDJSON vale la complejidad. Para una aplicación multiplataforma, haz que cada adaptador traduzca el protocolo de su servidor a eventos de UI comunes; no le pidas al componente visual que distinga un objeto JSON, una línea NDJSON y un evento SSE.

El criterio de salida es observable: una misma secuencia produce las mismas palabras con distintos cortes de bytes, un 200 sin `done:true` no se presenta como éxito, y un error a mitad de respuesta deja un estado comprensible. Con eso el lector mide lo que realmente recibe, no lo que esperaba que cada paquete contuviera.
