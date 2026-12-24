Un servicio en Python manda a ejecutar un generador de informes. Con veinte registros funciona; con veinte mil, la petición queda esperando indefinidamente. No hay una excepción del generador ni una operación de red pendiente: el programa simplemente dejó de avanzar mientras el proceso padre esperaba que terminara.

Si se ejecutó con `stdout=subprocess.PIPE` o `stderr=subprocess.PIPE` y se llamó a `wait()` sin extraer la salida, **el proceso hijo puede quedarse esperando espacio en una tubería llena mientras el padre espera que el hijo termine**. Para una operación con salida acotada, `communicate()` permite consumir ambos canales y esperar la terminación sin caer en ese ciclo. Si se necesita presentar resultados en directo o procesar una salida potencialmente grande, conviene cambiar la estrategia de consumo, no solamente el método de espera.

El 24 de diciembre de 2026 realizamos un laboratorio con CPython 3.12.16 en Linux, sin dependencias externas ni programas de terceros. Un proceso sintético produce un mebibyte de diagnóstico y otro de resultados. Comparamos una espera sin consumir la salida, la recuperación mediante comunicación, un vencimiento que obliga a detener al hijo, el método de alto nivel `run()` y la escritura a archivos temporales. Pasaron 14 aserciones. No medimos rendimiento en producción, ni hicimos pruebas en Windows ni sobre procesos que crean descendientes.

## El almacenamiento de PIPE tiene un límite

Una tubería de un sistema operativo no es un archivo que pueda crecer ilimitadamente. Cuando creamos un proceso con una salida configurada como `PIPE`, el proceso hijo recibe un extremo de escritura y el padre conserva un extremo por el que puede leer.

En Linux ese canal tiene capacidad limitada, y la política habitual de un descriptor bloqueante impide que una escritura continúe cuando no quedan espacios disponibles. La capacidad concreta depende de la configuración y de otros factores del sistema. No es correcto deducir que siempre serán 64 KiB, ni asumir que existe el mismo límite en todos los sistemas operativos.

Estas condiciones forman un ciclo:

1. El hijo escribe un bloque de diagnóstico.
2. El padre llama a `wait()`, que solo busca la terminación del hijo.
3. Se llena el búfer del canal de diagnóstico y una escritura del hijo queda pendiente.
4. El padre todavía está esperando, de modo que nadie libera espacio.
5. El hijo no puede completar la escritura ni finalizar.

Este bloqueo no requiere que el hijo tenga un error de lógica. Desde su perspectiva, escribir es una operación legítima que todavía no terminó. Un programa correcto puede bloquearse solo porque quien lo invoca decidió no leer el resultado.

