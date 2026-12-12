Si puedes buscar, seleccionar o extraer el texto debajo de un rectángulo negro, ese PDF **no está censurado**. El rectángulo solo cambia lo que el visor dibuja encima. Para compartir un documento propio con datos sensibles, usa una herramienta que **elimine** contenido de las zonas marcadas, exporta una copia nueva y vuelve a comprobar la copia. No uses un archivo real para aprender el flujo: crea primero un PDF sintético en tu equipo y verifica la diferencia sin subirlo a un servicio.

La prueba de esta guía usó PyMuPDF 1.26.6 y Poppler `pdftotext` 25.03.0. Construyó un documento de una página con dos líneas: una publicable y un código inventado. Luego comparó una copia con un rectángulo negro dibujado encima y otra con la redacción aplicada. **La marca se extrajo en la primera y no en la segunda; el texto publicable seguía presente en ambas.** No prueba ausencia de datos en un documento complejo, ni cubre por sí sola imágenes escaneadas, archivos adjuntos o capas.

## Haz la comparación con un código ficticio

Instala PyMuPDF en un entorno aislado, y ten disponible `pdftotext` de Poppler si quieres repetir la comprobación independiente. Usa un directorio nuevo; el código crea archivos de ejemplo ahí y no abre documentos que ya tengas. No uses este script como flujo general de redacción con entradas ajenas: el rectángulo proviene de una coincidencia simple a propósito y el resultado no incluye una sanitización exhaustiva.

```python title="comparar_redaccion.py"
import pymupdf as pdf
from subprocess import run

marca = "CODIGO-FICTICIO-421"
publico = "Resumen publicable"

with pdf.open() as original:
    p = original.new_page(width=420, height=230)
    p.insert_text((48, 60), publico, fontsize=15)
    p.insert_text((48, 112), marca, fontsize=15)
    original.save("original.pdf")

with pdf.open("original.pdf") as doc:
    p = doc[0]
    (rect,) = p.search_for(marca)
    p.draw_rect(rect, color=None, fill=(0, 0, 0), overlay=True)
    doc.save("solo-cubierto.pdf")

with pdf.open("original.pdf") as doc:
    p = doc[0]
    (rect,) = p.search_for(marca)
    p.add_redact_annot(rect, fill=(0, 0, 0), cross_out=False)
    assert p.apply_redactions()
    doc.save("texto-eliminado.pdf", garbage=4, deflate=True)

for nombre, esperado in [("solo-cubierto.pdf", True),
                         ("texto-eliminado.pdf", False)]:
    resultado = run(["pdftotext", nombre, "-"],
                    capture_output=True, text=True, check=True)
    assert (marca in resultado.stdout) == esperado
    assert publico in resultado.stdout
    print(nombre, "marca extraíble:", esperado)
```

Que ambas copias tengan un rectángulo negro a simple vista no es un resultado suficiente. La primera conserva los objetos de texto y pinta encima. En la segunda, la anotación de redacción indica qué quitar, pero **hay que aplicarla**; guardar solo la anotación tampoco basta. La copia aplicada se escribe con un guardado no incremental en un archivo distinto y eliminación de objetos no usados según las opciones de guardado. Comprobar el PDF original «con la capa apagada» o mirar una vista previa del editor no sustituye volver a abrir el archivo **que se va a compartir**.

## El área visual y el formato del dato son decisiones distintas

Para texto nativo, buscar un patrón simple ayuda a encontrar ocurrencias. En un documento real, el mismo dato puede estar partido en líneas, variar por formato o aparecer como una imagen para la cual no se encuentra texto. También puede estar en texto alternativo, campos, enlaces, metadatos, comentarios, marcadores o documentos adjuntos. No uses una sola búsqueda sin resultados para aprobar la salida de una herramienta.

En una página escaneada, lo que debe desaparecer puede estar en dos lugares: **los píxeles visibles** y la capa de texto OCR que los acompaña. Si borras solo la capa de texto, la imagen lo sigue mostrando; si tapas solo la imagen, la capa OCR aún puede conservarlo. Al usar una opción de redacción para imágenes, revisa qué hace con píxeles intersectados, con imágenes referenciadas en más de una página y con texto OCR. Las opciones de imágenes, texto y líneas vectoriales tienen alcances diferentes; aplícalas deliberadamente. En un formulario complejo o un documento con capas, una segunda persona autorizada puede revisar la copia final si las consecuencias de un error son importantes.

En el otro extremo, rasterizar páginas puede reconstruir un archivo desde imágenes ya depuradas, siempre que realmente partas de píxeles donde el dato ya no está y no vuelvas a incorporar el original como adjunto o capa. El costo es perder texto seleccionable, semántica accesible, enlaces y a veces nitidez; también puedes recrear texto al hacer OCR. No lo presentes como cura universal ni elijas «Imprimir a PDF» pensando que obliga a rasterizar y eliminar todos los objetos: depende de la herramienta y de su salida.

