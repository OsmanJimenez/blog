Una herramienta de un agente puede funcionar perfectamente con diez registros y fracasar con cien, aunque la estructura de su respuesta no haya cambiado. El problema aparece cuando devuelve archivos completos, resultados tabulares extensos o grandes bloques base64 al cliente. La solución no es cortar el JSON al llegar a cierta longitud: es definir un presupuesto de bytes para la respuesta serializada, devolver una representación parcial explícita y conservar una forma autorizada de recuperar el artefacto original.

En un laboratorio con Python 3.12.16, un informe sintético de 5.800 bytes produjo una respuesta JSON-RPC de 14.292 bytes al incluir todas sus líneas tanto en el resultado estructurado como en el texto de compatibilidad. Con un presupuesto de 4.096 bytes, la misma función devolvió 4.028 bytes, mostró 24 de las 100 líneas y conservó una URI de recuperación y la huella SHA-256 del original. Comprobamos la serialización, la integridad de la referencia, el rechazo por presupuesto inviable y la separación entre usuarios. No ejecutamos un cliente MCP real, un modelo de lenguaje ni un transporte HTTP: el experimento aísla el contrato que un adaptador de esas capas debería respetar.

## Por qué una respuesta válida puede ser demasiado grande

Imagina que un asistente busca dos causas frecuentes de incidencias, pero la consulta encuentra cien registros. No necesita recibir la exportación completa para empezar.

Aquí intervienen tres límites distintos:

- El volumen que el servidor puede leer, generar y mantener en memoria al procesar la consulta.
- El tamaño que el transporte y el cliente aceptan para una respuesta completa.
- La cantidad de contexto que el anfitrión decide presentar al modelo, medida con criterios que dependen del modelo y del cliente.

