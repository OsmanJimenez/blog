Dos usuarios escriben lo que ven como una sola letra: `é`. El primero utiliza el carácter precompuesto; el segundo, una `e` seguida de un acento combinante. Un campo con límite de un carácter puede aceptar el primero y rechazar el segundo si su servidor usa `String.length()`. Un emoji como 😀 puede quedar partido por un `substring(0, 1)`. Y si se cambia el límite a puntos de código, una bandera o una familia de emojis todavía puede contarse como varias unidades.

La decisión no consiste en reemplazar todos los `length()` por otra función. Consiste en definir **qué unidad protege cada límite**: unidades UTF-16 para trabajar con índices de Java; puntos de código para procesar valores Unicode; unidades de texto percibidas para una experiencia de edición; y bytes cuando hay un presupuesto de almacenamiento o transporte.

En un laboratorio sintético con OpenJDK 21.0.13.1, nueve entradas dieron cuatro medidas diferentes. Además de comprobar los recuentos y compararlos con la expresión regular `\X`, el programa verifica cortes, normalización y rechazo de una cadena UTF-16 mal formada. No se ha probado ningún navegador, teclado, base de datos o sistema de producción.

## Cuatro límites distintos, una sola cadena

Supongamos que diseñamos un editor de nombres de álbumes. Sus reglas podrían ser: hasta 24 unidades que el usuario perciba al escribir, un presupuesto de 96 bytes UTF-8 para el valor y prohibición de texto mal formado. Son decisiones sintéticas del ejemplo, no límites impuestos por Java.

| Pregunta | Unidad | Operación en Java 21 |
| --- | --- | --- |
| ¿Hasta dónde puedo indexar esta cadena? | Unidades de código UTF-16 | `s.length()` |
| ¿Cuántos puntos de código contiene? | Valores Unicode, con el tratamiento de surrogates aislados de Java | `s.codePointCount(0, s.length())` |
| ¿Cuántas unidades de texto puedo recorrer sin partir secuencias combinadas? | Clústeres de grafemas extendidos | `BreakIterator.getCharacterInstance(Locale.ROOT)` |
| ¿Cuántos bytes ocupa al codificarse? | Bytes UTF-8 | `StandardCharsets.UTF_8.newEncoder()` |

El [contrato de String en Java 21](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/String.html) trabaja con índices UTF-16. Un `char` representa una unidad de 16 bits, no necesariamente un punto de código completo. Los valores suplementarios se representan mediante un par de surrogates (sustitutos). Esto explica que un emoji aislado pueda tener longitud dos y solo un punto de código.

