Reemplazar `stream.collect(Collectors.toList())` por `stream.toList()` parece una simplificación ideal del código Java. Sin embargo, el cambio puede provocar una excepción en un método consumidor que ordena o agrega elementos, o incluso un error de compilación si cambia la inferencia de tipos. Usar `List.copyOf()` para proteger el resultado también tiene condiciones: no admite elementos nulos y no copia el interior de los objetos.

La elección correcta depende de qué necesita el código que recibe la lista. Si solo representa un resultado de lectura, `Stream.toList()` ofrece una lista no modificable desde Java 16. Si el resultado debe poder editarse, `Collectors.toCollection(ArrayList::new)` expresa esa intención de forma explícita, sin depender de la implementación actual de `Collectors.toList()`. Si ya existe una colección y se quiere una instantánea no modificable que rechace nulos, `List.copyOf()` define ese contrato.

Se ejecutó un laboratorio con OpenJDK 21.0.13.1 y el compilador Eclipse ECJ 3.42.0: 22 comprobaciones de comportamiento y una compilación negativa deliberada. Se distinguen las garantías de las API de observaciones de esa implementación concreta. No se midió rendimiento ni consumo de memoria.

## Tres resultados que se parecen, pero no ofrecen el mismo contrato

Considera un método de consulta de un catálogo cuya salida tiene tres códigos, incluyendo un valor repetido. Los códigos ya están en el orden deseado y no se necesita deduplicarlos. Es posible materializar los resultados de estas formas:

```java
List<String> origen = new ArrayList<>(List.of("b", "a", "b"));

List<String> terminal = origen.stream().toList();
List<String> colectada = origen.stream().collect(Collectors.toList());
List<String> copia = List.copyOf(origen);
```

En el momento de creación, las tres listas son iguales según `equals()`. Contienen los mismos elementos en el mismo orden. Sin embargo, que dos listas sean iguales no significa que ambas permitan operaciones de modificación, sean instancias de la misma clase o tengan una identidad diferente.

| Operación | Modificación de la lista | Orden | Elementos nulos |
| --- | --- | --- | --- |
| `Stream.toList()` | No modificable | Orden de encuentro, si existe | Admitidos en OpenJDK 21 probado |
| `Collectors.toList()` | No hay garantía de mutabilidad | Orden de encuentro | Admitidos en OpenJDK 21 probado |
| `List.copyOf(colección)` | No modificable | Orden de iteración de la colección | Rechazados |
| `Collectors.toUnmodifiableList()` | No modificable | Orden de encuentro | Rechazados |
| `Collectors.toCollection(ArrayList::new)` | Mutable | Orden de encuentro | Admitidos por ArrayList |

Las dos primeras filas merecen especial atención. El contrato público de `Collectors.toList()` no especifica tipo concreto, mutabilidad, serialización ni seguridad entre hilos de la lista retornada. En nuestro laboratorio el resultado fue un `java.util.ArrayList`, pero no debe presentarse esa clase como exigencia de Java.

`Stream.toList()` garantiza que el resultado no admite métodos de modificación. Su implementación predeterminada documentada utiliza una lista creada a partir del arreglo de elementos del stream, y OpenJDK 21 conserva los nulos. El contrato principal no formula la política de nulos con la misma explicitud que `List.copyOf()` o `toUnmodifiableList()`. Si la ausencia de valores es una condición de la interfaz, no se debería dejar que dependa tácitamente del comportamiento observado en una versión concreta.

## El caso de migración que rompe una pantalla

Supón que un método del backend prepara una lista de resultados y otra etapa añade una opción que representa «todos los productos». La lista podría llegar a un controlador HTTP que la ordena antes de serializarla. Con un collector cuya implementación actual produce una lista mutable, esa modificación puede funcionar durante años.

```java
List<String> opciones = origen.stream().collect(Collectors.toList());
opciones.add("todos");
opciones.sort(Comparator.naturalOrder());
```

Si una refactorización cambia solamente la primera instrucción a `origen.stream().toList()`, la llamada a `add()` ya no se acepta y lanza `UnsupportedOperationException`. Aunque el tipo de la variable siga siendo `List<String>`, la interfaz List no obliga a todas sus implementaciones a admitir las operaciones de modificación.

La solución no es volver automáticamente al collector sin especificar el contrato. La forma explícita de producir una lista editable es:

```java
ArrayList<String> opciones = origen.stream()
    .collect(Collectors.toCollection(ArrayList::new));

opciones.add("todos");
opciones.sort(Comparator.naturalOrder());
```

Si el resultado editable solo es necesario en un consumidor puntual, también puede crearse una copia mutable allí con `new ArrayList<>(resultado)`. Esto requiere materializar otra estructura, pero evita que todos los demás consumidores reciban una lista editable innecesariamente.

