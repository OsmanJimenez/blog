Un valor presente en `Optional` no evita que Java ejecute `cargarRespaldo()` en `resultado.orElse(cargarRespaldo())`. Java evalúa el argumento para poder llamar a `orElse`, aunque el método termine devolviendo el valor que ya tenía. Si solo quieres consultar el respaldo cuando no hay resultado, pasa la operación: `resultado.orElseGet(() -> cargarRespaldo())`.

La diferencia importa aunque el valor retornado sea idéntico. Una lectura innecesaria o una excepción en el respaldo no aparecen en un test que solo verifica la cadena devuelta. En OpenJDK 21.0.13.1 ejecutamos diez casos con una lista de eventos: valor presente y vacío, fábrica de proveedores, y un respaldo que falla. Todos usaron funciones locales sin red. Verificamos qué se ejecutó y cuándo, no el rendimiento de una caché ni la latencia de un servicio.

## El bug que una aserción de resultado no detecta

Imagina un catálogo de documentación que busca un tema en una instantánea en memoria y, si no está, reconstruye el índice local. El método que reconstruye devuelve una descripción genérica para el ejemplo. La ruta deseada para un acierto no toca el archivo de respaldo: debe poder devolver la descripción incluso si el archivo no existe. Resulta fácil perder esa garantía con una expresión que parece declarativa:

```java
String description = cachedDescription(topic)
    .orElse(rebuildIndexAndFind(topic));
```

El receptor `cachedDescription(topic)` se evalúa primero. A continuación, Java calcula `rebuildIndexAndFind(topic)` como argumento. Solo si la evaluación termina normalmente se invoca `orElse`. Con un acierto, el respaldo construido se descarta; si reconstruir lanza una excepción, ni siquiera se llega a elegir entre los dos resultados. Si la operación escribe un archivo, no hay nada en `Optional` que revierta esa escritura.

Esta alternativa mantiene el trabajo dentro del cuerpo diferido:

```java
String description = cachedDescription(topic)
    .orElseGet(() -> rebuildIndexAndFind(topic));
```

Ahora la evaluación del argumento produce un proveedor de valor, no la descripción. Si `Optional` contiene una descripción no llama a `get()`; si está vacío, llama al proveedor. La consulta en memoria se sigue ejecutando antes porque es el receptor en las dos expresiones. El objetivo no es hacer perezoso todo el flujo, sino mover la frontera exacta: lo que solo es necesario en una ausencia va dentro del proveedor.

## Reproduce el orden sin medir el reloj

Guarda el programa como `D21Optional.java` y ejecuta `java D21Optional.java`. La lista de eventos representa trabajo observable. La función `test` verifica tanto el retorno como la secuencia; no depende de activar las aserciones del lanzador.

```java
import java.util.Optional;
import java.util.function.Supplier;
import java.util.ArrayList;
import java.util.List;

class D21Optional {
  static final List<String> events = new ArrayList<>();
  static final Optional<String> hit=Optional.of("local");
  static final Optional<String> miss=Optional.empty();
  static String load() { events.add("cargar"); return "respaldo"; }
  static Supplier<String> factory() {
    events.add("crear proveedor"); return D21Optional::load;
  }
  static String fail() { events.add("fallo"); throw new IllegalStateException("simulado"); }
  static void test(String label, Supplier<String> action, String expected, String... trace) {
    events.clear();
    String actual;
    try { actual=action.get(); } catch (IllegalStateException e) { actual="error"; }
    if (!expected.equals(actual) || !events.equals(List.of(trace)))
      throw new AssertionError(label+": "+actual+" "+events);
    System.out.println(label+": "+actual+" "+events);
  }
  public static void main(String[] args) {
    test("hit eager", () -> hit.orElse(load()), "local", "cargar");
    test("hit lazy", () -> hit.orElseGet(D21Optional::load), "local");
    test("miss eager", () -> miss.orElse(load()), "respaldo", "cargar");
    test("miss lazy", () -> miss.orElseGet(D21Optional::load), "respaldo", "cargar");
    test("hit factory", () -> hit.orElseGet(factory()), "local", "crear proveedor");
    test("hit lambda", () -> hit.orElseGet(() -> factory().get()), "local");
    test("miss lambda", () -> miss.orElseGet(() -> factory().get()), "respaldo", "crear proveedor","cargar");
    test("hit eager fail", () -> hit.orElse(fail()), "error", "fallo");
    test("hit lazy fail", () -> hit.orElseGet(D21Optional::fail), "local");
    test("miss lazy fail", () -> miss.orElseGet(D21Optional::fail), "error", "fallo");
  }
}
```

