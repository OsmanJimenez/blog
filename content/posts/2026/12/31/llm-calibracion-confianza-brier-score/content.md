Si un modelo de lenguaje dice que tiene un 95 % de confianza en su respuesta, ¿deberían acertar aproximadamente 95 de cada 100 respuestas que reciben esa misma puntuación? Esa es una propiedad que se puede comprobar con ejemplos etiquetados. No es una consecuencia automática de que el modelo sepa producir un número, ni de que la respuesta parezca razonable.

La calibración mide la correspondencia entre un pronóstico de probabilidad y la frecuencia con la que ocurre el evento pronosticado. Para evaluar la confianza de un asistente, resulta práctico definir el evento como «la respuesta satisface los criterios de corrección establecidos». El Brier score permite medir errores de pronóstico; un diagrama de fiabilidad muestra en qué niveles se concentran las desviaciones.

En el laboratorio de esta guía se ejecuta Python 3.12.16 sobre dos conjuntos de datos sintéticos separados. Se comprueba cómo puede mejorar el Brier score sin alterar ninguna respuesta generada y por qué una puntuación de calibración aparentemente perfecta no garantiza que la confianza sirva para priorizar casos. Los resultados son demostrativos: no representan a ningún LLM real y no se han utilizado APIs de inferencia.

## Qué significa el número que entrega el modelo

Imagina una aplicación que extrae de una factura un importe total, su moneda y la fecha de emisión. Dos respuestas incluyen exactamente los mismos datos, pero la primera declara una confianza del 60 % y la segunda declara un 95 %. Si los datos son correctos, ambas tienen el mismo resultado en una prueba de extracción. Lo que cambia es el pronóstico acerca de su fiabilidad.

Para evaluar ese pronóstico hace falta definir qué cuenta como éxito. Por ejemplo, el evento puede exigir que los tres campos coincidan con etiquetas verificadas y que el importe conserve su significado decimal. Una respuesta que acierta dos de los tres campos recibe un resultado cero bajo ese contrato, aunque sea parcialmente útil. Si se quiere medir utilidad parcial, necesita un indicador separado.

Hay al menos tres números que a menudo aparecen bajo el nombre de confianza, pero no son intercambiables:

| Señal | Qué representa | Qué falta para tratarla como probabilidad de acierto |
|---|---|---|
| Confianza verbalizada | Un número producido como parte del texto | Contrastar el número con resultados verificados |
| Probabilidad de un token | Probabilidad condicional asignada a una unidad de texto | Relacionar esa distribución con la corrección semántica |
| Frecuencia de acuerdo entre muestras | Cuántas generaciones coinciden bajo una configuración | Comprobar si las coincidencias reflejan respuestas correctas |

Un modelo autoregresivo asigna probabilidades a sucesivos tokens condicionados por la entrada y los anteriores. Aunque sea posible calcular la probabilidad de una secuencia concreta, eso no equivale a la probabilidad de que su afirmación sea cierta. Una respuesta puede escribirse de varias maneras semánticamente equivalentes. Multiplicar las probabilidades de los tokens penaliza además la longitud de la secuencia y no agrega por sí solo esas formulaciones alternativas.

Pedir al modelo una valoración posterior de la respuesta también produce una señal útil para investigar, pero no una certificación independiente. El modelo puede reproducir el mismo error durante su autovaloración. No conviene presentar esa cifra al usuario como una medición de certeza sin conocer cómo se comporta en el dominio de interés.

## Por qué la calibración no es la tasa de aciertos

En clasificación, un modelo puede asignar una probabilidad a cada clase y seleccionar la de mayor puntuación. En generación abierta, la respuesta ya producida puede acompañarse de un segundo instrumento que estima la probabilidad de que pase una prueba. Es importante no confundir estos dos escenarios: en el segundo, cambiar la estimación no modifica la respuesta.

