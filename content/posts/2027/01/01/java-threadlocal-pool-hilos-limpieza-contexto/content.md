Un `ThreadLocal` separa valores entre hilos, no entre solicitudes. Si el servidor reutiliza un hilo para atender dos tareas consecutivas y la primera deja un contexto sin limpiar, la segunda puede leerlo. Para un contexto de solicitud instalado en el trabajador, la solución fundamental es retirar su valor en un bloque `finally` del mismo hilo, tanto cuando la tarea termina bien como cuando lanza una excepción.

El problema afecta identificadores de correlación, idioma, preferencias u otro estado por operación. Encontrar una identidad anterior no legitima ninguna autorización. Reproduciremos la contaminación con solicitudes sintéticas, sin medir rendimiento ni memoria de producción.

## El límite de una solicitud no es el límite del hilo

Un campo `static final ThreadLocal<String>` comparte la referencia a la variable, no su valor: cada hilo mantiene su propia asociación.

La [API de ThreadLocal en Java 21](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/ThreadLocal.html) especifica que `set`, `get` y `remove` operan sobre el valor del hilo actual. No existe una relación automática con el final de una solicitud HTTP, con la finalización de un `Runnable` ni con el cumplimiento de una promesa.

Si A escribe un identificador y B, sin identificador, omite escribir uno, B puede leer el valor de A en el mismo trabajador. Una prueba que siempre instala el contexto puede no detectar el fallo. Esta contaminación no requiere carreras ni tareas simultáneas.

## Laboratorio reproducible: una tarea termina y su estado permanece

El archivo se ejecutó en **OpenJDK 21.0.13.1**, distribución Debian, VM de 64 bits, con un solo trabajador de plataforma. Cada envío espera su `Future` con un límite de cinco segundos: una protección de la prueba, no una medición.

Según [Executors](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/Executors.html), un fallo que termine el trabajador puede causar su reemplazo. Comparamos los objetos `Thread`, no nombres, y usamos `submit(Callable)` para recuperar el error mediante `Future.get()`.

Guarda el archivo completo como `ThreadLocalPoolLab.java`. Las comprobaciones lanzan `AssertionError` explícitamente; no dependen de activar `-ea`.

