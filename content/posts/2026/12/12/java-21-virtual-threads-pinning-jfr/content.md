En **Java 21**, si un hilo virtual hace una operación bloqueante mientras sostiene un monitor de `synchronized`, puede retener el hilo de plataforma que lo ejecuta. Eso es *pinning*. Cambiar un executor a hilos virtuales puede dejar de rendir si muchos hacen lo mismo a la vez. El primer paso no es reemplazar todos los monitores: graba eventos de Java Flight Recorder y encuentra las operaciones frecuentes o largas bajo el monitor. **En JDK 24 la JEP 491 cambió el comportamiento de los monitores**; no copies el diagnóstico de Java 21 como si fuera una limitación permanente.

Esto no es un modo nuevo de paralelizar CPU. Una aplicación que gasta su tiempo en cómputo intensivo sigue limitada por los núcleos. Los hilos virtuales son especialmente útiles cuando hay muchas tareas esperando I/O y puedes expresarlas con código bloqueante sencillo. Un thread virtual se monta en un hilo de plataforma portador; en muchas esperas puede desmontarse y dejar el portador a otro trabajo. Un bloqueo mientras permanece fijado puede impedir ese relevo, sin que el programa arroje una excepción.

## Aislar el mecanismo con dos grabaciones

En un JDK 21, este programa duerme 150 ms en un hilo virtual. Una vez lo hace con monitor; otra, con `ReentrantLock`. La espera simulada permite distinguir el sitio del bloqueo sin depender de una red real. Solo hay una tarea, así que la prueba **no mide escala ni contención entre peticiones**.

```java title="Pinning.java"
import java.time.Duration;
import java.util.concurrent.Executors;
import java.util.concurrent.locks.ReentrantLock;

public class Pinning {
  static final Object monitor = new Object();
  static final ReentrantLock lock = new ReentrantLock();

  public static void main(String[] args) throws Exception {
    boolean usarMonitor = args[0].equals("monitor");
    try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
      pool.submit(() -> {
        if (usarMonitor) {
          synchronized (monitor) { Thread.sleep(Duration.ofMillis(150)); }
        } else {
          lock.lock();
          try { Thread.sleep(Duration.ofMillis(150)); }
          finally { lock.unlock(); }
        }
        return Thread.currentThread().isVirtual();
      }).get();
    }
  }
}
```

```bash
java -XX:StartFlightRecording=filename=monitor.jfr,settings=profile Pinning.java monitor
java -XX:StartFlightRecording=filename=lock.jfr,settings=profile Pinning.java lock
jfr print --events jdk.VirtualThreadPinned monitor.jfr
jfr print --events jdk.VirtualThreadPinned lock.jfr
```

La interfaz `jfr print` viene con el JDK completo. Si en un entorno reducido solo tienes el runtime compatible, puedes leer la misma grabación con la API `jdk.jfr.consumer`:

```java title="LeerJfr.java"
import java.nio.file.Path;
import jdk.jfr.consumer.RecordingFile;
public class LeerJfr {
  public static void main(String[] args) throws Exception {
    for (var archivo : args) {
      var cuenta = RecordingFile.readAllEvents(Path.of(archivo)).stream()
        .filter(e -> e.getEventType().getName().equals("jdk.VirtualThreadPinned"))
        .peek(e -> System.out.println(archivo + " " + e.getDuration()))
        .count();
      System.out.println(archivo + ": " + cuenta);
    }
  }
}
```

Corre `java LeerJfr.java monitor.jfr lock.jfr`. **Qué se comprobó:** en OpenJDK 21.0.13.1, el lector encontró un evento de unos 150 ms en la grabación con monitor y cero en la de ReentrantLock. No se ejecutó la prueba en JDK 24 ni bajo carga. Java 21 típicamente tiene un umbral de 20 ms para capturar el evento con la configuración descrita por Oracle; consulta la configuración del registro si no coincide. Que no aparezca un evento **no** demuestra ausencia absoluta de pinning: podrías mirar una captura fuera de la ventana, un umbral diferente o una ruta que no recibió tráfico.

## Interpreta la pila, no solo el nombre del evento

Primero identifica el punto donde se estacionó el hilo: socket, sleep u otro recurso bloqueante. Luego sigue las llamadas hasta la sección que retiene una garantía de exclusión mutua. En una librería, el monitor puede corresponder a una llamada que tú no escribiste. La versión real del JDK y de la librería valen más que conocer el nombre del framework. Si hace falta, compara bajo la misma carga otra revisión compatible de la librería. No reemplaces por tu cuenta el mecanismo de sincronización de una dependencia.

La siguiente bifurcación importa: una llamada externa dentro de una sección crítica es más costosa que un simple cálculo rápido bajo un monitor. Si puedes copiar el estado mínimo bajo el bloqueo, soltarlo y luego hacer la llamada externa sin perder invariantes, ese cambio evita mantener la sección durante la espera. Pero no traslades una escritura de forma mecánica. Si una tarea puede cambiar el estado entre lectura y confirmación, puede ser necesario revalidar versión, delegar el trabajo a otra estructura o conservar la atomicidad con un mecanismo distinto. `ReentrantLock` puede resolver el pinning de este ejemplo en Java 21, pero **no deja de existir exclusión mutua**: las demás tareas que necesiten el mismo lock siguen esperando hasta que se libere.

