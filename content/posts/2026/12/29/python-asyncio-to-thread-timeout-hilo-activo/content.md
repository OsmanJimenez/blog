Un servicio recibe una solicitud para crear un informe. La biblioteca que escribe el informe es síncrona, así que se invoca mediante `asyncio.to_thread()`. Se rodea la espera con `asyncio.wait_for()` y un límite de cinco segundos. El cliente recibe una respuesta de timeout; unos segundos más tarde, aparece el archivo. Si el cliente reintenta, puede encontrar dos resultados de una operación que creía cancelada.

No es una paradoja. El tiempo máximo de espera se aplica a una tarea del event loop. La función ordinaria que ya comenzó a ejecutarse en un hilo no se convierte por eso en una función que Python pueda interrumpir arbitrariamente. Si se quiere detener el trabajo, el contrato de esa función debe admitir alguna forma de cancelación o se necesita otra frontera de ejecución.

Esta guía reproduce las diferencias con Python 3.12.16, sin red ni archivos reales. Los ejemplos de la prueba usan eventos en vez de depender únicamente de la duración de un `sleep`; el timeout ocurre cuando sabemos que la función ya ha comenzado. También separamos los mecanismos de coordinación de una garantía de consistencia: impedir que una operación siga ejecutándose no deshace lo que hizo antes de recibir la señal.

## Las tres operaciones que parecen una sola

En un programa escrito con `asyncio`, es fácil llamar «cancelar una tarea» a tres cosas diferentes:

| Acción | Resultado que controla | Lo que no garantiza |
| --- | --- | --- |
| Dejar de esperar | El consumidor puede seguir o responder | Que se detenga el hilo |
| Solicitar cancelación | La tarea de asyncio recibe la señal en una suspensión | Que un callable síncrono ya iniciado termine |
| Detener el trabajo | El código bloqueante termina por cooperación o por una API específica | Que los efectos anteriores se reviertan |

`asyncio.to_thread(func, ...)` crea una corrutina para ejecutar una función ordinaria fuera del hilo del event loop. Esto permite que peticiones, temporizadores y otros trabajos asíncronos sigan avanzando mientras la función espera, por ejemplo, una lectura de disco o una llamada a una biblioteca sin API asíncrona.

La función no recibe automáticamente un objeto de cancelación. La conexión entre el resultado de la tarea de asyncio y el ejecutor permite trasladar un resultado, una excepción o una solicitud de cancelación a las abstracciones correspondientes. El futuro del ejecutor puede cancelarse si todavía no ha comenzado el callable. Una vez que el callable se está ejecutando, esa operación de cancelación no tiene la capacidad de terminarlo.

