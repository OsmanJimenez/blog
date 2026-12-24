Un agente de programación resuelve correctamente ocho incidencias del conjunto de evaluación. Ninguna tiene el mismo identificador que las incidencias que usamos para mejorar sus instrucciones. El informe muestra ocho aciertos de ocho. ¿Es suficiente para recomendar ese agente a un equipo que le asignará errores desconocidos? No necesariamente: las ocho incidencias pueden ser variaciones de soluciones que ya le enseñamos.

Para medir la capacidad de resolver familias nuevas de problemas, separa el conjunto de desarrollo y el de evaluación **por familias de incidencias**, no solamente por filas. La familia debe representar la relación que permitiría reutilizar una solución conocida, incluso cuando cambie la redacción de la pregunta, el nombre de una variable o el fichero afectado.

En un laboratorio del 24 de diciembre de 2026 se construyeron 32 tareas artificiales y un simulador deliberadamente limitado que memoriza respuestas mediante firmas de problemas. Consiguió ocho aciertos de ocho con una separación por filas que compartía las ocho familias. En una separación por grupos, con el mismo número de tareas, no acertó ninguna. Las 11 comprobaciones se ejecutaron en CPython 3.12.16, sin servicios externos ni llamadas a modelos de lenguaje. No es un resultado de rendimiento de agentes reales: demuestra una propiedad del diseño de evaluación.

## La fuga no necesita que entrenes un modelo

Un equipo puede usar un modelo alojado que no admite ningún ajuste de pesos y aun así contaminar su evaluación. Basta con observar los resultados de la prueba, corregir el prompt hasta conseguir que funcione en los casos difíciles y volver a reportar la misma puntuación como evidencia independiente.

La configuración de un agente incluye sus herramientas, instrucciones, políticas, plantillas, habilidades y memoria recuperable. Todas ellas son susceptibles de incorporar información extraída de problemas que el sistema debería resolver sin haberlos visto en esa fase.

Imagina que construyes una prueba en un proyecto de API. Primero creas una incidencia sobre una función que pierde el valor cero al filtrar parámetros. Luego generas tres versiones de la misma incidencia: una cambia los nombres, otra cambia el idioma y otra modifica el valor de ejemplo. Es razonable querer evaluar las cuatro presentaciones porque un asistente debe tolerar diferencias de expresión. Pero repartir dos versiones entre desarrollo y dos entre evaluación mediría principalmente la transferencia dentro del mismo problema. Si el objetivo declarado era resolver defectos nuevos, cambia el significado de la puntuación.

Hay tres orígenes que conviene distinguir:

- Una misma tarea se duplica accidentalmente con diferentes identificadores.
- Distintas tareas derivan de una plantilla, parche o defecto común y pueden resolverse mediante la misma respuesta aprendida.
- Un modelo o herramienta externa ya conoce una solución por datos que no controla el evaluador.

