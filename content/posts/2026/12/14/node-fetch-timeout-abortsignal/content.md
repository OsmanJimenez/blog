Un `fetch` puede resolver con HTTP 200 y quedarse esperando el cuerpo. Si el plazo solo cubre la llegada de las cabeceras, tu aplicación aún puede pasar demasiado tiempo leyendo la respuesta. En Node.js puedes usar **una señal para toda la operación**, combinar el plazo con la cancelación del solicitante y conservar la causa que llegó primero. La clave es mantener la señal durante la lectura del cuerpo y no confundir un timeout, una cancelación y una respuesta HTTP de error.

En Node.js 24.24.0 probamos un servidor local que envía cabeceras y un primer fragmento, pero retrasa el final del cuerpo. Observamos HTTP 200 seguido de `TimeoutError` al leer el cuerpo. También comprobamos una cancelación explícita con una causa propia y una respuesta completa normal. La prueba no dice cuánto tardaría un servicio real ni asegura que un sistema remoto detenga su trabajo al recibir una desconexión.

## Define qué reloj estás intentando limitar

Supón que el backend de una lista de cursos consulta un catálogo. Si el navegador se va a otra página, podría dejar de necesitar el resultado. A la vez, el servidor que hace la consulta tiene un plazo propio. Son dos decisiones: quién dejó de interesarse y cuánto tiempo estaba dispuesto a esperar el componente. Representarlas como dos señales te permite etiquetar el resultado sin adivinar a partir del texto de una excepción.

No confundas este plazo con un timeout de conexión TCP, uno de inactividad entre fragmentos o uno del proxy. El plazo del ejemplo cubre la espera de cabeceras y la lectura asíncrona del cuerpo desde la llamada hasta su resolución. No convierte un fragmento de JavaScript síncrono en código interrumpible, ni sustituye límites de tamaño. Si una respuesta puede ser grande, usa un lector incremental con un límite de bytes, y si piensas parsear un JSON muy voluminoso en el hilo principal, mide también el costo de parseo. [Medir el event loop](/posts/nodejs-medir-event-loop-delay/) ayuda a distinguir un reloj que se vence mientras la tarea sigue bloqueando de una simple espera de red.

## Combina las señales y preserva el resultado

Este ejemplo presupone un endpoint JSON pequeño. Devuelve estados distintos para éxito, rechazo HTTP y abortos, y conserva la excepción original en fallos inesperados. Usa el motivo de la señal ganadora junto con la excepción de la operación, para evitar marcar indiscriminadamente cualquier error como timeout porque el reloj cambió cerca del fallo.

~~~js
async function leerCatalogo(url, { signal: caller, budgetMs = 1200 } = {}) {
  const budget = AbortSignal.timeout(budgetMs);
  const combined = caller ? AbortSignal.any([caller, budget]) : budget;

  try {
    const response = await fetch(url, { signal: combined });
    if (!response.ok) {
      await response.body?.cancel();
      return { kind: 'http', status: response.status };
    }
    return { kind: 'ok', data: await response.json() };
  } catch (error) {
    if (combined.aborted && error === combined.reason) {
      if (budget.aborted && combined.reason === budget.reason) {
        return { kind: 'timeout', budgetMs };
      }
      return { kind: 'cancelled' };
    }
    throw error;
  }
}
~~~

Construye la señal justo antes de la operación para que el plazo no empiece a correr mientras el trabajo espera una cola innecesaria. O al revés: si la cola **sí** forma parte de tu objetivo de latencia, empieza el reloj al aceptar la petición y propágalo hasta el paso que consume el upstream. Elige uno explícitamente. Crear un presupuesto nuevo en cada etapa permite a la solicitud exceder el total aunque ningún tramo rebase su límite.

La clasificación por identidad se usa aquí para el `fetch` nativo de Node en un runtime concreto. Si migras a un cliente que envuelve errores, comprueba cómo conserva la causa antes de aplicar esa comparación. Una señal ya abortada, un error de DNS, una conexión fallida y un JSON inválido no tienen la misma semántica. No conviertas todo lo desconocido en «sin conexión» ni todo `AbortError` en plazo vencido. Si registras errores, añade categoría, fase y duración, pero no headers de autorización, URLs con parámetros de usuario ni cuerpos privados.

## Prueba el cuerpo lento, no solo la respuesta lenta

