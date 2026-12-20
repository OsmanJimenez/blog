Un agente local devuelve un candidato para etiquetar un documento y el validador lo aprueba. Pero en el texto original había dos valores para `topic`: primero `ui`, después `api`. El diccionario que llega al validador solo tiene el segundo. No falló la expresión regular de un campo ni faltó una propiedad obligatoria: **el decodificador perdió información antes de que se ejecutaran las reglas**.

Para evitarlo en Python, valida las claves repetidas durante la lectura con `object_pairs_hook`, no sobre el diccionario resultante. Después conserva, como controles separados, la forma del objeto y las reglas del catálogo o del flujo. Un agente capaz de producir JSON estructurado puede ayudarte a reducir errores de formato; no sustituye una decisión explícita sobre qué acepta esa frontera.

**Prueba ejecutada:** se reprodujeron once respuestas sintéticas en CPython 3.12.16, sin modelo, red ni dependencias externas. Se comparó `json.loads` por defecto con una lectura que impone UTF-8, un límite de tamaño y claves únicas. Ambas rutas utilizaron exactamente el mismo validador del catálogo. En tres casos el decodificador habitual entregó un candidato aceptable pese a que el JSON original contenía dos claves equivalentes. La prueba verifica el consumidor, no estima con qué frecuencia falla un modelo.

## Por qué validar un diccionario no resuelve el problema

Supón que el clasificador propone esta respuesta. El contrato contiene un identificador de documento y una etiqueta, y ambas categorías están permitidas.

```json
{"item":"doc-7","label":{"topic":"ui","topic":"api"}}
```

En CPython, `json.loads` conserva el último valor para un nombre repetido. Al acabar la lectura, el resultado anterior es indistinguible del que produjo el texto `{"item":"doc-7","label":{"topic":"api"}}`. Serializar ese diccionario de nuevo no recupera `ui`; tampoco sirve contar las claves después del parseo. Si los dos originales llegan a la misma representación, ningún validador posterior puede decidir cuál de los dos recibió.

