Si `CompletableFuture.orTimeout` vence, lo que terminó fue el futuro, no necesariamente el trabajo que lo alimentaba. Para limitar la espera de un solo consumidor sin cambiar el resultado que reciben los demás, una opción es `original.copy().orTimeout(...)`. Si lo que quieres es dejar de ocupar un hilo, una conexión o una consulta remota, necesitas una política de cancelación aparte y una operación que responda a ella.

En una prueba con OpenJDK 21.0.13.1, una copia del futuro venció mientras el trabajo seguía bloqueado. Al abrir la compuerta del laboratorio, el futuro original entregó el resultado. En la segunda mitad, una tarea distinta respondió a `Future.cancel(true)` porque estaba esperando en una operación interrumpible. Eso comprueba una diferencia local entre el resultado y el trabajo. No comprueba cancelación HTTP, SQL ni un plazo de exactamente 100 ms en producción.

## Identifica qué estás limitando

Imagina un servicio que arma una ficha con el inventario y una recomendación opcional. Pasado cierto plazo, puedes devolver la ficha sin recomendación. Eso libera al consumidor, pero el sistema de recomendaciones puede seguir usando recursos. Si el evento que vence también dispara un segundo intento, ahora puedes tener dos trabajos por una sola ficha. El primer registro de timeout no te dice si el primero todavía corre.

La [referencia de CompletableFuture](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/CompletableFuture.html) distingue varias operaciones:

| Necesidad | Operación | Qué no promete |
| --- | --- | --- |
| Que un hilo deje de esperar sin cambiar el futuro | `get(tiempo, unidad)` | Que el futuro termine o el productor se detenga |
| Que una etapa se complete con error al vencer | `orTimeout(tiempo, unidad)` | Que se interrumpa el productor |
| Que una etapa devuelva un reemplazo al vencer | `completeOnTimeout(valor, tiempo, unidad)` | Que el reemplazo provenga de la operación real |
| Pedir la interrupción de una tarea enviada a un ejecutor | `Future.cancel(true)` sobre el identificador de esa tarea | Que todo trabajo se detenga o que se reviertan efectos |

La distinción entre las dos primeras filas importa incluso al capturar excepciones. Si vence el límite de un `get(tiempo, unidad)`, ese llamado lanza `TimeoutException` y puedes volver a consultar el mismo futuro. Si `orTimeout` completó el futuro y luego llamas a `get`, el error del futuro aparece como causa de `ExecutionException`. Si usas `join`, se propaga como causa de `CompletionException`. En un sistema que registra excepciones, desempaqueta la causa solo donde conozcas el contrato; no clasifiques cualquier error de red como un timeout de la etapa.

## Cuidado con aplicar el plazo sobre el futuro que compartes

`orTimeout` devuelve el mismo `CompletableFuture` que modifica. Si una pantalla necesita responder rápido, pero otro consumidor usa el mismo original para poblar una caché en segundo plano, aplicar el plazo al original impone la decisión de la pantalla sobre ambos. Aunque el productor consiga el dato más tarde, no puede sustituir la terminación excepcional de ese futuro. Tampoco conviene llamar luego a `completeOnTimeout` sobre la misma instancia esperando convertir selectivamente el error en un valor: la primera terminación efectiva prevalece.

Con `original.copy().orTimeout(...)` creas una frontera explícita para el plazo de ese consumidor. La copia puede responder con error mientras el original sigue pendiente y después completa normalmente. La copia no inicia una segunda consulta ni crea una relación que detenga al productor cuando venza. Tampoco es una copia del dato devuelto: si el valor es un objeto mutable, debes resolver su propiedad y concurrencia por separado. Si hay muchos observadores con plazos distintos, crear vistas es razonable; asignar un temporizador a cada mínima transformación sin necesidad aumenta trabajo que no mejora el límite real de la operación.

Para un valor alternativo, usa una representación que conserve la diferencia semántica. Si la recomendación es opcional, “sin recomendación, venció el plazo” evita confundir el caso con “evaluado y sin resultados”. Un cero en inventario o un total monetario no son sustitutos seguros de un valor desconocido. Si la ficha termina en caché, decide si la respuesta degradada se guarda y cuánto puede vivir; de lo contrario un fallo transitorio se vuelve un dato aparentemente estable.

## Reproduce la diferencia sin medir carreras con un cronómetro

