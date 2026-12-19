Si el asistente local responde mal una pregunta que necesita consultar varios documentos, aumentar el número de resultados puede ser una reacción prematura. Antes de cambiar el modelo de embeddings o ampliar su ventana de contexto, conviene averiguar cuánta evidencia faltó y cuánta información innecesaria llegó. **Recall@k mide la cobertura de los documentos relevantes; precision@k mide la proporción de las primeras posiciones que ocupa esa evidencia.** Una mejora de ambas medias tampoco garantiza que hayan mejorado las consultas importantes.

El problema aparece cuando un RAG (generación aumentada por recuperación) resuelve preguntas sobre manuales, notas o procedimientos locales. El buscador trae un conjunto ordenado de entidades; un componente selecciona fragmentos que caben en el contexto y, finalmente, un modelo intenta formular una respuesta. Si medimos exclusivamente las palabras de la respuesta, resulta difícil identificar cuál de esas tres etapas conviene corregir.

En este artículo se construye un evaluador que utiliza Python 3.12.16 sin paquetes adicionales. Se ejecutó con datos inventados, etiquetas de relevancia manuales y dos rankings preparados expresamente para exponer una regresión. No se ejecutó un modelo de lenguaje, ni un motor de embeddings: el laboratorio comprueba cómo interpretar sus posibles resultados, no qué motor es mejor. La metodología puede utilizar los rankings reales de tu buscador cuando los tengas disponibles.

## Dos preguntas diferentes a los resultados de la búsqueda

Imagina que tu aplicación contiene tres fragmentos útiles para resolver una pregunta sobre un viaje. El primero explica qué archivo exportar, el segundo describe cómo recuperar una versión anterior y el tercero indica qué comprobación hacer al terminar. Otros documentos mencionan esas operaciones, pero no aportan una instrucción aplicable al caso.

Para evaluar la búsqueda necesitamos conocer qué fragmentos son relevantes. Llamemos R al conjunto de IDs relevantes para la consulta y T al conjunto de IDs que aparecen en las primeras k posiciones. Si un buscador devuelve cuatro resultados relevantes y uno irrelevante, pero el corpus contiene diez documentos relevantes, recuperó cuatro de diez, aunque cuatro de los cinco puestos sean útiles.

| Medida | Qué se divide | Ejemplo con cuatro aciertos |
| --- | --- | --- |
| Precision@5 | Aciertos en los cinco puestos / 5 | 4/5 = 0,80 |
| Recall@5 | Aciertos / número de relevantes conocidos | 4/10 = 0,40 |
| Success@5 | Al menos un acierto entre los cinco | 1 |

El primer valor ayuda a estudiar cuánto ruido entra en la selección. El segundo permite detectar si quedaron sin recuperar fuentes que podrían cambiar la respuesta. El tercero, también llamado hit rate cuando se promedia a través de las consultas, distingue si hubo por lo menos algún acierto.

