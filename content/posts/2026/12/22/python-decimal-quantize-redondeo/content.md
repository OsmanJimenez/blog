Para redondear una medición decimal en Python sin cambiar el significado de los datos, convierte el **texto original** con `Decimal`, conserva la precisión durante el cálculo y aplica `quantize` con una regla explícita en el punto que define el contrato. Si escribes `Decimal(2.675)`, ya entraste por otro camino: conviertes el valor binario aproximado de un `float`, no el decimal exacto que parece indicar el literal. Incluso con el mismo modo de redondeo, la diferencia puede cambiar el resultado publicado.

En una prueba aislada con CPython 3.12.16, `Decimal('2.675')` se redondeó a `2.68` mientras que `Decimal(2.675)` dio `2.67`, ambos con dos posiciones y desempate al par. El laboratorio también comprobó el empate negativo, la lectura desde JSON y una agregación que cambia de resultado según cuándo redondees. Los datos son sintéticos; no es un estudio de precisión de sensores ni una recomendación de contabilidad.

## Dos constructores, dos números

Supón que un equipo recibe una tabla de medidas y debe publicar una ficha que siempre muestre dos decimales. La entrada decimal `2.675` está exactamente entre `2.67` y `2.68`. Pero el valor representable almacenado al leer el literal como `float` queda un poco por debajo. Convertir ese valor con `Decimal` conserva su información binaria, expresada ahora en decimal. No lo reinterpreta como la cadena que escribiste.

| Entrada al constructor | Número que representa | Resultado a dos lugares, empate al par |
|---|---|---|
| `Decimal('2.675')` | Exactamente 2.675 | 2.68 |
| `Decimal(2.675)` | 2.67499999999999982236431605997495353221893310546875 | 2.67 |
| `Decimal(str(2.675))` | Exactamente 2.675, tras tomar la representación corta del float | 2.68 |

La tercera fila no es una estrategia general de recuperación. Por ejemplo, `str(0.1 + 0.2)` da `'0.30000000000000004'` en el laboratorio. Si una etapa anterior ya aproximó o combinó los valores, el texto generado desde el número no sabe qué pretendía el productor. Al migrar una tubería antigua, distingue los decimales recuperables desde una fuente de texto de los datos que existen solo como `float`. Puedes convertir con `Decimal.from_float` si de verdad quieres preservar exactamente el valor binario recibido; documenta esa elección, en vez de presentarla como una vuelta al dato anterior.

Otra señal engañosa es que imprimir un `float` puede mostrar el valor esperado en pantalla. La representación breve está diseñada para ser útil al leerla y permitir recuperar el mismo `float`, no para desplegar cada dígito de su valor exacto. Por eso una prueba que solo compara capturas o cadenas de depuración no encuentra necesariamente el origen de una diferencia de redondeo.

## Elige escala, empate y momento por separado

`Decimal('0.01')` indica que el resultado debe tener exponente −2. Esta es una elección sobre la escala de salida. La política de empate es otra decisión: con `ROUND_HALF_EVEN`, si dos vecinos están a la misma distancia se elige el que tiene el último dígito par. Con `ROUND_HALF_UP`, un empate se aleja de cero. Ante un valor no equidistante, ambas reglas redondean al vecino más próximo.

El valor `2.675` no basta para distinguir ambas políticas: las dos producen `2.68` cuando la entrada es exacta. Prueba también `1.225`, para el que el par es `1.22` y alejarse de cero produce `1.23`. Incluye el reflejo negativo: `-1.225` da `-1.22` o `-1.23` respectivamente. Un ejemplo negativo detecta la interpretación incorrecta de “hacia arriba” como “hacia el número mayor”.

El nombre de la regla debe describir el comportamiento, no servir de reemplazo al contrato. Si el informe permite cambiar de dos a tres posiciones, ese cambio no implica mover automáticamente el redondeo a cada lectura. De igual forma, si el equipo adopta otra política de empate por compatibilidad con un sistema de publicación, no tiene por qué cambiar la representación intermedia. Mantener las tres decisiones independientes reduce las regresiones y permite comparar la salida antigua y la nueva.

