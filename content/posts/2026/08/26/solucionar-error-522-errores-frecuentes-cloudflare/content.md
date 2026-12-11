El **error 522 (`Connection timed out`)** de Cloudflare significa que el navegador llegó sin problemas al borde de Cloudflare, pero Cloudflare no recibió respuesta de tu servidor de origen dentro del tiempo límite de conexión. Como ocurre con toda la familia **52x (520 a 526)**, la pantalla lleva el logotipo de Cloudflare únicamente porque es el proxy inverso que informa del fallo, pero **la causa raíz casi siempre reside en el servidor de origen, en su firewall, en su certificado TLS o en los registros DNS que apuntan hacia él**.

Entender qué distingue exactamente un 522 de un 521, un 524 o un 525 ahorra horas de pruebas a ciegas: cada código señala en qué capa exacta del viaje entre Cloudflare y tu origen se rompió la comunicación (enrutamiento IP, *handshake* TCP, *handshake* TLS, respuesta HTTP o tiempo de ejecución).

## Tabla comparativa de los errores 52x de Cloudflare

| Código | Nombre oficial | En qué fase falla | Causas más frecuentes |
| --- | --- | --- | --- |
| **520** | Web Server Returns an Unknown Error | Respuesta HTTP inválida | El origen cierra la conexión sin respuesta, devuelve cabeceras corruptas o mayores de 128 KB, o el proceso web (PHP/Node/Nginx) se cae en mitad de la petición. |
| **521** | Web Server Is Down | Conexión TCP rechazada (`RST`) | El servidor web está apagado, no escucha en el puerto 80/443 o un firewall/plugin rechaza activamente las IPs de Cloudflare. |
| **522** | Connection Timed Out | *Handshake* TCP o espera inicial sin respuesta | Firewall descartando paquetes (`DROP`) de Cloudflare, origen saturado de CPU/RAM, DNS apuntando a una IP incorrecta o *Keep-Alive* deshabilitado. |
| **523** | Origin Is Unreachable | Enrutamiento de red | No existe ruta IP hacia el origen, la IP configurada en DNS es inalcanzable o hay una caída de red en el centro de datos del hosting. |
| **524** | A Timeout Occurred | Respuesta HTTP demasiado lenta | La conexión TCP sí se abrió, pero el origen tardó más que el límite de lectura del proxy (históricamente 100 s, con un tiempo de espera de lectura por defecto de 125 s en la documentación vigente de Cloudflare) en devolver datos. |
| **525** | SSL Handshake Failed | Negociación TLS con el origen | El puerto 443 no tiene TLS configurado, no hay cifrados comunes o el modo SSL de Cloudflare exige HTTPS cuando el origen solo escucha HTTP. |
| **526** | Invalid SSL Certificate | Validación de certificado en origen | Modo **Full (Strict)** activo mientras el origen presenta un certificado autofirmado, caducado, revocado o que no coincide con el dominio. |

## Anatomía del error 522: por qué ocurre y qué límites aplica Cloudflare

La documentación oficial de Cloudflare detalla dos momentos precisos en los que se dispara un **522**:

1. **Antes de establecer la conexión TCP (límite de 19 segundos):** Cloudflare envía un paquete `SYN` al servidor de origen para iniciar el *handshake* TCP y reintenta con pausas progresivas. Si no recibe `SYN+ACK` en 19 segundos, aborta con `522`.
2. **Después de abrir la conexión TCP (límite de 90 segundos):** el *handshake* TCP se completó, pero Cloudflare no recibe ningún dato por encima de la capa TCP (por ejemplo, la respuesta inicial TLS *Server Hello* o el inicio de la respuesta HTTP) durante 90 segundos.

Fíjate en la diferencia sutil con otros dos códigos vecinos:

- Si el firewall del origen responde con un rechazo explícito (`TCP RST` o `ICMP unreachable`), verás **521** casi al instante. Si el firewall **descarta silenciosamente** (`DROP`) los paquetes de las IPs de Cloudflare, Cloudflare espera hasta agotar los 19 segundos y muestra **522**.
- Si el origen acepta la conexión, completa TLS y recibe la petición HTTP, pero se queda ejecutando una consulta SQL pesada o generando un informe durante más de 100–125 segundos sin enviar el primer byte, verás **524**, no **522**.

