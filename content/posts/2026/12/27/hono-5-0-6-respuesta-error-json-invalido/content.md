Cuando una API devuelve un `502` junto con una página HTML que declara `Content-Type: application/json`, un cliente puede necesitar dos datos muy diferentes: que el servidor respondió con un error de pasarela y que el documento recibido no es JSON válido. Si únicamente recibe un `SyntaxError`, pierde información para decidir cómo mostrar el problema o cuándo permitir otro intento.

**Hono 5.0.6 modifica `parseResponse()` para conservar el código HTTP cuando una respuesta de error anuncia JSON, pero su cuerpo no se puede interpretar como tal.** La versión se publicó en npm el 26 de diciembre de 2026 a las 04:10 UTC, equivalente a las 23:10 del 25 de diciembre en Colombia; el lanzamiento de GitHub se registró a las 04:12 UTC. No se trata de una beta o una propuesta sin publicar.

En una comparación ejecutada con Hono 5.0.5 y 5.0.6 comprobamos tres respuestas diferentes: un `502` con HTML, un `429` con cuerpo de texto vacío y un `401` con JSON truncado. La versión anterior lanzaba `SyntaxError` sin `statusCode`. El parche produce `DetailedError` con el estado original y conserva el contenido recibido como texto. Un `200` con JSON inválido sigue provocando un error de sintaxis, y una interrupción de la lectura del cuerpo tampoco se convierte automáticamente en una excepción HTTP estructurada.

## Por qué el error de formato no debería ocultar el estado HTTP

Imagina un panel web que consulta la disponibilidad de un servicio. El cliente y el servidor comparten tipos TypeScript: en condiciones normales, un resultado exitoso contiene un objeto con la disponibilidad y una fecha de actualización; un resultado fallido incluye un código de negocio para que el frontend seleccione el mensaje correspondiente.

Esa especificación describe lo que promete la API, pero no obliga a todos los sistemas intermedios a producir el mismo formato. Un proxy puede sustituir una respuesta por una página de mantenimiento. Un limitador puede devolver un cuerpo vacío. Y una aplicación con un problema de serialización puede construir un documento incompleto. Los estados HTTP conservan su función incluso cuando ese contenido no cumple el contrato.

