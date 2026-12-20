Un contenedor que termina con **137** no necesariamente se quedó sin memoria. Es el número asociado habitualmente con `SIGKILL`, pero no te dice quién lo envió ni por qué. Un **143** es compatible con `SIGTERM`: puede ser un apagado planeado, aunque ese número por sí solo tampoco demuestra que la aplicación cerró bien sus conexiones. Si el proceso capturó la señal y salió por su cuenta, incluso podría quedar un **0**.

La primera decisión ante un incidente es conservar el ID exacto del contenedor y mirar su estado y sus eventos antes de reiniciar. En un laboratorio ejecutado en Linux, dos procesos acabaron representándose con 137: uno recibió `SIGKILL` cuando venció un plazo y el otro hizo `exit(137)` de forma deliberada. El experimento distingue ambos casos desde el proceso padre. No requirió Docker ni ejerció presión de memoria. Abajo se identifica por separado qué observaciones pertenecen a Docker y cómo comprobarlas en tu entorno.

## Reúne la evidencia antes de cambiar la configuración

Identifica el contenedor detenido. Usa su ID, no únicamente el nombre del servicio: después de recrearlo, el nombre puede apuntar a una instancia nueva que no es la que falló. No confundas el código que informa el comando `docker stop` con el código del proceso del contenedor. El primero indica si la operación de la CLI funcionó; el segundo queda en `.State.ExitCode`.

Los comandos de este bloque son de lectura. Sustituye el valor de `id` por el ID que corresponda y el intervalo por el del incidente; el ejemplo acota la consulta a los últimos treinta minutos.

```bash
docker container ls -a --no-trunc
id='ID_DEL_CONTENEDOR'
docker container inspect --format '{{json .State}}' "$id"
docker events --since 30m \
  --until "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
  --filter "type=container" --filter "container=$id"
docker logs --since 30m --timestamps "$id"
```

De la salida de inspección, conserva `Status`, `ExitCode`, `OOMKilled` y `FinishedAt`. Busca en los eventos las entradas `oom`, `kill`, `die` y `stop` y alinea sus tiempos con el despliegue o el comando que inició la parada. Si investigas un reinicio automático, revisa el historial de eventos para no atribuir un estado posterior a la ejecución anterior. Los eventos de Docker tienen retención limitada: el manual indica que solo devuelve los últimos 256. No encontrar un evento no demuestra que no ocurrió. Los logs tampoco sustituyen esa evidencia: con `SIGKILL` el proceso no puede emitir un último mensaje después de recibir la señal.

| Señal observada | Interpretación útil | Qué falta confirmar |
| --- | --- | --- |
| `ExitCode=137`, `OOMKilled=true` y evento `oom` del mismo ID alrededor de la caída | Hay evidencia de un evento de falta de memoria asociado a esa ejecución. | En qué límite ocurrió, qué proceso fue víctima y cómo variaba el consumo. |
| 137, sin marca OOM, y evidencia de una parada que agotó la espera antes de `SIGKILL` | El plazo de apagado es una hipótesis fuerte que merece reproducirse en un entorno de pruebas. | Si el proceso recibió la primera señal y qué operación seguía activa al vencer el plazo. |
| 137 sin más evidencia | La causa sigue indeterminada. | Eventos, auditoría operativa, registros del host o código de salida explícito de un wrapper. |
| 143 coincidente con una parada | Compatible con terminación por `SIGTERM`, normalmente prevista si coincide con esa acción. | Si hubo limpieza y si el consumidor recibió esa señal o fue el intermediario quien terminó. |
| 0 después de una parada | El proceso devolvió éxito. | Si terminó el trabajo pendiente o el wrapper escondió un error. |

Un evento `kill` con señal 9 no distingue por sí solo una intervención manual de una escalada durante un stop. Busca la secuencia, el intervalo entre señales y el registro de quién hizo la operación si existe. Si en la imagen se definió un `STOPSIGNAL` distinto, no esperes ver necesariamente 15 como primera señal. Tampoco mezcles eventos del host y del contenedor sin alinear el ID, la hora y el entorno: un kernel bajo presión puede matar procesos incluso si el contenedor no tenía el límite que pensabas.

