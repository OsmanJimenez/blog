Cuando ocho solicitudes consultan una configuración que todavía no está en memoria, el código más intuitivo —buscarla, calcularla y guardarla— puede iniciar ocho cálculos simultáneos. Cambiar `HashMap` por `ConcurrentHashMap` evita acceder a una colección no diseñada para la concurrencia, pero no vuelve atómica una secuencia compuesta de operaciones. Para coordinar la creación de un valor por clave, Java ofrece `computeIfAbsent`. Su utilidad tiene límites: no garantiza ejecutar una función una sola vez durante toda la vida de la aplicación y no convierte una llamada de red en una transacción distribuida.

El problema que vamos a resolver es una caché local para valores cuya construcción resulta más cara que una búsqueda, no el almacenamiento definitivo de datos. La distinción importa: un mapa concurrente puede proteger su asociación clave-valor y aun así permitir errores en la política de caducidad, en la inicialización del valor o en su uso por múltiples hilos.

En el laboratorio se utilizó OpenJDK 21.0.13.1. Ocho hilos accedieron a la misma clave ausente y se observó una ejecución de la función de construcción. Se verificaron, además, la eliminación y recarga, el retorno nulo y las excepciones. Son pruebas funcionales de un contrato; no constituyen un benchmark de rendimiento.

## La carrera que no desaparece al cambiar de mapa

Pensemos en un servicio de configuración de colores para una aplicación. Un método recibe el nombre de un tema y devuelve una representación inmutable que se construye localmente a partir de una plantilla.

```java
String resolve(String theme) {
    String result = cache.get(theme);
    if (result == null) {
        result = compileTheme(theme);
        cache.put(theme, result);
    }
    return result;
}
```

La llamada a `get` es segura sobre un `ConcurrentHashMap`. La llamada a `put` también es segura. El intervalo entre ellas sigue abierto. Un hilo puede observar la ausencia, empezar a construir el tema y quedar suspendido. Otro hilo observa la misma ausencia y termina su propia construcción antes de que el primero vuelva a ejecutarse. Ambos resultados pueden ser válidos y, aun así, haber desperdiciado trabajo.

Cuando la construcción es determinista y barata, la duplicación quizá no sea un problema serio. Pero si se inicializa un objeto con recursos, se lee un archivo o se consulta otro servicio, la diferencia entre una y ocho ejecuciones deja de ser insignificante. Una implementación así también puede sustituir un objeto ya devuelto a otro hilo. Si ese objeto es mutable, diferentes consumidores podrían terminar modificando instancias distintas creyendo compartir una sola.

Un `putIfAbsent` ayuda cuando el valor se construye antes de intentar instalarlo. Permite decidir qué objeto gana, pero no evita el coste de construir los que pierden. Es una alternativa cuando la construcción paralela se considera aceptable y no tiene efectos externos. No es equivalente a posponer el cálculo hasta que se necesita.

## El contrato real de computeIfAbsent

La forma directa para el caso de configuración es:

```java
private final ConcurrentHashMap<String, String> cache =
    new ConcurrentHashMap<>();

String resolve(String theme) {
    return cache.computeIfAbsent(theme, this::compileTheme);
}
```

En `ConcurrentHashMap`, la búsqueda y el establecimiento de la asociación se realizan de manera atómica para esta operación. Si ya existe un valor, la función no se invoca. Si falta, intenta obtener un valor; cuando devuelve un valor no nulo, lo asocia a la clave. En caso de excepción no se establece la asociación. Un retorno nulo tampoco introduce una entrada.

Esta última característica explica por qué no es correcto usar `null` para almacenar permanentemente la ausencia de un dato remoto. El mapa no permite claves o valores nulos. Si la función devuelve `null`, la siguiente solicitud vuelve a encontrar una clave ausente y podría repetir el mismo trabajo. Una ausencia conocida puede representarse por un objeto explícito, como un `Optional`, pero solo si las reglas de negocio permiten recordarla durante un periodo.

Es útil clasificar por separado los fallos temporales y las ausencias definitivas. Si una lectura falla porque el almacén externo está indisponible, guardarla como una ausencia conocida puede ocultar un incidente después de la recuperación. Si no se guarda absolutamente nada, el siguiente grupo de solicitudes puede golpear de nuevo al servicio caído. Un presupuesto de reintentos, un límite de concurrencia o una pausa temporal controlada permiten gestionar ese caso sin confundir el fallo con un resultado legítimo. La asociación en memoria no proporciona por sí sola ninguna de esas políticas.

