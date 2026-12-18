Si estás leyendo un archivo en Node.js para escribirlo en un destino lento, no conectes un evento `data` a un `write()` que ignora su resultado. Usa `pipeline()` para encadenar etapas y esperar que la salida termine. En un laboratorio con Node.js 24.24.0, un destino detenido en su primera escritura hizo que se pidieran dos de doce objetos antes de esperar. Con el destino libre llegaron los doce; al cancelar o provocar el fallo de la primera escritura no llegó ninguno y el generador de origen se cerró.

Lo que se probó fue una cola de objetos en memoria. No se midieron megabytes por segundo ni se verificó persistencia en disco. El caso importa porque separa tres preguntas que parecen una sola: cuánto puede adelantar el productor, cómo comunica su error el consumidor y qué recursos siguen vivos cuando el proceso se abandona.

## Qué significa que el destino no pueda recibir más

En una aplicación que convierte registros de un inventario, leer y transformar pueden ser operaciones rápidas, mientras la salida recibe los datos a una velocidad variable. Si los tres pasos se ejecutan con una cola sin límite, el trabajo se acumula delante de la escritura lenta. La interfaz puede seguir respondiendo un rato, aunque lo único que ha mejorado sea la cantidad de cosas pendientes. Cuando el proceso se termine por falta de memoria, la cola acumulada no habrá sido nunca una salida válida.