Considera diez resultados y dos sistemas que acertaron en ocho. Si uno asignó 0,8 a todos los casos, su confianza media coincide con la frecuencia de éxito. Si el otro asignó 0,99 a los diez, también acertó ocho veces, pero su pronóstico resultó excesivamente optimista en ese grupo. Ambos tienen la misma tasa de aciertos del 80 %. Sus probabilidades no tienen la misma calidad.

El trabajo [On Calibration of Modern Neural Networks](https://proceedings.mlr.press/v70/guo17a.html), publicado en ICML 2017, estudió la diferencia entre el rendimiento de clasificadores y la calidad de sus estimaciones de confianza. Una de sus contribuciones prácticas fue examinar el ajuste posterior de temperatura para probabilidades de clasificación. El resultado no implica que ese método sea suficiente para cualquier generador de texto.

En modelos de lenguaje, [Language Models (Mostly) Know What They Know](https://arxiv.org/abs/2207.05221) investigó, entre otros enfoques, la estimación de si una respuesta propuesta es verdadera. El estudio [Just Ask for Calibration](https://aclanthology.org/2023.emnlp-main.330/), de EMNLP 2023, encontró que en varios escenarios experimentales las estimaciones verbalizadas podían estar mejor calibradas que determinadas probabilidades condicionales de modelos con ajuste mediante retroalimentación humana. Es evidencia de que la fuente de la puntuación importa, no una garantía de que el porcentaje escrito por cualquier chatbot sea fiable.

En 2024, [Calibrating Large Language Models Using Their Generations Only](https://aclanthology.org/2024.acl-long.824/) planteó otro camino: aprender un predictor auxiliar que utilice el texto sin acceder necesariamente a los parámetros internos o las probabilidades del modelo generador. Esto permite comparar alternativas aun cuando la interfaz de inferencia no expone logits.

## Brier score: cuánto se equivocó el pronóstico

Para cada respuesta necesitamos una probabilidad estimada p entre cero y uno y una etiqueta y que vale uno si la respuesta acierta según el contrato, o cero si falla. En la convención binaria utilizada aquí, el Brier score es el promedio de los cuadrados de las diferencias entre p e y:

```text
BS = suma((p_i - y_i)^2) / n
```

El valor mínimo es cero y un resultado menor es mejor. Una respuesta correcta con confianza 0,9 aporta 0,01 al error medio; una incorrecta con esa misma confianza aporta 0,81. La penalización refleja el coste de pronosticar una alta probabilidad para un éxito que finalmente no ocurre.

Esta formulación tiene una propiedad importante: si la probabilidad subyacente del evento es q, el error cuadrático esperado se minimiza pronosticando q. Se puede ver al escribir su esperanza como q multiplicado por el cuadrado del error cuando el evento ocurre, más uno menos q multiplicado por el cuadrado del error cuando no ocurre. No se pretende acertar cuál será el siguiente resultado individual, sino producir buenos pronósticos repetidamente.

El Brier score resume el rendimiento probabilístico y depende tanto de la calibración como de la capacidad de asignar puntuaciones informativas. Por eso conviene comparar también con un pronóstico constante de la frecuencia de acierto estimada en datos anteriores. Un sistema que no distingue casos fáciles de difíciles podría alcanzar una buena calibración global sin producir una señal útil para priorizar la revisión.

## Diagramas de fiabilidad y el problema de los grupos vacíos

Para construir un diagrama, define intervalos de confianza y reúne en cada uno los casos que reciben una puntuación de ese rango. En el eje horizontal sitúa el promedio de las probabilidades del grupo, y en el vertical, su tasa de aciertos observada. El punto ideal cae sobre la diagonal: un promedio de confianza de 0,7 debería corresponder a una tasa de éxito cercana al 70 % en una muestra suficiente.

Un punto situado debajo de la diagonal indica exceso de confianza: se pronosticaron más aciertos de los que se observaron. Un punto por encima indica un pronóstico conservador respecto del resultado observado.

El ECE, o *Expected Calibration Error*, resume la distancia absoluta entre las coordenadas de cada grupo, ponderándola por su cantidad de casos. Si hay cinco casos en un intervalo y diez en otro, el segundo pesa el doble. Esta métrica depende de cómo elijas los intervalos; dos errores opuestos pueden quedar parcialmente ocultos dentro del mismo grupo. Publica los denominadores y no dibujes como evidencia los intervalos sin observaciones. No obtener puntos para probabilidades menores de 0,5 no significa que el sistema esté calibrado ahí.

## Laboratorio: ajustar confianza en un conjunto y evaluar otro

Los siguientes datos inventados simulan tres niveles de confianza emitidos por un extractor documental. Cada nivel aporta cinco respuestas. El porcentaje de éxito simulado por grupo es 60 %, 60 % y 80 %. Construimos etiquetas e identificadores distintos para calibración y prueba, aunque ambos conjuntos comparten deliberadamente las mismas frecuencias de acierto para ilustrar la mecánica del cálculo.

El ajuste sustituye cada puntuación conocida por su frecuencia de éxito observada en el conjunto de calibración. En producción, un método tan simple necesitaría muchas más etiquetas y reglas explícitas para valores que no aparezcan al ajustar. Aquí no se permite interpolar sobre datos ambiguos: el diccionario solo reconoce las tres puntuaciones del ejemplo.

```python title="calibration.py"
from collections import defaultdict
from math import isclose

def make_rows(prefix, pattern):
    scores = [(.60, 3), (.80, 3), (.95, 4)]
    return [
        (f"{prefix}-{group}-{j}", score, int(j in pattern[:wins]))
        for group, (score, wins) in enumerate(scores)
        for j in range(5)
    ]

cal = make_rows("cal", [0, 1, 2, 3, 4])
test = make_rows("test", [4, 2, 0, 1, 3])
assert not set(r[0] for r in cal) & set(r[0] for r in test)

def brier(rows):
    return sum((p-y)**2 for _, p, y in rows) / len(rows)

def reliability(rows, m=5):
    groups = defaultdict(list)
    for _, p, y in rows:
        if not 0 <= p <= 1 or y not in (0, 1):
            raise ValueError("invalid forecast")
        groups[min(int(m*p), m-1)].append((p, y))
    return [
        (k, len(g),
         sum(p for p, _ in g) / len(g),
         sum(y for _, y in g) / len(g))
        for k, g in sorted(groups.items())
    ]

def ece(rows):
    return sum(
        n / len(rows) * abs(p-rate)
        for _, n, p, rate in reliability(rows)
    )

mapping = {
    p: sum(y for _, s, y in cal if s == p)
       / sum(s == p for _, s, _ in cal)
    for _, p, _ in cal
}
adjusted = [(i, mapping[p], y) for i, p, y in test]
base_rate = sum(y for _, _, y in cal) / len(cal)
constant = [(i, base_rate, y) for i, _, y in test]

for label, rows in [
    ("raw", test), ("calibrated", adjusted), ("constant", constant)
]:
    print(label, f"brier={brier(rows):.6f}",
          f"ece={ece(rows):.6f}",
          f"accuracy={sum(y for _, _, y in rows)/len(rows):.6f}",
          reliability(rows))

assert isclose(brier(test), .23416666666666667)
assert isclose(brier(adjusted), .21333333333333333)
assert isclose(brier(constant), 2/9)
assert isclose(ece(adjusted), 0, abs_tol=1e-12)
assert [y for _, _, y in adjusted] == [y for _, _, y in test]
```

La ejecución pasó las seis aserciones y devolvió estas cifras en los quince casos de prueba:

| Pronóstico | Brier score | ECE | Tasa de aciertos original |
|---|---:|---:|---:|
| Confianza sin ajustar | 0,234167 | 0,116667 | 66,67 % |
| Confianza ajustada | 0,213333 | 0,000000 | 66,67 % |
| Pronóstico constante | 0,222222 | 0,000000 | 66,67 % |

El modelo no se ha vuelto más preciso: no se cambió ninguna etiqueta ni respuesta. Los datos del diagrama con cinco intervalos permiten ver la diferencia que oculta el ECE idéntico de los dos pronósticos finales:

| Pronóstico | Intervalo | Casos | Confianza media | Tasa observada |
|---|---|---:|---:|---:|
| Sin ajustar | [0,6; 0,8) | 5 | 0,600 | 0,600 |
| Sin ajustar | [0,8; 1] | 10 | 0,875 | 0,700 |
| Ajustado | [0,6; 0,8) | 10 | 0,600 | 0,600 |
| Ajustado | [0,8; 1] | 5 | 0,800 | 0,800 |
| Constante | [0,6; 0,8) | 15 | 0,667 | 0,667 |

La confianza ajustada distingue un grupo que acierta más a menudo, mientras que el pronóstico constante no sabe diferenciar casos. Los dos obtuvieron ECE cero porque se diseñaron los datos con esas frecuencias. Esto no permite afirmar que el ajuste funcionaría en una colección futura; demuestra que un índice agregado necesita contexto y métricas complementarias.

## Qué haría falta para calibrar un LLM real

Separa los datos de desarrollo de las etiquetas utilizadas para ajustar el calibrador y de las que utilizas para medir el resultado final. Si una misma factura aparece con cambios de formato en varias particiones, el parecido puede provocar una estimación artificialmente optimista. Divide por documento, plantilla, origen o familia de tareas según el proyecto y conserva agrupadas las variantes dependientes.

Congela también la generación: modelo, versión, instrucciones y reglas de evaluación. Extrae la señal de confianza de todas las respuestas elegibles, incluyendo las incorrectas. Si el proveedor cambia el modelo o el prompt cambia el modo de solicitar el porcentaje, vuelve a comprobar la calibración. No extrapoles cifras de preguntas de cultura general a extracción de facturas o razonamiento sobre contratos.

El ajuste por grupos es una línea base transparente cuando existen pocas puntuaciones discrecionales. Con un dominio continuo puedes comparar regresión logística sobre una puntuación base o un ajuste monótono con suficientes datos. Si tienes logits de una clasificación, el escalado de temperatura divide los logits por un parámetro positivo antes de aplicar softmax, normalmente optimizado con datos de calibración. Preserva el orden de las clases y la clasificación por máximo en una misma observación, pero no convierte por arte de magia la probabilidad de una cadena textual en probabilidad de corrección.

En modelos accesibles únicamente por texto, también se puede aprender un predictor auxiliar y contrastarlo con una solicitud explícita de confianza. Hay un coste adicional de etiquetado, entrenamiento o inferencia y un riesgo de que la señal aprenda características superficiales. No toda aplicación necesita ese componente. Cuando el éxito se verifica de manera determinista, suele ser preferible realizar la comprobación directa antes de estimar con un modelo si probablemente habría pasado.

## De la calibración a una decisión de producto

Una estimación bien calibrada puede ayudar a identificar grupos para revisión, pero no fija por sí misma cuándo automatizar una acción. También necesitas conocer qué consecuencias tiene cada error y cuántos casos puedes dejar pendientes. El análisis de [cobertura y riesgo de abstención](https://blog.osmanjimenez.dev/posts/ia-abstencion-cobertura-riesgo-evaluacion/) desarrolla esa segunda decisión.

Si las etiquetas de referencia provienen de otro LLM, evalúa ese juez contra controles independientes y personas competentes. Una puntuación perfectamente calibrada respecto de las preferencias de un juez puede estar mal calibrada respecto de hechos comprobables. La guía sobre [sesgo de posición al comparar respuestas con un LLM](https://blog.osmanjimenez.dev/posts/llm-juez-sesgo-posicion-respuestas/) muestra por qué incluso un evaluador consistente puede equivocarse.

Al presentar un informe, incluye el evento medido, el origen de la puntuación, las particiones, los tamaños de grupo, la cobertura de puntuaciones válidas, el Brier score, los diagramas y la tasa de aciertos. Si los datos reales dejan de parecerse a los de calibración, trata la confianza como una señal pendiente de validación. El objetivo no es que la interfaz muestre un porcentaje convincente, sino que ese porcentaje tenga un significado observable y verificable.
