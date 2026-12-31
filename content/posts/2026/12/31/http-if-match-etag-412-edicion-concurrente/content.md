Dos personas abren la misma ficha de un catálogo. Una corrige la descripción y otra cambia el nombre. Ambas guardan con unos segundos de diferencia: las dos reciben una respuesta satisfactoria, pero al consultar de nuevo la ficha desaparece la primera corrección.

La segunda escritura no necesitó fallar a nivel de transporte ni encontrar una restricción de base de datos. Era una petición válida construida a partir de información que ya no estaba vigente. Este problema de concurrencia se conoce como actualización perdida.

HTTP ofrece una forma de expresar la condición necesaria para guardar: conservar el ETag fuerte de la representación leída y enviarlo en `If-Match` cuando se quiera modificar el recurso. Si la condición ya no coincide, el servidor puede responder `412 Precondition Failed` sin aplicar la escritura.

El encabezado, por sí mismo, no es un bloqueo. Para que proteja las ediciones, el servidor debe comparar el validador y confirmar el cambio como una operación indivisible. El laboratorio de este artículo ejecutó dos peticiones PUT concurrentes contra un servidor HTTP local en Python 3.12.16: una guardó y la otra recibió 412. También se probaron ausencia de la cabecera, una etiqueta débil, una lista de etiquetas y el comodín.

## El acuerdo que debe existir entre las dos peticiones

El punto de partida es una lectura. Para una representación que puede editarse, el origen devuelve un validador:

```http
HTTP/1.1 200 OK
Content-Type: application/json
ETag: "r17"
Cache-Control: no-store

{"nombre":"Atlas","descripcion":"Edición inicial"}
```

El cliente guarda la representación y su etiqueta. Cuando el usuario termina de corregir la descripción, la aplicación envía ambas piezas al servidor:

```http
PUT /fichas/12 HTTP/1.1
Content-Type: application/json
If-Match: "r17"

{"nombre":"Atlas","descripcion":"Edición corregida"}
```

La condición no expresa que la aplicación quiere recibir la revisión 17 ni que debe producir la revisión 18. Expresa que el método debe aplicarse únicamente si la representación actual coincide con alguna etiqueta aceptada.

Si la condición se cumple y la operación termina correctamente, el servidor puede confirmar el cambio. Si otra operación modificó la representación en el intervalo, puede existir una nueva revisión que el cliente nunca haya leído. Para una escritura que todavía no se ha aplicado, una condición falsa debe impedir esa operación.

Las comillas forman parte de la sintaxis de estas etiquetas. La aplicación debe conservar el valor recibido completo, no extraer el texto interior y reconstruirlo según sus propias reglas.

## Por qué debe ser un ETag fuerte

El cliente no debería interpretar `"r17"` como si tuviera una estructura garantizada por HTTP. El origen puede emplear una revisión persistente, una representación criptográfica de los datos, otro identificador opaco o una combinación de dimensiones de representación. Dos etiquetas iguales deben tener el significado exigido por el tipo de comparación aplicado.

Una etiqueta débil puede expresar equivalencia suficiente para determinados usos sin asegurar la identidad de los datos de representación. Se reconoce por el prefijo `W/`.

