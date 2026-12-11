El error `NET::ERR_CERT_AUTHORITY_INVALID` significa que el navegador recibió un certificado TLS/SSL del servidor, pero **no puede trazar una cadena de confianza válida** hasta una autoridad certificadora raíz (Root CA) reconocida por el sistema operativo o por el propio navegador. Antes de regenerar certificados o reiniciar servicios, el primer paso es determinar en qué lado está la ruptura: en el servidor que entrega el certificado, en el entorno local de desarrollo o en un intermediario de red en el equipo cliente.

## Cómo valida el navegador una cadena TLS (y dónde se rompe)

Un certificado TLS no se valida de forma aislada. Durante el *handshake* TLS, el servidor presenta su certificado final (*leaf*) acompañado de uno o varios certificados intermedios. El cliente comprueba criptográficamente cada firma hasta llegar a una **Root CA** preinstalada en su almacén de confianza (como el Chrome Root Store, el almacén de NSS en Firefox o el almacén de certificados de Windows, macOS o Linux).

Si cualquiera de los eslabones falla, el navegador detiene la conexión y muestra un código específico:

| Código en Chromium | Significado técnico | Causa habitual |
| --- | --- | --- |
| `ERR_CERT_AUTHORITY_INVALID` | Emisor desconocido o cadena incompleta | Certificado autofirmado, falta el certificado intermedio (`fullchain.pem`) o proxy corporativo con inspección TLS. |
| `ERR_CERT_COMMON_NAME_INVALID` | El dominio no coincide con el certificado | El certificado no incluye el dominio o subdominio en `SAN` (*Subject Alternative Name*), o hay un fallo de SNI en el servidor. |
| `ERR_CERT_DATE_INVALID` | Certificado expirado o aún no vigente | Falló la renovación automática (Certbot/ACME) o el reloj del dispositivo cliente está desfasado. |
| `ERR_SSL_VERSION_OR_CIPHER_MISMATCH` | No hay protocolo o cifrado compatible | Servidor configurado con TLS antiguo o certificado aún en aprovisionamiento en una CDN. |

:::caution
Evita desactivar la verificación TLS en código (`NODE_TLS_REJECT_UNAUTHORIZED=0`, `rejectUnauthorized: false` o `curl -k`) como solución permanente en producción o CI. Esa práctica elimina la autenticación del servidor y expone las conexiones a ataques *man-in-the-middle*.
:::

## Paso 0: inspecciona el certificado real con OpenSSL y DevTools

Antes de asumir qué ocurrió, observa exactamente qué certificado está llegando al cliente. En Chrome o Edge, abre **DevTools → Security → View certificate** (o haz clic en el aviso de seguridad de la barra de direcciones) y anota tres campos: **Issued To (CN/SAN)**, **Issued By (Emisor)** y **Validity**.

Desde la terminal, `openssl s_client` ofrece un diagnóstico mucho más preciso y sin cachés del navegador:

```bash title="Inspección completa de cadena TLS con SNI"
openssl s_client -connect ejemplo.com:443 -servername ejemplo.com -showcerts </dev/null
```

Fíjate en dos bloques de la salida:

1. **`Certificate chain`:** Debe listar el certificado `0` (tu dominio) y al menos un certificado `1` (el emisor intermedio, por ejemplo un intermedio RSA o ECDSA de Let's Encrypt). Si solo aparece el índice `0`, tu servidor no está enviando la cadena completa.
2. **`Verify return code`:** Si todo es correcto verás `0 (ok)`. Si aparece `21 (unable to verify the first certificate)` o `18 (self-signed certificate)`, ya tienes localizada la causa exacta.

## Escenario 1: producción con cadena intermedia incompleta

Este es el motivo más frecuente por el que un sitio funciona en ciertos navegadores de escritorio (que a veces completan la cadena mediante *AIA fetching* o caché previa) pero falla con `ERR_CERT_AUTHORITY_INVALID` en dispositivos móviles, en Firefox, en Node.js o en `curl`.

Con Let's Encrypt y Certbot, el directorio `/etc/letsencrypt/live/<dominio>/` contiene cuatro archivos clave:

- `cert.pem`: solo el certificado del dominio (*leaf*).
- `chain.pem`: solo los certificados intermedios.
- `fullchain.pem`: `cert.pem` seguido de `chain.pem`.
- `privkey.pem`: la clave privada.

Si configuras Nginx, Apache o un balanceador apuntando a `cert.pem` en lugar de `fullchain.pem`, el servidor omitirá el intermedio y provocará el error `Verify return code: 21`.

```nginx title="/etc/nginx/sites-available/ejemplo.com.conf"
server {
    listen 443 ssl http2;
    server_name ejemplo.com;

    ssl_certificate /etc/letsencrypt/live/ejemplo.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/ejemplo.com/privkey.pem;
}
```

Tras guardar el cambio, valida la sintaxis (`nginx -t`), recarga el servicio (`systemctl reload nginx`) y vuelve a ejecutar `openssl s_client` para confirmar que el retorno cambió a `Verify return code: 0 (ok)`.

Si además usas Cloudflare delante de tu servidor, recuerda que un certificado autofirmado o caducado en el origen provocará errores TLS en modo **Full (Strict)**; el detalle específico de esos fallos lo cubrimos en [cómo solucionar el error 522 y otros errores frecuentes de Cloudflare](/posts/solucionar-error-522-errores-frecuentes-cloudflare/).

## Escenario 2: desarrollo local con HTTPS y certificados autofirmados

Probar Service Workers, cookies `Secure`, WebAuthn o capacidades de instalación PWA exige un contexto seguro (`https://`). De hecho, un certificado local no confiable suele ser una de las causas que bloquean las características que analizamos en [por qué mi PWA no muestra el botón de instalación](/posts/por-que-mi-pwa-no-muestra-boton-instalacion/).

Generar un certificado autofirmado rápido con `openssl req -x509` casi siempre desemboca en `ERR_CERT_AUTHORITY_INVALID` porque ninguna autoridad reconocida lo respalda. La herramienta estándar y más limpia para desarrollo local es **`mkcert`**, que crea una autoridad certificadora local exclusivamente en tu equipo y la registra en los almacenes de confianza del sistema y de los navegadores.

```bash title="Instalación de CA local y generación de certificado con mkcert"
mkcert -install
mkcert localhost 127.0.0.1 ::1 app.local.test
```

Esto crea un par de archivos (`localhost+3.pem` y `localhost+3-key.pem`) que puedes cargar en Vite, Nginx local o Node.js. Si tras ejecutar `mkcert -install` el navegador sigue mostrando el error, revisa tres puntos concretos:

- **Reinicia el navegador por completo** (cerrando procesos en segundo plano) para que recargue el almacén de certificados.
- **Firefox usa su propio almacén NSS:** en Linux y algunos entornos Windows puede requerir instalar `libnss3-tools` antes de `mkcert -install`, o importar manualmente el archivo `rootCA.pem` ubicado en la ruta que devuelve `mkcert -CAROOT`.
- **Node.js y herramientas CLI** no leen automáticamente el almacén del sistema operativo en todas las versiones. Para que Node confíe en tu CA local durante pruebas sin desactivar TLS, pasa la variable de entorno estándar:

```bash title="Confianza explícita para Node.js en desarrollo local"
export NODE_EXTRA_CA_CERTS="$(mkcert -CAROOT)/rootCA.pem"
```

:::warning
Nunca compartas ni subas a Git el archivo `rootCA-key.pem` generado por `mkcert`. Cualquiera que posea esa clave privada podría firmar certificados confiables para cualquier dominio en tu máquina.
:::

## Escenario 3: proxies corporativos, antivirus con inspección HTTPS y redes cautivas

Si `ERR_CERT_AUTHORITY_INVALID` aparece en sitios públicos grandes que funcionan normalmente desde un teléfono con datos móviles, el problema no está en el servidor remoto sino en un intermediario de red:

- **Inspección TLS corporativa (Zscaler, Netskope, Palo Alto, Fortinet):** el proxy descifra y vuelve a firmar el tráfico con una Root CA corporativa. Si ves el nombre de la empresa o del producto de seguridad en el campo **Issued By**, necesitas que esa Root CA esté instalada en el almacén del sistema y referenciada por herramientas como Git, Node.js, Python o Docker.
- **Antivirus con escaneo HTTPS local:** algunos suites de seguridad en Windows/macOS instalan su propia CA local para inspeccionar tráfico; si esa CA caduca o no se registra en Firefox, rompe la navegación HTTPS.
- **Portales cautivos en redes Wi-Fi públicas:** un hotel o aeropuerto redirige peticiones HTTPS a su página de inicio de sesión usando un certificado que no coincide con el dominio solicitado.

Para confirmar este escenario, compara el campo **Issued By** desde la red afectada contra la misma consulta desde una red móvil o un verificador externo. Si el emisor difiere, el tráfico está siendo interceptado localmente.

## Escenario 4: reloj del sistema desfasado y almacenes CA obsoletos

Aunque un reloj mal sincronizado suele disparar `ERR_CERT_DATE_INVALID`, en equipos con sistemas operativos sin actualizar (imágenes Docker antiguas, dispositivos embebidos o instalaciones de Linux sin `ca-certificates` al día) puede manifestarse como `ERR_CERT_AUTHORITY_INVALID` porque la Root CA que firma el certificado moderno simplemente no existe en el almacén del cliente.

Comprueba ambos factores rápidamente:

```bash title="Verificación de fecha/hora y almacén de certificados en Linux/Docker"
date -u
apt-get update && apt-get install -y --no-install-recommends ca-certificates
update-ca-certificates
```

En Windows y macOS, activa la sincronización automática de hora por NTP y aplica las actualizaciones de seguridad del sistema operativo, que son el canal por el que se renuevan los almacenes raíz.

## Lista de verificación final antes de cerrar el incidente

Cuando resuelvas un fallo de certificados, confirma siempre estos cuatro puntos para evitar recaídas:

1. `openssl s_client -connect <host>:443 -servername <host>` devuelve `Verify return code: 0 (ok)` y muestra tanto el certificado del dominio como su intermedio.
2. El certificado cubre exactamente todos los dominios y subdominios en producción (por ejemplo `ejemplo.com` y `www.ejemplo.com` en el campo SAN).
3. La renovación automática (ACME/Certbot, Cloudflare Edge o plataforma gestionada) está probada con un ensayo en seco (`certbot renew --dry-run`) y monitorizada antes de la fecha de expiración.
4. Ningún archivo de configuración o pipeline de CI conserva banderas inseguras de depuración como `-k`, `--insecure` o `NODE_TLS_REJECT_UNAUTHORIZED=0`.