El tercer caso exige técnicas adicionales, como tareas privadas sintéticas o tareas posteriores a una fecha de corte. El artículo sobre [SWE-rebench](https://arxiv.org/abs/2505.20411) propone la incorporación continua de tareas de ingeniería de software para reducir el riesgo de contaminación de benchmarks conocidos. Nuestra separación por familias aborda los dos primeros orígenes internos; no demuestra que un modelo externo nunca haya visto soluciones semejantes.

## Qué es una familia de tareas

La clave es encontrar una unidad significativa de dependencia. Si puedes solucionar una incidencia consultando una respuesta de otra, deberías revisar si pertenecen a la misma familia. Una agrupación definida exclusivamente por nombre de archivo o por etiqueta de tecnología puede resultar demasiado débil.

| Relación entre tareas | Agrupación inicial conveniente |
| --- | --- |
| Traducciones de la misma incidencia | Identificador de incidencia original |
| Casos derivados de una plantilla sintética | Identificador de plantilla y defecto |
| Incidencias en módulos que reutilizan la misma implementación | Origen compartido y causa técnica |
| Varios reportes que resuelve el mismo parche | Identificador del parche original |
| Tareas surgidas de una migración con la misma corrección mecánica | Familia de transformación |

El nivel de agrupamiento depende de la pregunta. Si quieres saber si un agente puede corregir otro error dentro de un repositorio que conoce, quizá sea importante permitir que ambos conjuntos incluyan el repositorio, aunque no la misma familia de defectos. Si quieres medir su desempeño en repositorios completamente desconocidos, el identificador de repositorio o de linaje puede ser la unidad más adecuada. No existe una división que sea óptima para todas las preguntas.

Registra la familia al crear la tarea. Resulta más barato guardar su origen cuando generas la segunda variante que intentar reconstruir esa relación meses después a partir de descripciones transformadas. Cada fila puede tener un identificador estable y un campo de familia adicional, sin sacrificar la trazabilidad individual.

## Laboratorio: un simulador que solo sabe memorizar

Construimos ocho familias, con cuatro variantes cada una. Sus posibles respuestas son nombres ficticios de arreglos, no parches reales. La firma se supone observable en los datos de entrada del simulador. Esta relación es intencionadamente perfecta para construir un contraejemplo fácil de verificar. En incidencias reales, identificar la firma puede ser una parte difícil de la tarea.

El simulador recibe las respuestas del conjunto de desarrollo y, al evaluar una tarea, solo busca una firma idéntica en un diccionario. Si no la encuentra, devuelve None. No recibe las respuestas de la colección de evaluación para predecir; estas se consultan después para contabilizar aciertos.

Necesitamos únicamente Python. Guarda el siguiente archivo en una carpeta vacía. No es necesario instalar dependencias, entrenar modelos ni definir una clave de API.

```python title="lab.py"
from dataclasses import dataclass, replace
from random import Random

@dataclass(frozen=True)
class Task:
    id: str
    family: str
    signature: str
    expected: str

families = (
    ("timeout", "io.wait", "cancel-timer"),
    ("cache", "storage.read", "invalidate-key"),
    ("date", "calendar.parse", "reject-invalid"),
    ("filter", "list.filter", "preserve-zero"),
    ("sorting", "list.sort", "copy-before-sort"),
    ("encoding", "text.decode", "decode-once"),
    ("bounds", "vector.get", "check-length"),
    ("retry", "client.send", "cap-attempts"),
)
rows = [
    Task(f"{family}-{v}", family, sig, answer)
    for family, sig, answer in families
    for v in range(4)
]

def overlap(dev, test):
    return {x.family for x in dev} & {x.family for x in test}

def validate(dev, test):
    ids = [x.id for x in dev + test]
    if len(ids) != len(set(ids)):
        raise ValueError("IDs repetidos")
    if overlap(dev, test):
        raise ValueError("Familias compartidas")
    if {x.signature for x in dev} & {x.signature for x in test}:
        raise ValueError("Firmas compartidas")

def memorizer(dev, test):
    lookup = {x.signature: x.expected for x in dev}
    predicted = [lookup.get(x.signature) for x in test]
    return sum(p == x.expected for p, x in zip(predicted, test)), len(test)

def split_grouped(rows, seed):
    keys = sorted({x.family for x in rows})
    Random(seed).shuffle(keys)
    holdout = set(keys[:2])
    return ([x for x in rows if x.family not in holdout],
            [x for x in rows if x.family in holdout])

row_dev = [x for x in rows if not x.id.endswith("-3")]
row_test = [x for x in rows if x.id.endswith("-3")]
group_dev, group_test = split_grouped(rows, 17)
assert len(row_dev) == len(group_dev) == 24
assert len(row_test) == len(group_test) == 8
assert len(overlap(row_dev, row_test)) == 8
assert overlap(group_dev, group_test) == set()
assert memorizer(row_dev, row_test) == (8, 8)
assert memorizer(group_dev, group_test) == (0, 8)
assert {x.id for x in group_dev + group_test} == {x.id for x in rows}
assert split_grouped(rows, 17) == (group_dev, group_test)
validate(group_dev, group_test)
def rejected(dev, test, expected):
    try:
        validate(dev, test)
    except ValueError as exc:
        assert str(exc) == expected
    else:
        raise AssertionError("Partición aceptada por error")

rejected(row_dev, row_test, "Familias compartidas")
rejected(group_dev, group_test + group_test[:1], "IDs repetidos")
rejected(group_dev, [replace(group_test[0], signature=group_dev[0].signature)] + group_test[1:], "Firmas compartidas")

for name, dev, test in [("filas", row_dev, row_test), ("grupos", group_dev, group_test)]:
    print(name, "dev", len(dev), "test", len(test),
          "solapadas", len(overlap(dev, test)), "aciertos", memorizer(dev, test))
print("familias reservadas:", sorted({x.family for x in group_test}))
print("11 comprobaciones superadas")
```

Ejecuta `python lab.py`. Esta es la salida real de la ejecución de referencia:

```text
filas dev 24 test 8 solapadas 8 aciertos (8, 8)
grupos dev 24 test 8 solapadas 0 aciertos (0, 8)
familias reservadas: ['cache', 'encoding']
11 comprobaciones superadas
```

La primera división reserva deliberadamente la última variante de cada familia. Es un ejemplo de división por filas que asegura el solapamiento, no una estimación promedio de todas las divisiones aleatorias posibles. La segunda mezcla la lista de familias con una semilla fija y elige las dos primeras para la prueba. Las ocho tareas reservadas tienen firmas que no aparecen en desarrollo.

El contador incluye las ocho aserciones principales y tres pruebas negativas que verifican el rechazo de familias compartidas, identificadores repetidos y firmas compartidas. La prueba negativa de firmas modifica artificialmente una tarea reservada para simular una familia mal etiquetada. El verificador detecta esa firma aunque el identificador de familia sea distinto.

## Qué cambia en la interpretación de los resultados

| Medida observada | Filas | Familias |
| --- | ---: | ---: |
| Tareas disponibles para desarrollo | 24 | 24 |
| Tareas reservadas para evaluación | 8 | 8 |
| Familias comunes | 8 | 0 |
| Aciertos del simulador | 8 | 0 |

Ambas divisiones reservan exactamente una cuarta parte de las filas. El porcentaje de evaluación no predice por sí solo la independencia de las muestras. El memorista parece competente cuando la separación deja una versión conocida de cada problema en desarrollo, pero no tiene mecanismo alguno para resolver firmas que desconoce.

En un agente real, la situación no tiene por qué ser tan extrema. Un modelo puede generalizar correctamente a familias desconocidas y un sistema de recuperación puede ser útil precisamente porque reutiliza soluciones parecidas. El objetivo no es penalizar esa reutilización: se trata de identificar cuándo ocurre y no confundirla con la capacidad de buscar una solución nueva. Los dos experimentos pueden coexistir como mediciones complementarias.

Esta diferencia afecta incluso a un informe de mejora de prompts. Supongamos que una instrucción nueva consigue resolver siete problemas que antes fallaban. Si todos derivan de una plantilla repetida y esa instrucción menciona la corrección específica, el cambio puede tener mucho valor para ese escenario. Sin embargo, no debe presentarse como una mejora verificada para cualquier error del mismo lenguaje. Una partición por familias permite contrastar las dos interpretaciones.

En colecciones reales, además, las familias no necesariamente tienen tamaños iguales. Veinte variantes de una incidencia popular podrían dominar el porcentaje global. Conviene calcular tanto la proporción de aciertos por tarea como el promedio de los porcentajes de cada familia. Ninguno sustituye a una tabla que muestre cuántas familias y cuántas tareas contiene cada división. Una puntuación de cinco familias tiene mucha menos evidencia independiente que la de cincuenta, aunque ambas provengan del mismo número de variantes.

## Elegir el método de partición

En Python podemos emplear herramientas usadas habitualmente en validación de modelos aunque el objeto de nuestra evaluación sea un agente. La documentación de [GroupShuffleSplit](https://scikit-learn.org/stable/modules/generated/sklearn.model_selection.GroupShuffleSplit.html) describe una división aleatoria basada en grupos. Su parámetro de tamaño de prueba se refiere al número o proporción de grupos, no a la proporción exacta de filas. Si algunas familias contienen más variantes que otras, la cantidad total de tareas de prueba puede cambiar.

La siguiente adaptación es una propuesta para sustituir el divisor manual del laboratorio. No la ejecutamos en esta prueba, que utiliza exclusivamente la biblioteca estándar. Tiene sentido instalar scikit-learn cuando el mismo equipo ya mantiene experimentos con múltiples semillas o métricas de aprendizaje.

```python
from sklearn.model_selection import GroupShuffleSplit

splitter = GroupShuffleSplit(
    n_splits=1, test_size=0.25, random_state=17
)
groups = [task.family for task in rows]
dev_idx, test_idx = next(splitter.split(rows, groups=groups))
dev = [rows[i] for i in dev_idx]
test = [rows[i] for i in test_idx]
validate(dev, test)
```

No esperes que la semilla 17 produzca las mismas familias que el ejemplo puro de Python: las implementaciones de mezcla pueden ser diferentes. Lo que debes comprobar es la ausencia de grupos compartidos y la cobertura de las tareas, además del tamaño real de cada colección.

[GroupKFold](https://scikit-learn.org/stable/modules/generated/sklearn.model_selection.GroupKFold.html) es otra alternativa cuando quieres evaluar varias particiones y que cada grupo sirva una vez de prueba. Es útil durante desarrollo si existen suficientes familias y se quiere estimar la variabilidad entre ellas. No hace falta ejecutar un agente costoso en todas las combinaciones posibles. Puedes usar una división independiente para la aceptación definitiva y un grupo de particiones más barato para las iteraciones.

Si los datos tienen una secuencia temporal clara, por ejemplo incidencias nuevas que aparecen semanalmente, una separación cronológica puede aportar una perspectiva más realista. Pero una tarea de enero puede ser una reformulación de una incidencia de diciembre. Hay que comprobar también las familias entre ventanas. Para un conjunto de prueba orientado a novedad, reservaría únicamente grupos que no existían en la etapa de configuración.

## Auditar familias antes de ejecutar la evaluación

Los identificadores explícitos son útiles pero no infalibles. Una tarea puede quedar clasificada bajo un origen incorrecto si no conservamos los metadatos de su generación. El ejemplo incluye una segunda barrera basada en la firma visible. En proyectos reales, el procedimiento combinaría evidencia documental y señales automáticas.

Primero revisa el registro de procedencia de cada incidencia. Guarda la revisión base, la fecha, la plantilla de generación y la dependencia de otras variantes. Para datos sintéticos, conserva una referencia a la versión del generador. Después puedes comparar huellas exactas de descripciones normalizadas, rutas, cambios esperados o fixtures. Una huella exacta detecta duplicados directos, pero no garantiza encontrar traducciones, reformulaciones o transformaciones del mismo defecto.

Una comparación difusa puede proponer pares sospechosos; no debe decidir automáticamente que son equivalentes. Dos incidencias pueden mencionar la misma función porque tienen síntomas diferentes. Y dos parches pueden compartir una línea modificada sin resolver la misma causa. Es razonable revisar manualmente los grupos más dudosos antes de cerrar el conjunto, o excluir las filas cuyo origen no se pueda establecer. Excluirlas debe reducir explícitamente el tamaño anunciado de la evaluación, no desaparecer silenciosamente del registro.

También conviene detectar vínculos transitivos. Si una tarea B deriva de A y una tarea C traduce B, las tres deben compartir unidad de separación aunque A y C no tengan ningún texto idéntico. Un registro de relaciones puede representar esas dependencias y convertir sus componentes conexos en candidatos a familias. La decisión editorial de agrupar debe reconocer qué capacidad quiere medir el laboratorio.

## Mantener la separación durante el trabajo diario

El documento de [errores comunes de scikit-learn](https://scikit-learn.org/stable/common_pitfalls.html) es una referencia útil para entender por qué las transformaciones ajustadas con información de prueba invalidan una medición. En un agente, una transformación análoga puede ser añadir una regla a una habilidad después de leer la solución de un fallo reservado.

Para que la separación siga existiendo más allá de un archivo JSON inicial, conviene organizar el flujo de la siguiente manera como propuesta de trabajo:

1. Congelar el manifiesto de casos, sus grupos y sus divisiones. Guardar la versión de la configuración del agente.
2. Iterar exclusivamente con tareas de desarrollo. Registrar qué instrucciones, herramientas y documentos cambian.
3. Ejecutar una evaluación reservada con la configuración ya fijada. El evaluador debe conservar las respuestas correctas separadas del contexto disponible para el agente.
4. Registrar el resultado, los fallos de infraestructura y los límites de la prueba. No descartar automáticamente una tarea que produjo un error inesperado.
5. Si se utilizan los fallos reservados para mejorar el sistema, declarar que esa colección pasó a ser material de desarrollo y preparar nuevos grupos para la siguiente evaluación independiente.

Un buen detalle operativo es comparar agentes usando exactamente el mismo conjunto reservado, la misma política de acceso y un presupuesto comparable. Cuando se prueban dos estrategias sobre casos diferentes, el cambio de dificultad del conjunto puede parecer una ventaja del agente. Cuando se reutilizan repetidamente los mismos resultados para elegir configuraciones, incluso sin leer las soluciones completas, aparece otro tipo de adaptación al conjunto de prueba.

El laboratorio tampoco prueba el aislamiento de herramientas. Una prueba confidencial debe impedir que el agente lea los ficheros de respuestas o los resultados de evaluaciones previas, incluyendo índices de búsqueda y memoria persistente. Esta medida requiere una revisión separada de los permisos; el artículo sobre [autorización de herramientas frente a instrucciones indirectas](/posts/inyeccion-prompt-indirecta-autorizacion-herramientas/) desarrolla un problema complementario.

Antes de invertir en una batería nueva, comprobaría que las familias reservadas representan realmente los tipos de incidencia que llegarán al sistema. Una colección desconectada del entorno de destino puede estar impecablemente separada y seguir sin ser representativa. La división por grupos protege una inferencia concreta: si las tareas realmente pertenecen a linajes distintos, el resultado ya no se explica simplemente por haber memorizado respuestas de esos mismos linajes durante la configuración. Ese es un punto de partida más sólido para comparar agentes, no una garantía de calidad universal.