`quantize` toma el exponente del segundo argumento, no el número como incremento arbitrario. Pasarle `Decimal('0.05')` fija dos posiciones, pero **no** redondea a múltiplos de cinco centésimas. Si tu requisito es trabajar con escalones discretos, usa una operación que lleve el valor a unidades del escalón, aplique la regla a esas unidades y vuelva a la escala inicial. Comprueba empates y negativos con ejemplos del dominio antes de adoptarla.

## Reproduce la diferencia antes de cambiar la aplicación

El siguiente ejemplo no necesita paquetes ni red. Ejecuta el archivo con Python 3.12; si usas otra versión, registra cuál. Las aserciones comparan resultados numéricos y, donde importa la escala, también comparan texto. `Decimal('5.00') == Decimal('5')` no demuestra por sí solo que una exportación muestre dos posiciones.

```python
from decimal import Decimal, ROUND_HALF_EVEN, ROUND_HALF_UP, localcontext, Inexact
import json

D = Decimal
step = D('0.01')
def q(value, rule=ROUND_HALF_EVEN):
    return value.quantize(step, rounding=rule)

assert str(D(2.675)) == '2.67499999999999982236431605997495353221893310546875'
assert q(D('2.675')) == D('2.68')
assert q(D(2.675)) == D('2.67')
assert q(D(str(2.675))) == D('2.68')
assert D(str(0.1 + 0.2)) != D('0.3')
assert q(D('1.225')) == D('1.22')
assert q(D('1.225'), ROUND_HALF_UP) == D('1.23')
assert q(D('-1.225')) == D('-1.22')
assert q(D('-1.225'), ROUND_HALF_UP) == D('-1.23')
assert str(q(D('5'))) == '5.00'
body = '{"value":2.675}'
assert str(json.loads(body, parse_float=D)['value']) == '2.675'
xs = [D('0.015')] * 3
assert sum(q(x) for x in xs) == D('0.06')
assert q(sum(xs)) == D('0.04')
with localcontext() as ctx:
    ctx.traps[Inexact] = True
    assert q(D('1.230')) == D('1.23')
    try:
        q(D('1.231'))
    except Inexact:
        pass
    else:
        raise AssertionError('Se aceptó una pérdida no permitida')
print('15 comprobaciones correctas')
```

El agregado tiene una diferencia independiente del tipo binario. Tres lecturas de `0.015` publicadas individualmente como `0.02` suman `0.06`. Si sumas las lecturas exactas antes de publicar, obtienes `0.045`, que a dos posiciones con empate al par da `0.04`. Ambas rutas usan la misma escala y la misma política, pero responden a preguntas distintas. Una lista de mediciones que se presentan ya discretizadas puede requerir que el total cuadre con los renglones visibles; un informe del instrumento puede exigir acumular los valores de origen. Escribe una prueba de conciliación con un conjunto donde ambos caminos difieran. Si tus casos de prueba solo tienen números que ya son múltiplos de `0.01`, no detectarán un cambio accidental de orden.

La última prueba configura la trampa `Inexact` en un contexto temporal. `1.230` puede convertirse en `1.23` sin alterar el valor; `1.231` no. Esto permite separar el flujo que acepta una pérdida explícita del flujo que quiere rechazarla. No confundas “sin pérdida numérica” con “exige exactamente dos caracteres decimales”: para lo segundo debes validar la forma textual de entrada. Una cadena como `1.230` pasa la prueba de exactitud, aunque tenga tres posiciones.

## Conserva el dato desde la entrada hasta el contrato

Si un productor entrega un CSV con valores como `2.675`, conserva la celda como texto hasta validarla y construir el decimal. Para un JSON que contiene números sin comillas, `json.loads(..., parse_float=Decimal)` entrega el texto del literal decimal al constructor antes de que se convierta a punto flotante binario. Los enteros no pasan por `parse_float`; usa una conversión explícita al mapear los campos que comparten tipo. Si tu API permite texto decimal como formato de intercambio, documenta la escala, la unidad, los separadores y el tratamiento de la notación científica. El consumidor puede elegir el tipo apropiado sin ambigüedad.

