La excepción `IllegalStateException: Duplicate key` de `Collectors.toMap()` suele aparecer justo cuando una lista que parecía tener identificadores únicos deja de cumplir esa condición. La reacción inmediata es agregar `(a, b) -> a` para que desaparezca el error. Funciona como mecanismo para continuar, pero puede ocultar una actualización legítima, descartar registros distintos o alterar un cálculo de negocio.

La solución depende de una pregunta anterior a la elección del método: ¿qué significan dos elementos que producen la misma clave? Si son estados sucesivos de una entidad, hay que determinar qué versión está vigente. Si son operaciones independientes, corresponde conservarlas o acumularlas. Si la duplicación incumple el contrato de entrada, rechazarla sigue siendo la política correcta.

Esta guía usa lecturas de inventario ficticias y Java 21. Se ejecutó un laboratorio aislado con OpenJDK 21.0.13.1 y Eclipse Compiler for Java 3.42.0 para comprobar las políticas de resolución, cien reordenamientos de los datos y su comportamiento secuencial y paralelo. No se presentan cifras de rendimiento, resultados de una base de datos ni pruebas de producción.

## El fallo no significa necesariamente que existan objetos idénticos

Imagina un servicio que recibe cuatro lecturas de dos productos de un catálogo. Cada lectura indica existencias observadas en un momento lógico representado por una revisión. El identificador del evento sirve para distinguir registros cuya revisión coincide, según una política previamente acordada.

| SKU | Revisión | Evento | Unidades observadas |
| --- | ---: | --- | ---: |
| A | 2 | e02 | 8 |
| B | 1 | e03 | 4 |
| A | 1 | e01 | 10 |
| A | 2 | e04 | 7 |

El objetivo es producir un índice con una sola lectura vigente por producto. El mapper toma el SKU, no el evento. Por eso tres objetos diferentes colisionan bajo la clave A, aunque todos tengan campos distintos y el mismo conjunto de datos sea perfectamente válido para representar un historial.

```java
record Lectura(String sku, int revision, String evento, int unidades) {}

Map<String, Lectura> indice = datos.stream().collect(
    Collectors.toMap(Lectura::sku, Function.identity())
);
```

Esta sobrecarga de dos argumentos presupone que las claves resultantes no se repiten según la igualdad de claves aplicable al contrato. `Function.identity()` indica que el valor almacenado es la lectura completa. No convierte toda la fila en la clave. Cambiar el valor a `Lectura::unidades` tampoco arreglaría la colisión: seguiría habiendo tres resultados con SKU A.

La revisión 1 de A aparece después de la revisión 2. Si cambia el orden de la consulta o de la paginación, escoger por posición puede cambiar el resultado sin cambios reales en el catálogo.

:::tip
Reproduce primero el error con dos filas sintéticas que compartan clave. Inspecciona cuál es la función que extrae la clave, qué identificadores distinguen las filas originales y cuál es la cardinalidad que necesita el consumidor. No ajustes todavía el collector.
:::

## Elegir una política de colisión

Hay varias formas válidas de resolver la misma excepción, pero cada una representa un contrato distinto.

| Intención | Solución | Riesgo si se elige mal |
| --- | --- | --- |
| La clave debe ser única | `toMap(k, v)` | Rechaza historiales legítimos |
| Conservar la primera lectura | `toMap(k, v, (a, b) -> a)` | Depende del orden recibido |
| Conservar la última lectura | `toMap(k, v, (a, b) -> b)` | Confunde llegada con versión |
| Seleccionar por revisión | `toMap(k, v, BinaryOperator.maxBy(c))` | El criterio puede dejar empates ambiguos |
| Mantener todo el historial | `groupingBy(k)` | Almacena más datos de los necesarios |
| Acumular operaciones | `groupingBy(k, downstream)` o un merge de suma | Cuenta reintentos como operaciones nuevas |

Los argumentos de una función de fusión son valores que deben combinarse, no necesariamente filas originales: pueden representar resultados parciales. El primero no identifica necesariamente el registro creado antes.

