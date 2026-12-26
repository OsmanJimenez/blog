Un agente que gasta menos en cada solicitud puede resultar más costoso por cada defecto que realmente corrige. Si necesita varios intentos y abandona más tareas, esas ejecuciones se pagan aunque no produzcan un cambio utilizable. Para comparar agentes de programación, mide el **coste total de todas las tareas del lote dividido entre el número de tareas aceptadas**, siempre acompañado de la tasa de éxito y del presupuesto disponible.

En esta guía ejecutamos un laboratorio determinista con Python 3.12.16: ocho tareas ficticias, dos estrategias con costes constantes y siete políticas de reintentos. Una estrategia cuesta 2 unidades por intento y otra 5. La segunda termina resolviendo más tareas y consigue un coste por resultado menor que la primera con hasta tres intentos. Una tercera estrategia combina ambas y cambia nuevamente la relación entre gasto y éxito.

No utilizamos modelos reales, código generado por IA, proveedores de inferencia ni tarifas comerciales. Los resultados demuestran propiedades de la contabilidad y de los límites de una política de ejecución. No son un benchmark de agentes ni una predicción del precio de una sesión.

## Decide qué significa terminar una tarea

Antes de medir cuánto cuesta corregir un problema de software, define qué evidencia permite considerarlo resuelto. Una respuesta convincente, un diff extenso o incluso un comando que finaliza correctamente no bastan. En un proyecto de prueba, un criterio de aceptación puede exigir:

- Reproducir el defecto con una prueba que falle en la revisión inicial.
- Ejecutar esa misma prueba sobre la revisión propuesta y obtener el comportamiento esperado.
- Conservar el funcionamiento de las pruebas previas relacionadas.
- Cumplir las restricciones de archivos, dependencias y permisos de la tarea.

Los criterios deben fijarse antes de lanzar un agente. Si durante la comparación descubres que una prueba acepta una solución equivocada, corrige el instrumento y vuelve a medir ambos candidatos. No corrijas solo el resultado favorable. Conserva además los artefactos y resultados del verificador externo: una declaración de éxito del propio agente es una predicción, no una aceptación.

