Si una operación concurrente falla, `asyncio.gather()` puede entregarte el error mientras sus otras tareas todavía están en marcha. **Usa `TaskGroup` cuando esas tareas deban vivir y terminar dentro de la misma operación.** Ante una excepción ordinaria no controlada de una tarea, el grupo solicita cancelar las hermanas y espera a que terminen antes de salir. No son dos maneras intercambiables de esperar una lista: deciden de manera distinta qué trabajo queda vivo cuando llega un error.

La comparación se ejecutó con Python 3.12.16 y dos tareas coordinadas por eventos. Con `gather()`, cuando la tarea principal recibió el error, la hermana seguía pendiente y pudo terminar normalmente. Con `TaskGroup`, la hermana recibió `CancelledError` y ejecutó su limpieza antes de salir del grupo. No usamos un servicio real, ni la prueba mide velocidad. Muestra un contrato observable sobre la vida de las tareas.

## Decide si una respuesta parcial tiene valor

Imagina una vista que agrega un catálogo y una recomendación. Si la recomendación falla, todavía puedes mostrar el catálogo con una advertencia: esa tarea tiene una degradación válida. En cambio, si una exportación necesita tanto el contenido como el orden de las secciones y uno no está disponible, la otra tarea quizá deba parar. Mantenerla trabajando de fondo significa que puede escribir archivos temporales o depender de un recurso que el padre ya cerró.

Elige a partir de una pregunta de producto: si la parte A falla, ¿el resultado de B sigue siendo útil, o ya no hay nadie que pueda consumirlo? Si B sigue siendo útil, captura el error esperado **dentro** de A y conviértelo en un resultado explícito. Puedes conservar el alcance de `TaskGroup` sin abandonar la degradación. Si todas las salidas son independientes y quieres presentar cada excepción como dato, `gather(..., return_exceptions=True)` puede resultar directo, siempre que el llamador clasifique cada resultado y no trate una excepción como una respuesta válida.

No confundas respuesta parcial con éxito total. Un tipo de resultado con `value` o `error` hace visible el caso en el ensamblador y en sus pruebas; esconderlo en `None` suele confundir «faltó un dato» con «falló el proveedor».

## Reproduce el orden sin depender de milisegundos

La tarea hermana se detiene en una compuerta. La que falla espera a que la hermana llegue allí. El orden causal es explícito, así que no necesitas escoger un retraso que unas veces falle en CI. El `finally` deja un evento para saber si la limpieza ocurrió y cuándo.

~~~python
import asyncio

async def trial(use_group):
    started = asyncio.Event()
    release = asyncio.Event()
    events = []

    async def sibling():
        started.set()
        try:
            await release.wait()
            events.append("finished")
        except asyncio.CancelledError:
            events.append("cancelled")
            raise
        finally:
            events.append("cleanup")

    async def fail():
        await started.wait()
        raise ValueError("fixture")

    if use_group:
        try:
            async with asyncio.TaskGroup() as group:
                group.create_task(sibling())
                group.create_task(fail())
        except* ValueError:
            assert events == ["cancelled", "cleanup"]
        else:
            raise AssertionError("Se esperaba ValueError")
    else:
        task = asyncio.create_task(sibling())
        try:
            await asyncio.gather(task, fail())
        except ValueError:
            assert not task.done()
        else:
            raise AssertionError("Se esperaba ValueError")
        finally:
            release.set()
            await task
        assert events == ["finished", "cleanup"]
    print(events)

async def main():
    await trial(False)
    await trial(True)

asyncio.run(main())
~~~

Deja las dos variantes dentro del mismo `asyncio.run()` o limpia expresamente las tareas externas. Si dejas que se cierre el event loop justo después del error de `gather()`, la cancelación del cierre puede darte la impresión de que fue `gather()` quien canceló la hermana. La aserción más reveladora es que sigue pendiente mientras el loop todavía vive, no una línea impresa al terminar el programa. Y si retienes la referencia a `gather()` después de que ya finalizó con error, no cuentes con una llamada tardía a `cancel()` para parar sus hijos.

## Migra una operación con límites claros

Dentro de un `TaskGroup`, recoge las referencias que devuelve `create_task()` y usa `task.result()` después de la salida exitosa si necesitas las salidas con nombres. Mantener todo el ensamblaje de la respuesta después del bloque evita leer resultados antes de tiempo. Si necesitas agregar trabajo dinámico, hazlo solo mientras el grupo esté activo; no pases el grupo a funciones cuya vida se extiende más allá del bloque. Una frontera clara permite ver quién espera y quién limpia.

