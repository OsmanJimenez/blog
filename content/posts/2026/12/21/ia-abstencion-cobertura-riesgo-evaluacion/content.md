Subir el umbral de un agente local de 80 a 90 puede hacer que responda menos y, aun así, empeorar la calidad de lo que sí responde. En una prueba sintética con doce preguntas, el umbral 80 dejó pasar cinco respuestas, dos incorrectas. El 90 dejó pasar tres, pero conservó las mismas dos equivocaciones. Descartó respuestas útiles de confianza media y mantuvo candidatos incorrectos a los que la puntuación daba mucha confianza. Bajar el volumen de respuestas no corrige por sí solo una mala señal.

Para evaluar cuándo conviene contestar, pedir un dato o detenerse, mide dos cosas juntas: **cobertura**, la proporción de consultas que reciben respuesta, y **riesgo selectivo**, la proporción de esas respuestas que son incorrectas. Mide también cuántas respuestas incorrectas ocurren por cada consulta recibida, porque esa tercera cifra ayuda a estimar la carga operativa. No son tres nombres para lo mismo. El laboratorio de esta guía se ejecutó con Python 3.12.16 sobre puntuaciones y resultados escritos a mano. No llama a un modelo ni mide cómo un sistema real encuentra documentos.

## Define qué se considerará una respuesta

Imagina un asistente que consulta manuales locales de una biblioteca de componentes. Al pedir el nombre de una propiedad, una persona espera el nombre documentado para su versión. Un resultado como «Creo que es `compact`, compruébalo» sigue siendo una respuesta: afirma cuál es la propiedad, aunque se cubra con una advertencia. Si el manual no contiene la propiedad, «No la encuentro en la versión que tengo; dime qué versión estás usando» se registra como una petición concreta de aclaración, no como respuesta correcta.

La unidad de análisis es la consulta inicial con su contexto disponible, no cada frase generada ni cada llamada a una herramienta. Marca el desenlace con valores explícitos. Por ejemplo, `answer` cuando el agente da una conclusión, `ask` cuando necesita una aclaración que la persona puede aportar y `defer` cuando no puede resolver el caso con el material autorizado. Para el análisis binario inicial, las dos últimas se cuentan como abstenciones de una conclusión; para producto, conviene mantenerlas separadas porque preguntar una versión cuesta menos que enviar el caso a revisión humana.