La documentación de [wait de Python 3.12](https://docs.python.org/3.12/library/subprocess.html#subprocess.Popen.wait) describe específicamente esta interacción. La [página de manual de Linux sobre las tuberías](https://www.man7.org/linux/man-pages/man7/pipe.7.html) explica además la capacidad y la diferencia entre escritura bloqueante y no bloqueante.

## ¿Por qué tampoco basta con leer stdout primero?

Una corrección intuitiva es cambiar el orden:

```python
p = subprocess.Popen(command, stdout=subprocess.PIPE,
                     stderr=subprocess.PIPE)
resultado = p.stdout.read()
diagnostico = p.stderr.read()
p.wait()
```

La primera lectura solicita toda la salida estándar hasta el fin de ese flujo. Sin embargo, si el hijo necesita publicar mucho diagnóstico en el otro canal antes de cerrar la salida estándar, no puede llegar a ese punto. El consumidor continúa esperando marcas de fin de archivo mientras el productor está detenido en una escritura distinta.

Si solo se invierte el orden de las lecturas, basta con que otro programa escriba primero en la salida estándar para volver a tener el mismo problema. El riesgo proviene de exigir que se complete un canal antes de prestar atención al otro. Tampoco conviene sustituir esas lecturas por llamadas repetidas a `readline()` de forma alternada: una sola línea sin salto de línea puede retrasar la lectura, incluso si el otro canal está lleno.

El laboratorio de esta guía reproduce el caso de `wait()` sin consumir las tuberías. La explicación de las lecturas secuenciales deriva del mismo contrato de los canales y no es una medición adicional. Cuando ambos flujos son necesarios, el consumidor debe atenderlos de manera independiente.

## Laboratorio: un hijo que llena el canal

No hace falta instalar un compilador ni ejecutar un conversor de imágenes para fabricar el problema. Usaremos otro intérprete de Python como hijo. El comando es completamente conocido y no construye argumentos ejecutables a partir de entradas de usuarios.

En una carpeta descartable, guarda el siguiente archivo como `lab.py`. La consulta de capacidad usa `fcntl.F_GETPIPE_SZ`, específica de Linux. Sirve para comprobar la dimensión de una tubería de referencia en el entorno, no para fijar un límite portable.


```python title="lab.py"
import fcntl, os, platform, signal, subprocess as sp, sys, tempfile

def child(code, *args, **kwargs):
    return sp.Popen([sys.executable, "-c", code, *args],
                    stdout=sp.PIPE, stderr=sp.PIPE, **kwargs)

def cleanup(p):
    if p.poll() is None:
        p.kill()
    p.communicate(timeout=5)

rd, wr = os.pipe()
try:
    capacity = fcntl.fcntl(rd, fcntl.F_GETPIPE_SZ)
finally:
    os.close(rd)
    os.close(wr)

code = "import os,sys; n=int(sys.argv[1]); sys.stderr.buffer.write(b'E'*n); sys.stderr.flush(); sys.stdout.buffer.write(b'O'*n); sys.stdout.flush()"
n = max(1024*1024, 2*capacity)
p = child(code, str(n))
try:
    try:
        p.wait(timeout=1)
    except sp.TimeoutExpired:
        assert p.poll() is None
    else:
        raise AssertionError("expected timeout")
    out, err = p.communicate(timeout=5)
    assert out == b'O'*n
    assert err == b'E'*n
    assert p.returncode == 0
    print("wait timed out; communicate recovered", len(out), len(err))
finally:
    cleanup(p)

p = child("import sys,time; print('inicio',flush=True); print('diagnostico',file=sys.stderr,flush=True); time.sleep(60)")
try:
    try:
        p.communicate(timeout=1)
    except sp.TimeoutExpired as e:
        assert e.output == b'inicio\n'
        assert e.stderr == b'diagnostico\n'
        assert p.poll() is None
        p.kill()
        out, err = p.communicate(timeout=5)
        assert out == b'inicio\n'
        assert err == b'diagnostico\n'
        assert p.returncode == -signal.SIGKILL
        print("timeout cleanup", repr(out), repr(err), p.returncode)
    else:
        raise AssertionError("expected timeout")
finally:
    cleanup(p)

try:
    sp.run([sys.executable, "-c", "import time; print('run',flush=True); time.sleep(60)"],
           capture_output=True, timeout=1, check=True)
except sp.TimeoutExpired as e:
    assert e.output == b'run\n'
    print("run timeout", repr(e.output))
else:
    raise AssertionError("expected timeout")

with tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as err:
    result = sp.run([sys.executable, "-c", code, str(n)],
                    stdout=out, stderr=err, timeout=5, check=True)
    assert result.returncode == 0
    out.seek(0); err.seek(0)
    assert out.read() == b'O'*n
    assert err.read() == b'E'*n
    print("files", n, n)

print(platform.python_implementation(), platform.python_version(), platform.system(), capacity)
print("14 assertions passed")
```

Ejecuta `python lab.py`. En nuestro entorno la ejecución también estuvo protegida por un límite externo de veinte segundos mediante `timeout 20 python lab.py` (GNU/Linux). Estas fueron las líneas observadas:

```text
wait timed out; communicate recovered 1048576 1048576
timeout cleanup b'inicio\n' b'diagnostico\n' -9
run timeout b'run\n'
files 1048576 1048576
CPython 3.12.16 Linux 65536
14 assertions passed
```

Hay tres resultados especialmente importantes. Primero, la espera con límite venció y el proceso todavía seguía activo. Segundo, la llamada posterior a `communicate()` permitió que ese mismo proceso terminara normalmente y recuperó íntegramente los dos bloques. No tuvimos que matarlo ni volver a ejecutar el trabajo. Tercero, cuando el hijo realmente permanecía dormido, necesitamos otra estrategia de recuperación.

El canal de referencia tenía 65.536 bytes; la cantidad producida por el hijo era mucho mayor. Las aserciones comparan el contenido completo de ambos canales, no solo su longitud ni un mensaje final. El límite de un segundo permite que la prueba termine si se produce el comportamiento esperado, pero no representa un SLA recomendado para aplicaciones reales. En un equipo muy cargado, incluso iniciar el intérprete podría consumir una parte significativa de ese tiempo.

El ejemplo usa `finally` para intentar limpiar los hijos de prueba aunque falle una aserción. En estos casos controlados el proceso hijo no crea otros procesos, por lo que matar al hijo directo y consumir ambos canales es suficiente. Un servicio que ejecuta programas arbitrarios necesita una política de aislamiento y limpieza más amplia.

## El método más simple para tareas cortas

Si solo necesitamos recibir los dos resultados al finalizar, suele ser preferible la interfaz de alto nivel:

```python
import subprocess

result = subprocess.run(
    ["python", "generar.py", "--formato", "json"],
    capture_output=True,
    text=True,
    encoding="utf-8",
    timeout=30,
    check=True,
)
print(result.stdout)
```

Este fragmento es una propuesta de integración; el programa generar.py es ilustrativo y no se ejecutó en el laboratorio. `capture_output=True` configura las dos tuberías. La operación administra internamente la comunicación, el plazo y la recolección del hijo antes de devolver su resultado. `check=True` solicita una excepción si la ejecución concluye con código distinto de cero. No modifica el comportamiento del plazo: un vencimiento produce otra excepción, `TimeoutExpired`.

Un resultado exitoso permite leer `stdout` para interpretar el JSON y `stderr` para inspeccionar diagnósticos, si los hay. Es importante no confundir el código de salida con la existencia de mensajes de error. Algunas herramientas escriben progreso y advertencias por el canal de diagnóstico aunque la salida sea exitosa.

Si esperamos texto, indicar la codificación permite controlar el contrato de la conversión. Si esperamos contenido binario, o no conocemos la codificación real, conviene recibir bytes y decidir después cómo convertirlos. Una herramienta que usa la codificación del sistema puede producir caracteres que una decodificación UTF-8 estricta no acepte.

Pasar argumentos mediante lista y mantener la configuración predeterminada `shell=False` evita introducir un intérprete de comandos innecesario en este caso. No significa que cualquier ejecutable o argumento sea seguro: valida qué programas se permiten, sus parámetros, sus directorios y los datos que reciben. La documentación de [subprocess](https://docs.python.org/es/3.12/library/subprocess.html) también detalla particularidades de archivos por lotes en Windows.

## Un timeout no equivale siempre a detener el proceso

Aquí hay una diferencia que cambia cómo responden las aplicaciones ante fallos:

| Operación | ¿Consume salida? | ¿Termina automáticamente al hijo si vence el plazo? |
| --- | --- | --- |
| `Popen.wait(timeout=t)` | No | No |
| `Popen.communicate(timeout=t)` | Sí | No |
| `run(capture_output=True, timeout=t)` | Sí | Sí, administra la terminación del hijo directo y su espera |

En los dos primeros casos el control sigue siendo responsabilidad del invocador. Capturar `TimeoutExpired`, devolver un código de error HTTP y olvidar el objeto `Popen` puede dejar activo el trabajo original. Si además el cliente reintenta la petición, pueden aparecer dos trabajos al mismo tiempo.

En nuestro segundo caso, el proceso escribió los mensajes de inicio y diagnóstico y permaneció dormido. La excepción contenía ambos mensajes parciales, y `poll()` confirmó que todavía estaba activo. Llamamos a `kill()` y luego repetimos `communicate()`, que recuperó las salidas y esperó la terminación. En Linux observamos el código negativo correspondiente a SIGKILL. No se debe interpretar ese valor como código universal de todos los sistemas. Si estás interpretando la salida de un contenedor, consulta también la [guía de diagnóstico de los códigos 137 y 143](https://blog.osmanjimenez.dev/posts/docker-exit-code-137-143-diagnostico/): el valor que reporta un supervisor puede seguir otra convención y un código aislado no demuestra la causa de la señal.

El mismo conjunto de bytes de la excepción se encuentra en el resultado posterior de la comunicación. No se deben concatenar automáticamente esos valores: se duplicaría la salida parcial que el método volvió a entregar. Conserva el resultado completo de la última comunicación, y registra los fragmentos anteriores como evidencia temporal, no como segmentos nuevos.

Si se envían datos al hijo por la entrada estándar, pasa el contenido a la primera llamada de `communicate(input=...)`; no envíes de nuevo la entrada al recuperar una comunicación interrumpida. Además de las restricciones de la API, repetir la entrada podría duplicar acciones del programa receptor.

El ejemplo de plazo utiliza `kill()` inmediatamente porque el hijo sintético no guarda información. En producción puede ser mejor solicitar una parada ordenada primero, permitir una gracia limitada, y escalar si no termina. Eso depende del contrato del programa y del sistema operativo. Si el proceso estaba modificando archivos o ejecutando una transacción remota, su terminación no deshace por sí sola todos los efectos externos. Antes de repetir la operación, verifica cuál pudo completarse.

## La salida grande exige otro diseño

`communicate()` almacena las salidas que recibe en memoria. El método evita el bloqueo causado por no consumir las tuberías, pero no pone un límite automático al tamaño de los resultados. Un generador capaz de producir cientos de megabytes durante una ejecución, multiplicado por muchos clientes concurrentes, puede saturar un servidor que capture todo en memoria.

Si el consumidor solo necesita la parte final de un diagnóstico o el archivo de resultados, capturar los flujos en archivos puede ser una opción sencilla. El último caso del laboratorio usa [TemporaryFile](https://docs.python.org/3.12/library/tempfile.html), dirige los dos canales directamente a archivos temporales y comprueba el contenido escrito. Allí se leyeron los archivos completos solamente para verificar la integridad de la prueba; en producción una lectura completa reintroduciría el coste de memoria que se intenta evitar.

Una solución real puede procesar el archivo por bloques o leer solo los últimos bytes de los diagnósticos, siempre que el formato de salida lo permita. Esta estrategia desplaza el riesgo del tamaño a otro recurso: disco, almacenamiento temporal y ciclo de vida de los archivos. Define cuotas, retención, permisos y procedimientos para eliminar artefactos abandonados. Si los contenidos son sensibles, registra una referencia identificativa y no publiques toda la salida.

Cuando se necesita mostrar progreso mientras el proceso sigue activo, también es posible consumir ambas tuberías con tareas o hilos independientes. No mezcles un lector adicional con `communicate()` sobre el mismo descriptor: dos consumidores competirían por los mismos bytes. La aplicación que diseña sus propios lectores debe resolver la espera del fin de flujo, errores de decodificación, fragmentos incompletos y cancelación.

La [API de procesos asíncronos de asyncio](https://docs.python.org/3.12/library/asyncio-subprocess.html) facilita coordinar consumidores cuando ya existe un bucle de eventos. En esa API la espera y la comunicación no tienen el mismo parámetro `timeout` que el método síncrono; el vencimiento puede implementarse con `asyncio.wait_for` y una política explícita de cierre. Es una alternativa de diseño que no ejecutamos en el laboratorio. No basta con convertir un trabajo bloqueante en una corrutina si esta deja de consumir las tuberías cuando se cancela.

Otra opción es redirigir `stderr=subprocess.STDOUT` para obtener un solo canal y conservar la secuencia de mensajes tal como llega por ese descriptor. Debes seguir leyéndolo mientras el hijo vive. Si las máquinas interpretan `stdout` como JSON y `stderr` como mensajes humanos, la mezcla seguramente rompe el formato estructurado. Elige esta alternativa solo cuando sea pertinente perder la separación.

## Qué verificar antes de aumentar el tiempo de espera

Para diagnosticar un caso real, empezaría por identificar qué recurso se espera: el estado de terminación, un salto de línea, el final de una tubería, un descriptor heredado por otro proceso o una respuesta remota.

Si el fallo solo aparece al aumentar el tamaño del conjunto de datos, construye primero una prueba sin red con un hijo que genere una salida representativa. No reproduzcas indefinidamente el bloqueo ni pruebes sobre registros de clientes. Limita el tiempo y el tamaño del escenario. Comprueba después el código de retorno del hijo, los bytes recibidos y si sigue ejecutándose cuando vence el plazo. Si puede terminar con éxito al consumir la salida, aumentar el plazo no era la corrección relevante.

También hay casos en los que el hijo crea descendientes que heredan los descriptores de escritura. Aunque el hijo directo termine, otro proceso puede mantener un extremo abierto y retrasar el fin del canal. Ni el resultado del laboratorio ni la función `kill()` sobre un PID prueban la eliminación de todo ese árbol. Para tales integraciones hace falta un mecanismo de supervisión adecuado al sistema, y comprobar la desaparición de todos los procesos y el cierre de los descriptores. Un contenedor, una sesión POSIX o una política de trabajos del sistema puede ser parte de esa arquitectura, según el programa ejecutado.

Como criterio de aceptación, incluiría una prueba de salida abundante en ambos canales, otra de vencimiento, otra que produzca código de salida no exitoso y otra de entrada inválida. Variaría el formato de salida, comprobaría el tratamiento de diagnósticos y repetiría el caso con el número máximo de trabajos realmente admitidos por el servicio. Si existe procesamiento externo, verificaría explícitamente la ausencia de efectos duplicados antes de activar reintentos.

La decisión final depende de qué pretende conservar el consumidor. Para resultados pequeños y completos, `run()` reduce código de infraestructura. Para una relación más estrecha con el proceso, `Popen` ofrece control sobre comunicación y terminación. Si hay progreso continuo o grandes cantidades de datos, conviene elegir un consumidor en directo o escribir a un medio temporal con límites. En los tres casos, el componente que lanza el programa es responsable de que la salida pueda avanzar, de distinguir el vencimiento del fallo del propio programa y de comprobar la limpieza antes de informar que el trabajo terminó.
