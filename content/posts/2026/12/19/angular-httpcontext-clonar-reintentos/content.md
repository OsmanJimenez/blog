Si una llamada de Angular debe omitir el indicador de carga, no necesitas inventar una URL especial ni enviar una cabecera al servidor para que el interceptor lo sepa. `HttpContext` permite asociar decisiones locales a la solicitud. El detalle importante aparece al introducir un reintento o reutilizar el observable: **clonar una petición no crea por defecto otro contexto, y volver a suscribirse al mismo observable del cliente puede reutilizar el contexto anterior**.

En un laboratorio con Angular 22.3.4, RxJS 7.8.2 y Node.js 24.24.0, una operación falló una vez y se reintentó con éxito. Una segunda suscripción al mismo observable recibió el intento número tres, no el número uno. Con otra construcción del observable se obtuvieron dos secuencias independientes, ambas iniciadas en uno. El ejemplo usa el cliente HTTP de Angular y un manejador simulado, sin red, backend real ni temporizadores.

La precisión importa especialmente cuando el valor guardado representa algo que ya ocurrió, no solamente una configuración. No es lo mismo «no mostrar el indicador» que «ya intenté esta operación». La primera decisión puede permanecer fija durante toda la ejecución; la segunda tiene un ciclo de vida que merece ser diseñado.

## Una alternativa al catálogo de excepciones por URL

Considera una aplicación que consulta una colección de productos. Hay una pantalla que necesita mostrar un indicador durante la espera inicial y otra que actualiza silenciosamente el mismo catálogo. Si el interceptor decide exclusivamente a partir de la ruta, ambas solicitudes reciben el mismo tratamiento aunque tengan propósitos diferentes. Añadir excepciones por método, pantalla o parámetro de consulta termina desplazando detalles de presentación a una política central.

El contexto ofrece otra posibilidad: el consumidor de la operación declara una intención y el interceptor la interpreta. Por ejemplo:

```ts
import {
  HttpContext,
  HttpContextToken,
  HttpInterceptorFn,
} from '@angular/common/http';

export const SHOW_ACTIVITY = new HttpContextToken<boolean>(() => true);

export const activityInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.context.get(SHOW_ACTIVITY)) {
    return next(req);
  }

  // Aquí comenzaría el seguimiento del indicador.
  return next(req);
};

// En un servicio que ya recibe HttpClient:
const context = new HttpContext().set(SHOW_ACTIVITY, false);
// http.get<CatalogItem[]>('/catalog', { context });
```

El fragmento solo ilustra la decisión; no implementa un indicador activo. En una implementación real conviene adquirir y liberar un contador asociado a cada ejecución y prever errores y cancelaciones, por ejemplo usando `defer` y `finalize` para emparejar inicio y fin de una suscripción. Evita llevar al contexto la referencia directa a un componente: entonces la capa HTTP empezaría a depender de su consumidor.

La clave es un token, no una cadena de caracteres. Exporta una única instancia desde el módulo responsable de la política y utiliza esa misma referencia en el cliente y el interceptor. Dos llamadas a `new HttpContextToken(() => true)` no expresan la misma clave, aunque ambas tengan valores predeterminados idénticos.

Esta opción tampoco modifica el protocolo. Angular no convierte automáticamente una entrada del contexto en una cabecera o un campo JSON. Si el servidor necesita conocer una decisión, define ese dato como parte del contrato HTTP y haz que el cliente lo envíe explícitamente. El contexto sirve para coordinar componentes del cliente, no para proporcionar autorización ni una regla de seguridad frente a quien manipula peticiones.

## Clonar la petición no clona su estado

En general es necesario usar `clone()` para sustituir propiedades de `HttpRequest`, en lugar de editar el objeto de solicitud. Por ejemplo, un interceptor puede añadir una cabecera construyendo una nueva petición con `setHeaders`. Esto evita que el cambio afecte las cabeceras del objeto original.

