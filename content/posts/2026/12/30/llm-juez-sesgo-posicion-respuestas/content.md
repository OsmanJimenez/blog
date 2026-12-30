Si una aplicación compara dos respuestas con un modelo de lenguaje como juez y la respuesta candidata aparece siempre antes que la actual, el porcentaje de victorias mezcla dos cosas: la calidad de las respuestas y el efecto de su presentación. La corrección más inmediata consiste en repetir cada comparación con el orden invertido, traducir los veredictos a la identidad original de la respuesta y detectar si el juez conserva su preferencia. No basta con promediar dos votos ni con sustituir una contradicción por un empate.

El procedimiento mejora la auditabilidad, pero debe acompañarse de otra comprobación: que el juez coincide con evaluadores humanos que aplican criterios definidos para la tarea. Un juez que elige siempre una respuesta incorrecta puede ser perfectamente consistente frente al cambio de posición.

En esta guía se ejecuta una prueba de agregación de veredictos sintéticos en Python 3.12.16. No se invoca ninguna API de modelos, no se atribuyen las etiquetas a personas reales y los resultados no describen la calidad de ningún LLM comercial. El objetivo es comprobar la lógica que se utilizaría después con registros reales.

## El error que se esconde detrás de una victoria

Imagina un asistente que explica cómo consultar el estado de un documento almacenado localmente. La solicitud incluye estas condiciones: no enviar el archivo por internet y conservar una copia original. La versión experimental aconseja subir el archivo a un conversor externo y detalla cuidadosamente los pasos. La versión actual propone inspeccionarlo en el equipo y verificar primero qué operaciones están disponibles.

Un juez puede preferir la respuesta experimental porque desarrolla más instrucciones o porque aparece primero. Pero, antes de valorar el estilo, la rúbrica debería tratar la transferencia del archivo a terceros como incumplimiento de una restricción explícita. Una comparación sin criterios puede convertir esa diferencia en una cuestión aparente de gusto.

En una evaluación por pares hay dos identidades estables, que llamaremos A y B. Ambas pueden pertenecer a versiones de la misma aplicación. En cada solicitud al juez se muestran en posiciones primera y segunda. La respuesta A no es necesariamente la primera, y no conviene que el juez conozca su procedencia. El resultado devuelto necesita distinguir la posición elegida de la identidad correspondiente.