La [documentación de streams de Node.js 24.24.0](https://nodejs.org/download/release/v24.24.0/docs/api/stream.html) describe el punto de señalización: `writable.write(chunk)` puede devolver `false`. Ese valor no quiere decir que se pierda el fragmento: el destino ya lo aceptó para escribirlo o guardarlo en su cola. Significa que no debes seguir enviando hasta que el destino pueda aceptar más, normalmente cuando emita `drain`. Reenviar el mismo fragmento al recibir `false` puede duplicarlo. Continuar escribiendo todos los demás acaba trasladando el problema a la memoria.

`highWaterMark` es un umbral, no una garantía de límite global. Cada extremo puede acumular su propio trabajo. En modo objetos una unidad es un objeto, no un byte; un registro de tres campos y un objeto que conserve una imagen pueden ocupar una unidad cada uno. Incluso en modo bytes, un fragmento suficientemente grande puede superar el umbral por sí solo. Si una etapa crea todos los resultados antes de entregarlos, la cola de salida no limita el costo de haberlos creado.

## Un laboratorio que no depende de un temporizador lento

Guarda este código como `prueba.mjs` y ejecútalo con `node prueba.mjs`. La primera escritura se retiene con una promesa. La prueba espera a que ese punto se alcance y cede un turno al lazo de eventos. No usa una espera de duración supuestamente suficiente para asumir que el destino ya empezó.

```js title="prueba.mjs"
import assert from 'node:assert/strict';
import { Readable, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

async function prueba(modo) {
  const cancel = new AbortController();
  const entrada = Array.from({ length: 12 }, (_, i) => i);
  const salida = [];
  let leidos = 0, liberado = false;
  let iniciar, resolver;
  const primera = new Promise(r => { iniciar = r; });
  const compuerta = new Promise(r => { resolver = r; });
  function* producir() {
    try {
      for (const n of entrada) { leidos++; yield n; }
    } finally { liberado = true; }
  }
  const origen = Readable.from(producir(), { highWaterMark: 1 });
  const destino = new Writable({
    objectMode: true, highWaterMark: 1,
    write(n, _, done) {
      if (n === 0) {
        iniciar();
        compuerta.then(() => {
          if (this.destroyed) return done();
          if (modo === 'error') return done(new Error('falló destino'));
          salida.push(n); done();
        });
      } else { salida.push(n); done(); }
    },
  });
  const fin = pipeline(origen, destino, { signal: cancel.signal });
  await primera;
  await new Promise(r => setImmediate(r));
  const antes = leidos;
  assert.ok(antes > 0 && antes < entrada.length);
  assert.deepEqual(salida, []);
  if (modo === 'abort') {
    cancel.abort();
    await assert.rejects(fin, { name: 'AbortError' });
    resolver();
  } else {
    resolver();
    if (modo === 'error') await assert.rejects(fin, /falló destino/);
    else await fin;
  }
  assert.deepEqual(salida, modo === 'ok' ? entrada : []);
  assert.ok(liberado);
  if (modo !== 'ok') assert.ok(origen.destroyed && destino.destroyed);
  console.log(modo, { antes, entregados: salida.length, liberado });
}
for (const modo of ['ok', 'abort', 'error']) await prueba(modo);
```

En las tres ejecuciones locales `antes` fue 2 y `liberado` fue `true`. El caso normal entregó 12 objetos en el orden del origen; los otros dos entregaron cero y destruyeron ambos extremos. El cero no es una propiedad general de `pipeline()`: aquí el fallo o la cancelación ocurrieron antes de que el primer objeto fuera agregado a la salida. Si el destino había guardado seis registros antes del error, esos registros podrían seguir guardados.

No conviertas el dos en una regla universal. Viene de ese generador, ese destino, sus umbrales y esa versión. Lo que afirma la prueba es que todavía queda trabajo sin solicitar mientras el primer objeto espera, que la salida se completa después de liberar la compuerta y que ambos fallos cierran las etapas. Para tu adaptador real agrega una prueba donde el error se produce después de varias escrituras. Observa qué quedó publicado y quién tiene que eliminarlo o reconciliarlo.

## Propaga el error al lugar que decide qué queda visible

Con el [contrato de `pipeline()`](https://nodejs.org/download/release/v24.24.0/docs/api/stream.html#streampromisespipeline) puedes usar un único `await` para saber si el encadenamiento terminó normalmente. Si falla una transformación, no basta con escribir el error en el registro y esperar que el resto se complete. Deja que el fallo llegue al consumidor de la promesa, donde puedes descartar una salida parcial o decidir si tiene sentido repetir la operación. Registra la causa una vez y evita que un error durante la limpieza oculte la causa original.

Para un archivo que no deba aparecer incompleto, escribe en una ruta temporal propia y publica el destino solo al terminar. En un flujo real hay que elegir si se permite reemplazo, verificar la semántica de la plataforma y limpiar únicamente el temporal que se creó para ese trabajo. Un cambio de nombre dentro del mismo sistema de archivos ayuda a separar el nombre temporal del final, pero no vuelve duradero el contenido ante cualquier caída ni equivale por sí mismo a un guardado transaccional. Si el producto exige durabilidad frente a pérdida de energía, esa prueba no la reemplaza.

Con una salida que ya está viajando por HTTP, no siempre puedes devolver una respuesta alternativa. Una vez enviadas las cabeceras y parte del cuerpo, no hay un segundo código de estado que pueda corregir el primero. Además, la destrucción de una etapa puede cerrar el socket. Si necesitas responder con un error claro antes de empezar, realiza las comprobaciones que conoces por adelantado; si la respuesta debe confirmar integridad al final, define cómo detectará el cliente un cuerpo incompleto. Terminar el stream significa que Node completó el trabajo de esa cadena, no que el cliente remoto interpretó o conservó todos los datos.

## Cancelar una cadena no vuelve cancelable cada operación

La opción `signal` hace que la cadena rechace con `AbortError` cuando se cancela. Sirve para conectar la decisión de abandonar un trabajo con el cierre de los streams, pero no convierte automáticamente cualquier promesa iniciada dentro de ellos en una operación cancelable. Si una etapa espera una consulta que no observa la señal, esa consulta puede seguir viva después de que el resto se cierre. Si haces una transformación mediante un generador asíncrono dentro de la cadena, acepta la señal que recibe y pásala a los clientes que la admiten.

Sí separaría el cierre de Node y el cierre del recurso en una prueba de integración. Por ejemplo, comprueba que el origen deja de pedir páginas; después comprueba, por separado, que el cliente de datos devuelve su conexión o deja de atender la petición en curso según su contrato. En el ejemplo, la compuerta pertenece al laboratorio y la resolución explícita del final evita dejar la prueba pendiente. En una aplicación, los temporizadores, escuchas y recursos externos deben tener un propietario real que pueda liberarlos aunque no se invoque la escritura siguiente.

Una fecha límite puede aplicarse a toda la operación o solo a un tramo. Si una persona cierra la vista, la cancelación puede venir de esa decisión; si los datos ya son necesarios para otro destino, detener una sola vista no tiene por qué cerrar un productor compartido. Antes de pasar una señal, identifica quién la posee. Un controlador global para todos los trabajos provoca que un fallo aislado tenga efectos fuera de su propio encargo. Para comparar casos, conserva una razón de cancelación en la capa que la originó en vez de deducirla solo del nombre de la excepción.

## Alternativas y una medición que sí tomaría

Una tubería de pocas piezas puede escribirse manualmente con `for await`, `write()` y la espera de `drain`. Tiene sentido si necesitas un protocolo que confirme cada registro antes de pedir el siguiente, o si el resultado de una etapa decide qué fuente abrir después. Sin embargo, entonces también te toca propagar errores que ocurran mientras esperas, cerrar el origen si el destino deja de responder y esperar el final del destino. Si solo quieres mover y transformar una secuencia, esa responsabilidad ya está cubierta por `pipeline()`. Para una colección pequeña que ya cabe en memoria y necesita una operación global, como ordenar todos los registros, una lista puede ser más clara que fingir que el proceso es incremental.

En una prueba de servicio no empezaría comparando tiempos con un único archivo. Empieza con una salida que puedas detener, como en el ejemplo, y contabiliza cuántos registros pidió el origen antes de que se liberara la escritura. Luego prueba registros uniformes y registros cuyo tamaño varíe mucho. Observa tanto los objetos en espera como los bytes retenidos cuando corresponda, y mira si el uso de memoria crece a lo largo de varias operaciones consecutivas. Un productor que solo emite después de que se le solicite y uno que mantiene una cola propia pueden comportarse de manera muy distinta aunque compartan el mismo `highWaterMark`.

Aísla qué cambio quieres evaluar. Ajustar simultáneamente el umbral, el tamaño de los fragmentos y la concurrencia de una etapa impide saber cuál resolvió el cuello de botella. Usa el mismo origen y la misma política de trabajo en cada corrida. Un valor más alto puede reducir esperas en marcos pequeños, pero cuesta más cuando varios trabajos activos lo multiplican. Si el origen entrega pocos objetos de gran tamaño, controlar la cantidad de objetos puede no proteger la memoria; reduce el tamaño de las unidades o especifica un límite independiente de bytes.

Finalmente, dispara una cancelación antes de la primera salida y otra después de varias escrituras. Comprueba el cierre de recursos y las salidas parciales en ambos casos. Si un reintento puede repetir efectos ya confirmados, la solución es una política explícita de reanudación, deduplicación o descarte, no llamar dos veces a la misma tubería con streams parcialmente usados. La revisión clave es decidir qué debe dejar de crecer cuando se frena el consumidor y qué debe sobrevivir cuando la cadena termina con error. Cuando esas dos respuestas están claras, puedes comprobarlas por separado.

La cancelación de la [petición HTTP con AbortSignal](/posts/node-fetch-timeout-abortsignal/) y la de la tubería deben pertenecer al ciclo de vida de la misma operación cuando una alimenta a la otra. La primera puede terminar la recepción, pero no renombra un archivo temporal ni determina qué filas aceptó el destino. En una integración con archivos, escribir a una ruta temporal y publicar el nombre final solo tras completar y comprobar la salida puede evitar que otra parte del programa consuma un artefacto incompleto. Prueba también que la ruta de error elimina ese temporal según tu política y no borra un resultado anterior que ya estaba confirmado.

## Fuentes

- [Node.js 24.24.0: API de streams y control de cola](https://nodejs.org/download/release/v24.24.0/docs/api/stream.html)
- [Node.js 24.24.0: pipeline con promesas y señales](https://nodejs.org/download/release/v24.24.0/docs/api/stream.html#streampromisespipeline)