Para una lista ordenada y un recorrido secuencial, conservar el primero o el último es una decisión bien definida en términos del orden de encuentro. Sería razonable, por ejemplo, si el formato de entrada garantiza que las filas posteriores son rectificaciones y esa garantía se preserva hasta la reducción. Si se recibe una lista de una API que no declara ningún orden, esa política no tiene fundamento.

Conservar la primera ocurrencia no deduplica por identidad de evento: una lambda que devuelve el primero también descarta eventos legítimos de revisiones diferentes.

## Elegir la lectura vigente mediante un criterio explícito

Para las existencias observadas, la versión vigente no debe ser la de llegada más reciente, sino la que tenga la revisión lógica mayor. En este sistema ficticio, el identificador de evento proporciona además un desempate lexicográfico acordado para el ejercicio. No se debe interpretar ese orden como tiempo salvo que el dominio lo establezca.

```java
Comparator<Lectura> orden = Comparator
    .comparingInt(Lectura::revision)
    .thenComparing(Lectura::evento);

BinaryOperator<Lectura> vigente = BinaryOperator.maxBy(orden);

Map<String, Lectura> resultado = datos.stream().collect(
    Collectors.toMap(Lectura::sku, Function.identity(), vigente)
);
```

Con los datos iniciales, A queda en 7 unidades, revisión 2, evento e04; B queda en 4. La fila de revisión 1 no puede desplazar a la de revisión 2 aunque esté situada después. Si el origen vuelve a enviar exactamente la lectura ganadora, seleccionar el máximo devuelve el mismo contenido.

El desempate para revisiones iguales también necesita una decisión legítima de negocio: elegir cualquier campo para conseguir reproducibilidad no garantiza corrección.

Si un mismo SKU, revisión e identificador de evento aparecen con distintas cantidades, la hipótesis de identidad del ejercicio se ha roto. El comparador los considera equivalentes aunque sus contenidos no lo sean. `maxBy` no detectará esa corrupción por sí solo. Para un sistema real conviene validar la identidad de cada evento antes de reducir los estados. Si la identidad es única por producto, una clave compuesta con SKU y evento permite verificar los reenvíos exactos y aislar los que contradicen el contenido anterior.

No conviene introducir en la función de fusión una excepción que compruebe únicamente conflictos entre pares que llegan a competir por el máximo. Una lectura de revisión superior puede haber descartado ya el registro conflictivo, dejando el defecto invisible según el orden de reducción. La validación de identidad pertenece a una fase anterior que tenga acceso a todos los eventos relevantes.

Los campos empleados como claves necesitan una semántica de igualdad consistente. Por ejemplo, si una clave contiene importes decimales, dos representaciones aparentemente equivalentes pueden diferir en `equals()`. La guía sobre [BigDecimal, equals y compareTo](/posts/java-bigdecimal-equals-compareto-claves/) desarrolla ese problema y ayuda a auditar los identificadores compuestos antes de elegir un mapper.

## Cuándo agrupar en lugar de escoger un ganador

Si el consumidor necesita analizar las rectificaciones de inventario, la salida debe conservar las lecturas por SKU, no seleccionar un máximo.

```java
Map<String, List<Lectura>> historial = datos.stream()
    .collect(Collectors.groupingBy(Lectura::sku));
```

A contiene tres registros y B contiene uno. Una pantalla de auditoría puede mostrar el historial, ordenar cada grupo por revisión y explicar cuál es la lectura vigente. Conserva la información que una colección de máximo desecharía, aunque deja al consumidor la responsabilidad de escoger el estado actual.

Se puede estructurar una agregación más específica con un collector descendente. Por ejemplo, una lista que represente movimientos independientes de mercancía, con cantidades positivas o negativas, permitiría calcular el saldo de movimientos por SKU:

```java
record Movimiento(String sku, long cantidad) {}

Map<String, Long> neto = movimientos.stream().collect(
    Collectors.groupingBy(Movimiento::sku,
        Collectors.summingLong(Movimiento::cantidad))
);
```