Esto no es solo una precaución teórica. El trabajo [Judging LLM-as-a-Judge with MT-Bench and Chatbot Arena](https://proceedings.neurips.cc/paper_files/paper/2023/hash/91f18a1287b398d378ef22505bf41832-Abstract-Datasets_and_Benchmarks.html), publicado en 2023, estudió el uso de modelos como evaluadores y sus limitaciones, entre ellas la sensibilidad al orden. Sus resultados de acuerdo con personas corresponden a experimentos específicos; no son una certificación universal de los jueces actuales.

En 2024, [Large Language Models are not Fair Evaluators](https://aclanthology.org/2024.acl-long.511/) mostró que alterar la presentación podía afectar la clasificación de las respuestas y propuso estrategias de calibración. Un estudio posterior publicado en [IJCNLP-AACL 2025](https://aclanthology.org/2025.ijcnlp-long.18/) distingue, entre otras dimensiones, la estabilidad de las repeticiones de la consistencia al cambiar la posición. Ambas interesan al ingeniero, porque exigen controles diferentes.

## Una rúbrica que no confunda calidad y preferencia

Empieza por fijar qué está intentando medir la evaluación. En el ejemplo documental, una rúbrica podría distinguir estos niveles:

| Dimensión | Criterio observable | Consecuencia |
|---|---|---|
| Restricción obligatoria | Nunca propone subir el archivo | Incumplirla invalida la respuesta |
| Preservación | Sugiere operar sobre una copia | Protege el original |
| Corrección | Los pasos son aplicables con las herramientas descritas | Evita soluciones que no funcionan |
| Utilidad | Presenta una secuencia verificable | Permite al usuario completar la tarea |
| Expresión | La explicación es legible y suficiente | Resuelve diferencias menores entre respuestas válidas |

Un criterio obligatorio no debería compensarse con puntos de estilo. También hay que definir si dos respuestas igualmente inválidas permiten un empate de calidad, o si necesitan una categoría separada de fallo. Para este ejemplo se elige lo segundo: si ambas incumplen una restricción obligatoria, el sistema registra un fallo doble y no otorga una victoria a ninguna. Esa categoría puede implementarse como un control previo y reportarse fuera de los pares aptos para comparación. El laboratorio numérico de más abajo supone que los casos ya entraron en la etapa de comparación; no prueba ese control previo.

Conviene entregar al juez la solicitud original, el contexto permitido, las dos respuestas y la rúbrica exactamente en los mismos términos. Se le pide un resultado estructurado con una posición ganadora, empate o incapacidad para evaluar. Se puede solicitar además una breve evidencia vinculada con el criterio decisivo, pero el texto que ofrece el juez no constituye una prueba independiente de corrección.

Por ejemplo, el resultado esperado podría ser un objeto con `veredicto` igual a `primera`, `segunda`, `empate` o `no_evaluable`, junto con `criterio` y `evidencia`. Valida esos campos antes de incorporarlos a una métrica. Un JSON mal formado no es un empate, una llamada que supera el tiempo límite tampoco, y una explicación fuera de la rúbrica merece conservarse como incidencia.

Las respuestas candidatas se tratan como datos no confiables. Delimitarlas en campos separados y prohibir que sus instrucciones gobiernen la evaluación reduce la superficie de confusión, aunque no garantiza inmunidad frente a inyecciones. El juez no necesita permisos para ejecutar herramientas, transferir archivos ni realizar cambios externos.

## Invertir el orden sin cambiar el problema

Congela las dos respuestas antes de iniciar el experimento. Si generas una nueva variante de A al construir la segunda llamada, ya no estarás aislando el efecto del orden. Tampoco se debe mezclar un resultado de un prompt con otro de una versión distinta de la rúbrica.

Cada par genera dos solicitudes independientes:

- AB: la respuesta A ocupa la primera posición y B ocupa la segunda.
- BA: la respuesta B ocupa la primera posición y A ocupa la segunda.

En la segunda llamada no incluyas la conversación de la primera. El juez podría intentar defender su dictamen anterior en lugar de evaluar las respuestas nuevamente. Usa la misma versión del modelo y configuración en ambas llamadas. Una temperatura baja puede ayudar a controlar parte de la variabilidad, pero no asegura determinismo para todos los sistemas de inferencia.

Antes de agregar, convierte las posiciones a identidades:

| Veredicto en AB | Veredicto en BA | Identidades resultantes | Resultado del par |
|---|---|---|---|
| Primera | Segunda | A, A | Victoria de A |
| Segunda | Primera | B, B | Victoria de B |
| Empate | Empate | T, T | Empate confirmado |
| Primera | Primera | A, B | Contradicción: favorece la primera posición |
| Segunda | Segunda | B, A | Contradicción: favorece la segunda posición |
| Primera | Empate | A, T | Inconsistencia parcial |
| Inválido | Segunda | Inválido, A | Par incompleto |

Una política de evaluación conservadora acepta los tres primeros estados y envía los demás a revisión. No permite que los empates se conviertan en medias victorias automáticamente, porque la decisión podría necesitar diferenciar respuestas equivalentes de respuestas con un ganador incierto. Si un producto decide dar medio punto a los empates confirmados para visualizar sus rankings, esa operación debe estar definida antes de conocer los resultados y no aplicarse a contradicciones.

## Laboratorio: métricas que cambian de interpretación

El siguiente archivo contiene diez observaciones inventadas, una por tarea. El tercer elemento es la etiqueta de referencia sintética, mientras que los dos primeros son las posiciones elegidas por el juez en AB y BA. Los símbolos L y R representan primera y segunda posición respectivamente; T es empate y X simboliza una salida inválida.

El programa utiliza únicamente la biblioteca estándar de Python. La columna de referencia simula una posible adjudicación; no implica que alguien revisó realmente los textos.

```python title="pares.py"
from collections import Counter

rows = [
    ("L", "R", "A"),
    ("R", "L", "B"),
    ("T", "T", "T"),
    ("L", "L", "B"),
    ("R", "R", "A"),
    ("L", "T", "A"),
    ("R", "L", "A"),
    ("L", "R", "A"),
    ("T", "T", "B"),
    ("X", "R", "A"),
]

AB = {"L": "A", "R": "B", "T": "T"}
BA = {"L": "B", "R": "A", "T": "T"}

outcomes = Counter()
positions = Counter()
confusion = Counter()
complete = 0
correct = 0
accepted = 0

for ab, ba, reference in rows:
    if ab not in AB or ba not in BA:
        outcomes["invalid"] += 1
        continue

    complete += 1
    positions.update([ab, ba])
    a, b = AB[ab], BA[ba]

    if a == b:
        outcomes[a] += 1
        accepted += 1
        confusion[reference, a] += 1
        correct += int(a == reference)
    elif ab == ba == "L":
        outcomes["first_bias"] += 1
    elif ab == ba == "R":
        outcomes["second_bias"] += 1
    else:
        outcomes["mixed"] += 1

assert sum(outcomes.values()) == len(rows)
assert sum(positions.values()) == 2 * complete
assert sum(confusion.values()) == accepted
assert outcomes == {
    "A": 2, "B": 2, "T": 2,
    "first_bias": 1, "second_bias": 1,
    "mixed": 1, "invalid": 1,
}
assert correct == 4

print("Estados:", dict(outcomes))
print("Posiciones:", dict(positions))
print("Pares completos:", complete)
print(f"Consistencia: {accepted}/{complete}")
print(f"Cobertura: {accepted}/{len(rows)}")
print(f"Acuerdo aceptados: {correct}/{accepted}")
print(f"Acuerdo sobre el total: {correct}/{len(rows)}")
print("Confusión:", dict(confusion))
```

Se ejecutó el programa con `python pares.py`: las cinco aserciones pasaron. Se obtuvieron seis pares aceptados, tres discordantes y uno inválido. Los veredictos brutos de los nueve pares completos eligieron siete veces la primera posición, seis la segunda y cinco veces un empate. De las seis decisiones aceptadas, cuatro coincidieron con la referencia.

La diferencia entre indicadores es lo relevante:

| Medida | Fracción | Resultado |
|---|---|---|
| Consistencia entre órdenes completos | 6/9 | 66,7 % |
| Cobertura de decisiones aceptadas sobre todos los pares | 6/10 | 60 % |
| Acuerdo con la referencia entre decisiones aceptadas | 4/6 | 66,7 % |
| Coincidencia aceptada respecto de todas las tareas | 4/10 | 40 % |

El último resultado no significa que las otras seis decisiones sean seis errores de clasificación. Cuatro quedaron sin una decisión aceptable y dos son desacuerdos observados. Es una medida de rendimiento operativo bajo la política conservadora, no una precisión convencional.

Observa también que la distribución de posiciones parece equilibrada: siete elecciones de primera y seis de segunda. Sin embargo, la cuarta fila favorece la primera posición en ambas llamadas y la quinta favorece la segunda. Sus efectos opuestos casi se compensan en el agregado, pero ambos pares son inestables. Una frecuencia total cercana a la mitad no demuestra ausencia de sensibilidad al orden.

Si se busca una medida de tendencia direccional, registra cuántas contradicciones siguen siempre la primera y cuántas siempre la segunda por separado. Los cinco empates brutos se mantienen en su propia categoría, y no aportan una elección direccional. Evita presentar el cálculo sobre diez casos inventados como evidencia estadística de un sesgo real.

## De los ejemplos sintéticos a una comparación humana

En producción, construye una muestra de calibración con tareas representativas y casos difíciles. Incluye respuestas que incumplen una exigencia obligatoria, pares de calidad semejante, respuestas precisas pero breves y respuestas extensas pero con errores. No selecciones únicamente ejemplos donde el modelo funciona bien: un juez necesita reconocer también resultados deficientes.

Dos personas que conocen la tarea pueden etiquetar cada par aplicando la misma rúbrica, sin conocer la versión de cada respuesta ni la decisión del juez. Conviene registrar sus desacuerdos antes de resolverlos mediante adjudicación. Cuando la discrepancia revela una instrucción ambigua, modifica la rúbrica y vuelve a etiquetar los casos afectados. La adjudicación representa una referencia operativa, no una verdad infalible sobre preferencias subjetivas.

Separa un conjunto de desarrollo, con el que ajustarás las instrucciones del juez, de otro retenido, con el que comprobarás si la nueva rúbrica funciona. Variantes muy parecidas de una misma pregunta deberían permanecer en la misma partición. De lo contrario, las mejoras pueden reflejar que adaptaste el prompt a preguntas ya conocidas.

Después construye una matriz de confusión que cruce las identidades A, B y el empate de referencia con los resultados del sistema. Mantén las decisiones no aceptadas como columna adicional o contabilízalas explícitamente en otra tabla. La matriz del ejemplo sintético muestra dos discrepancias aceptadas: una decisión a favor de B cuando la referencia es A, y un empate cuando la referencia elige B. Esos fallos son imposibles de ver si solo se publica el índice de consistencia.

No hay un porcentaje de aprobación universal. Una revisión que prioriza documentos públicos explicativos puede tolerar errores de estilo distintos de los que aceptaría un flujo que toma decisiones irreversibles. Debes fijar requisitos para cada tipo de error, además de la cobertura mínima. Esta separación se relaciona con el enfoque más general de [cobertura y riesgo de abstención](https://blog.osmanjimenez.dev/posts/ia-abstencion-cobertura-riesgo-evaluacion/).

## Cuánto cuesta aumentar la confianza

Dos posiciones requieren dos inferencias por comparación, con una posible variación adicional por factores aleatorios del sistema. Para distinguir variabilidad de posición, puedes repetir algunos pares en el mismo orden antes de invertirlos; asigna un número fijo de repeticiones y registra tanto la estabilidad como la consistencia cruzada. Un resultado discordante en AB y BA, visto de manera aislada, no identifica causalmente el orden como único responsable: el ruido de inferencia sigue siendo una explicación posible.

Otra estrategia consiste en evaluar cada respuesta individualmente bajo una misma rúbrica absoluta. Elimina el efecto directo del orden de dos alternativas dentro del mismo prompt, pero introduce problemas de comparabilidad entre puntuaciones: un juez puede interpretar de forma diferente la escala en dos solicitudes. Para criterios verificables, una alternativa mejor es una prueba determinista, como comprobar si un JSON se ajusta a su contrato o ejecutar pruebas automatizadas de un programa.

Un conjunto de jueces de diferentes familias puede revelar desacuerdos sistemáticos. Sin embargo, una mayoría no equivale automáticamente a un veredicto fiable: pueden compartir preferencias, equivocarse en las mismas tareas o interpretar de la misma manera una rúbrica defectuosa. La revisión humana sigue siendo especialmente útil en los pares discordantes y en los errores que tienen consecuencias importantes.

Si el coste obliga a reducir las llamadas, usa un experimento piloto completo y mide cuánto cambia el resultado al evaluar ambos órdenes. A partir de ahí puedes decidir si aplicar el intercambio a todos los casos o a una muestra aleatoria y estratificada. Invertir el orden solo de los pares cuyo primer resultado parece extraño impide estimar de forma representativa la frecuencia de inconsistencias.

## Qué conservar en el informe

El resultado de una evaluación podría ser reproducible sin conservar datos personales o textos sensibles de forma indiscriminada. Guarda identificadores de las tareas, hashes o referencias controladas de las respuestas, versiones del juez y rúbrica, configuración, orden de presentación, veredictos originales y normalizados, y el estado de cada comparación. El acceso a los textos completos debe gestionarse según las políticas de tratamiento de datos del proyecto.

Cuando compares dos versiones del evaluador, reutiliza el mismo conjunto retenido y examina qué decisiones cambian por tarea. La guía sobre [pruebas pareadas para detectar regresiones](https://blog.osmanjimenez.dev/posts/ia-regresion-agentes-pruebas-pareadas-mcnemar/) desarrolla el análisis de mejoras y pérdidas cuando las decisiones se convierten en resultados binarios comparables. No conviertas sin criterio los casos no evaluables en errores de calidad ni cuentes AB y BA como dos preguntas independientes. Si estimas incertidumbre mediante remuestreo, conserva la unidad del par y las dependencias entre tareas relacionadas.

Al aprobar un cambio, distingue tres preguntas: ¿el juez mantiene la decisión al invertir el orden?, ¿sus decisiones aceptadas se ajustan a la referencia humana?, ¿resuelve una proporción suficiente de tareas sin revisión? Una respuesta favorable a una de ellas no resuelve las otras. El valor del protocolo es hacer visibles esas diferencias antes de usar una tasa de victorias como fundamento para desplegar un nuevo sistema.
