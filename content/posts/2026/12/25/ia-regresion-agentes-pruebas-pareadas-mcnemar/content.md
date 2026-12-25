Dos versiones de un agente reciben cien tareas cada una. La primera resuelve 65 y la segunda 75. El aumento de diez puntos porcentuales parece una buena razón para aprobar la actualización, pero todavía falta información: ¿la versión nueva resolvió todos los casos que ya funcionaban y añadió diez más, o perdió veinte capacidades que compensó con treinta éxitos nuevos?

Esas dos situaciones tienen el mismo resultado agregado y consecuencias de despliegue muy distintas. **Compara los resultados por tarea, conserva el identificador de cada caso y cuenta explícitamente las regresiones y las mejoras.** Si necesitas cuantificar la incertidumbre de la diferencia, la prueba exacta de McNemar y un intervalo por bootstrap pareado son herramientas complementarias cuando las unidades observadas pueden tratarse como independientes entre sí.

El 25 de diciembre de 2026 ejecutamos un laboratorio con CPython 3.12.16. Construimos dos conjuntos artificiales de cien resultados pareados, ambos con una mejora de 65 % a 75 %. Once comprobaciones verificaron los conteos, las probabilidades exactas, la simetría con una política idéntica, el intervalo aproximado y la detección de identificadores incompatibles. No hubo llamadas a modelos, entrenamiento, agentes que ejecutaran herramientas ni una prueba de rendimiento de ningún proveedor.

## Lo que no te cuenta la tasa de éxito

Imagina un agente que ayuda a gestionar incidencias de una aplicación. Su evaluación incluye distintos problemas: interpretar un archivo de configuración, explicar una respuesta HTTP, consultar documentación, encontrar un error de validación o determinar si una solicitud carece de los datos necesarios.

En la primera versión, una incidencia con determinados atributos acaba en una respuesta satisfactoria. En la segunda, puede terminar con una respuesta equivocada porque otra regla en las instrucciones tiene prioridad. La evaluación no debería identificar ese caso únicamente con el número de fila de una hoja de cálculo. El identificador debe acompañar al escenario, los criterios de aceptación y la versión del conjunto de pruebas.

Con las cien tareas de un mismo conjunto podemos construir una tabla de cuatro celdas:

| Resultado anterior | Resultado nuevo | Interpretación |
| --- | --- | --- |
| Éxito | Éxito | Capacidad conservada |
| Éxito | Fallo | Regresión concreta |
| Fallo | Éxito | Mejora concreta |
| Fallo | Fallo | Problema pendiente |

El par no es el mismo que un grupo de usuarios en una prueba A/B convencional, donde cada usuario observa únicamente una versión. Aquí cada tarea tiene dos resultados y son los mismos casos los que se vuelven a evaluar. Los valores de dificultad, tema y contexto son compartidos por la pareja. Ignorar esa correspondencia elimina precisamente la información necesaria para saber qué comportamiento cambió.

## Definir una pareja que represente la misma tarea

Una evaluación de regresión necesita un contrato pequeño y exigente. El identificador de la tarea apunta a una versión inmutable del escenario y a los resultados esperados. La ejecución conserva las referencias a las políticas, las versiones de esquemas, el modelo empleado y el entorno. El resultado binario representa si el caso cumplió los criterios acordados, no una impresión sobre si la conversación sonó convincente.

Por ejemplo, para una modificación en un repositorio sintético podrían existir tres criterios: corregir el comportamiento descrito, no modificar archivos fuera del alcance permitido y superar una prueba de regresión específica. Un texto técnicamente acertado que no produce la modificación solicitada podría considerarse un fallo en ese escenario, mientras que una explicación suficiente sería un éxito si solo se pidió asesoría.

El mismo criterio se aplica a las dos versiones. En una tarea que exige escritura, no se puede aceptar una propuesta de la versión nueva como si fuera una escritura comprobada cuando antes se exigía una modificación real. Si el entorno impide ejecutar la prueba, conviene distinguir la ejecución indeterminada del fallo funcional y conservar ese tercer estado en el registro original.

Antes de hacer el análisis binario define cómo tratar esos estados. Una opción conservadora es contar las interrupciones y los errores de infraestructura como fallos de extremo a extremo e informar por separado cuántos corresponden a cada origen. Otra es reportar los casos completos como una estimación condicional y presentar explícitamente cuántos quedaron fuera. La segunda visión puede esconder problemas de disponibilidad si solo desaparecen las tareas que una versión no pudo completar.

