Un **304 Not Modified** no significa «sin acceso al servidor». Significa que una petición condicional pudo reutilizar un cuerpo ya guardado. Si el objetivo es hacer menos peticiones, necesitas una política de frescura; si el objetivo es confirmar que el documento no cambió sin bajar otro cuerpo, necesitas un validador como `ETag`. Son controles complementarios: un recurso fresco puede servirse sin revalidar, y un recurso obsoleto puede volver a usarse después de un 304.

Imagina que un catálogo público de JSON se actualiza por despliegue. Su navegador carga `/catalogo.json`, conserva la respuesta con una etiqueta de versión y, más adelante, pregunta si esa versión aún vale. Si el servidor responde 304, no hay un JSON adjunto que tu cliente tenga que parsear; conserva el cuerpo guardado y actualiza los metadatos pertinentes. Si el catálogo cambió, devuelve una representación nueva, normalmente 200 en ese GET, y la etiqueta correspondiente. En un navegador el caché HTTP puede combinar el 304 con el cuerpo guardado de forma transparente: no necesitas replicar este protocolo en cada llamada a `fetch()`.

## Comprueba los dos casos, no solo la ruta feliz

Este servidor didáctico se enlaza a localhost y usa un archivo sin datos privados. Sirve un único endpoint y solo admite para el laboratorio el eco de **un** ETag exacto que acabas de copiar. No uses esa condición de igualdad simple en producción: la semántica de `If-None-Match` admite listas, `*` y comparación débil. En un framework real, usa su manejador probado de peticiones condicionales y variantes.

```python title="cache_demo.py"
from hashlib import sha256
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

class Catalogo(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path != "/catalogo.json":
            self.send_error(404)
            return
        cuerpo = Path("catalogo.json").read_bytes()
        etiqueta = '"' + sha256(cuerpo).hexdigest() + '"'
        igual = self.headers.get("If-None-Match") == etiqueta
        self.send_response(304 if igual else 200)
        self.send_header("ETag", etiqueta)
        self.send_header("Cache-Control", "no-cache")
        if not igual:
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(cuerpo)))
        self.end_headers()
        if not igual:
            self.wfile.write(cuerpo)

HTTPServer(("127.0.0.1", 8000), Catalogo).serve_forever()
```

Crea un archivo `catalogo.json` con `{"revision":1}` e inicia el servidor. En otra terminal, guarda el encabezado y el cuerpo de la primera respuesta:

```bash
url=http://127.0.0.1:8000/catalogo.json
curl -sS -D antes.headers -o antes.json "$url"
etag=$(awk 'tolower($1)=="etag:" {gsub("\r","",$2); print $2}' antes.headers)
curl -sS -D igual.headers -o igual.bin \
  -w 'estado=%{http_code} bytes=%{size_download}\n' \
  -H "If-None-Match: $etag" "$url"

printf '{"revision":2}\n' > catalogo.json
curl -sS -D despues.headers -o despues.json \
  -w 'estado=%{http_code} bytes=%{size_download}\n' \
  -H "If-None-Match: $etag" "$url"
```

**Qué se comprobó:** con el servidor local de la muestra y curl, la primera transferencia fue 200; la segunda, 304 con cero bytes de cuerpo; después del cambio, 200 con el JSON nuevo y un ETag distinto. No se usó un CDN real en la prueba. Conserva las comillas de la etiqueta al mandar el encabezado. Un 304 puede y debe transportar ciertos encabezados de respuesta que corresponden a su versión; «sin cuerpo» no significa «sin bytes en la conexión». Este ejemplo lee y calcula el hash del archivo incluso cuando devuelve 304, así que **ahorra transferencia, no lectura local ni el cálculo**, deliberadamente. Si en tu entorno generar la representación es caro, considera un número de versión o hash precomputado que cambie de forma atómica con el contenido observable.

## Distingue frescura, permiso y variante

| Situación | Una política inicial que vale la pena evaluar |
| --- | --- |
| HTML o catálogo público cambia en cada publicación | Revalidar con `no-cache` o dar una frescura corta acorde con la tolerancia a datos anteriores |
| CSS o imágenes con hash en el nombre | Frescura larga; cuando cambian, publica URL con hash nuevo junto al documento que la referencia |
| Respuesta individual que puede quedar en el navegador | Marca el alcance como privado y limita frescura según la necesidad |
| Contenido que no debe guardarse en cachés HTTP | Evalúa `no-store`, permisos y alcance independientemente de la etiqueta |

`no-cache` no significa «prohibido almacenar»: indica que la respuesta debe validarse antes de reutilizarla sin más. `no-store` sí instruye al caché a no almacenar esa respuesta, pero no borra retrospectivamente copias ya hechas bajo otra política ni evita almacenamiento ajeno al caché HTTP. `private` protege el alcance frente a caches compartidos, no convierte al navegador en un almacén de secretos. Para una respuesta personalizada, empieza por una política conservadora y comprueba qué headers persisten al pasar por el CDN; no intentes cachearla públicamente para ganar un porcentaje de hits.