El contrato está definido por la implementación concreta. La interfaz `Map` no ofrece por defecto las mismas garantías en todos sus métodos de cálculo. Reemplazar la declaración del campo por una abstracción está bien cuando se controla la implementación; no se debe atribuir a cualquier implementación de `Map` el comportamiento específico documentado por `ConcurrentHashMap`.

Hay otra restricción importante: la función de cálculo debe ser breve y no intentar actualizar el mismo mapa mientras se ejecuta. Las actualizaciones concurrentes pueden esperar a que termine. Intentar resolver recursivamente una clave construyendo un grafo de dependencias dentro del mapa puede producir dependencias circulares; una actualización recursiva que el mapa detecte y que no pueda completar se puede traducir en una `IllegalStateException`. La estrategia correcta para un grafo complicado consiste en resolver sus dependencias fuera del mecanismo de asociación, con control explícito de ciclos.

## Un laboratorio con ocho hilos

Este ejemplo obliga a los ocho participantes a llegar al punto de partida antes de liberarlos. No supone que las instrucciones del procesador ocurran exactamente al mismo tiempo; el objetivo es permitir competencia sobre la misma clave sin depender de temporizadores arbitrarios.

```java
import java.util.ArrayList;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

public class ConcurrentDemo {
    public static void main(String[] args) throws Exception {
        var cache = new ConcurrentHashMap<String, String>();
        var calls = new AtomicInteger();

        try (var pool = Executors.newFixedThreadPool(8)) {
            var ready = new CountDownLatch(8);
            var start = new CountDownLatch(1);
            var results = new ArrayList<Future<String>>();

            for (int i = 0; i < 8; i++) {
                results.add(pool.submit(() -> {
                    ready.countDown();
                    start.await();
                    return cache.computeIfAbsent("blue", key -> {
                        calls.incrementAndGet();
                        return "value";
                    });
                }));
            }

            ready.await();
            start.countDown();
            for (var result : results) {
                if (!result.get().equals("value")) {
                    throw new AssertionError();
                }
            }
            if (calls.get() != 1) {
                throw new AssertionError(calls.get());
            }

            cache.remove("blue");
            cache.computeIfAbsent("blue", key -> {
                calls.incrementAndGet();
                return "again";
            });
            if (calls.get() != 2) throw new AssertionError();

            if (cache.computeIfAbsent("null", key -> null) != null
                    || cache.containsKey("null")) {
                throw new AssertionError();
            }

            try {
                cache.computeIfAbsent("fail", key -> {
                    throw new IllegalStateException("failure");
                });
                throw new AssertionError();
            } catch (IllegalStateException expected) {
                if (cache.containsKey("fail")) {
                    throw new AssertionError();
                }
            }
            System.out.println("Prueba completada");
        }
    }
}
```

Se puede reproducir guardando el ejemplo en `ConcurrentDemo.java` y ejecutando `java ConcurrentDemo.java` con JDK 21. El laboratorio comprobó que los ocho resultados contenían el mismo valor esperado y el contador de construcciones era uno. Después de quitar la asociación, una nueva consulta aumentó el contador a dos. La entrada cuyo cálculo devolvió nulo quedó ausente, al igual que la entrada cuyo cálculo lanzó una excepción.

Esto no demuestra que la función solo vaya a ejecutarse una vez en producción. Demuestra qué sucede bajo esas condiciones específicas. Una aplicación puede borrar entradas, reiniciarse, usar varias instancias, recibir excepciones o crear un nuevo mapa. Cada evento cambia el alcance temporal de la garantía. Un contador global de llamadas tampoco demostraría que otros procesos de la aplicación no estén haciendo la misma consulta simultáneamente.

## El valor también tiene un contrato de concurrencia

El mapa protege la asociación del objeto. No convierte en seguros todos los métodos de ese objeto. Consideremos un índice de etiquetas:

```java
var index = new ConcurrentHashMap<String, Set<String>>();

index.computeIfAbsent("frontend", key -> new HashSet<>())
     .add("css");
```

La inicialización del conjunto resulta coordinada, pero el `HashSet` se modifica fuera de la operación del mapa. Si varios hilos reciben el mismo conjunto y lo modifican sin coordinación, permanece una carrera. En este caso interesa seleccionar una estructura concurrente también para el valor.

```java
var index = new ConcurrentHashMap<String, Set<String>>();

index.computeIfAbsent("frontend",
    key -> ConcurrentHashMap.newKeySet()).add("css");
```

Esto resuelve la concurrencia de los cambios del conjunto individual. Aun así, no garantiza una instantánea coherente de todos los conjuntos del mapa. Si se quiere trasladar una etiqueta de un grupo a otro de forma indivisible, por ejemplo, son dos modificaciones con un requisito adicional. Una lectura durante el traslado puede observar ambas o ninguna, dependiendo de cómo se realice.