### Las cuatro causas reales detrás de un 522

1. **IPs de Cloudflare bloqueadas o limitadas por tasa:** firewalls de sistema (`ufw`, `iptables`, `nftables`), grupos de seguridad en AWS/GCP/Azure, `fail2ban` o plugins de seguridad en WordPress suelen confundir el volumen concentrado de tráfico que llega desde las IPs de Cloudflare con un ataque DDoS y aplican `DROP`. Permite explícitamente los rangos oficiales publicados en `cloudflare.com/ips/` y restaura la IP real del visitante leyendo `CF-Connecting-IP` en lugar de limitar por la IP del proxy.
2. **Origen sobrecargado:** falta de memoria RAM, saturación de CPU o agotamiento de *workers* en Nginx/Apache/PHP-FPM hacen que la cola de conexiones del kernel (`somaxconn`) descarte nuevos `SYN`.
3. **Registros DNS desactualizados:** si migraste de servidor o tu proveedor cambió la IP pública del VPS, el registro `A` o `AAAA` en Cloudflare apunta a una dirección que ya no responde.
4. **HTTP Keep-Alive deshabilitado o demasiado agresivo:** Cloudflare reutiliza conexiones persistentes hacia el origen. Desactivar `KeepAlive` en Apache o reducir en exceso los tiempos de espera en Nginx puede inducir cortes prematuros y errores 522 intermitentes bajo carga.

```nginx title="Ajuste básico recomendado de Keep-Alive en Nginx"
http {
    keepalive_timeout 65;
    keepalive_requests 1000;
}
```

## Cómo diagnosticar cualquier error 52x en cinco minutos

Antes de tocar reglas en el panel de Cloudflare, aísla si el problema existe cuando hablas directamente con tu servidor de origen. No hace falta desactivar Cloudflare para toda tu audiencia si usas `--resolve` con `curl`:

```bash title="Prueba directa al origen (sustituye 203.0.113.10 por tu IP real)"
curl -svI --resolve ejemplo.com:443:203.0.113.10 https://ejemplo.com/
```

Este comando fuerza a `curl` a conectar directamente a la IP del origen enviando el `Host` y el **SNI** correctos (`ejemplo.com`). Interpreta la salida siguiendo este árbol de decisión:

```text title="Árbol de diagnóstico 52x"
¿curl --resolve directo al origen responde 200 OK?
├── NO
│   ├── Timeout sin respuesta ──► Servidor caído, IP incorrecta o firewall bloqueando puerto 443/80 (522/523)
│   ├── Connection refused ─────► Nginx/Apache/app detenido o escuchando en otro puerto (521)
│   ├── Error de certificado ───► Cadena incompleta, cert caducado o autofirmado (525/526)
│   └── Tarda >100s o corta ────► Consulta lenta, cuello de botella o crash de aplicación (524/520)
└── SÍ (el origen responde bien desde tu máquina)
    ├── Comprueba firewall/fail2ban/WAF del hosting contra los rangos IP de Cloudflare (521/522)
    ├── Verifica que los registros A/AAAA en Cloudflare coinciden con 203.0.113.10 (522/523)
    └── Revisa el modo SSL/TLS en Cloudflare (Full Strict vs Flexible) y logs por CF-Ray ID (520/525/526)
```

:::tip
Anota siempre el **CF-Ray ID**, la marca de tiempo exacta en UTC y la URL afectada que aparecen en la página de error. Si necesitas escalar el incidente a tu proveedor de hosting, esos tres datos permiten cruzar el fallo directamente contra los registros de firewall y del servidor web.
:::

## Soluciones específicas para el resto de errores 52x

### Error 520: respuestas vacías o cabeceras desbordadas

Cuando aparece un `520` de forma intermitente, revisa primero los logs de errores de tu aplicación (`error.log` de Nginx, logs de PHP-FPM o *stderr* de Node.js) buscando caídas repentinas o *segmentation faults*. La segunda causa más común son **cabeceras de respuesta enormes** (por ejemplo, múltiples cookies de sesión o trazas de depuración que superan el límite de 128 KB). Si el problema comenzó tras activar HTTP/2 en el origen, prueba temporalmente desactivar **HTTP/2 to Origin** en Cloudflare para descartar incompatibilidades del servidor web.