Un recurso puede tener variantes, por ejemplo representaciones distintas según idioma o compresión. `Vary` dice qué partes de la petición influyen en reutilizar una respuesta; un ETag identifica la versión de una representación, no sustituye esa selección. No supongas que un hash fuerte de los bytes sin comprimir describe todas las representaciones codificadas de la misma manera. Un validador débil, marcado como `W/`, no promete identidad byte a byte. Si usas un CDN que transforma el contenido, confirma qué etiqueta y qué variante recibe efectivamente el cliente, no la que aparece en el registro del servidor.

## Diagnóstico cuando el 304 desaparece o sobra

Si siempre llega 200, guarda la petición y la respuesta tal como salen de tu cliente. Comprueba si alguien estableció una política que descarta el cuerpo en lugar de conservarlo, si la etiqueta realmente es estable entre respuestas equivalentes y si el validador llega al servidor o lo resuelve el CDN. Verifica que estás comparando el mismo path, idioma y representación. El caché de borde puede revalidar hacia el origen y entregar al navegador una respuesta 200 con cuerpo ya guardado: mirar solo los logs del origen no dice qué vio el usuario.

Si siempre llega 304 incluso tras cambiar un dato, prueba la respuesta **sin condición** para ver qué versión sirve realmente. Una etiqueta de versión que se calcula a partir de un timestamp incorrecto puede no variar aunque sí cambie el cuerpo. Otra posibilidad es que el despliegue todavía apunte a copias viejas o que un service worker responda localmente en vez de ir a la red. En DevTools, verifica la procedencia de la respuesta antes de editar `Cache-Control`. Al repetir la prueba, no tires del cache del navegador en cada intento: eso oculta justamente el recorrido de reutilización que quieres entender.

El criterio de aceptación es sencillo: con el mismo recurso y variante, la petición sin copia obtiene cuerpo, la revalidación de la versión actual no duplica cuerpo, y el cambio real invalida la etiqueta anterior. Aparte, mide solicitudes al origen y latencia para probar si lograste tu objetivo operativo. Para un sitio de fichas generado antes del despliegue, como [FusaTour](/posts/fusatour-catalogo-turistico-json-angular/), probar la versión tras publicar y detectar rutas faltantes son controles distintos; una etiqueta correcta no crea una página estática que nunca generaste.


### Usa un identificador que esté ligado al cuerpo real

Si el endpoint representa varias tablas, un campo `updated_at` de la tabla principal quizá no cambie cuando se modifica una relación incluida. En ese escenario, un 304 perfectamente válido respecto de tu etiqueta sería incorrecto respecto del producto: congelaste una variante que sí se modificó. Antes de elegir el validador, enumera las entradas de la representación y decide a qué nivel versionas. Para un archivo estático generado, un hash de la representación que vas a entregar es fácil de calcular por despliegue. Para JSON dinámico con variantes, exige que la etiqueta se derive de todos los cambios relevantes, o evalúa si el costo de computarla compensa el ahorro de bytes. Un identificador de versión no debería revelar datos de otra variante ni incorporar identificadores privados sin necesidad.

Puedes probar también la ruta desde el CDN de un entorno de pruebas administrado: repite las tres peticiones, luego compara con lo capturado directamente en el origen. Mantén idioma y codificación iguales en cada par. Si el borde incluye una marca de estado de caché o `Age`, úsala como evidencia adicional de dónde se encontró la respuesta; el nombre exacto y el significado de las marcas de proveedor no son parte de la semántica general de 304. Si el navegador no presenta la misma traza, contrasta solo peticiones equivalentes. Un proxy que ya tenga la representación almacenada puede ahorrar la solicitud al origen pero seguir enviando un cuerpo al cliente que llegó sin caché.


### No uses el mismo criterio para guardar cambios

Validar un GET con `If-None-Match` busca aprovechar lo que ya tienes. Validar una escritura con `If-Match` busca no sobrescribir otra edición hecha entre la lectura y la escritura. La etiqueta puede ser parte de ambos recorridos, pero cambian método, objetivo y consecuencia. El cliente que edita debe tratar una condición fallida como conflicto a resolver, no reemplazar silenciosamente la versión que el servidor le acaba de mostrar. Está separado del caso de [sincronización con cola offline](/posts/sincronizacion-offline-pwa-outbox-indexeddb/): una prueba de caché que devuelve 304 no es prueba de concurrencia.

Agrega un caso negativo a la suite del endpoint real: una petición para una variante distinta con la etiqueta de otra. Si la variante difiere, no quieres devolver 304 solo porque su número de versión casualmente coincide. Además, captura `Cache-Control`, `Vary` y `ETag` tanto en el 200 como en el 304 que esperas, para que un cambio de middleware no devuelva un estado correcto con metadatos incompletos. Antes de activar la condición en una API interna, define también el costo que quieres reducir: ni un 304 por usuario ni la etiqueta más sofisticada sustituyen un caché realmente fresco cuando el contenido puede reutilizarse sin llamada.

Referencias: [HTTP Semantics, RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html), [HTTP Caching, RFC 9111](https://www.rfc-editor.org/rfc/rfc9111.html) y [ETag en MDN](https://developer.mozilla.org/es/docs/Web/HTTP/Reference/Headers/ETag).
