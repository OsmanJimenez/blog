Una SPA de Angular puede ser indexable aunque se renderice en el navegador. El problema no es usar JavaScript: es **no saber qué información existe antes de que ese JavaScript funcione**. Una URL que exige descargar código y consultar una API para mostrar su respuesta introduce condiciones adicionales de acceso. SSR tampoco garantiza indexación: una directiva de exclusión o una canonical distinta pueden impedir el resultado esperado.

Separa las páginas que deben explicar algo de las pantallas donde el valor aparece al interactuar. La descripción verificable de un producto, sus requisitos y enlaces pueden estar en el documento inicial. El editor, el juego y el panel privado pueden seguir funcionando en cliente.

## Tres observaciones de una misma URL

Pregunta en qué momento se observó el contenido. Son tres comprobaciones distintas:

| Observación | Qué examinas | Qué no demuestra |
| --- | --- | --- |
| Respuesta HTTP | Código de estado, cabeceras y HTML entregado en la navegación inicial | Que el cliente arrancará sin errores |
| DOM sin ejecutar JavaScript | Árbol que obtiene el navegador al interpretar ese HTML | Que la aplicación conecta eventos o solicita datos |
| DOM después de arrancar | Contenido y metadatos que produce el navegador tras ejecutar la aplicación | Que todos los rastreadores ejecuten el mismo proceso o que el buscador indexe esa versión |

Ver código fuente permite estudiar la primera entrega. El inspector de elementos muestra normalmente la tercera. En Red, selecciona el documento de navegación directa, no una llamada JSON posterior.

Según la [documentación de Google sobre JavaScript y SEO](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics), Google puede ejecutar JavaScript y procesar el documento resultante. Rastreo, renderizado e indexación son etapas distintas. Una directiva noindex en el documento inicial puede impedir que se ejecute el código que pretende retirarla.

La **hidratación** reutiliza el DOM producido en servidor y conecta el funcionamiento de Angular. Si el documento inicial es una carcasa vacía, la aparición posterior del texto es renderizado cliente; si ya contiene el texto y después habilita interacciones, son beneficios diferentes. Los desajustes entre árboles se estudian en [NG0500 en Angular](/posts/angular-ng0500-hidratacion-ssr/), no son por sí mismos un diagnóstico de indexación.

## Una observación pública: la demo y su ficha son dos recursos

Se realizó una petición GET directa sin autenticación a tres URL públicas el 1 de enero de 2027. Se inspeccionó el HTML devuelto, excluyendo scripts y estilos del recuento de elementos. No se consultó Search Console ni se deduce de esta prueba qué páginas están indexadas.