Una política diferente consiste en expresar tanto la incorporación de una opción como la ordenación dentro del pipeline, y devolver el resultado final no modificable:

```java
List<String> opciones = Stream.concat(origen.stream(), Stream.of("todos"))
    .sorted()
    .toList();
```

Esta versión, ilustrativa y no medida en el laboratorio, sirve cuando nadie necesita editar la lista después. En cambio, si el usuario modifica los elementos mediante operaciones posteriores del dominio, el resultado mutable puede ser la representación correcta.

La decisión debe formar parte del contrato del método. Documentar qué puede hacer el llamador con la lista es más importante que ahorrar algunos caracteres en la expresión que la crea. Una sugerencia de un IDE no puede decidir por sí sola cómo cambia el resto de la aplicación.

## La copia de una lista no es la copia de sus objetos

`List.copyOf()` resulta especialmente útil cuando una colección llega como parámetro a un constructor o a un método, y el objeto receptor no debe depender de cambios externos en la estructura de esa colección. Su contrato establece que los cambios posteriores en la colección de origen no se reflejan en la lista retornada.

No debe confundirse con `Collections.unmodifiableList()`, que crea una vista no modificable de una lista existente. La vista impide modificar el origen directamente a través de ella, pero sigue reflejando las modificaciones del origen.

```java
var origen = new ArrayList<>(List.of("b", "a", "b"));
var instantanea = List.copyOf(origen);
var vista = Collections.unmodifiableList(origen);

origen.set(0, "z");
origen.add("d");

System.out.println(instantanea); // [b, a, b]
System.out.println(vista);        // [z, a, b, d]
```

En una aplicación que necesita mostrar el estado vigente de una colección, una vista puede ser adecuada si se ha acordado que los cambios deben reflejarse. Para registrar el estado observado en un momento lógico, la instantánea estructural es la opción coherente. No obstante, ambos enfoques pueden seguir compartiendo las referencias de sus elementos. El laboratorio lo comprueba con un elemento que contiene un `StringBuilder`.

```java
record Item(String id, StringBuilder etiqueta) {}

var item = new Item("i1", new StringBuilder("antes"));
var salida = Stream.of(item).toList();
item.etiqueta().append("-despues");

System.out.println(salida.get(0).etiqueta()); // antes-despues
```

No se modificó la estructura de la lista. Se modificó el objeto que uno de sus elementos referencia. Esto también ocurre en la copia creada por `List.copyOf()` y en una copia mutable realizada con `new ArrayList<>(coleccion)`. Incluso el hecho de que `Item` sea un record no convierte el objeto que contiene en inmutable.

Si la salida debe representar una instantánea de valores que no cambien con el objeto original, el mapeo tiene que construir cada elemento con la semántica de copia adecuada. En este ejemplo se podría transformar a un record que contenga una cadena `String` en lugar de un `StringBuilder`. Si el objeto original contiene otras colecciones o estructuras mutables, también hay que decidir cómo tratarlas.

La guía sobre [constructores compactos en records y copia defensiva](/posts/java-record-constructor-compacto-copia-defensiva/) desarrolla ese diseño en la frontera del objeto. Aquí la decisión se concentra en cómo se materializa la lista y qué cambios deben afectar al resultado.

## Qué ocurre con null y con la identidad

Cambiar de `Stream.toList()` o del collector ordinario a `List.copyOf()` puede introducir un fallo si alguna etapa del pipeline devuelve `null`. La fábrica de listas no modificables y `Collectors.toUnmodifiableList()` rechazan elementos nulos con `NullPointerException`.

```java
var valores = Arrays.asList("a", null, "a");

var observada = valores.stream().toList(); // probado en OpenJDK 21
List.copyOf(valores);                      // NullPointerException
```

Un dato nulo puede representar algo válido, como una etiqueta opcional, o una violación del contrato de entrada. Si es una violación, puede ser preferible validar cada registro antes de materializar la lista y emitir un error de dominio que indique cuál incumplió el requisito. Si cada valor nulo corresponde a un elemento que debe omitirse, un filtro explícito con `Objects::nonNull` puede representar esa política. Pero filtrar indiscriminadamente puede modificar la cardinalidad: en una lista ordenada por posición, eliminar un elemento puede hacer que todos los siguientes cambien de índice.

El nombre `copyOf` tampoco garantiza una instancia distinta en cada llamada. Cuando el origen ya es una lista no modificable apropiada, el método puede reutilizarla. El contrato de estas fábricas advierte sobre instancias basadas en valor. Para `Stream.toList()` también existe esa posibilidad. No hay que usarlas como monitores de sincronización ni decidir basándose en `==`, `System.identityHashCode()` o en que su clase concreta sea una determinada.