### Error 521 y 523: conectividad básica y puertos

Para un **521**, entra por SSH al servidor de origen y confirma que el servicio web está activo y escuchando en las interfaces externas (`0.0.0.0:80` y `0.0.0.0:443`, no solo en `127.0.0.1`):

```bash title="Verificación de puertos en escucha en Linux"
ss -tulpn | grep -E ':80|:443'
systemctl status nginx --no-pager
```

Para un **523**, verifica en **DNS → Records** de Cloudflare que la IP del registro `A`/`AAAA` existe y prueba la alcanzabilidad desde el exterior con `mtr` o `traceroute`. Si tu servidor usa Cloudflare Tunnel (`cloudflared`) y el túnel se desconectó, también puedes ver fallos de origen inalcanzable hasta restablecer el demonio.

### Error 524: procesos largos que agotan el tiempo de lectura

Un `524` es una señal clara de arquitectura: una petición HTTP síncrona no debería mantener un socket abierto durante dos minutos esperando a que termine un proceso pesado (exportaciones masivas a CSV/PDF, importaciones de miles de filas, llamadas encadenadas a APIs lentas o consultas sin índices).

Las soluciones sostenibles son:

1. **Optimizar la consulta o consulta paginada** para responder en milisegundos o pocos segundos.
2. **Convertir la operación en un trabajo asíncrono:** el endpoint responde `202 Accepted` con un identificador de tarea y el cliente consulta el estado o recibe una notificación cuando el archivo está listo.
3. **Como medida temporal para un panel interno o endpoint de administración**, mover ese subdominio concreto a **DNS only (nube gris)** para que no pase por el límite del proxy de Cloudflare.

### Errores 525 y 526: certificados TLS entre Cloudflare y el origen

Los errores **525** y **526** afectan exclusivamente al tramo cifrado entre Cloudflare y tu servidor:

- **525 (`SSL Handshake Failed`):** comprueba que el puerto 443 responde TLS válido con `openssl s_client -connect 203.0.113.10:443 -servername ejemplo.com`. Si tu certificado tiene problemas de cadena intermedia o configuración local, consulta nuestra guía detallada sobre [cómo solucionar ERR_CERT_AUTHORITY_INVALID y errores de certificados SSL](/posts/solucionar-err-cert-authority-invalid-certificados-ssl/).
- **526 (`Invalid SSL Certificate`):** aparece en modo **Full (Strict)** cuando el certificado del origen caducó, es autofirmado o no incluye el nombre de host solicitado. La solución recomendada —nunca bajar permanentemente a *Flexible*— es instalar un certificado válido de Let's Encrypt o emitir gratuitamente un **Cloudflare Origin CA Certificate** (con validez de hasta 15 años, confiable exclusivamente para la conexión entre Cloudflare y tu origen).

:::warning
Cambiar el modo SSL/TLS de **Full (Strict)** a **Full** o **Flexible** solo debe usarse, como máximo, unos minutos durante un diagnóstico controlado. Mantener **Flexible** en producción deja el tramo entre Cloudflare y tu servidor sin cifrar y puede desencadenar bucles `ERR_TOO_MANY_REDIRECTS` si tu origen fuerza HTTPS.
:::

## Prevención: cuatro hábitos que reducen a cero los 52x recurrentes

1. **Lista blanca automatizada de IPs de Cloudflare** en tu firewall perimetral y restauración de `CF-Connecting-IP` en los logs del servidor web para que `fail2ban` bloquee al atacante real y no a Cloudflare.
2. **Monitorización directa al origen y monitorización externa detrás de Cloudflare:** dos alertas separadas te indican en segundos si cayó tu servidor o solo cambió una regla DNS/TLS.
3. **Alertas de expiración de certificados** con al menos 15 días de margen y pruebas periódicas de renovación automática.
4. **Alojamiento estático o serverless cuando no necesitas un VPS:** para sitios estáticos o APIs ligeras, plataformas como GitHub Pages o Cloudflare Workers/Pages eliminan por completo la gestión de firewalls y certificados de origen (si usas GitHub Pages detrás de Cloudflare, revisa [cómo configurar un dominio personalizado de Cloudflare con GitHub Pages](/posts/configurar-dominio-personalizado-cloudflare-github-pages/)).
