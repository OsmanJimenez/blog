Un exportador de archivos recibe un dato inválido mientras escribe un descriptor de salida. Al liberar el descriptor, aparece otro error. Si el código cierra el archivo dentro de un `finally` que también lanza una excepción, es posible que el incidente quede registrado únicamente como un fallo de cierre. El diagnóstico original desaparece justo cuando más falta hace.

En Java, **`try-with-resources` conserva el fallo de trabajo como excepción principal y añade los fallos del cierre a `getSuppressed()`** cuando la supresión está habilitada. También intenta cerrar los recursos ya abiertos en orden inverso a su inicialización. Si la operación principal termina correctamente, un fallo de cierre puede convertirse en la excepción que recibe el llamador. No debe confundirse con una excepción ignorada ni con una causa encadenada.

La diferencia importa en servicios que escriben archivos, leen flujos o usan conexiones temporales. Este análisis reproduce el comportamiento con objetos `AutoCloseable` instrumentados en OpenJDK 21.0.13.1. Se ejecutaron 21 comprobaciones sobre seis escenarios y una excepción envolvente, sin acceder a archivos de producción, bases de datos ni redes. El objetivo es comprobar qué excepción sale del método y qué recursos intentan cerrarse, no medir rendimiento o simular la durabilidad de un sistema de archivos.

## Cuando finally oculta el error que interesa

Considérese esta implementación reducida. La llamada a `write()` puede fallar y el método `close()` también puede lanzar una excepción:

```java
var output = openOutput();
try {
    output.write(payload);
} finally {
    output.close();
}
```

El programador pretendía garantizar la liberación del descriptor sin importar cómo terminara la escritura. Esa intención es correcta, pero la semántica de un `finally` es más amplia. Si se completa abruptamente, la razón por la cual el bloque anterior estaba abandonándose puede quedar reemplazada. En este ejemplo, si ambas llamadas lanzan una excepción, el fallo de cierre sustituye al de escritura.

La traza resultante puede parecer razonable: incluye el archivo y la línea donde falló el descriptor. Sin embargo, no permite saber por sí sola si la escritura ya había fallado antes. Distintos incidentes pueden terminar mostrando exactamente el mismo mensaje de cierre. La investigación se orienta hacia la limpieza cuando el problema inicial podría ser un dato serializado incorrectamente, un permiso o una operación interrumpida.

Un arreglo apresurado consiste en envolver el cierre en otro `try/catch` vacío. Eso evita que se sustituya el error principal, pero introduce otra pérdida: si únicamente falla el cierre, el método devuelve éxito. En un exportador con búfer, cerrar puede implicar terminar de entregar bytes al destino. Ocultar ese fallo podría hacer que el sistema declare terminado un trabajo cuyo contenido no se pudo completar. Una limpieza fallida tampoco garantiza que el recurso haya quedado liberado.

La alternativa declarativa delimita la propiedad y el alcance del descriptor:

```java
try (var output = openOutput()) {
    output.write(payload);
}
```

El método debe seguir declarando o tratando las excepciones correspondientes a su contrato. La ventaja no es evitar toda gestión de errores: es que el lenguaje gestiona la relación entre los errores cuando abandona ese alcance.

## Tres relaciones distintas entre excepciones

Una **excepción principal** es la que se propaga hacia el llamador. Puede venir de la operación, de una inicialización o del cierre. No es necesariamente la más grave desde la perspectiva del negocio: su posición responde a las reglas de ejecución.

Una **causa**, consultada con `getCause()`, describe el error subyacente que una excepción envuelve. Por ejemplo, un servicio puede traducir una `IOException` a una excepción de dominio indicando que no fue posible exportar un informe. Preservar la causa permite seguir desde ese mensaje de dominio hasta la operación que falló.

Una **excepción suprimida**, consultada con `getSuppressed()`, representa otro fallo conservado mientras se propaga la principal. En un bloque con dos recursos, puede fallar el cierre de ambos independientemente de que haya fallado la escritura. No significa que uno de esos cierres causó necesariamente el fallo de escritura. Tampoco convierte el conjunto en una sola lista plana.