### Qué cambia al ejecutar una versión nueva

La [JEP 491](https://openjdk.org/jeps/491) llegó en JDK 24 e hizo que los hilos virtuales puedan desmontarse en los casos de monitores que motivan la prueba de Java 21. El diagnóstico cambia: no atribuyas todo evento de pinning a `synchronized` en una versión reciente y revisa rutas con código nativo o callbacks cuando corresponda. La mejora no hace que un recurso exclusivo acepte varias tareas a la vez. Una carga serializada por diseño permanece serializada. Migrar de JDK agrega una matriz de compatibilidad de librerías y plataforma; es otra alternativa, no una orden de reescribir o actualizar de inmediato.

## Acepta la mejora solo si se conserva el trabajo útil

Para un servicio HTTP, compara la versión anterior y la candidata con las mismas peticiones, pool de base de datos y límites de recursos. Guarda tasa de respuestas correctas, p95 de latencia, bloqueos observados y peticiones pendientes. Si baja el conteo de eventos pero crecen timeouts de base de datos, moviste el cuello sin aumentar capacidad. Si abres miles de tareas que solo competirán por pocas conexiones, limita concurrencia cerca de ese recurso; no confíes en que una espera más barata se convierta en capacidad extra del backend. Un executor de hilos virtuales por tarea no es en sí mismo un limitador de peticiones hacia terceros.

Si una ruta tarda por un plan de base de datos deficiente, [leer filas y buffers en PostgreSQL](/posts/postgresql-explain-analyze-buffers/) puede aportar más que cambiar el modelo de concurrencia. Y si la ruta es un ensamblaje de I/O, vuelve a medir el camino completo, no solo un evento. El criterio para conservar el arreglo es que reduzca trabajo bloqueado o latencia con el mismo contrato funcional, no que el código nuevo contenga más llamadas asíncronas.


### Cómo elegir el punto de captura, antes de ajustar código

En una regresión posterior a una migración, conserva primero un registro de control del servicio antiguo con la carga que sí representa el fallo. En la versión con hilos virtuales, anota una ventana con pico lento, otra sin pico y el número de peticiones completas de cada una. Un solo evento de 150 ms sirve para demostrar el mecanismo del ejercicio; en producción te interesa si se repite, su duración acumulada y si coincide con los picos de espera. Agrupa por pila de llamada, no por identificador del hilo: cada tarea puede tener un hilo nuevo y la agrupación por ID disfraza un único sitio problemático como cientos de hechos sin relación. Lee también métricas de los recursos de abajo (pool de conexiones, el servicio aguas arriba y tareas en cola).

Para una hipótesis puntual, cambia solo un bloque y conserva un test que compruebe lo que ese bloqueo protegía. Si el bloque guardaba una estructura mutable, escribe un caso de dos tareas que actualicen la misma clave y comprueba que ninguna actualización se pierda. Si solo aislaba una llamada externa y un dato inmutable, la prueba puede enfocarse en transparencia de reintentos y manejo de interrupción. No copies `sleep(150)` a una prueba de saturación: el objetivo del ejemplo es generar un evento controlable, no reproducir la distribución de la red. Para una regresión de simultaneidad es mejor coordinar el comienzo con un mecanismo de prueba y medir resultados una vez que ambas tareas intentaron la operación.

### Señales para no cambiar hilos todavía

Si la carga saturaba CPU antes de que se acumularan esperas, los eventos de pinning no explican por sí mismos el pico. Si los errores aparecen solo al llegar al límite del pool de la base, aisla el pool antes de cuestionar cada monitor. Si observas una llamada lenta que no corre bajo ningún monitor en Java 21, mide ese servicio por separado y no conviertas una llamada de red lenta en un problema de sincronización. Un cambio defendible conserva corrección, explica dónde se liberó capacidad y muestra qué limitación queda, especialmente después de mover el lugar donde se hace el bloqueo.


### Monitor, semáforo y cola resuelven cosas distintas

Si la única intención del bloqueo era admitir hasta un número de llamadas externas, un semáforo sirve para expresar ese límite, en vez de hacer pasar a todas por un solo monitor. Elige y documenta qué ocurre al agotar el cupo: espera acotada, rechazo manejable o trabajo movido a una cola. Si el objetivo era que un contador y una colección cambiaran como una sola transacción lógica, un semáforo de varios permisos no conserva esa garantía. Y si el problema real es un hilo retenido dentro de un bloque sincronizado, añadir un semáforo por fuera puede reducir síntomas a costa de bajar capacidad, sin retirar la causa. El diseño conviene probarlo primero con dos tareas que comparten recurso y con otra que no lo comparte.

No tomes un evento de JFR como un permiso para desactivar sincronización. Ante una revisión de código, registra la ubicación del bloqueo y la invariante que está protegiendo, qué tareas esperan ese recurso, la versión de Java y por qué la operación bloqueante queda dentro o fuera del área. Así puedes discutir una alternativa concreta, como mover fuera del bloqueo la lectura remota y comprobar la versión del estado antes de publicar el resultado, en vez de responder al hallazgo con un cambio de tipos mecánico.

Fuentes: [hilos virtuales en Java 21](https://docs.oracle.com/en/java/javase/21/core/virtual-threads.html), [JEP 444](https://openjdk.org/jeps/444) y [JEP 491](https://openjdk.org/jeps/491).