| URL observada | HTTP | H1 y enlaces en el HTML inicial | Canonical y JSON-LD iniciales |
| --- | ---: | --- | --- |
| [Portafolio de Osman Jimenez](https://osmanjimenez.dev/) | 200 | H1 con su nombre y 544 elementos de enlace con href | Una canonical a la raíz; datos de perfil y sitio, entre otros |
| [Ficha pública de Hilavero](https://store.osmanjimenez.dev/fichas/hilavero/) | 200 | H1 «Hilavero», descripción del funcionamiento y 8 enlaces con href | Una canonical propia; un objeto WebApplication |
| [Demo interactiva de Hilavero](https://store.osmanjimenez.dev/apps/hilavero/) | 200 | Sin H1, main ni enlaces con href en el documento recibido | No se encontró canonical ni JSON-LD; sí título y meta descripción |

La ficha describe un juego de investigación basado en documentos. Su propósito se comprende en los 4.746 bytes de HTML comprobados. La demo respondió con 98.103 bytes y metadatos básicos, pero sin contenido de partida en el árbol inicial. Son longitudes de respuesta descomprimida, no mediciones de rendimiento.

La ficha puede dirigir a la experiencia mediante un enlace; la demo ejecuta el juego. No se afirma que esta última sea inaccesible después de ejecutar JavaScript ni que deba excluirse de buscadores. Son recursos distintos, no duplicados automáticamente.

Un producto local puede publicar una ficha genuina sin hacer público el espacio de trabajo del usuario. La [separación del visor 360° en FusaTour](/posts/fusatour-visor-360-angular-ssr-destruir/) muestra otra frontera: explicar un lugar sin iniciar inmediatamente el visor.

## Laboratorio real: el mismo Angular, dos primeras respuestas

El ejemplo sintético Cuaderno Prisma usa datos constantes y dominio ilustrativo. Se probó con Node 24.24.0, Angular 22.3.4, esbuild 0.28.2, Playwright 1.62.1 y Chromium 158.0.8127.0 (paquete 158.0.1). Se usó compilación JIT para simplificar; no la compilación optimizada de Angular CLI en producción. No se midieron velocidades.

Ambas variantes comparten componente, texto, metadatos y JavaScript. Una respuesta conserva la carcasa; la otra se genera con `renderApplication` y se guarda. El servidor local sirve los archivos, no ejecuta SSR en cada solicitud.

El contador distingue visualizar el documento de interactuar con él. Guarda los fragmentos reproducibles en un directorio vacío.

```bash
npm init -y
npm pkg set type=module
npm install --save-exact @angular/core@22.3.4 @angular/common@22.3.4 @angular/compiler@22.3.4 @angular/platform-browser@22.3.4 @angular/platform-server@22.3.4 rxjs@7.8.2 tslib@2.8.1 esbuild@0.28.2 playwright@1.62.1 @sparticuz/chromium@158.0.1
```

El paquete de Chromium corresponde a Linux. En otra plataforma adapta la ruta de ejecutable al navegador compatible con Playwright.

```js title="app.mjs"
import { Component, inject, signal,
  provideZonelessChangeDetection } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { Meta, Title } from '@angular/platform-browser';

export const NAME = 'Cuaderno Prisma';
export const ANSWER =
  'Guarda notas en el navegador sin crear una cuenta.';
export const CANONICAL = 'https://ejemplo.invalid/cuaderno/';
export const common = [provideZonelessChangeDetection()];

export const App = Component({
  selector: 'app-root',
  standalone: true,
  template: `<main>
    <h1>{{ name }}</h1>
    <p id="respuesta">{{ answer }}</p>
    <a href="/ayuda/">Leer la ayuda</a>
    <button (click)="increment()">Probar interacción</button>
    <output>{{ count() }}</output>
  </main>`,
})(class App {
  name = NAME;
  answer = ANSWER;
  count = signal(0);
  increment() { this.count.update(n => n + 1); }

  constructor() {
    const doc = inject(DOCUMENT);
    inject(Title).setTitle(NAME + ' | Ejemplo');
    inject(Meta).updateTag({ name: 'description', content: ANSWER });

    let canonical = doc.querySelector('link[rel="canonical"]');
    if (!canonical) {
      canonical = doc.createElement('link');
      canonical.setAttribute('rel', 'canonical');
      doc.head.appendChild(canonical);
    }
    canonical.setAttribute('href', CANONICAL);

    let ld = doc.getElementById('prisma-jsonld');
    if (!ld) {
      ld = doc.createElement('script');
      ld.id = 'prisma-jsonld';
      ld.type = 'application/ld+json';
      doc.head.appendChild(ld);
    }
    ld.textContent = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: NAME, description: ANSWER, url: CANONICAL
    });
  }
});
```

El contenido y los metadatos comparten datos. Se inyecta `DOCUMENT` y se utiliza `appendChild`: en esta prueba el documento servidor no implementaba `head.append`. En una aplicación multirruta, actualiza y retira metadatos cuando cambie la ruta; este componente único no modela esa responsabilidad.

El cliente detecta si recibe HTML generado para habilitar hidratación.

```js title="browser.mjs"
import '@angular/compiler';
import { bootstrapApplication, provideClientHydration }
  from '@angular/platform-browser';
import { App, common } from './app.mjs';

const rendered = Boolean(document.querySelector('app-root > main'));
await bootstrapApplication(App, {
  providers: [...common, ...(rendered ? [provideClientHydration()] : [])]
});
```

La compilación genera ambos documentos y un bundle. Se autorizó explícitamente el hostname sintético en el renderizador, conservando la validación de hosts de Angular.

```js title="build.mjs"
import '@angular/compiler';
import { bootstrapApplication, provideClientHydration }
  from '@angular/platform-browser';
import { renderApplication, provideServerRendering }
  from '@angular/platform-server';
import { build } from 'esbuild';
import { mkdir, writeFile } from 'node:fs/promises';
import { App, common } from './app.mjs';

const shell = '<!doctype html><html lang="es"><head>' +
  '<meta charset="utf-8"><title>Aplicación de ejemplo</title>' +
  '</head><body><app-root></app-root>' +
  '<' + 'script type="module" src="/app.js"></' + 'script></body></html>';

await mkdir('dist', { recursive: true });
await build({
  entryPoints: ['browser.mjs'], bundle: true, format: 'esm',
  platform: 'browser', outfile: 'dist/app.js',
  define: { ngDevMode: 'false' }, target: 'es2022'
});
await writeFile('dist/csr.html', shell);
await writeFile('dist/prerender.html', await renderApplication(
  context => bootstrapApplication(App, {
    providers: [...common, provideServerRendering(),
      provideClientHydration()]
  }, context),
  {
    document: shell, url: 'https://ejemplo.invalid/cuaderno/',
    allowedHosts: ['ejemplo.invalid']
  }
));
```

Ejecuta `node build.mjs`. En la prueba se obtuvieron 189 bytes de carcasa y 953 bytes de documento prerenderizado. No son resultados de rendimiento.

## Resultados cuando cambia una dependencia del cliente

Un servidor local entregó ambos archivos. Se probaron tres condiciones con contextos nuevos de Chromium: una navegación directa normal, sin JavaScript y con el bundle bloqueado. Se exigieron H1, respuesta, enlace con href, una descripción, una canonical y JSON-LD coherente.

| Estrategia | JavaScript normal | JavaScript desactivado | Bundle principal bloqueado |
| --- | --- | --- | --- |
| CSR | Todas las comprobaciones de contenido y contador funcional | Ninguna de las seis señales de contenido | Ninguna de las seis señales de contenido |
| HTML prerenderizado | Todas las comprobaciones de contenido y contador funcional | Todas las comprobaciones de contenido | Todas las comprobaciones de contenido |

Las seis navegaciones respondieron HTTP 200. En las dos normales el contador llegó a uno sin excepciones de página. No se ensayó interacción sin JavaScript o con bundle bloqueado. Una ruta inexistente respondió 404.

Chromium no emula el sistema de indexación de Google. Bloquear el bundle tampoco reproduce todos sus fallos. El experimento verifica una propiedad más limitada: en la variante prerenderizada la información principal existe cuando el cliente no puede enriquecerla.

Este comprobador sirve los archivos y repite las condiciones en Playwright.

```js title="test.mjs"
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import binary from '@sparticuz/chromium';
import assert from 'node:assert/strict';

const routes = {
  '/csr/cuaderno/': ['text/html', await readFile('dist/csr.html')],
  '/prerender/cuaderno/': [
    'text/html', await readFile('dist/prerender.html')
  ],
  '/app.js': ['text/javascript', await readFile('dist/app.js')]
};
const server = createServer((req, res) => {
  const file = routes[req.url];
  if (!file) {
    res.writeHead(404).end('No encontrado');
    return;
  }
  res.writeHead(200, { 'Content-Type': file[0] }).end(file[1]);
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const base = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({
  args: binary.args, executablePath: await binary.executablePath(),
  headless: true
});
try {
  for (const mode of ['csr', 'prerender']) {
    for (const state of ['normal', 'sin-js', 'bloqueado']) {
      const context = await browser.newContext({
        javaScriptEnabled: state !== 'sin-js'
      });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      if (state === 'bloqueado') {
        await page.route('**/app.js', route => route.abort());
      }
      const nav = await page.goto(base + '/' + mode + '/cuaderno/');
      assert.equal(nav.status(), 200);
      const present = mode === 'prerender' || state === 'normal';
      if (state === 'normal') await page.locator('#respuesta').waitFor();
      for (const selector of [
        'h1', '#respuesta', 'main a[href="/ayuda/"]',
        'link[rel="canonical"]', 'meta[name="description"]',
        'script[type="application/ld+json"]'
      ]) {
        assert.equal(await page.locator(selector).count(), present ? 1 : 0);
      }
      if (present) {
        const answer = await page.locator('#respuesta').textContent();
        const ld = JSON.parse(await page
          .locator('script[type="application/ld+json"]').textContent());
        assert.equal(answer, 'Guarda notas en el navegador sin crear una cuenta.');
        assert.equal(ld.description, answer);
        assert.equal(ld['@type'], 'WebApplication');
        assert.equal(await page.title(), 'Cuaderno Prisma | Ejemplo');
        assert.equal(await page.locator('meta[name=description]').getAttribute('content'), answer);
        assert.equal(await page.locator('link[rel="canonical"]')
          .getAttribute('href'), 'https://ejemplo.invalid/cuaderno/');
      }
      if (state === 'normal') {
        await page.getByRole('button').click();
        await page.locator('output').filter({ hasText: '1' }).waitFor();
        assert.equal(await page.locator('output').textContent(), '1');
        assert.equal(errors.length, 0);
      }
      await context.close();
    }
  }
  assert.equal((await fetch(base + '/no-existe/')).status, 404);
} finally {
  await browser.close();
  server.close();
}
```

Amplía la prueba con errores de API, contenido demorado y navegaciones entre productos. Espera el fragmento significativo, no un intervalo arbitrario. Si la respuesta aparece solo después de un clic, todavía no está en el documento inicial.

## Elegir la estrategia por tipo de ruta

La [guía oficial de renderizado híbrido de Angular](https://angular.dev/guide/ssr) permite elegir el modo por ruta, no solo por aplicación.

**Prerender (SSG):** genera documentos en compilación. Es útil con un catálogo finito que se reconstruye al publicar cambios. Una ficha añadida después de compilar requiere un archivo nuevo o una alternativa deliberada: su presencia en una API no prueba que exista el documento. Angular puede generar una salida estática sin servidor Node de renderizado.

**SSR:** genera HTML durante la solicitud, útil cuando el dato público no se conoce en compilación. Introduce disponibilidad del servidor, límites de obtención de datos y caché. No expongas datos de sesión en HTML público. La [clave de caché y el encabezado Vary](/posts/http-vary-variantes-clave-cache/) importan cuando una URL produce varias representaciones.

**CSR:** mantiene una arquitectura de archivos estáticos y ejecuta en navegador. Es razonable para espacios locales, herramientas privadas y resultados dependientes del usuario. Una pantalla CSR puede tener una entrada HTML informativa sin cambiar su motor.

Ejemplo de clasificación en un despliegue **híbrido con servidor**, distinto del laboratorio:

```ts title="app.routes.server.ts"
import { PrerenderFallback, RenderMode, ServerRoute } from '@angular/ssr';

export const serverRoutes: ServerRoute[] = [
  {
    path: 'fichas/:slug',
    renderMode: RenderMode.Prerender,
    fallback: PrerenderFallback.None,
    async getPrerenderParams() {
      return [{ slug: 'prisma' }];
    }
  },
  { path: 'app', renderMode: RenderMode.Client },
  { path: '**', renderMode: RenderMode.Server }
];
```

La lista de slugs representa el catálogo conocido al construir. Revisa el estado HTTP para fichas no producidas. En hosting estático, el SSR de la última línea no existe por sí mismo: el servidor debe servir los archivos disponibles y devolver el estado apropiado ante ausencias.

## Metadatos por URL, no por arranque global

Una descripción y una canonical en la raíz no bastan. Si dos fichas reciben el mismo index.html con canonical a la raíz, la declaración inicial contradice su individualidad. Cambiarla más tarde puede producir señales inconsistentes aunque el DOM visual sea correcto.

Configura datos públicos por producto: nombre, síntesis, URL definitiva, disponibilidad y requisitos verificables. Deriva cabecera, cuerpo y JSON-LD de esa información. `Title` y `Meta` son servicios de Angular; si solo se ejecutan al arrancar el cliente, la respuesta inicial no reflejará el producto.

Exige una única canonical cuando la uses, sin contradicciones con redirecciones, sitemap o JavaScript. La [guía de canonicalización de Google](https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls) explica preferencias entre duplicados; no constituye una orden de indexación. Dos recursos distintos no necesitan asignarse automáticamente la misma canonical.

Escribe encabezados y párrafos para el lector y usa [enlaces rastreables con href](https://developers.google.com/search/docs/crawling-indexing/links-crawlable). [WebApplication de Schema.org](https://schema.org/WebApplication) puede identificar la aplicación, pero no inventes un precio, valoración o plataforma. La [política de datos estructurados de Google](https://developers.google.com/search/docs/appearance/structured-data/sd-policies) exige información visible y pertinente. Un JSON válido no certifica afirmaciones ni garantiza resultados enriquecidos.

## Qué puede demostrarse y qué falta confirmar

La capacidad de responder no requiere dos versiones de la explicación. Publica una respuesta sustantiva única, con límites y enlaces. Verificar que pueda extraerse del HTML recibido beneficia también a consumidores que no ejecutan todo el cliente. No presupone que todos los asistentes funcionen igual.

La [guía de Google para funciones generativas de búsqueda](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide) enfatiza requisitos técnicos y contenido útil. No existe un modo Angular que garantice aparecer como respuesta generada.

Conserva las cuatro evidencias: HTTP de URL directa, DOM sin JavaScript, DOM con contenido principal y comportamiento ante fallo de un recurso. Verifica el 404 real. Repite tras desplegar: una regla de respaldo del CDN puede sustituir un documento correctamente generado.

La [Inspección de URL en Search Console](https://support.google.com/webmasters/answer/9012289/) permite al propietario estudiar lo que Google conoce y probar la versión en vivo. No prueba todas las condiciones de indexación. Un sitemap ayuda al descubrimiento; conserva [fechas lastmod reales](/posts/fusatour-sitemap-lastmod-fechas-editoriales/).

Si la ruta debe **explicar**, exige que su explicación esté en una primera respuesta verificable. Si debe **ejecutar**, conserva la programación cliente y añade una entrada pública adecuada. Las comprobaciones no prometen indexación ni posiciones: prueban qué datos sobreviven al fallo de una dependencia.