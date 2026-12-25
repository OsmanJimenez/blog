Si un servidor MCP contesta al mensaje de inicialización, pero el agente sigue sin mostrar herramientas, todavía no tienes evidencia suficiente para concluir que la conexión funciona. Puede haber respondido con una revisión del protocolo incompatible, puede ofrecer solamente recursos o puede estar esperando el mensaje que completa la inicialización. Además, desde la revisión 2026-07-28 existe una modalidad que ya no depende de ese intercambio inicial.

Esta guía propone un diagnóstico que separa tres preguntas: ¿qué generación del protocolo está utilizando cada componente?, ¿qué revisión acepta el cliente? y ¿qué capacidades ofrece el servidor? Con ellas puedes localizar el fallo antes de tocar prompts, permisos o definiciones de herramientas.

En el laboratorio ejecutamos el SDK de Python `mcp==1.23.1`, utilizando su cliente real y un proceso servidor sintético por entrada y salida estándar. Observamos cuatro conversaciones: revisión coincidente, alternativa antigua aceptable, inicialización sin herramientas e incompatibilidad. No intervenimos un servidor de terceros ni invocamos un modelo. Las recomendaciones acerca de la generación moderna proceden de su especificación; no son resultados de ese laboratorio.

## Primero: distinguir versión de biblioteca y versión del protocolo

Un paquete puede tener una versión como 1.23.1, mientras que el intercambio de mensajes declara una revisión con formato de fecha. Son dos identificadores de cosas diferentes. El primero permite reproducir el software instalado; el segundo identifica las reglas que las dos implementaciones esperan de la comunicación.

Si un mensaje de error menciona una revisión de julio de 2026, actualizar otro paquete que tenga una numeración mayor no garantiza interoperabilidad. Comprueba qué revisiones soporta esa versión exacta de la biblioteca y qué comportamiento activa con cada transporte. En soluciones que cargan servidores mediante comandos, revisa además cuál ejecutable se utiliza realmente: dos entornos virtuales pueden tener versiones distintas aunque se abra el anfitrión desde el mismo escritorio.

La [especificación del ciclo de vida 2025-11-25](https://modelcontextprotocol.org/specification/2025-11-25/basic/lifecycle) y la [especificación de compatibilidad 2026-07-28](https://modelcontextprotocol.org/specification/2026-07-28/basic/versioning) describen generaciones diferentes. Esa distinción evita aplicar una receta de inicialización heredada a un servidor que implementa exclusivamente la revisión moderna.

| Dato | Qué identifica |
| --- | --- |
| Versión del SDK | Código instalado del cliente o servidor |
| Revisión MCP | Contrato de intercambio |
| Transporte | Medio que lleva los mensajes |
| Capacidades | Funciones soportadas por cada extremo |
| Identidad autorizada | Acceso efectivo para una operación |

Estos datos se complementan, no se sustituyen. Que dos extremos implementen una misma revisión no significa que el cliente pueda ejecutar cada operación publicada por el servidor.

## El intercambio clásico, mensaje a mensaje

En el protocolo hasta 2025-11-25, el cliente inicia la conversación mediante `initialize`. Propone una revisión que implementa, indica sus capacidades y se identifica. Un mensaje mínimo para reproducir el problema, sin capacidades opcionales, tiene esta forma:

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "initialize",
  "params": {
    "protocolVersion": "2025-11-25",
    "capabilities": {},
    "clientInfo": {
      "name": "catalogo-demo",
      "version": "0.1"
    }
  }
}
```

La versión solicitada debe ser una que el cliente sepa interpretar. El servidor que la admite debe devolverla; si no la admite, devuelve otra revisión que implemente, preferiblemente la más reciente que conozca. No se decide mediante una comparación lexicográfica de fechas ni eligiendo una revisión intermedia inventada.

Una respuesta sintética que selecciona una versión anterior puede ser perfectamente válida:

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "result": {
    "protocolVersion": "2025-06-18",
    "capabilities": { "tools": {} },
    "serverInfo": {
      "name": "catalogo-local",
      "version": "0.2"
    }
  }
}
```

Correlaciona el identificador de solicitud y respuesta. Luego comprueba que la versión devuelta pertenezca al conjunto de revisiones implementadas por el cliente. Si no pertenece, no sigas enviando mensajes como si se hubiera negociado la versión inicial. La solución corresponde a la compatibilidad del software, no al contenido de un prompt.

Si el resultado es aceptable, el cliente completa la inicialización:

```json
{
  "jsonrpc": "2.0",
  "method": "notifications/initialized"
}
```

