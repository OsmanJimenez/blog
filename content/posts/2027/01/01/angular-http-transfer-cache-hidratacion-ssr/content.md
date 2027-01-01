Una página Angular con SSR puede solicitar el catálogo durante el renderizado de servidor y volver a pedir exactamente lo mismo al iniciar el navegador. La solución no tiene por qué ser saltarse la llamada en cliente: **HTTP transfer cache** permite que el `HttpClient` del navegador reciba una respuesta ya obtenida durante el renderizado inicial, de modo que el componente ejecute su flujo normal sin repetir necesariamente la solicitud de red.

No es una caché de toda la sesión. Tampoco convierte una consulta personalizada en una respuesta pública o un POST de escritura en una operación segura. Para utilizarla bien debes comprobar tres aspectos: si la solicitud es elegible, si el servidor y el navegador describen la misma solicitud y si es correcto incorporar esos datos al documento HTML.

## Dos ejecuciones, una respuesta transferida

Imagina una ficha pública que obtiene el nombre y las categorías de un catálogo. En el servidor Angular arranca, el componente se suscribe a `HttpClient` y espera datos. La primera respuesta HTML incluye contenido renderizado y, para consultas elegibles, información serializada de la respuesta HTTP.

Cuando arranca en el navegador, el mismo componente puede volver a construir y suscribirse a su observable. El mecanismo de transferencia intercepta la solicitud: si reconoce la entrada, devuelve una respuesta del estado transferido sin realizar ese viaje de red. No se debe sustituir el observable por un estado inventado solo porque el HTML ya muestre el catálogo.