En el experimento, `List.copyOf(List.of("a", "b"))` reutilizó la referencia. Es una observación documentada del runtime probado, no una prueba a favor de depender de la identidad. Si dos listas deben representar estados equivalentes, compara sus valores mediante `equals()` y garantiza por separado el contrato de sus elementos.

## Inferencia de tipos y orden de encuentro

Hay una diferencia menos visible cuando se trabaja con genéricos. La expresión del stream tiene un tipo de elemento fijado y el método terminal `toList()` devuelve una lista de ese tipo. Por eso esta asignación no compila:

```java
List<Number> numeros = Stream.of(1).toList();
```

El compilador deduce `Stream<Integer>` y una `List<Integer>` no es subtipo de `List<Number>`. El collector, en cambio, puede aprovechar la inferencia del contexto de asignación. Las dos variantes siguientes compilaron y se ejecutaron en el laboratorio:

```java
List<Number> a = Stream.of(1).collect(Collectors.toList());
List<Number> b = Stream.<Number>of(1).toList();
```

Emplear `List<? extends Number>` también puede ser adecuado cuando solo se necesita leer números; el tipo comodín comunica una restricción diferente al consumidor. No se debe resolver la incompatibilidad con conversiones de tipos sin comprobar, porque pueden ocultar un error de contrato.

Respecto al orden, `toList()` y los collectors de lista conservan el orden de encuentro de un stream ordenado. Un pipeline paralelo no pierde por sí solo dicha propiedad; las pruebas con un rango del 0 al 99 produjeron la misma secuencia tanto en modo secuencial como paralelo. No obstante, una fuente sin orden definido no obtiene mágicamente un orden estable por el hecho de materializar una lista.

Si la intención es ordenar el resultado por fecha, identificador o prioridad, hay que especificar esa ordenación con un comparador. Y en `List.copyOf()`, el orden de salida corresponde a la iteración de la colección dada, no a un supuesto criterio natural de sus objetos.

## Laboratorio completo

Guarda este programa como `Laboratorio.java`. No necesita base de datos ni dependencias de aplicación. Las comprobaciones fallan explícitamente mediante `AssertionError`, sin activar las aserciones de la VM. El bloque siguiente es el que se compiló y ejecutó.

```java title="Laboratorio.java"
import java.util.*;
import java.util.stream.*;

public class Laboratorio {
    record Item(String id, StringBuilder etiqueta) {}

    static int comprobaciones = 0;
    static void check(boolean resultado, String mensaje) {
        if (!resultado) throw new AssertionError(mensaje);
        comprobaciones++;
    }
    static void falla(Class<? extends RuntimeException> tipo, Runnable accion) {
        try { accion.run(); }
        catch (RuntimeException e) {
            check(tipo.isInstance(e), "Excepción incorrecta: " + e);
            return;
        }
        throw new AssertionError("Se esperaba " + tipo.getSimpleName());
    }

    public static void main(String[] args) {
        var origen = new ArrayList<>(List.of("b", "a", "b"));
        var terminal = origen.stream().toList();
        var colectada = origen.stream().collect(Collectors.toList());
        var copia = List.copyOf(origen);
        var vista = Collections.unmodifiableList(origen);

        check(terminal.equals(List.of("b", "a", "b")), "orden y duplicados");
        check(colectada.equals(terminal), "collector conserva secuencia");
        check(copia.equals(terminal), "copyOf conserva secuencia");
        falla(UnsupportedOperationException.class, () -> terminal.add("c"));
        falla(UnsupportedOperationException.class, () -> terminal.set(0, "z"));
        falla(UnsupportedOperationException.class, () -> copia.remove(0));

        var editable = origen.stream().collect(Collectors.toCollection(ArrayList::new));
        editable.add("c");
        editable.sort(Comparator.naturalOrder());
        check(editable.equals(List.of("a", "b", "b", "c")), "mutabilidad explícita");

        origen.set(0, "z");
        origen.add("d");
        check(terminal.equals(List.of("b", "a", "b")), "terminal independiente");
        check(colectada.equals(terminal), "collector independiente");
        check(copia.equals(terminal), "copia independiente");
        check(vista.equals(List.of("z", "a", "b", "d")), "vista refleja origen");
        falla(UnsupportedOperationException.class, () -> vista.add("e"));

        var datosNulos = Arrays.asList("a", null, "a");
        check(datosNulos.stream().toList().equals(datosNulos), "null en este JDK");
        check(datosNulos.stream().collect(Collectors.toList()).equals(datosNulos),
            "null en collector de este JDK");
        falla(NullPointerException.class, () -> List.copyOf(datosNulos));
        falla(NullPointerException.class, () ->
            datosNulos.stream().collect(Collectors.toUnmodifiableList()));

        var item = new Item("i1", new StringBuilder("antes"));
        var items = List.of(item);
        var elementos = items.stream().toList();
        var elementosCopia = List.copyOf(items);
        item.etiqueta().append("-despues");
        check(elementos.get(0).etiqueta().toString().equals("antes-despues"),
            "alias de elemento en toList");
        check(elementosCopia.get(0).etiqueta().toString().equals("antes-despues"),
            "alias de elemento en copyOf");

        var ordenada = IntStream.range(0, 100).boxed().toList();
        check(IntStream.range(0, 100).parallel().boxed().toList().equals(ordenada),
            "orden de encuentro paralelo");
        check(IntStream.range(0, 100).parallel().boxed()
            .collect(Collectors.toList()).equals(ordenada), "collector paralelo");

        List<Number> numeros = Stream.<Number>of(1).toList();
        List<Number> otros = Stream.of(1).collect(Collectors.toList());
        check(numeros.equals(otros), "inferencia de tipos");

        var preexistente = List.of("a", "b");
        var posibleReuso = List.copyOf(preexistente);
        check(preexistente.equals(posibleReuso), "igualdad no identidad");
        System.out.println("copyOf reutilizó referencia en este JDK: "
            + (preexistente == posibleReuso));
        System.out.println("Collector concreto observado: " + colectada.getClass().getName());
        System.out.println("OK: " + comprobaciones + " comprobaciones");
    }
}
```