~~~python
async def build_export(load_sections, load_order):
    async with asyncio.TaskGroup() as group:
        sections_task = group.create_task(load_sections())
        order_task = group.create_task(load_order())
    sections = sections_task.result()
    order = order_task.result()
    return [sections[key] for key in order]
~~~

El caso no necesita `except* Exception` solo para registrar que algo falló. Un `ExceptionGroup` puede contener errores múltiples, por ejemplo si una tarea falla mientras otra está limpiando; `except* ValueError` solo trata el subconjunto correspondiente y no vuelve éxito lo que no manejaste. Al cambiar una librería, revisa si sus llamadores esperan una excepción simple. Puedes definir un error de dominio en esa frontera de manera consciente, guardando su causa, sin ocultar que ocurrió más de un fallo.

Una tarea se cancela de forma cooperativa. La señal llega en una oportunidad de ejecución asíncrona; no interrumpe de inmediato procesamiento síncrono pesado. Haz la limpieza en `finally` y, si capturas `CancelledError`, normalmente vuelve a lanzarla. Si una librería la traga para devolver éxito, el grupo puede perder información sobre lo que ocurrió. Tampoco supongas que detener la espera de una tarea deshace operaciones externas: un servicio puede haber aplicado un cambio y una función pasada a un hilo puede continuar. Para escrituras externas, diseña idempotencia o compensación aparte; hay un [caso de POST idempotente](/posts/idempotencia-http-post-spring-postgresql/) para esa decisión.

## No confundas terminar un grupo con detener un proceso

Si la tarea hermana reserva una conexión, el bloque que adquiere la conexión debe vivir tanto como la tarea que la usa. Tienes dos opciones legibles: abrirla dentro de la tarea y liberarla allí, o abrirla en el padre y anidar el grupo dentro del contexto que la mantiene abierta. Evita hacerlo al revés. Un grupo mal anidado no puede impedir que el contexto exterior cierre el recurso antes de que un hijo termine. Revisa esa estructura antes de añadir manejadores alrededor de cada llamada para compensar cierres inesperados.

El plazo de una operación completa también corresponde al padre. Si usas `asyncio.timeout()`, coloca el grupo dentro cuando quieras que el plazo abarque el conjunto de operaciones. La cancelación iniciada por el vencimiento y el error de una tarea pueden coincidir: comprueba ambas rutas en la versión de Python que realmente ejecutas, y no ocultes una excepción útil tras un mensaje genérico de tiempo agotado. Si solo hay un plazo por proveedor, conviértelo en un resultado parcial en esa tarea cuando la respuesta parcial esté autorizada, para no cancelar por sorpresa a sus hermanas.

Evita otra migración mecánica frecuente: cambiar `return_exceptions=True` por `TaskGroup` para una importación de registros donde un dato inválido es un resultado esperado. La cancelación por cualquier error convertiría 999 registros válidos y uno inválido en el fallo de todo el lote. Haz que cada validación produzca una salida de dominio y deja que solo los fallos de infraestructura inesperados salgan del alcance. Los mismos componentes sirven para ambos contratos, pero el sitio donde capturas la excepción define cómo se comporta el producto.

## Comprueba los casos de fallo y de apagado por separado

Una suite pequeña debería verificar cuatro cosas: la respuesta completa cuando todos tienen éxito; la cancelación de la hermana ante un error inesperado; una degradación aceptada donde una tarea conserva su resultado; y una cancelación iniciada por el llamador. El tercero y el cuarto no equivalen al segundo. La degradación decide qué excepción transforma en salida; la cancelación del llamador representa que la operación completa perdió sentido. Crea eventos antes de disparar ambos para que las pruebas puedan fallar si el orden cambia.

Si la operación consulta un servicio con límite de concurrencia, `TaskGroup` tampoco fija ese límite. Crear miles de tareas de una vez puede generar miles de esperas pendientes. Combínalo con un semáforo o un conjunto fijo de workers si el volumen lo exige, y define quién es dueño de esa cola. Si el proceso debe seguir trabajando después de responder, por ejemplo para producir un archivo que se descargará más tarde, usa un mecanismo con dueño explícito y seguimiento; dejar una tarea suelta al salir del handler no equivale a un trabajo persistente.

Mide el cambio por la propiedad que te importa. Si antes se cerraba una conexión mientras una tarea hermana la seguía usando, anota un evento de limpieza de la hermana y un evento de cierre de la conexión. Verifica su orden. Si en su lugar te interesa entregar datos parciales, aserta que la respuesta nombra la parte fallida y no que todas las tareas se cancelaron. El error por sí solo no dice si la implementación respetó la vida de la operación.