La [guía oficial de SSR](https://angular.dev/guide/ssr) documenta que el cliente deja de reutilizar esta caché cuando Angular alcanza estabilidad. Una actualización posterior, una interacción o una nueva navegación necesitan su política normal de datos; no cuentes con que la entrada de arranque siga vigente. Una caché de consultas persistente, un Service Worker o el caché HTTP del navegador son capas distintas.

Esto también separa dos propiedades del documento: el HTML inicial permite leer contenido antes de ejecutar código, como se comprobó en [Angular, HTML inicial e indexabilidad](/posts/angular-spa-html-inicial-indexabilidad-prerender/); la transferencia reduce una duplicación de red que puede aparecer al arrancar. Un árbol reutilizado durante la hidratación no demuestra por sí solo que no haya una segunda llamada a la API.

## Qué acepta Angular 22.3.4

Se consultó la documentación de [HttpTransferCacheOptions](https://angular.dev/api/common/http/HttpTransferCacheOptions), correspondiente a Angular 22.3.4, y el paquete exacto empleado en el laboratorio. Hay diferencias entre versiones: no extrapoles esta tabla a un Angular anterior sin consultar su contrato.

| Condición en 22.3.4 | Comportamiento predeterminado | Decisión recomendable |
| --- | --- | --- |
| GET, HEAD y QUERY elegibles | Pueden reutilizarse | Mantener para lecturas públicas equivalentes |
| POST | No se incluye por defecto | Habilitar únicamente consultas de lectura expresamente identificadas |
| Authorization, Proxy-Authorization o Cookie | Excluidas las solicitudes que contienen esas cabeceras | No activar la excepción por conveniencia |
| withCredentials o credentials explícito include/same-origin | Excluidos | Mantener fuera respuestas dependientes de sesión |
| Cache-Control no-store, no-cache o private en solicitud o respuesta | Excluidas | Respetar la intención del contrato |
| Fetch cache no-store/no-cache; respuesta con Set-Cookie | Excluidas | No forzar transferencia para esos casos |
| Cabeceras de respuesta | No se incluyen de forma predeterminada | Seleccionar únicamente las necesarias |

La opción `includeRequestsWithAuthHeaders` puede levantar la restricción de cabeceras de autenticación; `includeRequestsWithCredentials` corresponde a las solicitudes que envían credenciales explícitamente. `includeNonCacheableRequests` permite excepciones a las restricciones de caché documentadas. Las opciones existen, pero una aplicación que únicamente necesita un catálogo público no tiene motivo para activar las tres.

Tampoco hay que confundir el verbo HTTP con la intención de la operación. Una consulta GraphQL de solo lectura transmitida con POST puede reutilizar una respuesta si es apropiada para ambas ejecuciones. No habilites todos los POST de un cliente que también crea registros o ejecuta acciones. La caché no reemplaza la [idempotencia de una operación POST](/posts/idempotencia-http-post-spring-postgresql/) ni convierte una mutación en una consulta. La API documenta además restricciones de cuerpos binarios o multipart: evita generalizar el ejemplo de un cuerpo JSON a cualquier tipo de carga.

## Una cabecera incluida no forma parte automáticamente de la clave

Al inspeccionar el código de `@angular/common@22.3.4` instalado para la prueba, la construcción de la clave utiliza método, tipo de respuesta, URL, cuerpo serializado y parámetros. Los parámetros de HttpParams se normalizan; las cabeceras de solicitud no se agregan a esa composición. La representación interna es un detalle de implementación, no una clave pública que debas generar o almacenar manualmente.

Esto importa si la API selecciona idioma, variante de catálogo u otra representación mediante una cabecera. Supón que el SSR solicita un recurso con una marca de idioma es y el navegador solicita la misma URL con en. En el laboratorio real esa segunda ejecución recibió el valor es transferido, aun cuando la respuesta HTTP contenía `Vary: X-Lab-Language`. Tras alcanzar estabilidad y volver a consultar, recibió en. La observación pertenece al mecanismo de Angular, no al comportamiento general de un caché HTTP de red.

La [semántica de Vary y la clave de caché HTTP](/posts/http-vary-variantes-clave-cache/) sigue siendo importante para proxies y respuestas HTTP. No asumas que esos criterios se incorporan automáticamente a la identidad de esta transferencia. Para un recurso público con variantes, puedes representar la variante estable en la URL o en sus parámetros, mantener la misma en ambas ejecuciones y probar el resultado. Si en realidad debe variar durante el arranque, excluye esa consulta de la transferencia o controla explícitamente cuándo se actualiza.

Otro fallo frecuente es que dos equipos crean que llaman a la misma API cuando el servidor utiliza una dirección interna y el navegador la pública. El token [HTTP_TRANSFER_CACHE_ORIGIN_MAP](https://angular.dev/api/common/http/HTTP_TRANSFER_CACHE_ORIGIN_MAP) relaciona orígenes equivalentes para reconocer una entrada. No redirige la solicitud real ni cambia las restricciones CORS.

```ts title="app.server.config.ts"
import { HTTP_TRANSFER_CACHE_ORIGIN_MAP } from '@angular/common/http';

export const originProvider = {
  provide: HTTP_TRANSFER_CACHE_ORIGIN_MAP,
  useValue: {
    'http://api.interna.invalid:8080': 'https://api.publica.invalid'
  }
};
```

Las direcciones son ilustrativas. Añade el proveedor solo a la configuración de servidor. Los valores representan origen, no rutas; exige que ambos destinos describan el mismo recurso y representación. El cambio de host no arregla diferencias de método, cuerpo o parámetros. No incluyas endpoints privados solo para alcanzar una tasa de aciertos superior.

## Configurar una frontera pública pequeña

`provideClientHydration()` incorpora la transferencia HTTP entre sus características predeterminadas. Para un catálogo público conocido, una política deliberadamente estrecha resulta más fácil de revisar que permitir todos los recursos excepto los que alguien recuerde que son privados.

```ts title="app.config.ts"
import { provideHttpClient } from '@angular/common/http';
import {
  provideClientHydration,
  withHttpTransferCacheOptions
} from '@angular/platform-browser';

export const providers = [
  provideHttpClient(),
  provideClientHydration(withHttpTransferCacheOptions({
    filter: req => req.method === 'GET'
      && req.url === '/api/publico/catalogo',
    includeHeaders: ['ETag']
  }))
];
```

El ejemplo usa una URL relativa exacta; si el servidor construye una absoluta, adapta la lista a los orígenes y rutas conocidos. Incluye ETag solo si una parte del cliente necesita leerlo al recibir la respuesta; puedes simplemente omitirlo si no lo usa. La advertencia oficial [NG02802](https://angular.dev/errors/NG02802) explica el caso en que se intenta acceder a una cabecera que no se transfirió. Incluir Cache-Control en la lista no hace elegible una respuesta no-store: la inclusión controla qué cabeceras aparecen en el objeto reconstruido.

Hay tres grados de exclusión. La configuración global `withNoHttpTransferCache()` conserva la hidratación pero desactiva la transferencia HTTP. Un filtro restringe familias de solicitudes; `transferCache: false` excluye una llamada concreta. No mezcles la desactivación global con opciones globales contradictorias.

```ts
http.get('/api/perfil', { transferCache: false });
http.get('/api/publico/catalogo', {
  transferCache: { includeHeaders: ['ETag'] },
  observe: 'response'
});
```

Un error habitual al diagnosticar una duplicación es modificar la configuración exclusivamente en el arranque de navegador. La solicitud de servidor y la de cliente deben coincidir en las condiciones que permiten transferir y reconocer la entrada. Revisa interceptores, URL y cuándo se inicia la suscripción. Si solo desactivas la llamada cliente mediante una condición de plataforma, comprueba que realmente has reconstruido su estado y que una navegación sin SSR continúa funcionando.

## Laboratorio reproducible con dos orígenes HTTP

Para comprobar el mecanismo se ejecutó Angular 22.3.4 real con Node 24.24.0, esbuild 0.28.2, Playwright 1.62.1 y Chromium 158.0.8127.0 (paquete 158.0.1). Son versiones fijadas, no un benchmark. El ejemplo JIT carece de optimizaciones de Angular CLI. Dos servidores Node escuchan en puertos aleatorios de loopback; no utilizan una API real ni credenciales auténticas.

El servidor cuenta las solicitudes a la API. Cada navegación produce HTML con renderApplication y Angular arranca después en Chromium. Las aserciones comprueban que el nodo de párrafo inicial siga siendo el mismo objeto después de hidratar y que ApplicationRef.whenStable haya terminado. Cada caso usa un contexto de navegador nuevo.

| Ensayo | Peticiones hasta estabilidad | Observación |
| --- | ---: | --- |
| GET público, HEAD y QUERY | 1 cada uno | Reutilización al arrancar |
| Transferencia individual desactivada, global desactivada o filtro | 2 cada uno | Servidor y navegador consultan |
| Respuesta private/no-store, petición cache no-cache o cabecera no-store | 2 cada uno | Exclusiones respetadas |
| Set-Cookie sintético, Authorization sintético o credentials include | 2 cada uno | No se reutilizó la respuesta |
| POST normal / activación global / activación individual | 2 / 1 / 1 | El POST local solo lee datos |
| ETag predeterminado / inclusión explícita | 1 / 1 | Ausente / presente al hidratar |
| Origen distinto sin mapa / con mapa | 2 / 1 | Sin mapa consulta pública adicional |
| GET con variante de cabecera diferente y Vary | 1 | Reutilizó es; consulta posterior obtuvo en |

Pasaron las veinte configuraciones. En el GET normal, la consulta desde el botón después de estabilidad aumentó el contador de uno a dos. El contador reside en el servidor HTTP, no en el componente: permite distinguir invocar HttpClient de efectuar una conexión.

La respuesta JSON tenía una propiedad sintética `marker` que la plantilla no utiliza. En GET normal, la propiedad apareció en el HTML inicial serializado. Desactivar la transferencia para esa consulta eliminó la aparición de ese marcador. En el caso de orígenes distintos sin mapa, el marcador estaba presente aunque el navegador no encontró una entrada equivalente. Transferir un dato y reutilizarlo son hechos diferentes.

Para repetir la prueba, crea un directorio vacío y fija estas dependencias. La distribución concreta de Chromium corresponde a Linux; en otra plataforma adapta el ejecutable utilizado por Playwright.

```bash
npm init -y
npm pkg set type=module
npm install --save-exact @angular/core@22.3.4 @angular/common@22.3.4 @angular/compiler@22.3.4 @angular/platform-browser@22.3.4 @angular/platform-server@22.3.4 rxjs@7.8.2 tslib@2.8.1 esbuild@0.28.2 playwright@1.62.1 @sparticuz/chromium@158.0.1
```

El componente comparte los proveedores entre servidor y cliente; el modo del escenario cambia únicamente la política de transferencia y, en el caso de variantes, la cabecera sintética. La plantilla utiliza señales y conserva los mismos nodos, independientemente del dato recibido.

```js title="app.mjs"
import { Component, inject, InjectionToken, signal,
  ApplicationRef, PLATFORM_ID, provideZonelessChangeDetection } from '@angular/core';
import { HttpClient, provideHttpClient } from '@angular/common/http';
import { isPlatformServer } from '@angular/common';
import { provideClientHydration, withHttpTransferCacheOptions,
  withNoHttpTransferCache } from '@angular/platform-browser';
import { filter, take } from 'rxjs';

export const API = new InjectionToken('LAB_API');
export const MODE = new InjectionToken('LAB_MODE');

export function providers(mode, origin) {
  const opts = mode === 'post-optin' ? { includePostRequests: true }
    : mode === 'header-included' ? { includeHeaders: ['ETag'] }
    : mode === 'filtered' ? {filter: req => !req.url.endsWith('/api/filtered')}
    : {};
  return [
    provideZonelessChangeDetection(), provideHttpClient(),
    {provide: API, useValue: origin}, {provide: MODE, useValue: mode},
    provideClientHydration(mode === 'global-off'
      ? withNoHttpTransferCache() : withHttpTransferCacheOptions(opts))
  ];
}
export const App = Component({
  selector: 'app-root', standalone: true,
  template: `<main><p id="value">{{ value() }}</p>
    <p id="etag">{{ etag() }}</p><p id="stable">{{ stable() }}</p>
    <button (click)="load()">Volver a consultar</button></main>`
})(class App {
  http = inject(HttpClient); mode = inject(MODE); origin = inject(API); server = isPlatformServer(inject(PLATFORM_ID));
  value = signal('pendiente'); etag = signal('ausente'); stable = signal(false);
  constructor() {
    this.load();
    inject(ApplicationRef).isStable.pipe(filter(x => x),take(1))
      .subscribe(() => this.stable.set(true));
  }
  load() {
    const mode=this.mode;
    const method=mode.startsWith('post-')?'POST':mode==='head'?'HEAD':mode==='query'?'QUERY':'GET';
    const options={observe:'response', ...(method==='POST'?{body:{q:'catalogo'}}:{})};
    if(mode==='per-request-off') options.transferCache=false;
    if(mode==='post-per-request') options.transferCache=true;
    if(mode==='request-no-cache') options.cache='no-cache';
    if(mode==='request-header-no-store') options.headers={'Cache-Control':'no-store'};
    if(mode==='header-vary') options.headers={'X-Lab-Language':this.server?'es':'en'};
    if(mode==='auth') options.headers={Authorization:'lab-only'};
    if(mode==='credentials') options.credentials='include';
    this.http.request(method,this.origin+'/api/'+mode,options).subscribe({
      next:r=>{this.value.set('listo:'+r.status+':'+(r.body?.label??'sin-cuerpo'));
        this.etag.set(r.headers.get('etag')??'ausente');},
      error:()=>this.value.set('error')
    });
  }
});
```

El archivo de arranque verifica por identidad si el nodo inicial se reutilizó y marca estabilidad una vez terminado el arranque.

```js title="browser.mjs"
import '@angular/compiler';
import { bootstrapApplication } from '@angular/platform-browser';
import { App,providers } from './app.mjs';
const mode=location.pathname.slice(1);
const original=document.getElementById('value');
const app=await bootstrapApplication(App,{providers:providers(mode,location.origin)});
await app.whenStable();
document.documentElement.dataset.labHydrated=original===document.getElementById('value')?'reused':'replaced';
```

El servidor y las aserciones utilizan las respuestas reales de Angular, no un interceptor simulado. Las pruebas de POST no realizan escrituras. Guarda el archivo y ejecuta `node lab.mjs`.

```js title="lab.mjs"
import '@angular/compiler';
import { bootstrapApplication } from '@angular/platform-browser';
import { provideServerRendering, renderApplication } from '@angular/platform-server';
import { HTTP_TRANSFER_CACHE_ORIGIN_MAP } from '@angular/common/http';
import { build } from 'esbuild';
import { createServer } from 'node:http';
import assert from 'node:assert/strict';
import chromiumBinary from '@sparticuz/chromium';
import { chromium } from 'playwright';
import { App, providers } from './app.mjs';

const shell='<!doctype html><html><head><title>LAB</title></head><body><app-root></app-root>'+
  '<'+'script type="module" src="/app.js"></'+'script></body></html>';
const js=(await build({entryPoints:['browser.mjs'],bundle:true,format:'esm',
  platform:'browser',write:false,define:{ngDevMode:'false'},target:'es2022'})).outputFiles[0].contents;
const counts=new Map(),initialHtml=new Map();
function api(req,res,origin) {
  const mode=req.url.slice('/api/'.length);
  counts.get(mode)?.push({origin,method:req.method});
  const cc=mode==='response-private'?'private, no-store':'max-age=0';
  const headers={'Content-Type':'application/json','Cache-Control':cc,'ETag':'"lab-revision"'};
  if(mode==='response-cookie')headers['Set-Cookie']='lab=example; Path=/; SameSite=Lax';
  if(mode==='header-vary')headers.Vary='X-Lab-Language';
  res.writeHead(200,headers);
  res.end(req.method==='HEAD'?undefined:JSON.stringify({label:mode==='header-vary'?req.headers['x-lab-language']:'catalogo',marker:'dato-no-renderizado'}));
}
const internal=createServer((req,res)=>api(req,res,'internal'));
await new Promise(r=>internal.listen(0,'127.0.0.1',r));
const privateOrigin='http://127.0.0.1:'+internal.address().port;
const web=createServer(async (req,res)=>{
  try {
    if(req.url.startsWith('/api/')) return api(req,res,'web');
    if(req.url==='/app.js')return res.writeHead(200,{'Content-Type':'text/javascript'}).end(js);
    if(req.url==='/favicon.ico')return res.writeHead(404).end();
    const mode=req.url.slice(1);
    if(!counts.has(mode))return res.writeHead(404).end();
    const origin=mode.startsWith('map-')?privateOrigin:publicOrigin;
    const extra=mode==='map-present'?[{provide:HTTP_TRANSFER_CACHE_ORIGIN_MAP,
      useValue:{[privateOrigin]:publicOrigin}}]:[];
    const doc=await renderApplication(ctx=>bootstrapApplication(App,{providers:[
      ...providers(mode,origin),provideServerRendering(),...extra]},ctx),{
        document:shell,url:publicOrigin+req.url,allowedHosts:['127.0.0.1']
      });
    initialHtml.set(mode,doc);
    res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store'}).end(doc);
  }catch(e){console.error('SSR ERROR',e);res.writeHead(500).end('SSR failed');}
});
await new Promise(r=>web.listen(0,'127.0.0.1',r));
const publicOrigin='http://127.0.0.1:'+web.address().port;
const browser=await chromium.launch({args:chromiumBinary.args,headless:true,
 executablePath:await chromiumBinary.executablePath()});

const expected={
 normal:[1,'ausente'], 'per-request-off':[2,'"lab-revision"'],
 'global-off':[2,'"lab-revision"'], filtered:[2,'"lab-revision"'],
 'response-private':[2,'"lab-revision"'], 'request-no-cache':[2,'"lab-revision"'],
 'request-header-no-store':[2,'"lab-revision"'], 'response-cookie':[2,'"lab-revision"'],
 auth:[2,'"lab-revision"'], credentials:[2,'"lab-revision"'],
 'post-default':[2,'"lab-revision"'], 'post-optin':[1,'ausente'], 'post-per-request':[1,'ausente'],
 head:[1,'ausente'], query:[1,'ausente'], 'header-vary':[1,'ausente'], 'header-default':[1,'ausente'],
 'header-included':[1,'"lab-revision"'], 'map-absent':[2,'"lab-revision"'],
 'map-present':[1,'ausente']
};
try {
  console.log('VERSIONS',process.version,browser.version());
  for(const [mode,[expectedCount,etag]] of Object.entries(expected)){
    counts.set(mode,[]);
    const context=await browser.newContext();const p=await context.newPage();
    const errors=[];p.on('pageerror',e=>errors.push(e.message));
    const nav=await p.goto(publicOrigin+'/'+mode);assert.equal(nav.status(),200);
    await p.locator('html[data-lab-hydrated="reused"]').waitFor({state:'attached'});
    await p.locator('#value').filter({hasText:'listo:200:'}).waitFor();
    await p.locator('#stable').filter({hasText:'true'}).waitFor();
    assert(initialHtml.get(mode).includes('listo:200:'));
    assert.equal(counts.get(mode).length,expectedCount,mode+' count');
    assert.equal(await p.locator('#etag').textContent(),etag,mode+' etag');
    assert.equal(errors.length,0);
    assert.equal(initialHtml.get(mode).includes('dato-no-renderizado'),
       (expectedCount===1 && mode!=='head') || mode==='map-absent',mode+' serialized');
    if(mode==='header-vary')assert.equal(await p.locator('#value').textContent(),'listo:200:es');
    const initial=counts.get(mode).slice();
    if(mode==='normal'||mode==='header-vary'){
      await p.getByRole('button').click();
      await p.waitForFunction(()=>document.getElementById('etag').textContent==='"lab-revision"');
      assert.equal(counts.get(mode).length,2);
      if(mode==='header-vary')assert.equal(await p.locator('#value').textContent(),'listo:200:en');
    }
    console.log(JSON.stringify({mode,initial,etag,after:counts.get(mode).length,
        initialHtmlBytes:Buffer.byteLength(initialHtml.get(mode)),serializedMarker:initialHtml.get(mode).includes('dato-no-renderizado')}));
    await context.close();
  }
  console.log('ALL_ASSERTIONS_PASSED');
}finally{await browser.close();await Promise.all([new Promise(r=>web.close(r)),new Promise(r=>internal.close(r))]);}
```

La prueba no mide latencia global, tráfico de un servidor real ni consumo de memoria en producción. Tampoco representa todos los tipos de error HTTP, todos los cuerpos ni la combinación de flags que permiten respuestas no cacheables. Su valor está en comparar casos concretos, contar sus solicitudes y comprobar el dato realmente disponible en el documento y en el navegador.

## TransferState manual no es otra caché HTTP

[TransferState](https://angular.dev/api/core/TransferState) es el almacén clave-valor que viaja del servidor al navegador. También permite entregar un resultado que no se produjo mediante HttpClient, por ejemplo, una estructura pública calculada durante el renderizado. Su API incluye `makeStateKey`, `get`, `set`, `hasKey` y `remove`; los datos se serializan como JSON.

Si tienes un cálculo público con una clave propia, puedes guardar el valor al renderizar en servidor y leerlo una vez en cliente. No registres una clave global que represente resultados diferentes para distintas rutas. Esta variante ilustrativa no forma parte de los veinte ensayos HTTP:

```ts
import { TransferState, makeStateKey } from '@angular/core';

type RevisionPublica = { revision: string };
const key = makeStateKey<RevisionPublica>('catalogo:revision:v1');

function guardar(state: TransferState, data: RevisionPublica) {
  state.set(key, data);
}

function tomar(state: TransferState): RevisionPublica | null {
  if (!state.hasKey(key)) return null;
  const data = state.get(key, { revision: '' });
  state.remove(key);
  return data;
}
```

Una clave de estado es un identificador, no cifrado ni autorización. Evita guardar entidades de dominio con métodos o tipos cuyo significado no se conserva al serializar JSON. Si el resultado ya procede de HttpClient elegible, no copies manualmente el mismo cuerpo: primero prueba el mecanismo HTTP existente.

## Qué no debe acompañar al HTML

El marcador sintético del laboratorio muestra por qué ocultar un campo en plantilla no significa que esté ausente del documento. La transferencia puede contener la respuesta del API, no solo los campos que el usuario ve. Selecciona un DTO público en la API o en una frontera explícita antes de permitir que se transfiera; no dependas de un CSS, un componente colapsado o una clave de caché para ocultar datos.

Excluye operaciones de perfil, permisos, sesión o respuestas cuya representación cambie según el usuario. Si una aplicación genera HTML personalizado, desactivar la transferencia de una solicitud tampoco elimina información que ya renderizó la plantilla o que se guardó manualmente con TransferState. Revisa la totalidad del documento entregado y la política de almacenamiento del HTML en el hosting; son problemas separados. Angular documenta además que valores de proveedores configurados con useValue en el nivel superior del servidor pueden persistir entre solicitudes. No utilices un objeto mutable global para conservar resultados personales.

Ante una duplicación, empieza por observar, no por habilitar excepciones:

- Registra el recuento de la API durante un acceso directo con SSR y el recuento tras estabilidad del navegador.
- Comprueba método, URL, parámetros, cuerpo, tipo de respuesta y variantes; la coincidencia visual del componente no basta.
- Examina el HTML inicial con datos sintéticos y comprueba el tamaño y la naturaleza de lo que serializas. Una transferencia grande aumenta el documento.
- Ensaya un error o una actualización posterior por separado. No confíes en una entrada de arranque para sincronización continua.
- Aplica la exclusión mínima que preserve la corrección. Mantén las restricciones de credenciales y caché HTTP cuando correspondan.

El objetivo no es alcanzar cero solicitudes desde el navegador. Es evitar una repetición demostrablemente innecesaria de una lectura cuya respuesta puede reutilizarse. Cuando el dato cambia, depende de la sesión o tiene restricciones de almacenamiento, una consulta nueva puede ser el comportamiento correcto.