Con un JDK 21 puedes usar:

```bash
javac Laboratorio.java
java Laboratorio
```

El entorno editorial tenía OpenJDK 21.0.13.1 sin javac; se descargó el compilador ECJ 3.42.0 desde Maven Central, se ejecutó `java -jar ecj.jar -21 Laboratorio.java` y a continuación `java Laboratorio`. La ejecución produjo:

```text
copyOf reutilizó referencia en este JDK: true
Collector concreto observado: java.util.ArrayList
OK: 22 comprobaciones
```

También se compiló de manera aislada una clase que contiene la asignación inválida de `Stream.of(1).toList()` a `List<Number>`, y el compilador informó una incompatibilidad entre `List<Integer>` y `List<Number>`. Las variantes correctas sí forman parte del programa que pasó las comprobaciones.

La prueba de orden paralelo comprueba el contenido y la secuencia, no el rendimiento. Las observaciones de clase concreta y reutilización de referencia se imprimen, pero no son criterios de aceptación: otra implementación compatible que no produzca esa clase o reutilice esa identidad no tendría por qué incumplir la especificación.

## La decisión antes de refactorizar

Si estás revisando un servicio que devuelve listas, comienza por sus consumidores. Busca llamadas de modificación como `add`, `remove`, `set`, `sort` o modificaciones realizadas por un iterador. Comprueba si necesitan cambiar la lista original o simplemente construir una versión propia. Luego revisa cómo se manejan los elementos nulos y si existen elementos mutables cuya modificación deba reflejarse o no en el resultado.

- El método necesita una lista de lectura obtenida mediante una transformación: `Stream.toList()`.
- El método necesita una lista mutable construida mediante un stream: `toCollection(ArrayList::new)`.
- Una colección existente debe quedar protegida contra cambios estructurales del origen, sin admitir nulos: `List.copyOf()`.
- Un pipeline necesita un collector final o descendente que rechace nulos y produzca listas no modificables: `toUnmodifiableList()`.
- El receptor necesita observar cambios futuros de la lista original sin editarlos por esa referencia: `Collections.unmodifiableList()`.

El collector ordinario también tiene sentido cuando se combina con otros collectors descendentes, por ejemplo para producir listas agrupadas. Una operación relacionada de reducción por clave exige considerar además la cardinalidad de la salida, como se explica en la guía sobre [claves duplicadas en Collectors.toMap](/posts/java-collectors-tomap-claves-duplicadas/).

Después del cambio, prueba el caso del consumidor que modifica la lista, los nulos, la secuencia con duplicados, los cambios posteriores en el origen y la mutación de un elemento compartido. Si el método se utiliza con genéricos, comprueba también las asignaciones con tipos más generales. Una revisión que solo compara las listas recién construidas con `equals()` puede omitir precisamente las diferencias que afectan a la aplicación.

No hay un ganador universal por brevedad o rendimiento. Son herramientas para contratos diferentes: escoger bien significa que la lista conserva las propiedades que el código siguiente realmente necesita, sin depender accidentalmente de su implementación.