| Caso | Retorno o fallo | Trabajo observado |
| --- | --- | --- |
| Presente, `orElse(load())` | `local` | `cargar` |
| Presente, `orElseGet(D21Optional::load)` | `local` | Ninguno |
| Vacío, con cualquiera de los anteriores | `respaldo` | `cargar` |
| Presente, `orElseGet(factory())` | `local` | `crear proveedor` |
| Presente, `orElseGet(() -> factory().get())` | `local` | Ninguno |
| Vacío, con la fábrica dentro de la lambda | `respaldo` | `crear proveedor`, luego `cargar` |
| Presente, `orElse(fail())` | Excepción | `fallo` |
| Presente, `orElseGet(D21Optional::fail)` | `local` | Ninguno |
| Vacío, `orElseGet(D21Optional::fail)` | Excepción | `fallo` |

El primer caso y el segundo son el contraste principal: los dos devuelven `local`; solo uno registra la carga. El par con `fail` confirma que la distinción no es únicamente de eficiencia. La prueba también comprueba que la ausencia no convierte un error legítimo en un valor silencioso. El proveedor falla cuando se le pide la descripción y el error continúa hacia el llamador.

El arnés convierte la excepción esperada en la etiqueta `error` para imprimir los casos, no como política de dominio. En una aplicación no conviene copiar ese manejo genérico: un error de E/S, un dato corrupto y una clave ausente no son necesariamente el mismo resultado. Mantener esa separación permite probar que la recuperación ante una ausencia funciona sin silenciar errores que requieren atención.

## Trampa: construir el proveedor también puede ejecutar trabajo

En `orElseGet(factory())` el método `factory()` se llama antes de que `orElseGet` reciba el proveedor. Es un argumento como cualquier otro. Solo se difiere el método `get()` del objeto retornado. En la prueba, el caso presente anotó `crear proveedor` aunque nunca anotó `cargar`. Si la fábrica construyera una dependencia costosa o abriera un recurso, ese trabajo seguiría en el camino del acierto.

Lo mismo aplica a un cálculo guardado en una variable antes de la llamada. En `var respaldo = cargar(); valor.orElseGet(() -> respaldo);` la lambda no hace la carga, solo lee un valor que ya se calculó. Revisa dónde se ejecuta el efecto, no solo si la expresión contiene `orElseGet`. También hay una diferencia entre `servicio::leer` (el receptor ya debe estar disponible) y `() -> crearServicio().leer()` (la creación está dentro de la operación). No hay motivo para meter la creación en la lambda si la dependencia es compartida, ya existe y no debe volver a construirse.

El ejemplo usa una referencia a un método estático cuando basta con diferir una sola llamada. La lambda es más explícita cuando hace falta preservar un argumento o mover varias operaciones juntas. Para una rama con varios pasos, nombres y decisiones, un método como `reconstruirSiFalta(tema)` permite ver en un solo lugar qué datos lee y qué efectos produce. Conviene que el nombre indique que no se trata de un valor constante.

## Qué elegir en un cambio real

**Un valor ya disponible.** Utiliza `orElse("sin descripción")` si el respaldo es una constante o un dato que la ruta ya necesitaba. Envolverlo en una lambda no protege de ningún trabajo adicional. Un equipo puede decidir que los accesos triviales a campos se lean igual que una constante, siempre que no oculten una operación futura. Las pruebas del contrato, no un cambio masivo de nombre de método, muestran dónde hace falta una garantía.

**Trabajo opcional y sin alternativas de control.** Si el respaldo hace E/S, procesa un archivo o construye una estructura solo en ausencia, usa `orElseGet`. Deja que la función de respaldo declare claramente sus efectos. Si el valor recuperado es sensible o persistente, el motivo para diferirlo no es solo ahorrar una llamada: la ruta de lectura primaria no debería modificar el estado de forma accidental. El retorno de la ruta primaria debe seguir siendo igual sin activar ese comportamiento.

**Dos búsquedas que pueden no encontrar nada.** Si la segunda búsqueda retorna `Optional<T>`, `or(() -> buscarEnRespaldo())` permite conservar la ausencia como resultado. Después puedes elegir en el borde entre `orElse`, `orElseThrow` o devolver el `Optional`. Evita usar una cadena vacía como sustituto si una cadena vacía es un dato válido. Tampoco confundas devolver `null` desde un proveedor con devolver `Optional.empty()` desde una búsqueda: las dos firmas representan contratos distintos y sus consumidores no tienen las mismas expectativas.

