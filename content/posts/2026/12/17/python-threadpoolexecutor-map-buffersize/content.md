Un proceso de consolidación lee un catálogo de informes, calcula un resumen de cada uno y emite las filas en el mismo orden de la entrada. Tiene cuatro hilos, así que parece razonable esperar que no cargue miles de trabajos de golpe. Pero `max_workers=4` limita cuántas funciones se ejecutan a la vez, no cuánto material puede admitir el productor. Sin un límite adicional, `Executor.map` puede recorrer todo el catálogo antes de devolver su iterador, aunque la salida se consuma fila a fila.

En Python 3.14, pasa `buffersize` a `ThreadPoolExecutor.map` si quieres que el avance de la entrada dependa del consumo de resultados y necesitas conservar el orden. Esto no convierte la cola en una cuota de memoria: el tamaño del argumento cuenta trabajos, no bytes. Tampoco transforma la salida en orden de finalización. La diferencia se aprecia cuando una tarea temprana es lenta y el consumidor todavía no puede escribir nada, aunque otras tareas hayan terminado.

Aquí se usa una fuente sintética sin red ni archivos. El experimento tiene aserciones y no mide caudal, latencia ni memoria real. Ejecutamos el ejemplo en CPython 3.14.11: el origen produjo 12 valores sin límite y 2 con el búfer al construir el iterador. Una vez liberada la tarea anterior, la entrega se mantuvo en orden: `[0, 1]`. No representa un servidor en producción.

## Localiza las tres velocidades del proceso

Imagina que cada entrada contiene el nombre de un informe y que la función de trabajo lee unos metadatos. La fuente puede generar ese nombre prácticamente en el acto; los hilos pueden tardar más en preparar el resumen; el destino puede ir todavía más despacio si confirma cada registro individualmente. No necesitas que esas velocidades coincidan. Necesitas decidir quién puede adelantarse y cuánto trabajo quieres admitir antes de que el siguiente tramo se ponga al día.

Con solo un grupo de hilos, el sistema tiene un límite para la ejecución activa. Eso no dice nada sobre el tiempo entre crear una solicitud y comenzar a atenderla. También deja abierta otra cola conceptual: los resultados terminados que no se han entregado, sea porque el consumidor está ocupado o porque aún falta un resultado anterior. Si cada tarea transporta un objeto grande, importan los argumentos pendientes; si devuelve objetos grandes, también importa cuánto conserva la salida a la espera de que se escriba. Son problemas relacionados, pero no idénticos.