Este último ejemplo ilustra un dominio diferente y no se ejecutó en el laboratorio. Tiene una condición importante: el conjunto debe contener movimientos únicos o aplicar una deduplicación previa por identificador de operación. Si la misma entrada positiva se procesa dos veces, la suma también la cuenta dos veces; no existe ninguna garantía automática de idempotencia. Además, si el rango de cantidades permite superar `long`, toca seleccionar un modelo numérico que pueda representar el resultado o controlar expresamente el desbordamiento.

La suma no es válida para las lecturas de la tabla anterior, porque cada lectura representa un estado completo de existencias, no una modificación incremental. Sumar 8, 10 y 7 produciría 25 unidades para A, aunque el estado vigente solo contiene 7. La diferencia es conceptual: una instantánea sustituye a otra; una operación se acumula. Ambas tienen la misma apariencia en una colección, pero semánticas incompatibles.

## Paralelismo, orden y valores nulos

La reducción de un stream paralelo puede separar la entrada en partes, construir mapas intermedios y luego combinarlos. La función de fusión debe poder combinar esos resultados sin depender de que se ejecuten en una agrupación específica. El requisito de asociatividad puede expresarse como que `f(f(a,b),c)` y `f(a,f(b,c))` produzcan resultados equivalentes.

Seleccionar el máximo con el criterio completo del ejercicio cumple esa condición. Restar cantidades no: para 10, 3 y 2, agrupar a la izquierda da 5 y agrupar a la derecha da 9. Promediar dos números directamente en cada combinación tampoco permite obtener una media correcta de grupos de distinto tamaño. En ese caso se necesita conservar suma y contador o utilizar un collector de promedio apropiado.

La asociatividad no siempre implica independencia del orden de entrada. Elegir el primero es asociativo, pero intercambiar dos elementos sí puede cambiar el ganador. Si la fuente no tiene orden, o se utiliza un collector concurrente no ordenado, no hay base para exigir el mismo elegido por posición. Un máximo con una comparación que identifica realmente un único ganador permite reordenar los eventos válidos sin modificar su estado resultante.

Además, cambiar a `parallelStream()` no convierte el mapa devuelto en un mapa concurrente para operaciones posteriores, ni garantiza una mejora de rendimiento. El collector ordinario puede combinar mapas parciales, cuyo costo depende de su tamaño y distribución de claves. Un `toConcurrentMap` tiene una semántica de concurrencia y orden distinta. Si una aplicación necesita un índice compartido entre hilos después de construirlo, ese problema merece su propio diseño; [computeIfAbsent y concurrencia en Java](/posts/java-concurrenthashmap-computeifabsent/) aporta un análisis relacionado.

La iteración de claves es otra dimensión independiente de la selección de valores. Las sobrecargas ordinarias no prometen un tipo concreto de mapa ni un orden de salida determinado. Si el cliente requiere el orden de primera inserción de las claves y el recorrido es secuencial, se puede proporcionar explícitamente una fábrica:

```java
Map<String, Lectura> resultado = datos.stream().collect(
    Collectors.toMap(Lectura::sku, Function.identity(),
        vigente, LinkedHashMap::new)
);
```

En el ejemplo, las claves aparecen como A y B, aunque una lectura de A haya sido reemplazada. Eso no significa que el orden del mapa represente el momento de cada versión ganadora. Si se quiere mostrar una clasificación por SKU, revisión o cantidad, se debe ordenar el resultado por ese criterio, no identificarlo con el orden en que se produjo la fusión.

Un detalle especialmente peligroso es devolver `null` desde la función de fusión para indicar que hay un duplicado. La sobrecarga con merge utiliza la semántica de `Map.merge()`: ese resultado elimina la asociación. Si después llega un tercer elemento con la misma clave, la asociación puede volver a existir con ese tercer valor. No es una solución para conservar únicamente claves sin duplicados. Para ese propósito, agrupa y selecciona grupos de cardinalidad uno o registra explícitamente las claves que deben quedar rechazadas.