Ninguno sustituye al siguiente. Una carga que cabe en una conexión puede exceder el contexto disponible; un JSON que cabe en un mensaje puede haber requerido generar un archivo gigantesco; y un límite de tokens no protege por sí mismo el analizador de JSON. Como se explica en la [documentación del módulo json de Python](https://docs.python.org/3.12/library/json.html), limitar el tamaño antes de analizar datos no confiables ayuda a controlar el consumo de recursos del decodificador.

No todos los anfitriones fijan el mismo presupuesto. Por ejemplo, la [documentación de Google Cloud para apps de MCP en Gemini Enterprise](https://docs.cloud.google.com/gemini-enterprise/client/enterprise/admin/configure-mcp-apps?hl=es-419), actualizada el 23 de diciembre de 2026 según su pie de página, documenta un máximo de 8 MiB y 64 niveles de profundidad para respuestas de tools/call iniciadas por esas apps. También describe el error MCP_APP_RESULT_TOO_LARGE. Son condiciones de ese producto y de ese flujo, no límites universales del protocolo MCP ni de todos los servicios de Google.

Por eso la herramienta debe diseñarse con una política propia, generalmente más conservadora que los límites del anfitrión. Si recibes un error de tamaño sin que la consulta original haya fallado, volver a ejecutarla con los mismos argumentos no reduce la respuesta. Antes hay que cambiar la forma de recuperar el resultado.

## Tres tamaños que hay que medir por separado

El [RFC 8259](https://www.rfc-editor.org/rfc/rfc8259.html) establece UTF-8 como codificación de intercambio fuera de ecosistemas cerrados. Medir la longitud de una cadena en Python, JavaScript o Java no equivale a medir sus bytes UTF-8. Las letras acentuadas, los símbolos y los emojis cambian esa relación.

Además, la información no viaja sola: el resultado incorpora propiedades, delimitadores, identificadores y texto escapado. En JSON, una comilla dentro del contenido necesita una representación distinta de una comilla delimitadora. Serializar una representación textual de un JSON dentro de otro JSON introduce escapes adicionales.

La codificación base64 tiene su propio crecimiento. Según el [RFC 4648](https://www.rfc-editor.org/rfc/rfc4648), los grupos de tres bytes se representan mediante cuatro caracteres, con relleno cuando corresponde. Para la codificación estándar con relleno, un arreglo de N bytes necesita 4 × ceil(N / 3) caracteres base64 antes de añadir el envoltorio. Un archivo de 5.800 bytes se convierte en 7.736 caracteres base64; el mensaje completo será mayor.

Conviene registrar las tres cifras de manera independiente:

| Medición | Qué mide | Qué decisión permite |
| --- | --- | --- |
| Bytes del artefacto | El archivo original, sin codificar para JSON | Aplicar cuotas de generación y almacenamiento |
| Bytes del mensaje | El JSON-RPC serializado con UTF-8, incluyendo escapes, identificador y bloques | Comprobar el contrato de transporte |
| Contexto consumido | Lo que el anfitrión presenta al modelo, según su formato y tokenizador | Ajustar selección de evidencia o historial |

Un archivo pequeño puede requerir un manifiesto relativamente grande si repetimos la información en varias representaciones. Por el contrario, una respuesta con una referencia compacta puede evitar transferir casi todos los datos inicialmente. El ahorro depende de la estructura concreta y de si después el consumidor necesita recuperar todo el contenido.

## Decide qué se incorpora y qué queda recuperable

La [especificación de herramientas MCP del 25 de noviembre de 2025](https://modelcontextprotocol.org/specification/2025-11-25/server/tools) describe bloques de texto, recursos incrustados y enlaces a recursos, además de structuredContent. Un bloque resource incluye el contenido del recurso dentro de la propia respuesta; resource_link señala su URI sin incorporar los bytes originales del documento.

El [contrato de recursos de esa misma revisión](https://modelcontextprotocol.org/specification/2025-11-25/server/resources) describe lecturas mediante resources/read para recursos textuales y binarios, y admite URI propias. Un recurso devuelto mediante una herramienta no tiene por qué aparecer en el listado general.

En el caso del informe, la herramienta puede devolver un objeto con estos campos:

- uri: identifica la copia que salió de la consulta.
- sha256 y rawBytes: permiten verificar el archivo íntegro y su volumen.
- totalLines y shownLines: distinguen las líneas existentes de las que recibió el consumidor.
- truncated: indica de manera inequívoca que faltan datos.
- preview: conserva líneas completas, sin partir secuencias multibyte ni registros.

El código de la aplicación interpreta dichos campos antes de decidir si necesita obtener más información. Si el cliente entiende enlaces a recursos, puede mostrar una acción para abrir el archivo. Si dispone de capacidades de búsqueda o paginación específicas, puede pedir solo la sección de interés. Si no implementa ninguna de esas opciones, debería declarar que el resultado disponible es parcial, no mostrar como completa una muestra que solo contiene una parte de los datos.

Esto complementa la [distinción entre resources y tools](/posts/mcp-resources-tools-uri-templates/): aquí el recurso conserva un artefacto, y la herramienta comunica el resultado de una operación con un tamaño controlado.

## Laboratorio: limitar bytes sin producir JSON inválido

El script usa la biblioteca estándar de Python. Genera dos informes, construye respuestas con campos MCP y mide el JSON-RPC serializado en UTF-8. Los límites artificialmente pequeños hacen visible la diferencia.

La función bounded empieza por medir el manifiesto sin vista previa. Añade líneas completas, en orden, mientras el documento serializado quepa. Si ni siquiera cabe el manifiesto mínimo, devuelve una excepción de política al llamador en lugar de emitir JSON incompleto. La comparación base64 es otra forma de encapsular los mismos bytes; no simula la extracción de un PDF ni un formato de imagen.

El diccionario store emula el acceso a copias inmutables por usuario. Guarda el script y ejecútalo con Python 3.12.

```python title="presupuesto.py"
import json
import hashlib
import base64
from dataclasses import dataclass

def wire(obj):
    return json.dumps(
        obj, ensure_ascii=False, allow_nan=False,
        separators=(",", ":")
    ).encode("utf-8")

def rpc(result):
    return {"jsonrpc": "2.0", "id": 42, "result": result}

def document(n):
    return "".join(
        f'{i:03d} | acción «revisión» | área "A" | nota: café ☕\n'
        for i in range(1, n + 1)
    )

@dataclass(frozen=True)
class Artifact:
    owner: str
    raw: bytes

    @property
    def sha(self):
        return hashlib.sha256(self.raw).hexdigest()

    @property
    def uri(self):
        return f"report://sha256/{self.sha}"

def envelope(art, lines, shown):
    manifest = {
        "uri": art.uri,
        "sha256": art.sha,
        "rawBytes": len(art.raw),
        "totalLines": len(lines),
        "shownLines": shown,
        "truncated": shown < len(lines),
        "preview": lines[:shown],
    }
    return rpc({
        "structuredContent": manifest,
        "content": [
            {
                "type": "text",
                "text": wire(manifest).decode("utf-8"),
            },
            {
                "type": "resource_link",
                "name": "informe.txt",
                "uri": art.uri,
                "mimeType": "text/plain",
                "size": len(art.raw),
            },
        ],
        "isError": False,
    })

def bounded(art, cap):
    lines = art.raw.decode("utf-8").splitlines(keepends=True)
    best = wire(envelope(art, lines, 0))
    if len(best) > cap:
        raise ValueError("budget smaller than manifest")

    for shown in range(1, len(lines) + 1):
        candidate = wire(envelope(art, lines, shown))
        if len(candidate) > cap:
            break
        best = candidate
    return best

def resolve(store, principal, uri):
    return store[(principal, uri)].raw

small = Artifact("ana", document(2).encode("utf-8"))
big = Artifact("ana", document(100).encode("utf-8"))
store = {(a.owner, a.uri): a for a in (small, big)}

for label, a in [("small", small), ("big", big)]:
    lines = a.raw.decode().splitlines(keepends=True)
    full = wire(envelope(a, lines, len(lines)))
    embedded = wire(rpc({
        "content": [{
            "type": "resource",
            "resource": {
                "uri": a.uri,
                "mimeType": "application/octet-stream",
                "blob": base64.b64encode(a.raw).decode("ascii"),
            },
        }],
        "isError": False,
    }))
    print(label, "raw", len(a.raw), "full", len(full),
          "base64 envelope", len(embedded))

    for cap in (1024, 4096):
        data = bounded(a, cap)
        result = json.loads(data)["result"]
        m = result["structuredContent"]

        assert len(data) <= cap
        assert m == json.loads(result["content"][0]["text"])
        assert m["shownLines"] == len(m["preview"])
        assert m["preview"] == lines[:m["shownLines"]]
        assert m["truncated"] == (m["shownLines"] < len(lines))
        assert m["rawBytes"] == len(a.raw)
        recovered = resolve(store, "ana", m["uri"])
        assert m["sha256"] == hashlib.sha256(recovered).hexdigest()
        assert result["content"][1]["uri"] == m["uri"]
        assert result["content"][1]["size"] == len(a.raw)

        if m["truncated"]:
            next_line = wire(envelope(a, lines, m["shownLines"] + 1))
            assert len(next_line) > cap

        print("cap", cap, "actual", len(data),
              "shown", m["shownLines"], "truncated", m["truncated"])

assert big.uri == Artifact("ana", big.raw).uri
assert big.uri != Artifact("ana", big.raw + b"x").uri

try:
    resolve(store, "bob", big.uri)
except KeyError:
    print("other principal denied")
else:
    raise AssertionError("unexpected access")

try:
    bounded(big, 100)
except ValueError:
    print("impossible manifest rejected")
else:
    raise AssertionError("unexpected successful response")

raw = wire(envelope(big, big.raw.decode().splitlines(keepends=True), 100))
try:
    json.loads(raw[:1024])
except (json.JSONDecodeError, UnicodeDecodeError):
    print("raw byte cut fails JSON decode")
else:
    raise AssertionError("unexpected valid JSON")

print("passed")
```

La representación de compatibilidad repite el manifiesto deliberadamente porque el contrato MCP de esa revisión recomienda incluir una representación textual junto con la estructurada. En la implementación, ambos se construyen a partir del mismo objeto, no de dos consultas distintas. De esta manera, un cambio de límite afecta las dos vistas de forma coherente. Si quieres definir también outputSchema para el resultado exitoso, consulta la [guía de salida estructurada y validación MCP](/posts/mcp-outputschema-structuredcontent-errores/).

## Qué ocurrió al ejecutar el script

El informe pequeño contiene dos líneas, 100 caracteres Unicode y 116 bytes UTF-8. El informe grande contiene cien líneas, 5.000 caracteres y 5.800 bytes. Las siguientes mediciones fueron obtenidas al serializar respuestas en CPython 3.12.16 usando separadores compactos y sin convertir cada carácter no ASCII a secuencias de escape.

| Informe | Bytes originales | Manifiesto con todas las líneas | Recurso incrustado en base64 |
| --- | ---: | ---: | ---: |
| 2 líneas | 116 | 1.051 | 390 |
| 100 líneas | 5.800 | 14.292 | 7.970 |

El resultado de aplicar el presupuesto fue:

| Informe | Límite en bytes | Respuesta real | Líneas visibles | Vista parcial |
| --- | ---: | ---: | ---: | --- |
| 2 líneas | 1.024 | 914 | 1 de 2 | Sí |
| 2 líneas | 4.096 | 1.051 | 2 de 2 | No |
| 100 líneas | 1.024 | 921 | 1 de 100 | Sí |
| 100 líneas | 4.096 | 4.028 | 24 de 100 | Sí |

En las cuatro combinaciones las respuestas eran JSON válido, las dos representaciones mostraban el mismo manifiesto, las líneas aparecían completas y las referencias recuperaban la huella esperada bajo la identidad autorizada. En las tres respuestas parciales se comprobó además que incorporar la siguiente línea superaba el presupuesto. Un usuario distinto, Bob, no pudo recuperar el informe grande de Ana usando su URI; un límite de 100 bytes provocó una excepción y el corte directo de los primeros 1.024 bytes de la respuesta grande produjo un error de decodificación.

El ejemplo confirma 41 comprobaciones mediante assert y tres fallos esperados manejados por el script. Son resultados de datos inventados y del codificador especificado, no un benchmark de proveedores ni una evaluación de la calidad del razonamiento de un agente.

Incrustar las dos líneas en base64 resultó más compacto que el manifiesto duplicado: el coste fijo de la referencia y sus metadatos puede superar al contenido. Además, el transporte, las extensiones de metadatos y el SDK pueden añadir bytes. Introduce margen operativo y mide lo que efectivamente sale del adaptador.

## Dimensionar también la lectura posterior

Separar el archivo grande del resultado devuelve al cliente la capacidad de decidir, pero no resuelve por sí solo la recuperación. Si la segunda operación incorpora sin restricciones el mismo archivo que acabamos de separar, solo habremos movido el problema a otra llamada.

Una alternativa para texto es identificar tramos por número de registro y devolver páginas de registros completos. Un contrato de página propio puede incluir begin, end y nextCursor, pero estos campos deben pertenecer a la herramienta o recurso de la aplicación; no supongas que tools/call tiene la misma paginación estándar que tools/list. La [guía de paginación de herramientas MCP](/posts/mcp-paginacion-tools-list-nextcursor/) trata el listado, no la recuperación de ventanas de un informe particular.

Una segunda alternativa para binarios consiste en proporcionar un canal de descarga autorizado fuera del contexto del modelo y, por separado, una operación para extraer la información textual pertinente. Conviene que esa operación tenga límites de filas, páginas, duración y bytes. Puede devolver resultados de extracción junto a posiciones que permitan encontrar el contenido dentro del artefacto original. La descarga solo es adecuada si el cliente admite su manejo y la autorización permanece vigente; entregar una URL accesible a cualquiera no es una forma válida de resolver un problema de tamaño.

Identifica la versión original en cada lectura y evita mezclar versiones. Un identificador opaco de versión o una huella ayuda a detectar cambios. Comparar huellas comprueba consistencia de bytes, pero no acredita veracidad ni autorización. Para citar una conclusión derivada de un tramo específico, registra también su posición y versión, como en el [control de procedencia de citas de un RAG](/posts/rag-validar-citas-procedencia/).

## Riesgos que un límite de salida no corrige

La demo materializa un archivo pequeño en memoria y vuelve a serializar cada candidato. No conviene trasladar ese método sin cambios a un servicio que procesa millones de registros: la memoria ya se habría consumido antes de verificar la respuesta, y serializar todos los prefijos puede implicar trabajo cuadrático conforme crece el número de líneas. Para un servicio real, limita primero el resultado de la consulta, la generación y la cantidad de registros que se considerarán como candidatos. Lleva una estimación incremental de los bytes o busca el mayor prefijo compatible entre candidatos acotados y realiza una última medición exacta. La estimación puede equivocarse; el control final no debe ser opcional.

Tampoco aceptes una URI solicitada como si fuera una ruta de disco o un destino arbitrario de red. El resolver del ejemplo solo consulta una tabla indexada por identidad y URI. En producción, la identidad debe provenir de la sesión autenticada, no de un parámetro libre suministrado por el modelo. Comprueba permisos para leer la copia en cada solicitud, limita su vigencia y define cuotas de almacenamiento por usuario. Borra copias expiradas de acuerdo con la política del servicio.

Los datos obtenidos pueden incluir instrucciones que intenten influir en un agente. Un resultado parcial no transforma su texto en instrucciones confiables, y una anotación que sugiere prioridad tampoco concede permisos. Mantén la separación entre datos consultados y acciones autorizadas; la [guía sobre inyección indirecta y herramientas](/posts/inyeccion-prompt-indirecta-autorizacion-herramientas/) desarrolla ese límite desde la perspectiva del agente.

Finalmente, la vista parcial no es un muestreo estadístico representativo. En esta demo se conservan las primeras filas, por lo que una incidencia que aparezca al final podría quedar fuera. Si el usuario pide conclusiones globales, ofrece agregados calculados sobre el conjunto autorizado y explica qué se excluyó. Si pide buscar un registro, realiza una consulta por criterio en lugar de confiar en que el registro aparezca en el prefijo.

## Convertir el presupuesto en un criterio de aceptación

Antes de integrar la herramienta con un asistente real, configura una prueba con el SDK y el cliente concretos. Prueba informes vacíos, una sola línea demasiado larga, caracteres especiales y tamaños justo por debajo y por encima del límite; añade un caso donde el manifiesto mínimo exceda la configuración y exige un error pequeño y válido. Comprueba que el cliente puede recuperar exclusivamente las páginas solicitadas y que no concatena automáticamente todos los resultados dentro del contexto del modelo.

En producción, registra el tamaño original, el tamaño de la respuesta, la cantidad de registros visibles, el indicador de parcialidad y la versión del contrato. Mide también distribuciones de tamaño y fallos por presupuesto, sin registrar el texto sensible de los documentos. Así será posible saber si reducir el límite obliga a realizar más llamadas y si devolver agregados evita esas lecturas.

Una herramienta fiable no tiene que devolver la mayor cantidad posible de datos. Tiene que devolver suficiente información para la tarea, respetar un límite comprobable y conservar un camino seguro para obtener lo que falta. El criterio de éxito no es que el servidor consiga enviar un documento enorme, sino que el cliente pueda distinguir qué recibió, qué quedó pendiente y bajo qué condiciones puede recuperarlo.