```java title="ThreadLocalPoolLab.java"
import java.util.Objects;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

public class ThreadLocalPoolLab {
    private static final ThreadLocal<String> REQUEST = new ThreadLocal<>();
    private static final InheritableThreadLocal<String> INHERITED =
            new InheritableThreadLocal<>();
    private static final AtomicInteger CHECKS = new AtomicInteger();

    record Observation(Thread worker, String value) {}

    static Observation read() {
        return new Observation(Thread.currentThread(), REQUEST.get());
    }

    static void check(boolean condition, String name) {
        if (!condition) throw new AssertionError(name);
        CHECKS.incrementAndGet();
        System.out.println("OK " + name);
    }

    static <T> T task(ExecutorService pool, Callable<T> body) throws Exception {
        return pool.submit(body).get(5, TimeUnit.SECONDS);
    }

    static Observation unsafe(String id, boolean fail) {
        if (id != null) REQUEST.set(id);
        if (fail) throw new IllegalStateException("fallo sintetico");
        return read();
    }

    static Observation safe(String id, boolean fail) {
        try {
            if (id == null) REQUEST.remove();
            else REQUEST.set(id);
            if (fail) throw new IllegalStateException("fallo sintetico");
            return read();
        } finally {
            REQUEST.remove();
        }
    }

    static void expectedFailure(ExecutorService pool, Callable<Observation> body)
            throws Exception {
        try {
            task(pool, body);
            throw new AssertionError("faltaba excepcion");
        } catch (ExecutionException ex) {
            check(ex.getCause() instanceof IllegalStateException,
                    "se conserva la excepcion de tarea");
        }
    }

    static <T> T nested(String id, Callable<T> body) throws Exception {
        Objects.requireNonNull(id);
        String previous = REQUEST.get();
        try {
            REQUEST.set(id);
            return body.call();
        } finally {
            if (previous == null) REQUEST.remove();
            else REQUEST.set(previous);
        }
    }

    public static void main(String[] args) throws Exception {
        try (var pool = Executors.newSingleThreadExecutor(
                Thread.ofPlatform().name("worker-lab").factory())) {
            Observation a = task(pool, () -> unsafe("REQ-A", false));
            check(Objects.equals(a.value(), "REQ-A"), "A escribe su contexto");

            // Esto limpia el hilo que entrega tareas, no el worker.
            REQUEST.remove();
            Observation b = task(pool, () -> unsafe(null, false));
            check(a.worker() == b.worker(), "A y B usan el mismo Thread");
            check(Objects.equals(b.value(), "REQ-A"), "B observa residuo de A");

            expectedFailure(pool, () -> unsafe("REQ-ERROR", true));
            Observation c = task(pool, ThreadLocalPoolLab::read);
            check(a.worker() == c.worker(), "mismo worker despues del fallo");
            check(Objects.equals(c.value(), "REQ-ERROR"), "residuo de la excepcion");

            // El límite corregido neutraliza incluso el estado anterior.
            Observation reset = task(pool, () -> safe(null, false));
            check(reset.value() == null, "entrada sin contexto queda limpia");

            Observation d = task(pool, () -> safe("REQ-D", false));
            check(Objects.equals(d.value(), "REQ-D"), "D ve su propio contexto");
            Observation e = task(pool, ThreadLocalPoolLab::read);
            check(e.worker() == a.worker(), "no se reemplaza el worker al limpiar");
            check(e.value() == null, "sin residuo despues de retorno normal");

            expectedFailure(pool, () -> safe("REQ-E", true));
            Observation f = task(pool, ThreadLocalPoolLab::read);
            check(f.value() == null && f.worker() == a.worker(),
                    "sin residuo tras excepcion en el mismo worker");

            task(pool, () -> {
                AtomicInteger calls = new AtomicInteger();
                ThreadLocal<String> sample = ThreadLocal.withInitial(
                        () -> "INIT-" + calls.incrementAndGet());
                try {
                    check(Objects.equals(sample.get(), "INIT-1"), "inicializador");
                    sample.set(null);
                    check(sample.get() == null && calls.get() == 1,
                            "set(null) no reinicializa");
                    sample.remove();
                    check(Objects.equals(sample.get(), "INIT-2"),
                            "remove permite reinicializar");
                } finally {
                    sample.remove();
                }
                return null;
            });

            task(pool, () -> nested("EXTERIOR", () -> {
                try {
                    nested("INTERIOR", () -> {
                        check(Objects.equals(REQUEST.get(), "INTERIOR"),
                                "ambito interior");
                        throw new IllegalStateException("fallo interior");
                    });
                    throw new AssertionError("faltaba fallo interior");
                } catch (IllegalStateException expected) {
                    check(Objects.equals(REQUEST.get(), "EXTERIOR"),
                            "se restaura el contexto exterior");
                }
                return null;
            }));
            check(task(pool, ThreadLocalPoolLab::read).value() == null,
                    "sin residuo al salir del ambito exterior");
        }

        INHERITED.set("CREACION");
        try (var pool = Executors.newSingleThreadExecutor(
                Thread.ofPlatform().name("inherit-lab").factory())) {
            record Inherited(Thread worker, String value) {}
            Inherited first = task(pool, () -> new Inherited(
                    Thread.currentThread(), INHERITED.get()));
            check(Objects.equals(first.value(), "CREACION"),
                    "valor heredado al crear worker");
            INHERITED.set("OTRA-SOLICITUD");
            Inherited second = task(pool, () -> new Inherited(
                    Thread.currentThread(), INHERITED.get()));
            check(first.worker() == second.worker(), "worker heredable reutilizado");
            check(Objects.equals(second.value(), "CREACION"),
                    "no se hereda de nuevo al enviar tarea");
            INHERITED.remove();
            check(Objects.equals(task(pool, INHERITED::get), "CREACION"),
                    "remove en padre no limpia worker");
            task(pool, () -> { INHERITED.remove(); return null; });
            check(task(pool, INHERITED::get) == null, "limpieza en worker heredable");
        } finally {
            INHERITED.remove();
        }

        System.out.println("VERIFICACIONES=" + CHECKS.get());
    }
}
```

```bash
java ThreadLocalPoolLab.java
```

En el entorno probado, el resultado final fue `VERIFICACIONES=23`. Resumimos las observaciones más importantes, sin IDs de hilo dependientes de una máquina ni métricas inventadas:

| Caso comprobado | Valor leído o comportamiento |
| --- | --- |
| A escribe su propio contexto | REQ-A |
| B no escribe ninguno, mismo hilo | REQ-A |
| La tarea defectuosa lanza excepción | ExecutionException con causa original |
| La siguiente tarea lee en el mismo hilo | REQ-ERROR |
| Entrada corregida sin identificador | null |
| D instala su contexto y retorna | REQ-D |
| Tarea siguiente al retorno normal | null |
| Tarea siguiente a la excepción corregida | null |

El primer `remove()` ocurre en el hilo que envía trabajo, no en el trabajador. B sigue observando A. Evitamos un falso éxito por reemplazo del trabajador: comprobamos identidad en los puntos críticos, incluso tras recuperar el error. El [contrato de ExecutorService](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/ExecutorService.html) establece orden de memoria entre envío, ejecución y recuperación del resultado; no define limpieza por tarea.

## Instala y limpia el contexto en quien ejecuta el trabajo