Un valor inicial mapeado a `null` también puede provocar una excepción. Que una implementación concreta de mapa admita valores nulos mediante `put()` no significa que su método `merge()` acepte un valor de entrada nulo. Si la ausencia es legítima, define si representa un dato descartado, un estado con significado propio o una validación fallida. Elegir silenciosamente cero o una cadena vacía puede confundir ausencia con un valor real.

## Laboratorio reproducible en Java 21

El laboratorio no depende de servicios externos ni bibliotecas de prueba: usa `AssertionError` explícitamente, sin habilitar las aserciones de la máquina virtual.

```java title="Laboratorio.java"
import java.util.*;
import java.util.function.*;
import java.util.stream.*;

public class Laboratorio {
    record Lectura(String sku, int revision, String evento, int unidades) {}

    static final Comparator<Lectura> ORDEN = Comparator
        .comparingInt(Lectura::revision)
        .thenComparing(Lectura::evento);

    static final BinaryOperator<Lectura> VIGENTE = BinaryOperator.maxBy(ORDEN);

    static Map<String, Lectura> ultima(Stream<Lectura> s) {
        return s.collect(Collectors.toMap(
            Lectura::sku, Function.identity(), VIGENTE));
    }

    static void check(boolean ok, String mensaje) {
        if (!ok) throw new AssertionError(mensaje);
    }

    static void falla(Class<? extends Throwable> tipo, Runnable accion) {
        try { accion.run(); }
        catch (Throwable e) {
            if (tipo.isInstance(e)) return;
            throw new AssertionError("Excepción inesperada", e);
        }
        throw new AssertionError("Se esperaba " + tipo.getSimpleName());
    }

    public static void main(String[] args) {
        var a = new Lectura("A", 2, "e02", 8);
        var b = new Lectura("B", 1, "e03", 4);
        var aVieja = new Lectura("A", 1, "e01", 10);
        var aEmpate = new Lectura("A", 2, "e04", 7);
        var datos = List.of(a, b, aVieja, aEmpate);

        falla(IllegalStateException.class, () -> datos.stream().collect(
            Collectors.toMap(Lectura::sku, Function.identity())));

        var primero = datos.stream().collect(Collectors.toMap(
            Lectura::sku, Function.identity(), (x, y) -> x));
        var ultimo = datos.stream().collect(Collectors.toMap(
            Lectura::sku, Function.identity(), (x, y) -> y));
        check(primero.get("A").equals(a), "primero");
        check(ultimo.get("A").equals(aEmpate), "ultimo");

        var esperado = Map.of("A", aEmpate, "B", b);
        check(ultima(datos.stream()).equals(esperado), "vigente");

        var copia = new ArrayList<>(datos);
        var azar = new Random(42);
        for (int i = 0; i < 100; i++) {
            Collections.shuffle(copia, azar);
            check(ultima(copia.stream()).equals(esperado), "secuencial");
            check(ultima(copia.parallelStream()).equals(esperado), "paralelo");
        }

        var historial = datos.stream().collect(Collectors.groupingBy(Lectura::sku));
        check(historial.get("A").size() == 3, "historial");
        check(historial.get("B").equals(List.of(b)), "grupo B");

        var ordenInsercion = datos.stream().collect(Collectors.toMap(
            Lectura::sku, Function.identity(), VIGENTE, LinkedHashMap::new));
        check(new ArrayList<>(ordenInsercion.keySet()).equals(
            List.of("A", "B")), "orden insercion");

        var exacto = List.of(a, a).stream().collect(Collectors.toMap(
            Lectura::sku, Function.identity(), VIGENTE));
        check(exacto.equals(Map.of("A", a)), "repeticion exacta");

        falla(NullPointerException.class, () -> datos.stream().collect(
            Collectors.toMap(Lectura::sku, x -> (Integer) null, Integer::sum)));

        var seElimina = List.of(10, 20).stream().collect(Collectors.toMap(
            x -> "k", Function.identity(), (x, y) -> null));
        check(seElimina.isEmpty(), "null elimina");
        var reaparece = List.of(10, 20, 30).stream().collect(Collectors.toMap(
            x -> "k", Function.identity(), (x, y) -> null));
        check(reaparece.equals(Map.of("k", 30)), "tercero reaparece");

        System.out.println("OK: políticas, 100 permutaciones x 2, grupos, orden y null");
    }
}
```