Una opción diferente es almacenar valores inmutables y sustituirlos mediante una actualización atómica por clave. Las escrituras pueden asignar un coste extra de copia, pero los lectores nunca modifican la instancia compartida. Para una configuración que cambia poco y se consulta mucho, esta propiedad simplifica el diseño. Para listas enormes actualizadas constantemente, la copia completa en cada operación podría ser demasiado cara.

## Cálculo lento: publicar una promesa o usar una caché especializada

No siempre conviene ejecutar una consulta remota lenta dentro de `computeIfAbsent`. Un patrón consiste en almacenar un `CompletableFuture` que represente el cálculo en curso, en lugar del resultado definitivo. La función que instala la promesa puede ser rápida. Los consumidores esperan o encadenan etapas sin tener que empezar cada uno su propia consulta.

Si se adopta este diseño, hay que definir quién inicia la tarea, cuál es su ejecutor, cómo se gestionan los errores y cuándo se retira la promesa fallida. La siguiente es una versión deliberadamente limitada: utiliza `putIfAbsent` para publicar un marcador y entrega el trabajo a un ejecutor solo si fue quien instaló ese marcador.

```java
CompletableFuture<String> load(String key) {
    var candidate = new CompletableFuture<String>();
    var previous = inFlight.putIfAbsent(key, candidate);
    if (previous != null) return previous;

    try {
        executor.execute(() -> {
            try {
                candidate.complete(loadFromSource(key));
            } catch (Exception failure) {
                candidate.completeExceptionally(failure);
            } finally {
                inFlight.remove(key, candidate);
            }
        });
    } catch (RejectedExecutionException failure) {
        candidate.completeExceptionally(failure);
        inFlight.remove(key, candidate);
    }
    return candidate;
}
```

Aquí `inFlight` contendría futuros solo mientras se ejecuta una carga. La eliminación condicional evita retirar accidentalmente un marcador distinto. El fragmento no fue ejecutado en el laboratorio y no pretende cubrir agotamiento de recursos, errores fatales de la JVM o cancelación por consumidor. Particularmente, devolver el mismo futuro mutable a todos los consumidores permite que uno intente cancelarlo y afecte a los demás. En una API de producción se puede devolver una etapa que no exponga la promesa compartida e implementar explícitamente la contratación del tiempo límite.

Conviene distinguir una caché de resultados de una tabla de solicitudes en vuelo. Si el valor se elimina tras completar la promesa, una consulta posterior repite la carga. Si se queda indefinidamente, aparecen caducidad y consumo de memoria. Ambas estrategias pueden convivir, pero cada una responde a una necesidad distinta.

Para aplicaciones con vencimiento, tamaño máximo, estadísticas y expulsión, una biblioteca de caché con esos contratos puede ser más adecuada que una implementación manual. Caffeine, por ejemplo, documenta políticas de expulsión por tamaño o tiempo y mecanismos específicos para cargas. Añade una dependencia y exige comprender su política, pero evita construir desde cero funciones esenciales de una caché real.

## Qué medir antes de decidir

El diagnóstico de una duplicación debe contar solicitudes de carga iniciadas, no únicamente llamadas al método de búsqueda. Una capa de caché puede recibir diez mil lecturas y tener muy pocas cargas reales. Registrar ambos eventos por categorías de clave no sensibles ayuda a distinguir baja reutilización de duplicación concurrente.

Para estudiar contención, se puede usar una prueba de integración con datos controlados y observar latencias de carga y espera. Java Flight Recorder permite explorar bloqueos y actividad de hilos cuando hay un problema reproducible; el análisis de [hilos virtuales y pinning](/posts/java-21-virtual-threads-pinning-jfr/) describe otro caso en que las esperas no deben suponerse sin medirlas. Evita concluir que cambiar a hilos virtuales corrige automáticamente una operación redundante.

Una alternativa es coordinar la carga externamente. Si la aplicación tiene varias réplicas, cada mapa local es independiente. Si el requisito exige que una acción se aplique una sola vez entre procesos, el problema corresponde a la persistencia o a un sistema de coordinación externo. Para operaciones HTTP con consecuencias, una clave de idempotencia persistida aborda una cuestión distinta, como explica [idempotencia con Spring y PostgreSQL](/posts/idempotencia-http-post-spring-postgresql/).

El cambio más seguro es comenzar por formular la garantía: una construcción por clave ausente dentro de una instancia, mientras la asociación válida permanezca. Después se revisan los efectos de la función, la naturaleza del objeto compartido, el vencimiento y la coordinación entre procesos. `computeIfAbsent` es una herramienta precisa para la primera parte. No necesita cargar con todas las demás.
