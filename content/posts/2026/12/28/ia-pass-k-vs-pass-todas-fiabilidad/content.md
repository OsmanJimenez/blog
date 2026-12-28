Un agente automatizado recibe la misma tarea cuatro veces y solo la resuelve correctamente en dos ocasiones. Otro sistema tiene exactamente el mismo porcentaje promedio de éxito, pero resuelve siempre algunas clases de tareas y falla siempre en otras. ¿Cuál es más fiable? La respuesta cambia si el producto puede generar varias alternativas y seleccionar una correcta, o si cada ejecución individual representa una acción que debería completarse bien todas las veces.

Dos métricas permiten separar esas preguntas. `pass@k` estima la probabilidad de que al menos una de k muestras tenga éxito. `pass^k`, popularizada por el trabajo original de τ-bench en agentes con herramientas, estima la probabilidad de que todas las k muestras de una misma tarea sean correctas. No hay una contradicción en que una aumente mientras la otra disminuye al aumentar k: miden condiciones distintas.

El objetivo de este artículo es construir una evaluación pequeña y reproducible que muestre por qué una puntuación promedio no basta para entender la fiabilidad. Se ejecutaron sesenta y cuatro comprobaciones de combinatoria exacta con Python y resultados binarios inventados. No se llamó a modelos de IA ni se publican cifras de rendimiento de un proveedor.

## Una decisión de producto antes que una métrica

Imagina que se utiliza un agente de programación para crear una función pura acompañada de pruebas automáticas. Se generan varias soluciones candidatas, se ejecutan todas en entornos aislados y se conserva únicamente la que supera la suite. En ese flujo, el hecho de que al menos una solución funcione tiene un valor concreto. La persona o el sistema de selección disponen de un verificador que puede comprobar esas alternativas sin provocar efectos irreversibles.

Ahora imagina un agente que controla el inventario de un almacén simulado. La persona solicita mover una unidad de un estante a otro y la herramienta tiene que aplicar exactamente esa modificación. No interesa que alguna de cuatro ejecuciones hipotéticas haga algo correcto si otras tres pueden dejar el inventario en un estado equivocado. La estabilidad por tarea resulta relevante para decidir si el agente opera de forma autónoma o requiere que una persona verifique el resultado.

El primer escenario se acerca a la pregunta de `pass@k`, aunque la puntuación por sí sola no acredita que exista un selector perfecto. El segundo ilustra `pass^k`, aunque la métrica tampoco garantiza por sí sola que los efectos estén autorizados, sean idempotentes o puedan revertirse.

En ambos casos debe definirse primero qué cuenta como un éxito binario. Una función que pasa una prueba superficial pero viola una condición esencial no necesariamente cumple el contrato. Un agente que responde «hecho» sin registrar el cambio no debería obtener un éxito por narrar una acción que el verificador no observó. El método de aceptación deriva de las condiciones del producto y de la evidencia que puede recoger la evaluación.

## Cómo se calcula pass@k

Supongamos que generamos n intentos de la misma tarea y que c de ellos pasan el criterio de aceptación. Seleccionamos al azar k de esos intentos, sin reemplazar ninguno. La cantidad total de grupos posibles es la combinación `C(n, k)`.

Hay `n - c` intentos fallidos. Si todos los elementos del grupo de k proceden de ese conjunto de fallos, no existe ninguna solución correcta en el grupo. La proporción de grupos totalmente fallidos es `C(n-c, k) / C(n, k)`. Su complemento responde la pregunta de `pass@k`.

```text
pass@k = 1 - C(n-c, k) / C(n, k)
```

El estimador aparece en el trabajo que presentó HumanEval para evaluar programas sintetizados. En un conjunto de tareas se calcula una estimación para cada tarea y se promedian esas estimaciones. Esta distinción evita que una tarea que generó accidentalmente muchos más intentos tenga más peso que otra en el resultado general sin una decisión explícita.

Si n es cuatro, c es dos y k es dos, hay seis parejas posibles. Solo una incluye ambos fallos; las otras cinco contienen al menos un éxito. Para esa tarea, `pass@2` es cinco sextos.

Este valor no significa que repetir una acción real automáticamente hasta tener éxito sea seguro. La métrica se construye sobre muestras y una aceptación posterior. Una ejecución real puede modificar un estado y hacer que su siguiente intento comience desde una situación diferente. Se necesita un protocolo separado para acciones con efectos y reintentos, como el explicado en [evaluar reintentos y efectos duplicados de agentes](/posts/evaluar-reintentos-agentes-ia-efectos-duplicados/).

