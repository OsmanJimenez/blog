Un agente que recibe las mismas definiciones de herramientas, el mismo manual y las mismas reglas de negocio en cada consulta puede desperdiciar trabajo al cambiar un dato insignificante al principio del prompt. Introducir allí una marca de tiempo, reconstruir las herramientas en un orden distinto o reescribir una instrucción puede acortar drásticamente el prefijo que coincide con el de solicitudes anteriores.

El prompt caching trata de reutilizar el procesamiento del comienzo de la entrada, no de guardar una respuesta de inteligencia artificial para servirla de nuevo. Para aprovecharlo, identifica los segmentos estables, conserva su orden y coloca las variaciones donde el proveedor las renderice después del prefijo reutilizable.

En un laboratorio local con CPython 3.12.16 modelamos cuatro bloques de entrada y sus coincidencias. Cambiar únicamente la pregunta conservó tres bloques; alterar una marca temporal en las instrucciones dejó uno; invertir las herramientas produjo cero. Incluso con tres bloques idénticos, guardar únicamente el final de la entrada impidió recuperar aquel prefijo en nuestra caché simulada. El experimento comprueba la lógica de coincidencia y versionado, no el rendimiento, la facturación ni el comportamiento de una API comercial. No se llamó a ningún modelo.

## Qué guarda realmente una caché de prompt

En un sistema generativo, procesar una entrada larga y producir la respuesta son trabajos relacionados pero distintos. La [documentación de OpenAI sobre prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching) explica que se pueden conservar estados intermedios de atención, conocidos como estados clave-valor o KV, calculados a partir de un prefijo de entrada. Una solicitud posterior compatible puede reutilizarlos y procesar la información nueva sin volver a calcular todo el prefijo.

En un asistente de devoluciones, una persona pregunta por el plazo y otra por una excepción. El reglamento y las herramientas de lectura pueden permanecer iguales, pero la respuesta debe generarse a partir de la pregunta y los datos pertinentes a cada persona.

Tampoco significa que los tokens reutilizados hayan desaparecido del contexto del modelo. Siguen representando información disponible para el procesamiento de la solicitud y su contabilización depende de la API. No conviertas la longitud de la entrada ni los límites de uso en una estimación basada exclusivamente en tokens no reutilizados.

Esta diferencia permite elegir entre cuatro técnicas que suelen confundirse:

| Técnica | Qué intenta reutilizar | Qué puede cambiar |
| --- | --- | --- |
| Prompt caching | Trabajo previo realizado sobre un prefijo compatible | La pregunta posterior y la respuesta |
| Caché exacta de respuestas | Una respuesta ya calculada con una clave de solicitud | Nada que afecte a la validez de la respuesta |
| Caché semántica de respuestas | Una respuesta considerada equivalente por similitud | La formulación de la pregunta, con riesgo de equivalencias incorrectas |
| Compresión de contexto | Reduce o sustituye parte de la información enviada | La representación del contexto y, potencialmente, su significado |

Una caché de respuestas necesita tratar las versiones de datos, los permisos y los efectos de cada operación; si devuelve un resultado anterior sin consultar una fuente que cambió, puede contestar con información obsoleta. El prompt caching no proporciona por sí mismo esa capa. Tampoco corrige una herramienta que ejecuta operaciones repetidas por accidente, como las analizadas en la [guía de evaluación de reintentos y efectos duplicados](/posts/evaluar-reintentos-agentes-ia-efectos-duplicados/).

## Diseña el prefijo como un contrato versionado

Nuestro agente de soporte distingue cuatro componentes: herramientas, instrucciones, manual y pregunta. Las tres primeras partes permanecen estables durante una versión; los datos de la consulta varían.

Evita generar un único texto gigante con todas las variables interpoladas. Es fácil terminar con una cabecera distinta incluso cuando la tarea no utiliza esos datos. Una separación más útil es:

- Definiciones de herramientas: nombres, descripciones y esquemas configurados en un orden reproducible.
- Instrucciones estables: reglas del producto, alcance, formato de respuesta y requisitos de verificación.
- Referencias compartidas: documentos versionados que la identidad actual tiene permiso para consultar.
- Datos variables: pregunta, atributos de la operación, resultados de herramientas, documentos específicos y metadatos necesarios para esa consulta.

El orden de estas secciones representa una intención de diseño, no un formato universal. Cada proveedor y modelo transforma su solicitud antes de procesarla; cambiar la posición de propiedades en un JSON HTTP no garantiza cambiar el orden de los tokens renderizados. Algunas opciones del modelo también pueden convertirse en instrucciones que afectan a ese prefijo.

En un adaptador real, mantén una versión de plantilla, una versión de herramientas y una versión del conjunto de referencias. Incluye esas versiones en la observabilidad de tu aplicación, no necesariamente en el texto enviado al modelo. El identificador de la solicitud y la hora sirven al equipo de ingeniería aunque el modelo no tenga que conocerlos. Si los necesitas para inferir la respuesta, ubícalos en la parte dinámica del formato que soporte el proveedor.

Si una regla de seguridad cambia, actualízala sin demora. El diseño debe facilitar la regeneración del prefijo modificado, no incentivar que se sigan usando instrucciones desactualizadas para conservar coincidencias. La optimización de latencia queda subordinada a los permisos y requisitos vigentes.

## OpenAI, Anthropic y Gemini no usan un único contrato

Las tres APIs comparten el principio del prefijo, no sus condiciones de elegibilidad o contabilización. Las diferencias se verificaron en la documentación del 27 de diciembre de 2026, no mediante llamadas.

### OpenAI

La documentación actual describe coincidencias sobre el prefijo renderizado, que puede contener mensajes de desarrollador, definiciones de herramientas y la conversación. En familias compatibles existen mecanismos de selección explícita de puntos de caché, además de los implícitos. Consulta los mínimos aplicables al modelo y el comportamiento de los puntos de caché antes de asumir que dos prefijos iguales se reutilizarán.

Un detalle importante de la Responses API actual: para los modelos desde GPT-6.2, la guía indica que las instrucciones proporcionadas en el campo superior instructions se colocan después de input y no se reutilizan como parte del prefijo elegible. Las instrucciones duraderas deben incorporarse según la guía, como el mensaje de desarrollador inicial dentro de input. El campo instructions permite enviar instrucciones del turno, pero no es la ubicación correcta para una plantilla estable en esos modelos.

