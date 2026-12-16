Un servicio importa medidas desde dos archivos. En el primero aparece `4.0`; en el segundo, `4.00`. El filtro los trata como el mismo número, pero el agregador cuenta dos grupos. Al cambiar de `HashMap` a `TreeMap`, el segundo registro pasa a reemplazar al primero. No cambió la precisión de Java. Cambió la regla con la que el contenedor decide si una clave ya existe.

**Si solo importa el valor numérico**, compara con `compareTo(...) == 0` y usa una representación canónica para las claves hash. **Si importa también la escala**, conserva `equals` y, cuando necesites un árbol, usa un comparador que distinga las escalas. **Si el dominio exige una escala fija**, aplícala con `RoundingMode.UNNECESSARY` para rechazar pérdidas en vez de redondear sin aviso. El ejemplo de este artículo es reproducible con un JDK 21 completo y datos sintéticos. El laboratorio se ejecutó con OpenJDK 21.0.13.1: comprobó igualdad, pertenencia, agrupación y escala fija. No mide rendimiento ni valida una base de datos o sistema externo.

## Dos maneras de preguntar si algo es igual

En [BigDecimal](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/math/BigDecimal.html), el valor se representa como un entero sin escala multiplicado por diez elevado a menos la escala. En `4.0`, el entero es 40 y la escala es 1. En `4.00`, es 400 con escala 2. El mismo número se alcanza de dos maneras. Esa distinción pertenece al objeto y no desaparece al compararlo con otro.

- `a.compareTo(b) == 0` significa que no hay diferencia numérica.
- `a.equals(b)` exige el mismo valor y la misma escala.
- `a == b` compara referencias. No es prueba de igualdad de valores.

La escala tampoco es sinónimo de «cantidad de cifras confiables». Si un sensor mide hasta una décima pero su software siempre escribe dos decimales, que el archivo diga `4.00` no demuestra que la medida sea más precisa. Si el origen de cada medida o la resolución validada importan, modela esos datos aparte. Y si necesitas preservar el texto original, guarda el texto: `BigDecimal` no distingue aspectos como un signo positivo explícito o los ceros iniciales.

Tampoco mezcles esta discusión con el error de convertir desde `double`. El constructor `new BigDecimal("0.1")` interpreta texto decimal; `new BigDecimal(0.1)` convierte exactamente el valor binario que recibió, que no es el decimal exacto 0.1. `valueOf(double)` toma otro camino mediante la representación textual del `double`, pero no puede recuperar dígitos que se perdieron antes. Si tu archivo ya trae una cadena decimal, parsea esa cadena directamente. Normalizar ceros finales no repara una conversión imprecisa anterior.

## La misma colección aparente, con dos reglas distintas

Un `HashMap` usa el hash para localizar candidatos y `equals` para identificar la clave. De ahí que `put(4.0, "primero")` y `put(4.00, "segundo")` puedan dejar dos entradas. Aun si dos claves distintas tienen alguna colisión de hash, no se vuelven iguales por ello. En un `TreeMap` natural, en cambio, el segundo `put` encuentra una clave equivalente por comparación numérica. Si ambos registros importan, esa actualización del valor es una pérdida, no una deduplicación exitosa.

La diferencia aparece también sin insertar el segundo dato. Después de añadir solo `4.0`, un `HashSet` no encontrará `4.00` mediante `contains`, mientras que un `TreeSet` natural sí. [Comparable](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/Comparable.html) identifica a `BigDecimal` como una excepción a la consistencia habitual entre orden natural y `equals`. [TreeSet](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/TreeSet.html) explica que el árbol compara por su orden y que un orden inconsistente con `equals` no respeta el contrato general de `Set`. No conviene pasar ese árbol a capas que esperan poder compararlo con cualquier otro conjunto y obtener la misma noción de pertenencia.

| Lo que significa «misma clave» | Representación o colección |
| --- | --- |
| Mismo número, sin importar escala | Clave normalizada en un mapa hash; árbol sobre las mismas claves si hace falta orden. |
| Mismo número y misma escala | `BigDecimal` original en mapa hash; comparador numérico con desempate por escala en árbol. |
| Misma unidad y resolución de almacenamiento | Clave compuesta con unidad; decimal con escala fija validada. |
| Misma observación, no solo misma medida | Identificador de observación. Usa la medida como dato o índice secundario, no como identidad. |

La última fila evita un problema que ninguna función de igualdad arregla: dos medidas del mismo valor pueden corresponder a muestras distintas. Si el propósito es listar todas las observaciones, conserva ambas bajo la misma clave mediante una lista, o asigna un identificador a cada observación y construye el índice numérico como producto aparte.

## Un laboratorio de claves, no de precisión binaria

