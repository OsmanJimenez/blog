Un agente conectado a un servidor MCP debería poder consultar el inventario completo de herramientas autorizadas. Sin embargo, si el cliente solicita una sola vez `tools/list`, puede quedarse con las primeras dos herramientas de un catálogo mucho mayor. El modelo no sabe que hay otra página y termina explicando que no existe una herramienta que el servidor sí puso a disposición.

**La solución no es incrementar arbitrariamente el tamaño de la página, sino recorrer `nextCursor` hasta que la respuesta indique el final.** El cursor lo emite el servidor. El consumidor no necesita interpretarlo, ni pedir que represente un número de página. Si la segunda consulta falla, tampoco debería presentar lo que recibió en la primera como un inventario confirmado y completo.

El 24 de diciembre de 2026 probamos un recolector de páginas con CPython 3.12.16 y un servidor simulado en memoria. Catorce comprobaciones verificaron el recorrido, la terminación, los cursores repetidos, los fallos intermedios y los conflictos de identidad. Se utilizó el formato de resultados de la revisión 2025-11-25 del protocolo. No se conectó un servidor MCP real, no se negoció una sesión y no se ejecutó un modelo de lenguaje: el experimento aísla la lógica de inventario.

## Diferenciar el inventario de las llamadas que ejecutan acciones

El intercambio `tools/list` describe operaciones disponibles. Cada herramienta puede incluir un nombre, una descripción y un esquema de entrada. La ejecución de una operación pertenece a otra solicitud, `tools/call`. Confundir los dos niveles conduce a errores de diagnóstico: que un cliente no encuentre un nombre en su inventario parcial no significa que el servidor haya rechazado una ejecución.

La distinción es especialmente útil para un agente local que conecta varias bibliotecas de trabajo. Un servidor puede ofrecer búsqueda textual, lectura de notas, consultas sobre etiquetas y exportación. Si las primeras dos herramientas entran en la página inicial y las demás aparecen en las siguientes, los resultados dependen del cliente encargado de reunir las definiciones, antes de que participe la inteligencia artificial.

En el caso de un catálogo de documentos, `resources/list` enumera referencias a recursos. El cliente no tiene que abrir el contenido de cada recurso solamente para descubrirlo. El método de lectura se invoca después de seleccionar un recurso pertinente. Contar referencias y contar contenido incorporado al contexto del modelo son operaciones distintas, con costes distintos.