Con un JDK 21 instalado, el lector puede guardar el código como `Laboratorio.java`, ejecutar `javac Laboratorio.java` y después `java Laboratorio`. En el entorno editorial se disponía del runtime 21, no del compilador javac, por lo que se utilizó ECJ 3.42.0, configurado para Java 21, mediante `java -jar ecj.jar -21 Laboratorio.java` y posteriormente `java Laboratorio`. El proceso terminó con código cero e imprimió:

```text
OK: políticas, 100 permutaciones x 2, grupos, orden y null
```

Las pruebas comprobaron el rechazo por colisión, las estrategias de conservar primero y último, la selección vigente sobre la muestra, cien barajados reproducibles ejecutados tanto secuencialmente como en paralelo, la cardinalidad de los grupos, el orden de inserción, la repetición exacta, el rechazo de un valor nulo y la eliminación y posterior reinserción cuando la función devuelve null.

No es una demostración de rendimiento ni una prueba exhaustiva de todos los órdenes posibles. Las permutaciones utilizan una fuente de azar inicializada con la semilla 42 y un conjunto pequeño de datos válidos. En producción hay que agregar los casos de eventos incompatibles, claves nulas o malformadas, lotes incompletos, revisiones remotas reiniciadas o proveedores que cambian su contrato.

## Cómo llevar la decisión a un servicio

Antes de modificar una línea de código que hoy lanza la excepción, conviene recorrer el flujo completo de datos.

1. Define la cardinalidad requerida en la salida. Un índice de estados actuales necesita una entidad por clave; un historial necesita una colección por clave.
2. Verifica el contrato de entrada. ¿La clave del índice es única, o solo única dentro de una cuenta, una fuente o un período? Un error habitual es perder ese ámbito al construir una clave demasiado corta.
3. Identifica los reenvíos. Si las operaciones pueden repetirse por reintentos de una integración, define un identificador estable y verifica su contenido. No utilices el orden de llegada como sustituto de dicho identificador.
4. Decide si el conflicto se debe rechazar, conservar, elegir o agregar. Nombra la política en el código con una función cuyo nombre describa el propósito, no solo con una lambda anónima.
5. Comprueba las invariantes con datos adversos. Incluye cambios de orden, registros idénticos, eventos que comparten clave pero difieren en contenido y ausencia de resultados. Si usas un orden de salida, añade una prueba que verifique ese orden directamente.

Al publicar una nueva versión del servicio, también importa saber si cambia la cantidad de registros descartados. Una métrica de conflictos por lote, diferenciada de la cantidad de reenvíos exactos y de las actualizaciones legítimas, permite observar un problema de origen. No registres el contenido completo de las filas si puede contener datos sensibles; usa contadores, identificadores adecuados para diagnóstico y un procedimiento controlado para investigar incidencias.

Para una transformación compleja, un bucle explícito puede ser más claro que un collector: permite distinguir validaciones de entrada, errores por evento y construcción del índice en pasos separados. El costo es escribir algo más de control de flujo y gestionar cuidadosamente el estado mutable. Una consulta de base de datos con una selección determinista puede ser preferible cuando solo se necesita el estado vigente de una tabla enorme, sin transportar todas las versiones a Java. En ese escenario también hay que preservar la misma política de identidad y desempate.

El objetivo no es hacer que desaparezca `Duplicate key`, sino obtener un resultado cuya interpretación permanezca válida cuando los datos reales cambien. En ocasiones eso implica mantener la excepción. En las demás, la función de fusión tiene que expresar una regla verificable, y no una decisión accidental de conservar aquello que llegó primero.