La convención de nombres es relevante si comparas resultados exportados por bibliotecas diferentes. La [documentación de ir-measures](https://ir-measur.es/en/latest/measures.html#r) advierte que algunas tareas llaman recall al indicador binario de encontrar al menos una coincidencia. Aquí no seguiremos esa convención. Si necesitas recuperar tres fragmentos y llega solo uno, Success@k es uno y Recall@k es un tercio. Usar ambos nombres para una sola métrica ocultaría precisamente el problema que queremos estudiar.

Otra decisión es el denominador de precision. Aquí usamos k, incluso si el buscador devuelve menos resultados. Así podemos distinguir un sistema que llenó sus tres plazas con evidencia de otro que devolvió un único documento correcto. Si interesa evaluar exclusivamente el material que realmente se entregó al modelo, añade por separado la proporción de relevantes sobre el número devuelto. Con una lista vacía esa segunda proporción no tiene un denominador válido; no la confundas con una precisión de cien por ciento.

## Preparar las preguntas y determinar su relevancia sin un LLM

No hace falta una colección enorme para descubrir un error de evaluación. Conviene empezar con una muestra pequeña y revisable, que tenga varias clases de preguntas en lugar de veinte paráfrasis de la misma frase. El conjunto siguiente es completamente sintético. Las letras identifican fragmentos de un manual imaginario de copias de seguridad; los distractores x1 a x4 contienen material sobre otros procedimientos. No pertenecen a ningún repositorio real.

| Consulta | Necesidad del lector | Relevantes etiquetados |
| --- | --- | --- |
| q1 | Restaurar una carpeta desde una exportación, localizar versión e inspeccionar integridad | a1, a2, a3 |
| q2 | Encontrar el nombre del archivo manifiesto | b1 |
| q3 | Recuperar configuración y adjuntos después de una migración | c1, c2 |
| q4 | Averiguar un procedimiento de sincronización no descrito en estos manuales | Ninguno |

Para construir algo equivalente en tu entorno, congela primero los archivos que se indexarán. Define una unidad de evaluación: documento completo, página identificada, fragmento estable o unidad de evidencia. Después escribe las preguntas y encuentra manualmente todos los IDs necesarios, revisando el contenido, no la similitud de su título. En recuperación de información este conjunto de juicios de relevancia suele llamarse qrels. NIST explica la importancia de estos juicios en las [colecciones de TREC](https://trec.nist.gov/data/reljudge_eng.html).

Separar la etiqueta de la salida del buscador es esencial. Si el evaluador concluye que el primer resultado de la configuración A es correcto porque A lo eligió, solo confirma el ranking contra sí mismo. En cambio, si dos versiones de la búsqueda traen fragmentos distintos, una etiqueta independiente permite determinar cuál responde la pregunta y cuál comparte únicamente palabras.

Incluye respuestas puntuales, preguntas de varios pasos, casos sin evidencia, sinónimos e identificadores exactos. Reserva preguntas que no utilizarás para ajustar parámetros. Etiquetar un documento entero es razonable para navegación, pero en RAG el ensamblador podría recortar justo la frase útil: identifica fragmentos o unidades de evidencia.

## Laboratorio reproducible con dos rankings y un corte configurable

Los siguientes datos son los rankings de prueba, no resultados inferidos de un motor. La versión A coló distractores en tres búsquedas y B los reordenó de forma favorable en una pregunta, pero desfavorable en otra. Ambas contienen todos los fragmentos relevantes de las preguntas respondibles entre sus cinco primeras posiciones.

Guarda este código como `evaluate_rag.py` y ejecútalo con Python 3.12 o equivalente. Utiliza exclusivamente la biblioteca estándar.

```python title="evaluate_rag.py"
from statistics import mean

qrels = {
    "q1": {"a1", "a2", "a3"},
    "q2": {"b1"},
    "q3": {"c1", "c2"},
    "q4": set(),
}
runs = {
    "A": {
        "q1": ["a1", "x1", "x2", "a2", "a3"],
        "q2": ["x2", "b1", "x1", "x3", "x4"],
        "q3": ["c1", "x1", "x2", "c2", "x3"],
        "q4": ["x1", "x2"],
    },
    "B": {
        "q1": ["a1", "a2", "a3", "x1", "x2"],
        "q2": ["b1", "x1", "x2", "x3", "x4"],
        "q3": ["x1", "x2", "x3", "c1", "c2"],
        "q4": [],
    },
}

def evaluate(ids, relevant, k):
    if k < 1 or len(set(ids)) != len(ids):
        raise ValueError("k inválido o IDs duplicados")
    hits = len(set(ids[:k]) & relevant)
    return {
        "precision": hits / k,
        "recall": hits / len(relevant) if relevant else None,
        "success": int(hits > 0) if relevant else None,
        "complete": int(relevant <= set(ids[:k])) if relevant else None,
    }

for name, run in runs.items():
    assert run.keys() == qrels.keys()
    for k in (3, 5):
        rows = [evaluate(run[q], rel, k)
                for q, rel in qrels.items() if rel]
        print(name, k, {
            metric: round(mean(row[metric] for row in rows), 3)
            for metric in rows[0]
        })
        if k == 3:
            print("detalle", rows)
    print("q4 recibe", len(run["q4"]), "candidatos")

assert evaluate(["a1"], {"a1", "a2"}, 3)["precision"] == 1 / 3
assert evaluate([], set(), 3)["recall"] is None
assert evaluate(["a1", "x1"], {"a1", "a2"}, 2)["success"] == 1
try:
    evaluate(["a1", "a1"], {"a1"}, 2)
except ValueError:
    print("duplicados rechazados")
else:
    raise AssertionError("se aceptaron duplicados")
```

Este banco rechaza IDs duplicados en el ranking para no convertir una repetición accidental en dos aciertos. También deja recall, success y cobertura completa sin definir para consultas que carecen de relevantes conocidos. El número de candidatos entregados en ese caso se registra aparte. En un proyecto que admite repetir pasajes durante la recuperación, la prohibición significa que primero debes decidir cómo vas a consolidarlos y en qué etapa vas a medir. No es una regla universal contra el solapamiento de chunks.

La función de evaluación utiliza conjuntos únicamente después de elegir las primeras posiciones: si convirtieras todo el ranking en conjunto antes del corte, perderías el orden y destruirías el significado de k. Las consultas que entran en el promedio se seleccionan explícitamente mediante sus etiquetas. Esto evita que las consultas sin evidencia alteren de manera silenciosa el valor comparado.

## Resultados ejecutados: una media mejor con una regresión importante

La ejecución editorial con Python 3.12.16 produjo los resultados siguientes, redondeados a tres decimales. Cada celda representa la media de las tres preguntas respondibles, ponderadas por igual.

| Versión | k | Precision | Recall | Success | Cobertura completa |
| --- | ---: | ---: | ---: | ---: | ---: |
| A | 3 | 0,333 | 0,611 | 1,000 | 0,333 |
| A | 5 | 0,400 | 1,000 | 1,000 | 1,000 |
| B | 3 | 0,444 | 0,667 | 0,667 | 0,667 |
| B | 5 | 0,400 | 1,000 | 1,000 | 1,000 |

A k=3, la versión B mejora precision, recall y el indicador de cobertura completa de forma global. No obstante, reduce Success, porque la tercera consulta pierde todos sus aciertos en las tres primeras posiciones. A daba al menos una evidencia para cada una de las preguntas, aunque no resolviera siempre de manera completa las que necesitaban varios fragmentos.

La cobertura completa del laboratorio no pretende ser una métrica estándar de calidad de respuesta. Es un indicador binario de que todos los fragmentos etiquetados entraron en el ranking. Si varios fragmentos expresan la misma respuesta, agrúpalos como fuentes alternativas o exige recuperar una evidencia válida por requisito.

Examinemos el caso que empeoró.

| Consulta | Recall@3 A | Recall@3 B | Cambio |
| --- | ---: | ---: | ---: |
| q1 | 1/3 | 3/3 | Mejoró |
| q2 | 1/1 | 1/1 | Estable |
| q3 | 1/2 | 0/2 | Empeoró |

Que la media mejorara no es un error aritmético. En q1, B recuperó dos fragmentos adicionales, mientras perdió uno en q3. Sin embargo, las necesidades de las dos preguntas no son intercambiables; no podemos compensar una migración que quedó sin evidencias aumentando el número de aciertos para restaurar una carpeta. En una prueba de aceptación conviene detectar esas pérdidas explícitamente.

Otro resultado que conviene interpretar es el de q4: A devolvió dos candidatos irrelevantes y B ninguno. Los tres indicadores calculados sobre preguntas respondibles no muestran esa diferencia. Lo que un buscador sin resultados debería hacer con el generador es una cuestión separada. Si el modelo conoce el tema, podría contestar sin información del corpus; si la aplicación pretende responder únicamente con fuentes locales, deberá explicar que no puede encontrar evidencia suficiente. Este laboratorio no ejecuta esa política ni comprueba que un modelo la respete.

Las pruebas finales del script verifican el denominador cuando hay menos resultados de los solicitados, la ausencia de recall cuando no hay etiquetas positivas y el rechazo de IDs duplicados. Estas comprobaciones no demuestran que el corpus esté completo ni sustituyen un test integrado. Sí protegen de errores sencillos en el propio evaluador, que de otra manera pueden generar cifras muy convincentes pero equivocadas.

## Elegir k sin confundir búsqueda con capacidad del modelo

En el ejemplo, k=5 recupera toda la evidencia de las tres preguntas en ambas versiones. Aumentar k, por tanto, elimina la diferencia de cobertura que habíamos observado en el ranking. No significa que aumentar el corte siempre aumente precision: depende de cuántos candidatos nuevos sean útiles. Tampoco significa que una aplicación real utilice por completo cada candidato.

Una configuración local tiene al menos tres límites diferentes. El motor de recuperación puede buscar muchos candidatos; el reranker, si existe, puede reordenar solamente un subconjunto; y el ensamblador del contexto selecciona los textos que efectivamente caben dentro del presupuesto decidido para la generación. Un índice vectorial rápido que devuelve veinte fragmentos pequeños y un índice léxico que devuelve cinco secciones largas no son directamente comparables solo por k.

Mide en cada corte. Si el ranking inicial encuentra evidencias en veinte posiciones y el reranker las desplaza fuera de las cinco conservadas, mejorar el índice no arreglará necesariamente el problema. Si el reranker encuentra los textos correctos pero los distractores ocupan tanto espacio que el empacador elimina pasajes decisivos, inspecciona el contexto final.

La [guía de recuperación de información de Microsoft](https://learn.microsoft.com/es-es/azure/architecture/ai-ml/guide/rag/rag-information-retrieval) trata la evaluación, configuración del índice y estrategias de reordenamiento como decisiones de esa etapa. Puedes aplicar esa separación también con un motor enteramente local: no requiere enviar documentos a un servicio externo.

Registra el número de tokens con el tokenizador real, pasajes y caracteres entregados, sin tratarlos como equivalentes. En hardware limitado, mide latencia y memoria bajo condiciones representativas. Al mismo presupuesto, una cobertura menor invita a probar fragmentos más acotados, reducir duplicados o modificar el orden. Conserva etiquetas e IDs elegidos.

## Medir el efecto de cambiar el tamaño de los fragmentos

Una dificultad particular aparece cuando cambias el chunking. El fragmento a2 que antes contenía veinte líneas quizá quede distribuido en a2.1 y a2.2. El antiguo qrel ya no compara la misma entidad. Comparar resultados por IDs sin un mapa podría castigar al motor aunque recupere todo el texto relevante, o premiarlo porque recupera dos copias parciales de la misma frase.

Para evaluar ese cambio prepara un manifiesto de unidades de información antes de indexar. Un ejemplo de ID estable sería el identificador del documento, su revisión y la referencia a una sección concreta. Si una sección contiene dos instrucciones independientes, genera un identificador para cada instrucción esperada. Conserva luego las relaciones entre los fragmentos producidos por cada configuración y las unidades de evidencia. Una comprobación puede exigir dos unidades diferentes aunque ambas procedan del mismo archivo.

Si una estrategia junta unidades en un mismo chunk, cuenta los puestos a nivel de chunk y la cobertura de unidades por separado. No dividas artificialmente un hecho en varias entidades para inflar un resultado. Agrupa pasajes redundantes cuando proceda y revisa qué descartas: dos versiones incompatibles de un procedimiento pueden parecer muy similares. Una etiqueta de vigencia ayuda más que la semejanza superficial.

## Convertir la evaluación en una comprobación de regresiones

Para incorporar esta idea a un buscador local, sustituye los diccionarios de rankings del laboratorio por exportaciones reales. El formato puede ser tan sencillo como JSON Lines con un registro por pregunta que contenga el identificador de la consulta y la lista ordenada de IDs, más un archivo separado con las etiquetas. Guarda la configuración y la versión del índice, el modelo de embeddings cuando corresponda, su modo de normalización y el criterio de desempate para poder repetir el experimento.

Calcula las mismas métricas para varias profundidades razonables y conserva el detalle por pregunta. Si el objetivo principal es encontrar una respuesta breve, Recall@5 y Success@5 aportan información diferente sobre si llegó evidencia y si llegó toda. Cuando necesitas que cierto resultado aparezca antes que otros, añade Reciprocal Rank o nDCG; su interpretación puede revisarse en la [documentación de medidas de ir-measures](https://ir-measur.es/en/latest/measures.html#rr). Si quieres evaluar un cambio a nivel de búsqueda frente a embeddings, la [comparación entre BM25 y embeddings para búsqueda local](/posts/bm25-vs-embeddings-busqueda-local-documentos/) es complementaria; no sustituye las etiquetas de evaluación de tu aplicación.

Una primera política razonable de aceptación consiste en impedir pérdidas de cobertura en preguntas críticas, a la vez que se vigila recall promedio y el ruido del contexto bajo un presupuesto fijo. Es una propuesta de configuración, no una garantía industrial. Para preguntas sin evidencia, registra si la aplicación finalmente afirma que no puede dar una respuesta documentada. Evita convertir un porcentaje arbitrario de cobertura en un umbral universal: debe depender del coste de equivocarse en ese uso.

Reserva preguntas no utilizadas durante el ajuste: un motor optimizado repetidamente contra tres consultas puede resolverlas sin generalizar. Actualiza etiquetas y sus revisiones cuando cambien las fuentes.

Por último, inspecciona una muestra de respuestas reales con los contextos asociados, separando los hechos sin respaldo, las referencias equivocadas y las abstenciones justificadas. Un documento correctamente recuperado puede contener información que el modelo no use o interprete mal. El resultado del laboratorio demuestra por qué conviene medir la búsqueda antes de evaluar el texto generado: la configuración B mejoró dos medias y aun así dejó una pregunta sin ninguna evidencia en el corte estudiado. Esa es una regresión observable y corregible, no una impresión sobre la calidad del modelo.

## Fuentes

- [NIST TREC: juicios de relevancia](https://trec.nist.gov/data/reljudge_eng.html)
- [ir-measures: Recall@k y éxito en las primeras posiciones](https://ir-measur.es/en/latest/measures.html#r)
- [ir-measures: rango recíproco](https://ir-measur.es/en/latest/measures.html#rr)
- [Microsoft Learn: fase de recuperación de información en RAG](https://learn.microsoft.com/es-es/azure/architecture/ai-ml/guide/rag/rag-information-retrieval)
