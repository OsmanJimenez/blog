Una respuesta de un sistema RAG puede citar un documento real y aun así afirmar algo que ese documento no dice. Antes de evaluar el significado de la respuesta, conviene resolver un problema más pequeño, determinista: ¿la cita corresponde a un documento, una revisión y un fragmento que el sistema realmente puso a disposición de la generación? Si se presenta como cita textual, ¿puede encontrarse sin reconstruir sus palabras?

En este artículo se construye un validador reproducible de procedencia y literalidad. Nueve casos sintéticos ejecutados con Python 3.12.16 distinguen entre una cita correcta, otra con representación Unicode equivalente, una fuente inventada, una revisión sustituida, un documento no recuperado y varias alteraciones del texto. También hay un caso deliberado que supera este control aunque no respalda la conclusión. Ese fallo no es accidental: marca el límite de lo que se puede comprobar sin interpretar el lenguaje.

## Cuatro preguntas para diagnosticar el fallo correcto

Imagina un asistente que responde preguntas sobre el funcionamiento de una biblioteca comunitaria a partir de sus manuales. Tiene varias revisiones del reglamento y un glosario. Una pregunta concreta pide saber cuándo cierra una inscripción. El buscador devuelve un documento que contiene el día de cierre y el modelo compone una frase acompañada de una referencia.

La calidad de esa referencia no se deduce del número de enlaces mostrados. Una aplicación puede devolver el día correcto por casualidad, pero citar otra revisión. También puede devolver exactamente el texto de la última revisión y concluir que cualquier usuario tiene asegurada una plaza cuando el documento afirma lo contrario. Estas dos situaciones exigen correcciones distintas.

| Control | Pregunta | Error que puede detectar |
| --- | --- | --- |
| Recuperación | ¿Apareció la evidencia necesaria entre los fragmentos seleccionados? | Falta del documento relevante |
| Procedencia | ¿El identificador y la revisión pertenecen al conjunto autorizado para esta respuesta? | Referencia inventada o a un documento fuera del contexto |
| Literalidad | ¿Las palabras atribuidas son una secuencia contigua del texto citado, según la política de normalización? | Frase modificada o creada uniendo fragmentos |
| Respaldo | ¿La evidencia sostiene la afirmación completa, incluidas sus condiciones? | Cita verdadera con interpretación falsa |

El primer control ya es tema de nuestra [guía de evaluación de la recuperación](/posts/rag-local-evaluar-recall-precision-k/). Allí se analiza cómo medir resultados relevantes entre los primeros candidatos. En esta ocasión se parte de un contexto ya elegido y se evalúa la referencia que llega en la salida. No se modifica el ranking ni se ejecuta un modelo.

