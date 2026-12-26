Si un servidor MCP publica un manual mediante la URI `docs://catalog/A17`, ¿por qué no aparece en la lista de herramientas? No necesariamente hay un error: el servidor está ofreciendo un recurso, no una función invocable. El cliente debe descubrirlo mediante los métodos de recursos y solicitar su contenido por su identificador. Si solo consulta `tools/list`, deja fuera una parte del contrato.

En esta guía implementaremos las tres posibilidades en un servidor pequeño y comprobaremos qué devuelve cada método. El laboratorio se ejecutó el 26 de diciembre de 2026 con CPython 3.12.16 y el SDK Python MCP 1.29.0, en una conexión real por entrada y salida estándar. La sesión negoció la revisión del protocolo 2025-11-25, que es la base de las afirmaciones sobre los mensajes de este artículo. No intervino ningún modelo, servicio remoto, documento privado ni cliente comercial; por tanto, los resultados no prueban que una aplicación concreta muestre todos los recursos o que un modelo los utilice correctamente.

## El mapa del contrato: tres catálogos independientes

La [visión general de la revisión 2025-11-25](https://modelcontextprotocol.org/specification/2025-11-25/server) diferencia recursos, herramientas y prompts según su papel en la interacción. Conviene aterrizar esa distinción en la interfaz de nuestro servidor y no convertirla en una regla sobre el tipo de datos que devuelve una función.

| Necesidad | Primitiva elegida | Descubrimiento | Uso |
| --- | --- | --- | --- |
| Abrir un índice fijo | Resource | `resources/list` | `resources/read` con URI |
| Abrir un manual por identificador | Resource template | `resources/templates/list` | `resources/read` con URI concreta |
| Buscar coincidencias por término | Tool | `tools/list` | `tools/call` con nombre y argumentos |
| Guardar un favorito | Tool | `tools/list` | `tools/call` con nombre y argumentos |

En el segundo caso, la plantilla no es una lista de todos los manuales existentes. Describe la familia de identificadores que el servidor comprende. Para recuperar uno todavía hace falta un valor concreto. Tampoco es un prompt: no estamos definiendo instrucciones conversacionales, sino un patrón de dirección para solicitar datos.

Un recurso puede calcular su contenido cuando se lee. No tiene que ser un archivo estático; puede representar el estado actual de un catálogo o una versión determinada de un documento. Una herramienta, por su parte, puede ser de solo lectura. La elección de la primitiva depende del contrato de interacción, no de que la implementación Python contenga o no una llamada a una base de datos.

Los [conceptos de servidor de MCP](https://modelcontextprotocol.org/docs/2025-11-25/learn/server-concepts) distinguen el control de contexto por parte de la aplicación del descubrimiento y eventual ejecución de herramientas por parte del modelo. Eso no significa que exista una interfaz gráfica obligatoria para mostrar cada lista. Un cliente puede ofrecer un selector de documentos, adjuntar recursos mediante reglas configuradas o no implementar esa parte de la interacción. La posibilidad del protocolo y la funcionalidad concreta del producto son asuntos distintos.

## Un servidor con documentos, búsqueda y favoritos

Nuestro conjunto de datos contiene dos documentos inventados. El índice y la lista de favoritos tienen direcciones fijas. Ambos manuales pertenecen a la plantilla `docs://catalog/{doc_id}`. La búsqueda encuentra identificadores, pero no abre automáticamente los documentos; la operación de guardar sí modifica un conjunto en memoria.

Este diseño evita usar rutas arbitrarias del sistema de archivos para resolver los identificadores. Solo acepta claves de un diccionario cerrado. También permite observar un límite importante de la demostración: el estado de favoritos desaparece al terminar el proceso. No hay almacenamiento persistente ni concepto de usuario autenticado.

Para repetir el laboratorio crea un directorio vacío fuera de tus proyectos y utiliza un entorno virtual. La versión fijada corresponde a la ejecución aquí descrita; no representa una recomendación de actualizar o retroceder automáticamente un servidor que ya está en uso.

```bash
python -m venv .venv
source .venv/bin/activate
python -m pip install "mcp==1.29.0"
```

El siguiente archivo contiene el servidor completo. Se mantiene deliberadamente sencillo: los errores de documento inexistente no se convierten en documentos vacíos, y una búsqueda sin coincidencias puede devolver una lista vacía sin modificar los favoritos.


```python title="server.py"
from mcp.server.fastmcp import FastMCP
mcp = FastMCP("catalogo-demo")
DOCS = {"A17": "Manual de exportación", "B42": "Guía de importación"}
saved = set()

@mcp.resource("docs://catalog/index")
def index() -> str:
    return "\n".join(sorted(DOCS))

@mcp.resource("docs://catalog/{doc_id}")
def document(doc_id: str) -> str:
    if doc_id not in DOCS:
        raise ValueError("Documento no disponible")
    return DOCS[doc_id]

@mcp.tool()
def search(term: str) -> list[str]:
    return [k for k, v in DOCS.items() if term.casefold() in v.casefold()]

@mcp.tool()
def save_bookmark(doc_id: str) -> str:
    if doc_id not in DOCS:
        raise ValueError("Documento no disponible")
    saved.add(doc_id)
    return "guardado:" + doc_id

@mcp.resource("docs://catalog/bookmarks")
def bookmarks() -> str:
    return ",".join(sorted(saved))

if __name__ == "__main__":
    mcp.run(transport="stdio")
```

El decorador `resource` del [SDK Python en la versión utilizada](https://github.com/modelcontextprotocol/python-sdk/tree/v1.29.0) distingue una dirección fija de una plantilla en la que el parámetro se corresponde con el de la función. En este caso, `doc_id` no es una expresión que permita recorrer directorios ni una consulta SQL. Incluso si el cliente construye una dirección con un valor imprevisto, la función comprueba que pertenece al catálogo.

La URI `docs` no es una dirección web: se resuelve a través de la sesión MCP. Documenta su estabilidad para que un cambio de nombre del archivo no rompa referencias.

## Ejecutar los métodos desde un cliente real

El cliente siguiente arranca el servidor como subproceso, establece la sesión e inspecciona capacidades. Después enumera las tres superficies y efectúa operaciones en el orden que queremos comprobar. Se ejecuta desde el mismo directorio que contiene `server.py`, con el intérprete que tiene SDK instalado. No requiere una clave de API ni enviar datos a un proveedor de modelos.

```python title="client.py"
import asyncio
import sys
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client
from mcp.shared.exceptions import McpError
from pydantic import AnyUrl

async def main():
    params = StdioServerParameters(command=sys.executable, args=["server.py"])
    async with stdio_client(params) as (read, write):
        async with ClientSession(read, write) as session:
            hello = await session.initialize()
            print("protocol", hello.protocolVersion)
            resources = await session.list_resources()
            templates = await session.list_resource_templates()
            tools = await session.list_tools()
            assert hello.capabilities.resources is not None
            assert hello.capabilities.tools is not None
            assert {str(r.uri) for r in resources.resources} == {
                "docs://catalog/index", "docs://catalog/bookmarks"}
            assert [r.uriTemplate for r in templates.resourceTemplates] == [
                "docs://catalog/{doc_id}"]
            assert {t.name for t in tools.tools} == {"search", "save_bookmark"}
            async def read_text(uri):
                result = await session.read_resource(AnyUrl(uri))
                return result.contents[0].text
            assert await read_text("docs://catalog/index") == "A17\nB42"
            assert await read_text("docs://catalog/A17") == "Manual de exportación"
            assert await read_text("docs://catalog/B42") == "Guía de importación"
            assert await read_text("docs://catalog/bookmarks") == ""
            result = await session.call_tool("search", {"term": "exportación"})
            print("search", result)
            assert not result.isError
            assert result.structuredContent == {"result": ["A17"]}
            assert await read_text("docs://catalog/bookmarks") == ""
            result = await session.call_tool("save_bookmark", {"doc_id": "A17"})
            assert not result.isError
            assert await read_text("docs://catalog/bookmarks") == "A17"
            try:
                await read_text("docs://catalog/NOEXISTE")
            except McpError as error:
                print("unknown resource", error.error.code)
            else:
                raise AssertionError("Expected resource error")
            result = await session.call_tool("save_bookmark", {"doc_id": "NOEXISTE"})
            assert result.isError
            assert await read_text("docs://catalog/bookmarks") == "A17"
            print("all passed")
asyncio.run(main())
```

Ejecuta `python client.py`. Los registros de procesamiento que imprime el servidor permiten reconocer las solicitudes que llegan por el transporte. No imprimas mensajes de depuración arbitrarios a la salida estándar de un servidor stdio: es el canal que utiliza el protocolo. Emplea la salida de errores o el mecanismo de registro apropiado.

En la ejecución de referencia aparecieron estas líneas finales de diagnóstico, además de los registros del SDK:

```text
protocol 2025-11-25
unknown resource 0
all passed
```

El resultado de búsqueda contenía `structuredContent={'result': ['A17']}` y no era un error. También se observó una advertencia de definición incompleta del campo `lifespan` emitida por la dependencia de configuración instalada; no impidió inicializar la sesión ni completar las comprobaciones. No se investigó el origen de esa advertencia ni se afirma haberla resuelto.

## Qué demostraron los resultados

El cliente hizo dieciséis aserciones explícitas, más la comprobación de que solicitar un documento inexistente lanzaba una excepción. Todas pasaron. La secuencia tiene más valor que una captura estática del inspector porque contrasta el estado del servidor antes y después de cada operación.

| Comprobación | Resultado observado |
| --- | --- |
| Capacidades tras inicializar | Recursos y herramientas anunciados |
| Listado de recursos | Índice y favoritos, dos URIs fijas |
| Listado de plantillas | `docs://catalog/{doc_id}` |
| Listado de herramientas | `search` y `save_bookmark` |
| Consultar índice | A17 y B42 |
| Leer las dos URIs concretas | Cada documento recuperado |
| Buscar exportación | Identificador A17, favoritos aún vacíos |
| Guardar A17 | Favoritos pasan a contener A17 |
| Leer URI inexistente | Excepción MCP (código observado: 0) |
| Intentar guardar NOEXISTE | Resultado de herramienta marcado como error; favoritos siguen siendo A17 |

Que el patrón de documentos no apareciera dentro de los dos recursos fijos es justamente el comportamiento que queríamos distinguir. No debemos interpretar esa ausencia como un fallo del decorador ni duplicar todos los manuales en el listado fijo para compensarla. La aplicación tiene un método específico para descubrir plantillas y el mismo método de lectura para ambas clases de recurso, según la [especificación de recursos](https://modelcontextprotocol.org/specification/2025-11-25/server/resources).

La otra diferencia observable es el tratamiento de los errores. En el laboratorio, la lectura desconocida se manifestó como una excepción de sesión y la operación de guardar fallida devolvió `isError`. No conviertas el código numérico observado en una constante universal para todos los SDK o servidores: lo que se verificó fue el comportamiento de esta versión con esta excepción. Un consumidor debe tener en cuenta tanto errores del protocolo como errores comunicados en los resultados de las herramientas. Para los resultados de acciones, merece la pena revisar por separado el [contrato outputSchema y structuredContent](/posts/mcp-outputschema-structuredcontent-errores/).

## Cómo construir una URI a partir de una plantilla

La plantilla no es una dirección que se pueda leer literalmente. Solicitar `docs://catalog/{doc_id}` no equivale a elegir un documento. El consumidor debe proporcionar un valor válido y construir la dirección de acuerdo con la sintaxis de plantillas. La referencia normativa para esta expansión es el [RFC 6570](https://www.rfc-editor.org/rfc/rfc6570).

En el catálogo de ejemplo podemos concatenar el identificador porque está controlado: únicamente A17 y B42 forman parte del caso. Para una colección de identificadores arbitrarios hay que tener en cuenta los caracteres reservados, delimitadores, codificación y operadores admitidos en la plantilla. Sustituir llaves con una llamada genérica a `replace` no implementa por sí solo las reglas del estándar. Si el paquete que utilizas no admite toda la sintaxis necesaria, restringe el contrato o selecciona explícitamente una implementación compatible.

Una URI estable permite almacenar una referencia al documento sin repetir todo el contenido. No garantiza que su contenido permanezca idéntico. Si el asistente necesita demostrar qué versión leyó, introduce una versión explícita o un identificador inmutable y registra la procedencia junto al texto utilizado. Esto conecta con el problema de [validar citas y procedencia en un RAG](/posts/rag-validar-citas-procedencia/), aunque aquí solo comprobamos transporte y selección, no calidad de recuperación ni citas generadas por un modelo.

## Decidir entre un recurso y una herramienta de lectura

Imagina ahora que el catálogo incorpora miles de guías. Es tentador exponer un recurso `docs://catalog/all` que devuelva cada documento completo. Sería fácil de implementar, pero la selección de contexto quedaría delegada a una descarga que podría resultar innecesariamente grande. Y si los documentos cambian, un cliente que haya conservado ese contenido no sabrá necesariamente cuándo debe volver a leerlo.

Una búsqueda como herramienta permite resolver preguntas abiertas mediante parámetros con significado: término, idioma, categoría o límite. Su salida puede describir candidatos y devolver referencias. Una plantilla de recursos ofrece una dirección natural para abrir cada candidato, de modo que la aplicación conserva el control sobre cuáles consume y cuántos bytes incorpora después. Este enfoque tampoco implica que tener un recurso reduzca automáticamente los tokens: la aplicación aún necesita controlar la cantidad de texto aportada al modelo.

Hay casos en que una herramienta de lectura es la única opción práctica, por ejemplo, cuando el cliente previsto no implementa recursos. En ese escenario se puede crear una función acotada que reciba el identificador del documento y devuelva su contenido. La desventaja es que se pierde la operación nativa de descubrimiento o selección de recursos en esa ruta de interacción. Si se ofrecen ambas superficies, resulta preferible compartir una función de consulta y una política de acceso en vez de mantener dos copias de cada documento.

Tampoco conviertas una operación de escritura en un recurso dinámico solo porque es posible ejecutar código dentro de su función de lectura. Un cliente podría volver a solicitar el mismo contenido para mostrarlo, comprobarlo o actualizar su contexto. Si leer una URI guarda un favorito o crea una reserva, la aplicación tendrá dificultades para anticipar el efecto de una segunda lectura. El protocolo no elimina la necesidad de diseñar lecturas sin efectos de negocio inesperados.

Las herramientas tienen su propio contrato de entrada, salida y anotaciones definido por la [especificación de herramientas](https://modelcontextprotocol.org/specification/2025-11-25/server/tools). Una descripción o una anotación de solo lectura es una señal para el consumidor, no una barrera de seguridad. El servidor sigue siendo responsable de comprobar permisos antes de ejecutar una acción.

## Diagnóstico cuando los recursos no aparecen

El orden de inspección evita arreglar la parte equivocada del sistema. Primero confirma que la sesión está inicializada y que el servidor anunció la capacidad correspondiente. Ya analizamos los problemas de negociación y capacidades en la [guía sobre initialize](/posts/mcp-initialize-version-capabilities/). Después separa los síntomas:

- Si el recurso fijo aparece y la plantilla no, comprueba también el listado de plantillas. Un cliente que solo llama al primer listado no ha inspeccionado todo el contrato.
- Si la plantilla existe y no se puede leer una URI, comprueba el patrón, los parámetros, la expansión y la existencia del registro. Prueba un valor conocido antes de investigar problemas del transporte.
- Si el cliente de prueba obtiene el contenido y la interfaz no lo muestra, comprueba las funciones admitidas por esa interfaz. El cliente de prueba demuestra que el servidor responde, no que todos los consumidores incorporen esa respuesta al contexto.
- Si un listado parece incompleto cuando crece el catálogo, examina las continuaciones de cada respuesta según la revisión negociada. No supongas que una sola página representa el inventario completo. El laboratorio de [paginación con nextCursor](/posts/mcp-paginacion-tools-list-nextcursor/) desarrolla este problema en el listado de herramientas.

La prueba de hoy no cubrió paginación, recursos binarios, cambios de catálogo, suscripciones, transporte HTTP ni sesiones simultáneas. Cada función adicional necesita pruebas propias y sus expectativas deben basarse en la revisión de protocolo que realmente se utiliza.

## Antes de mover el ejemplo a producción

En el catálogo sintético todos los documentos están permitidos y las operaciones ocurren en una sesión local. Para datos reales no basta con esconder una dirección de la lista: el servidor debe autorizar cada solicitud de lectura directa, incluida la de una plantilla. Si publicar un documento o cambiar un favorito pertenece a otra cuenta, la protección debe depender de la identidad de la sesión y del registro solicitado, no de una afirmación que el modelo haya escrito en el argumento.

El contenido recuperado también puede incluir datos hostiles. Trátalo como información de la fuente: que un manual leído a través de MCP contenga una frase que ordena guardar o eliminar algo no equivale a una autorización del usuario. Para diseñar esa separación, véase la [guía de inyección de prompt indirecta y herramientas](/posts/inyeccion-prompt-indirecta-autorizacion-herramientas/).

Una prueba de integración útil para el siguiente paso consiste en crear dos identidades sintéticas con catálogos distintos. Verifica que la aplicación lista exclusivamente sus documentos, que la lectura directa de una URI ajena no devuelve contenido y que las acciones no modifican el estado de la otra identidad. Añade comprobaciones de tamaño máximo y errores de cancelación si los documentos se calculan bajo demanda. Es una propuesta de ampliación, no una prueba realizada en este laboratorio.

Al elegir una primitiva, pregunta primero quién debe seleccionar el contexto, qué dirección identifica el dato y si la operación produce efectos. Un recurso fijo sirve para información con una identidad conocida; una plantilla evita enumerar todas las instancias; una herramienta representa la operación con argumentos y resultados propios. Mantener esa distinción facilita depurar tanto el servidor como los clientes, sin confundir haber recuperado un documento con haber ejecutado una acción.