En la [semántica de HTTP, RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html#name-status-codes), el estado describe el resultado de una solicitud. El cuerpo y las cabeceras aportan información adicional. Por ejemplo, un `401` apunta a la necesidad de autenticar la solicitud, un `404` indica que no se encuentra el recurso y un `502` describe un problema de respuesta entre sistemas intermediarios. El estado no demuestra por sí solo la causa precisa ni que la operación se pueda repetir sin efectos, pero ayuda a distinguir categorías que una excepción de sintaxis no identifica.

La [especificación Fetch](https://fetch.spec.whatwg.org/#dom-body-json) también mantiene distintas la disponibilidad de una respuesta y la transformación de su cuerpo. Recibir una respuesta HTTP de error no significa que `fetch()` deba rechazar la promesa. En cambio, `response.json()` consume e interpreta el cuerpo y puede fallar después de que ya conocíamos su estado. Si la implementación no conserva la respuesta cuando ocurre esa excepción, la clasificación anterior queda inaccesible para quien llamó al cliente.

## Qué arregla exactamente la versión 5.0.6

La [publicación de Hono 5.0.6](https://github.com/honojs/hono/releases/tag/v5.0.6) contiene correcciones en diferentes áreas del framework. El cambio que examinamos corresponde al [PR 5809](https://github.com/honojs/hono/pull/5809), integrado el 24 de diciembre. Responde al [incidente 5808](https://github.com/honojs/hono/issues/5808), reportado con Hono 5.0.5. La [versión 5.0.5](https://github.com/honojs/hono/releases/tag/v5.0.5), publicada el 22 de diciembre, es nuestro control, no una versión hipotética.

La [guía de RPC de Hono](https://hono.dev/docs/guides/rpc#parsing-a-response-with-type-safety-helper) presenta `parseResponse()` como una utilidad que interpreta el contenido de la respuesta y lanza una excepción detallada cuando no es exitosa. Resulta útil para integrar el cliente tipado con otras capas de una aplicación sin repetir toda la lógica de lectura.

Al inspeccionar las implementaciones distribuidas en npm encontramos que antes de decidir si debía lanzar `DetailedError`, el cliente de Hono 5.0.5 elegía cómo consumir el cuerpo de acuerdo con su tipo de contenido. Si ese tipo era JSON y la interpretación fallaba, el error se propagaba antes de construir la excepción de Hono. El problema no implicaba que todos los estados de error se perdieran, sino que la decisión ocurría demasiado tarde para ese conjunto de respuestas.

La actualización cambia el orden de las operaciones para las respuestas no exitosas: primero obtiene el contenido como texto; si el tipo anunciado corresponde a JSON, intenta convertirlo; si esa conversión falla, conserva la cadena. Después crea `DetailedError` con el código de estado y los detalles disponibles.

Leer el texto no vuelve correcto el JSON. Lo importante es que permite preservar la información de la respuesta aun cuando su representación sea incorrecta. Tampoco se cambia la rama exitosa para devolver silenciosamente cadenas donde se esperaban objetos: allí un JSON inválido sigue provocando una excepción.

| Caso | Hono 5.0.5 | Hono 5.0.6 |
| --- | --- | --- |
| Error con JSON válido | Error detallado y objeto interpretado | Igual |
| Error con tipo JSON y cuerpo inválido | SyntaxError; no se conserva el estado en la excepción | Error detallado con estado y texto |
| Error anunciado como texto o HTML | Error detallado y texto | Igual |
| Éxito con JSON inválido | SyntaxError | Igual |
| Fallo al obtener o leer la respuesta | Excepción de transporte o lectura | No se corrige con este cambio |

## Reproduce la diferencia sin montar una aplicación completa

La prueba editorial utilizó Node.js 24.24.0, npm 11.21.3 y los paquetes exactos 5.0.5 y 5.0.6 de Hono. Instalamos ambas versiones con alias en una carpeta independiente y construimos rutas sintéticas. No utilizamos datos reales, un servicio remoto, un proxy de producción ni un navegador. El cliente de Hono realizó las solicitudes a una instancia local del framework mediante una función `fetch` inyectada.

Para reproducir el laboratorio, instala los alias desde una carpeta vacía. Así se evita actualizar una aplicación ya instalada y se conservan ambas implementaciones en la misma ejecución.

```bash
mkdir hono-error-lab
cd hono-error-lab
npm init -y
npm install --save-exact --ignore-scripts --no-audit --no-fund \
  hono-old@npm:hono@5.0.5 \
  hono-new@npm:hono@5.0.6
npm ls hono-old hono-new
```

La opción `--ignore-scripts` se utilizó en este proyecto de prueba aislado; no es una recomendación de cambiar la configuración de instalación de una aplicación existente. El último comando permite contrastar los alias con las versiones realmente instaladas; en nuestro entorno devolvió Hono 5.0.5 y 5.0.6, respectivamente.

El siguiente archivo contiene las entradas y las aserciones del laboratorio. Incluye casos de control para que una solución que convierta indiscriminadamente cualquier excepción en `DetailedError` no pase la prueba. `Response` representa una respuesta ya construida; `app.request` la obtiene a través de una ruta real de Hono, como permite su [guía de pruebas](https://hono.dev/docs/guides/testing).

```js title="probe.mjs"
import assert from 'node:assert/strict';
import { Hono as OldHono } from 'hono-old';
import { Hono as NewHono } from 'hono-new';
import {
  hc as oldHc, parseResponse as oldParse,
  DetailedError as OldError,
} from 'hono-old/client';
import {
  hc as newHc, parseResponse as newParse,
  DetailedError as NewError,
} from 'hono-new/client';

const cases = {
  gateway: {
    status: 502, type: 'application/json',
    body: '<h1>Servicio no disponible</h1>',
    kind: 'invalid-error',
  },
  limit: {
    status: 429, type: 'application/json',
    body: '', kind: 'invalid-error',
  },
  auth: {
    status: 401, type: 'application/json',
    body: '{"error":', kind: 'invalid-error',
  },
  invalid: {
    status: 422, type: 'application/problem+json; charset=utf-8',
    body: '{"code":"bad_input"}', kind: 'json-error',
    data: { code: 'bad_input' },
  },
  missing: {
    status: 404, type: 'text/html',
    body: '<h1>No encontrado</h1>', kind: 'text-error',
  },
  success: {
    status: 200, type: 'application/json',
    body: '{"count":3}', kind: 'ok', data: { count: 3 },
  },
  fakeSuccess: {
    status: 200, type: 'application/json',
    body: '{"count":', kind: 'invalid-ok',
  },
  noContent: {
    status: 204, type: 'text/plain', body: null,
    kind: 'ok', data: undefined,
  },
  notModified: {
    status: 304, type: 'text/plain', body: null,
    kind: 'empty-error',
  },
};

let n = 0;
function eq(a, b) { assert.equal(a, b); n++; }
function deep(a, b) { assert.deepEqual(a, b); n++; }
function check(x) { assert.ok(x); n++; }

for (const [label, Hono, hc, parse, ErrorClass] of [
  ['5.0.5', OldHono, oldHc, oldParse, OldError],
  ['5.0.6', NewHono, newHc, newParse, NewError],
]) {
  const app = new Hono().get('/:name', (c) => {
    const f = cases[c.req.param('name')];
    return new Response(f.body, {
      status: f.status, headers: { 'content-type': f.type },
    });
  });
  const client = hc('http://demo.invalid', {
    fetch: (input, init) => app.request(input, init),
  });

  for (const [name, f] of Object.entries(cases)) {
    const response = await client[':name'].$get({ param: { name } });
    eq(response.status, f.status);
    eq(response.ok, f.status >= 200 && f.status <= 299);

    let result, err;
    try { result = await parse(Promise.resolve(response)); }
    catch (e) { err = e; }

    eq(response.status, f.status);
    if (f.kind === 'ok') {
      eq(err, undefined); deep(result, f.data);
    } else if (
      f.kind === 'invalid-ok' ||
      (f.kind === 'invalid-error' && label === '5.0.5')
    ) {
      check(err instanceof SyntaxError);
      eq(err.statusCode, undefined);
    } else {
      check(err instanceof ErrorClass);
      eq(err.statusCode, f.status);
      deep(err.detail.data,
        f.kind === 'json-error' ? f.data :
        f.kind === 'empty-error' ? undefined : f.body);
    }
    if (f.body !== null) eq(response.bodyUsed, true);
    console.log(label, name, err?.name ?? 'OK', err?.statusCode ?? '-');
  }

  const networkError = new TypeError('synthetic transport failure');
  const networkClient = hc('http://demo.invalid', {
    fetch: () => Promise.reject(networkError),
  });
  await assert.rejects(parse(networkClient.x.$get()), e => e === networkError);
  n++;

  const bodyError = new Error('synthetic stream failure');
  const failedStream = new ReadableStream({
    start(controller) { controller.error(bodyError); },
  });
  const failedResponse = new Response(failedStream, {
    status: 503, headers: { 'content-type': 'application/json' },
  });
  await assert.rejects(parse(Promise.resolve(failedResponse)), e => e === bodyError);
  n++;
}
console.log(`${n} assertions passed`);
```

Ejecuta `node probe.mjs`. El dominio utilizado no se contacta: la función `fetch` lleva las peticiones al enrutador en memoria. Además, las dos excepciones finales simulan de forma explícita la ausencia de una respuesta y una lectura de cuerpo interrumpida. La prueba no depende de que falle una conexión de verdad.

## Resultados observados: el código del error vuelve a estar disponible

Las 117 aserciones de la comparación terminaron correctamente. El resultado relevante no es solo que haya algún error en los tres casos incorrectos; cambia el tipo de excepción y la información que obtiene el consumidor.

| Entrada de la ruta | Resultado 5.0.5 | Resultado 5.0.6 |
| --- | --- | --- |
| 502 + HTML declarado JSON | SyntaxError sin statusCode | DetailedError 502; HTML como texto |
| 429 + cadena vacía declarada JSON | SyntaxError sin statusCode | DetailedError 429; cadena vacía |
| 401 + JSON truncado | SyntaxError sin statusCode | DetailedError 401; texto truncado |
| 422 + application/problem+json válido | DetailedError 422; objeto | Igual |
| 404 + text/html | DetailedError 404; texto | Igual |
| 200 + JSON válido | Objeto con count: 3 | Igual |
| 200 + JSON truncado | SyntaxError | Igual |
| 204 sin cuerpo | undefined | Igual |
| 304 sin cuerpo entregado directamente al helper | DetailedError 304; datos undefined | Igual |

En las respuestas que contenían un cuerpo, la propiedad `bodyUsed` pasó a `true` al finalizar o fallar la interpretación. No se volvió a consumir el cuerpo en los ejemplos. El caso `429` utiliza una cadena vacía como cuerpo, no `null`: son entradas diferentes para las APIs de Fetch y no conviene deducir que el contenido de detalle será siempre una cadena vacía en cualquier respuesta sin bytes.

El estado `304` se entrega aquí directamente al cliente para observar el comportamiento del helper. Una caché del navegador puede manejar las revalidaciones sin exponer esa misma respuesta a JavaScript; el laboratorio no verifica esa capa.

Los dos últimos escenarios son igualmente importantes. En ambas versiones la función `fetch` rechazada entregó el mismo `TypeError` sintético; el flujo de cuerpo que generaba un error entregó la excepción original. No se puede prometer que todos los fallos vayan a tener `statusCode`: el parche protege la clasificación ante JSON inválido en una respuesta ya obtenida y leída, no ante cualquier fallo posible de entrada y salida.

## Integra el estado sin confiar ciegamente en el contenido del error

Si tu wrapper utiliza `parseResponse`, la actualización puede evitar que un fallo de formato destruya el estado que la aplicación necesita. Revisa los bloques `catch` que convierten cualquier excepción en el mismo mensaje, que seleccionan una acción exclusivamente a partir de `err.name` o que asumen que `detail.data` siempre contiene un objeto.

La segunda suposición es especialmente delicada. Una página HTML devuelta por un intermediario puede aparecer ahora como cadena. Una política de interfaz debería transformar el estado y, cuando esté validado, el código de negocio de la API en mensajes propios. No se debe insertar directamente el HTML recibido en el documento ni registrar cuerpos completos de respuesta que podrían contener información sensible.

La [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457.html) define una representación de detalles de problemas HTTP mediante JSON. Es una opción de contrato útil si controlas el servidor, pero un tipo de contenido anunciado no es una validación del esquema; incluso un JSON bien formado podría ser una cadena u objeto sin las propiedades que esperabas. El caso del laboratorio que utiliza `application/problem+json` verifica únicamente que el cliente interpreta un objeto con ese tipo de medio, no que el ejemplo cumpla un esquema completo de Problem Details.

Puedes clasificar la excepción detallada sin mezclarla con una situación desconocida. El siguiente fragmento es un ejemplo de integración propuesto, no una política probada contra un servicio real. Ajusta los mensajes, las transiciones de sesión y las acciones al contrato de tu producto.

```ts
import { DetailedError } from 'hono/client';

export function describeFailure(err: unknown) {
  if (err instanceof DetailedError) {
    switch (err.statusCode) {
      case 401: return 'Revisa el estado de tu sesión.';
      case 429: return 'Espera antes de enviar otra solicitud.';
      case 502: return 'El servicio no está disponible en este momento.';
      default: return 'No fue posible completar la solicitud.';
    }
  }
  if (err instanceof SyntaxError) {
    return 'La respuesta no tiene el formato esperado.';
  }
  return 'No se confirmó el resultado de la solicitud.';
}
```

Evita convertir cada `502` en un reenvío automático. Una operación de escritura podría haberse realizado en el sistema de destino antes de que el intermediario detectara un problema. Antes de reintentar, comprueba la semántica de la operación y sus mecanismos de idempotencia. Para `429`, además, la [RFC 6585](https://www.rfc-editor.org/rfc/rfc6585.html#section-4) contempla que el servidor indique cuándo volver a intentarlo. Si necesitas `Retry-After`, conserva esa cabecera desde la `Response` original antes de llamar al helper; `statusCode` no la sustituye. En el blog hay una [guía para interpretar Retry-After en 429 y 503](/posts/http-retry-after-429-503-segundos-fecha/), que aborda esa decisión por separado.

## ¿Actualizar, mantener un wrapper o cambiar de API?

Para un proyecto que ya utiliza Hono 5.0.5, probar el parche 5.0.6 permite conservar el contrato de error del cliente sin incorporar una transformación adicional de todo el cuerpo. Revisa las notas completas de la versión y mantén alineadas las dependencias del cliente y del servidor. En un proyecto con ambos lados separados no basta con comprobar el manifiesto de uno; inspecciona también el árbol de dependencias y repite los casos que usa realmente cada paquete.

Si no puedes actualizar inmediatamente, puedes trabajar con la `Response` directamente. Guarda el estado y las cabeceras relevantes antes de consumir el cuerpo y trata explícitamente los fallos de interpretación. La ventaja de esa alternativa es que controlas la clasificación; el coste es implementar, mantener y probar una capa que diferencia MIME, cuerpos ausentes, errores HTTP, límites de tamaño y excepciones de lectura. Nunca intentes convertir la misma respuesta primero con `json()` y después con `text()` sin considerar que el cuerpo ya pudo consumirse.

Si usas el cliente tipado de Hono solo para recibir la `Response` y nunca pasas sus resultados por `parseResponse`, el cambio de este PR no reescribe tu manejo de errores. Revisa esa ruta por separado y no atribuyas comportamientos del helper a la API Fetch en general. Para la cancelación y el límite de espera, nuestra guía sobre [AbortSignal y timeout en Node.js](/posts/node-fetch-timeout-abortsignal/) distingue otra parte del flujo: el parche tampoco establece plazos ni políticas de cancelación.

La prueba de actualización más útil retiene al menos un error con JSON correcto, otro con cuerpo incorrecto y una respuesta exitosa malformada. Añade el caso de fallo de transporte para impedir que una excepción sin respuesta se convierta accidentalmente en un estado HTTP inventado. Un cliente robusto no afirma que el servidor cumplió su contrato cuando no lo hizo: conserva las señales que sí recibió y comunica por separado lo que no pudo interpretar.