Esta separación es importante en evaluaciones de código. El [harness de SWE-bench](https://www.swebench.com/SWE-bench/guides/evaluation/) aplica parches a repositorios y ejecuta pruebas en contenedores. Su guía distingue instancias resueltas, no resueltas, incompletas y errores de evaluación. Adoptar una idea similar en tu aplicación no implica usar ese benchmark ni considerar que las pruebas de un proyecto cubren todos sus requisitos.

Por ejemplo, una tarea pide corregir un cálculo de inventario en el que las cantidades cero se confunden con valores desconocidos. El agente consigue que pase la prueba nueva cambiando el tratamiento de los nulos, pero rompe una prueba existente de importación. El intento debe contabilizarse como fallido. Si otro intento soluciona ambos casos, recién entonces se atribuye una tarea aceptada al conjunto de intentos. El éxito no suma dos veces por haber obtenido dos parches.

## Las cuatro cifras que usaría para elegir

Sea un lote fijo de T tareas, C el coste acumulado de todas sus ejecuciones, I el número total de intentos realizados y S el número de tareas que cumplen la aceptación al final de la política:

| Indicador | Operación | Pregunta que responde |
| --- | --- | --- |
| Coste por intento | C / I | ¿Cuánto gastamos por ejecución? |
| Coste por tarea asignada | C / T | ¿Qué presupuesto consume la cartera completa? |
| Tasa de éxito | S / T | ¿Qué proporción del trabajo sale aceptada? |
| Coste por tarea aceptada | C / S | ¿Cuánto costó producir cada resultado válido, contando también los fallos? |

En producción habría que distinguir aún más entre un intento y una solicitud: un intento de corrección puede involucrar muchas llamadas al modelo. La primera métrica del cuadro no es un precio por millón de tokens; mide el coste medio de cada intento completo. Tampoco debes tratar el coste por tarea aceptada como una tasa de error. Si S es cero, el cociente no existe. Devuelve un valor no disponible y muestra además el gasto total y las tareas fallidas.

No promedies los costes individuales de las tareas que terminaron bien y llames a ese resultado coste por tarea aceptada. Esa operación sirve para saber cuánto gastaron las ejecuciones exitosas, pero no absorbe el gasto de las tareas abandonadas. En una cartera real, dicho gasto no desaparece del presupuesto.

También evitaría una única nota que mezcle coste, cobertura y demora con pesos improvisados. [AI Agents That Matter](https://arxiv.org/abs/2407.01502), publicado en 2024, propone tratar coste y precisión como objetivos conjuntos de evaluación. Para una decisión de ingeniería, mantener ambos visibles permite establecer restricciones concretas: elige entre las alternativas que respetan un mínimo de calidad y un máximo de gasto.

## Construir un plan con presupuesto por tarea

Imagina dos modos de trabajo, A y B, con costes ficticios respectivos de 2 y 5 unidades por intento. A puede releer una porción breve del contexto, B puede usar una capacidad distinta; el experimento no les atribuye ningún mecanismo real. El límite de 8 unidades se aplica a cada tarea, no a una cuenta compartida.

Las políticas son listas de operaciones en orden. A significa un intento en un modo; AA permite un segundo intento si el primero no se acepta. AAA permite tres. BB intenta B y contempla un segundo B, pero el límite de 8 impide gastar 10 en la misma tarea. AB empieza en A y, si no funciona, escala a B; no vuelve a probar A por defecto.

Lo relevante es comprobar el presupuesto **antes** de cada intento. Si se llega al límite después de empezar la siguiente llamada, ya no se tiene un control duro de gasto. Nuestro laboratorio conoce de antemano el coste exacto; un servicio real necesitaría una reserva máxima conservadora, límites de generación y reconciliación posterior de lo facturado. Si el coste real es desconocido y no puede acotarse, no existe la misma garantía.

Separaremos el motivo de terminación de la última respuesta. La tarea T6 puede empezar con un timeout y, posteriormente, obtener una regresión. Si la política termina sin más intentos, la razón final es agotamiento del plan, pero la traza conserva el timeout. En una implementación real esos fallos requieren decisiones diferentes: ante un máximo de tiempo, revisa el entorno y los efectos de la operación antes de repetir; ante una regresión, examina las pruebas. Los costes se acumulan independientemente de la clasificación.

La guía [sobre reintentos de agentes con efectos duplicados](/posts/evaluar-reintentos-agentes-ia-efectos-duplicados/) profundiza en esa otra dimensión. En esta simulación, los intentos no modifican sistemas externos y no hay efectos ambiguos. El estado no pasa de una tarea a otra.

## Laboratorio reproducible: siete políticas, ocho tareas

El código usa únicamente la biblioteca estándar. Las respuestas están escritas como secuencias fijas de resultados por tarea y modo. No hay números aleatorios ni llamadas de red. Aceptar `ok` representa aprobar un verificador externo, pero aquí ese verificador y todos los resultados se simulan: no se han ejecutado pruebas sobre un proyecto de software real.

Usamos [Fraction de Python](https://docs.python.org/3.12/library/fractions.html) para mantener divisiones exactas durante las comprobaciones; los redondeos decimales del cuadro posterior solo facilitan la lectura. Copia el bloque en `lab.py` y ejecuta `python lab.py`.

```py title="lab.py"
from collections import Counter
from fractions import Fraction

COST = {"A": 2, "B": 5}
TASKS = {
    "T1": {"A": ("ok",), "B": ("tests", "ok")},
    "T2": {"A": ("ok",), "B": ("ok",)},
    "T3": {"A": ("tests", "ok"), "B": ("ok",)},
    "T4": {"A": ("regression", "ok"), "B": ("ok",)},
    "T5": {"A": ("tests", "tests", "ok"), "B": ("ok",)},
    "T6": {"A": ("timeout", "tests", "regression"), "B": ("ok",)},
    "T7": {"A": ("tests", "tests", "tests"), "B": ("ok",)},
    "T8": {"A": ("timeout", "no_patch", "tests"),
           "B": ("regression", "tests")},
}

def evaluate(plan, budget):
    rows = {}
    for task, responses in TASKS.items():
        spent, events = 0, []
        seen = Counter()
        stop = "plan_exhausted"
        for mode in plan:
            units = COST[mode]
            if spent + units > budget:
                stop = "budget"
                break
            outcome = responses[mode][seen[mode]]
            seen[mode] += 1
            spent += units
            events.append((mode, units, outcome))
            if outcome == "ok":
                stop = "accepted"
                break
        rows[task] = (spent, events, stop)
    return rows

def summarize(rows):
    total = sum(row[0] for row in rows.values())
    calls = sum(len(row[1]) for row in rows.values())
    accepted = sum(row[2] == "accepted" for row in rows.values())
    failed_cost = sum(row[0] for row in rows.values()
                      if row[2] != "accepted")
    return (total, calls, accepted, failed_cost,
            Fraction(total, calls) if calls else None,
            Fraction(total, accepted) if accepted else None)

configs = {
    "A": (("A",), 8),
    "AA": (("A", "A"), 8),
    "AAA": (("A", "A", "A"), 8),
    "BB": (("B", "B"), 8),
    "AB": (("A", "B"), 8),
    "AB-6": (("A", "B"), 6),
    "A-0": (("A",), 0),
}

results = {name: evaluate(plan, limit)
           for name, (plan, limit) in configs.items()}
for name, rows in results.items():
    units, calls, accepted, waste, per_call, per_ok = summarize(rows)
    print(name, units, calls, accepted, waste,
          str(per_call), str(per_ok),
          dict(Counter(row[2] for row in rows.values())))

assert summarize(results["A"]) == (16, 8, 2, 12, 2, 8)
assert summarize(results["AA"]) == (28, 14, 4, 16, 2, 7)
assert summarize(results["AAA"]) == (36, 18, 5, 18, 2, Fraction(36, 5))
assert summarize(results["BB"]) == (40, 8, 6, 10, 5, Fraction(20, 3))
assert summarize(results["AB"]) == (46, 14, 7, 7, Fraction(23, 7), Fraction(46, 7))
assert summarize(results["AB-6"]) == (16, 8, 2, 12, 2, 8)
assert summarize(results["A-0"]) == (0, 0, 0, 0, None, None)
assert results["BB"]["T1"][2] == "budget"
assert results["AB-6"]["T6"][2] == "budget"
assert results["AAA"]["T4"][1] == [
    ("A", 2, "regression"), ("A", 2, "ok")]
assert all(len(rows) == len(TASKS) for rows in results.values())
assert all(row[0] <= configs[name][1]
           for name, rows in results.items() for row in rows.values())
assert all(row[2] != "accepted" or row[1][-1][2] == "ok"
           for rows in results.values() for row in rows.values())
assert all("ok" not in [event[2] for event in row[1][:-1]]
           for rows in results.values() for row in rows.values())
print("14 comprobaciones correctas")
```

Cada política parte de las ocho tareas originales y crea una traza nueva. `seen` indica qué respuesta ficticia corresponde al siguiente intento de cada modo dentro de esa tarea. El gasto se incrementa para cualquier respuesta, también si aparece una regresión, un timeout o un intento sin parche. Después de aceptar se detiene el bucle, de manera que una tarea no acumula intentos innecesarios ni puede contabilizarse más de una vez.

No utilices esta tabla de respuestas como plantilla para inventar resultados reales. Sirve para verificar que tu agregación contable detecta casos como el abandono sin éxito, el rechazo por presupuesto, el escalamiento y la aceptación tras varios intentos.

## Resultados ejecutados y cómo leerlos

Estas cifras resultaron de ejecutar el script en CPython 3.12.16, con catorce aserciones aprobadas. La columna de coste fallido incluye exclusivamente el gasto completo de tareas que acabaron sin aceptación; los intentos fallidos de tareas finalmente aceptadas también forman parte del coste total, pero no de dicha columna.

| Política | Gasto total | Intentos | Aceptadas | Coste de tareas fallidas | Coste por aceptación |
| --- | ---: | ---: | ---: | ---: | ---: |
| A | 16 | 8 | 2/8 (25 %) | 12 | 8,00 |
| AA | 28 | 14 | 4/8 (50 %) | 16 | 7,00 |
| AAA | 36 | 18 | 5/8 (62,5 %) | 18 | 7,20 |
| BB | 40 | 8 | 6/8 (75 %) | 10 | 6,67 |
| AB | 46 | 14 | 7/8 (87,5 %) | 7 | 6,57 |
| AB, límite 6 | 16 | 8 | 2/8 (25 %) | 12 | 8,00 |
| A, límite 0 | 0 | 0 | 0/8 (0 %) | 0 | No definido |

El modo A nunca supera las dos unidades por intento. Sin embargo, con tres intentos se han gastado 36 unidades para entregar cinco tareas, frente a 40 unidades y seis tareas con BB. La segunda política tiene mayor gasto total, pero menor coste unitario por resultado. Si se observase únicamente el panel de coste medio por intento, se elegiría A, aunque el objetivo fuera obtener correcciones aceptadas.

La política híbrida AB obtiene siete aceptaciones por 46 unidades. Su coste medio por resultado es aproximadamente 6,57 unidades. En esta tabla, A resuelve T1 y T2 al comienzo; B resuelve T3 a T7 después de que falle A. T8 rechaza ambos intentos. No se utiliza una información privilegiada sobre qué modo resultará ganador para elegir la política en cada caso: siempre es A primero y B después cuando el intento no se acepta.

Hay una sutileza: las políticas AA y AAA son igualmente válidas como formas de ejecutar un experimento. AA tiene menor coste unitario que AAA. El tercer intento añade 8 unidades para conseguir una aceptación adicional: el gasto incremental supera el promedio previo de 7. Si el equipo necesita mayor cobertura, gastar esas 8 unidades puede ser razonable; si la cobertura mínima es del 50 %, no está obligado a ampliarla. Lo mismo ocurre al permitir B después de A: con presupuesto 6 se pierde toda posibilidad de escalamiento, porque 2 + 5 es mayor que 6. En BB, dos tareas terminan por presupuesto y en AB con límite 8 una termina por agotar el plan.

## Qué política elegir según la restricción

Si el negocio fija un máximo de 40 unidades para el lote completo, AB no cabe, aunque tenga el menor coste por aceptación de las políticas ensayadas. BB destina las 40 unidades y resuelve seis. Si además se exige un mínimo del 80 % de aceptación, ninguna de las políticas probadas satisface simultáneamente ambas restricciones. Ese resultado es más útil que proclamar un ganador.

Para decidir cómo modificar el plan, calcula la diferencia de gasto y cobertura entre cada nivel de presupuesto. Es una decisión marginal, no solo una media. El salto de BB a AB cuesta 6 unidades adicionales y obtiene una aceptación neta extra en el conjunto, aunque cambie la identidad de las tareas que llegan al final. El resultado medio no demuestra que la siguiente tarea incremental también costará seis unidades. Solo es una lectura del lote observado.

En un piloto con pocas tareas, yo empezaría con una aceptación mínima acordada y un techo estricto de gasto. Después buscaría políticas no dominadas; una alternativa queda dominada si otra cuesta igual o menos y entrega igual o más resultados, mejorando al menos uno de los objetivos. Cuando cambies el tipo de tareas, calcula nuevamente las alternativas. Una estrategia excelente corrigiendo fallos pequeños quizá no funcione para migraciones grandes o errores de interacción que requieren ejecutar navegadores.

## Llevar el registro a un agente real

El coste exacto de un intento puede contener distintas partidas: inferencia, búsquedas, herramientas de ejecución de código, almacenamiento temporal y tiempo de un entorno de pruebas. Define un perímetro antes de comparar. Si para una variante cobras el tiempo de revisión humana y para otra solo los tokens, las cantidades no representan lo mismo. Mantener por separado el coste computacional y los minutos de revisión es una forma útil de impedir que un ahorro técnico esconda trabajo manual.

Registraría estos grupos de campos como eventos estructurados:

| Evento | Campos mínimos |
| --- | --- |
| Inicio de tarea | identificador opaco, versión de la política, revisión base, límites de gasto y tiempo |
| Inicio de intento | intento, modo, reserva de coste, hora de inicio |
| Consumo observado | operación, identificador de cargo, unidades y categoría, moneda si corresponde |
| Verificación | revisión del artefacto, versión de pruebas, resultado, motivo del rechazo |
| Cierre | total conciliado, duración, aceptación, motivo de parada |

Al guardar los consumos, evita duplicar el mismo cargo en una llamada hija y en el total de su sesión padre. Las [convenciones de telemetría GenAI de OpenTelemetry](https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/README.md) distinguen señales de inferencia y de agente, y advierten sobre sumar contabilizaciones de tokens superpuestas. Para representar dinero, conviene conservar cantidades observadas y su fuente, no estimar el coste comercial multiplicando indiscriminadamente todos los tokens por una única tarifa.

Si la respuesta terminó antes de recibir la información de uso, guarda un estado pendiente de reconciliación. No lo sustituyas por cero. Si hay cargos compartidos de una ejecución por lotes, asigna una regla de reparto explícita y verifica que la suma de cargos atribuidos coincide con el total. Las compras prepagadas o suscripciones pueden necesitar un criterio distinto del gasto incremental. Mantén claras las unidades y los supuestos; si el sistema ejecuta localmente, una unidad abstracta de consumo tampoco equivale por sí sola a dinero ahorrado.

El trabajo [Holistic Agent Leaderboard](https://arxiv.org/abs/2510.11977) publicado en 2025 ilustra el interés por normalizar la ejecución y conservar trazas al evaluar agentes de diferentes configuraciones y tareas. En un proyecto propio, los registros deben ser suficientes para reproducir los costes y comprobar las decisiones, pero no incluir código privado, credenciales o instrucciones sensibles sin necesidad. Los identificadores de correlación permiten diagnosticar un intento sin guardar todo su contenido.

## Cómo comprobar que la mejora sigue siendo real

Este laboratorio no estima distribuciones de éxito. Fija deliberadamente las respuestas de cada intento; un escalamiento real que reutilice cambios anteriores puede producir resultados distintos de una ejecución desde cero. Tampoco prueba paralelismo, consumo de GPU, tiempos, límites de un proveedor o comportamiento de modelos. No sería correcto atribuir sus porcentajes a un agente comercial.

Al evaluar candidatos reales, mantén el mismo conjunto de tareas con sus revisiones base y verificadores, distribuye de forma reproducible las semillas y conserva la versión exacta de cada configuración. Separa el conjunto en el que ajustas la política del que usarás para decidir si funciona. La guía sobre [regresiones de agentes con pruebas pareadas](/posts/ia-regresion-agentes-pruebas-pareadas-mcnemar/) explica cómo aprovechar la comparación por identidad de tarea cuando los porcentajes agregados resultan engañosos.

No descartes un timeout, una tarea sin parche o un error de entorno del denominador por conveniencia. Informa su categoría y, si necesitas estimar el comportamiento sin fallos de infraestructura, presenta esa estimación secundaria con una regla previa de exclusión, además de la tasa operativa completa. En un servicio real, el lector quiere saber cuántos resultados obtendrá de todas las tareas que le encargue, no solo de las que arrancaron sin problemas.

Antes de activar una política revisaría estos invariantes: todos los intentos efectuados tienen un coste conciliado o marcado como desconocido; no se inicia un intento sin reserva; toda aceptación pertenece a una tarea identificable; ninguna tarea se añade al numerador dos veces; el denominador conserva los abandonos y cero aceptaciones produce un coste por éxito no definido. Con esas verificaciones, la conversación cambia de «qué agente consume menos tokens» a «qué trabajo aceptado consigo con mi presupuesto y qué pérdidas debo asumir».