El punto de código tampoco describe necesariamente una unidad percibida. El anexo [Unicode Text Segmentation, UAX #29](https://www.unicode.org/reports/tr29/) define reglas de segmentación, entre ellas los clústeres de grafemas extendidos: una aproximación útil para recorrer secuencias que no deberían separarse al editar texto. No son sinónimo de glifo, ancho en pantalla, sílaba ni palabra. Un mismo clúster puede ocupar anchos distintos según la tipografía y el entorno de representación.

Esa distinción importa incluso si un producto solo se distribuye en Colombia. Las tildes, las formas de escribir nombres y símbolos, las banderas y los teclados móviles llegan al sistema sin pedir que se active una modalidad especial de internacionalización.

## El laboratorio: una tabla que desmonta la equivalencia

El siguiente programa se ejecutó sin dependencias externas. El método `checkedBytes` no usa el tamaño de almacenamiento interno del objeto String: codifica explícitamente el texto en UTF-8, con el comportamiento de error del codificador.

```java title="Graphemes.java"
import java.nio.CharBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.StandardCharsets;
import java.text.BreakIterator;
import java.text.Normalizer;
import java.util.Locale;
import java.util.regex.Pattern;

public class Graphemes {
    record Case(String label, String text, int units, int points, int clusters, int bytes) {}
    static int countGraphemes(String s) {
        BreakIterator i = BreakIterator.getCharacterInstance(Locale.ROOT);
        i.setText(s);
        int n = 0;
        for (int end = i.first(); (end = i.next()) != BreakIterator.DONE;) n++;
        return n;
    }
    static String prefixGraphemes(String s, int max) {
        if (max < 0) throw new IllegalArgumentException("max negativo");
        BreakIterator i = BreakIterator.getCharacterInstance(Locale.ROOT);
        i.setText(s);
        int end = i.first();
        for(int n = 0; n < max; n++) {
            int next = i.next();
            if (next == BreakIterator.DONE) return s;
            end = next;
        }
        return s.substring(0, end);
    }
    static int checkedBytes(String s) throws CharacterCodingException {
        return StandardCharsets.UTF_8.newEncoder().encode(CharBuffer.wrap(s)).remaining();
    }
    static void check(boolean condition, String label) {
        if (!condition) throw new AssertionError(label);
    }
    public static void main(String[] args) throws Exception {
        Case[] cases = {
            new Case("ASCII", "Hola", 4, 4, 4, 4),
            new Case("precompuesta", "\u00e9", 1, 1, 1, 2),
            new Case("descompuesta", "e\u0301", 2, 2, 1, 3),
            new Case("emoji", "😀", 2, 1, 1, 4),
            new Case("modificador", "👍🏽", 4, 2, 1, 8),
            new Case("bandera", "🇨🇴", 4, 2, 1, 8),
            new Case("familia", "👩‍👩‍👧‍👦", 11, 7, 1, 25),
            new Case("mixto", "A👩‍👩‍👧‍👦e\u0301", 14, 10, 3, 29),
            new Case("vacía", "", 0, 0, 0, 0)
        };
        var pattern = Pattern.compile("\\X");
        for (var c : cases) {
            String s = c.text();
            int[] actual = {s.length(), s.codePointCount(0, s.length()), countGraphemes(s), checkedBytes(s)};
            check(actual[0] == c.units() && actual[1] == c.points() &&
                    actual[2] == c.clusters() && actual[3] == c.bytes(), c.label());
            check(pattern.matcher(s).results().count() == c.clusters(), c.label()+" regex");
            System.out.printf("%s\t%d\t%d\t%d\t%d%n", c.label(), actual[0], actual[1], actual[2], actual[3]);
        }
        String s = cases[7].text();
        check(prefixGraphemes(s,0).equals(""), "0");
        check(prefixGraphemes(s,1).equals("A"), "1");
        check(prefixGraphemes(s,2).equals("A👩‍👩‍👧‍👦"), "2");
        check(prefixGraphemes(s,5).equals(s), "overlong");
        String emoji = "😀X";
        check(Character.isHighSurrogate(emoji.substring(0,1).charAt(0)), "split surrogate");
        check(emoji.substring(0, emoji.offsetByCodePoints(0,1)).equals("😀"), "code point prefix");
        check(!"e\u0301".substring(0,1).equals("e\u0301"), "split combining sequence");
        check("e\u0301".substring(0, "e\u0301".offsetByCodePoints(0,1)).equals("e"), "code point split");
        check(Normalizer.normalize("e\u0301", Normalizer.Form.NFC).equals("\u00e9"), "NFC");
        check(countGraphemes(Normalizer.normalize("e\u0301", Normalizer.Form.NFC)) == 1, "NFC graphemes");
        try { checkedBytes("\uD83D"); throw new AssertionError("isolated surrogate accepted"); }
        catch (CharacterCodingException expected) { System.out.println("surrogate aislado rechazado por encoder"); }
        try { prefixGraphemes(s,-1); throw new AssertionError("negative accepted"); }
        catch (IllegalArgumentException expected) {}
        System.out.println("PASS 30 comprobaciones");
    }
}
```

Guarda el código en `Graphemes.java` con codificación UTF-8 y ejecuta `java Graphemes.java` en un JDK 21. Se utiliza el modo de ejecución de archivo fuente de Java, por lo que no hacen falta Maven ni Gradle. Los números esperados del arreglo se convierten en aserciones: si el entorno los interpreta de forma distinta, el proceso interrumpe la ejecución con un error, en lugar de entregar una tabla engañosa.

Resultado real del laboratorio:

| Cadena | Unidades UTF-16 | Puntos de código | Grafemas | Bytes UTF-8 |
| --- | ---: | ---: | ---: | ---: |
| Hola | 4 | 4 | 4 | 4 |
| é precompuesta | 1 | 1 | 1 | 2 |
| e + acento combinante | 2 | 2 | 1 | 3 |
| 😀 | 2 | 1 | 1 | 4 |
| 👍🏽 | 4 | 2 | 1 | 8 |
| 🇨🇴 | 4 | 2 | 1 | 8 |
| 👩‍👩‍👧‍👦 | 11 | 7 | 1 | 25 |
| A + familia + e con acento combinante | 14 | 10 | 3 | 29 |
| cadena vacía | 0 | 0 | 0 | 0 |

El programa completó nueve casos, cada uno con una comprobación conjunta de las cuatro métricas y otra del recuento por regex, más doce comprobaciones adicionales de cortes, normalización y entradas inválidas. Total: 30 comprobaciones superadas. No es un benchmark, ni pretende medir todos los clústeres existentes en Unicode.

Miremos la familia: contiene cuatro puntos de código de personas y tres conectores Zero Width Joiner (ZWJ). Son siete puntos de código, once unidades UTF-16 y veinticinco bytes UTF-8. La implementación probada reconoce una sola unidad de grafema. Una regla de producto que anuncia «24 caracteres» resulta ambigua si no expresa cuál de esos números significa.

La bandera de Colombia ilustra otro mecanismo: dos indicadores regionales se agrupan de acuerdo con las reglas de segmentación. Contar únicamente cualquier símbolo cuyo valor sea superior a U+FFFF no resuelve cómo debe agruparse. Tampoco conviene codificar a mano la lista de secuencias emoji para hacer este recuento: el algoritmo Unicode describe fronteras y depende de propiedades que evolucionan.

## Cortar sin dejar una secuencia a medias

`substring` acepta índices en la misma unidad que `length`. Si se le pide un límite situado dentro de un par surrogate, no comprueba automáticamente que el resultado represente un valor Unicode completo. En la prueba, el prefijo de longitud uno de `😀X` conserva el surrogate alto sin el bajo. El resultado sigue siendo un String de Java, pero el codificador UTF-8 estricto lo rechaza.

Si el contrato habla de puntos de código, hay que convertir esa cantidad en un índice UTF-16:

```java
int points = s.codePointCount(0, s.length());
int requested = 3;
int end = s.offsetByCodePoints(0, Math.min(points, requested));
String prefix = s.substring(0, end);
```

El ejemplo presupone `requested >= 0` y una entrada válida. El recorte conserva pares surrogate, pero todavía puede dejar fuera un acento combinante o un modificador que pertenezca al mismo grafema. El laboratorio demuestra precisamente que cortar `e\u0301` a un punto de código conserva `e` sin el acento. Es un resultado válido a nivel de codificación y posiblemente incorrecto a nivel de producto.

Cuando el límite es de grafemas, la función `prefixGraphemes` del laboratorio usa las posiciones que devuelve el iterador de fronteras. Esas posiciones sí son índices de String, no cantidades de grafemas. El resultado de cortar a dos grafemas la cadena que comienza por A y una familia mantiene el emoji completo. Cortar a cero devuelve la cadena vacía, y solicitar más unidades de las disponibles devuelve la cadena original.

El [Javadoc de BreakIterator de Java 21](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/text/BreakIterator.html) describe el comportamiento de su análisis de límites de caracteres mediante clústeres extendidos. Elegimos explícitamente `Locale.ROOT` para que el ejemplo no dependa de la configuración regional predeterminada de la máquina. No se deduce de estos nueve casos que cualquier versión de Java o implementación de internacionalización produzca exactamente las mismas fronteras.

Otra opción es el patrón `Pattern.compile("\\X")`. La [referencia de Pattern](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/regex/Pattern.html) documenta el patrón de grafema extendido y el límite `\b{g}`. En la prueba, cuenta exactamente lo mismo que BreakIterator para las nueve entradas. Para un recorte expresado mediante posiciones o un recorrido con un número máximo prefiero el iterador, porque hace visible el índice final y permite salir pronto. Para una tarea que ya recorre coincidencias de una expresión regular, `\X` es una alternativa razonable. No se midieron diferencias de rendimiento entre ambos métodos.

No conviertas este resultado en una promesa de presentación: no mide el ancho tipográfico que ocupará el texto. Una unidad de grafema puede exceder una columna de un terminal, y un grupo de letras podría verse unido mediante una ligadura. El ajuste por píxeles sigue correspondiendo al motor de renderizado.

## La normalización no es un contador

El acento precompuesto y la secuencia descompuesta tuvieron diferente número de puntos de código y bytes, aunque el recuento de grafemas coincidió. `Normalizer.normalize(..., Normalizer.Form.NFC)` transformó el segundo ejemplo en el primero. La [referencia de Normalizer](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/text/Normalizer.html) distingue formas de normalización canónica y de compatibilidad.

Si una política define que dos representaciones canónicamente equivalentes de un nombre deben considerarse iguales, una forma canónica puede ayudar. Pero decidir normalizar también afecta persistencia, comparación, claves, firmas de contenido y trazabilidad. Los hashes de los bytes antes y después de normalizar no tienen por qué coincidir. No se debe aplicar automáticamente la normalización de compatibilidad NFKC a contraseñas, secretos, documentos firmados o datos opacos cuyo significado depende del valor exacto.

NFC tampoco elimina por arte de magia la necesidad de medir grafemas: no convierte una bandera compuesta por indicadores regionales en un único punto de código. No hay una función única que normalice, mida, trunque y valide a la vez todos los contratos posibles.

La decisión práctica consiste en establecer cuándo se normaliza y cuándo se comprueba cada límite. Por ejemplo, si el nombre de álbum se guarda normalizado a NFC, la validación del presupuesto UTF-8 debe contar el valor que realmente se almacenará. Si solo se crea una clave normalizada para búsquedas, esa clave y el texto original son valores distintos y podrían requerir presupuestos diferentes.

Esta es una distinción similar a la que aparece cuando [se usan valores BigDecimal como claves y se confunden equals y compareTo](/posts/java-bigdecimal-equals-compareto-claves/): la igualdad que interesa al producto no es automáticamente la misma que define la representación interna.

## Diseño de una validación que no confunda capas

Para el nombre de álbum, tomaría tres decisiones separadas.

1. Rechazar texto mal formado antes de normalizar o recortar. La decodificación de entrada debe tener una política explícita para datos inválidos. No basta con que el objeto Java exista.
2. Aplicar solo la normalización que pertenezca al contrato del nombre. Confirmar si el producto necesita equivalencia canónica o preservación textual exacta.
3. Validar grafemas y bytes, devolviendo errores distintos. Si se excede un límite, informar cuál es y permitir corregirlo antes de guardar.

Un usuario con 24 letras latinas simples puede estar lejos del presupuesto de bytes, mientras que pocos clústeres que contengan secuencias largas de emoji pueden acercarse a él. El tamaño de los grafemas no tiene un límite pequeño como el de un par surrogate. No sirve calcular `24 * 4` y asumir que esa cifra cubre cualquier conjunto de 24 grafemas.

La multiplicidad de límites también protege un sistema frente a entradas excesivas. Si se permite cualquier número de marcas combinantes, una cadena puede tener un único grafema y ocupar muchos bytes. Conviene comprobar en el borde de transporte que el cuerpo de la solicitud tenga un tamaño razonable antes de materializar o recorrer campos grandes. El límite por grafemas sigue siendo una decisión de experiencia de usuario, no un control suficiente de recursos.

Hay además una sutileza al usar el encoder. La [documentación de CharsetEncoder](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/nio/charset/CharsetEncoder.html) explica cómo informar, ignorar o reemplazar entradas mal formadas. En el laboratorio, el encoder de UTF-8 creado para cada operación rechaza el surrogate aislado; una API de conveniencia puede sustituirlo. Si el resultado se va a almacenar, aceptar silenciosamente la sustitución significa cambiar el texto sin informar. Un error de entrada es preferible cuando preservar el contenido importa.

En un servicio Java, escribiría una función de validación de dominio que devuelva el nombre aceptado o un error específico de formato, grafemas o bytes. La función no necesita conocer HTTP, una base de datos o el formulario. El adaptador que reciba JSON traduce el error a la respuesta acordada. Es el mismo enfoque de separar la frontera de entrada de las operaciones internas que se desarrolla para [validar JSON mediante uniones discriminadas y never en TypeScript](/posts/typescript-uniones-discriminadas-never-json/).

## Pruebas para que frontend y backend coincidan

Antes de implementar esta política en dos lenguajes, acuerda ejemplos y salidas esperadas. No presupongas que un contador incorporado en el control de entrada implementa el mismo algoritmo que el servicio. Una UI puede usar recuentos de unidades UTF-16, aunque la regla de negocio hable de grafemas. Asimismo, un navegador actualizado y un JDK específico pueden tener tablas o algoritmos Unicode de distintas versiones.

Usaría un archivo de fixtures pequeño, compartido entre los tests del cliente y del servicio: ASCII, acento precompuesto y descompuesto, emoji con modificador, bandera, secuencia ZWJ, cadenas vacías, límites exactos y entrada mal formada donde el runtime lo permita. Añadiría pruebas de que un prefijo resultante no parte un grafema y de que no se truncó texto al guardar, salvo que el recorte sea una decisión explícita del usuario.

Si ya existe una columna que almacena los nombres, también comprobaría con entradas sintéticas en el motor y codificación reales. El tamaño de una cadena Java no demuestra por sí solo cómo una base de datos define un límite ni cómo serializa el adaptador. Esta parte no se ejecutó en el laboratorio y requiere pruebas del sistema concreto.

Cuando se actualice el JDK, ejecuta los fixtures de nuevo. Si cambia un caso, revisa las reglas de segmentación de esa versión antes de decidir si es un error o una corrección del estándar. No es necesario congelar Unicode indefinidamente, pero sí coordinar cualquier cambio que altere una política de validación observable.

Finalmente, evita resolver de forma implícita dos requisitos distintos: puede ser correcto rechazar el texto completo al superar un límite de persistencia y, al mismo tiempo, ofrecer una previsualización abreviada para una tarjeta. Ambas usan cadenas; la primera protege un contrato y la segunda es una presentación. Guardar el prefijo en lugar del original para reutilizar la misma función sería un cambio de datos difícil de detectar.

Si la pregunta es «¿cuántos caracteres tiene esta cadena?», primero responde qué significa carácter en ese contexto. Para índices de Java, conserva las unidades UTF-16; para recorrer valores Unicode, usa puntos de código; para editar texto visible, elige fronteras de grafemas; para codificar o persistir, mide bytes de la representación acordada. Esa decisión es más importante que cualquier cambio aislado de API.
