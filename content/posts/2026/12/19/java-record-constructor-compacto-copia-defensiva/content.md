Si un `record` recibe una lista y esa lista se modifica después de construirlo, el objeto puede cambiar de contenido sin que exista ningún método de escritura en su API. En Java, declarar un componente `List<String>` no congela la colección. Tampoco basta con comprobar que contiene datos en el constructor: la condición puede dejar de cumplirse después.

La decisión práctica es distinguir dos operaciones: **establecer qué valores admite el objeto y controlar quién puede modificar esos valores**. Para una lista de elementos inmutables, un constructor compacto con `List.copyOf` suele resolver la segunda. Si además hay una regla de negocio, conviene validarla sobre esa copia. Cuando los elementos son objetos mutables, todavía queda trabajo por hacer.

En esta guía probaremos las dos fugas, primero al compartir la lista y luego al compartir sus elementos. Usaremos un laboratorio independiente con datos sintéticos, sin frameworks, ejecutado con OpenJDK 21.0.13.1. El resultado incluye un caso en el que cambia el código hash de un registro sin haber llamado a ningún método suyo para modificarlo. No es una medición de rendimiento ni una prueba de integración con un serializador.

## Un constructor que valida pero no conserva el estado

Imaginemos un pequeño catálogo que agrupa documentos según una colección de etiquetas. Cada objeto representa una selección capturada al iniciar una búsqueda. Nuestra condición inicial es que al menos exista una etiqueta. Si una parte del programa cambia la selección de la interfaz más tarde, esa operación no debería alterar una búsqueda que ya está ejecutándose.

Una forma de escribir el modelo sería esta:

```java
record Checked(List<String> labels) {
    Checked {
        Objects.requireNonNull(labels, "labels");
        if (labels.isEmpty()) {
            throw new IllegalArgumentException("empty");
        }
    }
}
```

Es un constructor compacto porque no repite los parámetros. El argumento `labels` está disponible en el cuerpo del constructor y la implementación comprueba su contenido. Pero falta algo: no hemos cambiado el destino de la referencia. La instancia conserva la colección recibida.

Si otro componente tiene esa misma lista, puede vaciarla mientras nuestra instancia sigue existiendo. No hace falta reflexión, cambiar un atributo privado ni acceder a detalles de implementación. Basta con una llamada pública a la lista original. Desde entonces, el objeto incumple la misma condición que prometía su constructor.

El problema tampoco se limita a que la lista pueda quedarse vacía. Por ejemplo, si un componente participa en la igualdad del objeto, una modificación del contenido puede cambiar el resultado de `hashCode`. Utilizar ese registro como clave de una colección basada en hash ya no es una decisión segura mientras ese componente pueda cambiar. Una discusión complementaria sobre cómo los componentes afectan a las claves se encuentra en la [guía de BigDecimal y mapas](/posts/java-bigdecimal-equals-compareto-claves/), aunque allí el origen del problema es la escala y no la mutabilidad.

## Qué significa la reasignación en un constructor compacto

Un registro sintetiza los campos que corresponden a su descripción, sus métodos de acceso y otros métodos propios de una clase de datos. Los campos de los componentes son privados y finales. La especificación de Java distingue el campo de la variable que recibe el argumento del constructor: en la variante compacta podemos reasignar esta última.

La diferencia importa al intentar introducir una copia defensiva. El siguiente intento parece razonable para alguien acostumbrado a un constructor tradicional, pero no compila:

```java
record BadRecord(List<String> labels) {
    BadRecord {
        this.labels = List.copyOf(labels);
    }
}
```

El diagnóstico observado al probar esa asignación fue `cannot assign a value to final variable labels`. No hay que usar `this` para almacenar el valor en un constructor compacto. El lenguaje realiza la inicialización de los campos al terminar normalmente su cuerpo.

La variante correcta aprovecha precisamente la posibilidad de modificar el parámetro:

```java
record Snapshot(List<String> labels) {
    Snapshot {
        labels = List.copyOf(labels);
        if (labels.isEmpty()) {
            throw new IllegalArgumentException("empty");
        }
    }
}
```

El valor capturado y validado es ahora el que corresponde a la copia. No hemos escrito un método adicional de acceso, porque la lista resultante no permite operaciones que modifiquen su estructura. Tampoco hemos escrito una copia en cada lectura.

Esta es una característica del lenguaje, no una particularidad de un IDE. El [JEP 395 de OpenJDK](https://openjdk.org/jeps/395) presenta el funcionamiento de los constructores compactos. Un constructor canónico normal, que declara sus parámetros y asigna los componentes explícitamente, es otra opción válida. Es especialmente útil cuando resulta más clara la asignación convencional; no es necesario emplearlo solamente para poder aplicar una copia.

## Tres versiones de la colección, una entrada común

Hay una alternativa que suele aparecer al intentar impedir modificaciones: `Collections.unmodifiableList`. A simple vista puede parecer equivalente a `List.copyOf`, porque las dos rechazan un intento de añadir un elemento a través de la referencia obtenida. Sin embargo, el punto clave de la comparación es qué sucede cuando cambia la lista de origen.

El siguiente programa permite observar ambos caminos. Incluye también el modelo con elementos mutables que examinaremos más adelante. Guárdalo como `RecordLab.java`. Solo requiere las clases estándar del JDK.

```java
import java.util.*;

class RecordLab {
    record Raw(List<String> labels) {}
    record Checked(List<String> labels) {
        Checked {
            Objects.requireNonNull(labels, "labels");
            if (labels.isEmpty()) throw new IllegalArgumentException("empty");
        }
    }
    record View(List<String> labels) {
        View {
            labels = Collections.unmodifiableList(labels);
        }
    }
    record Snapshot(List<String> labels) {
        Snapshot {
            labels = List.copyOf(labels);
            if (labels.isEmpty()) throw new IllegalArgumentException("empty");
        }
    }

    static class Draft {
        String name;
        Draft(String name) { this.name = name; }
    }
    record Shallow(List<Draft> entries) {
        Shallow { entries = List.copyOf(entries); }
    }
    record Entry(String name) {
        Entry { name = Objects.requireNonNull(name).strip(); }
    }
    record Deep(List<Entry> entries) {
        Deep { entries = List.copyOf(entries); }
        static Deep fromDrafts(List<Draft> drafts) {
            return new Deep(drafts.stream()
                .map(d -> new Entry(d.name))
                .toList());
        }
    }

    static String outcome(Runnable action) {
        try {
            action.run();
            return "ok";
        } catch (RuntimeException e) {
            return e.getClass().getSimpleName();
        }
    }

    public static void main(String[] args) {
        var input = new ArrayList<>(List.of("java"));
        var raw = new Raw(input);
        var checked = new Checked(input);
        var view = new View(input);
        var snapshot = new Snapshot(input);
        int initialHash = raw.hashCode();

        input.add("api");
        System.out.println("raw=" + raw.labels());
        System.out.println("view=" + view.labels());
        System.out.println("snapshot=" + snapshot.labels());
        System.out.println("rawHashChanged=" + (raw.hashCode() != initialHash));
        System.out.println("view.add=" + outcome(() -> view.labels().add("x")));
        System.out.println("snapshot.add=" + outcome(() -> snapshot.labels().add("x")));

        input.clear();
        System.out.println("checkedEmpty=" + checked.labels().isEmpty());
        System.out.println("snapshotEmpty=" + snapshot.labels().isEmpty());
        System.out.println("nullList=" + outcome(() -> new Snapshot(null)));
        System.out.println("nullElement=" + outcome(() ->
            new Snapshot(Arrays.asList("java", null))));
        System.out.println("empty=" + outcome(() -> new Snapshot(List.of())));

        var draft = new Draft("first");
        var drafts = new ArrayList<>(List.of(draft));
        var shallow = new Shallow(drafts);
        var deep = Deep.fromDrafts(drafts);
        draft.name = "second";
        drafts.clear();
        System.out.println("shallow=" + shallow.entries().getFirst().name);
        System.out.println("deep=" + deep.entries().getFirst().name());
        System.out.println("rebuildEqual=" + deep.equals(new Deep(deep.entries())));
    }
}
```

Ejecuta el lanzador de código fuente de Java con un JDK 21:

```bash
java -version
java RecordLab.java
```

Esta fue la salida observada en el entorno aislado:

```text
raw=[java, api]
view=[java, api]
snapshot=[java]
rawHashChanged=true
view.add=UnsupportedOperationException
snapshot.add=UnsupportedOperationException
checkedEmpty=true
snapshotEmpty=false
nullList=NullPointerException
nullElement=NullPointerException
empty=IllegalArgumentException
shallow=second
deep=first
rebuildEqual=true
```

Las primeras tres líneas son suficientes para elegir entre una vista y una instantánea. El envoltorio devuelve información actualizada respecto a la entrada. No deja de referirse a ella solo por restringir sus métodos de escritura. La instantánea mantiene las etiquetas que le entregamos al construirla.

Las dos llamadas a `add` generan la misma excepción, así que un test que se limitara a comprobar esta operación pasaría en ambas versiones. Es necesario considerar las dos referencias: la que recibe el consumidor del registro y la que conserva quien construyó el objeto.

También comprobamos el hash y el vaciado de la colección. La variación del hash pertenece a esta ejecución concreta, no a una promesa de que cualquier cambio del contenido produzca necesariamente un entero distinto. Pueden existir colisiones. El resultado que debemos exigir al diseñar un valor que se utiliza como clave es que su semántica de igualdad permanezca estable.

Esta es una distinción documentada en el JDK: [Collections.unmodifiableList](https://github.com/openjdk/jdk21/blob/jdk-21%2B35/src/java.base/share/classes/java/util/Collections.java) proporciona una vista no modificable sobre una lista, mientras que [List.copyOf](https://github.com/openjdk/jdk21/blob/jdk-21%2B35/src/java.base/share/classes/java/util/List.java) garantiza que cambios posteriores en la colección proporcionada no se reflejen en el resultado. No es necesario exigir que sea una instancia distinta en todos los casos. El método puede reutilizar una lista que ya cumpla el contrato.

## El tratamiento de null pertenece al contrato

Una copia defensiva introduce una decisión sobre qué entradas admite la API. `List.copyOf` rechaza una colección nula y también una colección cuyos elementos incluyan un nulo. La lista vacía sí es válida para esa operación, pero no para el constructor `Snapshot` del ejercicio. Por eso encontramos dos excepciones de naturaleza distinta.

Hay sistemas donde una lista vacía es un dato normal, por ejemplo una búsqueda sin filtros. En esos casos no deberíamos copiar la condición del ejemplo sin adaptarla. El registro podría necesitar que la lista exista y admitir cero elementos. Puede aplicar únicamente la copia, sin comprobación adicional.

Por el contrario, si la ausencia completa de la colección significa que aún no se conoce la selección, transformar el valor nulo en una lista vacía cambiaría la información que está comunicando el productor. La distinción se observa con claridad cuando una consulta conserva los filtros de una búsqueda anterior si falta la selección, pero elimina todos los filtros si se recibe una selección vacía. Normalizar ambas entradas al mismo valor impediría representar esas dos acciones.

Podemos mantener los valores nulos si el contrato lo exige mediante otra estrategia. Una lista nueva envuelta con `Collections.unmodifiableList(new ArrayList<>(labels))` separa la estructura de la entrada y admite elementos nulos. La contrapartida es que no contamos con el rechazo automático de esos elementos; tendremos que comprobarlos o documentar cómo se procesan. Tampoco se resuelve con esto la mutabilidad de los objetos almacenados.

Si los argumentos vienen de JSON, de un formulario o de un servicio externo, es útil preservar información sobre los errores en la frontera del sistema. Por ejemplo, si se necesita indicar que la tercera etiqueta es inválida, se puede efectuar una validación que enumere los elementos o emplear un tipo de entrada específico y traducirlo al registro del dominio cuando sea válido. El constructor compacto sigue siendo una última barrera para evitar representar un estado inválido dentro del modelo. Las pruebas de esta guía no validan el comportamiento de ningún framework de deserialización.

## Cuando la lista está protegida pero los elementos no

En el segundo bloque del laboratorio, el tipo `Shallow` copia una colección de objetos `Draft`. Después eliminamos los componentes de la lista de origen. La copia conserva un elemento, pero el elemento se llama ahora `second`. ¿Por qué? Porque lo que permanece protegido es la estructura de la lista, no las propiedades del objeto que existe dentro de ella.

La llamada a `List.copyOf` no invoca un constructor de cada elemento ni necesita conocer lo que contiene un `Draft`. La colección conserva las referencias a los objetos originales. Una API estándar de colecciones no puede decidir automáticamente si un objeto mutable necesita una clonación, una proyección parcial o una relación compartida.

El modelo `Deep` del ejemplo transforma cada borrador en un valor `Entry`. En este caso el atributo `name` es una cadena, y la cadena no tiene una API de modificación. Cuando creamos esos valores, dejamos de compartir el borrador mutable. El test observa que `deep=first` a pesar de que el nombre del borrador original cambia después.

Un beneficio adicional consiste en que la transformación puede expresar el lenguaje del dominio. En vez de conservar toda una entidad editable, quizás el resultado de una búsqueda solo requiera su identificador y nombre normalizado. Hacer esa proyección delimita la dependencia y puede evitar conservar datos irrelevantes. El coste es que se construye otra representación y que cualquier nueva propiedad que necesite el consumidor debe incorporarse de manera explícita.

## El detalle que cambia la igualdad: los arrays

Un caso límite aparece cuando sustituimos la lista por un array. Es posible proteger las lecturas y escrituras externas de un array mediante una clonación en el constructor y en el accesor. Pero al hacerlo hay que considerar otra característica de los registros: la igualdad derivada de sus componentes.

Esta segunda prueba también se ejecutó en Java 21. Guárdala en un archivo llamado `ArrayRecord.java`:

```java
record ArrayRecord(byte[] bytes) {
    ArrayRecord { bytes = bytes.clone(); }
    public byte[] bytes() { return bytes.clone(); }
    public static void main(String[] args) {
        var a = new ArrayRecord(new byte[] {1, 2});
        System.out.println("sameContents=" +
            java.util.Arrays.equals(a.bytes(), a.bytes()));
        System.out.println("rebuildEqual=" +
            a.equals(new ArrayRecord(a.bytes())));
    }
}
```

El resultado fue:

```text
sameContents=true
rebuildEqual=false
```

El registro reconstruido contiene los mismos bytes, pero sus arrays son instancias diferentes. La igualdad por defecto de un array distingue referencias, no su contenido. Por eso no basta con añadir defensas de copia y dejar sin revisar la igualdad automática.

El [contrato de Record](https://github.com/openjdk/jdk21/blob/jdk-21%2B35/src/java.base/share/classes/java/lang/Record.java) especifica que reconstruir un registro a partir de sus accesores debe producir un objeto igual al primero. Si queremos que el array forme parte de un valor con semántica por contenido, tendremos que establecer conjuntamente `equals` y `hashCode`, utilizando una política compatible, como las operaciones de `Arrays`. Otra solución es cambiar el componente a un tipo de valor inmutable que ya tenga esa semántica. No se trata de aplicar una sustitución ciega a cualquier API, especialmente si los arrays contienen grandes bloques binarios y evitar copias es un requisito.

## Decidir qué se copia y en qué momento

No es necesario recorrer y copiar todos los objetos de un sistema al construir cada registro. El análisis empieza por la propiedad de los datos: si la entrada depende de una referencia que un colaborador todavía puede modificar, no podemos asumir que el estado inicial permanecerá estable. Una instantánea separa ese enlace en la frontera correspondiente.

| Necesidad del componente | Estrategia | Límite relevante |
| --- | --- | --- |
| Un valor ya inmutable | Guardar el valor | Confirma la semántica de su tipo |
| Lista de valores inmutables | Aplicar List.copyOf | No admite nulos |
| Vista actualizada del origen | Collections.unmodifiableList | Refleja cambios externos |
| Lista con nulos permitidos | Copia y envoltorio no modificable | Requiere política propia de nulos |
| Borradores y elementos editables | Transformación a valores y copia | Incorpora el coste de construirlos |
| Array de datos | Proteger entrada y salida | Revisar igualdad y hash |

La tabla se refiere a decisiones semánticas y no promete costes concretos en memoria o latencia. Para una colección grande que está siendo editada mientras se crea una instantánea, copiar sus referencias no es una transacción. La exactitud del resultado depende también de cómo el productor entrega sus datos. Se puede capturar la colección cuando sea propiedad exclusiva de un hilo o bajo el mecanismo de coordinación que establezca el sistema. La ejecución del laboratorio es secuencial y no prueba escenarios concurrentes.

## Cómo incorporarlo a una revisión de código

Al revisar un nuevo registro, no compruebes solamente si el constructor valida y si el compilador acepta su declaración. Busca la procedencia de cada componente y el uso que otros módulos hacen de los argumentos. Para convertir esas observaciones en regresiones reproducibles, hay cinco comprobaciones:

1. Construir con una lista que se pueda modificar y agregarle un valor después. El resultado no debería cambiar si el contrato es el de una instantánea.
2. Intentar modificar la colección devuelta desde el accesor. Confirmar que no se filtra una ruta de escritura.
3. Vaciar la lista original después de validar un requisito de no vaciedad. Comprobar que el registro conserva su condición.
4. Probar los valores nulos en la colección y dentro de sus elementos, además de la lista vacía. Observar que el resultado corresponde al contrato definido.
5. Modificar un elemento mutable a través de la referencia original y reconstruir el registro con los accesores. Comprobar individualmente la estabilidad del estado y la igualdad.

Los nombres y condiciones exactos de las pruebas variarán según el modelo. En este artículo las ejecutamos con ejemplos pequeños y resultados observables; en un proyecto conviene convertirlos en aserciones automatizadas, especialmente si se cambia el tipo de una propiedad o se integra código que aporta objetos editables.

El constructor compacto permite concentrar validación, normalización y defensa de las referencias en pocas líneas, pero cada una resuelve un problema distinto. Si una regla se comprueba sobre datos compartidos, no necesariamente se conserva. Si la colección es no modificable, sus elementos no necesariamente lo son. Un cambio pequeño, como capturar una lista de valores en lugar de almacenar un borrador, puede establecer la frontera que faltaba sin aumentar innecesariamente la complejidad de la arquitectura.

## Fuentes

- [OpenJDK JEP 395, Records y constructor compacto](https://openjdk.org/jeps/395)
- [OpenJDK 21, Javadoc de Collections.unmodifiableList](https://github.com/openjdk/jdk21/blob/jdk-21%2B35/src/java.base/share/classes/java/util/Collections.java)
- [OpenJDK 21, Javadoc de List.copyOf](https://github.com/openjdk/jdk21/blob/jdk-21%2B35/src/java.base/share/classes/java/util/List.java)
- [OpenJDK 21, contrato Javadoc de Record](https://github.com/openjdk/jdk21/blob/jdk-21%2B35/src/java.base/share/classes/java/lang/Record.java)
