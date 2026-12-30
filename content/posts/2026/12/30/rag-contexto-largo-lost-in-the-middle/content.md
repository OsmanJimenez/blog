Un sistema RAG puede recuperar el documento correcto, incluirlo íntegramente en la solicitud y, aun así, producir una respuesta equivocada. Hay un control que permite aislar parte del problema: entregar al modelo exactamente la misma colección de documentos, cambiar de manera sistemática la posición de la evidencia y comparar sus respuestas ante la misma pregunta. Si la calidad cambia según dónde aparece el dato, ampliar la ventana de contexto por sí solo no resuelve necesariamente el fallo.

Este fenómeno se conoce como *Lost in the Middle*. No implica que todos los modelos ignoren siempre el centro del contexto, ni que colocar un pasaje al final garantice la respuesta correcta. Es una hipótesis que se debe medir en el modelo y la aplicación concretos.

La guía incluye un laboratorio ejecutado con Python 3.12.16. Comprueba que las solicitudes sintéticas conservan el contenido y contrabalancean la posición de los distractores. También prueba la función de evaluación con salidas inventadas. No se ha ejecutado inferencia de un LLM, por lo que el ejercicio no ofrece mediciones reales de precisión ni recomendaciones universales de longitud.

## El documento está en el prompt: ¿por qué no basta?

Imagina un asistente que responde preguntas acerca de un catálogo de equipos de laboratorio. El usuario necesita saber cuál es el código de calibración del instrumento Nadir. El buscador devuelve cinco documentos: el manual de ese instrumento y los de cuatro modelos parecidos. Todos contienen códigos de calibración, pero solamente uno es pertinente para la pregunta.

Si el asistente devuelve el código de otro instrumento, pueden existir diferentes causas. El índice podría haber recuperado documentos incorrectos, el ensamblador podría haber descartado el manual pertinente para respetar un límite de tokens, o el modelo podría haber utilizado una evidencia que corresponde a otro equipo. Aplicar una mejora al índice cuando el dato ya está presente en la solicitud no diagnostica el último problema.

Conviene separar por lo menos tres etapas:

| Etapa | Pregunta observable | Artefacto para inspeccionar |
|---|---|---|
| Recuperación | ¿El buscador encontró algún fragmento suficiente? | Identificadores y posiciones de resultados |
| Ensamblaje | ¿El fragmento llegó íntegro al modelo? | Contexto serializado e información sobre truncamiento |
| Generación | ¿La respuesta corresponde a la evidencia adecuada? | Salida, identificador citado y criterio de corrección |