La investigación original de Gao y colaboradores sobre [ALCE](https://aclanthology.org/2023.emnlp-main.398/) distingue la evaluación de las citas de otros aspectos de la generación, como la corrección de las respuestas. El control que vamos a programar no implementa ese benchmark. Es un filtro previo, de alcance más reducido y que puede integrarse en un sistema sin depender de un servicio adicional de IA.

## Qué datos conservar cuando se entrega un fragmento

Una cita del tipo «según el manual» no ofrece suficiente información a la aplicación para resolver de forma fiable el documento. El nombre visible puede cambiar, repetirse o representar una familia de versiones. En su lugar, conserva un identificador interno estable, la revisión concreta y un identificador de fragmento que pueda resolverse contra el texto de esa revisión.

El modelo debería recibir referencias opacas que la aplicación pueda comprobar. No necesita adivinar una URL de almacenamiento ni conocer cómo se construye el identificador de un documento. Cuando se presenta el resultado al lector, traduce las referencias validadas a los enlaces que corresponden a ese usuario. La referencia no otorga acceso; la aplicación continúa comprobando permisos al mostrar o abrir la fuente.

Para un extractor de PDF, el identificador de fragmento puede incorporar una página y un desplazamiento dentro del texto extraído. Si se actualiza el extractor, el texto puede cambiar aunque el PDF original permanezca idéntico. Añade al registro la versión de la extracción y conserva el fragmento que vio el modelo, o un mecanismo fiable para reconstruirlo. Un hash de los bytes del PDF ayuda a detectar cambios del archivo, pero no reemplaza la identificación del texto extraído.

Una revisión obsoleta requiere una regla explícita. Si la pregunta se refiere al procedimiento que estaba vigente hace dos años, la versión antigua puede ser la correcta. Si la pregunta es sobre las condiciones actuales, no basta con comprobar que existió aquella versión. El laboratorio adopta la política limitada de permitir únicamente la última revisión de cada documento. Una aplicación histórica tendría que seleccionar la versión aplicable según el propósito de la consulta y su fecha de referencia.

## Laboratorio: solo aceptar una cita cuando pueda resolverse

Para aislar el problema, el ejemplo representa los documentos como un diccionario cuyo índice es la pareja identificador y revisión. El conjunto de recuperación es fijo: se permite la segunda revisión del manual y el glosario. Existe también un acta que contiene la misma frase que el manual, pero no pertenece al contexto. Se asigna de forma intencional una cita a ese documento para comprobar que la coincidencia textual por sí sola no es suficiente.

En una implementación real, el contexto debería estar definido a nivel de fragmento, no solo de documento. En este fixture cada revisión contiene exactamente un fragmento pequeño. No se representan permisos, puntuaciones, índices vectoriales ni consultas reales. La colección se inventó íntegramente para que se pueda copiar el código sin descargar información privada.

```python title="validar_cita.py"
from unicodedata import normalize
from sys import version

def nfc(s):
    return normalize("NFC", s)

docs = {
    ("manual", 1): "La inscripción cierra el lunes.",
    ("manual", 2): "La inscripción cierra el jueves. El cupo no está garantizado.",
    ("acta", 1): "La inscripción cierra el jueves.",
    ("glosario", 1): "El cupo es una plaza disponible.",
}
retrieved = {("manual", 2), ("glosario", 1)}
current = {"manual": 2, "acta": 1, "glosario": 1}

def verify(doc, rev, quote):
    key = (doc, rev)
    if key not in docs:
        return "unknown"
    if current.get(doc) != rev:
        return "stale"
    if key not in retrieved:
        return "not_retrieved"
    if not isinstance(quote, str) or not quote.strip():
        return "empty"
    if nfc(quote) not in nfc(docs[key]):
        return "not_literal"
    return "ok"

cases = [
    ("correct", "manual", 2, "La inscripción cierra el jueves.", "ok"),
    ("nfd", "manual", 2, normalize("NFD", "La inscripción cierra el jueves."), "ok"),
    ("invented", "fantasma", 1, "La inscripción cierra el jueves.", "unknown"),
    ("old", "manual", 1, "La inscripción cierra el lunes.", "stale"),
    ("outside", "acta", 1, "La inscripción cierra el jueves.", "not_retrieved"),
    ("edited", "manual", 2, "El cupo está garantizado.", "not_literal"),
    ("joined", "manual", 2, "jueves. El cupo está", "not_literal"),
    ("empty", "manual", 2, " ", "empty"),
    ("irrelevant", "glosario", 1, "El cupo es una plaza disponible.", "ok"),
]
print(version.split()[0])
for label, doc, rev, q, expected in cases:
    got = verify(doc, rev, q)
    assert got == expected, (label, got)
    print(label, got)
```

Al ejecutar el archivo con `python validar_cita.py`, los nueve controles terminan sin excepción. La salida observada fue la siguiente:

```text
3.12.16
correct ok
nfd ok
invented unknown
old stale
outside not_retrieved
edited not_literal
joined not_literal
empty empty
irrelevant ok
```

Hay seis rechazos estructurales y tres aceptaciones. La última aceptación corresponde a un texto verdadero del glosario que define una palabra, pero que no contiene el cierre de la inscripción. Por tanto, el resultado no permite afirmar que tres respuestas serían correctas ni que se ha detectado un porcentaje determinado de alucinaciones. Solo conocemos el resultado de este control sobre nueve referencias predefinidas.

Las categorías de rechazo se eligen para facilitar el diagnóstico. Si el documento no existe, puede faltar una validación del identificador antes de generar la respuesta. Si existe, pero no estaba en el contexto, el dato indica que se ha cruzado la frontera del conjunto de recuperación. Cuando la cita no se encuentra en el texto, conviene inspeccionar la extracción, la representación de los caracteres y la manera en que se pidió fabricar una referencia. Cada caso lleva al equipo a una parte diferente de la aplicación.

Una frase ensamblada puede parecer perfectamente razonable. En el manual sintético, se cambia la secuencia que sigue al jueves suprimiendo una negación; la frase resultante nunca aparece de forma contigua. Buscar individualmente las palabras habría aceptado elementos presentes en otros lugares, mientras que el control de secuencia exige que las palabras atribuidas sean realmente las que aparecen juntas. El control también evita que una cadena vacía pase por una coincidencia trivial en cualquier texto.

## Qué significa una coincidencia exacta con Unicode

El segundo caso entrega la misma cita que el primero, pero transforma la representación de la letra acentuada. Unicode permite representar ciertos caracteres visualmente equivalentes mediante distintas secuencias de puntos de código. La comparación de cadenas sin tratamiento previo puede considerar distintas las dos secuencias incluso cuando mostrarlas produce una apariencia equivalente.

Aquí se elige NFC en ambas entradas, conforme a las formas de normalización descritas por [Unicode UAX #15](https://www.unicode.org/reports/tr15/). Esto permite comparar equivalencias canónicas. No se eliminan tildes, no se convierte a minúsculas y no se modifica la puntuación. Tampoco se usa NFKC, que añade transformaciones de compatibilidad y por tanto puede cambiar diferencias importantes para una cita técnica.

Un extractor podría entregar una frase partida por un salto de línea intermedio. El laboratorio no acepta automáticamente esa variante. Para admitirla, la aplicación tendría que definir una regla reproducible y explicar qué transformaciones hizo. No conviene eliminar todos los espacios en blanco y signos: en ejemplos de código, números de versión y condiciones negativas, esos cambios pueden alterar el sentido. Distingue la tolerancia de extracción de la tolerancia semántica; no son equivalentes.

Si además de verificar la cita quieres resaltarla dentro del documento fuente, conserva los desplazamientos sobre el texto original o sobre una representación canónica cuya versión quede registrada. En particular, una búsqueda sobre texto NFC puede devolver posiciones diferentes de las del texto sin normalizar. Un desplazamiento en puntos de código tampoco es automáticamente un índice en bytes UTF-8 ni un índice de unidades UTF-16 de una aplicación de navegador. La forma más simple de evitar conversiones ambiguas es crear los índices sobre la representación elegida durante la extracción y conservarla para el resaltado.

El laboratorio no devuelve desplazamientos. Si el texto citado aparece dos veces en el mismo fragmento, devuelve simplemente una aceptación. Cuando la interfaz necesita señalar una aparición concreta, solicita un desplazamiento o un identificador más granular generado por tu aplicación, comprueba el rango y verifica las palabras dentro del intervalo. No elijas silenciosamente la primera aparición si el usuario espera que lo lleves a una sección específica.

## Un validador debe saber cuándo detenerse

Observa la frase del glosario: «El cupo es una plaza disponible». Es una cita literal y su referencia existe en el contexto. Supón que la respuesta que la acompaña es «Toda persona inscrita recibe automáticamente una plaza». No hay respaldo para esa afirmación en la definición citada. La aplicación podría impedir una referencia inventada y todavía entregar una conclusión engañosa.

Para evaluar ese nivel, separa la respuesta en afirmaciones suficientemente concretas: fecha de cierre, condición de elegibilidad y consecuencia de inscribirse, por ejemplo. Asocia cada una con sus evidencias y determina si la fuente la sostiene, la contradice o no permite decidir. Tal clasificación puede proceder de una revisión humana o de un evaluador semántico calibrado con ejemplos anotados. El hecho de utilizar otro modelo para juzgar la respuesta no convierte sus resultados en verdades de referencia; hay que comprobar desacuerdos, errores de negación y sensibilidad a los documentos contradictorios.

Hay afirmaciones que necesitan varias citas juntas. Una fuente puede describir la regla general y otra la excepción aplicable al público de la pregunta. El validador literal comprueba ambas de forma independiente, pero no deduce si la excepción invalida la conclusión. En el diseño del registro de evaluación, conserva la lista de evidencias asociadas a cada afirmación y la justificación de la etiqueta de respaldo. Eso facilita reproducir las decisiones si cambian las reglas o las versiones.

Además, que una cita respalde fielmente una afirmación no prueba que el documento sea verdadero en el mundo. El inventario documental puede estar incompleto, tener errores o haber sido publicado por una fuente sin autoridad. La calidad del corpus y la aplicabilidad de sus documentos son controles distintos. La inspección de la procedencia permite encontrar qué fuente habría que corregir, pero no determina por sí sola cuál es la versión verdadera de un hecho.

## Cómo separar los indicadores que sirven para actuar

En un conjunto de pruebas más amplio, registra al menos el total de citas estructuradas recibidas y cuántas llegan a resolverse con procedencia y literalidad aceptadas. Ese cociente cuantifica el resultado del filtro, no el respaldo de las respuestas. Registra también los motivos de rechazo de forma independiente: en un grupo de cien referencias, saber que fallan veinte sirve menos que saber si el problema dominante es que se inventan identificadores o que se confunden revisiones.

Por separado, mide cuántas afirmaciones verificables de una respuesta disponen de evidencia suficiente. La unidad es la afirmación, no el enlace. Una respuesta con cinco referencias excelentes para una afirmación y cuatro afirmaciones sin respaldo no tiene una cobertura adecuada. Una respuesta sin citas tampoco debería mejorar artificialmente el indicador: define qué preguntas no requieren citar evidencias y en cuáles se espera una abstención explícita por falta de documentos. Nuestra [guía sobre cobertura y riesgo al permitir abstenciones](/posts/ia-abstencion-cobertura-riesgo-evaluacion/) ofrece un marco complementario.

Un pipeline operativo puede hacer la comprobación estructural antes de que se renderice la respuesta. Si una cita falla, no la conviertas en enlace. Puedes pedir que se reformule con las referencias admitidas o devolver la parte que sí se puede comprobar señalando la limitación. No sustituyas automáticamente un identificador por cualquier documento que contenga las palabras: en el ejemplo, el acta y el manual comparten una frase, pero el acta no formaba parte del contexto.

En una segunda etapa puedes revisar la relación entre afirmaciones y fuentes. Cuando esa verificación cuesta más que la comprobación literal, la primera etapa elimina problemas básicos sin gastar recursos en interpretación. Para una herramienta con documentos públicos de bajo impacto puede bastar un conjunto de regresiones y revisión de muestras. En un flujo donde una conclusión desencadena acciones importantes, conviene exigir evidencia suficiente y una revisión proporcional antes de permitirlas.

Si cambias un recuperador, un modelo o un formato de extracción, conserva un conjunto fijo de preguntas, documentos y respuestas esperadas. Ejecuta nuevamente el filtro e identifica qué motivo cambia. Añade luego preguntas nuevas representativas del uso real, sin elegir únicamente casos que el sistema supera. La reproducibilidad exige preservar la versión de los datos y la configuración; una comparación entre variantes que recuperaron documentos distintos puede responder una pregunta diferente de la que pretendías medir.

El objetivo de una cita no es adornar una respuesta con autoridad. Es que una persona pueda llegar a las palabras que respaldan una afirmación, conocer en qué revisión se publicaron y decidir si realmente justifican la conclusión. La procedencia y la literalidad son dos primeras comprobaciones económicas y concretas; la evaluación del respaldo sigue siendo una decisión distinta.