Observa que este mensaje no incluye un identificador de petición. No debería existir una espera de respuesta JSON-RPC para esa notificación. Si un cliente de bajo nivel utiliza su función de solicitud convencional y espera una respuesta, podría quedar bloqueado precisamente cuando el servidor ya está listo.

La especificación establece restricciones sobre los mensajes que se intercambian durante esta fase: antes de la respuesta de inicialización, el cliente normalmente solo debería enviar pings; antes de recibir la notificación final, el servidor normalmente se limita a pings y registros. Por tanto, lanzar en paralelo el descubrimiento y la inicialización para disminuir el tiempo de arranque crea una carrera que conviene eliminar en un cliente clásico.

En HTTP también se debe transportar la revisión negociada en las solicitudes posteriores mediante la cabecera `MCP-Protocol-Version`. Si distribuyes la comunicación entre varias funciones internas, evita que cada una decida por separado qué revisión escribir en esa cabecera.

## Qué significa realmente un objeto de capacidades vacío

Un detalle que merece una prueba específica es la diferencia entre `capabilities: {}` y `capabilities: {"tools": {}}`. El primer resultado no anuncia soporte de herramientas; el segundo sí, aunque no enumere opciones adicionales.

Una interfaz de integración no debería interpretar el objeto de herramientas vacío como un valor falso y ocultarlo. En Python, una estructura de diccionario vacía no es verdadera en una condición booleana. Si se trabaja con diccionarios recibidos directamente desde JSON, comprueba la presencia y el tipo de la propiedad; si se trabaja con los modelos tipados de un SDK, comprueba su representación documentada de ausencia.

Esta distinción es especialmente útil cuando se conectan varios servidores. Uno puede publicar recursos que describen documentos, otro plantillas de prompts y otro operaciones invocables. No fuerces el listado de herramientas a todos los servidores solamente porque son MCP.

El resultado de la inicialización tampoco contiene necesariamente el catálogo de cada función. Anunciar `tools` indica la posibilidad de solicitar su listado; anunciar además ciertas opciones, como cambios de lista, permite otras interacciones en la revisión que las define. La capacidad no implica que exista una herramienta concreta con un nombre determinado. El catálogo podría estar vacío o depender de los permisos efectivos.

El flujo para un cliente que necesita herramientas debería distinguir al menos estas decisiones:

- Si la versión no es compatible, termina la negociación y presenta un diagnóstico sobre revisiones.
- Si la versión es compatible pero el servidor no anuncia herramientas, presenta una integración sin esa función o usa las demás funciones disponibles.
- Si anuncia herramientas pero falla el listado, registra el error del listado en lugar de volver a negociar continuamente.
- Si el listado responde, examina qué operaciones existen y conserva sus condiciones de acceso. Todavía no presupongas que cada una puede ejecutarse.

Una vez superada esta fase, el inventario puede continuar por varias páginas. Esa etapa tiene sus propios errores de consistencia y cursores; es un problema posterior a la compatibilidad del protocolo.

## Laboratorio reproducible con el cliente real

El objetivo no es implementar un servidor MCP completo. Construiremos un doble de prueba con cuatro respuestas concretas, para observar qué hace una versión conocida de `ClientSession`. La aplicación utiliza el proceso hijo como transporte real y verifica la secuencia exacta de mensajes que recibe.

Crea un directorio nuevo, activa un entorno virtual e instala únicamente el SDK fijado. La prueba editorial se realizó con CPython 3.12.16 y MCP Python SDK 1.23.1 en Linux. No uses esta versión histórica como recomendación de actualización para producción.

```bash
python -m venv .venv
source .venv/bin/activate
python -m pip install mcp==1.23.1
```

Guarda el siguiente archivo como `server.py`. El servidor escribe sus observaciones en un archivo separado para no mezclar mensajes de diagnóstico con JSON en la salida estándar. El estado interno estricto es una elección del doble de prueba.

```python title="server.py"
import json, sys
from pathlib import Path

version, mode, trace = sys.argv[1:]
state = "new"
with Path(trace).open("w", encoding="utf-8") as log:
    for line in sys.stdin:
        request = json.loads(line)
        method = request["method"]
        print(method, file=log, flush=True)
        if method == "initialize":
            assert state == "new"
            print(request["params"]["protocolVersion"], file=log, flush=True)
            state = "pending"
            result = {
                "protocolVersion": version,
                "capabilities": {"tools": {}} if mode == "tools" else {},
                "serverInfo": {"name": "fixture", "version": "0.1"},
            }
        elif method == "notifications/initialized":
            assert state == "pending"
            state = "ready"
            continue
        elif method == "tools/list":
            assert state == "ready" and mode == "tools"
            result = {"tools": [{"name": "read_demo",
                                 "inputSchema": {"type": "object"}}]}
        else:
            raise ValueError(method)
        print(json.dumps({"jsonrpc": "2.0", "id": request["id"],
                          "result": result}), flush=True)
```