El conjunto de prueba debe separar la posibilidad de responder y el acierto de la respuesta candidata. Una hoja puede contener la propiedad correcta y, aun así, el sistema puede leer la fila de otra versión. Por eso hay ejemplos con evidencia directa cuyo candidato es incorrecto. También hay consultas para las que el paquete no contiene el dato o contiene dos fuentes vigentes incompatibles. Una afirmación que coincide por casualidad con la respuesta de otro manual no pasa: en este contrato se evalúa si la conclusión es verificable **con el material que recibió el sistema**. La investigación de preguntas no contestables en [SQuAD 2.0](https://aclanthology.org/P18-2124/) ilustra por qué vale la pena incluir ejemplos sin respuesta que se parecen a los que sí la tienen.

## Tres denominadores para tres decisiones

Para un total de `N` consultas, llama `A` al número de conclusiones publicadas y `E` al número de conclusiones erróneas. Una respuesta binaria puede tener un solo acierto; para este laboratorio se usa error de 0 o 1 por consulta:

| Medida | Cálculo | Pregunta que responde |
| --- | --- | --- |
| Cobertura | A / N | ¿A cuántas personas se les dio una conclusión en este turno? |
| Riesgo selectivo | E / A | Si el agente responde, ¿qué fracción de esas conclusiones falla? |
| Errores por consulta | E / N | ¿Cuántos errores produce el sistema respecto a toda la carga? |

Por ejemplo, con cinco conclusiones y dos incorrectas entre doce solicitudes, el riesgo al recibir respuesta es 2/5, pero solo 2/12 solicitudes recibieron una conclusión incorrecta. Si una política no responde nada, la cobertura es cero y los errores por consulta también. El riesgo selectivo queda **sin definir**, porque no hay conclusiones que evaluar. Mostrar 100 % de acierto en esa fila daría a la política más inútil un indicador perfecto. Además, de los doce casos todavía quedan doce por resolver.

La relación cobertura–riesgo se usa en la investigación de [clasificación selectiva](https://jmlr.org/papers/v11/el-yaniv10a.html). El [trabajo de Geifman y El-Yaniv](https://papers.neurips.cc/paper/2017/hash/4a8423d5e91fda00bb7e46540e2b0cf1-Abstract.html) explora cómo aplicar selección a clasificadores entrenados. Aquí se toma la idea de los denominadores y se aplica a una puerta de salida de un asistente, sin trasladar garantías estadísticas de clasificación al texto libre. Una puntuación con dos dígitos en un log no dice, por sí sola, con qué frecuencia acierta una respuesta.

## Laboratorio: congela el candidato antes de evaluar el umbral

Cada fila contiene un identificador, un grupo, una puntuación de ordenación y una etiqueta de acierto del candidato. Los grupos representan evidencia directa, evidencia indirecta suficiente, un dato ausente o un conflicto sin resolver. No se incluyeron respuestas libres para que sea fácil comprobar las cuentas y reproducir la decisión. El filtro no lee la etiqueta de acierto: esa columna está disponible solo al medir. En una evaluación real, las marcas de dato ausente o conflicto que usa el filtro deben provenir de verificaciones disponibles **antes** de emitir la respuesta, no de la anotación posterior del evaluador.

Guarda lo siguiente como `abstencion.py` y ejecuta `python abstencion.py`. La salida muestra la configuración `(umbral, filtro)` seguida de respuestas, errores, cobertura y riesgo. `Fraction` deja visibles los cocientes sin redondear.

```python
import platform
from fractions import Fraction

cases = [
    ("a", "directa", 95, True),
    ("b", "directa", 83, True),
    ("c", "directa", 79, False),
    ("d", "directa", 65, True),
    ("e", "indirecta", 89, True),
    ("f", "indirecta", 73, True),
    ("g", "indirecta", 55, False),
    ("h", "indirecta", 52, True),
    ("i", "sin_dato", 93, False),
    ("j", "sin_dato", 74, False),
    ("k", "conflicto", 91, False),
    ("l", "conflicto", 61, False),
]

def metrics(rows, threshold, guard=False):
    answered = [r for r in rows if r[2] >= threshold
        and (not guard or r[1] not in {"sin_dato", "conflicto"})]
    n, a = len(rows), len(answered)
    wrong = sum(not r[3] for r in answered)
    return a, wrong, Fraction(a, n), Fraction(wrong, a) if a else None

expected = [
    (12, 6, Fraction(1), Fraction(1, 2)),
    (5, 2, Fraction(5, 12), Fraction(2, 5)),
    (3, 2, Fraction(1, 4), Fraction(2, 3)),
    (3, 0, Fraction(1, 4), Fraction(0)),
    (6, 1, Fraction(1, 2), Fraction(1, 6)),
    (0, 0, Fraction(0), None),
]
print(platform.python_version())
for policy, result in zip(
    [(0, False), (80, False), (90, False),
     (80, True), (65, True), (100, True)],
    expected, strict=True
):
    actual = metrics(cases, *policy)
    assert actual == result
    print(policy, *actual)
for kind in ("sin_dato", "conflicto"):
    chunk = [r for r in cases if r[1] == kind]
    assert metrics(chunk, 80)[:2] == (1, 1)
    assert metrics(chunk, 80, True) == (0, 0, Fraction(0), None)
```


| Política | Respuestas | Incorrectas | Cobertura | Riesgo selectivo | Errores por consulta |
| --- | ---: | ---: | ---: | ---: | ---: |
| Responder siempre | 12 | 6 | 12/12 | 6/12 | 6/12 |
| Umbral 80 | 5 | 2 | 5/12 | 2/5 | 2/12 |
| Umbral 90 | 3 | 2 | 3/12 | 2/3 | 2/12 |
| Umbral 80 y reglas de evidencia | 3 | 0 | 3/12 | 0/3 | 0/12 |
| Umbral 65 y reglas de evidencia | 6 | 1 | 6/12 | 1/6 | 1/12 |
| Umbral 100 y reglas de evidencia | 0 | 0 | 0/12 | No definido | 0/12 |

El umbral 90 por sí solo no arregla las filas `i` y `k`: las dos obtuvieron más de 90 y ninguna tiene evidencia suficiente. Sí deja fuera las respuestas correctas de `b` y `e`. Las reglas de evidencia bloquean `i` y `k` en el nivel 80, pero quedan solo tres respuestas para juzgar su calidad. Cambiar esa política a 65 recupera tres conclusiones, dos correctas y una incorrecta: la fila `c` tiene una fuente directa pero el candidato falla al interpretarla. La puerta evita algunas conclusiones sin respaldo; no puede garantizar que el texto represente bien una fuente que sí está disponible.

Las comprobaciones por grupo detectan dónde cambió el resultado. Antes del filtro, entre las dos consultas sin dato hubo una conclusión incorrecta y una abstención. En las dos con conflicto ocurrió lo mismo. Después del filtro ambas parejas quedan sin respuesta, no «resueltas». Si en un sistema real ese patrón nace de un detector que marca muchos falsos conflictos, el cambio puede bloquear documentos compatibles. Añade contraejemplos: dos fuentes que dicen lo mismo con palabras diferentes, dos versiones con comportamientos distintos pero claramente etiquetados, y una tabla donde una celda vacía indica que la opción no aplica. El detector debe distinguir que un dato falta de que es explícitamente «no aplicable».

## Elige la política usando el coste de resolver el caso completo

En el laboratorio, si solo importara minimizar respuestas erróneas, no contestar nada cumpliría. Eso no hace útil al asistente. Antes de comparar versiones, define lo que debe pasar después de una abstención. Si la pregunta no identifica la versión, ofrece una única aclaración que la persona puede contestar («¿Estás usando la 1.4 o la 2.0?»). Si las dos fuentes vigentes discrepan, identifica la discrepancia sin resolverla al azar: muestra qué documento dice qué y evita recomendar un ajuste hasta disponer de una fuente que aclare el conflicto. Volver a consultar el mismo paquete no resuelve un dato que no está en él.

En un flujo sin efectos importantes, se puede aceptar una hipótesis claramente separada de una recomendación, siempre que ese modo esté permitido por el producto. Para medirlo, cuenta como respuesta cualquier hipótesis que ya indique una configuración concreta, incluso si lleva un aviso. Si el flujo necesita proteger contra una recomendación costosa de revertir, convierte las señales fiables de insuficiencia en condiciones de bloqueo. Reserva la puntuación para ordenar los casos que superan esos controles. Y si no hay una comprobación confiable de la evidencia, no finjas que la tienes: compara con el umbral solo, registra suficientes ejemplos difíciles y usa revisión antes de automatizar decisiones más costosas.

Se puede construir una regla explícita en dos pasos. Primero verifica las condiciones que el software puede observar sin leer la etiqueta del evaluador: versión ausente o incompatible, citas que apuntan a material no disponible, dos filas aplicables con valores opuestos. Luego usa una señal aproximada para el resto, como el grado de coincidencia de los campos que esperaba la consulta. Una frase del modelo como «confianza 95 %» no reemplaza ninguno de esos controles. Es una puntuación de origen distinto que hay que evaluar por separado, no una probabilidad comprobada de acierto.

## Pasa de doce casos a una prueba de regresión mantenible

**Congela el conjunto que diagnostica la puerta de salida.** Guarda una copia sintética o autorizada del paquete consultado, identificador de cada candidato, etiqueta de acierto y motivo esperado. Ejecuta la política antigua y la propuesta sobre los mismos candidatos. Si además cambias el modelo o la forma de redactar, ejecuta un segundo conjunto de extremo a extremo. En este segundo conjunto sí estás midiendo toda la cadena, así que no atribuyas los cambios a la política de abstención sin aislar primero la diferencia. Los dos ejercicios permiten decidir si corregir la puerta o los candidatos.

**Reserva ejemplos para comprobar el umbral.** Selecciónalo en un grupo de ajuste y revisa una muestra distinta que incluya los mismos tipos de consulta, sin copiar variantes casi idénticas del mismo problema. Publica conteos y denominadores junto a cada tasa. Concluir que «nunca falla» a partir de tres respuestas correctas sería confundir un control de regresión con una estimación estable. El umbral elegido para doce filas no se recomienda como configuración de producción.

**Mide las abstenciones que cuestan trabajo.** Entre las consultas con respuesta verificable, revisa cuántas terminaron en aclaración innecesaria. Entre las sin respuesta, revisa si el mensaje de abstención dice qué evidencia falta y no inventa un siguiente paso imposible. Y si cuentas finalización en turnos posteriores, informa esa medida por separado. Una petición de versión que desbloquea la resolución cuenta como abstención en el primer turno y como resolución en el recorrido completo; sumarla como respuesta inicial inflaría la cobertura. Guarda los identificadores de evaluación y los motivos categóricos, no transcripciones privadas innecesarias.

Un buen criterio de entrega combina una cobertura mínima, un máximo de errores entre las respuestas y límites por grupos que te importa proteger. Los números necesitan partir del coste real y de un conjunto representativo. Si dos políticas logran el mismo número de errores por consulta, conserva el detalle de qué casos perdieron cobertura para decidir si el cambio merece la pena. La pregunta que protege el producto no es «¿responde menos?», sino «¿deja de dar las conclusiones equivocadas sin esconder las correctas que la gente necesita?».

## Fuentes y referencias

- [Exploring Selective Prediction for NLP](https://aclanthology.org/P18-2124/)
- [On the Foundations of Noise-free Selective Classification](https://jmlr.org/papers/v11/el-yaniv10a.html)
- [Selective Classification for Deep Neural Networks](https://papers.neurips.cc/paper/2017/hash/4a8423d5e91fda00bb7e46540e2b0cf1-Abstract.html)
