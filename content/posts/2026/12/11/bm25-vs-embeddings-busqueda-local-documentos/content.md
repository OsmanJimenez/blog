En una carpeta de documentación, buscar `CFG-204` debería llevarte directamente a la ficha del error. Buscar «¿cómo liberar espacio?» debería encontrar la nota sobre borrar archivos temporales, aunque esa nota no use las palabras «liberar espacio». Las dos búsquedas parecen iguales desde la caja de texto, pero piden cosas distintas. La primera requiere conservar un identificador. La segunda requiere reconocer una relación de significado.

Si vas a montar búsqueda local sobre Markdown, manuales o apuntes, empezaría con una base léxica y mediría lo que deja sin responder. Añadiría embeddings solo si recuperan consultas importantes que las palabras, los sinónimos o una mejor segmentación no resuelven bien. La prueba práctica consiste en usar el mismo corpus para ambos caminos, revisar los primeros resultados y mirar qué cuesta mantenerlos actualizados.

## Qué cambia entre buscar palabras y buscar significado

En un índice léxico, una consulta busca términos presentes en documentos. BM25 puntúa las coincidencias teniendo en cuenta cosas como la rareza de un término en la colección, cuántas veces aparece y la longitud del documento. No es un simple recuento: encontrar una vez un término poco común puede ayudar más que repetir muchas veces uno corriente. En [SQLite FTS5](https://sqlite.org/fts5.html), además, puedes dar más peso al título que al cuerpo. La implementación devuelve mejores resultados con cifras más bajas, de modo que en este caso el orden va de menor a mayor.

Un embedding representa un texto como un vector de números. Al comparar el vector de la consulta con los del corpus, puedes recuperar textos con palabras diferentes pero relaciones similares. No debes tratar la similitud como una probabilidad de acierto. Dos secciones sobre sincronización pueden quedar cerca aunque una responda cómo editar sin red y la otra solo explique el reintento. También es fácil que identificadores, nombres de funciones o números de versión pierdan peso frente a las palabras que los rodean. Un modelo multilingüe puede ayudar si la consulta y la documentación están en idiomas distintos, pero esa capacidad hay que comprobarla con las lenguas y la terminología reales de la colección.

Esto tampoco es una elección entre una base de datos y un modelo que responde preguntas. Puedes devolver cinco secciones con enlaces sin generar una sola frase con IA. Si alguien busca el procedimiento de restauración, lo importante es que abra el procedimiento correcto, no que un modelo redacte uno a partir de un contexto quizá incompleto. Si algún día añades generación, evalúala como otro paso; los resultados de recuperación indican si encontró la fuente, no si una respuesta posterior la interpretó bien.

## Un pequeño repositorio que puedes reconstruir

Usaremos seis secciones sintéticas de un manual imaginario. Cada registro lleva un título, un fragmento y una ruta con ancla. Las rutas son las que tendría el manual, no archivos necesarios para correr la prueba. En un repositorio real, el fragmento puede ser una sección Markdown que indexas junto a su encabezado. No indexaría cada línea como documento: «reintenta» o «conserva los cambios» aislados no dicen qué flujo describen. Tampoco usaría todo el manual como un único registro, porque dificulta encontrar el párrafo y puede diluir lo que diferencia a dos secciones vecinas.

Esta base funciona con Python y una compilación de SQLite con FTS5. No instala paquetes, descarga modelos ni escribe en disco. Guarda el bloque como `buscar.py` y ejecuta `python3 buscar.py`. También admite consultas propias entre comillas, por ejemplo `python3 buscar.py "Editar sin conexión"`.

```python
import re
import sqlite3
import sys
import unicodedata

DOCS = [
    ("docs/errors.md#cfg-204", "CFG-204: credencial caducada",
     "Tras renovar el secreto, reinicia el proceso."),
    ("docs/storage.md#cache", "Caché local",
     "Borra archivos temporales de descargas y conserva los proyectos."),
    ("docs/backup.md#restore", "Restaurar una copia",
     "Recupera proyectos desde una copia de seguridad local."),
    ("docs/network.md#retry", "Reintentos de sincronización",
     "Si la conexión se interrumpe, conserva los cambios y reintenta."),
    ("docs/network.md#offline", "Editar sin conexión",
     "Trabaja sin red. Las modificaciones quedan en una cola pendiente."),
    ("docs/index.md#rebuild", "Reconstruir el índice",
     "Vuelve a indexar archivos cuando cambian los títulos."),
]

db = sqlite3.connect(":memory:")
db.execute("""
CREATE VIRTUAL TABLE docs USING fts5(
    path UNINDEXED, title, body,
    tokenize = "unicode61 remove_diacritics 2 tokenchars '-_'"
)
""")
db.executemany("INSERT INTO docs VALUES (?, ?, ?)", DOCS)

def search(query):
    query = unicodedata.normalize("NFC", query)[:200]
    if re.fullmatch(r"[a-zA-Z]{2,8}-[0-9]{2,6}", query.strip()):
        tokens = [query.strip()]
    else:
        tokens = re.findall(r"[^\W_]+", query)[:10]
    if not tokens:
        return []
    expression = " AND ".join(f'"{token}"' for token in tokens)
    return db.execute("""
        SELECT path, title, bm25(docs, 0.0, 3.0, 1.0) AS score
        FROM docs
        WHERE docs MATCH ?
        ORDER BY score, path
        LIMIT 5
    """, (expression,)).fetchall()

assert search("CFG-204")[0][0] == "docs/errors.md#cfg-204"
assert search("cache")[0][0] == "docs/storage.md#cache"
assert search("copia local")[0][0] == "docs/backup.md#restore"
assert search("¿cómo liberar espacio?") == []

if __name__ == "__main__":
    queries = sys.argv[1:] or ["CFG-204", "cache", "copia local",
                              "¿cómo liberar espacio?"]
    for query in queries:
        print(query, "=>", [path for path, _, _ in search(query)])
```

La ejecución de ese bloque devolvió estas cuatro salidas:

| Consulta | Primera ruta obtenida |
| --- | --- |
| `CFG-204` | `docs/errors.md#cfg-204` |
| `cache` | `docs/storage.md#cache` |
| `copia local` | `docs/backup.md#restore` |
| `¿cómo liberar espacio?` | Ninguna |

No son tiempos ni resultados de un buscador desplegado. Son comprobaciones de comportamiento sobre seis filas. En particular, `cache` encuentra «Caché» porque el tokenizador elimina diacríticos latinos; eso ayuda para consultas sin tildes, pero puede juntar palabras que deseas distinguir. Si tu biblioteca tiene terminología de varias lenguas o nombres que dependen de una tilde, incluye esos casos en las pruebas. El ejemplo cita términos y pasa la expresión como parámetro, en vez de exponer la sintaxis completa de `MATCH` a quien escribe en la caja de búsqueda.

El tratamiento de `CFG-204` también es deliberado. FTS5 conserva el guion como parte del token, y la consulta que encaja en el patrón de identificadores se envía como una unidad. Eso no convierte al índice en un catálogo de códigos: el mismo identificador puede aparecer en diez secciones. Si tus datos registran códigos de error de manera explícita, guarda además un campo normalizado con una consulta de igualdad. Y si tu repositorio usa `client.ts`, `GET /v1/items` o nombres con guiones bajos, prueba cómo debe tratar cada formato; reutilizar el patrón de este manual produciría cortes incorrectos.

La consulta sobre liberar espacio falla por dos motivos: las palabras decisivas no existen en el cuerpo y el operador `AND` requiere que aparezcan todos los términos enviados. Antes de instalar un modelo, probaría dos cambios léxicos por separado. El primero es una expansión controlada de frases del dominio, por ejemplo asociar «liberar espacio» con «archivos temporales». Funciona bien para expresiones conocidas y no cambia por accidente todas las palabras de la consulta. El segundo es una búsqueda más flexible cuando no hubo coincidencias: quitar términos de pregunta o admitir una coincidencia parcial. Ese segundo cambio puede devolver documentos inesperados. No lo declares una mejora solo porque aumentó el número de respuestas.

## Compara un índice semántico con las mismas secciones

Para una colección chica, empezaría sin instalar una base vectorial. Genera un vector por sección usando el encabezado seguido del cuerpo, y conserva de forma independiente el identificador estable y la ruta mostrada. Al buscar, transforma la consulta con el mismo modelo y compara contra todos los vectores con similitud coseno. No estás tratando de optimizar todavía una colección de millones de trozos: estás tratando de averiguar si el método encuentra lo que importa. La [guía de búsqueda semántica de Sentence Transformers](https://www.sbert.net/examples/sentence_transformer/applications/semantic-search/README.html) distingue la codificación de consultas cortas y de documentos largos, y muestra cómo ordenar por similitud. Si el modelo especifica prefijos o instrucciones distintas para esos dos roles, respétalos.

En la comparación inicial, no cambies simultáneamente el tamaño del fragmento, el filtro y el método de recuperación. Si un índice contiene párrafos y el otro contiene capítulos, no sabes si mejoró la representación o simplemente la unidad que indexaste. Fija las seis secciones como referencia. Define un candidato semántico en español, versiona el modelo y normaliza la forma de mezclar título y cuerpo. Si un documento supera la entrada que admite el modelo, evita el truncamiento silencioso: decide dónde lo dividirías y aplica esa misma partición al índice léxico en una corrida comparable.

Con los datos de este manual hay predicciones razonables, no resultados de embeddings ya medidos. «¿Cómo liberar espacio?» debería ir a caché. «¿Puedo trabajar si se cae internet?» debería ir a edición sin conexión, con reintentos como distractor plausible. «¿Cómo rescato un proyecto?» debería acercarse a restauración sin ser confundido con el borrado de caché. Para `CFG-204`, el léxico ya resuelve la consulta; lo interesante es comprobar si el motor semántico la empeora cuando hay diez errores escuetos casi iguales. Añade esos distractores antes de sacar conclusiones. El mismo modelo puede mejorar la primera pregunta y perder la precisión que hacía útil a la última.

## Evalúa consultas, no solo el tamaño del índice

Prepara una lista corta de consultas interpretadas por una persona. Asigna a cada una una o varias rutas aceptables, y conserva ejemplos para los que no hay respuesta. Divide la lista por intención:

| Intención | Consulta sintética | Documento preferido |
| --- | --- | --- |
| Identificador exacto | `CFG-204` | Ficha del error. |
| Frase sin tilde | `cache local` | Caché local. |
| Paráfrasis | `cómo liberar espacio` | Caché local. |
| Dos temas cercanos | `puedo seguir editando sin wifi` | Edición sin conexión, no reintentos. |
| No cubierto | `cómo exportar a CSV` | Ninguno en ese manual. |

Si deseas medir acierto a tres posiciones, cuenta consultas contestables para las que alguna ruta aceptable aparece entre las tres primeras y divide por el número de consultas contestables. No llames a esa medida cobertura de todos los documentos relevantes: encontrar uno de varios no significa haberlos recuperado todos. Para identificadores, cuenta también acierto en primera posición; que una ficha exacta se esconda en tercer lugar ya es mala experiencia. Para las no cubiertas, mide cuántas devuelven sugerencias engañosas por encima de la regla que usa tu interfaz para mostrar coincidencias. Un índice vectorial que siempre devuelve cinco vecinos no «sabe» que la respuesta no existe.

La latencia de la consulta tampoco cuenta toda la historia. Registra por separado la indexación inicial, el tiempo de actualizar diez archivos, el tamaño en disco, la memoria y el rendimiento con una consulta en frío. En una herramienta personal, el costo de generar todos los embeddings una vez puede ser trivial; recalcularlos para una nota editada varias veces al día puede no serlo. Si tu buscador no es estrictamente local, mide también qué texto se envía afuera. La etiqueta «búsqueda semántica» no implica ni excluye una llamada de red: depende de dónde se ejecuta el modelo y dónde vive el índice.

## Si los dos métodos aportan, no mezcles sus puntuaciones directamente

La combinación más fácil de explicar es separar rutas. Si alguien escribe un identificador reconocido y hay una ficha con ese código, muéstrala primero. Para consultas de texto, deja que el léxico recupere coincidencias y activa el semántico cuando la consulta no devuelve buenas opciones. Es un diseño apropiado si las paráfrasis son poco frecuentes y tener dos búsquedas en cada pulsación añade trabajo. Su principal riesgo es definir qué significa «buenas opciones» sin un conjunto de prueba: un término muy común podría hacer que el sistema no consulte el semántico aunque ninguno de los primeros documentos sirva.

Si ejecutas los dos caminos habitualmente, una forma de combinarlos es tomar sus posiciones, no sus puntajes crudos. La [fusión por rango recíproco que documenta Elastic](https://www.elastic.co/docs/reference/elasticsearch/rest-apis/reciprocal-rank-fusion) suma contribuciones del tipo `1 / (k + posición)` para cada aparición, con posiciones empezando en uno. Si un documento está segundo en ambos canales, recibe dos contribuciones; si otro solo lidera uno, recibe una. Selecciona el mismo límite de candidatos por canal para la primera comparación y fija `k` antes de mirar los resultados de prueba. La fusión no arregla filtros incoherentes, accesos indebidos ni documentos oficiales que nunca aparecen entre los candidatos. En particular no la usaría para degradar una coincidencia inequívoca con un código exacto.

De cara al uso diario, muestra el título, la ruta y una parte suficiente del texto para decidir si vale la pena abrirlo. Para resultados semánticos, no inventes un resaltado con palabras que no figuran: muestra el fragmento recuperado. Conserva una ruta estable aunque cambie el índice. Si un archivo se renombra, coordina la actualización del índice con el cambio de ruta; y si se elimina, borra sus registros léxicos y sus vectores. Un resultado obsoleto cuenta como error incluso si su puntuación era excelente antes del cambio.

## Cuándo pararía en BM25

Si tus consultas más valiosas son códigos de error, nombres de archivos y palabras del propio repositorio, me quedaría con BM25, un acceso exacto a identificadores y unos pocos sinónimos revisados. Es fácil comprobar por qué salió cada resultado y corregir una ausencia concreta. Si usas preguntas cortas, el vocabulario varía entre personas o hay varios idiomas en el corpus, probaría un índice semántico sobre un grupo de consultas fallidas y sobre un grupo de exactas que hoy ya funcionan. Si solo cambia el orden de resultados que nadie abriría, no vale la pena la complejidad.

Un criterio sencillo para el siguiente paso: toma diez búsquedas que no encontraron lo esperado, sin convertirlas todas en ejemplos de configuración. Verifica primero que el documento exista y esté indexado. Después clasifica dónde se perdió: no tenía las palabras, no se segmentó bien, quedó fuera por un filtro o se hundió en el orden. Solo el primero y parte del último apuntan directamente a probar embeddings. Saber qué ocurrió ahorra más trabajo que instalar otro motor y volver a preguntarte, con dos índices en vez de uno, por qué nadie encuentra la sección correcta.