## Revisa la copia con más de un control

1. **Visual:** abre el archivo final en otro visor, revisa páginas y ampliaciones y confirma que no quedaron fragmentos de caracteres ni sombras. Si también necesitas conservar lectura accesible, toma una muestra del contenido útil.
2. **Texto:** busca variaciones del dato y extrae el texto con una herramienta distinta. Verifica que sigan presentes frases que sí deben leerse; una extracción completamente vacía no demuestra éxito si no la esperabas.
3. **Elementos no visibles:** inspecciona metadatos, adjuntos, anotaciones, formularios, marcadores y capas según el archivo. Si es un escaneo, verifica además con OCR de la **salida**. Estos pasos no se ejecutaron en el fixture de una página sin esos elementos.
4. **Entrega:** confirma el nombre y la ubicación de la copia antes de enviarla. Conserva el original con permisos adecuados. Si necesitas mantener una firma digital válida, consulta el proceso de tu organización: redactar modifica contenido firmado.

Evita combinar operaciones a ciegas. Unir documentos, como en [el caso de Fluxxen en el navegador](/posts/fluxxen-unir-pdf-sin-subir-archivos/), no elimina por sí solo información de una página. Tampoco lo hace [comprimir el PDF](/posts/comprimir-pdf-sin-perder-calidad/). Si vas a rotar, combinar o volver a exportar después de la redacción, revisa la última copia otra vez. «No lo subí» y «el dato ya no está en el archivo que compartí» son dos garantías completamente distintas.


## Dos copias que se ven iguales no tienen la misma historia

Un documento puede pasar de procesador de texto a PDF, volver a pasar por un editor y terminar unido a anexos. En cada paso puede cambiar el conjunto de objetos que acompañan a las páginas. Si la copia final salió de una cadena así, revisa también la lista de páginas y anexos, no solo el rectángulo. Si tienes el documento de origen y puedes regenerar una versión pública sin los campos desde el principio, suele ser más sencillo comprobar lo que entra en el archivo que sanear una edición compleja. Conserva un documento de trabajo privado y una versión pública separada; no descartes el único original por error.

No mandes el PDF sin censurar a una herramienta en línea de OCR para verificar qué quedó. Para el control puedes usar una copia sintética y herramientas locales, o un flujo aprobado para ese tipo de información. Cuando el equipo tiene que compartir muchos archivos del mismo formato, crea un conjunto de ejemplos que representen texto, OCR, una repetición del dato, un campo separado y un adjunto simulado. El primer test comprueba que detectas un error cometido a propósito; el segundo comprueba que la copia válida no pierde el texto permitible. Nunca conviertas el primer documento real de un cliente en el test de control.

### Cómo dejar una comprobación que otra persona pueda repetir

Anota la versión de las herramientas, el comando usado para extraer y qué controles de salida aplicaste para ese tipo de archivo. No incluyas el propio dato sensible en un reporte compartido si no hace falta: una indicación como «marca sintética extraíble en control negativo; ausente en copia aplicada» es adecuada para el laboratorio. Para un archivo real con consecuencias relevantes si se divulga, la decisión de salida pertenece a quien administra esa información. Que un PDF se abriera bien en tu visor o que tu script terminara con código cero no sustituye la verificación independiente del archivo que se enviará.


### Matriz rápida antes de declarar éxito

| El dato aparece como | Primera comprobación de la copia |
| --- | --- |
| Texto normal del cuerpo | Extracción y búsqueda de variantes, junto a revisión de lo que debe conservarse |
| Captura o escaneo | Revisión visual ampliada y OCR local de la salida, si se usa OCR |
| Campo de formulario, comentario o metadato | Inspección de los elementos no visibles con una herramienta adecuada |
| Repetición en varios archivos o anexos | Inventario de lo que se incluyó y revisión tanto de anexos como del PDF principal |

Una comprobación de texto puede dar un falso «seguro» si el documento nunca fue texto seleccionable. Como control, busca un texto público conocido: si tampoco aparece, cambia de herramienta y comprueba cómo se representaba el dato antes de redactarlo. Del mismo modo, un OCR puede omitir caracteres dos veces, antes y después, y no aportar evidencia de borrado. Lo que realmente quieres es una combinación de controles capaces de fallar ante tu ejemplo deliberadamente malo. La ausencia de una marca en la salida solo merece confianza dentro del alcance de los controles que se usaron.

Fuentes: [redacción en PyMuPDF y sus opciones](https://pymupdf.readthedocs.io/en/latest/classes/page/redaction.html), [censura y sanitización en Adobe](https://www.adobe.com/es/acrobat/resources/how-to-redact-a-pdf.html) y [Poppler](https://poppler.freedesktop.org/).