La [especificación de paginación 2025-11-25](https://modelcontextprotocol.io/specification/2025-11-25/server/utilities/pagination) también contempla las listas de plantillas de recursos y de prompts. Las cuatro operaciones comparten el mecanismo de recorrido, pero la identidad de los elementos no es necesariamente la misma. Una herramienta se identifica por su nombre en el servidor; un recurso concreto utiliza su URI. El código de agregación debe respetar el tipo de colección.

## Cómo leer una página sin conocer la siguiente

En la revisión que usamos para el laboratorio, una respuesta de inventario puede incluir el campo `nextCursor` al lado de la colección de resultados. La primera petición no necesita un cursor anterior. Cuando el servidor incluye un token de continuación, la siguiente petición incorpora ese token en los parámetros. El tamaño de cada bloque lo decide el servidor.

Imaginemos el resultado de tres llamadas sucesivas:

| Petición | Herramientas | Continuación |
| --- | --- | --- |
| Inicial | search, read | X+9/= |
| cursor X+9/= | Ninguna | Cadena vacía |
| cursor cadena vacía | read, export | Campo ausente |

Estos registros inventados fuerzan tres situaciones que podrían perderse en una prueba demasiado cómoda: una página sin elementos todavía señala una continuación, un token tiene caracteres especiales y otro es una cadena vacía. El cliente de este ejemplo conserva ambas cadenas literalmente y reconoce la ausencia del campo como condición de terminación. La prueba no pretende demostrar que todos los servidores aceptan cadenas vacías ni recomendar que las emitan.

No conviene detenerse cuando `len(tools) < pageSize`: ni siquiera se conoce ese tamaño de manera universal. Tampoco se debería aplicar una condición como `if not nextCursor` en una implementación que decide explícitamente admitir cualquier cadena, incluida la vacía. Es preferible separar la presencia del campo de la validación de su valor.

Aunque un cursor parezca Base64 y pueda decodificarse, hacerlo acopla al consumidor a detalles privados que el servidor puede cambiar. En una integración HTTP o stdio, deja que la biblioteca de transporte serialice el objeto de solicitud a JSON. No construyas manualmente el mensaje concatenando el cursor dentro de una cadena de texto.

La revisión 2026-07-28 documenta igualmente [paginación mediante cursores](https://modelcontextprotocol.org/specification/2026-07-28/server/utilities/pagination) y añade ejemplos de metadatos y de resultados relativos a esa versión. No mezcles formatos de las revisiones: tu capa de transporte necesita implementar lo que corresponda a la versión negociada. El recolector que sigue recibe el contenido de un resultado ya extraído de la respuesta y presupone que es una respuesta completa de listado, no una respuesta intermedia de otra clase.

## Qué hacer con una respuesta incompleta

Un catálogo utilizado por un agente debería diferenciar tres estados: todavía no se ha consultado, se consultó con éxito y contiene una lista posiblemente vacía, o no se pudo completar la consulta. Una excepción no equivale a una lista vacía. Esa diferencia evita que un fallo de transporte parezca una decisión del servidor de dejar de ofrecer herramientas.

Para una aplicación que construye un índice antes de entregar definiciones al modelo, es razonable mantener un área temporal, recoger las páginas y reemplazar el catálogo visible solo cuando se haya llegado al final. Si una llamada intermedia falla, descarta la agregación temporal y registra que no conseguiste actualizar el catálogo.

No obstante, retener una versión anterior no significa que siga siendo segura para ejecutar operaciones. La autorización efectiva puede haber cambiado. El catálogo anterior sirve para diagnóstico o presentación con un estado de antigüedad; el despachador que efectúa llamadas debe comprobar permisos en el momento de la ejecución. Si ese control no puede confirmarse, no se debe habilitar una operación simplemente porque quedó guardada en memoria.

En una interfaz humana, una alternativa válida sería mostrar los resultados a medida que llegan para reducir la espera. La lista debe indicar que sigue cargando y ofrecer un estado explícito de fallo parcial. Que una persona pueda inspeccionar una página incompleta tiene valor; entregar ese mismo catálogo al sistema automatizado sin advertencias puede generar decisiones equivocadas.

No es necesario imponer una política idéntica a recursos y herramientas. Una lista de notas puede ser útil mientras termina de cargar, pero un agente que decide qué operaciones ejecutar necesita saber qué inventario ha recibido realmente. Si filtras herramientas por usuario o tarea, aplica el filtro a la colección correspondiente, no utilices que una página queda vacía después del filtrado como señal de final.

## Laboratorio: recolectar todas las páginas con límites

La implementación propuesta separa el recorrido del transporte. Una función `fetch` recibe los parámetros y devuelve el resultado de una llamada. En producción sería un adaptador que hace la solicitud al SDK, maneja errores y devuelve solamente el objeto de resultado correspondiente.

En el laboratorio, la función inyectada consulta una tabla de respuestas sintéticas. Así podemos verificar exactamente qué tokens recibe, obtener resultados deterministas y provocar un error en una página concreta. No hacen falta credenciales ni un modelo.

Guarda este archivo como `lab.py` y ejecútalo con `python lab.py`. No requiere paquetes adicionales.

```python title="lab.py"
def collect(fetch, key="tools", identity="name", limit=8):
    cursor = None
    seen, items = set(), {}
    for _ in range(limit):
        page = fetch({} if cursor is None else {"cursor": cursor})
        for item in page[key]:
            name = item[identity]
            if name in items and items[name] != item:
                raise ValueError("conflicting item")
            items[name] = item
        if "nextCursor" not in page:
            return list(items.values())
        cursor = page["nextCursor"]
        if not isinstance(cursor, str):
            raise ValueError("invalid cursor")
        if cursor in seen:
            raise ValueError("repeated cursor")
        seen.add(cursor)
    raise ValueError("page budget exceeded")

def tool(name):
    return {"name": name, "inputSchema": {"type": "object"}}

def fixture(pages):
    calls = []
    def fetch(params):
        cursor = params.get("cursor")
        calls.append(cursor)
        result = pages[cursor]
        if isinstance(result, Exception):
            raise result
        return result
    return fetch, calls

def fails(fetch, message, **options):
    try:
        collect(fetch, **options)
    except (ValueError, RuntimeError) as error:
        assert str(error) == message
    else:
        raise AssertionError("expected an error")

pages = {
    None: {"tools": [tool("search"), tool("read")], "nextCursor": "X+9/="},
    "X+9/=": {"tools": [], "nextCursor": ""},
    "": {"tools": [tool("read"), tool("export")]}
}
fetch, calls = fixture(pages)
assert [t["name"] for t in collect(fetch)] == ["search", "read", "export"]
assert calls == [None, "X+9/=", ""]
fetch, calls = fixture({None: {"tools": []}})
assert collect(fetch) == []
assert calls == [None]
fetch, calls = fixture({
    None: {"tools": [tool("search")], "nextCursor": "loop"},
    "loop": {"tools": [], "nextCursor": "loop"}
})
fails(fetch, "repeated cursor")
assert calls == [None, "loop"]
fetch, calls = fixture({
    None: {"tools": [tool("search")], "nextCursor": "late"},
    "late": RuntimeError("transport lost")
})
snapshot = [tool("old")]
try:
    snapshot = collect(fetch)
except RuntimeError:
    pass
assert snapshot == [tool("old")]
assert calls == [None, "late"]
fetch, calls = fixture(pages)
fails(fetch, "page budget exceeded", limit=2)
assert calls == [None, "X+9/="]
fetch, _ = fixture({None: {"tools": [], "nextCursor": 3}})
fails(fetch, "invalid cursor")
fetch, _ = fixture({
    None: {"tools": [tool("read")], "nextCursor": "changed"},
    "changed": {"tools": [{"name": "read", "inputSchema": {"type": "object", "required": ["id"]}}]}
})
fails(fetch, "conflicting item")
fetch, calls = fixture({
    None: {"resources": [{"uri": "memo://a"}], "nextCursor": "r"},
    "r": {"resources": [{"uri": "memo://b"}]}
})
assert [r["uri"] for r in collect(fetch, "resources", "uri")] == ["memo://a", "memo://b"]
assert calls == [None, "r"]
print("14 comprobaciones correctas")
```

La salida obtenida en el entorno aislado fue:

```text
14 comprobaciones correctas
```

La primera prueba junta tres páginas y devuelve los nombres search, read y export sin duplicar read, aunque esta última herramienta se repite con una definición idéntica. Que la segunda página no contenga resultados no afecta el recorrido porque anuncia otro cursor. También comprobamos el orden de las solicitudes para demostrar que se transmitieron los dos tokens sin alteración. Una colección vacía sin continuación solamente requiere una llamada.

El caso de repetición se detiene tras dos solicitudes, no después de agotar el presupuesto. Un token idéntico que vuelve a aparecer en el mismo recorrido indica que la implementación de este ejemplo no puede garantizar el progreso. Un límite independiente de páginas también evita recorrer indefinidamente una secuencia de tokens siempre distintos. Son controles locales elegidos para el cliente, no requisitos adicionales que estemos atribuyendo al protocolo.

La prueba del error de transporte muestra que el nuevo inventario nunca sustituye al anterior cuando falla la página siguiente. No se devuelven los elementos de la primera página como supuesto catálogo completo. La variante de conflicto, en la que cambia el esquema del mismo nombre entre dos páginas, también interrumpe el listado. Para recursos, el ejercicio confirma que el mismo recolector puede utilizar otra colección y otra identidad sin asumir que siempre se trata de herramientas.

La política de duplicación del ejemplo acepta objetos idénticos y rechaza los que difieren. Un producto puede necesitar otra política, por ejemplo reiniciar la consulta si cambia el conjunto de herramientas. Ignorar silenciosamente la diferencia de esquemas sería peligroso: el modelo podría recibir una definición de entrada y el despachador terminar utilizando otra. La prueba no valida la semántica de JSON Schema; simplemente compara los objetos de descripción.

## Límites que añadiría antes de integrar el recolector

El presupuesto de ocho páginas es deliberadamente pequeño y sirve para el laboratorio. No representa un límite recomendado por MCP ni está relacionado con la ventana de contexto de un modelo. Elige un límite según el tamaño máximo aceptado del inventario y los recursos de tu cliente. Si alcanzar el límite es frecuente, revisa la decisión de diseño antes de incrementarlo sin medida.

Una consulta con ocho páginas también podría quedar bloqueada en la primera si el transporte nunca responde. Implementa plazos para cada solicitud y para todo el recorrido, cancelación cuando se cierre la sesión y, en clientes asincrónicos, propagación del error hacia quien esperaba el inventario. Nuestro ejemplo síncrono no prueba esos mecanismos. Tampoco limita el tamaño de un objeto de herramienta o el número de elementos por página; esos son presupuestos adicionales útiles frente a catálogos excesivos.

Las métricas operativas podrían incluir duración de cada recorrido, cantidad de páginas, herramientas distintas recibidas y motivo de terminación. No registres el cursor literal en telemetría sin una razón: aunque el protocolo lo trate como opaco, el servidor podría haber incorporado identificadores internos. Un identificador de solicitud local y el ordinal de la página suelen bastar para correlacionar un problema.

Cuando un servidor contesta que el cursor no es válido, no intentes inventar otro. La revisión 2025-11-25 recomienda el error JSON-RPC -32602 para este caso. El consumidor debe diagnosticar el motivo o iniciar un nuevo recorrido desde la primera página, sujeto a un presupuesto de intentos. Repetir eternamente la misma petición no soluciona una colección que cambió y volvió obsoletos los tokens emitidos.

Una enumeración completa desde la perspectiva del recorrido tampoco demuestra que exista una instantánea consistente de todos los datos. Si el catálogo cambia mientras se recorren las páginas, podrías observar duplicaciones u omisiones según la implementación del servidor. Cuando sea indispensable una instantánea estable, conversa ese contrato con quien implementa el servidor. El control de cursores repetidos detecta un tipo de bucle, no todas las variaciones posibles del conjunto.

## Caché: no confundir catálogo anterior con sesión actual

En la revisión 2025-11-25, la [descripción de herramientas](https://modelcontextprotocol.io/specification/2025-11-25/server/tools) contempla la capacidad `listChanged`, que informa de si el servidor emite notificaciones sobre cambios en el conjunto. En ese contexto, una notificación debe motivar una actualización del inventario cuando la integración la admite. Si recibes una mientras todavía recoges páginas, una estrategia es invalidar el recorrido en curso y volver a iniciar, con un límite para evitar reinicios constantes.

Si tu aplicación conserva un catálogo, vincúlalo a la conexión y a la identidad autorizada. Dos usuarios del mismo servidor podrían obtener listas distintas. Un consumidor con conexiones hacia varios servidores debe mantener separado cada recorrido, incluso si dos herramientas tienen el mismo nombre y los cursores de ambos coinciden. Las claves de identidad globales deberían incluir una referencia al servidor, además del nombre local.

No reanudes una sesión nueva a partir del último cursor que guardaste de una sesión anterior. Empieza por el inventario inicial y utiliza los tokens que esa conexión devuelva. De manera similar, no mezcles la lista de recursos con la de herramientas porque ambas contienen un campo de continuación: cada token corresponde a un recorrido concreto.

La [documentación de paginación del OpenAI Agents SDK](https://openai.github.io/openai-agents-python/mcp/) describe que sus clases MCP locales recorren automáticamente las páginas de herramientas y prompts, mientras permiten recorrer recursos de forma explícita. Conviene revisar la versión realmente instalada en tu proyecto, en lugar de envolver mecánicamente todos los métodos de listado con otro bucle. Esta es una señal cualitativa de que el problema se aborda en clientes reales, no una medición de cuántos desarrolladores buscan esta solución.

## Elegir una estrategia según el consumidor

| Necesidad | Estrategia | Coste |
| --- | --- | --- |
| Agente que necesita un inventario completo antes de decidir | Agregación temporal y publicación al terminar | Más espera inicial |
| Interfaz de exploración de un catálogo grande | Carga progresiva con indicador de incompletitud | Gestionar selección y errores intermedios |
| Inventario repetido en una sesión controlada | Caché validada y actualización por cambios | Invalidación y permisos |
| Muchos servidores con catálogos independientes | Agregación por servidor y espacio de nombres | Resolución explícita de colisiones |

Para verificar una integración concreta, crearía un servidor de pruebas con dos páginas de herramientas, reservando para la segunda una herramienta que el cliente deba identificar mediante una consulta específica. Después comprobaría en los registros si la solicitud siguiente lleva exactamente el cursor emitido. Esta prueba de integración todavía no está ejecutada en el laboratorio de este artículo.

Si las dos páginas aparecen en el resultado del SDK y la herramienta no llega al modelo, investigaría el filtro, el límite de contexto o la conversión de definiciones que realiza el host. Si solamente aparece la primera página, revisaría antes el contrato de la función de listado y el manejo de los errores. Finalmente, si la herramienta llega al modelo pero su ejecución falla, el diagnóstico ya corresponde a la autorización o a la propia llamada, no al recorrido del catálogo.

La señal que importa no es únicamente cuántas definiciones ha descubierto tu agente. Es si puede distinguir una enumeración terminada de una que quedó a medias, y si sabe que descubrir una operación no le autoriza por sí solo a ejecutarla.