La documentación de [concurrent.futures](https://docs.python.org/3.12/library/concurrent.futures.html) especifica precisamente esa diferencia. No es una particularidad de que un archivo sea grande, de la velocidad del disco o de cómo se mida el tiempo. Es un límite de la abstracción.

## Reproducción: el timeout no detiene la función

Ejecuta el siguiente archivo con Python 3.12. No necesita paquetes adicionales. La lista `seen` representa un efecto que podría ser una escritura, una confirmación o una mutación; únicamente guardamos una cadena en memoria. El consumidor espera a que el hilo notifique que arrancó. Solo entonces comienza la espera temporizada.

```python title="timeout_hilo.py"
import asyncio
import threading

async def through_timeout():
    started, release, finished = (
        threading.Event() for _ in range(3)
    )
    loop = asyncio.get_running_loop()
    ready = asyncio.Event()
    seen = []

    def blocking_write():
        started.set()
        loop.call_soon_threadsafe(ready.set)
        try:
            if not release.wait(3):
                raise RuntimeError("worker guard expired")
            seen.append("persisted")
        finally:
            finished.set()

    task = asyncio.create_task(asyncio.to_thread(blocking_write))

    try:
        await asyncio.wait_for(ready.wait(), 3)
        assert started.is_set()

        try:
            await asyncio.wait_for(task, timeout=.05)
        except TimeoutError:
            assert task.cancelled()
            assert not finished.is_set()
            print("timeout: async task cancelled; worker still active")
        else:
            raise AssertionError("timeout expected")

        release.set()
        assert await asyncio.to_thread(finished.wait, 3)
        assert seen == ["persisted"]
        print("worker subsequently performed effect")
    finally:
        release.set()

asyncio.run(through_timeout())
```

El resultado observado fue:

```text
timeout: async task cancelled; worker still active
worker subsequently performed effect
```

El hilo se encontraba detenido en un evento de prueba, no en una operación del sistema que hubiera fallado. Después de que la tarea asíncrona quedó en estado cancelado, la prueba permite que el hilo continúe. La segunda línea demuestra que la función seguía teniendo capacidad de ejecutar su efecto.

¿Por qué hay dos tipos de evento? El hilo usa `threading.Event` para bloquearse de forma síncrona sin ocupar el event loop. El consumidor usa `asyncio.Event`; su estado se cambia mediante `loop.call_soon_threadsafe(ready.set)` desde el hilo. No se invoca `ready.set()` directamente como protocolo general de comunicación entre hilos.

En el ejemplo, el timeout de 50 milisegundos no pretende representar una latencia típica. Solo permite provocar el caso que nos interesa. Los límites de tres segundos sirven como guardas del laboratorio; no son recomendaciones de producción. Si la máquina está saturada, la prueba puede necesitar más margen de sincronización.

## Una función en cola sí puede cancelarse

Conviene evitar el extremo contrario de afirmar que ningún trabajo del ejecutor puede cancelarse. El momento importa.

Este segundo laboratorio utiliza un único hilo. La primera operación lo ocupa y espera una señal. La segunda necesariamente queda en cola, porque no existe una plaza libre en ese ejecutor.

```python title="cola.py"
import threading
from concurrent.futures import ThreadPoolExecutor

started, release = threading.Event(), threading.Event()

def block():
    started.set()
    release.wait(3)

with ThreadPoolExecutor(max_workers=1) as ex:
    running = ex.submit(block)
    try:
        assert started.wait(3)
        queued = ex.submit(lambda: "unexpected")
        assert not running.cancel()
        assert queued.cancel()
        print("Future.cancel: running=False, queued=True")
    finally:
        release.set()
```

Resultado ejecutado: `Future.cancel: running=False, queued=True`. La distinción permite diseñar métricas útiles: una solicitud descartada antes de comenzar no es lo mismo que una solicitud que ya ejecuta instrucciones y cuyo consumidor dejó de esperar.

En un pool ocupado, un timeout antes de asignar el hilo puede evitar que algunas operaciones empiecen; en un pool libre, el callable puede haber arrancado inmediatamente. Por eso no conviene definir garantías basándose en una carrera entre el límite de espera y el planificador. Hay que fijar el comportamiento en ambas situaciones.

## Cancelación cooperativa: una señal y una confirmación

Cuando se controla la función síncrona, es preferible volver explícito el canal mediante el cual se le pide terminar. En trabajos por lotes, una señal puede comprobarse antes de cada archivo, de cada bloque o de cada iteración. La función adquiere y libera sus propios recursos en un `finally` y devuelve un estado definido.

El siguiente ejemplo usa `asyncio.shield()` para proteger la tarea real de la cancelación aplicada por `wait_for()` a la espera externa. Conservamos una referencia fuerte a la tarea. Si se cumple el tiempo máximo, señalamos el evento y después esperamos la confirmación del trabajador.

```python title="cooperativa.py"
import asyncio
import threading

async def cooperative():
    stop = threading.Event()
    ready = asyncio.Event()
    loop = asyncio.get_running_loop()
    finished = threading.Event()
    planned = []

    def worker():
        loop.call_soon_threadsafe(ready.set)
        try:
            if stop.wait(3):
                return "stopped"
            planned.append("effect")
            return "completed"
        finally:
            finished.set()

    inner = asyncio.create_task(asyncio.to_thread(worker))

    try:
        await asyncio.wait_for(ready.wait(), 3)
        try:
            await asyncio.wait_for(asyncio.shield(inner), .05)
        except TimeoutError:
            stop.set()
            result = await asyncio.wait_for(inner, 3)
        else:
            raise AssertionError("timeout expected")

        assert result == "stopped"
        assert finished.is_set()
        assert not planned
        print("cooperative: stopped, joined, no effect")
    finally:
        stop.set()

asyncio.run(cooperative())
```

El resultado observado fue `cooperative: stopped, joined, no effect`. Ahora existen dos garantías diferenciadas: la espera tuvo un límite y el trabajador comunicó cuál fue su desenlace. El efecto de prueba no se ejecutó porque el worker cooperó antes de realizarlo, no porque la cancelación de asyncio deshiciera nada.

El segundo `wait_for` es una guarda para esta demostración concreta. No constituye un supervisor robusto de una operación real: si el worker ignora la señal, su vencimiento vuelve a cancelar una espera y podría perderse el acceso al resultado. En una aplicación debe mantenerse la referencia protegida mientras sea necesario, registrar el estado pendiente y asignar un propietario de la limpieza. También debe considerarse el caso en que el consumidor original es cancelado desde fuera, no solamente por su temporizador.

Si se usa un `try/finally` en la corrutina, no significa que el `finally` del trabajador se haya ejecutado. Son dos ámbitos de vida distintos. El primero puede ordenar la detención; el segundo confirma que los recursos de la operación fueron liberados.

## Qué pasa cuando la biblioteca no coopera

Una función propia puede hacer comprobaciones frecuentes. Una biblioteca de terceros que ofrece una única llamada bloqueante y no admite cancelación tiene otros límites. Colocar un evento alrededor de la llamada no basta:

```python
if stop.is_set():
    return
client.generate_report()  # puede bloquearse internamente
if stop.is_set():
    return
```

La primera comprobación evita comenzar cuando ya conocemos la orden. La segunda solo se verá después de que la biblioteca devuelva el control. Si la llamada ocupa diez minutos, el trabajador puede tardar diez minutos en observar el evento, incluso si el consumidor ya recibió un timeout. Si el informe se creó dentro de la llamada, la segunda comprobación no lo borra.

Busca primero un timeout específico de la API: tiempo de conexión, lectura, ejecución, espera de una respuesta o de una transacción. Algunos controladores permiten una petición explícita de cancelación. Otros exponen una API asíncrona cuya suspensión sí participa del ciclo del event loop. La semántica de la biblioteca debe comprobarse en su documentación y con casos adversos; no basta verificar que devuelve un objeto compatible con `await`.

Para trabajo externo aislable puede ser adecuado iniciar un proceso exclusivamente dedicado al trabajo y supervisarlo mediante un protocolo. Terminar un proceso tiene un alcance diferente a marcar un futuro como cancelado. Aun así, puede dejar archivos parciales, conexiones rotas o transacciones cuyo resultado sea desconocido. El aislamiento forzoso no sustituye los mecanismos de integridad del sistema externo.

No se recomienda intentar matar arbitrariamente un hilo de Python ni depender de un hilo daemon como estrategia de consistencia. La aplicación puede finalizar sin que se liberen recursos de manera ordenada, y nada garantiza el estado de una operación externa.

## Evitar que el timeout se convierta en una tormenta de reintentos

Un servicio puede manejar muchas solicitudes asíncronas al mismo tiempo. Si cada solicitud genera una operación bloqueante que continúa después de expirar, el pool estará ocupado por trabajos cuyos clientes ya se fueron. Los nuevos trabajos esperarán más; vencerán sus propios límites; la aplicación parecerá aún menos estable.

Un semáforo aplicado únicamente alrededor del `await` externo no soluciona ese problema cuando se libera al vencer el timeout mientras el callable sigue vivo. El número de consumidores activos puede bajar, aunque el número de trabajadores que usan el recurso permanezca alto. La plaza de concurrencia debe representar el recurso realmente ocupado. Por ejemplo, un supervisor que conserve la tarea interna puede mantener la plaza hasta su finalización y contabilizar las solicitudes ya abandonadas.

Los mecanismos deben separarse según el objetivo:

- **Presupuesto de espera:** cuánto tarda el servicio en responder al cliente.
- **Presupuesto de trabajo:** cuánto se permite ejecutar cada operación y qué recurso consume.
- **Admisión:** cuántas tareas pueden estar en marcha o pendientes, antes de rechazar o diferir nuevos trabajos.
- **Confirmación del resultado:** cómo saber si se comprometió un cambio aunque se perdiera la respuesta.
- **Política de repetición:** cuándo reintentar es seguro, cuándo debe consultarse el estado y cuándo no corresponde repetir.

Si la operación crea un recurso externo, una clave de idempotencia estable permite consultar o reutilizar el resultado de una solicitud previa en lugar de escribir de nuevo a ciegas. El [artículo sobre idempotencia de POST](/posts/idempotencia-http-post-spring-postgresql/) desarrolla ese contrato en una API con persistencia; aquí interesa la misma distinción entre terminar la espera y conocer el resultado.

El estado «tiempo de cliente agotado» no es equivalente a «trabajo fallido». Representar ambos estados con una sola bandera simplifica el código a costa de perder una información decisiva para la recuperación.

## Probar el ciclo de vida y el cierre

Además del caso feliz, proponemos una matriz de pruebas operativas:

| Situación | Evidencia que debe registrarse |
| --- | --- |
| Timeout antes de iniciar | El callable no produjo efectos |
| Timeout mientras está activo | Se registró resultado pendiente, no falso fracaso definitivo |
| Señal cooperativa antes del efecto | El trabajador confirma la salida sin mutaciones |
| Señal cooperativa después de un efecto | Se aplica compensación prevista o se conserva el resultado |
| Cancelación del consumidor desde fuera | Se mantiene responsable de observar y limpiar la tarea |
| Cierre del proceso | Se espera o abandona conforme al contrato explícito, no por accidente |

Las tres primeras diferencias se demostraron con eventos y memoria local. Las restantes requieren las pruebas de integración de la biblioteca y del almacenamiento o servicio real. Si tienes un servicio que crea PDFs o que llama a un SDK síncrono, vale la pena instrumentar marcas de comienzo, señal de parada, punto de escritura y finalización. Una marca única de «cancelado» impide encontrar el origen de un duplicado.

La documentación de `asyncio.run()` en Python 3.12 explica que también gestiona el cierre del ejecutor predeterminado. Un script corto puede aparentar que el timeout no funcionó porque se queda esperando al salir del event loop; no es la misma medición que el tiempo hasta que la corrutina recibió `TimeoutError`. Distingue los dos instantes antes de decidir que el límite está roto.

La decisión esencial es definir quién sigue siendo responsable del trabajo cuando el consumidor deja de esperar. Si controlas la operación, una señal cooperativa y confirmación son buenas herramientas. Si no la controlas, necesitas conocer las garantías del controlador, limitar la admisión y diseñar una forma de recuperar el resultado. Un timeout siempre es útil para delimitar una espera; la capacidad de detener o deshacer una operación debe diseñarse por separado.