La [sección 13.1.1 de RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html#section-13.1.1) define If-Match mediante comparación fuerte. Por eso estos casos no se comportan de la misma forma:

| Etiqueta actual | If-Match recibido | Coincidencia fuerte |
|---|---|---|
| `"r17"` | `"r17"` | Sí |
| `"r17"` | `W/"r17"` | No |
| `W/"r17"` | `"r17"` | No |
| `"r18"` | `"r17", "r18"` | Sí |
| `"r18"` | `*` | Existe la representación, sin comprobar revisión concreta |

La quinta fila merece especial atención: el asterisco no funciona como un comodín para encontrar el ETag más reciente y usarlo como control de concurrencia. Permite expresar una condición de existencia. Si se trata de proteger una edición originada en una lectura concreta, reemplazar su validador por `*` renuncia a esa protección.

Un servicio que requiera siempre una revisión concreta debe documentar una política adicional sobre qué valores admite. No puede considerar que dos peticiones coinciden con una misma revisión específica solo porque ambas incluyen el comodín.

Hay también APIs que sirven diferentes variantes de un recurso según idioma, formato o codificación del cuerpo. El diseño de los validadores debe distinguir representaciones cuando sus datos difieren; no conviene usar el mismo ETag fuerte para cualquier variante por el solo hecho de compartir la misma fila de base de datos. La guía sobre [Vary y variantes de caché](/posts/http-vary-variantes-clave-cache/) desarrolla esa dimensión.

## 412, 409 y 428 no son intercambiables

Una API puede devolver varios errores relacionados con una modificación, pero el frontend necesita saber qué decisión corresponde a cada uno.

| Estado HTTP | Situación | Próximo paso habitual |
|---|---|---|
| 412 Precondition Failed | La condición HTTP enviada no se cumple | Obtener la versión vigente y reconciliar cambios |
| 428 Precondition Required | El servicio exige una petición condicional y no recibió la condición requerida | Leer el recurso y construir la petición con el validador |
| 409 Conflict | El cambio solicitado choca con el estado del recurso según las reglas del servicio | Mostrar la causa específica y decidir otra operación |

En particular, 428 no es obligatorio en todas las APIs que admiten If-Match. [RFC 6585, sección 3](https://www.rfc-editor.org/rfc/rfc6585.html#section-3) lo define como una opción para exigir solicitudes condicionales. Una API que lo utilice debe describir cómo corregir la petición; las respuestas 428 no se deben almacenar en caché.

Un 409 puede surgir aunque la versión coincida. Por ejemplo, la ficha está en un estado que no permite publicar una edición bajo una regla del catálogo. Un 412 significa que el requisito expresado con una precondición no se cumple, no necesariamente que el contenido de los dos borradores sea contradictorio campo por campo.

Las validaciones normales como autorización y existencia del destino también importan. [RFC 9110, sección 13.2](https://www.rfc-editor.org/rfc/rfc9110.html#section-13.2) describe cuándo se evalúan precondiciones y qué respuestas tienen prioridad. No es correcto revelar información de una versión privada devolviendo 412 antes de determinar que el solicitante puede actuar sobre ese recurso.

La especificación permite asimismo confirmar con éxito ciertas operaciones que el servidor determina que ya se habían aplicado. Por ejemplo, una respuesta anterior pudo perderse en tránsito. No es una licencia para ejecutar una escritura nueva con una etiqueta obsoleta ni para suponer que cualquier estado final parecido es evidencia suficiente de la misma operación.

## Laboratorio HTTP: dos editores con una misma revisión

El ejemplo crea un servidor multihilo y una única representación de texto en memoria. Usa sockets reales de loopback, un puerto asignado por el sistema y solicitudes GET y PUT. Los clientes concurrentes sincronizan el inicio de sus envíos para intentar modificar la misma revisión.

El servidor conserva los bytes recibidos sin transformación y aumenta el número de revisión cuando acepta una escritura. Un mutex protege la lectura coherente y la comprobación junto con la modificación.

El parser de demostración admite etiquetas fuertes y débiles con la sintaxis básica de lista, y el comodín como alternativa. No es un parser general de todos los casos de campo HTTP: por ejemplo, rechaza elementos vacíos de una lista que un receptor completo puede tolerar. El servidor también asume un Content-Length válido y pequeño, sin admitir cuerpos de transferencia fragmentada. Es deliberadamente un entorno local controlado, no una implementación lista para exponerse a Internet.

Guárdalo como `lab.py` y ejecuta `python lab.py`.

```python title="lab.py"
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from http.client import HTTPConnection
from threading import Lock, Thread, Barrier
from concurrent.futures import ThreadPoolExecutor
import re

state = {"body": b"initial", "revision": 1}
mutex = Lock()
entity_tag = r'(?:W/)?"[\x21\x23-\x7e\x80-\xff]*"'
tag_list = re.compile(rf"{entity_tag}(?:[ \t]*,[ \t]*{entity_tag})*")

def current_tag():
    return f'"r{state["revision"]}"'

class Handler(BaseHTTPRequestHandler):
    def reply(self, status, body=b"", tag=None):
        self.send_response(status)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Type", "text/plain")
        if status != 204:
            self.send_header("Content-Length", str(len(body)))
        if tag:
            self.send_header("ETag", tag)
        self.end_headers()
        if body:
            self.wfile.write(body)

    def log_message(self, *args):
        pass

    def do_GET(self):
        if self.path != "/doc":
            return self.reply(404)
        with mutex:
            body, tag = state["body"], current_tag()
        self.reply(200, body, tag)

    def do_PUT(self):
        if self.path != "/doc":
            return self.reply(404)
        # Demo local: solo Content-Length pequeño y cuerpo opaco.
        body = self.rfile.read(int(self.headers["Content-Length"]))
        values = self.headers.get_all("If-Match")
        if not values:
            return self.reply(428, b"Send If-Match")
        condition = ",".join(values).strip()
        if condition != "*" and not tag_list.fullmatch(condition):
            return self.reply(400, b"Unsupported or invalid syntax")
        with mutex:
            if condition != "*" and current_tag() not in re.findall(
                entity_tag, condition
            ):
                status, tag = 412, None
            else:
                state["body"] = body
                state["revision"] += 1
                status, tag = 204, current_tag()
        self.reply(status, tag=tag)

def request(method, body=None, tag=None):
    headers = {} if tag is None else {"If-Match": tag}
    with_connection = HTTPConnection("127.0.0.1", server.server_port, timeout=5)
    try:
        with_connection.request(method, "/doc", body=body, headers=headers)
        response = with_connection.getresponse()
        return response.status, response.read(), response.getheader("ETag")
    finally:
        with_connection.close()

server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
thread = Thread(target=server.serve_forever, daemon=True)
thread.start()
try:
    status, body, original = request("GET")
    assert (status, body, original) == (200, b"initial", '"r1"')
    assert request("PUT", b"missing")[0] == 428
    assert request("PUT", b"weak", "W/" + original)[0] == 412
    assert request("PUT", b"malformed", "r1")[0] == 400
    assert request("GET")[1:] == (body, original)

    gate = Barrier(2)
    def save(text):
        gate.wait(timeout=5)
        return text, request("PUT", text, original)[0]

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(save, [b"draft-A", b"draft-B"]))
    assert sorted(code for _, code in results) == [204, 412]
    winner = next(text for text, code in results if code == 204)
    assert request("GET")[1:] == (winner, '"r2"')

    # Un If-Match con lista puede contener etiquetas débiles y fuertes.
    assert request("PUT", b"merged", 'W/"r2", "r2"')[0] == 204
    assert request("GET")[1:] == (b"merged", '"r3"')
    # El asterisco comprueba existencia, no la revisión.
    assert request("PUT", b"blind", "*")[0] == 204
    assert request("GET")[1:] == (b"blind", '"r4"')
    print("428 / weak 412 / malformed 400: OK")
    print("Simultaneous writes: 204 + 412; winning body preserved")
    print("Strong match in list: 204; wildcard on existing: 204")
finally:
    server.shutdown()
    server.server_close()
    thread.join()
```

Salida observada con Python 3.12.16:

```text
428 / weak 412 / malformed 400: OK
Simultaneous writes: 204 + 412; winning body preserved
Strong match in list: 204; wildcard on existing: 204
```

No se predetermina qué cliente gana: los hilos pueden ejecutarse en cualquier orden. Se verifica que uno recibe 204 y el otro 412, y que el cuerpo que permanece coincide con el ganador. También se comprueba que los intentos previos rechazados no habían cambiado la representación original.

La última llamada tiene una función específica: demuestra que una escritura con asterisco puede funcionar aunque el cliente no indique la revisión actual. El laboratorio siempre tiene un recurso existente, por lo que no prueba el caso de creación o desaparición de la representación.

La respuesta 204 del servidor incluye la etiqueta de la nueva representación porque se conservan los mismos bytes que recibió el PUT. No se debe generalizar a cualquier serialización de objetos: según [RFC 9110, sección 9.3.4](https://www.rfc-editor.org/rfc/rfc9110.html#section-9.3.4), un origen no puede enviar ese validador en una respuesta satisfactoria a PUT cuando transformó los datos de representación al almacenarlos. Una API que normalice el contenido puede obtener el nuevo ETag mediante una lectura posterior.

## La comparación separada de la escritura deja una carrera

Imagina que el servidor lee la revisión actual, comprueba que coincide y después inicia una operación independiente para modificar el documento. Puede pasar lo siguiente:

1. La petición A lee la revisión 17.
2. La petición B también lee la revisión 17.
3. Las dos comprueban que su If-Match es correcto.
4. A modifica la ficha.
5. B modifica la ficha con los datos que había preparado antes.

Aunque ambas peticiones hayan utilizado If-Match, el último paso puede destruir la actualización de A. El error es que la condición dejó de formar parte de la operación efectiva.

El mutex del laboratorio impide esa carrera dentro de un proceso. En producción puede haber varias instancias del servicio que comparten la persistencia. Un mutex local no coordina esas instancias, así que el equivalente debe vivir donde se confirma la escritura: una operación condicional atómica, una transacción que garantice el control de concurrencia o un mecanismo equivalente del almacenamiento.

La [guía de bloqueo optimista con PostgreSQL](/posts/postgresql-bloqueo-optimista-version-update/) explica cómo condicionar un UPDATE a la revisión esperada. HTTP y la persistencia resuelven partes diferentes del mismo flujo: If-Match transporta la condición del cliente y la operación en almacenamiento hace que la condición tenga efecto real.

También se deben considerar escrituras realizadas por canales diferentes, como importaciones automáticas o una operación de administración. Si modifican el recurso sin cambiar el validador de manera coherente, la aplicación vuelve a tener una falsa garantía. Un contador reiniciado por restaurar una copia o por recrear un recurso con el mismo identificador presenta otro riesgo; se debe evitar reutilizar etiquetas fuertes para representaciones con datos distintos.

## Cómo recuperar una edición después del 412

El frontend no debería limitarse a mostrar un error genérico y descartar el trabajo. Debe conservar tanto su borrador local como la versión a partir de la cual empezó la edición. La respuesta 412 no afirma que todo lo que hizo ese usuario sea incompatible; afirma que la condición de su petición no se cumple.

Para reconciliar campos es útil comparar tres representaciones:

- Base original: la que el editor recibió con su ETag inicial.
- Borrador: los cambios que el usuario todavía quiere guardar.
- Versión vigente: el contenido que se obtiene tras el rechazo.

Si otro usuario corrigió la descripción y el borrador local solo cambió el nombre, una interfaz puede proponer fusionar ambos valores. Si los dos modificaron el nombre de manera diferente, conviene mostrar ambas opciones y pedir una decisión explícita.

No es seguro volver a enviar el borrador completo con el ETag más reciente sin realizar esa reconciliación. Esa estrategia convierte deliberadamente una actualización detectada en una sobrescritura. Incluso después de reconciliar, la nueva petición debe incluir el validador correspondiente a la versión utilizada para la fusión: es posible que exista una tercera edición mientras se resuelve el conflicto.

Si se usa Fetch desde un frontend alojado en otro origen, una cuestión adicional es CORS. Un navegador puede impedir que el código de la aplicación lea ETag aunque lo vea en la pestaña de red, y la petición PUT con If-Match requiere una autorización adecuada del preflight. El servicio debe exponer ETag y permitir tanto el método como los encabezados realmente necesarios para los orígenes autorizados. La especificación [Fetch](https://fetch.spec.whatwg.org/#http-cors-protocol) describe este protocolo. Cambiar la política de orígenes no reemplaza la autorización de usuarios ni el control de versiones.

## Qué probar antes de activar escrituras condicionales

Una prueba de contrato útil no debería quedarse únicamente con el caso en el que la etiqueta coincide. Conviene ejecutar el flujo completo con dos clientes, repetir la disputa y observar tanto las respuestas como el estado persistido.

Además de los escenarios verificados en el laboratorio, para una aplicación real se recomienda comprobar:

- Que los distintos caminos de modificación actualicen el validador y que los validadores de versiones anteriores no autoricen cambios.
- Que una escritura en conflicto no publique eventos, consuma recursos de negocio o cree efectos secundarios como si hubiese sido confirmada.
- Que la respuesta posterior al conflicto permita recuperar un estado coherente sin perder el borrador.
- Que una lectura condicionada por caché no entregue silenciosamente una representación incompatible con la edición iniciada.
- Que se evalúe la autorización incluso si se envía un validador válido.

Esta última distinción permite separar dos formas de usar ETag. En la [guía de ETag y HTTP 304](/posts/http-etag-304-cache-revalidacion/) se utiliza una condición para evitar transferir nuevamente una representación sin cambios. En la edición concurrente se utiliza If-Match para decidir si se puede aplicar una operación sobre el estado vigente.

La diferencia es decisiva cuando se prueba el sistema: no basta comprobar que el encabezado está presente, que el cliente lo repite o que la API responde con el número de estado esperado. La garantía exige demostrar que una modificación construida sobre datos obsoletos no puede borrar otra actualización confirmada.
