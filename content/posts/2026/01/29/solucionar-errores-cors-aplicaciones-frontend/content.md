Un error de CORS ocurre cuando el navegador bloquea la lectura de una respuesta HTTP porque el servidor de destino no autorizó explícitamente al origen desde el que se ejecuta tu aplicación frontend. Aunque el mensaje aparece en la consola del navegador y detiene tu llamada con `fetch()` o `axios`, **la solución definitiva casi siempre vive en la configuración del servidor o en el enrutamiento HTTP**, no en un ajuste mágico del código JavaScript.

Esta confusión explica por qué tantos equipos pierden horas probando combinaciones de cabeceras en el cliente, instalando extensiones que desactivan la seguridad del navegador o agregando `mode: "no-cors"` sin entender que esa opción produce respuestas opacas imposibles de leer desde JavaScript. Para resolver CORS con rigor hace falta identificar exactamente qué regla del protocolo falló: el origen, el *preflight* `OPTIONS`, las credenciales o un error interno del servidor que omitió las cabeceras de respuesta.

## Qué está protegiendo el navegador realmente

Todo navegador moderno aplica la **Same-Origin Policy (SOP)**, una regla de aislamiento que restringe cómo un documento o script cargado desde un origen puede interactuar con recursos de otro origen. Dos URLs comparten el mismo origen únicamente si coinciden los tres componentes siguientes:

- **Esquema (protocolo):** `http` y `https` son orígenes distintos.
- **Host (dominio o subdominio):** `app.ejemplo.com` y `api.ejemplo.com` son orígenes distintos; `localhost` y `127.0.0.1` también.
- **Puerto:** `http://localhost:5173` y `http://localhost:3000` son orígenes distintos.

CORS (*Cross-Origin Resource Sharing*) es el mecanismo estandarizado en la especificación Fetch de WHATWG que permite al servidor relajar la Same-Origin Policy de forma controlada mediante cabeceras HTTP. Si la petición funciona en `curl`, en Bruno o en Postman pero falla en Chrome o Firefox, eso no indica un fallo de tu herramienta ni un capricho del navegador: los clientes de terminal no implementan la Same-Origin Policy porque no ejecutan scripts arbitrarios en el contexto de una sesión de usuario con cookies activas.

:::warning
Nunca resuelvas un problema de CORS recomendando a usuarios o desarrolladores ejecutar Chrome con `--disable-web-security` ni instalando extensiones que inyectan `Access-Control-Allow-Origin: *` de forma permanente. Eso oculta defectos reales que volverán a aparecer en producción y debilita el aislamiento de sesiones en el navegador.
:::

## Mapa de síntomas: lee el mensaje exacto antes de tocar código

La pestaña **Network** de DevTools y la consola del navegador entregan pistas muy concretas. Cada variante del error apunta a una causa distinta y evita diagnósticos a ciegas.

| Mensaje en consola / síntoma | Causa real más probable | Dónde corregir |
| --- | --- | --- |
| `No 'Access-Control-Allow-Origin' header is present on the requested resource` | El servidor no envía la cabecera, el origen no está en la lista permitida o el servidor devolvió un `500`/`404` sin pasar por el middleware CORS. | Backend / reverse proxy / gateway |
| `Response to preflight request doesn't pass access control check: It does not have HTTP ok status` | La solicitud `OPTIONS` devuelve `401`, `403`, `404` o `405` porque una ruta o middleware de autenticación la interceptó antes de CORS. | Orden de middlewares en backend |
| `Request header field authorization is not allowed by Access-Control-Allow-Headers` | El cliente envía una cabecera personalizada (`Authorization`, `X-API-Key`, `X-Tenant-Id`) que el servidor no listó en `Access-Control-Allow-Headers`. | Respuesta a `OPTIONS` en backend |
| `The value of the 'Access-Control-Allow-Origin' header must not be the wildcard '*' when the request's credentials mode is 'include'` | El cliente envía cookies o credenciales, pero el servidor responde con `*` en lugar del origen específico. | Backend (`origin` explícito + `Vary: Origin`) |
| `Expected 'true' in CORS header 'Access-Control-Allow-Credentials'` | El cliente activó `credentials: 'include'` pero el servidor omitió `Access-Control-Allow-Credentials: true` o devolvió otro valor. | Backend |
| `The 'Access-Control-Allow-Origin' header contains multiple values` | Tanto la aplicación (Express, Hono, FastAPI) como el proxy inverso (Nginx, Cloudflare, API Gateway) están agregando la cabecera simultáneamente. | Eliminar duplicación en una de las dos capas |