Ahora guarda el cliente. Cada caso inicia un proceso nuevo para aislar su estado; no conserva catálogos ni reutiliza la negociación anterior. Incluimos un plazo de lectura para evitar que una respuesta ausente convierta el experimento en una espera indefinida.

```python title="client.py"
import asyncio, sys
from datetime import timedelta
from pathlib import Path
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

async def case(version, mode, expect_error=False):
    trace = Path("trace.txt").resolve()
    params = StdioServerParameters(
        command=sys.executable, args=["server.py", version, mode, str(trace)]
    )
    async with stdio_client(params) as (read, write):
        async with ClientSession(read, write,
                   read_timeout_seconds=timedelta(seconds=3)) as session:
            assert session.get_server_capabilities() is None
            try:
                info = await session.initialize()
            except RuntimeError as exc:
                assert expect_error
                assert version in str(exc)
                outcome = "rejected"
            else:
                assert not expect_error
                assert info.protocolVersion == version
                caps = session.get_server_capabilities()
                assert caps is not None
                if caps.tools is not None:
                    listing = await session.list_tools()
                    assert [tool.name for tool in listing.tools] == ["read_demo"]
                    outcome = "listed"
                else:
                    outcome = "no tools"
    actual = trace.read_text().splitlines()
    expected = ["initialize", "2025-11-25"]
    if not expect_error:
        expected.append("notifications/initialized")
        if mode == "tools":
            expected.append("tools/list")
    assert actual == expected, (actual, expected)
    print(version, mode, outcome, actual)

async def main():
    await case("2025-11-25", "tools")
    await case("2025-06-18", "tools")
    await case("2025-11-25", "empty")
    await case("2026-07-28", "tools", expect_error=True)

asyncio.run(main())
```

Ejecuta `python client.py` desde el directorio que contiene ambos archivos. El código comprueba la coincidencia de versiones, la presencia de capacidades, el resultado del listado y la traza real. La respuesta incompatible debe causar el error esperado, no cualquier excepción genérica que casualmente interrumpa el procedimiento.

### Resultados observados

| Revisión devuelta | Capacidades | Resultado | Mensajes recibidos |
| --- | --- | --- | --- |
| 2025-11-25 | tools | Herramienta encontrada | Inicialización, notificación, listado |
| 2025-06-18 | tools | Herramienta encontrada | Inicialización, notificación, listado |
| 2025-11-25 | Vacías | Sin listado por decisión del consumidor | Inicialización, notificación |
| 2026-07-28 | tools | Excepción de versión | Solo inicialización |

En los cuatro casos el SDK propuso 2025-11-25. Los cuatro escenarios terminaron con las aserciones correctas. El segundo muestra que el SDK de prueba puede aceptar una revisión distinta de la propuesta sin volver a enviar la petición de inicialización. El tercero muestra que el código consumidor puede saltarse el listado cuando faltan capacidades aunque la conexión esté correctamente inicializada. El cuarto confirma que el SDK detectó una revisión ajena a su conjunto de soporte antes de enviar la notificación.

