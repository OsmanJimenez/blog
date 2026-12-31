Una aplicación web estática funciona correctamente en línea. El hosting redirige `/index.html` a `/`, la dirección canónica. El service worker se instala, almacena una respuesta 200 y el navegador muestra que existe una caché. Sin embargo, al intentar abrir la aplicación sin acceso al servidor, aparece una página de error del navegador.

La causa puede no ser la ausencia del documento. Una respuesta que llegó al destino correcto siguiendo una redirección conserva información sobre esa transición. Cuando el service worker intenta reutilizarla para responder una solicitud de navegación que no admite seguir redirecciones dentro de la respuesta, el navegador puede rechazarla.

La diferencia se reproduce en esta guía con dos configuraciones de servidor, redirección 301 y 308, y un Chromium real de versión 158.0.8127.0. Se ejecutó una navegación con la caché creada por el worker anterior, se actualizó el mismo registro a una versión corregida y se cerró efectivamente el servidor local antes de navegar de nuevo. En ambas configuraciones, la versión anterior falló y la nueva abrió tanto la dirección canónica como su alias.

La corrección consiste en separar dos operaciones: almacenar la representación final sin atravesar redirecciones y proporcionar, cuando realmente se necesite, una redirección explícita para las rutas antiguas.

## Por qué un 200 almacenado no es prueba suficiente

Considera un servidor estático con estas rutas:

| Solicitud | Respuesta |
|---|---|
| GET `/index.html` | 301 o 308 con destino `/` |
| GET `/` | 200 con el HTML de entrada |
| GET `/sw.js` | El código del service worker |

Ese contrato es razonable si se quiere mantener una sola URL pública. La redirección 301 y la 308 son permanentes; no son idénticas en todos los métodos, porque 301 permite determinados cambios de POST a GET y 308 conserva el método. En nuestro escenario solo interesan navegaciones GET.

Cuando se utiliza `cache.add("/index.html")`, Cache Storage realiza una petición para obtener la respuesta que debe guardar. Si esa petición sigue la redirección hasta la URL canónica y recibe un estado satisfactorio, puede terminar almacenando el HTML correcto bajo la clave correspondiente a la solicitud inicial.

Hay cuatro observaciones diferentes que conviene registrar:

- La clave con la que se recupera la entrada en Cache Storage.
- El estado de la respuesta almacenada.
- La URL final que produjo esa respuesta.
- Si la respuesta llegó a esa URL atravesando una redirección.

Una clave que apunta a `/index.html` puede contener una respuesta con estado 200, URL final `/` y propiedad `redirected` igual a `true`. El cuerpo está completo, pero no significa que la respuesta sea intercambiable con otra obtenida directamente desde `/`.

