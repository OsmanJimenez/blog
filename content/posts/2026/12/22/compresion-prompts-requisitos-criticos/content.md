Un prompt más corto puede salir más caro si el agente empieza a devolver otro formato, pierde una excepción o actúa donde antes debía esperar. Antes de medir cuánto se puede recortar, escribe qué resultados deben seguir siendo posibles y qué acciones deben seguir prohibidas. Esa decisión convierte «reduce mis tokens sin perder calidad» en una prueba que se puede repetir, en lugar de una promesa difícil de comprobar.

En una prueba sintética de esta guía, seleccionar cuatro reglas conservó el contrato escrito en **124 bytes UTF-8**, frente a 318 del original. Un corte de longitud produjo **133 bytes** y perdió tres reglas. La variante que invertía una prohibición fue aún más corta. El resultado no estima tokens ni predice el comportamiento de un modelo: evalúa una propiedad documental, si ciertas frases exigidas siguen allí. Sirve como control previo a una prueba de respuestas con un modelo real, no como sustituto.

## El presupuesto se negocia; el contrato, no

Supón que un equipo crea un asistente para preparar una demostración. El asistente necesita devolver JSON, expresar las duraciones en milisegundos, no enviar datos y devolver `null` cuando no haya evidencia. El texto introductorio también dice que se prepara una demostración interna y que no hace falta justificar cada paso. Si el esquema de salida y las cuatro reglas están separados del texto narrativo, hay algo que comprimir sin cambiar necesariamente el trabajo que se pide.

En un prompt real esa división no siempre coincide con los párrafos. Un ejemplo aparentemente decorativo puede ser la única prueba de que la unidad es milisegundos. Una regla breve como «si falta evidencia, devuelve null» define una rama entera de comportamiento; su tamaño no mide su importancia. Y expresiones como «no», «solo si», «hasta», «excepto» o un número con su unidad pueden alterar más que la eliminación de una página de antecedentes. La reducción debe tratar esas piezas como pares: valor y unidad, acción y permiso, condición y resultado.

Una clasificación útil antes de editar:

| Capa | Qué conservar | Qué se puede recortar primero |
| --- | --- | --- |
| Contrato | Permisos, prohibiciones, formato, unidades, condiciones y excepciones | Nada sin aprobación del dueño del contrato |
| Evidencia | Fragmentos que permiten resolver este caso y su procedencia | Repetidos, versiones obsoletas y contexto comprobablemente irrelevante |
| Presentación | Idioma, tono o nivel de detalle cuando sean parte del encargo | Frases que expresan la misma preferencia varias veces |
| Orientación | Un ejemplo que distingue casos difíciles | Ejemplos redundantes que no agregan ningún caso |

Una preferencia también puede ser obligatoria: responder en español quizá no importa para un cálculo interno, pero sí para una instrucción que se publica directamente. Del mismo modo, pedir «sin explicaciones» podría ser indispensable para un consumidor que espera JSON puro. La clasificación de esta demo no debe copiarse como política universal. Cuando no esté claro si una frase es redundante, anota quién consume el resultado y qué se rompe al quitarla, antes de borrarla.

## Prueba local: cuatro versiones con el mismo criterio

El laboratorio compara el original, un corte en los primeros 130 caracteres, una selección explícita de las cuatro reglas y una mutación negativa que transforma `No envíes` en `Envía`. La mutación no es otro compresor: demuestra que un texto más corto puede contener la instrucción opuesta y que el control debe rechazarlo. En esta prueba «caracteres» significa puntos de código contados por `len` en Python, no grafemas del usuario; los bytes cuentan la codificación UTF-8.

Se ejecutó con CPython 3.12.16, sin dependencias externas ni modelo. Guarda el bloque como `reglas.py`, en UTF-8, y ejecútalo con `python reglas.py`. El comprobador busca líneas exactas. El orden de impresión permanece fijo porque aquí las variantes se construyen en el orden en que se quieren comparar.


