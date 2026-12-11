El botón «Exportar CSV» funciona en desarrollo con diez filas, pero un usuario pide sacar un historial de varios años. La primera versión forma una cadena con todo el archivo y luego crea un `Blob` para descargarla. Puedes reducir el tamaño de las cadenas temporales si serializas por bloques. Pero, si tu lista de bloques contiene todo el archivo hasta llamar a `new Blob()`, todavía no estás escribiendo de forma incremental en el destino.

Este laboratorio separa esas dos decisiones: **cómo convertir filas a bytes** y **qué hacer con los bytes a medida que salen**. El primer paso se prueba en Node con datos sintéticos; el segundo se muestra en dos adaptadores de navegador. No tendremos servidores, datos reales ni cifras de rendimiento inventadas.

## Decide el formato antes de decidir el destino

La demo usa coma como delimitador, UTF‑8 como codificación y CRLF al final de cada registro. Si una celda contiene una coma, comillas dobles o un salto de línea, se envuelve entre comillas dobles; cualquier comilla doble interna se escribe dos veces. Esta estructura sigue las convenciones del [RFC 4180](https://www.rfc-editor.org/rfc/rfc4180.html#section-2), que es informativo. La codificación UTF‑8 para datos Unicode es una decisión adicional del exportador, implementada con [TextEncoder](https://encoding.spec.whatwg.org/#interface-textencoder).

¿Por qué pedir celdas de texto en vez de convertir cualquier tipo con `String()`? Porque lo que se exporta es un contrato con quien importa el archivo. Para una fecha, tienes que decidir si es una fecha civil o un instante y cómo representarla. Para un identificador con ceros a la izquierda, debes preservar el texto y considerar que alguna hoja de cálculo puede inferir otro tipo al importarlo. Para un dato faltante, define si equivale a una celda vacía y no dejes que termine con el texto literal «undefined».

Tampoco conviene meter encabezados dentro de la función de serialización. El encabezado es la primera fila y debe tener el mismo ancho que las demás. Así el mismo código sirve para archivos con o sin encabezado y un conjunto vacío no genera un salto de línea solitario. La elección de si quieres un archivo vacío o solo un encabezado queda en la fuente de filas.

Es importante no confundir el CSV con el importador. Cambiar coma por punto y coma o incorporar una marca UTF‑8 al comienzo puede ser útil para una aplicación concreta, pero cambia los bytes del archivo y puede sorprender a otras herramientas. Esta demo no hace ninguno de los dos cambios. Si tu consumidor necesita alguno, prueba el archivo en ese programa y ofrece un perfil de exportación separado, en vez de variar el formato con el idioma del navegador.

## Laboratorio: un generador de bytes

Guarda el siguiente módulo como `csv.mjs`. Acepta tanto un iterable de filas como un iterable asíncrono. Emite bloques de hasta 64 KiB por defecto, independientemente de si una fila cabe en uno o cruza varios. Un bloque emitido no se vuelve a usar como buffer de escritura: si lo guardas para un Blob, otra iteración no puede cambiar sus bytes.

```js
const encoder = new TextEncoder();

function field(value) {
  if (typeof value !== "string") throw new TypeError("Se esperaba texto");
  return /[",\r\n]/.test(value)
    ? '"' + value.replaceAll('"', '""') + '"'
    : value;
}

export async function* csvChunks(rows, columns, batchBytes = 64 * 1024) {
  if (!Number.isInteger(batchBytes) || batchBytes < 1) {
    throw new RangeError("Tamaño de bloque inválido");
  }
  if (!Number.isInteger(columns) || columns < 1) {
    throw new RangeError("Número de columnas inválido");
  }

  let buffer = new Uint8Array(batchBytes);
  let used = 0;
  for await (const row of rows) {
    if (!Array.isArray(row) || row.length !== columns) {
      throw new TypeError("Ancho de fila inesperado");
    }
    const bytes = encoder.encode(Array.from(row, field).join(",") + "\r\n");
    let offset = 0;
    while (offset < bytes.length) {
      const count = Math.min(batchBytes - used, bytes.length - offset);
      buffer.set(bytes.subarray(offset, offset + count), used);
      used += count;
      offset += count;
      if (used === batchBytes) {
        yield buffer;
        buffer = new Uint8Array(batchBytes);
        used = 0;
      }
    }
  }
  if (used) yield buffer.subarray(0, used);
}
```

El bloque es un límite de **transporte**, no un límite para todo el proceso. El código todavía serializa y codifica una fila completa antes de copiar sus bytes. Si permites una sola celda de tamaño arbitrario, esa celda puede dominar el uso de memoria aunque produzca bloques de 64 KiB. Para una tabla de aplicación, decidiría un máximo razonable por fila en la capa que genera los datos. Para un exportador que deba aceptar celdas enormes, cambiaría el serializador para emitir también los campos en trozos.

Los límites de bloque tampoco tienen significado en CSV. Puedes cortar un CRLF o los cuatro bytes de un emoji y seguir produciendo un archivo válido, porque el destino recibe los bytes en orden. Si muestras una previsualización de texto, no decodifiques cada bloque de forma independiente: conserva el estado del decodificador entre lecturas. La prueba de Unicode fuerza bloques de un byte precisamente para romper esa suposición.

## Dos destinos, dos comportamientos

La ruta de descarga clásica usa un objeto Blob. Evita crear una sola cadena del tamaño del archivo, pero conserva una lista de bloques que representa toda la salida antes de iniciar la descarga. La [especificación de File API](https://www.w3.org/TR/FileAPI/#constructorBlob) describe cómo se construye el Blob a partir de sus partes; no promete cuánta memoria asignará cada motor ni cuándo la recuperará. Usa un presupuesto de bytes como decisión de producto, no como cifra de memoria del navegador.

Este adaptador pide un máximo explícito y propone devolver un enlace visible, listo para que la persona pulse «Descargar». Tras generar un archivo nuevo, o al desmontar la vista, revoca la URL anterior cuando ya no sea necesaria. Evita revocar sincrónicamente al hacer clic: la descarga podría no haber empezado a consumirla.

```js
import { csvChunks } from "./csv.mjs";

export async function makeCsvDownload(rows, columns, maxBytes) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) {
    throw new RangeError("Se requiere un presupuesto de descarga válido");
  }
  const parts = [];
  let total = 0;
  for await (const bytes of csvChunks(rows, columns)) {
    total += bytes.byteLength;
    if (total > maxBytes) throw new Error("La descarga supera el límite");
    parts.push(bytes);
  }

  const blob = new Blob(parts, { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  return { url, total, dispose: () => URL.revokeObjectURL(url) };
}
```

El otro adaptador usa un archivo elegido por el usuario. Llama a `saveRows` directamente desde el clic y pasa una fuente perezosa; no esperes primero a generar o cargar las filas. Según la [guía de File System Access de Chrome](https://developer.chrome.com/docs/capabilities/web-apis/file-system-access), abrir el selector requiere un contexto seguro y activación del usuario. No des por hecho que está disponible en todos los navegadores ni en todos los contextos embebidos.

```js
import { csvChunks } from "./csv.mjs";

export async function saveRows(rows, columns, signal) {
  if (typeof window.showSaveFilePicker !== "function") {
    throw new Error("En este contexto no está disponible el selector");
  }

  const handle = await window.showSaveFilePicker({
    suggestedName: "exportacion.csv",
    types: [{ description: "CSV", accept: { "text/csv": [".csv"] } }]
  });
  signal?.throwIfAborted();
  const writer = await handle.createWritable();
  let sent = 0;
  try {
    for await (const block of csvChunks(rows, columns)) {
      signal?.throwIfAborted();
      await writer.write(block);
      sent += block.byteLength;
    }
    signal?.throwIfAborted();
    await writer.close();
    return sent;
  } catch (error) {
    await writer.abort().catch(() => {});
    throw error;
  }
}
```

La diferencia está en `await writer.write(block)`: el consumidor no pide el bloque siguiente hasta que la escritura anterior resuelva. Sin esa espera, podrías acumular una cola de promesas y buffers aunque la API sea un stream. Esa espera modela el control de presión descrito por el [estándar Streams](https://streams.spec.whatwg.org/#pipe-chains). Tampoco equivale a confirmar que el archivo terminó: el código solo devuelve éxito después de que `close()` resuelva. Que tu aplicación no retenga bloques pasados no dice cómo el navegador gestiona el destino temporal o cómo el sistema operativo guarda el archivo.

En una pantalla real, separaría tres desenlaces: la persona cerró el selector sin elegir, canceló con la exportación en curso o falló una escritura. No iniciaría una descarga alternativa al cerrar el selector; pudo ser una decisión intencional. Con este adaptador, la cancelación es cooperativa: espera hasta que la fuente entregue el siguiente bloque o la escritura en curso resuelva. Si las filas vienen de una API paginada, propaga la misma señal hasta esa API para poder cancelar también la espera de datos. No prometas detener una operación de disco que ya se está cerrando.

## Las pruebas no necesitan navegador

Guarda este archivo como `csv.test.mjs` al lado de `csv.mjs` y ejecuta `node --test csv.test.mjs`. La función `collect` acumula los bloques deliberadamente: compara casos pequeños con un texto esperado. No es el camino que se usaría para exportar un archivo grande.

```js
import assert from "node:assert/strict";
import { test } from "node:test";
import { csvChunks } from "./csv.mjs";

async function collect(rows, columns, bytes) {
  const chunks = [];
  for await (const chunk of csvChunks(rows, columns, bytes)) chunks.push(chunk);
  return { chunks, text: Buffer.concat(chunks).toString("utf8") };
}

test("comas, comillas y celdas vacías", async () => {
  const { text } = await collect([["a,b", '"hola"', ""]], 3, 8);
  assert.equal(text, '"a,b","""hola""",\r\n');
});

test("CR, LF y CRLF embebidos se conservan", async () => {
  const { text } = await collect([["a\rb", "c\nd", "e\r\nf"]], 3, 5);
  assert.equal(text, '"a\rb","c\nd","e\r\nf"\r\n');
});

test("Unicode conserva bytes aunque un carácter cruce bloques", async () => {
  const { chunks, text } = await collect([["Bogotá", "📝", "e\u0301"]], 3, 1);
  assert.equal(text, "Bogotá,📝,e\u0301\r\n");
  assert.ok(chunks.length > 10 && chunks.every(c => c.length === 1));
});

test("fuente asíncrona y bloque final incompleto", async () => {
  async function* rows() { yield ["uno"]; yield ["dos"]; }
  const { chunks, text } = await collect(rows(), 1, 6);
  assert.equal(text, "uno\r\ndos\r\n");
  assert.deepEqual(chunks.map(c => c.length), [6, 4]);
});

test("exportación vacía y entradas inválidas", async () => {
  assert.deepEqual(await collect([], 2, 2), { chunks: [], text: "" });
  await assert.rejects(collect([["uno"]], 2, 2), /Ancho/);
  await assert.rejects(collect([[2]], 1, 2), /texto/);
  await assert.rejects(collect([Array(1)], 1, 2), /texto/);
  await assert.rejects(collect([], 2, 0), /bloque/);
});
```

Ejecuté estas cinco pruebas con Node v24.24.0, cargando el mismo módulo en memoria. Pasaron las cinco: comas, comillas y celdas vacías; CR/LF/CRLF dentro de celdas; Unicode separado entre bloques; fuente asíncrona y bloque final; y entradas vacías o inválidas. No ejecuté el selector de archivos, la descarga Blob, ni medí la memoria o el tiempo de un navegador.

## Qué probar después con archivos grandes

Primero usaría una fuente que genere datos bajo demanda, no un arreglo preparado de antemano. Si la prueba crea un millón de objetos antes de llamar al visor, mide en buena parte esa asignación inicial. Para un caso sintético reproducible, prueba un generador de tres columnas como este:

```js
export function* syntheticRows(count) {
  yield ["id", "ciudad", "descripción"];
  for (let i = 0; i < count; i++) {
    yield [String(i), "Bogotá", 'Prueba, "lote" ' + (i % 101)];
  }
}
```

Compara ambos destinos con el mismo generador y la misma cantidad de filas. Crea un generador nuevo en cada prueba: un generador agotado produce cero filas y podría darte una descarga engañosamente rápida. Para comprobar la salida, cuenta registros con un lector CSV real. Dividir por líneas falsea los resultados en cuanto haya un salto embebido en una celda. Si necesitas comparar exactamente los dos archivos, calcula su hash con una herramienta que lea desde disco por bloques y evita reunirlos de nuevo en memoria solo para verificarlos.

Haría luego cuatro comprobaciones en un navegador de escritorio y otro móvil donde se espera que funcione el producto:

1. **Archivo pequeño y archivo grande:** verifica apertura, bytes de salida, ancho de todas las filas y distinción entre el encabezado y los registros.
2. **Destino no disponible y cancelación:** prueba un navegador sin selector, cerrar el diálogo y cancelar durante la escritura. El texto de la interfaz debe corresponder al caso, no mostrar «Exportado» para los tres.
3. **Fuente lenta o con fallo:** añade una espera entre grupos de filas y provoca un error a mitad de camino. Comprueba que la barra no avance por filas que todavía no se escribieron y que la aplicación no ofrezca como completo un CSV incompleto.
4. **Respuesta de la interfaz:** inicia la exportación mientras desplazas una lista o cambias de vista. Graba una traza y compara las tareas largas y la memoria bajo el mismo entorno. No uses una sola captura ni conviertas la duración total en sinónimo de fluidez.

Si falta un total confiable, muestra bytes procesados o filas confirmadas en lugar de inventar un porcentaje. Si sí tienes el total, evita que la interfaz llegue a «100 %» antes de cerrar el archivo. Las métricas de progreso muestran lo que el adaptador sabe; no prometen que el destino ya esté listo para abrirse. Si la fuente cambia durante la paginación, también necesitas un cursor o contrato estable para que una exportación larga no salte o repita registros cuando aparezcan filas nuevas.

## Qué opción elegir

| Situación | Ruta inicial |
| --- | --- |
| Exportación pequeña, con presupuesto claro y compatibilidad amplia | Blob con límite; ofrece un enlace de descarga cuando esté listo. |
| Exportación extensa con selector de archivos disponible | Itera la fuente y escribe bloques de uno en uno. |
| No hay selector y el volumen rebasa el presupuesto | Filtra por fecha u otro criterio; si ofreces archivos separados, incluye encabezado en cada uno. |
| La interfaz se traba aunque el destino reciba bloques | Perfila antes de cambiar la arquitectura; si serializar es el problema, considera un worker con una cola acotada. |

Un worker no corrige la retención de todos los bloques en el método Blob. Tampoco arregla un productor que primero materializa todas las filas y luego las copia a otro hilo. Si lo incorporas, limita cuántos bloques pueden estar pendientes y pide otro solo cuando el consumidor esté listo. En un exportador puramente local, no usaría automáticamente un servidor de respaldo: aunque el problema sea de memoria, enviar los datos fuera del dispositivo es un cambio de privacidad. Lo ofrecería solo como otro modo, explicado y autorizado.

Esta forma de medir separa **entrada**, **trabajo temporal** y **salida retenida**, una distinción que también importa al [procesar archivos en el navegador](/posts/procesar-pdf-imagenes-videos-navegador-limites/). La decisión útil no es «Blob nunca» ni «stream siempre». Es saber si tu exportación necesita retener todos sus bytes y comprobar que el destino, no solo el generador, respete ese límite.