`HttpContext` es una excepción deliberada a ese patrón. Según la referencia de Angular, su contenido es mutable y, salvo reemplazo explícito, un clon conserva el mismo contexto. Dos interceptores que procesan versiones distintas de una petición pueden leer o actualizar la misma entrada.

El laboratorio define un contador y una política con valor predeterminado de tipo objeto. Después clona una petición, modifica el contador desde el clon y consulta el original. También crea un clon con un contexto nuevo y una petición independiente.

Las consecuencias de esta decisión no siempre son negativas. Si un interceptor marca que ya procesó una transformación, el siguiente puede conocerlo incluso cuando un paso intermedio añadió una cabecera. Si necesitamos acumular datos sobre los intentos de una misma operación, conservar ese estado vuelve más simple la coordinación. El problema aparece cuando interpretamos un clon como una operación distinta y conservamos por accidente esa historia.

La mutabilidad se extiende a los valores que guardamos. La función que suministra el valor predeterminado debería construir un objeto nuevo cuando corresponda. Si devolvemos un objeto global, varias peticiones pueden recibir la misma referencia aunque sus mapas sean diferentes. También podemos compartir referencias al copiar manualmente todas las entradas de un contexto. Separar el contenedor no implica copiar en profundidad sus valores.

Es más sencillo utilizar valores primitivos para decisiones sencillas. Cambiar una marca booleana mediante `set` comunica mejor qué entrada se modifica. Para configuraciones estructuradas, documenta si se tratan como inmutables, se copian explícitamente o admiten modificaciones compartidas.

## Laboratorio: tres ubicaciones de retry y una misma política

Crea un directorio de prueba independiente y prepara las versiones exactas:

```bash
npm init -y
npm install --save-exact @angular/common@22.3.4 @angular/core@22.3.4 @angular/compiler@22.3.4 rxjs@7.8.2
```

Las versiones se verificaron en el archivo `package-lock.json` generado por esa instalación. Conserva ese archivo y utiliza `npm ci` para repetir el entorno sin resolver otras versiones automáticamente. Se importa el compilador de Angular para que Node pueda utilizar los paquetes distribuidos de Angular fuera de una aplicación compilada; no es una indicación de que debas añadir esa importación a todas tus aplicaciones.

Guarda el siguiente contenido en `lab.mjs` y ejecuta `node lab.mjs`:

