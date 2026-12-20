Un sitemap puede contener las URL correctas y, aun así, hacer una afirmación falsa: que todas sus páginas cambiaron hoy. En FusaTour, la compilación de Angular y la fecha editorial de cada ficha son cosas distintas. Su script de poscompilación agrega `lastmod` a los destinos que tienen una fecha válida en el catálogo, sin fechar las categorías o actividades por el mero hecho de que se volvieron a generar.

Se ejecutó el [script original de FusaTour](https://github.com/OsmanJimenez/FusaTour_2.0/blob/8752987078e2e4acce799ec57423ddbbfe642728/scripts/stamp-sitemap.mjs#L1-L31) con Node.js 24.24.0 y se compararon el XML base, el archivo generado y el sitemap público el 20 de diciembre de 2026. El XML base tenía 36 direcciones y ninguna fecha. La salida local y la pública tenían las mismas 36 direcciones en el mismo orden, con 19 fechas idénticas. Una prueba sintética adicional mostró cómo trata el script las fechas imposibles, la precedencia entre campos, las zonas horarias y un cambio de formato del XML. Se probó el script, no se repitió toda la compilación Angular ni se midió indexación.

## Define qué reloj le estás mostrando al buscador

Una ficha de destino puede tener fecha de creación, de publicación y de redacción posterior. El trabajo de CI tiene, además, cuándo empezó la compilación. Es tentador utilizar el reloj de CI porque siempre está disponible, pero esa comodidad confunde procesos distintos. Recompilar por un cambio de dependencias o reconstruir un artefacto perdido no significa que cambiaron los detalles del sendero. A la inversa, una corrección editorial puede modificar una sola ficha sin cambiar la estructura de las otras.

En un `<urlset>`, cada `<url>` puede incluir un `<lastmod>` de esa página. Según el [protocolo de sitemaps](https://www.sitemaps.org/es/protocol.html), se trata de un campo opcional y de la página descrita, no de la fecha en que se produjo el sitemap. En un índice de sitemaps, esa misma etiqueta tiene otra entidad como referencia: el archivo de sitemap hijo. No copies la fecha de un índice a las fichas ni el día de escritura del XML a todos los elementos del conjunto.

La [documentación de Search Central en español](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap?hl=es) explica que Google usa ese valor cuando es sistemáticamente preciso y verificable. Cambios en el contenido principal o en los datos estructurados pueden justificar una actualización. Renovar un año de copyright no. Eso no convierte `lastmod` en una orden para que se rastree algo en un plazo concreto. El propósito es comunicar un historial coherente, no obtener de golpe más posiciones.

## FusaTour no genera la lista de destinos a partir de esas fechas

El caso tiene tres entradas que se parecen porque todas nombran destinos, pero no son intercambiables. En el [prerender de Angular](https://github.com/OsmanJimenez/FusaTour_2.0/blob/8752987078e2e4acce799ec57423ddbbfe642728/src/app/app.routes.server.ts#L42-L49), `getPrerenderParams` enumera los slugs de `blog/:slug`. El archivo `public/sitemap.xml` declara las URL que se anuncian. El catálogo de destinos aporta atributos editoriales y fechas. El script combina los últimos dos, no participa en la enumeración de los parámetros del primero.

El [hook de npm](https://github.com/OsmanJimenez/FusaTour_2.0/blob/8752987078e2e4acce799ec57423ddbbfe642728/package.json#L5-L12) ejecuta `node scripts/stamp-sitemap.mjs` después de `ng build` cuando el proyecto se compila mediante `npm run build`. Un comando que invoque `ng build` directamente no ejecuta automáticamente ese hook de npm. El script lee el XML fuente cada vez y escribe su resultado en `dist/fusatour/browser/sitemap.xml`. No reescribe `public/sitemap.xml` ni utiliza un archivo de salida del build anterior como origen.

Así se puede distinguir un cambio de calendario de un cambio de inventario: modificar `updatedAt` en un destino existente altera el metadato que corresponde a su URL, pero no debería añadir una URL nueva. Para agregar un destino hacen falta otras comprobaciones. Si escribes el slug solo en el JSON, el script no inventará un `<loc>`; si lo escribes solo en el XML, puede quedar anunciado aunque no haya ficha prerenderizada. Esa parte se explica por separado en la guía del [catálogo FusaTour con JSON y Angular](https://blog.osmanjimenez.dev/posts/fusatour-catalogo-turistico-json-angular/).

## La regla concreta: conserva el día editorial, no lo conviertas en UTC

La función `calendarDate` extrae el prefijo `YYYY-MM-DD` y lo comprueba al representar la medianoche de ese calendario como una fecha UTC. El recorrido de ida y vuelta comprueba que el día sea real: evita, por ejemplo, aceptar un 30 de febrero que el constructor pueda normalizar al mes siguiente. Usa UTC para comprobar el día escrito, no para convertir la hora original. El resultado es una fecha de día, no una hora o un huso horario inferidos.

Por cada slug, `stamp-sitemap.mjs` toma el día mayor entre los candidatos válidos de `updatedAt` y `createdAt`. No usa `publishedAt`. Como los días son cadenas con año, mes y día de longitud fija, su orden lexicográfico coincide con el cronológico; esto no se podría trasladar tal cual a cadenas como `2/7/2020`. En el catálogo real, la ficha de Jardinera tenía una publicación del 2 de julio y creación y actualización del 1 de julio de 2020. La fecha observada en el sitemap fue `2020-07-01`, conforme a la regla, no la de publicación ni la del build.

Que sea fiel a la regla no significa que convenga adoptar esos campos sin pensarlo. Si tu sistema toca `updatedAt` al corregir un espacio, actualizar una analítica o reindexar un registro, el nombre del campo no hace que ese cambio sea editorial. Una alternativa es guardar `editorialUpdatedOn` o disponer de eventos clasificados como significativos. Necesitas mantener ese dato, pero puedes explicar por qué cambió una fecha sin deducirlo del reloj del servidor. Si no hay una fuente fiable, dejar el campo fuera es más honesto que completar todas las filas con el día de hoy.

## Comprueba el artefacto y no solo que el script termina

Para reproducir la comparación en el código público, usa un clon temporal. La primera parte ejecuta únicamente el script de sitemap y prepara su directorio de salida; no consume tiempo instalando Angular ni finge haber hecho un prerender. La segunda descarga el sitemap público actual y lo compara con el artefacto. Si lees el artículo después de que el sitio vuelva a desplegar nuevos destinos, es normal que el artefacto de un commit antiguo y el XML público diverjan. En ese caso compara la salida contra una captura de esa versión o contra el código que está desplegado.

```bash
dir=$(mktemp -d)
git clone https://github.com/OsmanJimenez/FusaTour_2.0.git "$dir"
cd "$dir"
git switch --detach 8752987078e2e4acce799ec57423ddbbfe642728
mkdir -p dist/fusatour/browser
node scripts/stamp-sitemap.mjs
curl -fsS https://fusatour.osmanjimenez.dev/sitemap.xml -o sitemap-live.xml
```

```python
from xml.etree import ElementTree as ET

def rows(path):
    return [
        (entry.findtext("{*}loc"), entry.findtext("{*}lastmod"))
        for entry in ET.parse(path).getroot()
    ]

before = rows("public/sitemap.xml")
after = rows("dist/fusatour/browser/sitemap.xml")
live = rows("sitemap-live.xml")

assert [loc for loc, _ in before] == [loc for loc, _ in after]
assert len({loc for loc, _ in after}) == len(after)
for name, values in [("origen", before), ("generado", after), ("público", live)]:
    print(name, len(values), sum(date is not None for _, date in values))
print("Mismos pares ordenados en público:", live == after)
```

El resultado observado fue `origen 36 0`, `generado 36 19` y `público 36 19`, con igualdad de los pares en los dos últimos archivos. Comparar ambos campos permite distinguir dos fallos que un conteo no ve: que conservaras 19 fechas pero se las asignaras a otros slugs, o que una URL se duplicara mientras otra desaparecía. La comprobación del orden es una protección del contrato de este script, no una exigencia del protocolo ni una ventaja de ranking.

Para unir esta prueba con el resto de la aplicación, ejecútala sobre el árbol que efectivamente se subirá. Si el despliegue publica otra carpeta, pasarla en un directorio de pruebas no protege el resultado real. Comprueba por separado que los slugs de detalle están en la enumeración de prerender y que un servidor de previsualización devuelve el HTML correcto, con canonical y contenido, sin depender del fallback. Un sitemap válido anuncia una dirección; no certifica que el host entregue una ficha ni que el buscador ya la haya indexado.

## El caso negativo que revela el costo de trabajar sobre texto

El código fija deliberadamente un patrón para el host de FusaTour, la ruta `/blog/`, un slug compuesto de minúsculas ASCII, dígitos y guiones, y la barra final. Solo inserta la fecha cuando el cierre de `<loc>` va seguido de inmediato por `</url>`. Es fácil revisar su efecto en este documento controlado: no agrega una fecha a una categoría ni reemplaza un `lastmod` que ya exista. A cambio, es posible que un XML válido y semánticamente idéntico no reciba la fecha.

Se probó esa frontera copiando el módulo sin modificarlo a otra carpeta temporal con cinco destinos inventados. Cada destino tenía una entrada de sitemap. En cuatro se usó `</loc></url>` y en la última se introdujo un salto de línea entre las etiquetas de cierre. Estos fueron los resultados:

| Slug de prueba | Campos de entrada | `lastmod` obtenido |
| --- | --- | --- |
| `zona` | Actualización `2020-02-30`, creación `2020-02-28` | `2020-02-28` |
| `sendero` | Actualización `2020-07-01`, creación `2020-07-02` | `2020-07-02` |
| `parque` | Actualización `2020-07-02 23:40:00-05:00`, creación `2020-07-01` | `2020-07-02` |
| `sin-fecha` | Actualización `x`, creación nula | Sin fecha |
| `con-salto` | Actualización válida; salto entre `</loc>` y `</url>` | Sin fecha |

El caso de `parque` prueba algo más que la presencia de un dato: si hubieras convertido ese instante a UTC, el calendario habría dicho 3 de julio. El script conservó el día local representado en el catálogo. Es una decisión apropiada si el dato contractual es un día editorial. Si tienes fuentes que registran instantes de verdad, define primero qué zona marca el día que quieres mostrar o conserva una fecha y hora W3C con su desplazamiento explícito. El patrón actual no valida a fondo el reloj ni el desplazamiento de cada entrada; su comparación calendárica valida el prefijo. No lo uses como un validador general de timestamps.

El caso `con-salto` merece una decisión de arquitectura. Si el sitemap base es pequeño, estable y se revisa con su código, este parche de texto evita otra dependencia y los controles pueden exigir que todos los destinos con fecha válida reciban exactamente una. Si el XML llega de otro equipo, un CMS o un formateador que cambia espacios y el orden de nodos, conviene parsearlo de verdad. Un parser XML te permite buscar `url/loc` con su namespace, acceder al valor de la URL, encontrar o reemplazar el nodo `lastmod` y escribir el documento sin depender de que dos etiquetas sean adyacentes. Prueba el host y la ruta con el valor de `loc` y no con búsquedas sobre toda la página. Si el documento incluye extensiones de imágenes o noticias, agrega casos para comprobar que se conservan; cambiar de serializer puede hacer más grande una revisión de texto aunque el XML resultante sea equivalente.

Otra opción es generar el sitemap entero desde un manifiesto de rutas finales. Si puedes obtener ese manifiesto de la compilación estática, reduces la posibilidad de que el XML y el prerender se desalineen. No confundas más automatización con mayor exactitud: el manifiesto puede incluir páginas que no deberían anunciarse, por ejemplo, una vista previa o una ruta auxiliar. Necesitas marcar explícitamente qué páginas son públicas y preferidas, normalizar host y barras y unir la fecha con una clave estable. Migraría a esa opción si añadir o quitar fichas ya obliga a corregir varias listas con frecuencia. Para un sitio pequeño con URLs bastante estables, mantener el XML y verificarlo en CI puede costar menos.

En cualquiera de las alternativas, un control de salida útil tiene un positivo y un negativo. El positivo cambia la fecha editorial de una sola ficha y demuestra que cambia solo su par `(loc,lastmod)`. El negativo recompila con el mismo contenido bajo otro reloj y exige los mismos pares; otro negativo opcional usa un destino sin fecha para verificar que no se rellena con un valor de respaldo artificial. Separa estas pruebas de cualquier análisis posterior en Search Console. Si las fechas pueden defenderse a partir del catálogo y llegan al XML servido, completaste el trabajo de ingeniería. Si el buscador luego utiliza la señal, esa es una observación distinta.

## Fuentes y referencias

- [FusaTour: script de fechas del sitemap (commit fijado)](https://github.com/OsmanJimenez/FusaTour_2.0/blob/8752987078e2e4acce799ec57423ddbbfe642728/scripts/stamp-sitemap.mjs#L1-L31)
- [FusaTour: rutas enumeradas para prerender](https://github.com/OsmanJimenez/FusaTour_2.0/blob/8752987078e2e4acce799ec57423ddbbfe642728/src/app/app.routes.server.ts#L42-L49)
- [FusaTour: configuración de compilación y postbuild](https://github.com/OsmanJimenez/FusaTour_2.0/blob/8752987078e2e4acce799ec57423ddbbfe642728/package.json#L5-L12)
- [FusaTour: sitemap público](https://fusatour.osmanjimenez.dev/sitemap.xml)
- [Sitemaps.org: protocolo en español](https://www.sitemaps.org/es/protocol.html)
- [Google Search Central: crear y enviar un sitemap](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap?hl=es)
- [npm CLI: scripts previos y posteriores](https://docs.npmjs.com/cli/v11/using-npm/scripts#pre--post-scripts)