La [referencia oficial de `Executor.map`](https://docs.python.org/es/3.14/library/concurrent.futures.html#concurrent.futures.Executor.map) documenta que, sin `buffersize`, los iterables se recopilan de inmediato. Con un búfer lleno, el consumo de entradas se detiene hasta que se entrega un resultado. Es una forma de que la presión de la salida llegue a la entrada. Si el catálogo ya es una lista cargada, este ajuste no evita el coste de haberla construido; puede reducir el trabajo que el ejecutor acepta por adelantado. Si la salida vuelca todo a otra lista, su memoria crecerá aunque el búfer funcione como se espera.

## Prueba el consumo antes de medir rendimiento

Guarda este archivo y ejecútalo con `python3.14 mapa.py`. La parte inicial toma una foto de cuántas entradas ha leído `map` antes de consumir sus resultados. La segunda parte coloca un evento delante de la primera tarea y deja libre un segundo hilo para terminar la otra. No compara cronómetros: solo establece relaciones de orden mediante eventos.

```python title="mapa.py"
from concurrent.futures import ThreadPoolExecutor
from threading import Event

def avance(buffer):
    leidos = []

    def fuente():
        for i in range(12):
            leidos.append(i)
            yield i

    with ThreadPoolExecutor(max_workers=2) as pool:
        resultados = pool.map(lambda i: i * i, fuente(), buffersize=buffer)
        inicialmente = len(leidos)
        valores = list(resultados)
    assert valores == [i * i for i in range(12)]
    return inicialmente

sin_limite = avance(None)
con_limite = avance(2)
print(sin_limite, con_limite)
assert sin_limite == 12 and 0 < con_limite < sin_limite

liberar_cero = Event()
uno_termina = Event()

def preparar(i):
    if i == 0:
        if not liberar_cero.wait(timeout=10):
            raise RuntimeError("No se liberó el primer trabajo")
    else:
        uno_termina.set()
    return i

with ThreadPoolExecutor(max_workers=2) as pool:
    resultados = pool.map(preparar, range(2), buffersize=2)
    try:
        assert uno_termina.wait(timeout=5)
        assert not liberar_cero.is_set()
    finally:
        liberar_cero.set()
    impresos = list(resultados)

print(impresos)
assert impresos == [0, 1]
```

Deberías ver que la variante sin límite ha leído los doce elementos antes del primer resultado; la variante limitada arranca con una fracción del catálogo. El límite temporal en el ejemplo protege la reproducción si falla la coordinación; no permite inferir lo que tarda hacer trabajo real. La segunda aserción comprueba que la función de la entrada 1 llegó al punto de señalización mientras la entrada 0 seguía bloqueada, y que la salida conserva `[0, 1]`. La señalización ocurre dentro de la función, por lo que no afirma haber leído el estado interno de su `Future`.

El dato útil del experimento no es el número exacto de entradas leídas a mitad de una transición del iterador. Esa observación depende del punto de instrumentación y de la implementación. Lo que quieres defender en una prueba propia es que el lector deja de adelantarse sin control mientras el consumidor se frena y que todavía obtienes una correspondencia clara entre entrada y salida. Usa un origen mayor que el tamaño del búfer; con dos entradas y un búfer de diez, las dos variantes parecen iguales.

## El orden cobra un precio cuando hay una tarea lenta

En un resumen para lectura humana puede ser correcto que la fila B espere a la A. En un servicio que envía notificaciones independientes, quizá sea mejor sacar B en cuanto esté lista. Con `map`, el segundo hilo puede avanzar aunque el primero esté bloqueado, pero el consumidor del iterador no puede saltar la posición 0 para buscar la 1. Aumentar el tamaño del búfer puede mantener trabajo disponible para los hilos durante más tiempo. No elimina esa espera del consumidor; permite que se acumule más trabajo detrás de la entrada lenta.

La distinción también cambia cuándo ves un error. Si la quinta llamada falla antes de que termine la primera, el consumidor de `map` encuentra esa excepción cuando intenta leer la quinta posición, no en el momento en que la función falla. Si lo que quieres es que un fallo detenga pronto nuevas admisiones, detectarlo al final de una lista ordenada podría ser demasiado tarde. Define primero si el lote debe continuar con un registro de errores o detenerse. Después elige la interfaz para implementar esa decisión.

## Escoge el tamaño con un consumidor lento, no solo con una tarea lenta

Un comienzo razonable para una medición es un búfer del mismo orden que el número de hilos y luego una variante algo mayor. No es una recomendación universal de cantidad. Un búfer menor al número de hilos puede dejar trabajo sin alimentar, especialmente al comenzar; uno muy grande pierde disciplina cuando el origen es rápido y el destino se frena. Antes de multiplicar el valor por costumbre, observa si quedan hilos sin trabajo, si crece la cantidad de resultados terminados pendientes de entregar y cuánto pesa un trabajo grande frente a uno normal.

Para medir, conserva el tamaño del ejecutor y utiliza la misma secuencia de entradas en todas las variantes. En una corrida, haz lento un trabajo de las primeras posiciones. En otra, enlentece el destino, no los hilos. Registra la cantidad leída antes de escribir la primera fila y durante un intervalo en el que la escritura esté claramente detenida. Cuenta las filas finales y verifica que no falte ninguna. Si se trata de un servicio duradero, mide además memoria del proceso durante el tramo congestionado. La memoria puede venir del origen, de objetos retenidos por la salida o del propio trabajo; que dos curvas se muevan juntas no demuestra cuál de esos componentes creció.

Por ejemplo, una cola limitada no compensa que una función adjunte el contenido íntegro de cada informe en lugar de tres campos de resumen. Tampoco evita que un analizador cree un caché global que nunca expulsa entradas. Para fijar una cota de memoria de verdad, empieza por identificar qué objetos se retienen, reduce el tamaño de cada representación y, si es necesario, crea un límite independiente en bytes. Mide con un lote que contenga unos pocos objetos grandes, además de los casos uniformes de prueba. Si te interesa la latencia de salida, conserva picos y percentiles, no solo el promedio de tiempo de todas las filas.

No confundas el búfer con `chunksize`. Según la [documentación del módulo](https://docs.python.org/3.14/library/concurrent.futures.html), `chunksize` tiene efecto al dividir entradas para un grupo de procesos, no en `ThreadPoolExecutor`. Tampoco confundas la ventana de trabajo con una frecuencia autorizada: si un destino permite cierta cantidad de operaciones por minuto, sigue haciendo falta una política explícita de ritmo y tratamiento de reintentos. Cuatro tareas activas que acaban rápido pueden emitir muchas más llamadas por minuto que cuatro tareas lentas.

## Decide si realmente necesitas el orden de entrada

Para un informe ordenado, mantener la API de `map` simplifica el código: cada resultado corresponde a la posición que esperabas. Si puedes reaccionar por finalización, usa `submit` con una ventana explícita y `wait(..., return_when=FIRST_COMPLETED)` para detectar cuándo puedes entregar resultados o incorporar más trabajo. Conserva una relación entre el futuro y el identificador del elemento. Si hay varios futuros listos al mismo tiempo, no asignes significado al orden en que recorres el conjunto devuelto; necesitas un criterio adicional si quieres desempatar.

Construir todos los futuros y entregarlos a `as_completed` cambia cómo los recoges, pero no limita cuántos admites. La ventana correcta no parte de una comprensión de lista con todas las entradas: empieza por un número acotado de tareas, repone espacio a medida que se libera, y solo ventila lo que tiene delante. Si el consumidor también es lento, repón después de que confirme la entrega o agrega una segunda cola que esté acotada por separado. Si vuelves a ordenar a la salida, la espera reaparece en el tramo que reordena. Conviene preguntarse qué cliente necesita realmente esa propiedad en lugar de pagar por ella dos veces.

En Python anterior a 3.14 no pases este argumento y esperes que la firma lo ignore. Si debes conservar versiones anteriores, una opción sencilla es dividir la entrada en lotes pequeños con `itertools.islice`, procesar un grupo completo y después solicitar el siguiente. Respeta el orden y limita la cantidad admitida, pero introduce una barrera entre lotes: una tarea tardía puede retrasar la admisión del lote entero si no quedan hilos útiles. Para eliminar esa barrera sin abandonar el orden, mantén una ventana explícita y entrega siempre el futuro más antiguo, reponiendo conforme se consume. Ese adaptador necesita probar qué ocurre con excepciones, entradas vacías, cierre temprano y orden de salida. No tiene por qué ser más simple que actualizar el entorno.

## Define qué ocurre cuando el consumidor se detiene

Es tentador probar el caso feliz, romper el bucle al primer error y suponer que todos los hilos se pararon. El bloque `with` del ejecutor espera a que finalicen las tareas que siga gestionando al salir. Incluso con una política de cancelación de pendientes, una llamada que ya empezó no se detiene por la fuerza. Si la función puede quedar mucho tiempo a la espera de un origen externo, dale sus propios límites y, cuando aplique, una señal cooperativa de cierre. El parámetro `timeout` de `map` cuenta desde la llamada original y afecta a la espera del iterador; no sustituye esa política de la función.

Para un destino que debe poder reiniciar, asigna a cada entrada un identificador y guarda el último avance confirmado por la salida, no el último elemento que arrancó un hilo. Si lo que vuelve es una excepción, decide si el informe debe mostrar un registro fallido, omitirlo con un contador auditable o abandonar el lote. No conviertas una fila que falló en una cadena vacía sin distinguirla de un resultado genuinamente vacío. Si el orden importa para reanudar, prueba una caída en una posición intermedia cuando otras tareas posteriores ya terminaron. La capacidad de retomar el proceso depende del contrato de escritura, no del hecho de que el ejecutor sea concurrente.

La revisión más útil puede caber en una pregunta: ¿qué debería dejar de crecer cuando el consumidor se bloquea? Si la respuesta es el número de trabajos que admites en espera de su salida ordenada, `map` con `buffersize` ataca ese problema con poco código. Si la respuesta es memoria total, tiempo hasta el primer resultado o detención inmediata de trabajo activo, necesitas observar y controlar ese tramo por separado.

## Fuentes

- [Python 3.14: `concurrent.futures` y `Executor.map`](https://docs.python.org/es/3.14/library/concurrent.futures.html#concurrent.futures.Executor.map)
- [Python 3.14: espera y finalización de futuros](https://docs.python.org/3.14/library/concurrent.futures.html#concurrent.futures.wait)
- [Python 3.14: `itertools.islice`](https://docs.python.org/3.14/library/itertools.html#itertools.islice)