```js
import '@angular/compiler';
import { HttpClient, HttpContext, HttpContextToken,
  HttpRequest, HttpResponse, HttpErrorResponse } from '@angular/common/http';
import { defer, firstValueFrom, of, retry, throwError } from 'rxjs';
import assert from 'node:assert/strict';

const ATTEMPT = new HttpContextToken(() => 0);
const POLICY = new HttpContextToken(() => ({ enabled: true }));
const a = new HttpRequest('GET', '/catalog');
const b = a.clone({ setHeaders: { 'X-Demo': '1' } });
assert.equal(a.context, b.context);
assert.equal(a.headers.has('X-Demo'), false);
assert.equal(b.headers.get('X-Demo'), '1');
b.context.set(ATTEMPT, 2);
assert.equal(a.context.get(ATTEMPT), 2);
const isolated = a.clone({ context: new HttpContext() });
assert.equal(isolated.context.get(ATTEMPT), 0);
const c = new HttpRequest('GET', '/catalog');
a.context.get(POLICY).enabled = false;
assert.equal(b.context.get(POLICY).enabled, false);
assert.equal(c.context.get(POLICY).enabled, true);
console.log('clone: comparte contexto, no cabeceras; reemplazo=0; otro request=true');

function counted(req, next) {
  const n = req.context.get(ATTEMPT) + 1;
  req.context.set(ATTEMPT, n);
  return next(req);
}
// Adaptador local: la entrada del HttpClient llama al interceptor contado.
// El backend simula primer intento fallido por contexto.
function simulated(req) {
  const n = req.context.get(ATTEMPT);
  seen.push(n);
  return n === 1
    ? throwError(() => new HttpErrorResponse({ status: 503 }))
    : of(new HttpResponse({ body: n }));
}
let seen = [];
const client = new HttpClient({ handle: req => counted(req, simulated) });
const same$ = client.get('/catalog').pipe(retry({ count: 1 }));
assert.equal(await firstValueFrom(same$), 2);
assert.equal(await firstValueFrom(same$), 3);
assert.deepEqual(seen, [1, 2, 3]);
console.log('cliente observable reutilizado:', seen);
seen = [];
const fresh$ = defer(() => client.get('/catalog').pipe(retry({ count: 1 })));
assert.equal(await firstValueFrom(fresh$), 2);
assert.equal(await firstValueFrom(fresh$), 2);
assert.deepEqual(seen, [1, 2, 1, 2]);
console.log('defer con retry interior:', seen);
seen = [];
const recreateOnRetry$ = defer(() => client.get('/catalog')).pipe(retry({ count: 1 }));
await assert.rejects(firstValueFrom(recreateOnRetry$), e => e.status === 503);
assert.deepEqual(seen, [1, 1]);
console.log('defer con retry exterior:', seen);

const req = new HttpRequest('GET', '/catalog');
let countedInvocations = 0;
let backendSubscriptions = 0;
const downstream = () => defer(() => {
  backendSubscriptions++;
  return backendSubscriptions === 1
    ? throwError(() => new HttpErrorResponse({ status: 503 }))
    : of(new HttpResponse({ body: 'ok' }));
});
function outer(req) {
  countedInvocations++;
  req.context.set(ATTEMPT, req.context.get(ATTEMPT) + 1);
  return downstream().pipe(retry({ count: 1 }));
}
assert.equal((await firstValueFrom(outer(req))).body, 'ok');
assert.equal(countedInvocations, 1);
assert.equal(backendSubscriptions, 2);
assert.equal(req.context.get(ATTEMPT), 1);
console.log('retry downstream:', countedInvocations, backendSubscriptions);
```

### Resultados ejecutados

```text
clone: comparte contexto, no cabeceras; reemplazo=0; otro request=true
cliente observable reutilizado: [ 1, 2, 3 ]
defer con retry interior: [ 1, 2, 1, 2 ]
defer con retry exterior: [ 1, 1 ]
retry downstream: 1 2
```

El primer bloque comprueba identidades mediante aserciones de Node. El original sigue sin la cabecera de demostración, pero ve el valor del contador que escribió el clon. Al reemplazar el contexto, el contador del nuevo objeto empieza en cero. Un objeto obtenido del token de política sí permanece compartido entre el original y el clon, pero no con la petición independiente.

En la siguiente parte, el código crea el cliente de Angular con un manejador local y conecta dos funciones. `counted` incrementa una entrada del contexto antes de pasar al backend simulado. El backend usa esa entrada para producir un error 503 en el primer intento y una respuesta con el valor numérico en los siguientes. No es una API de catálogo real ni una política de reintento recomendada para producción; el fallo está diseñado para comprobar el alcance del estado.

| Caso | Valores observados | Qué demuestra |
| --- | --- | --- |
| Un observable del cliente, dos suscripciones | 1, 2, 3 | El reintento y la suscripción posterior reutilizan la petición creada inicialmente. |
| Crear la petición mediante defer con retry dentro | 1, 2, 1, 2 | Cada suscripción lógica crea su propia petición; su reintento conserva el contexto. |
| Crear la petición mediante defer con retry fuera | 1, 1 | Cada reintento crea otra petición y vuelve a iniciar el contador. |
| Reintentar solo la parte posterior del flujo | 1 llamada a la entrada, 2 suscripciones al backend | Un contador situado antes del tramo reintentado no necesariamente cuenta cada envío. |

El último caso separa deliberadamente dos contadores. Uno registra las invocaciones de una función externa y otro las suscripciones al observable devuelto por el backend. Son unidades distintas. Que se haya reintentado un observable no demuestra que se haya vuelto a ejecutar todo lo que ocurrió antes de construirlo.

