Conectar un dominio administrado en Cloudflare con un sitio publicado en GitHub Pages es una combinación muy habitual para documentación técnica, portafolios y blogs estáticos. El proceso es directo cuando se sigue el orden correcto: **primero se verifica el dominio y se configuran los registros DNS en modo solo DNS (nube gris), luego se emite el certificado HTTPS en GitHub Pages y solo al final se decide si activar el proxy de Cloudflare (nube naranja) con SSL/TLS en modo Full (Strict)**.

Invertir ese orden es el origen de casi todos los dolores de cabeza clásicos: certificados que nunca se emiten en GitHub, errores `ERR_TOO_MANY_REDIRECTS` por usar el modo SSL Flexible o desapariciones del dominio personalizado tras un despliegue con GitHub Actions. Si todavía estás decidiendo entre ambas plataformas de despliegue, revisa antes nuestra comparativa [Cloudflare vs GitHub Pages para desplegar proyectos independientes](/posts/cloudflare-vs-github-pages-desplegar-proyectos-independientes/).

## Requisitos previos antes de editar DNS

Asegúrate de tener listas tres piezas antes de comenzar:

1. Un repositorio ya publicando correctamente en `<usuario>.github.io` o `<usuario>.github.io/<repositorio>`.
2. Tu dominio agregado a Cloudflare con los servidores de nombres (*nameservers*) ya delegados y activos.
3. Claridad sobre si vas a usar un **dominio raíz o apex** (por ejemplo `ejemplo.com`) o un **subdominio** (por ejemplo `docs.ejemplo.com` o `www.ejemplo.com`).

## Paso 1: verifica el dominio en tu cuenta de GitHub (recomendado)

GitHub permite verificar la propiedad del dominio a nivel de cuenta personal u organización antes de vincularlo a un repositorio. Este paso no es estrictamente obligatorio para que el sitio cargue, pero **evita el secuestro de dominio** (*domain takeover*) si algún día borras o renombras el repositorio y olvidas limpiar los registros DNS.

1. En GitHub, abre **Settings → Pages** (en la configuración de tu perfil u organización, no dentro del repositorio).
2. Haz clic en **Add a domain**, escribe tu dominio raíz (`ejemplo.com`) y copia el registro `TXT` que GitHub genera.
3. En Cloudflare, entra en **DNS → Records** y crea un registro `TXT` con los valores entregados por GitHub:

```text title="Ejemplo de registro TXT de verificación en Cloudflare"
Type:    TXT
Name:    _github-pages-challenge-<tu-usuario>
Content: <codigo-alfanumerico-proporcionado-por-github>
TTL:     Auto
```

Espera unos minutos, comprueba la propagación desde la terminal y pulsa **Verify** en GitHub:

```bash title="Comprobación del registro TXT de verificación"
dig _github-pages-challenge-<tu-usuario>.ejemplo.com TXT +short
```

## Paso 2: configura los registros DNS oficiales en Cloudflare

Los registros exactos dependen de si vas a servir el sitio desde el dominio apex (`ejemplo.com`) o desde un subdominio (`docs.ejemplo.com` o `www.ejemplo.com`). En todos los casos, **mantén el estado del proxy en DNS only (nube gris)** durante la configuración inicial para que el validador ACME de GitHub pueda ver sus propias IPs y emitir el certificado TLS sin interferencias.

### Opción A: dominio apex (`ejemplo.com`) + redirección desde `www`

Crea los cuatro registros `A` (IPv4) oficiales de GitHub Pages apuntando al apex (`@`) y, de forma recomendable, los cuatro registros `AAAA` (IPv6) más un `CNAME` para `www`:

| Tipo | Nombre | Destino / Valor | Proxy inicial |
| --- | --- | --- | --- |
| `A` | `@` | `185.199.108.153` | DNS only (gris) |
| `A` | `@` | `185.199.109.153` | DNS only (gris) |
| `A` | `@` | `185.199.110.153` | DNS only (gris) |
| `A` | `@` | `185.199.111.153` | DNS only (gris) |
| `AAAA` | `@` | `2606:50c0:8000::153` | DNS only (gris) |
| `AAAA` | `@` | `2606:50c0:8001::153` | DNS only (gris) |
| `AAAA` | `@` | `2606:50c0:8002::153` | DNS only (gris) |
| `AAAA` | `@` | `2606:50c0:8003::153` | DNS only (gris) |
| `CNAME` | `www` | `<tu-usuario>.github.io` | DNS only (gris) |

:::note
Asegúrate de eliminar cualquier registro `A`, `AAAA` o `CNAME` antiguo que apunte a otro proveedor de hosting bajo el mismo nombre (`@` o `www`). Mezclar IPs de GitHub Pages con IPs de un servidor anterior provoca que la validación de dominio falle de manera intermitente.
:::

### Opción B: solo un subdominio (`docs.ejemplo.com` o `blog.ejemplo.com`)

Si únicamente deseas publicar un subdominio en GitHub Pages, no añadas registros `A` ni `AAAA` en el apex. Crea un único registro `CNAME`:

| Tipo | Nombre | Destino / Valor | Proxy inicial |
| --- | --- | --- | --- |
| `CNAME` | `docs` | `<tu-usuario>.github.io` | DNS only (gris) |

Un matiz importante que suele confundir: incluso cuando publicas un repositorio de proyecto (`https://<tu-usuario>.github.io/mi-proyecto`), el destino del `CNAME` siempre es `<tu-usuario>.github.io`, nunca con el nombre del repositorio al final.

## Paso 3: vincula el dominio en GitHub Pages y cuida el archivo `CNAME`

Con los registros DNS creados, verifica que resuelven correctamente antes de tocar la configuración del repositorio:

```bash title="Verificación de registros A y CNAME con dig"
dig ejemplo.com A +noall +answer
dig ejemplo.com AAAA +noall +answer
dig www.ejemplo.com CNAME +noall +answer
```

Después sigue estos pasos dentro del repositorio en GitHub:

1. Ve a **Settings → Pages → Custom domain**.
2. Introduce tu dominio exacto (por ejemplo `ejemplo.com` o `docs.ejemplo.com`, sin `https://`) y pulsa **Save**.
3. GitHub ejecutará una comprobación DNS automática. Cuando aparezca **DNS check successful**, comenzará a aprovisionar el certificado TLS mediante Let's Encrypt.
4. En cuanto se habilite la casilla **Enforce HTTPS**, actívala.

### El archivo `CNAME` en sitios construidos con Astro, Vite o GitHub Actions

Al guardar el dominio personalizado en un despliegue clásico desde rama (`gh-pages` o `main`), GitHub crea automáticamente un archivo llamado `CNAME` (en mayúsculas y sin extensión) en la raíz de la rama publicada con una sola línea:

```text title="public/CNAME"
ejemplo.com
```

Si despliegas mediante **GitHub Actions** y sobrescribes el contenido de la rama de publicación o subes el artefacto de compilación sin ese archivo, GitHub Pages puede perder la asociación del dominio personalizado en cada despliegue. Para evitarlo en generadores estáticos como Astro, Vite, Next.js static export o Eleventy, coloca el archivo `CNAME` dentro de la carpeta de archivos estáticos (`public/CNAME`) para que el proceso de *build* lo copie automáticamente a la raíz de `dist/`.

## Paso 4: DNS Only frente a Proxied (y cómo evitar el bucle de redirección)

Una vez que el sitio ya carga por `https://` con el certificado de GitHub Pages activo y **Enforce HTTPS** marcado, tienes dos opciones válidas en Cloudflare:

1. **Mantener DNS Only (nube gris):** el tráfico va directamente del visitante a los servidores CDN de GitHub Pages (respaldados por Fastly). Es la configuración más simple, evita problemas durante la renovación periódica del certificado de Let's Encrypt en GitHub y no requiere mantener reglas TLS adicionales.
2. **Activar Proxied (nube naranja):** el tráfico pasa primero por Cloudflare (WAF, reglas de caché, Cloudflare Web Analytics, transformaciones de cabeceras) y luego Cloudflare se conecta a GitHub Pages.

Si eliges activar el proxy (nube naranja), revisa **obligatoriamente** el modo de cifrado en Cloudflare bajo **SSL/TLS → Overview**:

- **Flexible (prohibido aquí):** Cloudflare habla con el navegador por HTTPS, pero se conecta a GitHub Pages por HTTP sin cifrar (puerto 80). Como GitHub Pages tiene activo **Enforce HTTPS**, responde con un `301` hacia `https://`. Cloudflare recibe ese `301`, vuelve a reenviar al navegador y se produce un bucle infinito **`ERR_TOO_MANY_REDIRECTS`**.
- **Full (Strict) (recomendado):** Cloudflare cifra la conexión hacia GitHub Pages y valida que el certificado de origen emitido por GitHub sea legítimo y vigente. Con este modo el tráfico queda cifrado de extremo a extremo y desaparece el bucle de redirección.

:::warning
Si activas el proxy de Cloudflare (nube naranja) sobre un dominio conectado a GitHub Pages, ten presente la renovación del certificado de origen: en determinados escenarios, Cloudflare puede interceptar los retos HTTP-01 de renovación si hay reglas de WAF o redirecciones agresivas en `/.well-known/acme-challenge/*`. Mantén una excepción para esa ruta o usa **DNS Only** si no necesitas las funciones del proxy.
:::

## Errores frecuentes y cómo destrabarlos rápido

- **GitHub dice `Domain is improperly configured`:** comprueba que los registros estén en **DNS Only (nube gris)**, que no existan registros `A`/`AAAA` sobrantes de otro proveedor y que los cuatro registros IPv4 coincidan exactamente con `185.199.108.153` hasta `185.199.111.153`.
- **La casilla `Enforce HTTPS` aparece deshabilitada durante horas:** suele ocurrir porque el proxy naranja estaba activado antes de emitir el certificado, o porque un registro `CAA` en Cloudflare restringe la emisión y no autoriza a `letsencrypt.org`. Revisa si existen registros `CAA` en tu zona DNS y añade `0 issue "letsencrypt.org"` si es necesario.
- **Error `404 There isn't a GitHub Pages site here`:** verifica que el archivo `CNAME` en la salida desplegada coincide exactamente con el dominio configurado en **Settings → Pages** y que el repositorio tiene un `index.html` en la raíz publicada.
- **Error `ERR_TOO_MANY_REDIRECTS` tras activar la nube naranja:** cambia el modo SSL/TLS de Cloudflare de **Flexible** a **Full (Strict)** y purga la caché del navegador.
- **Certificado inválido o fallo de conexión en el origen:** si ves errores `525` o `526` al usar el proxy de Cloudflare, consulta nuestra guía de [cómo solucionar el error 522 y otros errores frecuentes de Cloudflare](/posts/solucionar-error-522-errores-frecuentes-cloudflare/).

## Comprobación final de cabeceras y redirecciones

Antes de dar por cerrada la migración, valida el comportamiento real de las variantes HTTP/HTTPS y `www`/apex con `curl`:

```bash title="Validación de redirecciones y estado HTTP final"
curl -I http://ejemplo.com
curl -I https://www.ejemplo.com
curl -I https://ejemplo.com
```

El resultado esperado es una única redirección `301` desde `http://` hacia `https://`, una redirección limpia desde `www` hacia el apex (o viceversa, según el dominio canónico definido en `CNAME`) y un código `200 OK` en la URL canónica final sin saltos redundantes.