Guarda el archivo como `TimeoutDemo.java` y ejecuta `java TimeoutDemo.java` con el JDK 21. Las compuertas coordinan qué ha empezado y qué sigue impedido de terminar. El límite de cinco segundos en las esperas hace que una regresión falle en vez de colgar la prueba indefinidamente. El de 100 ms activa el comportamiento que queremos observar, no es una medición de precisión del planificador.

```java
import java.util.concurrent.*;

public class TimeoutDemo {
  static void check(boolean ok) {
    if (!ok) throw new AssertionError();
  }

  public static void main(String[] args) throws Exception {
    try (var worker = Executors.newSingleThreadExecutor()) {
      var started = new CountDownLatch(1);
      var release = new CountDownLatch(1);
      var finished = new CountDownLatch(1);
      var original = CompletableFuture.supplyAsync(() -> {
        started.countDown();
        try {
          release.await();
          return "resultado";
        } catch (InterruptedException e) {
          Thread.currentThread().interrupt();
          throw new CompletionException(e);
        } finally {
          finished.countDown();
        }
      }, worker);
      try {
        check(started.await(5, TimeUnit.SECONDS));
        var view = original.copy().orTimeout(100, TimeUnit.MILLISECONDS);
        try {
          view.get(5, TimeUnit.SECONDS);
          throw new AssertionError("La vista no venció");
        } catch (ExecutionException e) {
          check(e.getCause() instanceof TimeoutException);
        }
        check(!original.isDone() && finished.getCount() == 1);
        System.out.println("vista vencida; original activo");
      } finally {
        release.countDown();
      }
      check("resultado".equals(original.get(5, TimeUnit.SECONDS)));
      System.out.println("original recuperó el resultado");

      var running = new CountDownLatch(1);
      var blocked = new CountDownLatch(1);
      var interrupted = new CountDownLatch(1);
      var task = worker.submit(() -> {
        running.countDown();
        try {
          blocked.await();
        } catch (InterruptedException e) {
          interrupted.countDown();
          Thread.currentThread().interrupt();
        }
      });
      try {
        check(running.await(5, TimeUnit.SECONDS));
        check(task.cancel(true));
        check(interrupted.await(5, TimeUnit.SECONDS));
        System.out.println("Future.cancel(true): interrupción observada");
      } finally {
        blocked.countDown();
      }
    }
  }
}
```

La salida observada fue:

```text
vista vencida; original activo
original recuperó el resultado
Future.cancel(true): interrupción observada
```

En la primera mitad, el chequeo doble evita una conclusión a partir de una sola bandera. Verifica que el original aún no está terminado y que su bloque `finally` sigue sin ejecutarse al vencer la vista. El resultado posterior comprueba que la operación sí puede terminar con éxito después del plazo del consumidor. En la segunda, registrar que `cancel(true)` devolvió `true` no sería suficiente: la compuerta `interrupted` confirma que en ese hilo se observó la interrupción. Ese evento no certifica que un sistema externo deshizo una acción. Si necesitas confirmar que una limpieza específica terminó, registra otra señal al final de esa limpieza y espera esa señal con su propio límite.

No reemplaces la compuerta por un `sleep` que suponga que el hilo arrancó en cierto tiempo. En una máquina ocupada, podrías estar cancelando una tarea que aún no empezó, una conducta válida pero distinta de la que quieres probar. Prueba esos dos caminos por separado. También vale la pena probar la carrera entre el éxito y el vencimiento: lo importante es que la aplicación seleccione un único resultado, no que siempre gane una rama al borde exacto del reloj.

## Conserva el identificador del trabajo si necesitas cancelarlo

`CompletableFuture.cancel(true)` no usa la interrupción para controlar el procesamiento. Para una tarea iniciada mediante `ExecutorService.submit`, conserva el `Future` que entrega el ejecutor si necesitas pedir su cancelación. La [interfaz Future](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/Future.html) describe `mayInterruptIfRunning` como un intento sobre una tarea ya iniciada, no como una promesa de que deje de existir. La tarea debe atender una interrupción, respetar su propio plazo o consultar una señal de cancelación. Si atrapa `InterruptedException` solo para registrar una línea y continuar, la cancelación puede quedar reducida a un estado en el objeto que mira el consumidor.

Distingue también entre cancelación de uno y cancelación de todos. Si diez solicitudes comparten una carga de caché, el plazo de una vista no debería cancelar la carga de los otros nueve. El dueño de la carga puede cancelarla si dejó de ser útil para todos o si alcanzó un plazo propio, según el diseño. En cambio, si el trabajo pertenece exclusivamente a una solicitud y no tiene valor después de su cierre, tiene sentido que el dueño de esa solicitud envíe la señal al productor. Define esa relación antes de encadenar `whenComplete`: de otro modo terminarás conectando automáticamente señales que tienen dueños distintos.