Una variante local mínima fuerza la diferencia sin romper DNS ni retirar un servicio real. En un archivo `demo.mjs`, levanta un servidor de loopback y da al cuerpo un plazo más largo que la señal. La respuesta se verá en dos etapas: recepción de cabeceras y consumo de cuerpo.

~~~js
import { createServer } from 'node:http';
import { once } from 'node:events';
import assert from 'node:assert/strict';

const server = createServer((_req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.write('inicio ');
  const timer = setTimeout(() => res.end('fin'), 1000);
  res.on('close', () => clearTimeout(timer));
}).listen(0, '127.0.0.1');

try {
  await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port;
  const signal = AbortSignal.timeout(500);
  const response = await fetch(url, { signal });
  assert.equal(response.status, 200);
  await assert.rejects(response.text(), { name: 'TimeoutError' });
  console.log('Cabeceras 200; lectura del cuerpo cancelada por plazo.');
} finally {
  server.closeAllConnections();
  server.close();
}
~~~

El laboratorio ejecutado usó además una ruta de respuesta rápida y otra que retenía su respuesta. Para la segunda, una llamada a `caller.abort(reason)` después de iniciar el fetch verificó que tanto la señal combinada como el rechazo conservaran la misma instancia de `reason`. Si quieres probar que un servidor ya aceptó la solicitud y luego el cliente se desconectó, sincroniza explícitamente con el evento de entrada al handler; no deduzcas ese orden de una pausa arbitraria ni de la prueba de la identidad del motivo. La verificación del cuerpo tardío, en cambio, sí observó HTTP 200 antes del error.

## Asegura también los casos que no son timeout

Para incorporar el ejemplo a una prueba de tu servicio, separa las pruebas por tipo de fallo. Una ruta local que devuelva 503 debe poder clasificarse como error HTTP sin vencer el plazo. Otra que devuelva 200 con JSON inválido debe fallar al interpretar el cuerpo, no como cancelación. Si ya usas un cliente que traduce errores a clases propias, comprueba que no englobe esos dos resultados en la misma excepción que usa al cancelar. No etiquetes como abandono voluntario un error que impide mostrar el catálogo.

Valida además una señal ya abortada antes de invocar la función. Si necesitas garantizar que no se inició trabajo remoto, cuenta entradas en el servidor local y sincroniza las aserciones con la llegada de la petición. Para probar un cuerpo de tamaño elevado, haz casos separados: uno por tiempo y otro por tamaño. Las elecciones de fase y límites deben quedar claras en el nombre de la prueba. Así una regresión que lee más memoria de la esperada no queda escondida detrás de una aserción demasiado laxa sobre el timeout.

El lector del cuerpo y los errores remotos requieren una decisión explícita. Si solo te importa el código HTTP, cancelar el cuerpo evita que la aplicación lo consuma; si quieres un detalle de error útil, lee una porción acotada con un límite de bytes y aplica el mismo plazo. No hagas una lectura sin límites solo para escribir logs de diagnóstico. Si necesitas que una operación interna responda también a señales, pásala a través de sus interfaces en vez de mantener el timeout solo en el último `fetch`.

## Decide si vale la pena reintentar

Una cancelación del solicitante normalmente no debería disparar otra petición: el resultado ya no se necesita. Un timeout podría admitir un segundo intento para una lectura segura, pero solo dentro de un presupuesto global y si aún hay tiempo útil. Para operaciones de escritura, un timeout no contesta la pregunta más importante: ¿el servidor aplicó el cambio y solo se perdió la respuesta? Diseña la recuperación según el contrato; para ciertos POST, consulta el caso de [idempotencia HTTP](/posts/idempotencia-http-post-spring-postgresql/).

No envuelvas `fetch` en `Promise.race` como primera opción. La promesa exterior puede terminar sin que la llamada interior se cancele. Sirve para coordinar promesas que no entienden señales, pero en ese caso debes decidir qué haces con el trabajo que sigue ejecutándose. Un timeout del proxy, por su parte, pone un límite externo pero no reemplaza la propagación de la cancelación en tu servicio. La comprobación final debe mostrar por separado una respuesta completa, un plazo agotado durante el cuerpo, una petición cancelada por el solicitante y una respuesta HTTP con error. Si todos terminan en el mismo contador, todavía no sabes qué conviene arreglar.