En el método `safe`, la instalación ocurre dentro del mismo `try` cuyo `finally` ejecuta `remove()`. La operación puede retornar o lanzar una excepción; ambas rutas recorren el bloque de limpieza. El ejemplo admite que un identificador ausente significa ejecutar la tarea sin ese contexto. Por eso elimina cualquier valor antes de entrar a una operación sin identificador.

La doble protección tiene dos propósitos diferentes:

- Al entrar, una solicitud incompleta no puede reutilizar el dato encontrado en el trabajador.
- Al salir, la operación no deja su propia identidad a la siguiente tarea.

Ambas medidas son necesarias: no todos los trabajos pasan por el mismo filtro. Si un endpoint exige contexto autenticado, rechaza la entrada inválida en lugar de continuar sin él.

Un filtro sincrónico puede bastar si el trabajo ocurre en su hilo. Si envía trabajo asincrónico, instala y limpia dentro de la tarea receptora. Respeta el ciclo de vida de las bibliotecas.

No borres variables de bibliotecas mediante reflexión. Un hook del executor se limita a tareas que lo atraviesan; no cubre todas las fronteras de la aplicación.

:::caution
La prueba recorre terminación normal y excepción de Java. No demuestra que un trabajo bloqueado o que ignore una interrupción se limpie inmediatamente al solicitar su cancelación. El bloque `finally` se ejecuta cuando el flujo sale del ámbito protegido; una solicitud de cancelación no garantiza ese instante.
:::

Para distinguir el vencimiento de un tiempo de espera de la finalización efectiva de una operación, consulta [CompletableFuture: timeout y cancelación](/posts/java-completablefuture-timeout-cancelacion/). Esa diferencia también importa para saber cuándo se libera un contexto.

## remove y set(null) no expresan el mismo ciclo de vida

El laboratorio usa `withInitial` con un proveedor que incrementa un contador para revelar si se invoca de nuevo:

| Operación | Lectura posterior | Invocaciones del inicializador |
| --- | --- | ---: |
| Primer get() | INIT-1 | 1 |
| set(null), luego get() | null | 1 |
| remove(), luego get() | INIT-2 | 2 |

La API permite reinicializar la variable tras retirarla; eso importa para proveedores que crean objetos o consultan estado.

Para solicitudes, nulo significa ausencia de identificador; no inspeccionamos estructuras internas de la JVM ni inferimos su estado a partir de una lectura nula.

En `nested` la operación exterior sigue activa. Retirar el valor al salir de la suboperación destruiría su contexto. Guardamos y restauramos el anterior en `finally`, o retiramos si antes no había identificador.

El patrón supone cadenas no nulas o ausencia representada por nulo. No restaura todos los estados posibles de variables con inicializadores o con nulo como dato explícito.

## El recolector de basura no representa el final de una solicitud