En un trabajo remoto, la interrupción local y la terminación remota son dos hechos. Consulta si tu cliente ofrece un límite por solicitud, una operación explícita de cancelación o un mecanismo de cierre seguro de recursos. Implementa el límite lo más cerca posible del recurso que quieres proteger. Limitar solo la espera en la capa que arma la respuesta puede mantener transacciones o conexiones ocupadas bajo carga. De forma simétrica, cancelar un trabajo local después de enviar una orden no implica que el servidor nunca la ejecutó. Si el segundo intento puede repetir efectos, define idempotencia o verificación del resultado antes de habilitar el reintento.

## Da un presupuesto a la cadena completa

Supón que el consumidor tiene 500 ms y que dos consultas se hacen en serie. Dar 500 ms a cada consulta no respeta el objetivo de la cadena. Anota el plazo total al entrar y calcula el tiempo restante antes de admitir cada paso. En un proceso puedes basar ese cálculo en un reloj monotónico para medir intervalos; no uses un reloj de pared que pueda saltar. Para una llamada remota, usa el mecanismo de presupuesto del cliente o protocolo si existe. No envíes como plazo absoluto a otra máquina una lectura monotónica local: esos valores no comparten origen.

Reserva tiempo para ensamblar la respuesta, liberar los recursos o elegir una degradación. Si un paso opcional ya no cabe, omitirlo antes de encolarlo es distinto de arrancarlo y descartarlo al finalizar. Eso ayuda más que convertir todos los métodos en operaciones con un timeout decorativo. No presupongas que un temporizador garantiza un límite duro: el hilo que atiende el error, el ejecutor y el servicio remoto pueden estar congestionados. En especial, evita meter una operación bloqueante en una continuación que pueda ejecutarse de forma síncrona en el hilo que completa el futuro; las continuaciones costosas necesitan su propio contexto y límites.

Observa tres resultados separados: el consumidor dejó de esperar, se pidió cancelar el trabajo y el trabajo dejó de ocupar el recurso. Si el primero sube sin los otros, tienes un problema de limpieza o de capacidad, no necesariamente algo que vaya a mejorar con un plazo más corto. La prueba de esta guía solo cubre el comportamiento de Java en memoria. En tu integración agrega una comprobación para el componente que te interesa, por ejemplo si una conexión vuelve al pool después de abandonar la solicitud o si se evita admitir un segundo intento cuando el estado del primero es indeterminado.

## Convierte estas diferencias en pruebas del servicio

Para una ficha con recomendación opcional, prepara un doble que permita abrir o cerrar la respuesta a voluntad. En el primer caso entrega la recomendación antes del vencimiento y verifica que no se use el sustituto. En el segundo bloquea el productor hasta que el endpoint responda: la ficha debe ser válida, el dato omitido debe identificarse y el registro debe distinguir el vencimiento del fallo del proveedor. Después libera el doble y verifica que el dato tardío no intente completar por segunda vez la respuesta. Si también hay una caché, inspecciónala aparte según su contrato: podría ser correcto que reciba la recomendación después de que la pantalla haya contestado.

Para una orden exclusiva, prueba un control adicional: primero obliga a la operación a quedar en cola y cancélala antes de abrir el ejecutor trabajador; después repite con la operación ya iniciada y confirma la señal de limpieza. Conserva un identificador de prueba desde la admisión hasta la liberación del recurso para no atribuirle a una orden la cancelación de otra. Si el evento final solo confirma la interrupción, no cambies el nombre a «recurso liberado» sin observarlo. Cuando uses métricas de producción, agrega resultados de cada fase en contadores separados y evita usar identificadores individuales como etiquetas; los eventos correlacionados pueden quedarse en trazas de diagnóstico.

Ese conjunto detecta dos regresiones que el caso feliz no encuentra: que un nuevo plazo sobre el original deje sin dato a otros consumidores y que un cambio de adaptador haga que la cancelación solo complete una promesa de cara al cliente. Elige primero cuál de esos contratos ofrece tu servicio; luego documenta la señal que demuestra cada uno.

## Fuentes

- [Java SE 21: CompletableFuture](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/CompletableFuture.html)
- [Java SE 21: Future](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/Future.html)