Los [diagnósticos de caché de OpenAI](https://developers.openai.com/api/docs/guides/prompt-caching/diagnostics) permiten comparar una respuesta con una anterior para identificar divergencias en modelos, herramientas, configuración o contenido. Están disponibles en los modelos compatibles indicados por la documentación; no sustituyen la medición de tokens realmente reutilizados.

### Anthropic

La [guía de prompt caching de Claude](https://platform.claude.com/docs/en/build-with-claude/prompt-caching) define el orden de herramientas, instrucciones de sistema y mensajes. El uso de cache_control permite marcar una frontera en bloques concretos para los modos compatibles. Para una plantilla fija con preguntas distintas, conviene ubicarla al terminar la parte fija y no en la pregunta de cada solicitud.

Además del contenido, la configuración de razonamiento, las modificaciones de herramientas y las transformaciones de historial pueden afectar la coincidencia según el modelo. Los [diagnósticos de Claude](https://platform.claude.com/docs/en/build-with-claude/cache-diagnostics) documentan cómo diferenciar cambios en datos anteriores de casos donde no había una entrada disponible, como después de expirar o cuando el prefijo es insuficiente.

### Google Gemini

La [guía de contexto en caché de Gemini](https://aistudio.google.com/docs/caching) distingue el mecanismo implícito y las formas explícitas disponibles en ciertos modelos y endpoints. Recomienda mantener los componentes reutilizables al principio y los datos volátiles al final. Para Gemini 4, la documentación actual describe el modo implícito; los objetos explícitos con duración configurable corresponden a modelos y endpoints anteriores compatibles.

La misma guía contiene detalles de la ventana de cola que debe recalcularse y condiciones específicas de Gemini 4. Por eso una entrada casi idéntica no implica que todos los tokens del prefijo anterior aparezcan como recuperados en la respuesta de uso. Tampoco garantiza una reducción concreta de consumo o latencia.

No codifiques estas diferencias dentro de una interfaz genérica que diga únicamente enableCache. El adaptador de cada proveedor debe declarar qué mecanismo soporta, dónde coloca las fronteras, qué configuración afecta la elegibilidad y cómo interpreta los datos de utilización.

## Laboratorio: una caché de prefijos por bloques

Podemos detectar problemas antes de conectar cualquier API. El siguiente script representa las partes de una solicitud como una secuencia ordenada. Serializa cada bloque con JSON compacto, ordena las claves de objetos en este codificador y conserva el orden de los arreglos. Aplica SHA-256 a la secuencia con longitudes explícitas para distinguir concatenaciones ambiguas.

Es una prueba del adaptador, no una caché KV de un modelo. Los bloques no equivalen a tokens; no simulamos mínimos, expiración, concurrencia ni almacenamiento distribuido. Separamos las entradas por espacio de trabajo, versión ficticia de modelo y política: es una condición local, no la clave de un proveedor.

Guarda el script como prefijos.py y ejecútalo con Python 3.12. Usa exclusivamente la biblioteca estándar.

```python title="prefijos.py"
from copy import deepcopy
from hashlib import sha256
import json

def encode(obj):
    return json.dumps(
        obj, ensure_ascii=False, sort_keys=True,
        separators=(",", ":"), allow_nan=False
    ).encode("utf-8")

def blocks(request):
    return tuple(encode(b) for b in request)

def common(a, b):
    n = 0
    for left, right in zip(a, b):
        if left != right:
            break
        n += 1
    return n

def prefix_key(sequence):
    h = sha256()
    for block in sequence:
        h.update(len(block).to_bytes(8, "big"))
        h.update(block)
    return h.hexdigest()

class PrefixCache:
    def __init__(self):
        self.entries = set()

    def write(self, scope, seq, boundaries):
        for n in boundaries:
            if not 1 <= n <= len(seq):
                raise ValueError("invalid boundary")
            self.entries.add((scope, n, prefix_key(seq[:n])))

    def read(self, scope, seq):
        for n in range(len(seq), 0, -1):
            if (scope, n, prefix_key(seq[:n])) in self.entries:
                return n
        return 0

scope = ("tenant-a", "model-v1", "policy-v1")
base = [
    {"tools": [
        {"name": "buscar", "schema": {"type": "object"}},
        {"name": "leer", "schema": {"type": "object"}},
    ]},
    {"role": "developer", "text": "Responde solo con evidencias."},
    {"role": "reference", "text": "Manual v1: plazo de 30 días."},
    {"role": "user", "text": "R1: 08:00. ¿Cuánto dura el plazo?"},
]

original = blocks(base)
cache = PrefixCache()
cache.write(scope, original, (1, 2, 3, 4))

question = deepcopy(base)
question[3]["text"] = "R2: 09:00. ¿Dónde está el manual?"

early = deepcopy(question)
early[1]["text"] = "08:05. Responde solo con evidencias."

manual = deepcopy(question)
manual[2]["text"] = "Manual v2: plazo de 15 días."

order = deepcopy(question)
order[0]["tools"].reverse()

space = deepcopy(question)
space[1]["text"] += " "

keys = deepcopy(question)
keys[1] = {"text": keys[1]["text"], "role": "developer"}

history = deepcopy(base)
history.append({"role": "assistant", "text": "30 días."})
history.append({"role": "user", "text": "¿Qué excepciones hay?"})

rows = [
    ("identical", base, scope, 4, 4),
    ("suffix", question, scope, 3, 3),
    ("early_timestamp", early, scope, 1, 1),
    ("changed_manual", manual, scope, 2, 2),
    ("tools_reordered", order, scope, 0, 0),
    ("text_space", space, scope, 1, 1),
    ("object_key_order", keys, scope, 3, 3),
    ("append_history", history, scope, 4, 4),
    ("changed_model", base, ("tenant-a","model-v2","policy-v1"), 4, 0),
    ("changed_tenant", base, ("tenant-b","model-v1","policy-v1"), 4, 0),
    ("changed_policy", base, ("tenant-a","model-v1","policy-v2"), 4, 0),
]
for name, candidate, candidate_scope, expect_common, expect_read in rows:
    seq = blocks(candidate)
    actual_common = common(original, seq)
    actual_read = cache.read(candidate_scope, seq)
    assert actual_common == expect_common
    assert actual_read == expect_read
    print(name, actual_common, actual_read)

full_only = PrefixCache()
full_only.write(scope, original, (4,))
assert common(original, blocks(question)) == 3
assert full_only.read(scope, blocks(question)) == 0

stable_end = PrefixCache()
stable_end.write(scope, original, (3,))
assert stable_end.read(scope, blocks(question)) == 3

print("suffix with full-only boundary:",
      full_only.read(scope, blocks(question)))
print("suffix with stable boundary:",
      stable_end.read(scope, blocks(question)))

assert prefix_key((b"ab", b"c")) != prefix_key((b"a", b"bc"))
print("passed")
```

Las funciones de [serialización JSON](https://docs.python.org/3.12/library/json.html) y [huellas SHA-256](https://docs.python.org/3.12/library/hashlib.html) son de Python. Usar sort_keys no convierte este método en una representación oficial de las entradas a modelos ni en una normalización universal de texto. Solo fija el criterio de esta prueba y permite contrastar las revisiones de un adaptador.

## Resultados obtenidos y su interpretación

CPython 3.12.16 superó las 26 comprobaciones. La caché conserva exclusivamente las cuatro fronteras de la solicitud original; las variantes se consultan sin guardarlas:

| Cambio respecto de la primera entrada | Prefijo común en bloques | Bloques reutilizables en el ejemplo |
| --- | ---: | ---: |
| Ninguno | 4 | 4 |
| Cambia la pregunta y su hora al final | 3 | 3 |
| Introduce una hora en el bloque de instrucciones | 1 | 1 |
| Cambia la versión y el texto del manual | 2 | 2 |
| Invierte las herramientas | 0 | 0 |
| Añade un espacio al final de las instrucciones | 1 | 1 |
| Invierte el orden de las claves del objeto de instrucciones, con pregunta nueva | 3 | 3 |
| Añade respuesta y pregunta a la historia | 4 | 4 |
| Cambia el identificador del modelo | 4 | 0 |
| Cambia el espacio de trabajo | 4 | 0 |
| Cambia la versión de política | 4 | 0 |

El cambio de orden de claves es relevante para este codificador porque las vuelve a ordenar. No implica que los proveedores ignoren siempre el orden de propiedades de las solicitudes, los esquemas o los argumentos de herramientas. El orden de las herramientas sí altera el arreglo. No es una hipótesis puramente académica: el [equipo de ingeniería de Codex](https://openai.com/es-419/index/unrolling-the-codex-agent-loop/) documentó el 23 de enero de 2026 fallos de caché causados por una enumeración no determinista de herramientas MCP.

Después comparamos dos políticas de escritura. Una guardó solo el prefijo de cuatro bloques, incluida la pregunta original. Ante la siguiente pregunta, la coincidencia de contenido fue de tres bloques, pero la lectura simulada recuperó cero porque no existía esa frontera. Otra política guardó el final del tercer bloque y recuperó tres.

Este último resultado no reproduce los algoritmos de búsqueda de cada API. Algunos proveedores buscan fronteras anteriores o manejan puntos implícitos. El resultado local demuestra algo más acotado: una coincidencia de contenido no es suficiente para afirmar que la entrada reutilizable existe allí donde el cliente la necesita.

## Diagnosticar una disminución de reutilización

Primero reproduce el problema con el mismo modelo, herramientas, versión de plantilla, documentos y parámetros. Modifica únicamente la pregunta. Compara las huellas locales para localizar el primer bloque distinto y revisa la métrica de entrada reutilizada que reporte la API, no la longitud del prompt enviada por HTTP.

Para medir llamadas reales, cuando decidas autorizarlas, conviene guardar los contadores de entrada, los tokens de lectura de caché y las escrituras cuando se informen. OpenAI expone usage.input_tokens_details.cached_tokens en Responses, con datos adicionales según el modelo. Claude separa cache_read_input_tokens, cache_creation_input_tokens e input_tokens; en el API Messages, la documentación indica que los tres juntos dan el total de entrada. La API Interactions de Gemini documenta usage.total_cached_tokens y usage.total_input_tokens, mientras otros endpoints pueden utilizar campos de metadatos diferentes.

Si resumes estos datos, divide el total de tokens leídos de caché entre el total de tokens de entrada de las solicitudes observadas dentro de una familia comparable. No promedies porcentajes de llamadas con entradas de tamaños muy distintos. Separa los modelos y modos de caché. Un porcentaje de coincidencia de prefijos locales, medido en bloques, no es una métrica de uso real.

Después mide la latencia hasta el primer contenido recibido y la duración completa del turno. Conserva por separado los tiempos de las herramientas. Tener muchos tokens de entrada reutilizados no elimina el tiempo de una consulta lenta, el de razonamiento o el de generación de salida. Si las comparaciones se hacen con tráfico concurrente o condiciones distintas, esa variación también puede influir.

Los fallos de coincidencia no siempre ameritan una corrección. Hay que cambiar una herramienta cuando su contrato cambia, actualizar un manual cuando se publica una revisión o compactar una conversación que se aproxima a un límite. Que estas decisiones obliguen a recalcular parte de la entrada puede ser necesario. Para evaluar si una compactación conserva las restricciones que realmente importan, consulta [cómo comprobar los requisitos críticos al comprimir un prompt](/posts/compresion-prompts-requisitos-criticos/).

## Privacidad, versiones y utilidades reales

Un prefijo no es un mecanismo de autorización. Un manual privado no debe incorporarse indiscriminadamente en todas las llamadas para maximizar el reuso. Usa el contexto adecuado a la identidad autenticada. Evalúa la política de retención de datos del proveedor y el modelo seleccionados; una opción de no guardar conversación no se debe interpretar automáticamente como ausencia de cualquier estado temporal. La [documentación de control de datos de OpenAI](https://developers.openai.com/api/docs/guides/your-data), por ejemplo, distingue retención de registros y estado de aplicación. Cada proveedor y configuración deben comprobarse por separado.

También evita registrar prompts, consultas o documentos completos en la telemetría únicamente para comparar si coinciden. Las huellas ayudan a detectar diferencias, pero pueden facilitar inferencias sobre textos conocidos si se publican o comparten fuera del ámbito autorizado. Restringe su acceso, usa identificadores de versión y minimiza los campos consignados.

Finalmente evalúa si el reuso aporta valor al objetivo del producto. Una entrada más corta, una consulta específica o un extracto relevante pueden ser preferibles a conservar una referencia enorme en todas las solicitudes. Si existen tarifas de lectura y creación de caché, tiempos de vida o cuotas distintas, mide el flujo en el proveedor que realmente usarás sin deducir ahorros a partir de este laboratorio. La evaluación de [coste por tarea resuelta](/posts/ia-evaluar-agentes-coste-exito-presupuesto/) aporta el criterio complementario: las optimizaciones solo importan si las tareas siguen resolviéndose correctamente.

El primer paso práctico es versionar las partes del prompt, separar las variaciones, fijar una serialización reproducible y elegir la frontera compatible. Así puedes saber por qué cambió el comienzo antes de investigar cuánto trabajo se reutilizó realmente.
