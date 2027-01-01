Un lector recibe una URL RSS y muestra titulares. La segunda fuente utiliza Atom, enlaces relativos, títulos con HTML y fechas de actualización. La tercera funciona al abrirla directamente, pero la aplicación no puede leer su respuesta con `fetch`.

**Un lector RSS/Atom sin backend propio puede funcionar muy bien con fuentes que permiten la lectura desde su origen web.** No puede prometer acceso a cualquier feed público. Además, obtener bytes correctamente es solo la primera parte: el XML recibido debe tratarse como datos externos no confiables. La normalización de enlaces, identidad, fechas y presentación pertenece a la aplicación, no al parser XML.

Construiremos un lector de texto con límites explícitos y una política de aceptación deliberadamente pequeña. A diferencia de un tutorial que prueba únicamente un feed válido, el laboratorio usa dos orígenes HTTP locales y fixtures adversos. Se ejecutó en Chromium 158.0.8127.0 con Node.js 24.24.0, el 1 de enero de 2027. No representa una medición ni una descripción de capacidades de ninguna aplicación comercial o personal.

## RSS 2.0 y Atom representan conceptos similares, pero no son intercambiables

La [especificación RSS 2.0 vigente del RSS Advisory Board](https://www.rssboard.org/rss-specification) describe un documento con un elemento raíz `rss`, versión 2.0 y un canal. El canal tiene título, enlace y descripción obligatorios, y contiene elementos `item`. En un elemento individual basta el título o la descripción; el enlace, identificador y fecha de publicación pueden faltar.

[Atom, definido en RFC 4287](https://www.rfc-editor.org/rfc/rfc4287.html), utiliza otra estructura, otro espacio de nombres y un contrato distinto. El feed y las entradas tienen metadatos obligatorios, entre ellos identificador, título y fecha de actualización. Las relaciones de enlace pueden distinguir la página alternativa del propio recurso Atom u otras representaciones.

| Concepto | RSS 2.0 | Atom |
| --- | --- | --- |
| Raíz | `rss` con versión 2.0 | `feed` del espacio de nombres Atom |
| Publicaciones | `channel / item` | `feed / entry` |
| Descripción | `description` | `summary` o `content` |
| Identidad | `guid` opcional | `id` obligatorio |
| Enlace navegable | Contenido de `link` | Atributo `href` de un enlace alternativo |
| Fecha | `pubDate`, opcional | `updated`, obligatoria; `published`, opcional |

En XML el prefijo de un elemento no forma parte de su identidad semántica. Un feed que usa `a:entry` puede ser tan válido como el que usa `entry` sin prefijo, si ambos pertenecen al espacio de nombres correcto. A la inversa, un elemento llamado `entry` de otro espacio de nombres no debe confundirse con el estándar Atom.

Por eso el parser del ejemplo examina hijos directos mediante `localName` y `namespaceURI`, en lugar de buscar cualquier elemento descendiente con determinado nombre. Evita que un campo de una extensión termine sustituyendo el título o la fecha real.

### Identidad y navegación son dos propiedades diferentes

En RSS, un `guid` puede representar una cadena opaca. El atributo `isPermaLink` indica si el publicador lo trata como enlace permanente y su valor predeterminado es verdadero, pero un consumidor no está obligado a convertir cualquier GUID en una dirección navegable. En este lector lo conservamos exclusivamente como identidad. Si no existe, aceptamos un enlace web como clave de respaldo; si tampoco existe ese enlace, descartamos la entrada porque la política del lector exige una identidad estable.

Atom dispone de un identificador persistente independiente de los enlaces. Conservamos esa identidad incluso cuando la entrada no tiene una página alternativa accesible. Para evitar duplicados dentro de una fuente, el ejemplo usa el identificador normalizado y conserva la primera aparición. En almacenamiento persistente asociaríamos además la identidad con la suscripción local: no deduplicaríamos publicaciones de distintos canales solo porque sus títulos o identificadores coincidan.

Una entrada RSS que contiene únicamente una descripción puede ser válida, aunque nuestro lector la descarte por ausencia de identidad.

## El enlace correcto puede depender de la respuesta y de xml:base

Usar el texto del enlace literalmente no basta. Por ejemplo, una fuente obtenida desde `https://example.com/noticias/feed.xml` podría enlazar a `articulos/uno`. La ruta se resuelve con la URL del documento. Si la solicitud inicial redirige a otra ubicación, la nueva base debe ser la URL final de la respuesta.

En Atom, RFC 4287 permite el atributo [`xml:base`](https://www.w3.org/TR/xmlbase/) en sus elementos. El ejemplo recorre los ancestros desde el nodo raíz hasta el enlace y aplica cada base sucesivamente. Esto permite reconstruir la dirección incluso cuando el feed, la entrada y el enlace definen niveles relativos diferentes. La selección se limita a enlaces alternativos de tipo HTML o sin tipo declarado; una relación `self` no se presenta como la página de la noticia.

RSS 2.0 emplea una convención más sencilla en los campos del núcleo. En la muestra admitimos algunos enlaces relativos por compatibilidad con publicaciones reales, resolviéndolos contra la respuesta final; no presentamos esa tolerancia como un requisito de conformidad RSS.

La normalización, basada en [URL de WHATWG](https://url.spec.whatwg.org/), acepta HTTP o HTTPS sin usuario ni contraseña. Eso no certifica confianza: mostramos el host y exigimos una acción del usuario. No descargamos adjuntos, imágenes ni recursos externos al analizar la lista. El HTTP local sirve al laboratorio; en producción conviene exigir HTTPS y suscripciones elegidas por el usuario.

## Las fechas requieren una política, no una conversión automática

Atom utiliza el formato de fecha y hora de [RFC 3339](https://www.rfc-editor.org/rfc/rfc3339.html); RSS 2.0 remite a [RFC 822](https://www.rfc-editor.org/rfc/rfc822.txt). Ambos permiten indicar una zona o desplazamiento temporal, pero la sintaxis es diferente. El lector debe evitar que la configuración regional del dispositivo o una conversión permisiva de JavaScript conviertan fechas erróneas en una fecha aparentemente correcta.

El laboratorio reconoce un subconjunto explícito. Para Atom acepta año de cuatro cifras, hora completa con segundos y desplazamiento numérico o UTC. Las fracciones se reducen a milisegundos. Para RSS admite meses en inglés, año de cuatro cifras, segundos opcionales y desplazamiento numérico, o las formas GMT, UT y UTC. El nombre del día de la semana es opcional y no se contrasta. No admite todas las variantes históricas de RFC 822, años de dos dígitos ni segundos intercalares.

Se comprueba la existencia del día en el calendario antes de aplicar el desplazamiento. Una fecha de febrero inválida no se normaliza accidentalmente a marzo. Las fechas ausentes o rechazadas en campos opcionales se representan como `null`; una entrada Atom cuya actualización obligatoria no es válida se rechaza.

Conservar `publishedAt` y `updatedAt` por separado también mejora la interfaz. Si solo conocemos la fecha de actualización, podemos mostrarla con esa etiqueta. No deberíamos presentar un cambio posterior como una noticia recién publicada ni usar la hora de descarga como fecha de publicación inventada.

## Implementación: tres límites además de la validación semántica

Reunimos descarga, parser y representación en un archivo reproducible, sin biblioteca XML ni servidor intermediario.

- Descarga: límite de un mebibyte de datos leídos y cancelación por tiempo. No se confía únicamente en `Content-Length`, que puede faltar o describir otra representación.
- Parser: rechazo conservador de DTD, XML mal formado y documentos que exceden el máximo de elementos o publicaciones.
- Presentación: texto literal y enlaces web filtrados, sin trasladar nodos del documento externo al DOM de la aplicación.

El límite de bytes precede al análisis XML. Se utiliza [`TextDecoder`](https://encoding.spec.whatwg.org/#interface-textdecoder) en modo estricto y se acepta únicamente UTF-8; otras codificaciones necesitan una estrategia de importación adicional. La política de [DTD de XML](https://www.w3.org/TR/xml/) rechaza incluso una declaración dentro de un comentario, por simplicidad defensiva. No depende de que un navegador concreto bloquee o no recursos asociados con entidades externas.

Una vez analizado el documento, un nodo de error de parsing indica que no podemos tratarlo como una fuente válida. El [estándar HTML de WHATWG, en su definición de DOMParser](https://html.spec.whatwg.org/multipage/dynamic-markup-insertion.html), especifica la representación de errores XML mediante elementos de error. Detectarlos no sustituye comprobar raíz, versión, espacios de nombres y metadatos.

```js title="feed.js"
const ATOM = "http://www.w3.org/2005/Atom";
const XML = "http://www.w3.org/XML/1998/namespace";
const MAX_BYTES = 1024 * 1024;
const MAX_ITEMS = 200;
const MAX_ELEMENTS = 20000;

class FeedError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

const fail = code => { throw new FeedError(code); };

function children(node, name, ns) {
  return Array.from(node.children).filter(
    e => e.localName === name && e.namespaceURI === ns
  );
}

function firstText(node, name, ns) {
  return children(node, name, ns)[0]?.textContent.trim() ?? "";
}

function requiredText(node, name, ns, code) {
  const nodes = children(node, name, ns);
  if (nodes.length !== 1 || !nodes[0].textContent.trim()) fail(code);
  return nodes[0].textContent.trim();
}

// No Date.parse implícito, zonas locales ni corrección silenciosa de fechas.
function instant(y, mo, d, h, mi, s, offset, ms = 0) {
  if (mo < 1 || mo > 12 || d < 1 || d > 31 ||
      h > 23 || mi > 59 || s > 59) return null;
  const date = new Date(0);
  date.setUTCFullYear(y, mo - 1, d);
  date.setUTCHours(h, mi, s, ms);
  if (date.getUTCFullYear() !== y ||
      date.getUTCMonth() !== mo - 1 ||
      date.getUTCDate() !== d) return null;
  return new Date(date.valueOf() - offset * 60000).toISOString();
}

function zone(value) {
  if (["GMT", "UT", "UTC", "Z"].includes(value.toUpperCase())) return 0;
  const m = /^([+-])(\d{2}):?(\d{2})$/.exec(value);
  if (!m || +m[2] > 23 || +m[3] > 59) return null;
  return (m[1] === "-" ? -1 : 1) * (+m[2] * 60 + +m[3]);
}

function atomDate(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:\d{2})$/i.exec(value);
  if (!m) return null;
  const off = zone(m[8]);
  if (off === null) return null;
  return instant(...m.slice(1, 7).map(Number), off,
    +((m[7] ?? "") + "000").slice(0, 3));
}

const months = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
function rssDate(value) {
  const m = /^(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun),\s*)?(\d{1,2})\s+(\w{3})\s+(\d{4})\s+(\d{2}):(\d{2})(?::(\d{2}))?\s+(GMT|UT|UTC|[+-]\d{4})$/i.exec(value);
  if (!m) return null;
  const off = zone(m[7]);
  const mo = months.indexOf(m[2].toLowerCase()) + 1;
  if (off === null) return null;
  return instant(+m[3], mo, +m[1], +m[4], +m[5], +(m[6] ?? 0), off);
}

function webUrl(value, base) {
  if (!value?.trim()) return null;
  try {
    const u = new URL(value, base);
    return (u.protocol === "https:" || u.protocol === "http:") &&
      !u.username && !u.password ? u.href : null;
  } catch {
    return null;
  }
}

function atomBase(node, responseUrl) {
  const ancestors = [];
  for (let n = node; n; n = n.parentElement) ancestors.unshift(n);
  let base = responseUrl;
  for (const n of ancestors) {
    if (n.hasAttributeNS(XML, "base")) {
      const part = n.getAttributeNS(XML, "base");
      if (!part) continue;
      base = webUrl(part, base);
      if (!base) return null;
    }
  }
  return base;
}

function normalizeRss(item, responseUrl) {
  const title = firstText(item, "title", null);
  const summary = firstText(item, "description", null);
  if (!title && !summary) fail("item-description");
  const url = webUrl(firstText(item, "link", null), responseUrl);
  const guid = firstText(item, "guid", null);
  const identity = guid ? "guid:" + guid : url ? "url:" + url : null;
  if (!identity) fail("item-identity");
  return {
    identity, title: title || "Sin título", summary, url,
    publishedAt: rssDate(firstText(item, "pubDate", null)),
    updatedAt: null
  };
}

function normalizeAtom(item, responseUrl) {
  const id = requiredText(item, "id", ATOM, "atom-required");
  const title = requiredText(item, "title", ATOM, "atom-required");
  const updatedAt = atomDate(requiredText(item, "updated", ATOM, "atom-required"));
  if (!updatedAt) fail("atom-required");
  let url = null;
  for (const link of children(item, "link", ATOM)) {
    if ((link.getAttribute("rel") ?? "alternate") !== "alternate") continue;
    const type = link.getAttribute("type");
    if (type && !["text/html", "application/xhtml+xml"].includes(type)) continue;
    const base = atomBase(link, responseUrl);
    if (base) url = webUrl(link.getAttribute("href"), base);
    if (url) break;
  }
  return {
    identity: "id:" + id, title, url,
    summary: firstText(item, "summary", ATOM) ||
             firstText(item, "content", ATOM),
    publishedAt: atomDate(firstText(item, "published", ATOM)),
    updatedAt
  };
}

function parseFeed(text, responseUrl) {
  const source = webUrl(responseUrl);
  if (!source) fail("source-url");
  if (new TextEncoder().encode(text).length > MAX_BYTES) fail("too-large");
  // Política conservadora para fuentes externas: no DTD ni entidades propias.
  if (/<!DOCTYPE\b/i.test(text)) fail("doctype");
  const encoding = /^\uFEFF?\s*<\?xml\s+[^?]*\bencoding\s*=\s*['"]([^'"]+)['"]/i.exec(text);
  if (encoding && encoding[1].toLowerCase() !== "utf-8") fail("encoding");
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.getElementsByTagNameNS("*", "parsererror").length) fail("xml");
  if (doc.getElementsByTagName("*").length > MAX_ELEMENTS) fail("too-many-elements");
  const root = doc.documentElement;
  let format, entries, title, normalize;
  if (root.localName === "rss" && root.namespaceURI === null &&
      root.getAttribute("version") === "2.0") {
    const channels = children(root, "channel", null);
    if (channels.length !== 1) fail("rss-channel");
    const channel = channels[0];
    title = requiredText(channel, "title", null, "rss-required");
    requiredText(channel, "description", null, "rss-required");
    if (!webUrl(requiredText(channel, "link", null, "rss-required"), source))
      fail("rss-required");
    format = "rss";
    entries = children(channel, "item", null);
    normalize = normalizeRss;
  } else if (root.localName === "feed" && root.namespaceURI === ATOM) {
    title = requiredText(root, "title", ATOM, "atom-feed-required");
    requiredText(root, "id", ATOM, "atom-feed-required");
    if (!atomDate(requiredText(root, "updated", ATOM, "atom-feed-required")))
      fail("atom-feed-required");
    format = "atom";
    entries = children(root, "entry", ATOM);
    normalize = normalizeAtom;
  } else {
    fail("format");
  }
  if (entries.length > MAX_ITEMS) fail("too-many-items");

  const items = [], rejected = [], seen = new Set();
  for (const [index, element] of entries.entries()) {
    try {
      const item = normalize(element, source);
      if (seen.has(item.identity)) fail("duplicate");
      seen.add(item.identity);
      items.push(item);
    } catch (e) {
      if (!(e instanceof FeedError)) throw e;
      rejected.push({ index, reason: e.code });
    }
  }
  return { source, format, title, items, rejected };
}

async function readUtf8(response) {
  if (!response.body) fail("body");
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0, text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_BYTES) fail("too-large");
      try { text += decoder.decode(value, { stream: true }); }
      catch { fail("encoding"); }
    }
    try { return text + decoder.decode(); }
    catch { fail("encoding"); }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

async function fetchFeed(input, timeout = 8000) {
  const url = webUrl(input);
  if (!url) fail("source-url");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, {
      mode: "cors", credentials: "omit", referrerPolicy: "no-referrer",
      signal: controller.signal
    });
    if (!response.ok) fail("http-" + response.status);
    return parseFeed(await readUtf8(response), response.url);
  } catch (e) {
    if (e instanceof FeedError) throw e;
    if (controller.signal.aborted) fail("timeout");
    fail("network-or-cors");
  } finally {
    clearTimeout(timer);
  }
}

function renderItem(item, container) {
  const article = document.createElement("article");
  const title = document.createElement("h2");
  const description = document.createElement("p");
  title.textContent = item.title;
  description.textContent = item.summary;
  article.append(title, description);

  const url = webUrl(item.url);
  if (url) {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.textContent = "Abrir en " + new URL(url).hostname;
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
    article.append(anchor);
  }
  container.append(article);
}
```

Los límites son políticas de ejemplo, no umbrales estándar. El contador de elementos actúa después de construir el árbol; no garantiza un límite absoluto de memoria. Para mayor volumen, evalúa análisis incremental, ejecución aislada con cancelación y límites según el dispositivo.

El resultado normalizado contiene las publicaciones admitidas y una lista de rechazos con posición y motivo. Un error de documento invalida la fuente; un error de identidad, contenido o metadatos de una entrada no elimina sus compañeras correctas. Esta distinción facilita conservar una copia local anterior cuando falla la red en lugar de sustituirla por una lista vacía.

El ejemplo no es un validador integral de ambos estándares: no aplica un esquema Relax NG de Atom, no resuelve todas las variantes de relaciones o extensiones de RSS, no descarga contenido Atom externo y no convierte HTML enriquecido en texto limpio. Examina los metadatos obligatorios seleccionados, la forma y las reglas de publicación que necesita este lector.

## Por qué el texto de una descripción no debe convertirse en HTML

Una descripción RSS puede contener HTML escapado o incluido como CDATA. Atom contempla distintos tipos de contenido, incluido HTML y XHTML. Aunque el documento XML original esté separado de la página, trasladar nodos externos o asignar sus cadenas a `innerHTML` cambia las condiciones de seguridad.

El lector utiliza la propiedad `textContent`, cuyo comportamiento está definido por el [estándar DOM](https://dom.spec.whatwg.org/): sustituye el contenido por texto, no interpreta esa cadena como marcado. Una descripción con caracteres que parecen una etiqueta de imagen se muestra literalmente. Para depurar o construir un lector sencillo puede ser suficiente; puede resultar menos agradable con fuentes que envían resúmenes muy enriquecidos.

Si el producto necesita HTML con formato, debe definir una lista de elementos y atributos permitidos, aplicar un sanitizador mantenido y controlar los enlaces que resulten. Las imágenes remotas también pueden revelar datos de conexión al publicador. No deben cargarse automáticamente sin una decisión explícita.

Esta es la misma separación que se aplica al [procesar JSON externo mediante uniones discriminadas y never](/posts/typescript-uniones-discriminadas-never-json/): no confundir un dato recibido con un modelo interno ya validado.

## CORS explica por qué abrir una fuente no equivale a poder leerla

La [especificación Fetch de WHATWG](https://fetch.spec.whatwg.org/) define CORS como un mecanismo de autorización de lectura entre orígenes. Una navegación a la URL de un feed puede mostrar perfectamente su XML. Una aplicación ubicada en otro origen necesita que esa respuesta le permita leer el contenido.

La solicitud GET usa modo `cors`, omite credenciales y referente, y no añade cabeceras personalizadas. El servidor todavía puede conocer el origen de la petición y la dirección de red del cliente. Incluso una solicitud GET sencilla puede llegar al servidor y recibir un 200 sin que el código JavaScript tenga acceso al cuerpo: la respuesta debe declarar `Access-Control-Allow-Origin`: un origen permitido o, sin credenciales, el comodín.

La tentación de cambiar a `mode: "no-cors"` no resuelve el problema. En ese escenario, una respuesta opaca oculta su estado HTTP, cabeceras y contenido al programa. El parser no puede analizar el XML que no puede leer.

Tampoco hay una forma fiable de distinguir todos los fallos de CORS de los fallos de DNS, conexión o TLS mediante una única excepción de Fetch. Presentamos el error como `network-or-cors`, dejando a las herramientas de desarrollo el diagnóstico detallado. Una respuesta permitida con 404 genera otra clase de fallo: el navegador sí pudo leer el estado HTTP. Para ampliar la investigación de errores, consulta la [guía de CORS en aplicaciones frontend](/posts/solucionar-errores-cors-aplicaciones-frontend/).

Sin backend propio, las alternativas razonables son consumir fuentes compatibles con CORS, solicitar al publicador que permita el origen del lector o admitir una importación de contenido local elegida por el usuario. Un proxy público de terceros implica entregar datos de suscripción y tráfico a otra entidad. No es una solución transparente de privacidad. Un proxy propio, si alguna vez se justifica, es infraestructura adicional que necesitaría políticas contra solicitudes a destinos internos, abuso y respuesta excesiva.

## Laboratorio: fixtures y dos orígenes reales sin depender de feeds externos

Los pasos requieren Node.js y [Playwright con Chromium](https://playwright.dev/docs/api/class-browser) instalado, en un directorio desechable. Copia el archivo anterior como `feed.js` y el siguiente como `lab.mjs`. Si ya tienes Playwright instalado en un proyecto, puedes ejecutar el laboratorio con `PW_ROOT` apuntando a ese proyecto.

```bash
npm install -D @playwright/test
npx playwright install chromium
node lab.mjs
```

Los servidores son exclusivos de la prueba y escuchan en localhost con puertos libres. No representan una dependencia del lector, que sigue siendo código de navegador. Ambos son orígenes diferentes por su puerto. La variable opcional `CHROMIUM_PATH` permite reutilizar un Chromium disponible en el equipo. Los argumentos especiales controlados mediante `LAB_CONTAINER` se reservaron para la ejecución en un contenedor de pruebas aislado; no desactives el sandbox en tu sesión normal de navegación.

```js title="lab.mjs"
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const require = createRequire(resolve(process.env.PW_ROOT || ".", "package.json"));
const { chromium } = require("@playwright/test");
const code = readFileSync(new URL("./feed.js", import.meta.url), "utf8");

const badScheme = ["java", "script:"].join("");
const rss = `<rss version="2.0" xmlns:ext="urn:extension">
  <channel><title>RSS de prueba</title>
  <link>https://example.test/</link><description>Canal</description>
  <item><ext:title>Ignorar extensión</ext:title><title>Primera nota</title>
    <guid isPermaLink="false">n-1</guid><link>post/one</link>
    <pubDate>Fri, 01 Jan 2027 07:00:00 +0000</pubDate></item>
  <item><guid isPermaLink="false">n-2</guid>
    <description><![CDATA[<img src="/pixel">Texto literal]]></description>
    <pubDate>31 Feb 2027 10:00:00 GMT</pubDate>
    <link>${badScheme}void(0)</link></item>
  <item><title>Duplicado</title><guid>n-1</guid></item>
  <item><title>Sin identificador ni enlace</title></item>
  <item><guid>n-invalid</guid></item>
  <item><title>GUID no equivale a enlace</title>
    <guid>https://example.test/id</guid></item>
  <item><title>Solo enlace</title><link>/other</link></item>
  </channel></rss>`;

const atom = `<a:feed xmlns:a="http://www.w3.org/2005/Atom"
 xml:base="https://example.test/docs/">
 <a:title>Atom de prueba</a:title><a:id>urn:feed:test</a:id>
 <a:updated>2027-01-01T07:00:00Z</a:updated>
 <a:entry xml:base="2027/">
  <a:id>urn:item:one</a:id><a:title>Una entrada</a:title>
  <a:updated>2027-01-01T02:00:00-05:00</a:updated>
  <a:published>2026-12-31T23:30:00-05:00</a:published>
  <a:link rel="self" href="entry.xml"/>
  <a:link rel="alternate" type="application/json" href="entry.json"/>
  <a:link href="${badScheme}void(0)"/>
  <a:link href="story" xml:base="posts/"/>
  <a:summary type="html">&lt;b&gt;Texto&lt;/b&gt;</a:summary>
 </a:entry>
 <a:entry><a:id>urn:item:bad</a:id><a:title>Fecha inválida</a:title>
  <a:updated>2027-02-30T10:00:00Z</a:updated></a:entry>
 <a:entry><a:id>urn:item:two</a:id><a:title>Sin enlace</a:title>
  <a:updated>2027-01-01T07:00:00Z</a:updated>
  <a:published>sin fecha</a:published></a:entry>
 <a:entry><a:id>urn:item:one</a:id><a:title>Duplicada</a:title>
  <a:updated>2027-01-01T07:00:00Z</a:updated></a:entry>
</a:feed>`;

let pixelRequests = 0, sentDeny = 0, serverA, serverB, browser;
async function listen(handler) {
  const server = createServer(handler);
  await new Promise(ok => server.listen(0, "127.0.0.1", ok));
  return [server, "http://127.0.0.1:" + server.address().port];
}

try {
  let originA, originB;
  [serverA, originA] = await listen((req, res) => {
    if (req.url === "/pixel") pixelRequests++;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.end('<!doctype html><html><body><main id="output"></main></body></html>');
  });
  [serverB, originB] = await listen((req, res) => {
    res.setHeader("Content-Type", "application/rss+xml; charset=utf-8");
    if (req.url !== "/deny")
      res.setHeader("Access-Control-Allow-Origin", originA);
    if (req.url === "/deny") {
      res.once("finish", () => { if (res.statusCode === 200) sentDeny++; });
    }
    if (req.url === "/missing") {
      res.statusCode = 404; return res.end("no");
    }
    if (req.url === "/redirect") {
      res.statusCode = 302;
      res.setHeader("Location", "/feeds/allow"); return res.end();
    }
    if (req.url === "/large") return res.end("x".repeat(1024*1024+1));
    if (req.url === "/invalid-utf8") return res.end(Buffer.from([255]));
    if (req.url === "/html") return res.end("<html><body>fallback</body></html>");
    if (req.url === "/slow") return setTimeout(() => res.end(rss), 600);
    res.end(rss);
  });

  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROMIUM_PATH,
    args: process.env.LAB_CONTAINER === "1" ? ["--no-sandbox", "--disable-dev-shm-usage"] : []
  });
  const page = await browser.newPage();
  await page.goto(originA);
  await page.addScriptTag({ content: code });
  const result = await page.evaluate(async ({rss, atom, originB}) => {
    let passed = 0;
    const eq = (actual, expected, label) => {
      if (JSON.stringify(actual) !== JSON.stringify(expected))
        throw Error(label + ": " + JSON.stringify(actual));
      passed++;
    };
    const error = fn => { try { fn(); } catch(e) {return e.code;} };
    const asyncError = async fn => {
      try { await fn(); } catch(e) { return e.code; }
    };

    const r = parseFeed(rss, "https://example.test/feed/index.xml");
    eq(r.format, "rss", "RSS format");
    eq(r.items.length, 4, "RSS accepted");
    eq(r.rejected.map(x=>x.reason), ["duplicate","item-identity","item-description"], "RSS rejected");
    eq(r.items[0].title, "Primera nota", "ignore foreign namespace");
    eq(r.items[0].url, "https://example.test/feed/post/one", "RSS base");
    eq(r.items[0].publishedAt, "2027-01-01T07:00:00.000Z", "RSS date");
    eq(r.items[1].publishedAt, null, "bad RSS calendar");
    eq(r.items[1].url, null, "unsafe scheme");
    eq(r.items[2].url, null, "guid not navigation");
    eq(r.items[3].identity, "url:https://example.test/other", "link fallback");

    const a = parseFeed(atom, "https://example.test/feed.xml");
    eq(a.items.length, 2, "Atom accepted");
    eq(a.rejected.map(x=>x.reason), ["atom-required","duplicate"], "Atom rejected");
    eq(a.items[0].url, "https://example.test/docs/2027/posts/story", "inherited XML Base");
    eq(a.items[0].updatedAt, "2027-01-01T07:00:00.000Z", "Atom timezone");
    eq(a.items[0].publishedAt, "2027-01-01T04:30:00.000Z", "Atom published");
    eq(a.items[0].summary, "<b>Texto</b>", "literal markup");
    eq(a.items[1].publishedAt, null, "invalid optional date");
    eq(a.items[1].url, null, "no link");

    eq(error(()=>parseFeed("<rss>", "https://example.test/")), "xml", "malformed XML");
    eq(error(()=>parseFeed("<feed xmlns='urn:wrong'/>","https://example.test/")), "format", "wrong namespace");
    eq(error(()=>parseFeed("<!DOCTYPE rss><rss/>","https://example.test/")), "doctype", "no DTD");
    eq(error(()=>parseFeed('<?xml version="1.0" encoding="ISO-8859-1"?><rss/>',"https://example.test/")), "encoding", "unsupported declaration");
    eq(error(()=>parseFeed(rss.replace('version="2.0"','version="1.0"'),"https://example.test/")), "format", "unsupported version");
    eq(error(()=>parseFeed("<rss version='2.0'><channel/><channel/></rss>","https://example.test/")), "rss-channel", "channel cardinality");
    eq(error(()=>parseFeed("<feed xmlns='"+ATOM+"'/>","https://example.test/")), "atom-feed-required", "feed metadata");
    const dupField = atom.replace("<a:title>Una entrada</a:title>", "<a:title>Una entrada</a:title><a:title>Duplicado</a:title>");
    eq(parseFeed(dupField,"https://example.test/").rejected[0].reason, "atom-required", "required field cardinality");
    const dupChannel = rss.replace("<title>RSS de prueba</title>", "<title>RSS de prueba</title><title>Otro</title>");
    eq(error(()=>parseFeed(dupChannel,"https://example.test/")), "rss-required", "channel field cardinality");
    eq(error(()=>parseFeed("x".repeat(MAX_BYTES+1),"https://example.test/")), "too-large", "direct size limit");
    const many = rss.replace("</channel>", "<item><title>X</title><guid>X</guid></item>".repeat(201)+"</channel>");
    eq(error(()=>parseFeed(many,"https://example.test/")), "too-many-items", "entry limit");
    const noisy = rss.replace("</channel>", "<x/>".repeat(20001)+"</channel>");
    eq(error(()=>parseFeed(noisy,"https://example.test/")), "too-many-elements", "DOM element limit");
    eq(atomDate("2027-02-29T00:00:00Z"), null, "non-leap date");
    eq(atomDate("2028-02-29T00:00:00Z"), "2028-02-29T00:00:00.000Z", "leap date");
    eq(atomDate("2027-01-01T07:00:00+25:00"), null, "offset range");
    eq(atomDate("2027-01-01T07:00:60Z"), null, "leap second unsupported");
    eq(rssDate("1 Jan 2027 02:00 -0500"), "2027-01-01T07:00:00.000Z", "RSS no seconds");
    eq(webUrl("https://name:secret@example.test"), null, "userinfo rejected");

    renderItem(r.items[1], document.querySelector("#output"));
    eq(document.querySelector("#output img"), null, "no live img");
    eq(document.querySelector("#output p").textContent,
      '<img src="/pixel">Texto literal', "render literal");
    eq(document.querySelector("#output a"), null, "no unsafe link");

    const allowed = await fetchFeed(originB+"/allow");
    eq(allowed.items.length, 4, "CORS allowed");
    eq(await asyncError(()=>fetchFeed(originB+"/deny")), "network-or-cors", "CORS denied");
    const opaque = await fetch(originB+"/deny", {mode:"no-cors", credentials:"omit"});
    eq([opaque.type,opaque.status,opaque.body,await opaque.text()], ["opaque",0,null,""], "opaque");
    eq(await asyncError(()=>fetchFeed(originB+"/missing")), "http-404", "HTTP error");
    eq(await asyncError(()=>fetchFeed(originB+"/html")), "format", "HTML fallback");
    eq(await asyncError(()=>fetchFeed(originB+"/large")), "too-large", "stream byte limit");
    eq(await asyncError(()=>fetchFeed(originB+"/invalid-utf8")), "encoding", "strict UTF-8");
    const redirected = await fetchFeed(originB+"/redirect");
    eq(redirected.source, originB+"/feeds/allow", "final response URL");
    eq(redirected.items[0].url, originB+"/feeds/post/one", "redirect base");
    eq(await asyncError(()=>fetchFeed(originB+"/slow",80)), "timeout", "timeout");
    return { passed, rss: r.items.length, rssRejected: r.rejected,
      atom: a.items.length, atomRejected: a.rejected };
  }, {rss, atom, originB});
  await page.waitForTimeout(150);
  assert.equal(pixelRequests,0);
  assert.equal(sentDeny,2);
  console.log("Chromium",browser.version());
  console.log(JSON.stringify({...result,pixelRequests,sentDeny,serverChecks:2},null,2));
} finally {
  await browser?.close();
  serverA?.close();
  serverB?.close();
}
```

### Qué comprobamos

La ejecución local produjo 49 aserciones en Chromium y 2 comprobaciones adicionales en los servidores HTTP. Las fuentes, las identidades y los enlaces son fixtures sintéticos; en particular, no dependemos de que un proveedor externo conserve una configuración CORS determinada.

| Caso | Resultado |
| --- | --- |
| RSS con extensión, GUID y enlace relativo | 4 entradas aceptadas; 3 rechazadas |
| Atom con prefijo y bases XML anidadas | 2 entradas aceptadas; 2 rechazadas |
| Identidad repetida o metadatos imprescindibles incorrectos | Rechazo localizado en la entrada |
| DTD, XML erróneo, namespace desconocido o demasiados elementos | Rechazo del documento |
| Fecha imposible, enlace con esquema no permitido o información opcional ausente | Fecha/enlace nulo o rechazo según la política |
| Descripción con etiqueta de imagen | Texto literal, ningún elemento imagen vivo; cero peticiones a la ruta de prueba |
| Feed permitido desde el otro origen | Cuatro entradas recuperadas |
| Sin autorización CORS | Dos respuestas 200 enviadas por el servidor; la primera lectura falla |
| Solicitud sin CORS | Respuesta opaca, estado 0, cuerpo nulo y texto vacío |
| 404 permitido, falso feed HTML, exceso de bytes, UTF-8 inválido | Cuatro fallos diferenciados |
| Redirección y demora artificial | Base final correcta y cancelación por tiempo |

El servidor registró dos respuestas 200 sin autorización CORS; Chromium rechazó la primera lectura y ocultó el contenido en la segunda.

## Qué añadir antes de convertirlo en un lector cotidiano

Persiste el estado por suscripción y conserva los últimos datos correctos cuando una actualización falla. Almacenarlos en IndexedDB puede reducir las peticiones, pero una copia antigua exige indicar su hora de sincronización. El contenido local debería volver a pasar por la normalización relevante cuando lo presente una versión nueva de la aplicación.

Un service worker puede facilitar la apertura offline del lector, no concederle autorización para acceder a fuentes que no comparten sus respuestas. Si el archivo almacenado y el de red no se comportan igual, el [análisis de precache y redirecciones de service workers](/posts/service-worker-precache-redireccion-navegacion-offline/) explica por qué una respuesta válida en un escenario no demuestra el funcionamiento del otro.

Un lector local útil se define tanto por lo que acepta como por lo que rechaza. Al publicar su contrato de compatibilidad, evita convertir restricciones del navegador en errores misteriosos y trata las fuentes externas como datos, sin prometer compatibilidad universal.
