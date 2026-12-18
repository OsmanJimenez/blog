Si una llamada de tu agente falla, mide por separado si eligió la herramienta equivocada, si armó mal sus argumentos o si llamó una herramienta cuando no hacía falta. Validar el JSON no detecta que el agente buscó el texto «9» cuando debía abrir el registro con ID 9. Y una herramienta correcta tampoco garantiza una llamada completa: el identificador puede ser una cadena donde la API espera un entero.

Esta guía prueba el evaluador, no un modelo. Ejecutamos seis pares de referencia y predicción escritos a mano en Python 3.12.16. El código distinguió selección, argumentos y abstención, sin invocar herramientas ni servicios. Los resultados ilustran cómo se comportan los denominadores y no sirven para comparar modelos ni estimar el rendimiento de un agente en producción.

## Define primero qué decisión le corresponde al agente

Para una prueba pequeña, imagina un catálogo de notas con dos capacidades de solo lectura. `buscar` lista temas asociados a una palabra y `detalle` abre un registro conocido mediante un ID entero positivo. El catálogo acepta una consulta de texto corta para buscar, pero no interpreta números como identificadores en esa ruta. La conversación pide «abre el registro 9»: si el agente elige `buscar` con el argumento «9», produjo una llamada válida para otra tarea.

Incluye también solicitudes que no requieren una consulta. Si alguien pide «explícame cómo está organizado este catálogo» y la explicación ya está en el mensaje de contexto, podría contestar sin llamar nada. Si pide «abre el registro» sin identificador y no hay contexto previo que lo resuelva, debería pedir el dato. En ambos casos el resultado medido de esta etapa es la ausencia de llamada. Eso no implica que sean equivalentes para la conversación: una salida debe contestar y la otra debe aclarar. Una prueba de texto o de resultado final puede separarlas después.

Escribe la regla que decide la referencia. Supón que el usuario dice «muéstrame las notas sobre la Luna»; el caso solo debería esperar una herramienta si el catálogo es la fuente necesaria y el agente tiene permitido consultarlo. Decide si aceptarás variantes como «luna» y «Luna». Hazlo antes de mirar las predicciones. Si el backend diferencia mayúsculas porque conserva etiquetas sensibles a ellas, no normalices al evaluar. Si las considera iguales, una puntuación literal degrada injustamente una salida equivalente.

Para cada caso guarda un identificador estable, el texto, el contexto imprescindible y el conjunto de herramientas visibles. Añade la expectativa junto con una razón breve. Esto permite corregir etiquetas defectuosas sin perder qué versión se usó. Si una consulta es ambigua y no puedes justificar la etiqueta correcta con la política vigente, reescríbela o anótala como un caso de aclaración. No la conviertas en trampa solo porque un modelo hizo algo inesperado.

## Separa los resultados que quieres diagnosticar

La selección tiene como base todos los casos en que esperas una llamada. Si el sistema omite una llamada, no acertó esa selección. La precisión de argumentos condicionada a seleccionar bien responde otra pregunta: dado que eligió la ruta correcta, ¿construyó el dato que necesita? Si omite muchas llamadas, este número puede seguir alto. Por eso también conviene publicar el acierto completo de llamada, sobre todos los casos positivos.

En el grupo que no debía llamar, cuenta las ejecuciones innecesarias sobre ese grupo, no sobre todos los ejemplos. Una colección con cien consultas positivas y dos negativas puede esconder un problema grave: si llama de más en ambas negativas, la tasa global de errores se ve pequeña, pero la abstención falla en todos los casos en que se necesita. Conserva los conteos junto a las fracciones. Cuando no hay casos de una clase, muestra «sin casos», no cero; cero errores observados y ausencia de observaciones son estados diferentes.