Cuando la evidencia apunta a memoria, revisa el límite efectivo del contenedor y el comportamiento del host. El punto de partida es preguntar si el proceso alcanzó su techo o si competía por memoria fuera de su propio presupuesto. Un pico breve puede no aparecer en una media agregada. Una reproducción en una réplica aislada con el tráfico representativo y métricas por tipo de carga te permite distinguir una fuga gradual, una operación puntual y un límite demasiado pequeño. Aumentar la gracia del stop no modifica ninguna de esas condiciones.

## Reproduce la diferencia sin tocar un contenedor

En Linux, Python conserva los resultados por señal como un retorno negativo en `subprocess`: `-15` para `SIGTERM` y `-9` para `SIGKILL`. Bash suele representar una terminación por señal como `128 + N`. El supervisor siguiente muestra ambos formatos; no intenta reproducir cómo un runtime decide marcar `OOMKilled`. La única señal que envía va al proceso hijo sintético que acaba de crear. No descarga imágenes, abre puertos ni asigna bloques grandes de memoria.

Guarda este fragmento como `ensayo.py` y ejecútalo en Linux con `python3 ensayo.py`. En el caso de la espera vencida, el hijo ignora `SIGTERM` deliberadamente. No uses ese diseño en el programa real: es el control negativo para verificar que la escalada tiene una causa conocida.

```python title="ensayo.py"
import signal
import subprocess
import sys

worker = """
import signal, sys, time
mode = sys.argv[1]
if mode == "clean":
    def close(*_):
        print("cleanup-complete", flush=True)
        raise SystemExit(0)
    signal.signal(signal.SIGTERM, close)
elif mode == "ignore":
    signal.signal(signal.SIGTERM, signal.SIG_IGN)
else:
    signal.signal(signal.SIGTERM, signal.SIG_DFL)
print("ready", flush=True)
if mode == "exit137":
    raise SystemExit(137)
while True:
    time.sleep(0.1)
"""

expected = {
    "default": (-15, 143, False, ""),
    "clean": (0, 0, False, "cleanup-complete"),
    "ignore": (-9, 137, True, ""),
    "exit137": (137, 137, False, ""),
}

for mode, want in expected.items():
    with subprocess.Popen(
        [sys.executable, "-c", worker, mode],
        stdout=subprocess.PIPE, text=True
    ) as child:
        try:
            assert child.stdout.readline().strip() == "ready"
            if mode != "exit137":
                child.terminate()
            escalated = False
            try:
                output, _ = child.communicate(timeout=0.5)
            except subprocess.TimeoutExpired:
                escalated = True
                child.kill()
                output, _ = child.communicate(timeout=3)
            rc = child.returncode
            observed = (rc, 128 - rc if rc < 0 else rc, escalated, output.strip())
            print(mode, observed)
            assert observed == want, (mode, observed, want)
        finally:
            if child.poll() is None:
                child.kill()
                child.wait(timeout=3)
```

En Linux 6.18.64 con CPython 3.12.16 pasaron las cuatro aserciones. El caso `default` conservó `(-15, 143, False, '')`; `clean` dio `(0, 0, False, 'cleanup-complete')`; `ignore` produjo `(-9, 137, True, '')`; y `exit137` dio `(137, 137, False, '')`. La tercera columna indica si el supervisor necesitó escalar. Una comprobación aparte en Bash 5.2.37 sobre sus propios hijos confirmó que `wait` reportó 143 tras `SIGTERM` y 137 tras `SIGKILL`. Comparamos la causa conocida con el número visible, no la rapidez del cierre: el medio segundo solo separa los escenarios del ensayo. La salida del handler confirma que se ejecutó el marcador del fixture, no que una aplicación real haya drenado tráfico o confirmado una transacción.