La [sección 4 del RFC 8259](https://www.rfc-editor.org/rfc/rfc8259.html#section-4) recomienda que los nombres de un objeto sean únicos y advierte que las implementaciones difieren cuando no lo son. No es lo mismo decir «todo decodificador debe rechazarlo» que declarar «este servicio no admite una salida ambigua». La segunda frase describe una política local medible. Que Python elija el último valor no demuestra que otro consumidor haga lo mismo.

También importa qué comparas. En el fichero de prueba, `to\u0070ic` se escribe con un escape JSON. Después de decodificar el nombre es `topic`, aunque visualmente el texto original presente dos escrituras distintas. La comparación correcta se hace con los nombres ya decodificados del mismo objeto. Una expresión regular aplicada al documento crudo se confunde con escapes, niveles de anidación y palabras que aparecen dentro de un valor de texto. Un conjunto global de claves tampoco vale: dos objetos distintos pueden tener legítimamente una propiedad llamada `topic`.

## Decide qué capa responde cada pregunta

| Capa | Pregunta | Ejemplo de rechazo |
| --- | --- | --- |
| Entrada y lectura | ¿Tenemos un documento acotado, UTF-8, interpretable sin claves repetidas? | `duplicate_key`, `invalid_utf8` |
| Forma | ¿El objeto tiene exactamente la estructura esperada? | `invalid_shape` porque falta `label` |
| Dominio | ¿La propuesta tiene sentido en el estado conocido? | `unknown_item` para un ID que no existe |

La separación no obliga a elegir tres bibliotecas. El ejemplo tiene dos funciones pequeñas para mostrar exactamente dónde ocurre el cambio. Un contrato real puede usar JSON Schema para la segunda capa y el catálogo vivo para la tercera. En el [modelo de datos de JSON Schema](https://json-schema.org/draft/2020-12/json-schema-core#section-4.2.1), un objeto se modela como un conjunto de propiedades que asocia cada nombre con un valor. Cuando un parser ya resolvió los duplicados, el esquema trabaja con ese resultado, no con el historial de pares de la cadena.

En un SDK, revisa de qué lado está tu frontera. Si recibes una cadena estructurada dentro de una respuesta exterior, la comprobación tiene que ir sobre la cadena interior. Si el SDK solo te entrega un objeto que ya procesó, inspeccionarlo puede servir para la forma y el dominio; no demuestra que su parser haya conservado datos necesarios para detectar repeticiones. Busca una interfaz documentada que entregue la salida textual o una garantía comprobable del lector. Si ninguna existe, describe esa limitación en lugar de marcar las tres capas como verificadas.

## Reproduce el cambio sin ejecutar un modelo

Guarda el siguiente código como `validar_salida.py` y ejecútalo con `python3 validar_salida.py`. El fixture contiene un catálogo inventado de dos documentos y dos etiquetas. Los bytes se generan en el propio archivo, incluidos los casos de UTF-8 inválido y JSON truncado. No se llama a un servicio y el script no modifica documentos. El presupuesto de 512 bytes es una cifra elegida para probar un límite en este ejemplo, no una recomendación general.

```python title="validar_salida.py"
import json

CATALOG = {"doc-7", "doc-8"}
TOPICS = {"api", "ui"}
BUDGET = 512


class Reject(ValueError):
    pass


def unique_pairs(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise Reject("duplicate_key")
        result[key] = value
    return result


def reject_constant(value):
    raise Reject("non_json_constant")


def strict_loads(raw):
    if len(raw) > BUDGET:
        raise Reject("too_large")
    try:
        return json.loads(
            raw.decode("utf-8"),
            object_pairs_hook=unique_pairs,
            parse_constant=reject_constant,
        )
    except UnicodeDecodeError:
        raise Reject("invalid_utf8") from None
    except json.JSONDecodeError:
        raise Reject("invalid_json") from None


def validate(candidate):
    if not isinstance(candidate, dict) or set(candidate) != {"item", "label"}:
        raise Reject("invalid_shape")
    item, label = candidate["item"], candidate["label"]
    if not isinstance(item, str) or not isinstance(label, dict):
        raise Reject("invalid_shape")
    if set(label) != {"topic"} or not isinstance(label["topic"], str):
        raise Reject("invalid_shape")
    if item not in CATALOG:
        raise Reject("unknown_item")
    if label["topic"] not in TOPICS:
        raise Reject("unknown_topic")


def evaluate(raw, parser):
    try:
        value = parser(raw)
        validate(value)
    except Reject as error:
        return str(error)
    except (UnicodeDecodeError, json.JSONDecodeError):
        return "parse_error_default"
    return "ok"


fixtures = [
    ("clean", b'{"item":"doc-7","label":{"topic":"api"}}', "ok", "ok"),
    ("duplicate_root",
     b'{"item":"doc-8","item":"doc-7","label":{"topic":"api"}}',
     "ok", "duplicate_key"),
    ("duplicate_nested",
     b'{"item":"doc-7","label":{"topic":"ui","topic":"api"}}',
     "ok", "duplicate_key"),
    ("duplicate_escape",
     br'{"item":"doc-7","label":{"topic":"ui","to\u0070ic":"api"}}',
     "ok", "duplicate_key"),
    ("non_json_token", b'{"item":"doc-7","label":{"topic":NaN}}',
     "invalid_shape", "non_json_constant"),
    ("unknown_item", b'{"item":"doc-9","label":{"topic":"api"}}',
     "unknown_item", "unknown_item"),
    ("unknown_topic", b'{"item":"doc-7","label":{"topic":"cloud"}}',
     "unknown_topic", "unknown_topic"),
    ("missing_label", b'{"item":"doc-7"}',
     "invalid_shape", "invalid_shape"),
    ("truncated", b'{"item":"doc-7","label":',
     "parse_error_default", "invalid_json"),
    ("oversized", b" " * BUDGET + b"{}",
     "invalid_shape", "too_large"),
    ("invalid_utf8", b'{"item":"doc-7","label":{"topic":"\xff"}}',
     "parse_error_default", "invalid_utf8"),
]
for name, raw, expected_default, expected_strict in fixtures:
    default_result = evaluate(raw, json.loads)
    strict_result = evaluate(raw, strict_loads)
    assert (default_result, strict_result) == (expected_default, expected_strict), name
    print(f"{name:19} {default_result:19} {strict_result}")
```

## Lectura de los resultados observados

| Entrada | Lector habitual + validador | Lector estricto + mismo validador |
| --- | --- | --- |
| Candidato limpio | `ok` | `ok` |
| Clave repetida en raíz | `ok` | `duplicate_key` |
| Clave repetida en `label` | `ok` | `duplicate_key` |
| Clave repetida con un escape | `ok` | `duplicate_key` |
| `NaN` sin comillas en `topic` | `invalid_shape` | `non_json_constant` |
| Documento inexistente | `unknown_item` | `unknown_item` |
| Tema no permitido | `unknown_topic` | `unknown_topic` |
| Sin objeto `label` | `invalid_shape` | `invalid_shape` |
| Documento incompleto | `parse_error_default` | `invalid_json` |
| Entrada mayor de 512 bytes | `invalid_shape` | `too_large` |
| Texto con UTF-8 incorrecto | `parse_error_default` | `invalid_utf8` |

Hay dos controles positivos diferentes en esta tabla. El primero es que la ruta estricta no rechaza un candidato limpio. El segundo es que los casos **ajenos a la lectura** conservan su resultado: el documento desconocido no se convierte en un error de formato y la etiqueta ausente no se confunde con una colisión. Eso permite cambiar la frontera sin diluir diagnósticos que la aplicación ya usa.

En los tres duplicados, el valor que queda en el diccionario es conocido y la forma es correcta. Por eso el control con `json.loads` dice `ok` y no evidencia por sí solo el problema. No significa que en una evaluación de modelo puedas contar toda respuesta rechazada como un error del mismo tipo. Aquí los casos están construidos de antemano para mostrar diferencias de comportamiento del sistema, no para medir precisión de extracción o para estimar una tasa de producción.

El caso `NaN` merece atención. La biblioteca acepta ese nombre como extensión por defecto; el esquema local lo rechaza más tarde porque esperaba texto. `parse_constant` cambia la razón de rechazo, no el número de candidatos aceptados en esa fila. No es un control universal para todos los posibles desbordamientos o reglas numéricas. Por ejemplo, un campo monetario exige una representación acordada y límites en su capa de dominio. En el laboratorio el campo solo acepta cadenas tomadas del catálogo de temas, así que no se enseña a reinterpretar válidamente un número.

## Por qué no reparar la salida automáticamente

Elegir el primer valor duplicado, elegir el último o mezclar ambos son políticas diferentes. Si el agente no tiene un contrato que explique cómo representar dos sugerencias, el consumidor no sabe cuál refleja la intención. Incluso descartar repeticiones de valor idéntico tiene un costo: convierte una respuesta fuera de contrato en una aceptada y complica descubrir regresiones en la generación. Para un flujo nuevo, rechazar el candidato suele dejar una señal más útil que repararlo a escondidas.

Sí hay entradas para las que un cambio de representación es razonable. Separar un envoltorio documentado, por ejemplo, no equivale a resolver una contradicción entre dos campos. Otra decisión posible es modelar varias opciones explícitamente con una lista de temas, documentar el orden y validar cardinalidad e identificadores. Es mejor solución si dos alternativas son una salida legítima, no una consecuencia del parser. Tiene un costo: hay que adaptar la interfaz que consume el resultado y decidir si devuelve ambas sugerencias o solicita una selección.

Si no puedes rechazar todo de inmediato por compatibilidad, empieza con una comparación en sombra para observar lo que descartaría la política nueva. Evita registrar el documento o los nombres de campos sin necesidad; el código del resultado, la versión de contrato y el tamaño suelen bastar para la investigación inicial. Si la validación estricta detecta un formato que el productor genera de manera legítima y documentada, decide qué cliente debe cambiar; no definas una reparación global para cualquier entrada parecida.

Un reintento con el agente también requiere una decisión aparte. Reintentar una sola vez con un error acotado puede tener sentido si la respuesta es regenerable, todavía no ocurrió ninguna acción y el contexto original sigue disponible. Si el ID no existe o faltan datos para seleccionar tema, reenviar la misma pregunta no soluciona la ambigüedad. El mejor resultado podría ser dejar el candidato pendiente de revisión. Un rechazo de formato no debe terminar como «se aplicó la etiqueta» solo porque un intento posterior recibió cualquier objeto.

## Cómo llevarlo a una frontera real

Empieza por medir el tamaño en bytes donde ingresan los datos, no únicamente después de haber acumulado toda la respuesta. El ejemplo comprueba un `bytes` ya disponible: eso impide arrancar el parser con una entrada que excede su presupuesto, pero no controla cuánto pudo descargar o generar el transporte. En streaming, completa primero la extracción del documento interior y respeta límites por respuesta e interrupciones del transporte; no tomes cada fragmento como un JSON independiente. La [guía de streaming NDJSON con Ollama](/posts/ollama-streaming-ndjson-textdecoder/) prueba esa otra frontera, sin resolver esta política de claves.

Fija además quién produce los datos y dónde se aplican. El ejemplo solo valida que exista un documento en un catálogo sintético; no prueba autorización sobre un recurso ni que el tema coincida con el significado del documento. En un sistema con varios catálogos, la comprobación debe usar el conjunto al que ese flujo realmente puede acceder. Para medir etiquetas acertadas hacen falta ejemplos con respuestas de referencia. La [guía de evaluación de extracción JSON con un LLM local](/posts/evaluar-extraccion-documentos-json-llm-local/) trata esa pregunta complementaria; un decodificador estricto no sustituye ese tipo de evaluación.

Al incorporar la prueba a CI, conserva los bytes del fixture sin volver a serializarlos como diccionario. Si primero cargas las muestras que quieres evaluar como objetos de configuración, descartarás las repeticiones por el camino. Además, guarda por separado las expectativas de las tres capas: si quitas el `object_pairs_hook`, al volver a ejecutar el fixture deberían fallar las tres aserciones de duplicados; si la regla del catálogo se elimina, el fallo debe aparecer en `unknown_item`, no en un genérico «respuesta inválida». Conviene probar por separado los volúmenes, la latencia, la integración del SDK, el cierre del stream y la autorización real: el script no toca ninguno de esos puntos.

Otro control útil es pactar la precedencia de los errores. En el ejemplo, el presupuesto corta antes del parseo y el validador de forma corre antes del catálogo. No hay promesa de devolver todos los problemas de un documento en una sola ejecución: en cuanto una capa no puede entregar una representación fiable, la evaluación se detiene. Mantener un resultado estable para cada fixture facilita distinguir si cambió la entrada, la biblioteca lectora o la regla de negocio. No hace falta mostrar esos diagnósticos literalmente a un lector; basta con conservarlos en la evaluación y mapearlos a mensajes apropiados para la interfaz.

Para diagnosticar una respuesta que «pasa el esquema pero cambió el valor», compara el texto recibido con el objeto final sin aplicar una normalización intermedia. Si ya no puedes obtener el texto, trata la detección de duplicados como no verificada. La duda útil no es si el JSON parece correcto en el log, sino qué información queda disponible justo antes de que tu aplicación acepte la propuesta.

## Fuentes y referencias

- [RFC 8259: objetos, nombres repetidos y números](https://www.rfc-editor.org/rfc/rfc8259.html)
- [Python 3.12: módulo json y cumplimiento del estándar](https://docs.python.org/3.12/library/json.html)
- [JSON Schema 2020-12: modelo de datos de instancias](https://json-schema.org/draft/2020-12/json-schema-core#section-4.2.1)