## Solicitudes simples frente a solicitudes con preflight (`OPTIONS`)

Un error habitual al depurar es asumir que todas las llamadas HTTP siguen el mismo flujo. La especificación Fetch distingue entre solicitudes que el navegador puede enviar directamente y solicitudes que requieren una verificación previa (*preflight*).

Una petición se considera **simple** solo si cumple todas estas condiciones a la vez:

1. Usa únicamente uno de los métodos `GET`, `HEAD` o `POST`.
2. Solo incluye cabeceras seguras permitidas por CORS (`Accept`, `Accept-Language`, `Content-Language`, `Content-Type` y `Range` con formato simple).
3. Si incluye `Content-Type`, su valor es exclusivamente `application/x-www-form-urlencoded`, `multipart/form-data` o `text/plain`.

En cuanto tu aplicación frontend envía `Content-Type: application/json`, un token en `Authorization: Bearer ...`, una cabecera propia como `X-Correlation-Id` o un método como `PUT`, `PATCH` o `DELETE`, el navegador dispara automáticamente una petición **`OPTIONS`** previa antes de ejecutar la solicitud real.

```http title="Preflight automático enviado por el navegador"
OPTIONS /v1/orders/482 HTTP/1.1
Host: api.ejemplo.com
Origin: https://app.ejemplo.com
Access-Control-Request-Method: PATCH
Access-Control-Request-Headers: authorization, content-type
```

Para que el navegador continúe con el `PATCH` real, el servidor debe contestar al `OPTIONS` con un código de éxito (`204 No Content` o `200 OK`) y autorizar el origen, el método y las cabeceras solicitadas:

```http title="Respuesta válida del servidor al preflight"
HTTP/1.1 204 No Content
Access-Control-Allow-Origin: https://app.ejemplo.com
Access-Control-Allow-Methods: GET, POST, PATCH, DELETE, OPTIONS
Access-Control-Allow-Headers: Authorization, Content-Type
Access-Control-Max-Age: 600
Vary: Origin
```

Dos detalles técnicos que suelen pasarse por alto en esta fase:

- **El preflight nunca lleva credenciales ni cuerpo.** Si tu middleware de autenticación exige una cookie o un token `Bearer` en todas las rutas sin excluir `OPTIONS`, el preflight recibirá un `401 Unauthorized` y el navegador abortará la llamada antes de que llegue al controlador.
- **`Access-Control-Max-Age` reduce latencia.** Al cachear el resultado del preflight en el navegador (por ejemplo `600` segundos; cada navegador impone su propio techo máximo), evitas duplicar viajes de red en APIs conversacionales. Si ya estás optimizando el tráfico entre cliente y servidor, conviene revisar también [cómo identificar campos innecesarios en contratos de API](/posts/identificar-campos-innecesarios-contratos-api-reducir-payloads/).

## Credenciales, cookies y el error del comodín `*`

Cuando la aplicación trabaja con cookies de sesión (`HttpOnly`, `Secure`) o autenticación HTTP administrada por el navegador, las reglas se vuelven estrictas y deben cumplirse de forma simultánea en ambos extremos.

En el cliente (`fetch`), las cookies no se envían por defecto en llamadas entre orígenes distintos; debes indicarlo explícitamente:

```ts title="src/infrastructure/http/client.ts"
const response = await fetch("https://api.ejemplo.com/v1/session", {
  method: "GET",
  credentials: "include",
  headers: {
    Accept: "application/json",
  },
});
```

En el servidor, al activar `Access-Control-Allow-Credentials: true`, quedan prohibidos los comodines `*` en `Access-Control-Allow-Origin`, `Access-Control-Allow-Headers` y `Access-Control-Allow-Methods`. El servidor debe validar la cabecera `Origin` entrante contra una lista explícita de orígenes autorizados y reflejar únicamente ese origen exacto. Además, debe enviar `Vary: Origin` para evitar que una CDN o caché intermedia sirva la respuesta autorizada para `https://app.ejemplo.com` a una petición que llegó desde otro dominio.

:::note
Si utilizas cookies entre orígenes distintos (`app.ejemplo.com` contra `api.otrodominio.com`), recuerda que además de CORS la cookie necesitará los atributos `SameSite=None; Secure`. En cambio, si ambos viven bajo el mismo sitio registrable (`app.ejemplo.com` y `api.ejemplo.com`), las cookies se consideran *same-site* aunque sigan siendo *cross-origin* para CORS.
:::

## Cómo resolver CORS en desarrollo local sin contaminar el backend

Durante el desarrollo local es frecuente ejecutar el frontend en `http://localhost:5173` y una API en `http://localhost:3000` o en un entorno de *staging* remoto. Abrir el backend remoto a `http://localhost:5173` solo para probar desde tu máquina suele ser una mala idea: ensucia la configuración de producción y falla si varios desarrolladores usan puertos distintos.

La alternativa más limpia en desarrollo es usar el **proxy del servidor de desarrollo** para que el navegador vea las peticiones bajo el mismo origen.

```ts title="vite.config.ts"
import { defineConfig } from "vite";

export default defineConfig({
  server: {
    proxy: {
      "/api": {
        target: "https://staging-api.ejemplo.com",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
    },
  },
});
```

Con este ajuste, el frontend llama a `/api/v1/orders` en `http://localhost:5173`. Al ser una petición al mismo origen, el navegador no aplica restricciones CORS y Vite reenvía la llamada al servidor de destino por detrás. En una base de código bien desacoplada —como la descrita en [arquitectura hexagonal en frontend sin sobreingeniería](/posts/arquitectura-hexagonal-frontend-sin-sobreingenieria/)— basta con inyectar la URL base mediante una variable de entorno en el adaptador HTTP, sin condicionales repartidos por los componentes.

## Configuración correcta en el backend: ejemplos listos para producción

Cuando el frontend y la API operan en dominios o subdominios distintos en producción, la configuración debe residir en el servidor (o en el borde, si usas Workers o un API Gateway).

### Express (Node.js)

Registra el middleware de CORS **antes** de las rutas y de cualquier middleware de autenticación, y usa una lista blanca validada contra el entorno:

```ts title="src/server.ts"
import express from "express";
import cors from "cors";

const allowedOrigins = new Set([
  "https://app.ejemplo.com",
  "https://admin.ejemplo.com",
]);

const app = express();

app.use(
  cors({
    origin(origin, callback) {
      // Permite llamadas sin cabecera Origin (curl, healthchecks, server-to-server)
      if (!origin || allowedOrigins.has(origin)) {
        callback(null, true);
        return;
      }
      callback(new Error("Origen no permitido por política CORS"));
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Authorization", "Content-Type", "X-Request-Id"],
    maxAge: 600,
  }),
);
```

### Hono en Cloudflare Workers

En aplicaciones edge con Hono, el middleware integrado `cors()` gestiona tanto las solicitudes normales como el preflight `OPTIONS`. Conviene definir explícitamente el origen permitido y comprobar que las respuestas de error también conserven las cabeceras:

```ts title="src/index.ts"
import { Hono } from "hono";
import { cors } from "hono/cors";

const app = new Hono();

const ALLOWED_ORIGINS = new Set([
  "https://app.ejemplo.com",
  "https://staging.ejemplo.com",
]);

app.use(
  "/v1/*",
  cors({
    origin: (origin) => (ALLOWED_ORIGINS.has(origin) ? origin : ""),
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowHeaders: ["Authorization", "Content-Type"],
    exposeHeaders: ["X-Request-Id"],
    credentials: true,
    maxAge: 600,
  }),
);
```

Observa el uso de `exposeHeaders`: por defecto, JavaScript solo puede leer un subconjunto mínimo de cabeceras de respuesta (`Cache-Control`, `Content-Language`, `Content-Length`, `Content-Type`, `Expires`, `Last-Modified`, `Pragma`). Si tu frontend necesita leer `X-Request-Id`, `X-Total-Count` o `Content-Disposition` mediante `response.headers.get(...)`, el servidor debe listarlas en `Access-Control-Expose-Headers`.

## El falso error de CORS: cuando el culpable es un `500` o un proxy duplicado

Hay dos trampas recurrentes que confunden incluso a desarrolladores con experiencia:

1. **Errores `500` o `502` que parecen CORS:** Si tu aplicación lanza una excepción no controlada o un balanceador (Nginx, Cloudflare, AWS ALB) devuelve un `502 Bad Gateway` antes de llegar a tu middleware CORS, esa respuesta de error sale sin `Access-Control-Allow-Origin`. El navegador entonces oculta el cuerpo del error y muestra un fallo de CORS en consola. Revisa siempre el código de estado HTTP en la pestaña **Network** antes de asumir que tu configuración CORS está mal.
2. **Cabeceras duplicadas entre proxy y aplicación:** Si Nginx añade `add_header Access-Control-Allow-Origin ...` y tu aplicación Node.js también lo hace, la respuesta llega con dos valores y el navegador la rechaza. Define una sola capa responsable de emitir cabeceras CORS: o el proxy perimetral o la aplicación, nunca ambos.

## Árbol rápido de diagnóstico con `curl`

Para aislar el problema en menos de dos minutos sin depender de la caché del navegador, reproduce exactamente la petición preflight desde la terminal:

```bash title="Verificación de preflight CORS desde terminal"
curl -i -X OPTIONS "https://api.ejemplo.com/v1/orders" \
  -H "Origin: https://app.ejemplo.com" \
  -H "Access-Control-Request-Method: POST" \
  -H "Access-Control-Request-Headers: authorization, content-type"
```

Revisa la salida en este orden estricto:

1. **¿El código HTTP es `200` o `204`?** Si ves `401`, `403`, `404` o `405`, un middleware o enrutador bloqueó `OPTIONS`.
2. **¿Aparece una única cabecera `Access-Control-Allow-Origin` con el valor exacto de tu origen (o `*` sin credenciales)?** Si falta o viene duplicada, corrige la capa emisora.
3. **¿Están listados tu método y todas tus cabeceras en `Access-Control-Allow-Methods` y `Access-Control-Allow-Headers`?** Los nombres de cabeceras son insensibles a mayúsculas, pero todos deben estar presentes.
4. **¿Usas `credentials: "include"`?** Confirma que existe `Access-Control-Allow-Credentials: true`, que no hay `*` en el origen y que aparece `Vary: Origin`.
5. **Si el preflight pasa pero falla la petición real**, repite el `curl` con el método real (`GET`/`POST`) e incluye `-H "Origin: https://app.ejemplo.com"` para verificar si el servidor está fallando con `5xx` o perdiendo las cabeceras CORS en rutas de error.

:::tip
Cuando arquitecturalmente puedes servir el frontend y la API bajo el mismo dominio (por ejemplo, `https://app.ejemplo.com` y `https://app.ejemplo.com/api` mediante un reverse proxy o rutas de Workers), eliminas los preflights innecesarios, simplificas el manejo de cookies `SameSite=Lax` y reduces la superficie de errores de configuración en producción.
:::