Guarda el siguiente ejemplo como `DecimalKeys.java`. Ejecuta `java -version` para registrar tu versión y `java DecimalKeys.java` con un JDK 21. Esto no necesita Maven ni librerías de terceros. Los conjuntos reciben las mismas dos cadenas; al buscar antes de la segunda inserción, puedes observar la diferencia sin depender del orden de iteración.

```java title="DecimalKeys.java"
import java.math.*;
import java.util.*;

class DecimalKeys {
    public static void main(String[] args) {
        var a = new BigDecimal("4.0");
        var b = new BigDecimal("4.00");
        System.out.println("equals=" + a.equals(b) + ", compareTo=" + a.compareTo(b));
        var hash = new HashSet<BigDecimal>();
        var tree = new TreeSet<BigDecimal>();
        hash.add(a);
        tree.add(a);
        System.out.println("contains antes: " + hash.contains(b) + "/" + tree.contains(b));
        hash.add(b);
        tree.add(b);
        System.out.println("tamaños: " + hash.size() + "/" + tree.size());

        var exact = new TreeSet<BigDecimal>(
            Comparator.<BigDecimal>naturalOrder().thenComparingInt(BigDecimal::scale));
        exact.addAll(List.of(a, b));
        System.out.println("árbol con escala: " + exact.size());
        var numeric = new HashMap<BigDecimal, Integer>();
        for (var input : List.of("4.0", "4.00", "4.01", "0E+3", "0.000", "600.0")) {
            numeric.merge(new BigDecimal(input).stripTrailingZeros(), 1, Integer::sum);
        }
        System.out.println("conteos: " + numeric.get(new BigDecimal("4.000").stripTrailingZeros())
            + "/" + numeric.get(BigDecimal.ZERO));
        System.out.println("600.0: " + new BigDecimal("600.0").stripTrailingZeros()
            + ", plano=" + new BigDecimal("600.0").stripTrailingZeros().toPlainString());
        try {
            new BigDecimal("4.001").setScale(2, RoundingMode.UNNECESSARY);
            throw new AssertionError("Se esperaba rechazar 4.001");
        } catch (ArithmeticException expected) {
            System.out.println("4.001 rechazada");
        }
    }
}
```

Salida observada en OpenJDK 21.0.13.1:

```text
equals=false, compareTo=0
contains antes: false/true
tamaños: 2/1
árbol con escala: 2
conteos: 2/2
600.0: 6E+2, plano=600
4.001 rechazada
```

El árbol con escala compara primero el valor y, solo si hay empate, la escala. Para dos `BigDecimal` que tienen igual valor numérico e igual escala, los enteros sin escala coinciden. Por eso el comparador devuelve cero exactamente donde `equals` devuelve verdadero. El orden de escalas elegido es ascendente; no es una prioridad del dominio, solo un desempate explícito. Si el orden de negocio requiere que primero aparezcan las representaciones de mayor escala, invierte solo el desempate. No alternes arbitrariamente la dirección de la comparación según el origen del dato: el árbol necesita un orden estable.

El segundo control consolida los ceros, incluidos los escritos con exponente, en una única clave; también mantiene `4.01` separada del grupo de `4.0`. La salida de `600.0` muestra un detalle importante: al eliminar ceros, la escala puede hacerse negativa. El número sigue siendo 600 aunque la representación canónica de `toString()` sea `6E+2`. Si un contrato textual no acepta exponentes, aplica `toPlainString()` al serializar valores de tamaño acotado. No uses el formato de interfaz como clave accidental: puede agregar separadores, variar por configuración regional o cambiar después de un ajuste de diseño. Además, la forma plana puede necesitar muchos caracteres si admites exponentes grandes: limita la longitud y el rango según el formato de entrada.



## Cómo aplicar cada política sin introducir otra ambigüedad

Si solo importa el número, una pequeña función `keyOf` puede invocar `stripTrailingZeros()` en cada acceso. Úsala para guardar, recuperar, borrar y comprobar pertenencia. Si el código normaliza solo antes de `put`, una posterior búsqueda con `4.000` vuelve a fallar. Cuando varias capas comparten el almacén, un tipo de clave propio o una API que construya las claves internamente reduce la posibilidad de que un cliente se salte la regla. Conserva el valor original en el registro si más adelante necesitas formatearlo con su escala de ingreso.

Para una resolución fija, `setScale(2, RoundingMode.UNNECESSARY)` convierte `4.0` en `4.00` y permite `4.000`, pero rechaza `4.001`. Eso valida que el número es representable exactamente con dos decimales; **no** valida que el texto de entrada venga escrito con dos decimales. Si lo que exige el protocolo es literalmente dos cifras después del punto, valida la sintaxis del mensaje por separado. Y si el producto realmente debe redondear, haz de ese redondeo una decisión independiente, con modo explícito y pruebas alrededor de los límites. Dos valores distintos después de parsear pueden terminar bajo la misma clave tras un redondeo. Decidir qué hacer con ambos registros no es responsabilidad de `BigDecimal`.