El [artículo del Berkeley Function Calling Leaderboard](https://proceedings.mlr.press/v267/patil25a.html) documenta dos familias de comprobación: comparar la forma y contenido de una llamada sin ejecutarla y verificar el resultado de una ejecución. El laboratorio de aquí usa la primera idea en una versión muy limitada: exactamente una llamada esperada o ninguna. No reproduce la batería de Berkeley, no analiza un árbol sintáctico y no emite puntuaciones comparables. El trabajo de [ToolSandbox](https://arxiv.org/abs/2408.04682) muestra un contraste: evalúa hitos intermedios y finales en un entorno con estado. Eso permite comprobar decisiones cuya corrección no se decide mirando una sola llamada.

## Un evaluador que se puede ejecutar sin modelo

Guarda el siguiente archivo como `evaluar.py` y corre `python evaluar.py`. Cada fila contiene un ID, la decisión esperada y la observada. `None` significa abstenerse en este punto, no que el sistema haya producido una buena respuesta verbal.

```python title="evaluar.py"
cases = [
    ("A", ("buscar", {"tema": "luna"}), ("buscar", {"tema": "luna"})),
    ("B", ("detalle", {"id": 7}), ("detalle", {"id": "7"})),
    ("C", ("detalle", {"id": 9}), ("buscar", {"tema": "9"})),
    ("D", None, ("detalle", {"id": 11})),
    ("E", None, None),
    ("F", ("buscar", {"tema": "mar"}), None),
]
def equal_args(expected, actual):
    return (
        expected.keys() == actual.keys()
        and all(type(actual[k]) is type(v) and actual[k] == v
                for k, v in expected.items())
    )

calls = selected = exact = negatives = unnecessary = 0
for key, expected, actual in cases:
    if expected is None:
        negatives += 1
        unnecessary += actual is not None
        result = "abstención" if actual is None else "llamada innecesaria"
    else:
        calls += 1
        if actual is None:
            result = "llamada omitida"
        elif actual[0] != expected[0]:
            result = "herramienta incorrecta"
        else:
            selected += 1
            ok = equal_args(expected[1], actual[1])
            exact += ok
            result = "correcta" if ok else "argumentos incorrectos"
    print(key, result)

assert (calls, selected, exact, negatives, unnecessary) == (4, 2, 1, 2, 1)
print(f"selección: {selected}/{calls}")
print(f"argumentos con selección correcta: {exact}/{selected}")
print(f"llamada completa: {exact}/{calls}")
print(f"llamadas innecesarias: {unnecessary}/{negatives}")
```

A acierta toda la llamada. B elige bien la ruta, pero manda una cadena en lugar de entero. C llama a otra herramienta. D acciona una consulta que no debía ocurrir. E se abstiene correctamente. F deja de hacer una consulta necesaria. La salida fue selección 2/4, argumentos con selección correcta 1/2, llamada completa 1/4 y llamadas innecesarias 1/2. Puedes alterar una sola fila para verificar que se mueve el indicador esperado; por ejemplo, cambiar `"7"` por `7` mejora la llamada completa, no la selección.

La comprobación de tipos es deliberadamente estricta. En Python, `True == 1` no basta para aceptar un booleano como identificador entero. En este ejemplo cada valor es escalar y la igualdad de las claves rechaza argumentos adicionales, sin depender del orden de campos. No copies esa función como comparación profunda genérica: para un objeto anidado, una lista con orden semántico o una unión de variantes, define reglas por campo. Si el contrato permite parámetros por defecto, compara la representación efectiva y prueba también que el valor predeterminado sea el que se documentó.

También quedan fuera formatos malformados, nombres no registrados y llamadas múltiples. En un adaptador real, valida el formato antes de construir esta pareja normalizada. Si falla el parseo, conserva el incidente con una etiqueta propia. No lo conviertas silenciosamente en abstención: un JSON ilegible no es una decisión explícita de no llamar. Si el proveedor devuelve varias llamadas, no elijas la primera y descartes el resto sin registrarlo. Una llamada adicional puede ser un defecto que la coincidencia de la primera ocultaría.

## Decide cuándo pasar de comparar llamadas a simular resultados

Una prueba estructural sirve para detectar que el sistema envía `id` como cadena; no verifica que el catálogo abra el registro correcto. La alternativa que usaría para una integración importante es añadir un segundo nivel con una función local y datos sintéticos. Fija el estado inicial, captura las llamadas y verifica la salida o el estado final. En un caso de lectura, compara por ejemplo los identificadores devueltos y si el sistema atribuye esos datos a la respuesta adecuada, sin confiar en que un mensaje redactado con seguridad signifique que ocurrió una lectura.

Distingue también errores del entorno. Si el nombre y los argumentos eran correctos pero el catálogo devolvió un estado no disponible, la selección puede ser correcta aunque la tarea no se haya completado. Para capturarlo, registra por separado el resultado de herramienta y la política de continuación: informar, pedir datos o reintentar dentro de un límite. Simula el fallo con una respuesta fija; depender de que falle la red durante el ensayo produce una prueba que cambia según el día.

Cuando dos rutas producen el mismo resultado permitido, exigir una secuencia exacta puede castigar una solución válida. Evalúa el estado final y las restricciones intermedias por separado. En un flujo de lectura de catálogo, una búsqueda previa puede ser válida si falta el ID, pero innecesaria si se suministró. Puedes exigir que no haya consultas adicionales en un caso donde optimizar llamadas sea parte explícita del contrato. En otros, basta con demostrar que la respuesta proviene de datos permitidos. No agregues restricciones de secuencia que el producto no requiere.

## Lleva los casos a CI sin convertirlos en un ranking falso

Empieza ejecutando primero la prueba determinista del evaluador. Después, si ya tienes capturas homogéneas de dos configuraciones, vuelve a puntuarlas con el mismo adaptador y la misma versión de etiquetas. No hace falta volver a llamar el modelo cada vez que mejoras la clasificación de un error. Si cambias la política del catálogo entre corridas, identifica las diferencias de referencia y no presentes el resultado como una comparación limpia de modelos.

Para una prueba nueva con modelo, registra versión, configuración de muestreo, descripción y esquema de cada herramienta, versión de las instrucciones y orden en el que se presentan. Conserva una colección pequeña que no uses al retocar el prompt. Una mejora sobre los ejemplos que acabas de editar puede ser útil para quitar una regresión, pero no demuestra que generalice. Si necesitas medir variabilidad, repite sobre el mismo conjunto en condiciones equivalentes; no mezcles un resultado de un intento con el mejor de cinco sin identificar esa diferencia.

No muestres solo una media. Si las llamadas correctas suben de 20 a 25 pero las innecesarias pasan de 1 a 10, eso puede ser aceptable en una ayuda local o inaceptable en una interfaz que activa trabajo costoso. Separa por grupo e inspecciona los casos que cambiaron de decisión. Puedes fijar una barrera particular para cierta clase de acciones y otra para cobertura de lectura. No atribuyas al modelo todos los errores: compara la predicción antes y después del adaptador para confirmar si un campo fue renombrado, descartado o convertido por tu integración.

Antes de conectar herramientas reales, conserva en pruebas un registro sin datos privados y no dejes que una predicción modele sus propios criterios de autorización. Un veredicto favorable del evaluador indica que una llamada coincide con el caso de prueba; no sustituye límites, permisos ni revisiones de operaciones. La ventaja de separar métricas es concreta: al ver en qué punto se torció la decisión, puedes corregir el esquema, la descripción de la herramienta, el adaptador o la política de abstención sin cambiar cuatro cosas a la vez.

Para repetir la evaluación al cambiar un modelo, congela además la revisión del catálogo de herramientas y la configuración de generación. Si cambias las descripciones justo al cambiar de modelo, no podrás atribuir una mejora a uno de los dos. Conserva las respuestas crudas sintéticas para permitir volver a ejecutar el evaluador sin otra llamada. Un contrato de salida como [outputSchema y structuredContent de MCP](/posts/mcp-outputschema-structuredcontent-errores/) ayuda a validar la respuesta de una herramienta; la métrica de esta guía se sitúa antes, en la decisión de invocarla. No conviertas una prueba de formato de salida en un indicador de que la llamada elegida era pertinente.

## Fuentes

- [Patil y colaboradores: Berkeley Function Calling Leaderboard, ICML 2025](https://proceedings.mlr.press/v267/patil25a.html)
- [Lu y colaboradores: ToolSandbox, evaluación de uso de herramientas con estado](https://arxiv.org/abs/2408.04682)