La [implementación fijada de ClientSession](https://github.com/modelcontextprotocol/python-sdk/blob/v1.23.1/src/mcp/client/session.py) permite entender ese orden: examina la revisión de la respuesta, conserva las capacidades y envía la notificación solo después de validar la revisión.

El doble de prueba no implementa validación completa del protocolo, no representa un servidor moderno, no cubre HTTP y no intenta ejecutar herramientas reales. En particular, la respuesta con la fecha de 2026 es deliberadamente incompatible con el cliente y con el intercambio clásico empleado. No demuestra cómo respondería un servidor exclusivamente moderno a ese primer mensaje. Tampoco verifica autenticación, reconexión, concurrencia, seguridad ni rendimiento.

## La revisión moderna modifica el diagnóstico

En 2026-07-28, la revisión viaja en los metadatos de cada solicitud. En lugar de establecer una negociación obligatoria al principio, el servidor examina individualmente cada petición. Puede responder a `server/discover` para dar a conocer revisiones admitidas, capacidades e identidad, sin que el cliente tenga que ejecutar el intercambio clásico.

La [especificación de versionado y compatibilidad](https://modelcontextprotocol.org/specification/2026-07-28/basic/versioning) define un error de revisión incompatible, código -32022, con la lista de revisiones que admite el servidor. En ausencia de una revisión común, el cliente debe hacer visible la incompatibilidad; si existe una en común, puede ajustar el intento según las reglas de esa generación.

Pero un servidor antiguo podría ni siquiera reconocer `server/discover`. Para un cliente que implementa ambas generaciones, el mecanismo de detección depende del transporte. En stdio se utiliza el sondeo y se interpreta su respuesta; en Streamable HTTP se examina la primera solicitud moderna y, cuando procede, el contenido del error de protocolo para elegir el camino antiguo. Una respuesta moderna que rechaza una revisión identifica un servidor moderno, no un motivo automáticamente válido para saltar al intercambio clásico.

No confundas un error de autenticación de un proxy con una prueba de que el servidor pertenece a otra generación. Antes de interpretar un fallo de transporte como incompatibilidad comprueba si alcanzaste el proceso correcto, si la identidad tiene autorización y si el formato de la respuesta corresponde a MCP.

La [documentación del SDK Python sobre versiones](https://py.sdk.modelcontextprotocol.io/es/protocol-versions/) describe un cliente moderno con un modo automático, uno heredado y otro fijado a una revisión moderna. Son opciones de esa generación del SDK, no parámetros de la clase `ClientSession` que ejecutamos anteriormente. Fijar una revisión evita la exploración inicial, pero tampoco descubre por sí solo la identidad y capacidades de un servidor. Si tu aplicación depende de ellas, deberás descubrirlas o gestionar explícitamente su renovación. Elegir una versión conocida no equivale a obtener un catálogo conocido.

## Qué estrategia conviene a tu integración

| Situación | Enfoque | Coste o límite |
| --- | --- | --- |
| Flota antigua controlada | Mantener revisión comprobada y pruebas clásicas | No alcanza servidores exclusivamente modernos |
| Clientes y servidores de ambas generaciones | Negociación automática con SDK compatible | Requiere pruebas de ambos caminos |
| Servidor moderno bajo tu control | Revisión moderna fijada con descubrimiento cuando haga falta | Tu aplicación debe verificar que no cambie la compatibilidad |
| Funcionalidades dependientes de sesiones antiguas | Mantener ruta heredada cuando ambos extremos la implementen | Necesitas planificar la transición funcional |

Una migración no debería limitarse a conseguir que desaparezca el error de inicialización. Si una integración utiliza solicitudes iniciadas por el servidor en pleno intercambio, comprueba cómo se expresan esas interacciones en la generación de destino; la documentación del SDK diferencia las solicitudes push heredadas de los recorridos modernos de varias solicitudes. La decisión puede afectar al diseño de la aplicación, no solo a sus versiones de dependencias.

## Lista de diagnóstico para un entorno real

Empieza por el transporte. Para stdio registra el ejecutable, la versión del SDK y el código de salida del proceso. No escribas mensajes de bienvenida o trazas arbitrarias en el canal donde esperas JSON-RPC. Para HTTP registra el método, el estado, la revisión enviada y el tipo de respuesta, sin guardar tokens, identificadores de clientes ni cuerpos con datos sensibles.

Continúa con el protocolo. Conserva un diagnóstico separado para la revisión solicitada y la recibida, la fase de inicialización y la presencia de capacidades. Si usas un servidor moderno, registra también qué camino de descubrimiento o detección eligió el SDK. En producción la traza completa suele ser innecesaria: una secuencia de eventos con identificadores locales y campos no sensibles permite detectar la mayoría de estos problemas.

Finalmente revisa el catálogo y la operación autorizada. Un agente podría tener una conexión válida y ocultar una herramienta por política, porque el usuario no tiene acceso o porque la representación elegida por el anfitrión no incluye esa herramienta. Si no separas estas hipótesis, puedes actualizar el SDK varias veces cuando el problema está en un filtro posterior.

La [guía de depuración de GitHub](https://docs.github.com/es/copilot/how-tos/copilot-sdk/troubleshooting/mcp-debugging) diferencia problemas de arranque, coincidencia de versiones y herramientas que no llegan al modelo. La revisión de resultados para consultas como «MCP initialize protocol version error» y su variante en español señala esas dudas concretas; es una señal cualitativa, no una estimación de volumen de búsqueda.

Antes de desplegar, prueba al menos un servidor sin capacidades de herramientas, otro con herramientas, una respuesta de revisión incompatible y, si mantienes ambos caminos, un extremo exclusivamente moderno y otro exclusivamente heredado. En las pruebas de migración compara también permisos efectivos y operaciones que siguen siendo necesarias para tu producto. El laboratorio anterior cubre las primeras tres clases bajo una implementación clásica, no esa matriz completa.

La salida útil del diagnóstico no es simplemente «MCP conectado». Es una revisión identificada, un camino de comunicación previsto, un conjunto de funciones verificadas y una política de acceso independiente. Si guardas esas distinciones, un fallo de versión deja de confundirse con errores de modelo o de configuración del catálogo.