Estas relaciones pueden coexistir. Una excepción de dominio tiene como causa la de escritura; esta última contiene dos excepciones suprimidas, originadas al cerrar dos recursos. Por eso no basta registrar el mensaje de la excepción exterior. Tampoco basta consultar solamente sus excepciones suprimidas directas. En la [API Throwable de Java 21](https://github.com/openjdk/jdk21u/blob/125d88950606beb4fedae0721a422ec5a352c1e4/src/java.base/share/classes/java/lang/Throwable.java) se especifican por separado las operaciones para consultar y establecer esas relaciones.

La mayoría de las excepciones ordinarias mantienen habilitada la supresión. Algunas implementaciones especializadas pueden desactivarla mediante un constructor de `Throwable` con parámetros específicos. Una lista vacía de excepciones suprimidas no constituye por sí sola una prueba de que la limpieza funcionó: podría no haberse utilizado la construcción correcta, o el tipo de excepción podría no conservar esas excepciones.

## Orden de apertura y cierre

Cuando se declaran dos recursos directamente en un `try-with-resources`, el orden tiene consecuencias:

```java
try (Resource a = openA();
     Resource b = openB(a)) {
    doWork(a, b);
}
```

Primero se evalúa la inicialización de A, después la de B. Si ambos se inicializaron, se intenta cerrar primero B y después A. Esto es útil cuando existe una dependencia entre capas, porque la capa que necesita a otra puede completar su cierre mientras la inferior sigue disponible.

Si la inicialización de B falla, el bloque de trabajo no llega a ejecutarse. A, que sí se inicializó, debe entrar en la secuencia de cierre. Pero no existe un B correctamente devuelto al encabezado que permita al lenguaje cerrarlo. Si su constructor reservó parcialmente recursos, el propio constructor o fábrica debe responder ante ese fallo y limpiar lo que adquirió antes de lanzar la excepción.

No debe confundirse el orden de declaración con el orden de adquisición imaginado por quien lee el método. La [documentación oficial de Dev.java](https://dev.java/learn/exceptions/catching-handling/) explica el orden inverso de cierre y cómo se tratan las excepciones simultáneas. La sección 14.20.3 de la especificación Java 21 formaliza además los casos de inicialización parcial. Un único recurso que internamente contiene diez descriptores requiere que su implementación de cierre gestione los diez. La construcción no inspecciona el grafo de objetos para descubrir cuáles deberían cerrarse.

También conviene tener cuidado con envoltorios: una clase puede cerrar automáticamente el recurso subyacente cuando se cierra ella misma. Declarar ambas variables sin verificar el contrato puede hacer que ese recurso reciba una segunda llamada a `close()`. La interfaz `AutoCloseable` no exige que sea idempotente, aunque recomienda diseñar el cierre para permitirlo cuando corresponda.

## Laboratorio: seis formas de abandonar el mismo alcance

El siguiente archivo contiene el experimento completo. Las fábricas y cierres instrumentados permiten forzar errores sin emplear permisos reales, archivos bloqueados ni un servidor remoto. Cada comprobación ejecutada verifica la identidad del mensaje principal, la secuencia de excepciones suprimidas y la lista de eventos de apertura y cierre. Los mensajes son identificadores sintéticos, no textos de incidentes.


```java title="CloseLab.java"
import java.io.IOException;
import java.util.*;

public class CloseLab {
  static final List<String> events = new ArrayList<>();
  static int checks;
  static class Resource implements AutoCloseable {
    final String id;
    final boolean badClose;
    Resource(String id, boolean badOpen, boolean badClose)
        throws IOException {
      this.id = id;
      this.badClose = badClose;
      events.add("open " + id);
      if (badOpen) throw new IOException("open " + id);
    }
    public void close() throws IOException {
      events.add("close " + id);
      if (badClose) throw new IOException("close " + id);
    }
  }
  static void run(int scenario) throws IOException {
    if (scenario == 0) {
      Resource a = new Resource("A", false, true);
      try {
        throw new IOException("write");
      } finally {
        a.close();
      }
    } else {
      try (Resource a = new Resource("A", false, scenario != 4);
           Resource b = new Resource("B", scenario == 3,
                                    scenario != 4)) {
        events.add("body");
        if (scenario == 1) throw new IOException("write");
        if (scenario == 5) return;
      }
    }
  }
  static void check(boolean condition) {
    if (!condition) throw new AssertionError(events);
    checks++;
  }
  static void test(int s, String primary, List<String> suppressed,
                   List<String> expectedEvents) {
    events.clear();
    Throwable error = null;
    try { run(s); } catch (IOException ex) { error = ex; }
    check(Objects.equals(primary,
        error == null ? null : error.getMessage()));
    check(suppressed.equals(error == null ? List.of() :
        Arrays.stream(error.getSuppressed())
            .map(Throwable::getMessage).toList()));
    check(expectedEvents.equals(events));
    System.out.println(s + " | " + primary + " | " +
        suppressed + " | " + events);
  }
  public static void main(String[] args) {
    var all = List.of("open A", "open B", "body",
                      "close B", "close A");
    test(0, "close A", List.of(), List.of("open A", "close A"));
    test(1, "write", List.of("close B", "close A"), all);
    test(2, "close B", List.of("close A"), all);
    test(3, "open B", List.of("close A"),
        List.of("open A", "open B", "close A"));
    test(4, null, List.of(), all);
    test(5, "close B", List.of("close A"), all);
    IOException ex = new IOException("write");
    ex.addSuppressed(new IOException("close"));
    var wrapped = new IllegalStateException("export", ex);
    check(wrapped.getCause() == ex);
    check(wrapped.getSuppressed().length == 0);
    check(wrapped.getCause().getSuppressed().length == 1);
    System.out.println("Checks: " + checks);
  }
}
```

Con un entorno Java 21, guarda el archivo y ejecuta:

```bash
java -version
java CloseLab.java
```

La segunda instrucción utiliza la ejecución directa de un archivo fuente. No necesita Gradle, Maven ni bibliotecas de pruebas. Un resultado incorrecto hace que el programa lance `AssertionError` explícitamente; no depende de habilitar las aserciones de la JVM con una opción adicional.

Estos son los resultados observados, presentados en una tabla para que sea más fácil relacionarlos con los casos numerados:

| Caso | Condición | Principal | Suprimidas, en orden |
| --- | --- | --- | --- |
| 0 | Trabajo y cierre fallan con finally manual | close A | Ninguna |
| 1 | Trabajo y ambos cierres fallan | write | close B, close A |
| 2 | Trabajo correcto, ambos cierres fallan | close B | close A |
| 3 | Inicialización de B y cierre de A fallan | open B | close A |
| 4 | Trabajo y ambos cierres correctos | Ninguna | Ninguna |
| 5 | El cuerpo intenta retornar, ambos cierres fallan | close B | close A |

En los casos 1, 2, 4 y 5, la secuencia observable fue la misma: apertura de A, apertura de B, cuerpo, cierre de B y cierre de A. Que el primer cierre lance una excepción no evita que se intente el segundo. En el caso 3, solo se registraron la apertura de A, el intento de abrir B y el cierre de A.

El sexto caso demuestra una trampa distinta: colocar un `return` dentro del bloque no permite omitir el cierre. La llamada tampoco devuelve el resultado normal si el cierre completa abruptamente el alcance. En el experimento, el método retorna sin valor, pero el llamador recibe la excepción de B. La misma idea aplica si se preparaba el retorno de un objeto o un estado de éxito.

La salida termina con `Checks: 21`: dieciocho comprobaciones de comportamiento y tres sobre relaciones al envolver la excepción. El ensayo no mide memoria, tiempo de cierre, pérdidas de datos ni comportamiento del disco. Comprueba solamente propiedades del flujo de ejecución utilizando la implementación real de Java, con la clase de recursos del ejemplo.

## Cómo conservar el diagnóstico al atravesar capas

La traducción de errores entre infraestructura y aplicación puede ser necesaria. Un controlador REST no debería mostrar trazas internas a un usuario, pero el diagnóstico del servicio sí necesita retenerlas. La construcción que libera recursos no sustituye ese límite de arquitectura.

Un ejemplo esquemático de traducción sería:

```java
try (var output = openOutput()) {
    output.write(payload);
} catch (IOException error) {
    throw new ExportException("No se completó la exportación", error);
}
```

La clase `ExportException` debería llamar al constructor apropiado de su superclase y conservar el objeto recibido como causa. El constructor que recibe únicamente un texto como `error.getMessage()` pierde información, aunque la prueba funcional de la respuesta siga pasando. También se pierde la información si se copia únicamente el stack trace de la excepción original y no se guarda la relación de causa.

El `catch` externo de la construcción se ejecuta después de intentar los cierres. Puede clasificar el error basándose en la principal, pero vale la pena conservar tanto la causa como las excepciones suprimidas de los diferentes niveles. Una aplicación que usa un registrador debe comprobar que su configuración de salida registra realmente el objeto de excepción completo, no solo su mensaje. Algunos serializadores estructurados construyen el registro a partir de una lista de propiedades, y esa configuración puede dejar fuera relaciones que sí están presentes en Java.

Si se construyen diagnósticos estructurados manualmente, el recorrido debería incluir la excepción recibida, su causa si existe y todas las suprimidas. Como pueden existir relaciones compartidas o ciclos, se necesita proteger el recorrido mediante identidad de objeto y límites razonables de profundidad o cantidad. No hace falta enviar cada detalle al cliente: se puede usar un identificador de incidente para relacionar una respuesta pública breve con un registro restringido, evitando incluir nombres de archivo sensibles, argumentos originales o secretos.

Las tres comprobaciones finales del laboratorio ilustran ese límite. La excepción envolvente no adquiere automáticamente las suprimidas de la causa como su propia lista. En cambio, la causa preservada sigue conteniendo el fallo secundario que se añadió. Una prueba automática de diagnóstico puede recorrer esa estructura y verificar que no se perdió la información durante la traducción.

## Qué alternativa elegir en código de producción

La técnica preferida depende de quién controla el ciclo de vida. El [contrato AutoCloseable](https://github.com/openjdk/jdk21u/blob/125d88950606beb4fedae0721a422ec5a352c1e4/src/java.base/share/classes/java/lang/AutoCloseable.java) describe un recurso al que el lenguaje puede llamar automáticamente al abandonar el alcance.

| Situación | Alternativa | Coste o límite |
| --- | --- | --- |
| El método crea y posee un descriptor temporal | try-with-resources | El método debe gestionar errores de inicialización, trabajo y cierre |
| Una capa superior presta una conexión o flujo | No cerrar por cuenta propia salvo que el contrato lo transfiera | Debe quedar claro cuándo y quién lo devuelve |
| Una API antigua requiere limpieza con otro método | Adaptador AutoCloseable con propiedad definida | Hay que diseñar la traducción de errores y comprobar liberación parcial |
| Una operación necesita restablecer estado no representado por un recurso | finally explícito | No debe enmascarar un error anterior ni retornar inadvertidamente |

En muchos diseños se puede declarar una variable previamente inicializada en el encabezado: `try (resource) { ... }` es válido si la variable es final o efectivamente final y está inicializada. Aun así, que sea sintácticamente válido no implica que el método sea propietario del recurso. Cerrar una conexión compartida que espera reutilizar otra parte de la aplicación puede causar un fallo posterior lejos del punto donde se tomó la decisión.

Para un lote de exportaciones separadas, delimitar un recurso por archivo permite que cada intento tenga su propio cierre. Si se usan transacciones explícitas, el cierre no equivale a confirmar los datos: los métodos de confirmación y reversión deben tratarse según el contrato del controlador. De forma similar, un cierre de archivo correcto no demuestra por sí mismo que se haya publicado de manera atómica. Para proteger a un lector de archivos incompletos, véase la guía sobre [publicación atómica con Files.move](/posts/java-files-move-escritura-atomica/), que trata otra parte del problema.

## Verificación antes de migrar un finally antiguo

La migración merece una revisión de propiedad, no una sustitución mecánica de palabras. Identifica primero el alcance que adquiere cada recurso y analiza cuáles se cierran hoy. Si una apertura posterior falla, revisa si el código antiguo deja abierto el primero. Después, determina si las operaciones de cierre pueden lanzar errores comprobados o si los implementadores han restringido su firma para reportar casos más específicos.

Prueba las combinaciones de éxito y fallo de cada etapa, incluida la traducción de errores en el límite del servicio. Si el recurso contiene estado externo, añade una prueba de integración para observar ese estado: por ejemplo, una carga que no debería declarar terminado el artefacto hasta poder leerlo correctamente. No presupongas a partir del laboratorio que un controlador particular libera una conexión tras un fallo físico de cierre. Las pruebas con el controlador correspondiente son necesarias para establecer ese comportamiento.

Comprueba además las cláusulas `finally` que sigan existiendo alrededor del nuevo bloque. Si una de ellas lanza otra excepción, puede volver a ocultar la principal que se había conservado dentro del recurso automático. Y si devuelve desde el propio `finally`, podría alterar el resultado de la operación. La limpieza automática no cambia la semántica de esa cláusula exterior.

La idea de conservar información también aparece al [combinar fallos de escritura y cierre en Go](/posts/go-errors-join-escritura-cierre/). Sin embargo, Java usa una relación de excepción principal y excepciones suprimidas mantenida por la construcción del lenguaje, no una combinación explícita equivalente a la de Go. La prueba útil en ambos casos consiste en inyectar errores independientes y comprobar qué información alcanza al llamador.

En Java, preservar un error secundario no es declararlo inexistente. Es mantener el orden del diagnóstico sin perder los otros fallos que ocurrieron durante la liberación. Esa propiedad, junto al orden inverso de cierre y una política clara de propiedad, hace que el uso de los recursos sea verificable en condiciones donde una ejecución exitosa no revelaría nada.