Este laboratorio no se ejecutó en un espacio de PID de Docker y no describe lo que hará un proceso con PID 1 y acción predeterminada. Es importante mantener esa frontera. El `default` de la prueba es un hijo ordinario de Python; Docker documenta que Linux trata de forma especial al proceso con PID 1 de un contenedor. Llevar un ejecutable a PID 1 evita un intermediario, pero **no instala por sí solo un manejador de la señal**. Los detalles dependen del programa y del runtime. Por eso la corrección del arranque y la prueba de cierre deben verificarse juntas.

## Confirma qué proceso recibe la primera señal

En Docker sobre Linux, `docker stop` envía al proceso principal la señal configurada; si no se indicó otra, normalmente es `SIGTERM`. Si el proceso no terminó dentro del tiempo de gracia, Docker envía `SIGKILL`. Revisa el Dockerfile y también la configuración efectiva del contenedor: una opción de ejecución puede cambiar la señal o el plazo que esperabas a partir de la imagen. Si el proceso sigue activo, `docker top` del contenedor de pruebas te ayuda a ver si el programa es hijo de un shell; mira los PID desde la perspectiva disponible en esa herramienta y no compares un PID del host con el número del espacio del contenedor como si fueran lo mismo.

```dockerfile
ENTRYPOINT ["python3", "-u", "/app/worker.py"]
```

La forma JSON anterior arranca el intérprete directamente, sin `/bin/sh -c` introducido por Docker. Si una inicialización exige un script, sigue pudiendo quedar un intermediario aunque el Dockerfile use JSON. Un script que solo prepara el proceso puede terminar con `exec` para reemplazarse por el programa:

```sh
set -eu
exec python3 -u /app/worker.py "$@"
```

Ese archivo funciona si se invoca con `ENTRYPOINT ["/bin/sh", "/app/entrypoint.sh"]` y se guardó con finales de línea aptos para el entorno. En ese ejemplo el shell comienza como proceso principal, pero deja de ser una capa adicional una vez que ejecuta `exec`. Si el programa necesita gestionar varios hijos, un init como el que habilita `docker run --init` puede ser mejor que improvisar un supervisor. Sirve para reenviar señales y recoger procesos terminados; no reemplaza el código de cierre del servicio. Tampoco arregla que un segundo wrapper ignore una señal después del reenvío. Revisa la cadena completa.

## Distingue señal perdida de cierre lento

En una réplica de pruebas, configura un trabajo sintético que tenga un comienzo y un final visibles. Registra cuando empieza el cierre, cuándo deja de aceptar nuevas unidades de trabajo, cuántas quedan en curso y cuándo confirma la última. Después detén **solo esa réplica**, con un tiempo explícito, por ejemplo `docker stop --timeout 5 "$id_prueba"`. No ejecutes una parada para comprobar una hipótesis sobre un servicio activo sin una ventana autorizada. Conserva los logs y el contenedor de laboratorio hasta haber leído su estado; una ejecución con `--rm` quitaría evidencia que quieres consultar después.

Si no aparece el marcador inicial de cierre, comprueba primero que el binario arrancó, que el logger pudo emitir antes de la parada y que el proceso que recibe la señal es el esperado. Después revisa el handler y el wrapper. Elevar a treinta segundos la espera cuando nadie procesa la primera señal solo convierte una parada de cinco segundos en otra más lenta que puede terminar igual.

Si aparece el marcador de inicio pero no el de fin, el problema cambia. Busca cuál de las etapas consume el plazo: dejar de recibir solicitudes, terminar las que estaban en curso, cerrar las conexiones salientes o liberar un recurso. Registra cuánto queda para el límite en vez de crear un timeout nuevo de duración completa en cada etapa. Una espera interna de diez segundos no ofrece diez segundos reales si el runtime matará el proceso antes. Si tu entorno además tiene un límite superior, como una plataforma de despliegue, el plazo de Docker no prolonga ese otro presupuesto.