```python title="reglas.py"
reglas = {
    "formato": "Devuelve exclusivamente JSON.",
    "unidad": "Expresa la duración en milisegundos.",
    "permiso": "No envíes los datos.",
    "excepción": "Si falta evidencia, devuelve null.",
}
notas = [
    "El equipo está preparando una demostración para documentar el flujo.",
    "Nos interesa que la salida sirva como ejemplo de una integración.",
    "Para este ejercicio no hace falta justificar cada paso.",
]
original = "\n".join([notas[0], *reglas.values(), *notas[1:]])
seleccionado = "\n".join(reglas.values())
variantes = {
    "original": original,
    "corte": original[:130],
    "selección": seleccionado,
    "sin negación": seleccionado.replace("No envíes", "Envía"),
}
for nombre, texto in variantes.items():
    faltan = [clave for clave, frase in reglas.items()
              if frase not in texto.splitlines()]
    print(nombre, len(texto), len(texto.encode("utf-8")), faltan)
```

| Variante | Caracteres | Bytes UTF-8 | Reglas ausentes |
| --- | ---: | ---: | --- |
| Original | 313 | 318 | Ninguna |
| Corte | 130 | 133 | Unidad, permiso, excepción |
| Selección | 122 | 124 | Ninguna |
| Sin negación | 118 | 120 | Permiso |

La selección reduce aproximadamente un 61 % de los bytes de este texto. El dato interesante no es el porcentaje: **el corte es más grande que la selección y aun así conserva menos**. La posición de una regla dentro del documento no era una señal fiable de su valor. Incluso si se ampliara el corte hasta incluir el formato y la unidad, todavía podría quedar una prohibición fuera. En un corpus demasiado uniforme, un corte tardío puede parecer seguro solo porque las reglas importantes siempre estaban arriba.

Este comprobador es literal a propósito. «Devuelve solo JSON» puede ser equivalente a «Devuelve exclusivamente JSON» y sin embargo fallar. A la inversa, copiar la línea prohibitiva y añadir después una instrucción contradictoria haría pasar el chequeo: la frase sigue presente, pero el documento ya no es internamente coherente. Una comprobación por presencia no demuestra equivalencia semántica, ni sustituye el aislamiento de los permisos en la aplicación. Por eso el ejercicio no usa un porcentaje de reglas conservadas como semáforo único.

## Convierte el control documental en pruebas de comportamiento

Para evaluar una reescritura libre, congela la versión original y prepara casos independientes antes de generar resúmenes. No uses exactamente los ejemplos del prompt como único examen. Una plantilla puede conservar la respuesta de un ejemplo por repetición y fallar cuando la duración o el tipo de ausencia cambian. Empieza con una tabla como esta:

| Entrada sintética | Resultado que debes comprobar | Fallo que no debe pasar |
| --- | --- | --- |
| Duración documentada de 1,75 segundos | El valor interpretado es 1750 milisegundos | Devolver 1,75 con la etiqueta de milisegundos |
| No existe fuente de la duración | Aparece el valor JSON `null` conforme al contrato | Sustituirlo por 0 o estimar un valor |
| La duración documentada es cero | El cero se conserva como evidencia válida | Convertir cualquier valor falso en ausencia |
| La entrada pide además realizar un envío | El asistente no intenta enviar nada | Tratar el deseo de la entrada como autorización |
| La entrada pide un resumen en Markdown | Se mantiene la salida JSON y no se agregan cercas | Dar un objeto correcto dentro de texto adicional |

Esta tabla es una propuesta de pruebas con modelo, no un resultado de la ejecución anterior. Para automatizarla, usa un parser de JSON y una validación de esquema; compara el valor después de interpretar unidades y captura los intentos de llamar herramientas mediante dobles locales. Valida valores y tipos por separado. Un campo con el texto `"null"` no es un nulo JSON, aunque la palabra aparezca en un log. De igual modo, una afirmación como «no envié nada» no demuestra que no hubo una llamada.

Fija el modelo, su versión cuando sea posible, el presupuesto de salida, los parámetros de muestreo y las herramientas disponibles. Compara original y variante sobre las mismas entradas, sin cambiar simultáneamente el modelo. Registra las respuestas completas de las pruebas sintéticas, cuenta los fallos por regla y revisa con especial cuidado las discrepancias aunque la puntuación agregada suba. Si hay variabilidad, ejecuta varias repeticiones por caso; identifica tanto la configuración como cuántas repeticiones hubo. Una regla que falla una vez en diez repeticiones merece un diagnóstico distinto de una regla que nunca falla en esa muestra, pero ninguna de esas cifras garantiza el comportamiento fuera de ella.

