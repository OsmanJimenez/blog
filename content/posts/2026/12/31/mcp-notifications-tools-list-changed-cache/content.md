Un cliente MCP puede recibir `notifications/tools/list_changed`, consultar nuevamente el catálogo de herramientas y terminar mostrando una lista obsoleta. Basta con que una solicitud anterior siga en curso y termine después de la nueva. La actualización más reciente del caché no es necesariamente la que contiene información más reciente.

La solución comienza por interpretar el evento correctamente: no contiene la nueva lista, sino una señal de que la información anterior debe considerarse desactualizada. Al conciliar catálogos, conviene invalidar tanto los resultados almacenados como las consultas que comenzaron antes de la invalidación. Si se pierde el canal de notificaciones, también hace falta una estrategia explícita de recuperación.

Esta guía se basa en la revisión MCP 2026-07-28, identificada como vigente por la documentación oficial consultada el 31 de diciembre de 2026. Distingue el comportamiento anterior de 2025-11-25. En el laboratorio empleamos el bucle asíncrono real de Python 3.12.16 para reproducir carreras controladas entre consultas; no ejecutamos un servidor remoto, ni probamos un SDK o su transporte.

## Qué ocurre cuando cambia el inventario de herramientas

Supongamos un asistente local que dispone de dos herramientas para consultar documentos: `read_note` y `find_note`. El servidor se actualiza para reemplazar la segunda por una búsqueda con parámetros distintos. Una interfaz que cargó el catálogo una sola vez conserva la definición anterior; el modelo intenta utilizar una operación que ya no existe o construir argumentos que no corresponden a su contrato.

El descubrimiento de MCP dispone de dos mecanismos relacionados: la solicitud `tools/list`, que devuelve las herramientas disponibles para quien la ejecuta, y la notificación `notifications/tools/list_changed`, que indica cambios de inventario. La capacidad `tools.listChanged` permite conocer si el servidor proporciona esa clase de notificaciones.

Es importante distinguir tres conceptos que pueden confundirse:

| Estado | Qué expresa |
|---|---|
| Capacidad `listChanged` | Soporte del servidor para notificar cambios del inventario |
| Resultado de `tools/list` | Catálogo visible para el contexto de autorización de la solicitud |
| Decisión de ejecutar una herramienta | Permisos, intención, argumentos y políticas de seguridad de la operación concreta |

Descubrir una herramienta no autoriza a ejecutarla. Un evento de inventario tampoco amplía las facultades de un agente. El servidor necesita comprobar permisos en la operación y el cliente debe conservar sus propios controles, incluso después de refrescar definiciones.