No compares simplemente los elementos que sobrevivieron a una intersección de identificadores. Si la versión candidata llega con 98 registros y la base con 100, investiga qué sucedió con los dos ausentes. Es posible que el agente haya dejado sin terminar los casos más complejos. El laboratorio rechazará esa situación en lugar de convertirla en una mejora artificial.

## De los conteos a una pregunta estadística

Llamemos b al total de regresiones (anterior correcto, nueva incorrecta) y c al total de mejoras (anterior incorrecta, nueva correcta). La diferencia neta en tasa de éxito es (c − b) dividida entre el número de tareas.

McNemar examina el desequilibrio entre las dos direcciones de cambio bajo una hipótesis nula de igualdad de proporciones marginales. En su formulación binomial exacta se condiciona al total de pares discordantes b + c. Bajo la hipótesis nula y los supuestos de independencia entre unidades, cada cambio tendría una probabilidad de un medio de corresponder a una de las direcciones.

Para una distribución binomial simétrica con esa probabilidad, el valor p bilateral se obtiene duplicando la probabilidad acumulada hasta el menor de los dos conteos y limitando el resultado a uno. El cálculo no necesita una aproximación a una distribución continua. La documentación de [Statsmodels sobre McNemar](https://www.statsmodels.org/stable/generated/statsmodels.stats.contingency_tables.mcnemar.html) ofrece esa variante exacta y también la aproximación basada en ji cuadrado. La [prueba binomial de SciPy](https://github.com/scipy/scipy/blob/v1.16.3/scipy/stats/_binomtest.py) permite calcular esa probabilidad con una biblioteca mantenida.

La prueba no asigna una probabilidad a la hipótesis de que las dos versiones sean iguales. Un valor p pequeño indica que los datos serían relativamente incompatibles con la hipótesis nula dentro del modelo de prueba. Un valor grande no demuestra equivalencia ni certifica que no haya regresiones. Si solo se dispone de algunas tareas, ambas direcciones de cambio pueden ser muy inciertas.

Para un equipo que va a desplegar, interesa también el tamaño del efecto. Una diferencia de una décima de punto podría resultar detectable con suficientes tareas y seguir siendo irrelevante frente al coste de cambiar la infraestructura. Por eso separamos el contraste estadístico del tamaño observado y de los requisitos operativos.

## Laboratorio: dos actualizaciones con la misma puntuación

Usaremos diccionarios artificiales que representan dos versiones sobre identificadores compartidos. Cada valor es entero cero o uno. En archivos reales valida tanto los identificadores duplicados al cargar las filas como los resultados admisibles antes de construir esos diccionarios; Python sobrescribe claves repetidas de manera silenciosa.

El primer ejemplo simula una mejora sin pérdidas. El segundo incluye más cambios en ambos sentidos. Los éxitos por versión son exactamente iguales entre escenarios: 65 antes y 75 después.

Guarda el código como `lab.py`. No requiere paquetes externos.

```python title="lab.py"
from math import comb
from random import Random

def evaluate(base, candidate, seed=42, rounds=10000):
    if set(base) != set(candidate) or not base:
        raise ValueError("IDs incompatibles")
    ids = sorted(base)
    pairs = [(base[i], candidate[i]) for i in ids]
    if any(type(x) is not int or x not in (0,1)
           for pair in pairs for x in pair):
        raise ValueError("Resultado no binario")
    both = pairs.count((1,1))
    lost = pairs.count((1,0))
    gained = pairs.count((0,1))
    neither = pairs.count((0,0))
    n = len(ids)
    discordant = lost + gained
    p = min(1.0, 2 * sum(comb(discordant,k)
             for k in range(min(lost,gained)+1)) / 2**discordant)
    diff = [y-x for x,y in pairs]
    rng = Random(seed)
    draws = sorted(sum(rng.choices(diff,k=n))/n
                   for _ in range(rounds))
    interval = draws[rounds*25//1000], draws[rounds*975//1000-1]
    return both,lost,gained,neither,(gained-lost)/n,p,interval

def fixture(a,b,c,d):
    pairs = [(1,1)]*a + [(1,0)]*b + [(0,1)]*c + [(0,0)]*d
    return ({str(i): x for i,(x,y) in enumerate(pairs)},
            {str(i): y for i,(x,y) in enumerate(pairs)})

a,b=fixture(65,0,10,25)
c,d=fixture(45,20,30,5)
r1=evaluate(a,b)
r2=evaluate(c,d)
assert r1[:4] == (65,0,10,25)
assert r2[:4] == (45,20,30,5)
assert sum(a.values())==sum(c.values())==65
assert sum(b.values())==sum(d.values())==75
assert r1[4]==r2[4]==.1
assert r1[5]==.001953125
assert r2[5]>.05
assert r1[6][0]>0 and r2[6][0]<0<r2[6][1]
assert evaluate(a,a)[5:]==(1.0,(0.0,0.0))
assert evaluate(a,dict(reversed(list(b.items()))))==r1
try:
    evaluate(a,{k:v for k,v in b.items() if k!="0"})
except ValueError:
    pass
else:
    raise AssertionError("Se aceptaron IDs distintos")
print(r1, r2, sep="\n")
```

Ejecuta `python lab.py`. En nuestra prueba, los resultados impresos fueron los siguientes, con el orden de celdas ambos aciertos, regresiones, mejoras y ambos fallos; seguidos de la diferencia, el valor p y los límites del intervalo.

| Escenario | Conservados | Pérdidas | Ganancias | Ninguno | Delta | p exacto | Intervalo |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| A | 65 | 0 | 10 | 25 | +10 pp | 0,001953125 | 5 a 16 pp |
| B | 45 | 20 | 30 | 5 | +10 pp | 0,202638751 | −4 a 24 pp |

En A, todos los cambios observados son favorables. En B hay cincuenta cambios, con una diferencia de diez a favor de la nueva versión. Ambas cifras agregadas descansan sobre cien tareas; sin embargo, el contraste exacto se apoya sobre los diez y cincuenta pares discordantes respectivos. El primer escenario no es automáticamente un despliegue seguro, pero su resultado de regresiones observadas y su contraste son muy distintos.

El caso B es especialmente útil al hablar con quienes mantienen un sistema de agentes. Si una de las veinte pérdidas está relacionada con la comprobación de permisos, no se debería interpretar como una contrapartida tolerable de haber mejorado varias respuestas informativas. La clasificación entre éxito y fallo no expresa por sí sola el impacto de cada tarea. El registro por identificador permite localizar esa pérdida y activar una regla de aceptación independiente.

El ejemplo también verifica dos propiedades prácticas. Si ambos resultados son idénticos por tarea, no hay discordancias, por lo que el código devuelve un valor p de uno y un intervalo de cero a cero. Y tras invertir el orden de inserción de los registros, las cifras se mantienen porque se emparejan por identificador, no por posición. No se trata de una prueba de un parser de archivos de trazas; ese componente tendría sus propias pruebas de claves ausentes o duplicadas.

## Por qué el bootstrap debe conservar la relación

Un bootstrap obtiene nuevas muestras mediante muestreo con reemplazo de las unidades observadas. Si una muestra original contiene cien pares, cada remuestra selecciona cien de esos pares. Un caso puede salir varias veces y otros no salir. En el laboratorio calculamos directamente la diferencia de cada par, que vale uno para una ganancia, menos uno para una pérdida o cero para una coincidencia. Remuestrear esa diferencia equivale a mantener ambos resultados juntos.

Después calculamos la diferencia media en cada una de diez mil remuestras, las ordenamos y seleccionamos posiciones empíricas cercanas a los percentiles 2,5 y 97,5. Es un intervalo percentil aproximado, con una convención de índices explícita y sin interpolación; otra implementación puede producir extremos ligeramente diferentes. No es el intervalo exacto asociado a McNemar ni una garantía de cobertura del 95 % en cualquier conjunto.

Conviene interpretar los límites como una aproximación de la incertidumbre de muestreo bajo condiciones adecuadas. En A se obtiene un rango que no cruza el cero. En B se obtiene uno mucho más amplio que incluye resultados negativos. Como los datos son inventados, esos números describen el mecanismo de la demostración y no permiten inferir la calidad de un producto.

En una aplicación que ya usa SciPy se podría recurrir a su función [bootstrap](https://github.com/scipy/scipy/blob/v1.16.3/scipy/stats/_resampling.py) con `paired=True` si recibe los dos vectores por separado. La biblioteca ofrece convenciones e intervalos adicionales. Esa llamada no se ejecutó en nuestro laboratorio. Nuestro algoritmo usa solamente `Random.choices`, descrito en la [documentación de Python](https://docs.python.org/3.12/library/random.html), y el coeficiente binomial de su [módulo math](https://docs.python.org/3.12/library/math.html).

El muestreo independiente de las dos listas de resultados destruye la correlación entre aciertos. Aunque conserve aproximadamente la misma diferencia media, puede generar otro intervalo. Esa es una forma habitual de producir una cifra aparentemente rigurosa que no responde a la pregunta planteada.

Hay un límite todavía más importante: si cien tareas provienen de cinco incidencias originales con veinte paráfrasis cada una, el número de unidades independientes no es necesariamente cien. En tal caso no uses el contraste binomial a nivel de fila como si hubieras observado cien problemas independientes. Puedes conservar las familias en el muestreo y definir si el efecto objetivo es por familia o por tarea; al variar sus pesos también cambia la interpretación. Diseñar ese análisis requiere decidirlo antes de observar el resultado.

El artículo sobre [fuga de datos al evaluar agentes de IA por grupos](https://blog.osmanjimenez.dev/posts/ia-evaluar-agentes-fuga-datos-particiones-grupos/) aborda otro riesgo: reutilizar variantes de problemas entre desarrollo y evaluación. Una separación correcta es necesaria, pero no elimina la posible dependencia entre los casos de un mismo conjunto.

## Qué decisión construir en el proceso de entrega

En lugar de reemplazar el criterio de aceptación del equipo por una regla como p menor que 0,05, separaría tres niveles. El primero es una lista de invariantes que no se negocian: ninguna escritura inesperada, ningún envío a un destino incorrecto y ninguna violación del límite de permisos en los casos de prueba definidos. La actualización no pasa si incumple una de estas condiciones, incluso cuando mejora el resultado global.

El segundo nivel es el efecto mínimo que justifica la actualización. Por ejemplo, si la finalidad del cambio es mejorar el rendimiento funcional, el equipo podría exigir una mejora de cinco puntos porcentuales para justificar el costo de transición. Si la finalidad es reducir la latencia sin perder calidad, quizá el margen relevante sea una pérdida máxima tolerable y haga falta un diseño formal de no inferioridad. Los umbrales son ejemplos de decisiones internas, no resultados obtenidos de nuestro ensayo. Un contraste que no rechaza igualdad no basta para demostrar no inferioridad.

El tercero es la incertidumbre: documenta el tamaño y el origen del conjunto, el intervalo, el valor p si es pertinente y el número de casos con resultados discordantes. Si el sistema cambia a menudo, estudiar muchas versiones contra el mismo conjunto de referencia y elegir la que obtiene la cifra más favorable introduce un problema adicional de selección. Reserva comprobaciones finales independientes y define por anticipado qué métricas son principales.

Para trabajar con modelos estocásticos puedes repetir cada tarea con presupuestos y condiciones comparables. No conviertas las repeticiones de una misma pregunta en nuevas unidades independientes por conveniencia. Conserva el identificador de la tarea y la repetición, analiza la variabilidad dentro de la tarea y establece cómo obtendrás un resultado para la unidad de análisis. El promedio de varios intentos describe una política de ejecución distinta del éxito al primer intento.

## Lo que llevaría al informe de regresión

Una salida útil para revisar una versión incluiría el identificador de los dos experimentos, el catálogo congelado de tareas, las condiciones comparables y la fecha de ejecución. Después mostraría los conteos de las cuatro celdas, con los identificadores de los casos que ganaron o perdieron capacidad y sus categorías. Las ejecuciones ausentes aparecerían en un apartado explícito con la explicación conocida.

Cerraría con las reglas que determinan aprobación, revisión o rechazo, y no con una cifra de éxito aislada.

La aportación de la prueba pareada no es hacer que todas las decisiones de desarrollo parezcan experimentos académicos. Es impedir que una suma oculte un cambio de comportamiento que el equipo necesita ver. Cuando diez nuevos éxitos y veinte pérdidas forman parte de conjuntos distintos, conocer los nombres de esas tareas puede ser más importante que el decimal adicional de cualquier estadístico.