## Cómo se calcula pass^k

La otra pregunta consiste en seleccionar un grupo de k intentos y exigir que todos hayan tenido éxito. En este caso hay c elementos exitosos y únicamente `C(c, k)` combinaciones que contienen solo esos elementos.

```text
pass^k = C(c, k) / C(n, k)
```

Para la misma tarea con cuatro intentos y dos éxitos, solo una de las seis parejas posibles contiene ambos éxitos. Así, `pass^2` es un sexto. No difiere del ejemplo anterior por haber recibido más o menos datos; difiere por la condición que se impone al grupo.

Cuando k vale uno, ambas fórmulas devuelven `c / n`. Por eso una comparación que solo muestre el promedio de éxito de un intento no distingue entre los dos modos de evaluación. El contraste empieza cuando se observa lo que sucede con varias muestras.

El trabajo original de τ-bench propone la métrica para medir la consistencia de un agente en tareas repetidas, en entornos simulados con herramientas y reglas. Utiliza resultados por tarea y distingue ese criterio de la pregunta habitual de generar varias soluciones. El código publicado para su evaluación utiliza las combinaciones anteriores para agregar el resultado de `pass^k`. Aquí usamos las dos métricas sobre el mismo ejemplo sintético para hacer visible su diferencia, no ejecutamos el benchmark completo.

## Dos sistemas con el mismo promedio

Construyamos cuatro tareas, cada una ejecutada cuatro veces en condiciones comparables. Los números de éxitos son:

| Tarea | Sistema A | Sistema B |
|---|---:|---:|
| 1 | 4/4 | 2/4 |
| 2 | 4/4 | 2/4 |
| 3 | 0/4 | 2/4 |
| 4 | 0/4 | 2/4 |

Ambos sistemas obtienen ocho éxitos sobre dieciséis intentos, es decir, 50 %. No podemos concluir que A y B tengan la misma utilidad para cualquier producto. A tiene dos tareas que siempre funcionan en este conjunto observado y dos que nunca funcionan. B muestra resultados intermitentes en todas ellas.

| Métrica | A | B |
|---|---:|---:|
| pass@1 | 50 % | 50 % |
| pass@2 | 50 % | 83,33 % |
| pass@3 | 50 % | 100 % |
| pass@4 | 50 % | 100 % |
| pass^1 | 50 % | 50 % |
| pass^2 | 50 % | 16,67 % |
| pass^3 | 50 % | 0 % |
| pass^4 | 50 % | 0 % |

Los porcentajes de la tabla están calculados con los resultados inventados anteriores. No son probabilidades medidas para un agente real ni estimaciones de una población de tareas más amplia. Incluso el aparente cien por ciento del sistema B en `pass@4` dice que, al elegir las cuatro muestras observadas de cada tarea, se encuentra al menos un éxito. No garantiza que cualquier grupo futuro de cuatro muestras de un sistema no probado vuelva a contener una solución válida.

El contraste tiene una implicación práctica. A podría ser aceptable para tareas de un grupo validado, con un clasificador de solicitudes que permita reconocer cuándo se está en el grupo estable. No debería automatizar sin revisión las otras tareas: el fallo sistemático no desaparece por tener una puntuación de consistencia superior a B. Para un sistema que genera alternativas y dispone de un test objetivo que las selecciona, B puede tener mayor cobertura de situaciones, a cambio de utilizar más intentos.

La puntuación agregada tiene que acompañarse de una distribución de resultados por tarea y clase de tarea. Seleccionar solo la cifra que hace ver mejor a un sistema oculta precisamente las limitaciones que la evaluación debería identificar.

## Un laboratorio de cálculo sin modelos ni servicios

El siguiente programa usa enteros y fracciones exactas; no necesita modelos generativos, conexión a una API ni un coste de inferencia. Compara las fórmulas con una enumeración de todas las combinaciones posibles de los intentos.

```python
from fractions import Fraction
from itertools import combinations
from math import comb

systems = {
    "A": [4, 4, 0, 0],
    "B": [2, 2, 2, 2],
}
n = 4

for label, counts in systems.items():
    for k in range(1, n + 1):
        denom = len(counts) * comb(n, k)
        at = Fraction(
            sum(comb(n, k) - comb(n - c, k) for c in counts),
            denom,
        )
        all_success = Fraction(
            sum(comb(c, k) for c in counts),
            denom,
        )

        for c in counts:
            sample = [True] * c + [False] * (n - c)
            groups = list(combinations(sample, k))
            observed_any = Fraction(
                sum(any(group) for group in groups), len(groups)
            )
            observed_all = Fraction(
                sum(all(group) for group in groups), len(groups)
            )
            assert observed_any == 1 - Fraction(
                comb(n - c, k), comb(n, k)
            )
            assert observed_all == Fraction(
                comb(c, k), comb(n, k)
            )

        print(label, k, at, all_success)
```