La distinción importa porque el navegador no lleva necesariamente a cabo una navegación de documento con el mismo modo de redirección que utiliza una petición ordinaria de Fetch. El [estándar Fetch](https://fetch.spec.whatwg.org/#http-fetch) especifica restricciones al reutilizar respuestas suministradas por un service worker. Si su historial de URLs contiene una redirección que ya fue seguida y la solicitud no admite ese modo, la operación puede terminar como un fallo de red.

En la prueba posterior, el evento de navegación informó `request.mode === "navigate"` y `request.redirect === "manual"`. El worker devolvió directamente el 200 final que había obtenido siguiendo la redirección durante la instalación. Chromium terminó rechazando la navegación con `ERR_FAILED`.

Por tanto, la propiedad `response.ok` no basta para validar una copia de precache destinada a navegaciones.

## Laboratorio: la versión que almacena el alias redirigido

El ejemplo utiliza dos scripts y un servidor controlado por una prueba de Playwright. Los recursos son sintéticos y no necesitan credenciales, datos de usuario ni un dominio público. El navegador admite service workers en el origen de loopback utilizado; un despliegue público debe ofrecer un contexto seguro, normalmente HTTPS.

Guarda el siguiente código como `sw-v1.js`. El evento de mensaje permite que la prueba identifique la versión que controla la página y observe el modo de redirección de una navegación. No es necesario conservar esa instrumentación en una aplicación real.

```js title="sw-v1.js"
const CACHE = "demo-shell-v1";
self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.add("/index.html");
  })());
});
self.addEventListener("activate", event => {
  event.waitUntil(self.clients.claim());
});
self.addEventListener("message", event => {
  if (event.data === "VERSION") event.ports[0].postMessage("v1");
});
self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);
  if (event.request.mode !== "navigate" || event.request.method !== "GET" ||
      url.search ||
      url.origin !== self.location.origin ||
      !["/", "/index.html"].includes(url.pathname)) return;
  event.waitUntil((async () => {
    for (const client of await self.clients.matchAll()) {
      client.postMessage({
        kind: "nav", mode: event.request.mode,
        redirect: event.request.redirect
      });
    }
  })());
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    return await cache.match("/index.html") || fetch(event.request);
  })());
});
```

El error de diseño es deliberado: se instala una copia desde la dirección que redirige y se devuelve ese objeto Response para cualquier navegación GET de las dos direcciones conocidas. El navegador acepta almacenar la copia. El problema aparece más tarde, cuando esa respuesta intenta suplir la navegación.

Este fallo puede ocurrir incluso con el origen conectado si el worker elige siempre esa entrada antes de consultar la red. Apagar el servidor no crea el defecto; permite comprobar que no hay una respuesta de red disponible que pueda ocultarlo durante la prueba.

Conviene distinguir también una redirección HTTP explícita de una reescritura interna del hosting. Si el servidor entrega directamente un documento bajo una ruta sin responder con un estado 3xx, no necesariamente se genera el mismo historial de redirecciones. La causa particular de este artículo requiere comprobar la respuesta real, no inferirla del nombre del archivo en el disco.

## Una copia canónica que se pueda reutilizar

La versión corregida solicita la dirección canónica durante la instalación. Utiliza `redirect: "error"` porque no debe aceptar ninguna redirección inesperada en ese punto. Comprueba asimismo que se trata de la URL prevista y que el tipo declarado es HTML.

Esperar a que `response.redirected` sea verdadero permite detectar una redirección después de que se haya producido, no evitarla. En este caso es mejor declarar de antemano que una redirección invalida la descarga del documento canónico. Si el servidor ha cambiado su contrato, se interrumpe la instalación en lugar de asumir que cualquier destino es aceptable.

La versión utiliza otro nombre de caché. Así evita consultar accidentalmente la misma entrada que produjo el fallo anterior.

```js title="sw-v2.js"
const CACHE = "demo-shell-v2";
self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const canonical = new URL("/", self.location.origin);
    const response = await fetch(canonical, {
      redirect: "error", cache: "reload"
    });
    if (!response.ok || response.redirected ||
        response.url !== canonical.href ||
        response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "text/html") {
      throw new Error("Invalid shell");
    }
    const cache = await caches.open(CACHE);
    await cache.put(canonical, response);
    // Safe here only: the demo shell has no versioned app assets/data.
    await self.skipWaiting();
  })());
});
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key === "demo-shell-v1") await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener("message", event => {
  if (event.data === "VERSION") event.ports[0].postMessage("v2");
});
self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);
  if (event.request.mode !== "navigate" || event.request.method !== "GET" ||
      url.search ||
      url.origin !== self.location.origin) return;
  if (url.pathname === "/index.html") {
    event.respondWith(Response.redirect(
      new URL("/", self.location.origin), 308
    ));
  } else if (url.pathname === "/") {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      return await cache.match("/") || fetch(event.request);
    })());
  }
});
```

La navegación a la ruta antigua recibe una nueva respuesta 308 con destino conocido y de mismo origen. El navegador realiza entonces una navegación a `/`, y el worker responde a esa segunda solicitud con el HTML almacenado sin redirecciones previas.

El código solo intercepta navegaciones GET de mismo origen y sin parámetros de consulta. No convierte cualquier petición en HTML. Una solicitud a una ruta que desconoce sigue su comportamiento de red habitual, lo cual evita confundir una respuesta legítima de error con la entrega del documento principal.

En una aplicación publicada bajo un prefijo, por ejemplo `/herramienta/`, las URLs y el alcance del worker deben derivarse de ese prefijo. Copiar una ruta absoluta como `/` sin revisar el entorno podría hacer que el precache almacenase la portada de otro sitio en el mismo origen.

## Ejecutar la prueba completa en Chromium

Este tercer archivo inicia un servidor HTTP de loopback, sirve los dos scripts por la misma URL de registro y ejecuta el escenario dos veces: una con 301 y otra con 308. La versión del worker cambia en el servidor, pero se conserva el contexto del navegador y el puerto. De esta manera se prueba la migración de una instalación existente, no solo una instalación limpia.

La prueba crea además una caché independiente cuyo nombre no pertenece al documento principal. Después de la actualización verifica que se ha retirado únicamente la caché anterior del ejemplo y que esa otra caché sigue presente.

Utiliza Node.js y Playwright. En una carpeta de laboratorio independiente, los siguientes comandos preparan Playwright y descargan su Chromium compatible:

```bash
npm install playwright@1.62.1
npx playwright install chromium
node lab.cjs
```

En el entorno del ensayo se utilizó Playwright 1.62.1 y un ejecutable Chromium disponible de versión 158.0.8127.0 mediante la variable `CHROMIUM_PATH`; la descarga automática puede ofrecer otra revisión de navegador. El programa imprime la versión real, de modo que el lector pueda registrar la que utilizó. Este es el archivo `lab.cjs` ejecutado:

```js title="lab.cjs"
const {chromium} = require("playwright");
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const scripts = Object.fromEntries([1,2].map(v => [
  v, fs.readFileSync(path.join(__dirname,`sw-v${v}.js`), "utf8")
]));

async function run(browser, redirectStatus) {
  let revision = 1, port = 0, server;
  const handler = (req, res) => {
    const common = {"cache-control":"no-store"};
    if (req.url === "/index.html") {
      res.writeHead(redirectStatus, {...common, location:"/"}).end();
    } else if (req.url === "/") {
      res.writeHead(200, {...common, "content-type":"text/html"})
         .end(`<!doctype html><meta charset=utf-8><h1>Shell v${revision}</h1>`);
    } else if (req.url === "/sw.js") {
      res.writeHead(200, {...common, "content-type":"text/javascript"})
         .end(scripts[revision]);
    } else if (req.url === "/setup.html" || req.url === "/probe") {
      res.writeHead(200, {...common, "content-type":"text/html"}).end("setup");
    } else {
      res.writeHead(404, common).end();
    }
  };
  async function start() {
    server = http.createServer(handler);
    await new Promise((resolve, reject) =>
      server.once("error", reject).listen(port,"127.0.0.1",resolve));
    port = server.address().port;
  }
  async function stop() {
    if (!server?.listening) return;
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
  const context = await browser.newContext();
  try {
    await start();
    const origin = `http://127.0.0.1:${port}`;
    const direct = await context.newPage();
    const directResponse = await direct.goto(origin+"/index.html");
    const redirectRequest = directResponse.request().redirectedFrom();
    assert.equal((await redirectRequest.response()).status(), redirectStatus);
    assert.equal(direct.url(), origin+"/");
    assert.equal(await direct.locator("h1").textContent(), "Shell v1");
    await direct.close();

    const setup = await context.newPage();
    await setup.goto(origin+"/setup.html");
    await setup.evaluate(async () => {
      await navigator.serviceWorker.register("/sw.js", {updateViaCache:"none"});
      await navigator.serviceWorker.ready;
      await caches.open("unrelated-demo-data");
      window.navEvents = [];
      navigator.serviceWorker.addEventListener("message", event => {
        if (event.data.kind === "nav") window.navEvents.push(event.data);
      });
    });
    await setup.waitForFunction(() => !!navigator.serviceWorker.controller);
    const queryVersion = () => new Promise(resolve => {
      const channel = new MessageChannel();
      const timer = setTimeout(() => resolve(null),1000);
      channel.port1.onmessage = e => {
        clearTimeout(timer); resolve(e.data);
      };
      navigator.serviceWorker.controller.postMessage("VERSION", [channel.port2]);
    });
    assert.equal(await setup.evaluate(queryVersion), "v1");
    const old = await setup.evaluate(async () => {
      const c = await caches.open("demo-shell-v1");
      const r = await c.match("/index.html");
      return {status:r.status, redirected:r.redirected, url:r.url};
    });
    assert.equal(old.status, 200);
    assert.equal(old.redirected, true);
    assert.equal(old.url, origin+"/");
    await stop();
    assert.equal(await setup.evaluate(async () => {
      try { await fetch("/probe", {cache:"no-store"}); return "online"; }
      catch { return "offline"; }
    }), "offline");
    const oldOffline = await context.newPage();
    let error = "";
    try { await oldOffline.goto(origin+"/", {timeout:8000}); }
    catch (e) { error = e.message; }
    assert.match(error, /ERR_FAILED/);
    await oldOffline.close();
    await setup.waitForFunction(() => window.navEvents.length > 0);
    const nav = await setup.evaluate(() => window.navEvents.at(-1));
    assert.deepEqual(nav,{kind:"nav",mode:"navigate",redirect:"manual"});

    await start();
    revision = 2;
    await setup.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      await registration.update();
    });
    const deadline = Date.now() + 12000;
    let detected;
    do {
      detected = await setup.evaluate(queryVersion);
      if (detected === "v2") break;
      await new Promise(resolve => setTimeout(resolve, 100));
    } while (Date.now() < deadline);
    assert.equal(await setup.evaluate(queryVersion), "v2");
    for (let i = 0; i < 80; i++) {
      const ready = await setup.evaluate(async () => {
        const r = await navigator.serviceWorker.getRegistration();
        return r.active.state === "activated" &&
              !(await caches.keys()).includes("demo-shell-v1");
      });
      if (ready) break;
      await new Promise(resolve => setTimeout(resolve,100));
    }
    const cached = await setup.evaluate(async () => {
      const c = await caches.open("demo-shell-v2");
      const r = await c.match("/");
      return {status:r.status, redirected:r.redirected, url:r.url,
              keys:(await caches.keys()).sort()};
    });
    assert.equal(cached.status, 200);
    assert.equal(cached.redirected, false);
    assert.equal(cached.url, origin+"/");
    assert.deepEqual(cached.keys, ["demo-shell-v2","unrelated-demo-data"]);

    await stop();
    assert.equal(await setup.evaluate(async () => {
      try { await fetch("/probe", {cache:"no-store"}); return "online"; }
      catch { return "offline"; }
    }), "offline");
    for (const route of ["/", "/index.html"]) {
      const page = await context.newPage();
      const response = await page.goto(origin+route, {timeout:8000});
      assert.equal(response.status(),200);
      assert.equal(response.fromServiceWorker(),true);
      assert.equal(page.url(),origin+"/");
      assert.equal(await page.locator("h1").textContent(),"Shell v2");
      await page.close();
    }
    const unknown = await context.newPage();
    await assert.rejects(unknown.goto(origin+"/unknown",{timeout:8000}), /ERR_CONNECTION_REFUSED/);
    await unknown.close();
    console.log(`HTTP ${redirectStatus}: online redirect -> /; v1 cached 200 redirected=true; navigate/manual; offline ERR_FAILED`);
    console.log(`HTTP ${redirectStatus}: v2 activated; canonical 200 redirected=false; unrelated cache preserved`);
    console.log(`HTTP ${redirectStatus}: server stopped/probe failed; / and /index.html offline 200; unknown fails`);
  } finally {
    await context.close();
    await stop();
  }
}
(async () => {
  const browser = await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH || undefined});
  try {
    console.log("Chromium",browser.version());
    for (const code of [301,308]) await run(browser,code);
  } finally { await browser.close(); }
})().catch(e => {console.error(e);process.exitCode=1;});
```

La prueba automatizada no se limita a inspeccionar Cache Storage. Cierra el servidor HTTP de forma efectiva, intenta una solicitud a `/probe` sin caché y exige que esa solicitud falle. Luego abre páginas nuevas para comprobar la navegación sin poder recuperar el documento del servidor.

La salida observada fue:

```text
Chromium 158.0.8127.0
HTTP 301: online redirect -> /; v1 cached 200 redirected=true; navigate/manual; offline ERR_FAILED
HTTP 301: v2 activated; canonical 200 redirected=false; unrelated cache preserved
HTTP 301: server stopped/probe failed; / and /index.html offline 200; unknown fails
HTTP 308: online redirect -> /; v1 cached 200 redirected=true; navigate/manual; offline ERR_FAILED
HTTP 308: v2 activated; canonical 200 redirected=false; unrelated cache preserved
HTTP 308: server stopped/probe failed; / and /index.html offline 200; unknown fails
```

Estas fueron las diferencias en cada una de las dos configuraciones de redirección:

| Comprobación | Worker anterior | Worker corregido |
|---|---|---|
| Respuesta del precache | 200, redirect seguido | 200, sin redirección |
| Navegación GET a `/` sin servidor | ERR_FAILED | 200, Shell v2 |
| Navegación GET a `/index.html` sin servidor | No se ensayó por separado | 200, termina en `/` |
| Caché ajena al shell | Presente | Conservada |
| Ruta desconocida sin servidor | No se ensayó por separado | Error de conexión |

No se verificaron navegadores móviles, procesos de instalación del sistema operativo, autenticación ni una aplicación que cargue grandes conjuntos de datos. Detener el servidor prueba la falta de acceso a este origen, no todas las posibles condiciones de red de un teléfono. Es suficiente para aislar la diferencia entre estos dos workers.

## Cómo diagnosticarlo en una aplicación que ya existe

Si el fallo aparece después de un cambio de hosting, conviene inspeccionar primero el contrato de red fuera de la lógica de precache:

```bash
curl -sS -D - -o /dev/null https://example.com/index.html
curl -sS -D - -o /dev/null https://example.com/
```

Sustituye el dominio por el del entorno autorizado. No se está solicitando aquí seguir automáticamente las redirecciones, precisamente porque interesa ver el estado y el encabezado Location de cada respuesta.

Luego comprueba en una página controlada por el worker cuál es la respuesta que contiene realmente Cache Storage:

```js
const cache = await caches.open("demo-shell-v1");
const response = await cache.match("/index.html");
console.table({
  exists: !!response,
  status: response?.status,
  url: response?.url,
  redirected: response?.redirected
});
```

En una aplicación con Workbox, es posible que la clave utilizada por el precache incluya un parámetro de revisión generado por la librería. La [documentación de Workbox precaching](https://developer.chrome.com/docs/workbox/modules/workbox-precaching) explica cómo se determina esa clave. No conviene asumir que la llamada directa a `cache.match()` anterior funciona de la misma manera para una caché gestionada por esa biblioteca.

En las herramientas de desarrollo de Chromium también resulta útil inspeccionar el registro y distinguir el worker que se está instalando, el que espera activarse y el que controla actualmente la página. La mera existencia de un registro actualizado no garantiza que la navegación ya utilice su implementación.

Una prueba con un perfil nuevo puede comprobar que la instalación inicial funciona, pero no encontrar una regresión que aparece al migrar desde una versión previa. Mantener el mismo perfil, su registro y sus entradas permite observar si el cambio realmente llega a un usuario que había visitado la aplicación antes.

## Eliminar solo el precache obsoleto

Borrar todos los datos del sitio puede hacer que una instalación defectuosa desaparezca. También puede eliminar documentos locales, sesiones, preferencias y operaciones pendientes de sincronización. No debería tratarse como un procedimiento de actualización general.

En el laboratorio se elimina únicamente una caché conocida del shell anterior durante la activación del nuevo worker. Una aplicación real puede tener distintos tipos de almacenamiento que conviene administrar por separado:

- Copias versionadas del HTML y sus archivos ejecutables.
- Cachés de recursos descargados durante el uso.
- Datos locales persistentes, como documentos o acciones pendientes.

Los recursos de una compilación pueden requerir una política de conservación distinta a la de los documentos del usuario. La guía de [sincronización offline con outbox e IndexedDB](/posts/sincronizacion-offline-pwa-outbox-indexeddb/) explica una forma de conservar operaciones pendientes sin depender del precache del documento de entrada.

También importa el momento de activar una actualización. El ejemplo utiliza `skipWaiting()` y `clients.claim()` para hacer observable la sustitución durante el mismo ensayo, porque su documento es un HTML mínimo sin dependencias adicionales ni trabajo en edición. En una aplicación con varios paquetes JavaScript, activar inmediatamente y borrar la caché anterior puede dejar una pestaña que ejecuta código viejo intentando cargar un fragmento que ya no existe.

Por eso los cambios reales deben instalar primero los recursos completos de la nueva versión, comprobar que son coherentes y activar en un momento seguro. La interfaz puede informar de una actualización disponible y permitir terminar una tarea antes de recargar. La [explicación del ciclo de vida en Chrome for Developers](https://developer.chrome.com/docs/workbox/service-worker-lifecycle/) detalla los estados que intervienen en este proceso.

La URL del script debe mantenerse estable para que el navegador pueda descubrir actualizaciones de su registro incluso cuando una página todavía carga una compilación antigua. Durante el diagnóstico importa verificar también la política de caché HTTP aplicada al script. Cache Storage y la caché HTTP no son el mismo mecanismo.

## Alternativas y decisiones según la arquitectura

El ejemplo utiliza un comportamiento cache-first para una lista cerrada de navegaciones. No es la única estrategia posible.

| Estrategia | Cuándo encaja | Restricción |
|---|---|---|
| Precache de la URL canónica | Aplicación estática versionada | Hay que instalar todos los recursos necesarios |
| Red de preferencia con copia offline de respaldo | HTML que necesita actualizaciones frecuentes al conectarse | Debe existir una copia válida de respaldo |
| Página offline específica | Rutas dinámicas o contenido que no se puede reutilizar | No reproduce todas las funciones de la aplicación |
| Redirección explícita para alias conocidos | Direcciones antiguas que siguen identificando la misma entrada | Evitar bucles, rutas arbitrarias y destinos no autorizados |

Para una navegación que depende de autorización o datos personalizados, guardar una respuesta que llega desde una redirección hacia un acceso o una pantalla de inicio de sesión es particularmente delicado. No basta con descartar la redirección ni normalizar una ruta; se debe decidir qué respuestas se pueden conservar y bajo qué identidad. Tampoco conviene envolver automáticamente una respuesta redirigida dentro de un nuevo Response para eliminar su historial: eso puede ocultar que los bytes proceden de otra ubicación, con implicaciones para rutas relativas, contenido o política de acceso.

Una PWA que ya se instala correctamente puede presentar este problema, porque la instalación en el sistema y la capacidad de navegar sin conexión son comprobaciones diferentes. Si la dificultad es que el navegador nunca ofrece el flujo de instalación, el artículo sobre [el botón de instalación de una PWA](/posts/por-que-mi-pwa-no-muestra-boton-instalacion/) trata ese diagnóstico específico.

El criterio final para una corrección con precache consiste en comprobar la dirección pública y sus alias, la procedencia de los bytes almacenados, la versión del worker que controla la página y la navegación cuando el origen no responde. Así se evita que un 200 en la caché dé una falsa sensación de funcionamiento offline.