**Error específico, cierre de recursos o reglas complejas.** Una rama explícita con `if` mantiene visible cuál es la política cuando la lectura puede lanzar una excepción comprobada o requiere un `try` con recursos. El contrato de `Supplier.get()` no declara ese tipo de excepción. No es necesario envolver todo en una excepción genérica solo para encajar en una cadena fluida. Si el equipo necesita distinguir ausencia, fallo y recuperación, una función con retorno de dominio o una bifurcación de pocas líneas puede ser más clara que encadenar tres operaciones.

Ninguna de estas variantes crea una tarea asíncrona ni memoiza el resultado. El proveedor se invoca en el flujo de la llamada cuando corresponde; si llamas dos veces sobre un valor vacío con el mismo proveedor, no hay aquí una caché que comparta el cálculo. Para no repetir trabajo entre solicitudes hace falta un mecanismo aparte. Del mismo modo, diferir la construcción no reduce necesariamente la latencia de la ruta sin dato: ahí el mismo trabajo sigue siendo requerido. Este laboratorio no ofrece cifras para ninguna de las dos rutas.

## Cómo hacer que la diferencia quede protegida en tu código

Empieza por nombrar el contrato observable: «Si existe la descripción local, no se llama al repositorio secundario». Usa dos pruebas pequeñas. En el acierto verifica la descripción y que el contador del repositorio siga en cero; en la ausencia, verifica la descripción secundaria y una sola llamada con el tema correcto. Puedes sustituir el repositorio por una función que anote los argumentos. Registra solo eventos del caso, no detalles internos de una biblioteca; así se puede reescribir el método sin romper una prueba que no describe una obligación del producto.

Añade un caso de fallo con el respaldo configurado para lanzar. En un acierto este fallo no debe observarse; en una ausencia, comprueba que llega el error pactado o que se activa la política explícita de recuperación. La prueba es útil incluso si el respaldo actual es barato: detecta que se llama antes de tiempo cuando más adelante alguien reemplaza el método por una consulta. Si el respaldo intenta escribir, usa una copia sintética y comprueba que no aparecen archivos ni registros nuevos en la ruta primaria. No necesitas tocar los datos reales para verificar esa propiedad.

En revisión de código mira la llamada en tres partes: qué ocurre al construir el receptor, qué ocurre al construir el argumento y qué queda dentro del cuerpo del proveedor. Incluye el costo de crear la dependencia si proviene de una llamada. Mueve solo el trabajo que pertenezca al caso vacío; si algún efecto antes era obligatorio, por ejemplo registrar cada consulta, debe seguir en una posición explícita y no desaparecer por accidente al adoptar `orElseGet`.

La forma más rápida de cerrar el diagnóstico es volver al contraste del laboratorio. Si cambiar entre ambos métodos altera solo el contador mientras el resultado sigue igual, encontraste un problema que los tests de retorno no podían mostrar. Si el contador cambia incluso con una lambda, comprueba si el trabajo se ejecuta antes de crearla, si viene de evaluar el receptor o si el valor está realmente vacío. Haz visible la frontera de evaluación; después decide si conviene una constante, un proveedor o una rama explícita.

Un control extra para una migración gradual es ejecutar las mismas pruebas contra la implementación anterior y la nueva. El caso de ausencia debe pasar en las dos, pero el control de cero invocaciones en un acierto debe fallar en la primera si reproduce el problema. Si pasa en ambas, revisa que el doble de prueba esté conectado a la función que realmente se llama. Si fallan las dos, revisa también dónde se crea el proveedor. Ese pequeño antes y después evita convertir una sugerencia de estilo en una supuesta mejora sin evidencia. La semántica temporal de una tarea ya iniciada es otro problema: la [guía de timeout en CompletableFuture](/posts/java-completablefuture-timeout-cancelacion/) explica por qué poner un límite de espera no detiene necesariamente un trabajo que empezó.

## Fuentes y referencias

- [OpenJDK 21: implementación y contrato de Optional](https://github.com/openjdk/jdk21/blob/master/src/java.base/share/classes/java/util/Optional.java)
- [OpenJDK 21: contrato de Supplier](https://github.com/openjdk/jdk21/blob/master/src/java.base/share/classes/java/util/function/Supplier.java)
- [Java Language Specification 21: evaluación de argumentos](https://docs.oracle.com/javase/specs/jls/se21/html/jls-15.html#jls-15.12.4.2)
- [Java Language Specification 21: expresiones lambda](https://docs.oracle.com/javase/specs/jls/se21/html/jls-15.html#jls-15.27.4)