Valida por separado los casos vacíos, las unidades equivocadas y los valores no finitos. `Decimal` admite infinidades y NaN, que no son mediciones aceptables para muchos contratos. Si el separador visual para el lector es la coma decimal, tradúcelo en una etapa de entrada cuyo idioma esté definido; reemplazar comas de forma global mezcla separadores de miles y decimales. Para un archivo de Colombia, la cadena `1.234,56` puede expresar un valor distinto de lo que un importador de otro formato presupone. Define un único formato de máquina y usa un formato regional diferente solo al presentar los datos.

Al responder JSON, el codificador estándar no serializa objetos `Decimal` automáticamente. Si eliges cadenas, emite una representación que preserve la escala pactada y comprueba que el código receptor no la convierte inmediatamente a un `float` y repite el problema. Si el consumidor espera un número, acuerda el alcance de precisión o usa una salida que escriba un literal decimal sin convertir a binario, y prueba cómo lo decodifica el consumidor real. No conviertas a `float` solo porque es la salida de menor fricción: hacerlo puede ser válido en una interfaz de visualización aproximada, pero cambia la garantía del límite de datos.

## Cuándo basta con float, enteros o formato de texto

Para una gráfica aproximada o una simulación donde la tolerancia se expresa como error relativo, `float` suele ser la representación natural. Una cadena con formato a dos posiciones resuelve la presentación si nadie usa esa cadena como insumo exacto. Si una prueba falla por comparar dos aproximaciones, revisa la tolerancia del dominio en lugar de redondear arbitrariamente cada operación hasta que los casos coincidan.

Los enteros son otra buena opción cuando todo ocurre en una unidad mínima fija, por ejemplo, un registro que solo admite centésimas y no hace operaciones con fracciones de esa unidad. Guardar cada valor como un entero de centésimas convierte la suma en una operación directa. La contrapartida es que dividir, convertir de unidad o recibir lecturas de mayor escala exige decidir cuándo descartar información. No basta con cambiar el tipo de almacenamiento; hay que demostrar que la unidad mínima sirve para todas las etapas.

`Decimal` resulta útil cuando el requisito expresa decimales, la escala de entrada puede variar y los empates son relevantes. No supone aritmética ilimitada. El contexto aplica una precisión a operaciones y puede producir excepciones: si el resultado de `quantize` necesita un coeficiente que no cabe, puede señalar `InvalidOperation`. Define rangos de entrada razonables y usa un `localcontext` cuando una sección requiere precisión o trampas distintas. Mide el mayor valor aceptado, no solo la cantidad de posiciones a la derecha. Una división no terminante también depende del contexto antes de llegar al redondeo final; subir la precisión sin fijar ejemplos límite no demuestra ausencia de un doble redondeo.

## Cómo comprobar una migración

En producción, empieza registrando el tipo de la entrada en cada frontera, no valores sensibles. Localiza dónde aparecen `float`, el parseo JSON, las conversiones de unidad y el primer redondeo. Después construye una tabla pequeña de resultados esperados con un caso exacto, otro apenas por debajo de un empate, el empate propiamente dicho, su negativo y un agregado como el del laboratorio. Añade el mayor valor permitido y un dato inválido que la aplicación deba rechazar sin truncarlo. El laboratorio anterior comprueba la aritmética y el decodificador; todavía falta verificar el productor, la persistencia y el consumidor de tu integración.

Compara primero la salida numérica; luego comprueba que el texto externo tenga la cantidad de posiciones exigida. Finalmente, repite la prueba con ejemplos donde los pasos intermedios cambien la última posición: solo entonces puedes comprobar que la regla se aplicó en el límite correcto. Si necesitas establecer qué garantiza formalmente tu interfaz, la guía de [validación de contratos HTTP y JSON](/posts/angular-pruebas-contratos-http-validar-json/) ayuda a separar el formato del significado y a diseñar pruebas de frontera.

La comprobación decisiva no es que el informe muestre dos decimales, sino que puedas explicar qué dato entró, por qué eligió ese vecino en el empate y si el redondeo ocurrió antes o después de agregar. Si un cambio rompe una de esas respuestas, tendrás una prueba que señale la etapa exacta.