En la prueba se contrastaron los dos estimadores en todos los valores de k de uno a cuatro para cada tarea y sistema. Las sesenta y cuatro aserciones pasaron. Para A se obtuvo un medio en las ocho puntuaciones; para B, a partir de k igual a dos aparecieron los cinco sextos y un sexto que explicamos anteriormente.

Esta enumeración crece combinatoriamente y no es apropiada para cientos de intentos. En una evaluación normal se utiliza el cálculo combinatorio sin enumerar grupos. La enumeración es útil aquí como verificación independiente y legible de la fórmula.

También se debe validar que `1 <= k <= n` y que `0 <= c <= n`. Si una tarea tiene menos de k intentos registrados, no se puede aplicar esa fórmula sin tomar otra decisión metodológica. Dividir por una combinación inexistente o rellenar silenciosamente los resultados ausentes con éxitos no es una solución.

## Diseñar repeticiones que midan lo que interesa

Una prueba de fiabilidad necesita especificar las condiciones de cada ejecución. Es preferible utilizar un identificador estable de tarea, una versión del sistema y un registro separado para cada intento. Si la herramienta modifica una base de datos sintética, se restaura su estado inicial entre intentos. Si utiliza una consulta a una documentación, se fija la versión de los datos o se registra el resultado recuperado. De lo contrario, una repetición podría beneficiarse o verse perjudicada por un cambio externo que nada tiene que ver con el agente.

No se trata de eliminar toda variación. Las ejecuciones pueden muestrear variaciones del diálogo, temperatura u otras condiciones si eso representa el uso real. Pero hay que decidirlo de manera consciente. Un conjunto de escenarios idénticos con la misma semilla y exactamente las mismas respuestas de herramientas puede medir determinismo de una configuración en vez de adaptación a entradas variadas. Ambas son preguntas válidas y deben identificarse por separado.

La aproximación combinatoria describe grupos extraídos de los resultados observados. Para extrapolar a intentos futuros hace falta justificar que los resultados representan el proceso de interés y considerar su dependencia. Si cuatro ejecuciones comparten un mismo fallo de infraestructura o una misma respuesta almacenada de un servicio, no hay cuatro observaciones independientes de todas las condiciones de operación. Y elevar el promedio general a k no equivale a promediar la fiabilidad de cada tarea: el ejemplo sintético demuestra justamente el problema de mezclar tareas fáciles y difíciles.

A veces una evaluación falla antes de que el agente pueda ejecutar su tarea, por ejemplo debido a un servicio de pruebas no disponible. Puede ser apropiado registrar estos casos como fallos si se quiere medir la fiabilidad que percibe el usuario final. También puede interesar una métrica de calidad del agente condicionada a que la infraestructura esté disponible. Lo importante es declarar el denominador y la regla de clasificación antes de ver los resultados. Publicar ambas vistas con nombres diferentes evita que un buen sistema de herramientas sea confundido con un buen modelo, o al contrario.

Si se comparan versiones, conserva los identificadores de las tareas y comparte las condiciones de evaluación entre versiones siempre que sea viable. La guía sobre [pruebas pareadas y McNemar](/posts/ia-regresion-agentes-pruebas-pareadas-mcnemar/) aborda otra pregunta: si cambian los aciertos relativos entre sistemas, cómo estudiar la evidencia de una diferencia. No es un sustituto de estas métricas de repetición, que examinan la estructura de éxitos dentro de la tarea.

La decisión final tampoco puede depender solo de `pass@k`. Generar más muestras consume tiempo y recursos, y el selector debe ser capaz de distinguir una solución realmente válida. La comparación de [coste por tarea aceptada](/posts/ia-evaluar-agentes-coste-exito-presupuesto/) aporta la dimensión económica. Para conceder autonomía a herramientas que modifican información, hay que examinar además autorización, severidad de fallos, recuperación y efectos duplicados.

La conclusión útil no es elegir una notación y dejar la otra. Es definir qué va a ocurrir en el producto: si habrá candidatos independientes seleccionados por un verificador, si cada ejecución debe terminar correctamente o si algunos escenarios deben permanecer bajo revisión. Solo después tiene sentido medir la oportunidad de encontrar una buena solución y la consistencia de obtenerla.