La prueba no instala una cadena de interceptores mediante inyección de dependencias. Utiliza `HttpClient`, sus objetos reales y un adaptador que invoca la función de demostración. Por tanto, verifica el comportamiento de suscripciones y estado en ese recorrido concreto. Para conocer el orden y el número de invocaciones en una aplicación que registre varios interceptores, añade pruebas con los proveedores reales de ese cliente.

## Decide qué constituye una ejecución lógica

Supongamos que un servicio conserva este observable como propiedad:

```ts
readonly catalog$ = this.http.get<CatalogItem[]>('/catalog')
  .pipe(retry({ count: 1 }));
```

El observable HTTP es frío: nuevas suscripciones pueden producir nuevas operaciones de backend. Sin embargo, eso no exige que el objeto de solicitud se construya de nuevo por cada suscripción. En el ejemplo real del laboratorio, la solicitud creada al llamar a `get` conserva su contexto mientras el observable siga utilizando esa instancia. Reutilizarlo no equivale a crear otra solicitud por completo.

Si el contador pertenece a una ejecución de actualización, una posible estructura es:

```ts
readonly catalog$ = defer(() => {
  const context = new HttpContext().set(SHOW_ACTIVITY, false);
  return this.http.get<CatalogItem[]>('/catalog', { context })
    .pipe(retry({ count: 1 }));
});
```

Aquí se crea una petición al suscribirse y se mantiene la misma dentro de los reintentos de esa operación. Si desplazamos `retry` fuera de `defer`, RxJS vuelve a invocar la fábrica cuando reintenta. El contador del laboratorio ya no crece porque cada nuevo objeto arranca con el valor inicial.

Hay que considerar otra alternativa antes de adoptar esta estructura: si dos consumidores deberían observar el resultado de una única actualización compartida, quizás sea mejor coordinar una sola ejecución y compartir su resultado que fabricar dos peticiones independientes. Eso cambia la semántica de cancelación, finalización y recarga; no se decide únicamente para solucionar un error de contexto.

También resulta posible mantener una fábrica de servicio que no exponga un observable guardado. En vez de almacenar la instancia, se llama al método que construye la petición cada vez que se quiere comenzar una nueva operación. Puede ser más legible cuando los datos necesarios vienen de un parámetro. Lo indispensable es que la duración del estado coincida con la duración del trabajo que representa.

## Rastrear un reintento sin duplicar acciones

Un fallo habitual consiste en incrementar el contador al entrar en un interceptor y suponer que equivale al número de envíos. Si el interceptor invoca `next(req)` y aplica `retry` al observable que obtiene, parte de la preparación posterior puede quedar fuera del trabajo que se repite. La fábrica de una operación diferida, en cambio, vuelve a ejecutarse si forma parte del tramo que se resuscribe.

Por ejemplo, una marca de «se mostró un aviso» puede pertenecer a toda una operación, mientras que una medición de latencia debe distinguir intentos individuales. Si ambos valores se actualizan en el mismo lugar, puede terminar habiendo una medición acumulada o varias notificaciones para un único fallo. Una ejecución nueva tampoco debería heredar una marca antigua y omitir un aviso que sí corresponde.

Antes de fijar el tipo de contador, anota si mide operaciones lógicas, entradas a una función, suscripciones o envíos efectivamente iniciados. Después instrumenta el punto que coincide con esa unidad. Para decisiones de reintento sobre envíos reales considera los eventos y condiciones del backend utilizado; un intento cancelado no es necesariamente una respuesta fallida.

No uses el resultado del laboratorio como recomendación de reintentar cualquier error automáticamente. El ejemplo usa una lectura simulada. En operaciones reales debes conocer el contrato, limitar intentos, distinguir errores transitorios y evitar duplicar efectos no idempotentes. Los reintentos automáticos de escrituras requieren una estrategia acordada con el servidor; ninguna entrada de contexto garantiza que una operación remota se ejecute una sola vez.