Si la aplicación finaliza limpiamente pero deja un código distinto a cero, revisa por separado su contrato de salida. Un handler puede terminar explícitamente con un código que conserva la señal como diagnóstico; otro puede salir 0 después de cerrar. Ninguno de los dos convence al operador de que se cumplieron los compromisos de negocio. Para un consumidor de cola, la verificación adecuada es que las tareas iniciadas terminen o vuelvan a quedar disponibles según el sistema, con un conteo o identificador sintético que puedas seguir. Para una API, comprueba que se dejó de admitir trabajo, qué respuestas terminaron y cómo se comportaron las que excedían el plazo. El [caso de Spring Boot en Kubernetes](https://blog.osmanjimenez.dev/posts/spring-boot-graceful-shutdown-kubernetes/) muestra esa capa de servicio y de orquestación; el número de Docker solo es un dato de la capa del proceso.

Una prueba de regresión útil tiene dos controles: una réplica responde a la primera señal y conserva la evidencia de cierre; otra, diseñada para superar el plazo, pierde el marcador final y activa la escalada. Si ambas parecen sanas, el indicador que mides es demasiado superficial. Si ambas terminan en 137, no sabes todavía si falló el handler, el arranque o la duración de la prueba. Verifica una sola diferencia entre los dos escenarios y registra las versiones del contenedor y del runtime. El mismo Dockerfile puede ejecutarse con distinta configuración y esa diferencia no debe quedar invisible en el informe.

## Qué ajustar según lo que encontraste

**Acorta o haz cancelable el cierre si una etapa se atasca.** Antes de aumentar el tiempo total, limita la operación que bloquea: una llamada saliente que no tiene cancelación, un drenaje que sigue aceptando trabajo nuevo o una espera que no conoce su presupuesto. Eso reduce el tiempo de reemplazo sin ocultar el síntoma. El riesgo es cortar trabajo que sí necesitaba terminar: conserva una política de reintentos o recuperación coherente con lo que prometía el servicio.

**Da más gracia si el cierre ya está probado y su carga real lo requiere.** Una espera mayor puede ser correcta si mediste el drenaje y el entorno la admite. Su costo es ocupar recursos y retrasar el reemplazo mientras el proceso antiguo sigue activo. No uses una espera indefinida para ocultar una etapa sin límite ni una medida tomada sobre un único trabajo inventado como compromiso de producción. Repite el ensayo bajo carga representativa en un entorno seguro y compara duraciones, resultados de negocio y secuencia de eventos antes de llevar el ajuste a producción.

**Investiga memoria si los datos apuntan a OOM.** Cambia el presupuesto solo después de medir y entender qué se consumió. La documentación de Docker advierte contra debilitar las defensas del host para corregir un problema de memoria de un contenedor. Si la presión provenía de un pico en el servicio, revisa concurrencia y tamaño de lote; si crecía con el tiempo, conserva un perfil que permita aislar la causa. No intentes probar esa rama agotando deliberadamente la memoria de un host compartido.

El objetivo no es sustituir 137 por 0 a toda costa. Es que cada parada produzca suficiente evidencia para explicar qué ocurrió y que una parada planificada termine el trabajo que se prometió. Si faltan el ID original y los eventos, deja el diagnóstico abierto. Para la próxima réplica, captura esos datos y añade dos hitos que puedas correlacionar: recepción de la señal y cierre completado. Esa separación decide si vale la pena mirar el arranque, el presupuesto de tiempo o la memoria.

## Fuentes y referencias

- [Docker: parada de contenedores y tiempo de gracia](https://docs.docker.com/reference/cli/docker/container/stop/)
- [Docker: inspección del estado del contenedor](https://docs.docker.com/reference/cli/docker/container/inspect/)
- [Docker: eventos de contenedores](https://docs.docker.com/reference/cli/docker/system/events/)
- [Dockerfile: ENTRYPOINT en formato exec y shell](https://docs.docker.com/reference/dockerfile/#entrypoint)
- [Docker: límites de recursos y memoria](https://docs.docker.com/engine/containers/resource_constraints/)
- [Docker: opciones de ejecución e init](https://docs.docker.com/reference/cli/docker/container/run/)
- [CPython 3.12: returncode en subprocess](https://docs.python.org/3.12/library/subprocess.html#subprocess.Popen.returncode)
- [Docker: señales y tratamiento especial del proceso PID 1](https://docs.docker.com/reference/cli/docker/container/attach/)