La [especificación de herramientas de MCP 2026-07-28](https://modelcontextprotocol.org/specification/2026-07-28/server/tools) describe las capacidades, el listado y su aviso de cambio. La revisión moderna permite catálogos diferentes según la autorización de cada solicitud, pero no listados que dependan arbitrariamente de la conexión. Esta distinción importa cuando una aplicación usa varios usuarios o credenciales.

## Cómo se recibe el evento en cada revisión

En [MCP 2025-11-25](https://modelcontextprotocol.org/specification/2025-11-25/server/tools), la capacidad se anunciaba en el ciclo de inicialización; el evento formaba parte del mecanismo de notificaciones de esa revisión. No existía la petición moderna `subscriptions/listen`. Un cliente que todavía se comunica con esta versión debe usar las reglas correspondientes a su transporte y a su ciclo de vida.

En 2026-07-28, la revisión identificada como vigente en [Versioning](https://modelcontextprotocol.org/docs/2026-07-28/learn/versioning), cambia la forma de solicitar los eventos. La capacidad puede consultarse mediante `server/discover` y la suscripción se abre mediante una petición dedicada que pide expresamente recibir la clase de cambios deseada.

Un ejemplo JSON-RPC para solicitar los cambios del listado en la revisión moderna:

```json title="solicitud de suscripción"
{
  "jsonrpc": "2.0",
  "id": "listen-1",
  "method": "subscriptions/listen",
  "params": {
    "_meta": {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28",
      "io.modelcontextprotocol/clientCapabilities": {},
      "io.modelcontextprotocol/clientInfo": {
        "name": "local-catalog",
        "version": "1.0.0"
      }
    },
    "notifications": {
      "toolsListChanged": true
    }
  }
}
```

La solicitud pide abrir un flujo de larga duración; no es una consulta que deba devolver inmediatamente un catálogo completo. El primer mensaje de esa suscripción tiene que ser la confirmación `notifications/subscriptions/acknowledged`, que refleja qué filtros fueron aceptados. Si el filtro de herramientas no aparece en la confirmación, no debes interpretar que los cambios de herramientas se están vigilando.

Después puede recibirse una notificación de este estilo:

```json title="aviso de cambio"
{
  "jsonrpc": "2.0",
  "method": "notifications/tools/list_changed",
  "params": {
    "_meta": {
      "io.modelcontextprotocol/subscriptionId": "listen-1"
    }
  }
}
```

La [especificación de suscripciones](https://modelcontextprotocol.org/specification/2026-07-28/basic/patterns/subscriptions) define la correlación con el identificador de la solicitud de suscripción. Ese identificador no es una versión del inventario y no debe emplearse para decidir si una lista es más reciente que otra. La notificación no lleva identificador de una solicitud JSON-RPC propia: no se responde como si fuera una llamada ordinaria.

El aviso significa que conviene consultar `tools/list` otra vez. No puedes reconstruir el catálogo añadiendo o eliminando una herramienta concreta a partir del mensaje anterior, porque el mensaje no especifica cuál cambió ni proporciona sus nuevos esquemas.

Tampoco basta con cambiar el nombre de la petición en un cliente antiguo. El [registro de cambios de 2026-07-28](https://modelcontextprotocol.org/specification/2026-07-28/changelog) introduce cambios en descubrimiento, metadatos por solicitud y transportes. La guía de [versiones y capacidades en MCP](https://blog.osmanjimenez.dev/posts/mcp-initialize-version-capabilities/) explica cómo reconocer incompatibilidades entre revisiones. Si se trabaja con un SDK concreto, comprueba la revisión soportada por la versión realmente instalada.

## La caché tiene dos vías de invalidación

En la revisión moderna, los resultados completos de `tools/list` incorporan `ttlMs` y `cacheScope`. El primero indica durante cuánto tiempo puede tratarse la respuesta como vigente; el segundo determina si puede reutilizarse fuera del contexto de autorización original.

Según la [especificación de caché](https://modelcontextprotocol.org/specification/2026-07-28/server/utilities/caching), un TTL positivo no impide que la lista cambie antes de que venza. Cuando recibes el evento pertinente, el resultado se considera obsoleto aunque le quede tiempo. En condiciones normales, el cliente puede consultar la frescura cuando necesita usar el catálogo; no convierte el TTL en un intervalo obligatorio de sondeo.

Para un asistente conectado con varias cuentas, una implementación conservadora puede separar el almacenamiento por servidor, versión, contexto de autorización y método con sus parámetros. Si el servidor declara alcance privado, no reutilices la lista para quien presenta otra credencial. Si declara alcance público, el protocolo permite compartir esa respuesta, pero no implica que todas las llamadas estén permitidas a todos los usuarios.

También hay que contemplar el alcance de la invalidación. Si se cachea una página por cursor y el catálogo cambia, actualizar solamente la primera puede mezclar páginas producidas en momentos distintos. El cliente debe distinguir las páginas recuperadas de la publicación del catálogo completo. Cuando necesita un inventario reconciliado, reinicia la consulta desde el principio y publica atómicamente lo recopilado; aun así, el protocolo no garantiza consistencia entre páginas. Para detectar errores de paginación, cursores inválidos y ciclos, consulta la [guía práctica sobre nextCursor](https://blog.osmanjimenez.dev/posts/mcp-paginacion-tools-list-nextcursor/).

## La carrera que vuelve a insertar una lista anterior

La secuencia más problemática no exige que el servidor esté averiado:

1. El cliente comienza la consulta A.
2. Llega una señal de cambio antes de que A termine.
3. El cliente comienza la consulta B y esta devuelve el inventario actualizado.
4. A termina más tarde con los datos que había leído antes del cambio.
5. Si las dos consultas escriben libremente en el mismo caché, A reemplaza la lista nueva.

Incluso una implementación que elimina el caché cuando recibe la notificación es vulnerable si no invalida también la consulta A. Para impedirlo, cada intento puede capturar una generación de invalidación y un número de solicitud local. La generación cambia al recibir invalidaciones o detectar desconexiones; el número permite distinguir dos recargas iniciadas dentro de la misma generación.

La siguiente prueba reproduce las dos situaciones con tareas de `asyncio` y eventos de sincronización explícitos. La clase representa exclusivamente un catálogo de un contexto fijo. Cada consulta simulada devuelve una lista ya completa y su plazo absoluto según un reloj monotónico expresado en milisegundos.

```python title="catalog.py"
import asyncio

class Catalog:
    def __init__(self):
        self.generation = 0
        self.sequence = 0
        self.snapshot = None
        self.expires_at = 0

    def invalidate(self):
        self.generation += 1
        self.snapshot = None

    def begin(self):
        self.sequence += 1
        return self.generation, self.sequence

    def install(self, ticket, tools, expires_at):
        if ticket != (self.generation, self.sequence):
            return False
        self.snapshot = tuple(tools)
        self.expires_at = expires_at
        return True

    def read(self, now):
        if self.snapshot is None or now >= self.expires_at:
            return None
        return self.snapshot

    async def refresh(self, fetch):
        ticket = self.begin()
        tools, expires_at = await fetch()
        return self.install(ticket, tools, expires_at)


async def race(invalidate):
    catalog = Catalog()
    started = asyncio.Event()
    release = asyncio.Event()

    async def slow_fetch():
        started.set()
        await release.wait()
        return ["read_note", "find_note"], 5000

    async def fast_fetch():
        return ["read_note", "search_note"], 4000

    previous = asyncio.create_task(catalog.refresh(slow_fetch))
    await started.wait()

    if invalidate:
        catalog.invalidate()

    assert catalog.read(100) is None
    accepted = await catalog.refresh(fast_fetch)
    assert accepted
    assert catalog.read(100) == ("read_note", "search_note")

    release.set()
    assert not await previous
    assert catalog.read(100) == ("read_note", "search_note")
    assert catalog.read(3999) == ("read_note", "search_note")
    assert catalog.read(4000) is None
    print("Carrera resuelta:", "cambio" if invalidate else "solapamiento")

    # Pérdida del canal: volver a marcar todo como desactualizado.
    catalog.invalidate()
    assert catalog.read(101) is None

    async def empty_fetch():
        return [], 7000

    assert await catalog.refresh(empty_fetch)
    assert catalog.read(200) == ()
    assert catalog.read(7000) is None

    # Una respuesta con vigencia cero no permanece fresca.
    async def expired_fetch():
        return ["read_note"], 8000

    assert await catalog.refresh(expired_fetch)
    assert catalog.read(8000) is None
    print("Reconexión, lista vacía y expiración: correctas")


async def main():
    await race(True)
    await race(False)

asyncio.run(main())
```

Se ejecutó el bloque anterior con Python 3.12.16. Ambas carreras terminaron conservando la lista de la consulta nueva, y las comprobaciones de vencimiento, invalidación, catálogo vacío y respuesta inmediatamente obsoleta pasaron.

La diferencia entre `None` y una tupla vacía es deliberada. El primer estado representa un catálogo que no puede reutilizarse como vigente; el segundo identifica una consulta válida cuyo conjunto de herramientas no contiene elementos. Si ambos se representan como una lista vacía, puede parecer que el servidor retiró todas las operaciones mientras solo existe un fallo de sincronización.

El programa no implementa la comunicación JSON-RPC, el análisis de páginas ni sus señales reales. En una aplicación, el adaptador tendría que calcular los vencimientos tomando los tiempos locales de recepción de cada página y escoger para el inventario agregado una vigencia conservadora, por ejemplo la menor de esas fechas. También debe validar los esquemas y comprobar la identidad de servidor y autorización antes de instalar el resultado. Si llega una respuesta con TTL cero, puede utilizarse para la necesidad puntual que originó esa consulta, pero no debe presentarse como caché fresco en accesos posteriores.

## Cómo actuar después de una desconexión

Una suscripción aceptada no implica entrega garantizada. Si se interrumpe el transporte, pueden ocurrir cambios de inventario durante el intervalo que el cliente no observa. En la revisión moderna también desaparece del transporte Streamable HTTP el mecanismo de reentrega mediante identificadores de eventos SSE; no diseñes la recuperación suponiendo que cada aviso perdido volverá a llegar.

Una estrategia de reconciliación es invalidar las consultas pendientes, descartar metadatos de la suscripción anterior y abrir otra con las capacidades y autorizaciones pertinentes. Después de confirmar la suscripción nueva, inicia una consulta del inventario. De esta forma, el estado recuperado no depende de que el servidor repita una notificación antigua.

Si el servidor no ofrece suscripciones para herramientas, se puede consultar el catálogo al vencer su TTL o ante síntomas concretos que indiquen cambios. Si se decide sondear en segundo plano, usa límites y esperas crecientes con variaciones aleatorias, evitando que varios clientes ejecuten una misma recarga periódica en el mismo instante. Tampoco necesitas iniciar una consulta nueva por cada aviso recibido en una ráfaga: una recarga compartida y una marca de invalidación pendiente pueden conciliar la última generación conocida.

En el ejemplo de Python se adopta una política estricta que elimina el acceso al catálogo invalidado. En una interfaz de solo lectura puede ser admisible mostrar la lista anterior con una advertencia durante un error de red, según el contrato del producto. Eso no significa que se deban ejecutar operaciones utilizando esa lista. La frescura y la seguridad son propiedades distintas.

## Cuándo toca replantear la llamada al modelo

Las definiciones de herramientas que ya recibió un modelo no se actualizan automáticamente cuando cambia un caché local. Si había una generación en curso, su propuesta podría referirse al esquema anterior. El punto de control debe estar antes de la ejecución: comprobar disponibilidad y validar los argumentos bajo la definición vigente; si cambian alcance, significado o riesgo, reevaluar la autorización pertinente.

No traduzcas automáticamente una propuesta para una herramienta retirada en una llamada a otra de nombre parecido. Tampoco reintentes ciegamente una operación con efectos si se pierde su respuesta: podría haberse ejecutado antes de que el cliente detectara el fallo. La reconciliación del catálogo no permite determinar si esa acción terminó.

Al instrumentar el cliente, registra versión de protocolo, estado de la suscripción, razón de invalidación, generación local, número de consultas descartadas y duración de recuperación. No guardes tokens de acceso o parámetros sensibles. Esas señales permiten separar un servidor que nunca notificó, una conexión que se interrumpió y un cliente que sobrescribió su propio resultado actualizado.

El objetivo de una buena invalidación no es conseguir que cada cambio de inventario produzca exactamente una solicitud. Es mantener un catálogo suficientemente vigente para el uso autorizado, evitar que las respuestas atrasadas lo corrompan y disponer de un procedimiento observable para recuperarlo cuando se pierde la comunicación.