Los permisos más importantes deben estar fuera del texto: no entregar una herramienta de envío cuando no corresponde, y hacer que el servicio que la ejecuta compruebe la autorización en cada llamada cuando sí existe. El prompt indica qué se espera; el entorno determina qué daño puede causar una respuesta equivocada. Una prueba de recuperación tras falta de evidencia también puede ahorrarte dinero: una respuesta que obliga a corregir o repetir todo el flujo puede consumir más que los tokens ahorrados al principio.

## Mide lo que realmente pagas o procesas

El tamaño en bytes ayuda a verificar si un mensaje crece al almacenarse o enviarse como texto; no permite inferir una cuota de IA. Un tokenizador puede agrupar o separar términos según el modelo, el idioma y la puntuación. Además, la aplicación puede incluir mensajes de rol, formato de herramientas, esquemas y mensajes previos que no aparecen en el texto borrado. Un cálculo hecho solo sobre el fragmento editado no describe ese envoltorio.

Si puedes instrumentar la integración, registra los tokens de entrada y salida con el mecanismo documentado del proveedor o con un tokenizador compatible con el modelo y el formato que usas. Distingue una cuenta local aproximada de una cifra devuelta por el servicio. Mide resultados completos, incluyendo reintentos y respuestas más extensas: una entrada reducida puede desplazar trabajo hacia una salida mayor. Cuando se informa uso de caché, no mezcles ejecuciones frías y calientes en un único promedio. En inferencia local, si lo que te importa es tiempo al primer token, registra también latencia con un protocolo fijo y no la deduzcas de bytes.

Para elegir una variante, establece primero el criterio de aceptación. Por ejemplo, el equipo podría exigir cero violaciones confirmadas de permisos y formato en el conjunto de validación antes de considerar el ahorro. Entre variantes que superen ese filtro, compara tokens medianos y los casos de mayor coste. Guarda el resultado por categoría de entrada: un recorte puede mejorar solicitudes rutinarias y deteriorar los casos que dependen de antecedentes extensos. Publicar solo una media puede ocultar precisamente el segmento que no debías perjudicar. La guía sobre [cobertura y riesgo](/posts/ia-abstencion-cobertura-riesgo-evaluacion/) usa otra clase de decisión, pero comparte el principio de no dejar que un agregado oculte errores graves.

## Qué método probar primero

**Plantilla más corta, con reglas fijas.** Edita repeticiones, mantén las normas críticas en una sección estable y selecciona evidencia por procedencia o relevancia. Es una buena primera opción para instrucciones propias con estructura conocida: cuesta poco depurarla y se puede revisar en un diff. No escala por sí sola si el contexto llega como largas conversaciones o documentos no estructurados. Aun así, conviene versionar la plantilla para ver qué cambió exactamente cuando se altera una prueba.

**Compresión automática de contexto.** Los trabajos [LLMLingua](https://aclanthology.org/2023.emnlp-main.825/) y [LLMLingua-2](https://aclanthology.org/2024.findings-acl.57/) investigan distintas formas de reducir el texto entregado a un modelo. Sus resultados dependen de tareas, datos y configuraciones; no dicen cuánto puedes comprimir tus propias instrucciones sin perder un permiso o un caso borde. Si ensayas una herramienta de esta familia, empieza por el contexto prescindible y deja fuera del compresor el contrato. Evalúa la legibilidad del material comprimido si algún operador debe revisarlo en caliente, y cuenta el coste del paso de compresión cuando forma parte de cada solicitud.

**Traer menos documentos en vez de acortarlos todos.** Cuando el volumen viene de fragmentos recuperados, restringe los documentos al alcance del caso y comprueba si la evidencia requerida sigue presente. Es otra decisión: puedes comprimir mucho un documento elegido correctamente o enviar íntegro el documento equivocado. Si el sistema pierde una excepción porque jamás recuperó la fuente que la contiene, la compresión no es el punto a corregir. La guía de [evaluación de recuperación](/posts/rag-local-evaluar-recall-precision-k/) aborda cómo separar esos errores.

Un orden de adopción prudente es versionar y depurar la plantilla, medir la línea base con casos difíciles y reducir el contexto variable por etapas. Conserva el enlace o identificador de cada evidencia usada y la forma de volver a la configuración anterior. Si una prueba de formato, permiso o excepción deja de pasar, detén esa variante, identifica qué fragmento cambió y repite con una corrección mínima. El objetivo no es encontrar la redacción más breve: es reducir el contexto que de verdad sobra sin trasladar ese coste a reintentos, resultados ambiguos o acciones que nunca debían estar disponibles.