El [Developer Guide de Java sobre variables locales al hilo](https://docs.oracle.com/en/java/javase/21/core/thread-local-variables.html) explica que el runtime puede conservar el dato más allá de su necesidad si el programa omite retirarlo. Un pool que mantiene trabajadores vivos durante mucho tiempo extiende el período en que esa referencia puede persistir. Solicitar una recolección no es una API para convertir el fin de cada tarea en una frontera de contexto.

Existen dos síntomas que conviene separar:

- Contaminación lógica: la operación siguiente usa un dato incorrecto. Está demostrada por las lecturas del laboratorio.
- Retención de objetos: el contexto conserva objetos que ya no necesita la aplicación. Es un riesgo documentado; no hemos medido su tamaño, raíces de retención, heap ni impacto en pausas de GC.

Usar identificadores pequeños e inmutables reduce lo que transportas, pero no corrige su ciclo de vida. Tampoco es válido extrapolar esta prueba a megabytes liberados bajo tráfico real.

## InheritableThreadLocal no propaga cada entrega a un pool

La última prueba materializa otro trabajador mientras el hilo principal tiene CREACION. Después cambia a OTRA-SOLICITUD, pero el mismo trabajador retorna CREACION. La retirada en el padre no lo modifica; la limpieza desde el propio trabajador sí.

Según la [API de InheritableThreadLocal](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/InheritableThreadLocal.html), la transmisión del valor inicial tiene lugar al crear el hilo hijo. No es un mecanismo que copie el contexto cada vez que se presenta un `Callable`. La implementación predeterminada de `childValue` devuelve el valor del padre; eso tampoco implica una copia profunda de un objeto mutable. Si compartes objetos modificables entre hilos, necesitas su propia política de concurrencia.

No dependas del instante en que el pool crea los trabajadores: puede conservar una identidad inicial durante varias tareas.

## Si el trabajo cruza una frontera asincrónica, haz visible el traslado

Al enviar trabajo, captura el identificador en un valor inmutable y pásalo como argumento. Si una API requiere contexto local al hilo, instala y retira alrededor del trabajo receptor.

Define qué valores se transmiten, qué ocurre si faltan y quién los limpia. Una referencia final no vuelve inmutable todo un objeto. En una integración que redacta un log, por ejemplo, registra el identificador sintético esperado en la prueba y compara la salida con el remitente de cada tarea. No imprimas todo el contexto del hilo para diagnosticar el problema: podrías convertir una contaminación interna en datos persistentes de observabilidad. Para cruzar varias fronteras, cada salto debe tener una política explícita que pueda probarse independientemente.

En Java 21 los hilos virtuales tienen identidad lógica propia y soportan variables locales según la [API de Thread](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/Thread.html). Un hilo virtual por tarea cambia el ciclo de vida; no define por sí solo los ámbitos anidados ni propaga contexto arbitrariamente. Véase también [hilos virtuales y pinning](/posts/java-21-virtual-threads-pinning-jfr/).

## ScopedValue delimita un vínculo, pero comprueba primero tu versión

Java 21 ofrece `ScopedValue` como API de prueba (*preview*). La [referencia de Java 21](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/ScopedValue.html) describe la vinculación durante la ejecución de una operación. En Java 25 figura como API definitiva, desde esa versión, en su [documentación oficial](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/ScopedValue.html).

Una vinculación se retira automáticamente al salir del ámbito; un ámbito anidado puede vincular otro valor y restaurar después el anterior. El objeto vinculado no se hace inmutable.

Esta prueba usa *preview* de **OpenJDK 21.0.13.1**, no JDK 25. Comprueba cinco condiciones, incluida la retirada del vínculo tras un fallo.

```java title="ScopedValueLab.java (preview de JDK 21)"
import java.util.concurrent.*;

public class ScopedValueLab {
    private static final ScopedValue<String> REQUEST = ScopedValue.newInstance();

    static void check(boolean condition, String name) {
        if (!condition) throw new AssertionError(name);
        System.out.println("OK " + name);
    }

    public static void main(String[] args) throws Exception {
        try (var pool = Executors.newSingleThreadExecutor()) {
            pool.submit(() -> {}).get(5, TimeUnit.SECONDS);
            var future = pool.submit(() -> {
                try {
                    ScopedValue.where(REQUEST, "REQ-PRUEBA").run(() -> {
                        check(REQUEST.get().equals("REQ-PRUEBA"), "valor en ambito");
                        ScopedValue.where(REQUEST, "INTERIOR").run(() ->
                                check(REQUEST.get().equals("INTERIOR"), "rebinding"));
                        check(REQUEST.get().equals("REQ-PRUEBA"), "restaurado");
                        throw new IllegalStateException("fallo");
                    });
                } catch (IllegalStateException expected) {
                    check(!REQUEST.isBound(), "sin vinculacion tras excepcion");
                }
            });
            future.get(5, TimeUnit.SECONDS);
            check(!pool.submit(REQUEST::isBound).get(5, TimeUnit.SECONDS),
                    "sin vinculacion siguiente tarea");
        }
    }
}
```

Con un JDK 21 completo:

```bash
javac --enable-preview --source 21 ScopedValueLab.java
java --enable-preview ScopedValueLab
```

En el entorno de la prueba, que no incluía el ejecutable separado `javac`, se invocó el mismo compilador del módulo `jdk.compiler` con `java -m jdk.compiler/com.sun.tools.javac.Main --enable-preview -source 21 ScopedValueLab.java`. Se observaron las cinco confirmaciones. El vínculo desapareció después del error y la siguiente tarea no lo encontró.

El ámbito se crea dentro de la tarea, no demuestra propagación automática a otro executor ni rendimiento. En Java 21 puedes conservar `ThreadLocal` bien delimitado sin activar funciones *preview*. Revisa la API de tu versión.

## Prueba el ciclo de vida, no solamente el caso correcto

Antes de integrar un cambio, incluye estos escenarios en las pruebas:

- Dos solicitudes consecutivas verificando identidad del trabajador y ausencia de contexto en la segunda.
- Una tarea que falla después de instalar un identificador y otra que inspecciona el contexto tras recuperar el error.
- Un identificador ausente, un valor válido y un caso que ejercite un ámbito anidado.
- El salto a otro executor, si el contexto cruza esa frontera; comprueba solo los valores que el contrato permite transmitir.
- Un cierre del executor explícito para que la prueba no deje trabajadores vivos.

La regla práctica es dejar que los parámetros comuniquen lo que se pueda comunicar explícitamente y reservar el contexto implícito para los casos que lo justifiquen. Si eliges una variable local al hilo, haz de su limpieza una parte del ciclo de vida de la operación, no una consecuencia esperada de las decisiones del planificador o del recolector.