Este artículo se centra en la tercera etapa y en cómo el ensamblaje puede influir en ella. La [guía de recall y precisión en RAG local](https://blog.osmanjimenez.dev/posts/rag-local-evaluar-recall-precision-k/) desarrolla indicadores de la recuperación. Un índice que acierta en esa prueba no certifica el generador.

## Qué mostró la investigación y qué sigue siendo una pregunta

El estudio [Lost in the Middle: How Language Models Use Long Contexts](https://aclanthology.org/2024.tacl-1.9/) evaluó modelos en dos clases de tareas: contestar preguntas con múltiples documentos y recuperar valores a partir de claves. Al manipular la ubicación de la evidencia, encontró configuraciones donde los resultados eran mejores cerca de los extremos del contexto y empeoraban al situar el contenido relevante en el centro. La curva en forma de U describe ese patrón experimental, no una ley aplicable a todas las arquitecturas o instrucciones.

Otra investigación, [Long-Context LLMs Meet RAG](https://proceedings.iclr.cc/paper_files/paper/2025/hash/5df5b1f121c915d8bdd00db6aac20827-Abstract-Conference.html), publicada en ICLR 2025, examinó cómo los distractores difíciles afectan la generación cuando se incorporan más pasajes recuperados. Un texto muy parecido al relevante, pero que no responde a la pregunta, puede ser más problemático que uno claramente ajeno. Eso es importante al diseñar pruebas con material realista.

Hay resultados que invitan a moderar cualquier conclusión práctica excesiva. [Do RAG Systems Really Suffer From Positional Bias?](https://aclanthology.org/2025.emnlp-main.1422/) analiza cómo las posiciones afectan tanto a la evidencia útil como a los distractores en colecciones recuperadas. Sus experimentos mostraron que métodos de reordenamiento más elaborados no necesariamente superaban a una mezcla aleatoria en los escenarios estudiados.

Por su parte, [More Documents, Same Length](https://aclanthology.org/2025.findings-emnlp.1064/) separa experimentalmente el número de documentos de la longitud total del contexto. Ambos factores pueden influir y no conviene atribuir todo deterioro al aumento de tokens cuando también se incrementa el número de fragmentos.

En conjunto, estos trabajos sugieren una estrategia de ingeniería: cuantificar la sensibilidad de cada modelo bajo pruebas controladas y comprobar luego si una intervención ayuda en el sistema con recuperación real. Reordenar los documentos constituye una alternativa candidata, no una corrección garantizada.

## Cómo construir un experimento sin confundir variables

Elige preguntas cuya respuesta pueda verificarse con facilidad. No empieces por una petición de resumir toda una biblioteca: sería difícil separar el efecto de posición de discrepancias legítimas en la síntesis.

Para cada pregunta, congela un documento que contenga la respuesta, los distractores y una etiqueta de referencia. Primero utiliza un conjunto fijo de cinco documentos. Presenta la evidencia en la primera, tercera o quinta posición. En esta etapa no vuelvas a consultar el índice para cada orden, pues podría cambiar el conjunto de fragmentos y contaminar la comparación.

Si colocas el documento pertinente en la primera posición y siempre dejas el distractor más convincente justo a su lado, la prueba puede mezclar dos efectos: la ubicación del dato y la proximidad de un texto que compite con él. Una forma sencilla de reducir esa dependencia consiste en rotar los cuatro distractores por las cuatro posiciones restantes. En cada posición de la evidencia, cada distractor aparece una vez en cada ranura libre.

Las instrucciones, los delimitadores, la pregunta y el formato de salida deben permanecer constantes. También conviene controlar la versión del modelo y su configuración de generación. Cada solicitud empieza sin el historial de las otras pruebas y el orden de ejecución de las llamadas debe mezclarse para no confundir el efecto de posición con un cambio temporal del entorno.

La posición de un documento como elemento de una lista no equivale exactamente a su posición en tokens. Si el primero tiene doce palabras y el segundo dos mil, el tercer documento puede comenzar mucho más cerca del extremo de lo que parece. Para una prueba de generación real, registra el intervalo de tokens ocupado por la evidencia en el prompt completo con el tokenizador apropiado para el modelo. La posición relativa en la sección documental y en la entrada completa pueden diferir si hay instrucciones largas antes o después.

La prueba siguiente verifica ranuras documentales y longitud en caracteres y palabras. Eso es suficiente para demostrar la construcción equilibrada de casos, pero no sustituye esa medición posterior de tokens.

## Laboratorio: generar variantes contrabalanceadas

En este ejemplo se consulta el código de tres instrumentos ficticios, con cuatro manuales distractores por caso. Cada pregunta produce doce variantes: tres posiciones objetivo multiplicadas por cuatro rotaciones. Todos los documentos mantienen su identificador, aunque cambie el lugar que ocupan.

El programa utiliza solo Python estándar. La última parte prueba la corrección de respuestas con una etiqueta fabricada y verifica que citar el documento equivocado no permite aprobar la salida.

```python title="contexto.py"
from collections import Counter
from random import Random

targets = {
    "Nadir": "K7M2",
    "Vega": "P4D8",
    "Lumen": "H9R3",
}
positions = (0, 2, 4)
cases = []

for name, answer in targets.items():
    ids = list(range(5))
    Random(name).shuffle(ids)
    gold = (f"E{ids[0]}", f"Equipo {name}: código {answer}.")
    distractors = [
        (f"E{i}", f"Equipo D{i}: código X{i}Q1.")
        for i in ids[1:]
    ]
    question = f"¿Cuál es el código del equipo {name}?"
    texts = (gold, *distractors)
    task_cases = []

    for pos in positions:
        for shift in range(4):
            rotated = distractors[shift:] + distractors[:shift]
            documents = rotated[:]
            documents.insert(pos, gold)

            context = "\n".join(
                f"[{doc_id}] {txt}" for doc_id, txt in documents
            )
            prompt = (
                "Usa solo los documentos. Devuelve JSON con campos "
                "code y source; usa null si faltan datos.\n"
                f"{context}\nPregunta: {question}"
            )
            assert set(documents) == set(texts)
            assert documents[pos] == gold
            assert context.count(answer) == 1

            task_cases.append({
                "task": name,
                "position": pos,
                "rotation": shift,
                "documents": documents,
                "prompt": prompt,
                "reference": (answer, gold[0]),
            })

    # Igual contenido y longitud superficial en cada variante.
    assert len({len(c["prompt"]) for c in task_cases}) == 1
    assert len({len(c["prompt"].split()) for c in task_cases}) == 1

    for pos in positions:
        group = [c for c in task_cases if c["position"] == pos]
        for slot in range(5):
            counts = Counter(c["documents"][slot][0] for c in group)
            if slot == pos:
                assert counts == {gold[0]: 4}
            else:
                assert counts == {doc_id: 1 for doc_id, _ in distractors}

    cases.extend(task_cases)

Random(42).shuffle(cases)
assert len(cases) == 36
assert Counter(c["position"] for c in cases) == {0: 12, 2: 12, 4: 12}


def grade(case, result):
    # El contrato exige ambos campos exactos.
    if not isinstance(result, dict):
        return False
    return (
        result.get("code"),
        result.get("source"),
    ) == case["reference"]


example = cases[0]
correct_code, correct_source = example["reference"]
assert grade(example, {"code": correct_code, "source": correct_source})
wrong_source = next(
    doc_id for doc_id, _ in example["documents"]
    if doc_id != correct_source
)
assert not grade(example, {"code": correct_code, "source": wrong_source})
assert not grade(example, {"code": "ZZZZ", "source": correct_source})
assert not grade(example, None)

print("Variantes:", len(cases))
print("Por posición:", dict(sorted(Counter(
    c["position"] for c in cases
).items())))
print("Invariantes y 4 controles de evaluación: correctos")
```

La ejecución devolvió 36 variantes: doce para cada posición objetivo. Pasaron las comprobaciones de identidad documental, unicidad del código, longitud superficial por pregunta y distribución de distractores. Los cuatro controles de evaluación también pasaron. No se calculó una tasa de acierto del modelo, porque todavía no existe una colección de respuestas de inferencia.

En una integración real, valida el JSON de salida antes de llamar a `grade`. Los identificadores se mezclan por pregunta con una semilla reproducible para evitar que un ID reservado señale la respuesta correcta. Si amplías el generador a un benchmark real, comprueba que los identificadores y patrones de redacción no estén correlacionados con la relevancia. La prueba del ensamblaje no demuestra que un modelo razone sobre el contenido.

## Cómo medir resultados cuando se ejecuta el modelo

Registra un estado por cada caso: código y fuente correctos, código correcto con fuente incorrecta, respuesta de otro instrumento, abstención o incumplimiento del formato. No tires las solicitudes que fallan al construir el porcentaje: una caída en el cumplimiento del formato también es un resultado operativo, aunque no se pueda clasificar como error factual.

La tabla de comparación debe conservar los denominadores originales. En este diseño, cada posición tiene doce variantes. Podrías obtener una tasa de respuesta con evidencia correcta para cada posición y compararla con las otras dos. Si observas un deterioro consistente en la posición intermedia, revisa qué distractores provocan las confusiones y si el cambio persiste al aumentar la muestra.

Las 36 variantes del laboratorio no son 36 preguntas independientes. Solo existen tres tareas de referencia, y las cuatro rotaciones de cada una comparten documentos. En un conjunto mayor, si calculas intervalos de incertidumbre, conserva la unidad de pregunta al remuestrear las observaciones agrupadas. Tampoco sería suficiente una diferencia pequeña obtenida con un único conjunto fijo de casos.

Añade una condición de control donde el modelo reciba únicamente el manual correcto y otra donde no exista una evidencia suficiente. En el primer caso compruebas si sabe extraer el dato cuando no tiene distractores; en el segundo, si se abstiene razonablemente. El código inventado reduce la posibilidad de que una respuesta sea acertada por conocimiento previo, pero en documentos reales debes prestar atención a esa posibilidad.

Para preguntas abiertas, además de comparar una respuesta de referencia, verifica de forma independiente que la fuente sustenta lo dicho. La [guía sobre cómo validar citas y procedencia en RAG](https://blog.osmanjimenez.dev/posts/rag-validar-citas-procedencia/) profundiza en esa distinción.

## Qué cambios probar antes de aumentar la ventana de contexto

La primera intervención puede ser no añadir nada: fija a los documentos y compara el orden original del buscador con el orden inverso, una mezcla aleatoria reproducible y un orden que ubique pasajes de alta relevancia cerca de los extremos. Mantén fija la colección. Así sabrás si procede modificar el ensamblador sin tocar la recuperación.

Un *reranker* plantea una cuestión diferente. Reevalúa la relación entre la pregunta y los candidatos recuperados, por ejemplo con un modelo especializado que recibe ambos textos. Puede permitir seleccionar menos fragmentos con mayor pertinencia aparente a cambio de una inferencia adicional. Si su puntuación premia similitud superficial, puede elevar precisamente los distractores que quieres eliminar. Verifica cobertura de evidencia y calidad de generación tras aplicar el corte.

El tamaño de los fragmentos también merece una prueba propia. Dividir por bloques demasiado cortos puede separar un valor de su unidad, una condición de su excepción o una conclusión de su encabezado. Los fragmentos de tamaño mayor preservan más contexto local, pero también arrastran texto irrelevante. Una alternativa intermedia es recuperar una sección breve y expandirla a su encabezado y pasajes vecinos solo cuando sean necesarios. Si cambias el corte, revisa las etiquetas de evidencia: un documento pertinente puede transformarse en varios fragmentos que por separado no bastan.

| Estrategia | Qué mejora podría aportar | Qué debe medirse |
|---|---|---|
| Concatenar más resultados | Mayor acceso a posibles evidencias | Tokens, distractores y respuesta fundamentada |
| Reordenar los mismos resultados | Aprovechar preferencias posicionales del modelo | Calidad por posición y consulta |
| Reranking y corte | Reducir candidatos irrelevantes | Evidencia descartada, latencia y acierto |
| Fragmentación estructurada | Conservar unidad semántica y relación con encabezados | Suficiencia conjunta, duplicados y tamaño |
| Extraer evidencia antes de responder | Limitar el texto que entra en la etapa de razonamiento | Fidelidad de extracción y coste de otra fase |

No cambies todas estas variables a la vez. Puedes comenzar con un presupuesto fijo de contexto, experimentar con el orden, conservar el mejor candidato y evaluar después la selección de fragmentos. La comparación entre RAG y un documento completo requiere además controlar cuánta información se entrega y de qué forma se localiza: no es una competición entre dos números de tokens.

Cuando una pregunta requiere combinar hechos distribuidos entre distintos documentos, verifica que la estrategia no preserve la primera evidencia y descarte la segunda. Un diseño que funciona para localizar un código único puede fracasar cuando necesita seguir una excepción, encontrar una fecha de vigencia y resolver una relación entre fuentes.

## La decisión que debe justificar el informe

Una ventana más amplia permite enviar más material, pero no demuestra por sí misma que el modelo aproveche mejor cada pasaje. Antes de elegir un tamaño de fragmento o un modelo por su longitud nominal, inspecciona los documentos efectivamente enviados, comprueba el comportamiento al permutar la evidencia y compara los resultados con el flujo de recuperación real.

El objetivo no es conseguir una curva en U para confirmar una hipótesis previa. Es descubrir en qué condiciones una pregunta que ya tiene la evidencia disponible sigue fallando, y elegir el cambio más pequeño que reduzca ese error sin perder cobertura. Conserva las variantes, la versión y configuración del modelo, las referencias y los costes de ejecución para poder repetir el experimento cuando cambie la aplicación.