## Qué debe preservar una petición derivada

En algunas aplicaciones un interceptor genera una petición secundaria, por ejemplo para comprobar metadatos de un recurso. Pueden existir decisiones locales que deban conservarse y otras que no deban llegar al segundo recorrido. Reemplazar el contexto directamente con uno vacío resuelve el aislamiento del contador, pero también descarta valores declarados por el consumidor.

Define esas decisiones de forma explícita. Si la petición derivada debe conservar `SHOW_ACTIVITY` pero iniciar una historia de intentos propia, construye un contexto nuevo con esa marca y deja el contador en su valor predeterminado:

```ts
const independent = new HttpContext()
  .set(SHOW_ACTIVITY, req.context.get(SHOW_ACTIVITY));

const derived = req.clone({ context: independent });
```

Esta es una copia selectiva de una política de presentación, no una copia general del estado. Resulta especialmente apropiada cuando hay varios tokens definidos por equipos diferentes y no sabes qué comporta trasladar todos ellos. Si existe otra marca obligatoria, inclúyela deliberadamente. No uses `delete` sobre el contexto compartido para simular un reinicio, porque también alteraría lo que observa la petición original.

Otra decisión de arquitectura es separar configuración y estado de ejecución. El contexto puede contener las opciones que el consumidor declara, mientras que los estados temporales quedan dentro de una cadena de observables con un alcance definido. No todos los contadores tienen que viajar entre interceptores. Si únicamente interesa medir las suscripciones de un interceptor concreto, una variable local creada dentro del ámbito correcto puede ser suficiente.

## Cómo validar el comportamiento dentro de tu aplicación

Tras comprobar estos contratos con un manejador simulado, la siguiente prueba debería configurar el cliente con los interceptores reales y un backend de pruebas. Angular incluye utilidades para capturar las solicitudes y resolverlas mediante respuestas controladas. Eso permitirá inspeccionar qué contexto llegó al tramo final sin depender de una API externa.

Un plan de regresión útil debe contener por lo menos tres escenarios:

- Una operación con la marca de presentación desactivada, seguida de otra con los valores predeterminados, para detectar si ambas comparten estado accidentalmente.
- Una operación que falla y se reintenta dentro del mismo flujo, verificando que el contexto conserva únicamente lo que debe mantenerse entre intentos y que los efectos de presentación se liberan incluso al fallar.
- Dos ejecuciones independientes que se intercalan. Conviene controlar el orden de las respuestas para descubrir si un dato de la primera modifica el comportamiento de la segunda.

Incluye además un caso para una petición derivada que tenga una política copiada explícitamente. Comprueba el valor preservado y el contador reiniciado, así como una condición de error. Estos escenarios son propuestas para una aplicación real; el laboratorio de Node no prueba interacción visual, inyección de dependencias, solicitudes simultáneas ni recuperación de una conexión.

Al revisar un interceptor, pregunta primero quién escribe cada token y quién necesita leerlo. Si representa una preferencia del consumidor, debería mantenerse como decisión local de esa llamada. Si representa el historial de una ejecución, el código debe hacer evidente dónde comienza y termina. Así puedes utilizar el contexto compartido de forma intencional, sin que un reintento inesperado convierta una política sencilla en estado persistente entre operaciones.

## Fuentes

- [Angular: interceptores y metadatos de petición](https://angular.dev/guide/http/interceptors)
- [Angular: solicitudes con HttpClient](https://angular.dev/guide/http/making-requests)
- [Angular: referencia de HttpContext](https://angular.dev/api/common/http/HttpContext)
- [Angular: referencia de HttpRequest](https://angular.dev/api/common/http/HttpRequest)
- [Angular: referencia de HttpContextToken](https://angular.dev/api/common/http/HttpContextToken)
- [RxJS: operador retry](https://rxjs.dev/api/operators/retry)
- [RxJS: fábrica defer](https://rxjs.dev/api/index/function/defer)