Si las escalas diferentes siguen siendo significativas, evita normalizar y usa el comparador con desempate solo cuando necesites orden. Una alternativa es ordenar una lista de las entradas de un `HashMap` en el momento de generar el reporte. Así, el almacenamiento conserva su criterio de identidad y la interfaz obtiene un orden explícito sin que la colección ordenada redefina qué se guarda. En cambio, si necesitas consultas repetidas por rangos, un árbol construido desde el inicio puede resultar más natural. No uses su orden para ocultar una decisión de identidad que el dominio todavía no tomó.

Evita una tercera salida aparente: considerar iguales números «suficientemente cerca» directamente en el comparador. Con tolerancia 0.1, 1.00 puede estar cerca de 1.09, y 1.09 de 1.18, sin que 1.00 esté cerca de 1.18. Esa regla no genera grupos transitivos, por lo que no es una manera válida de ordenar claves del árbol. Si el requisito real son intervalos, define límites, política para las fronteras y un identificador de intervalo explícito. Eso agrupa por una regla examinable en lugar de hacer depender el resultado del orden de inserción.

## Migrar un índice sin tirar registros

Antes de cambiar la colección o la representación, toma un conjunto sintético que reproduzca lo recibido por producción: incluye dos escalas para el mismo número, un valor vecino, cero con varias escalas y al menos un exponente permitido. En un entorno seguro, construye el índice nuevo en paralelo sobre una copia autorizada, o ensaya con datos generados si no puedes usar los originales. Cuenta cuántas claves antiguas convergen en cada clave nueva. Que disminuya el número de claves puede ser correcto; que disminuya el número de observaciones sin una política explícita no lo es.

Usa una operación con política visible. Si agregas recuentos, `merge` con una suma como la del laboratorio hace explícita la agregación. Si guardas referencias a observaciones, una lista de identificadores conserva el rastro de cada una. Si el dato solo debería aparecer una vez, registra o rechaza colisiones al construir la vista. No dejes que un `put` silencioso convierta el registro recibido al final en el ganador por accidente. Antes de sustituir el índice, comprueba que buscar, insertar y eliminar aplican el mismo criterio y que los clientes del dato no esperaban otra cosa.

Si también hay almacenamiento externo, comprueba por separado su igualdad y serialización. La representación de una columna decimal, un número JSON y una clave de Java no tienen por qué conservar los mismos detalles. Un intercambio entre cliente y servidor puede transformar `4.00` en `4` y seguir siendo numéricamente correcto. Para saber si una escala debe sobrevivir, prueba una ida y vuelta con el serializador, el controlador y el destino efectivos, no solo con el objeto en memoria. Esa prueba queda fuera del laboratorio Java mostrado arriba.

## Las pruebas que ayudan a volver al problema correcto

Una prueba con dos instancias de `4.00` no distingue las políticas: todos los enfoques razonables pasan. Comprueba que `4.0` y `4.00` hacen una sola agrupación **solo** cuando la regla es numérica, que `4.01` sigue aparte y que el código rechaza `4.001` cuando exige dos decimales exactos. Verifica también que las claves equivalentes se recuperan con una instancia recién construida desde el texto, no con la misma referencia usada al insertar.

Para el comparador que conserva la escala, prueba que devuelve cero si y solo si `equals` devuelve verdadero en una muestra que incluya exponentes y escalas positivas y negativas. Para el normalizador, comprueba que aplicar la transformación dos veces produce la misma clave que aplicarla una vez. Acompaña los casos de agrupación con un control del total de observaciones: la suma de los grupos debe dar lo mismo que el total antes de indexar, a menos que exista una regla explícita de descarte. Finalmente, no pruebes órdenes accidentales de `HashMap`: si el orden importa, debe formar parte del contrato de salida o de la colección elegida.

Al reencontrar el síntoma inicial, la primera pregunta útil no es «¿cuál de los dos métodos está mal?», sino «¿qué significa la misma clave aquí?». Si la respuesta cambia entre servicios, quizá necesites un tipo para la observación, otro para su valor normalizado y otro para representarlo en pantalla. Separarlos permite que el informe consolide `4.0` y `4.00` sin que el importador pierda ninguno de los registros que entregaron ese valor.


## Fuentes

- [Oracle: contrato de TreeMap](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/TreeMap.html)
- [Oracle: contrato de HashMap](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/HashMap.html)
