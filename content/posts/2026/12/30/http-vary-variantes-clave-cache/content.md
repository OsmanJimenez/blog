Un visitante abre una documentación técnica en español. El siguiente solicita exactamente la misma URL en inglés y recibe el documento en español, aunque la aplicación funciona correctamente cuando se accede al servidor sin pasar por la CDN. Ocurre algo parecido cuando se almacena una respuesta comprimida y luego se entrega a un cliente que no admite esa compresión.

La cabecera HTTP `Vary` resuelve un problema de selección, no de caducidad: indica qué campos de la petición pueden cambiar la representación de un recurso. Si la aplicación elige idioma y codificación a partir de las preferencias del cliente, puede enviar `Vary: Accept-Language, Accept-Encoding`. La caché debe respetar esas dimensiones cuando reutilice una respuesta sin validarla.

El reto es conservar esa correspondencia sin multiplicar las entradas por combinaciones irrelevantes. En esta guía se reproduce el fallo con una caché simplificada en Python, se analizan alternativas y se propone una comprobación HTTP para la infraestructura real. El laboratorio se ejecutó en Python 3.12.16; no se realizaron cambios ni mediciones sobre una CDN de producción.

## La misma URL puede representar algo distinto

Supongamos que una aplicación ofrece un único recurso público en `/manual`. Es la dirección que identifica el documento; los bytes, en cambio, dependen de dos decisiones del servidor:

- El idioma de las instrucciones.
- La codificación del cuerpo, por ejemplo, si se entrega comprimido con gzip o sin compresión.

La primera dimensión afecta al contenido que el lector entiende. La segunda afecta a la representación que sabe decodificar el cliente. La combinación produce cuatro representaciones posibles si el servicio ofrece únicamente español, inglés, gzip y cuerpo sin comprimir.

Una respuesta del origen podría contener:

```http
HTTP/1.1 200 OK
Content-Type: text/html; charset=utf-8
Content-Language: es
Content-Encoding: gzip
Cache-Control: public, max-age=600
Vary: Accept-Language, Accept-Encoding
```

El servidor ya tomó sus decisiones. `Content-Language` describe el idioma de la respuesta y `Content-Encoding` la codificación aplicada. Ninguna de esas dos cabeceras declara por sí sola qué peticiones futuras pueden reutilizar ese cuerpo.

La caché empieza identificando el recurso por método y URI. Para discriminar representaciones necesita también los valores de los campos de petición anunciados en `Vary`. La dimensión correcta no es el nombre del idioma que aparece en el HTML, sino el dato que causó que el servidor seleccionara ese idioma.

Por tanto, poner `Vary: Content-Language` en este caso sería incorrecto. Se estaría tomando como criterio una cabecera que normalmente se encuentra en la respuesta, no la preferencia de lenguaje que envió el solicitante.

## Frescura, selección y validación son decisiones distintas

Conviene separar tres preguntas cuando se investiga una respuesta aparentemente desactualizada:

| Pregunta | Mecanismo | Error que evita |
|---|---|---|
| ¿Es una representación apropiada para la petición? | `Vary` y clave de caché | Entregar una variante de otro idioma |
| ¿Puede reutilizarse la respuesta en este momento? | `Cache-Control`, edad y frescura | Reutilizar contenidos demasiado antiguos |
| ¿Sigue siendo válida una copia almacenada? | Validadores como `ETag` | Transferir otra vez un cuerpo sin cambios |

Un `max-age` pequeño no evita que un visitante reciba la representación equivocada durante ese intervalo. Un ETag tampoco corrige la selección si la caché no llega a consultar al origen porque considera fresca una entrada que nunca debió elegir. Incluso un indicador de acierto de caché puede describir un comportamiento técnicamente eficiente pero funcionalmente erróneo.

El artículo sobre [Cache-Control: private, no-cache y no-store](/posts/http-cache-control-private-no-cache-no-store/) desarrolla el problema de almacenamiento y privacidad. La diferencia aquí es que las cuatro representaciones del manual son públicas y correctas para alguien. El objetivo no es impedir que se guarden, sino seleccionar la adecuada.

## Laboratorio: reproducir una mezcla de variantes

El siguiente programa modela una caché de un recurso público. Para concentrarse en el fallo de selección, simula las solicitudes con diccionarios que contienen campos de petición. El escenario no necesita instalar un servidor HTTP, un navegador ni un proveedor de infraestructura.

Cada entrada conserva las preferencias de la petición original, los campos de variación declarados y el cuerpo generado. Todas permanecen frescas durante el ejercicio. El origen sintético admite exclusivamente los valores exactos `es`, `en`, `identity` y `gzip`; el algoritmo deliberadamente no pretende implementar la negociación HTTP completa.

Guarda este archivo como `vary_lab.py` y ejecútalo con `python vary_lab.py`.

```python title="vary_lab.py"
import gzip
from dataclasses import dataclass

FIELDS = ("accept-language", "accept-encoding")

@dataclass
class Entry:
    request: dict
    vary: tuple
    language: str
    encoding: str
    body: bytes

def origin(request, vary):
    # Solo admite dos valores exactos por dimensión en esta demo.
    lang = request.get("accept-language", "es")
    coding = request.get("accept-encoding", "identity")
    assert lang in {"es", "en"}
    assert coding in {"identity", "gzip"}
    body = {"es": "Hola", "en": "Hello"}[lang].encode()
    if coding == "gzip":
        body = gzip.compress(body, mtime=0)
    return Entry(dict(request), vary, lang, coding, body)

def run(vary, requests):
    entries, hits, misses, wrong = [], 0, 0, 0
    for request in requests:
        expected = origin(request, vary)
        entry = next((
            item for item in entries
            if "*" not in item.vary and all(
                request.get(h) == item.request.get(h)
                for h in item.vary
            )
        ), None)
        if entry is None:
            misses += 1
            entry = expected
            entries.append(entry)
        else:
            hits += 1
        if (entry.language, entry.encoding, entry.body) != (
            expected.language, expected.encoding, expected.body
        ):
            wrong += 1
    return hits, misses, wrong

requests = [
    {"accept-language": lang, "accept-encoding": encoding}
    for lang, encoding in [
        ("es", "gzip"), ("en", "gzip"),
        ("es", "identity"), ("en", "identity"),
        ("es", "gzip"), ("en", "identity"),
    ]
]

cases = [
    ((), (5, 1, 4)),
    (("accept-language",), (4, 2, 3)),
    (FIELDS, (2, 4, 0)),
    (("*",), (0, 6, 0)),
]
for fields, expected in cases:
    observed = run(fields, requests)
    assert observed == expected, (fields, observed, expected)
    print(fields or "sin Vary", observed)

assert run(FIELDS, [{}, {"accept-language": "es"}, {}]) == (1, 2, 0)
print("Ausente frente a explícito: OK")
```

La prueba hace seis solicitudes al mismo recurso. Primero visita ambas lenguas con gzip. Después vuelve a cada idioma sin compresión. Finalmente repite una petición inicial y otra que ya había usado la representación sin comprimir.

Los resultados observados son:

| Dimensiones declaradas | Aciertos | Fallos de caché | Representaciones incorrectas |
|---|---:|---:|---:|
| Ninguna | 5 | 1 | 4 |
| Solo idioma | 4 | 2 | 3 |
| Idioma y codificación | 2 | 4 | 0 |
| Asterisco | 0 | 6 | 0 |

Además, pasó la comprobación de que una solicitud sin la cabecera de idioma no se equipara automáticamente con otra que especifica `es`. Ambas generan el mismo contenido predeterminado en este origen sintético, pero el criterio de coincidencia sigue distinguiendo las preferencias ausentes de las explícitas.

La primera fila no es una optimización exitosa: cinco aciertos implican que se sirvió la misma entrada para casi todas las solicitudes, con cuatro resultados erróneos. La tercera fila reduce el porcentaje de aciertos porque necesita llenar cuatro variantes, pero conserva la corrección en los seis casos. Al repetir solicitudes apropiadas, esas entradas podrían continuar reutilizándose.

La última fila simula una caché que no encuentra ninguna variante compatible y consulta nuevamente al origen. No debe interpretarse como una medición de velocidad. El programa no simula validaciones condicionales, expiraciones, políticas de almacenamiento, solicitudes simultáneas ni modificaciones por proxies. Tampoco mide la implementación de ningún fabricante. Comprueba exclusivamente la distinción entre representaciones con condiciones controladas y bytes gzip reales.

## No confundas equivalencia con texto idéntico

El laboratorio compara los campos directamente para mantener visible el problema. HTTP permite una comparación más cuidadosa: la [sección 4.1 de RFC 9111](https://www.rfc-editor.org/rfc/rfc9111.html#section-4.1) contempla transformaciones que conservan el significado de un campo, como eliminar determinados espacios permitidos o combinar líneas compatibles del mismo nombre.

Esa posibilidad es importante porque los navegadores no se ponen de acuerdo sobre una única cadena para expresar preferencias. Unos incluyen más idiomas que otros. Las peticiones pueden diferir en valores secundarios, orden, espacios o ponderaciones.

Por ejemplo:

```http
Accept-Language: es-CO, en;q=0.5
```

```http
Accept-Language: es-MX, en;q=0.6
```

Si el producto tiene exactamente un manual en español, uno en inglés y un algoritmo que escoge ambos casos como español, guardar sendas copias puede ser innecesario. Sin embargo, eliminar las variantes regionales deja de ser válido cuando `es-CO` y `es-MX` representan documentación distinta, información legal diferente o convenciones específicas de cada región.

La cuestión es qué equivalencias reconoce el contrato de la aplicación. El código que decide el idioma y el que construye la clave deben estar de acuerdo. Si el proxy reduce todas las variantes regionales a `es`, pero el servidor todavía usa la preferencia regional original para producir el documento, el error vuelve a aparecer con otra clave.

Existe también el caso inverso: añadir señales que en realidad no modifican el resultado. Si la documentación no consulta la zona horaria de la petición ni su versión de navegador, no necesita separar el mismo documento por esos datos. Inflar la clave aumenta la cantidad de representaciones que deben almacenarse, recalcularse y purgarse.

### Negociar una codificación no es buscar una subcadena

Para elegir gzip tampoco resulta suficiente comprobar si la cadena contiene esas cuatro letras. Una petición puede incluir:

```http
Accept-Encoding: gzip;q=0, identity;q=1
```

La presencia del texto `gzip` no implica que esté autorizado. La ponderación cero expresa que esa opción no es aceptable. También son relevantes los comodines, la ausencia del campo y los valores vacíos. La semántica se describe en [RFC 9110, sección 12.5.3](https://www.rfc-editor.org/rfc/rfc9110.html#section-12.5.3).

Un gateway que normalice esta solicitud a gzip provocaría un error incluso si la caché y el origen tienen la misma clave. Han coincidido en una selección que contradice la preferencia original del cliente.

Por eso, en una aplicación real conviene usar la negociación de representaciones del servidor o una biblioteca que implemente la especificación, y revisar su resultado antes de diseñar optimizaciones adicionales. El laboratorio solo admite valores exactos para no ocultar la complejidad detrás de un analizador incompleto.

## Cómo funcionan las reglas de una CDN

La semántica HTTP es una base común, pero el comportamiento del producto elegido depende de las características habilitadas. La CDN puede comprimir de nuevo el contenido, normalizar determinados campos o construir una clave adicional para un recurso con reglas propias.

En la documentación de Cloudflare consultada el 30 de diciembre de 2026, las reglas de caché para Vary admiten tres acciones: normalizar el valor de las cabeceras, conservarlo íntegramente o evitar la caché cuando aparece una dimensión determinada. La propia documentación advierte que la normalización puede ser una transformación con pérdida de información. Fastly también documenta el soporte a Vary para conservar variantes de una misma URL. La existencia de una opción en el manual no demuestra que esté activa en una zona concreta.

Para una documentación bilingüe, un equipo puede comparar dos enfoques:

- Conservar las preferencias completas, aceptando copias adicionales hasta verificar cuáles se pueden combinar.
- Definir una selección canónica de idioma y asegurarse de que el origen genere el recurso utilizando exactamente esa selección.

No es recomendable sustituir sin más todas las claves de la CDN por una cadena construida a partir de la ruta. La política vigente puede distinguir esquemas, dominios, parámetros de consulta o atributos de seguridad. Omitir una dimensión previa puede mezclar recursos que no son equivalentes. Antes de modificar una clave personalizada, haz un inventario de los campos que utiliza y el origen de cada uno.

También conviene determinar dónde se aplica la compresión. Si la CDN conserva una variante común en su caché interna y decide cómo codificar el cuerpo de salida según el visitante, puede gestionar esa dimensión de forma diferente a un origen que devuelve directamente bytes comprimidos. La corrección se verifica sobre la respuesta observada por el cliente, no deduciendo cómo será el almacenamiento interno.

## Alternativas cuando el número de variantes crece

Otra arquitectura consiste en utilizar direcciones diferenciadas por idioma. En lugar de negociar continuamente `/manual`, se puede ofrecer `/es/manual` y `/en/manual`. Las rutas pasan a identificar los recursos de cada lengua y simplifican la compartición de enlaces.

Una página de entrada puede seleccionar un idioma o redirigir al lector, pero si esa respuesta depende de una preferencia de petición su caché también requiere atención. Eliminar Vary de las páginas finales no significa que sea innecesario en el punto de decisión.

| Diseño | Beneficio | Límite |
|---|---|---|
| Una URL negociada | Dirección común, adaptación al cliente | Más variantes; exige consistencia en todos los intermediarios |
| Rutas por idioma | Identidad de recurso explícita y control de enlaces | Mantener rutas y navegación coherentes |
| Desactivar almacenamiento de una respuesta dinámica | Evita compartir una selección que no se puede modelar | Mayor trabajo del servidor y menor reutilización |

La elección depende de si interesa que una dirección mantenga una representación identificable para cualquier lector o si debe adaptarse a sus capacidades. Por ejemplo, un manual traducido suele beneficiarse de rutas estables, mientras que compresión y formato técnico pueden negociarse dinámicamente con independencia de la ruta.

En una respuesta que cambia según la sesión del usuario, el diseño debe tratar el almacenamiento privado como un requisito separado. No basta añadir `Vary: Cookie`: una clave extensa puede ser costosa y no sustituye una política de privacidad. Si una respuesta no debe guardarse, usa la directiva que exprese esa condición y no una cabecera de selección como sustituto.

`Vary: *` tampoco significa literalmente que la respuesta tenga prohibido almacenarse. Señala que el mecanismo normal de coincidencia de variantes no puede determinar su reutilización; cualquier entrada con ese valor falla la comparación. Si la intención es prohibir el almacenamiento, resulta más claro utilizar `Cache-Control: no-store`.

## Comprobación HTTP de punta a punta

El siguiente procedimiento es una propuesta para el entorno de pruebas del lector. No presupone acceso a una CDN ni ejecuta cambios contra un sitio ajeno. La primera comprobación consiste en comparar el origen y la salida pública con el mismo conjunto de preferencias, sobre un recurso deliberadamente público.

```bash
URL='https://example.com/manual'

curl -sS -D es-gzip.headers -o es-gzip.body \
  -H 'Accept-Language: es' \
  -H 'Accept-Encoding: gzip' "$URL"

curl -sS -D en-gzip.headers -o en-gzip.body \
  -H 'Accept-Language: en' \
  -H 'Accept-Encoding: gzip' "$URL"

curl -sS -D es-identity.headers -o es-identity.body \
  -H 'Accept-Language: es' \
  -H 'Accept-Encoding: identity' "$URL"

gzip -t es-gzip.body
```

Sustituye la URL por la del recurso controlado. El comando gzip comprueba la integridad del archivo solamente si la respuesta declara esa codificación. No se incluye `--compressed` para conservar los bytes recibidos. La aplicación puede decidir entregar un cuerpo sin gzip; en ese caso la comprobación de integridad de gzip no aplica.

Repite la misma secuencia varias veces para comprobar el comportamiento una vez llenas las variantes. Inspecciona el idioma y el contenido descodificado, las cabeceras de selección, las señales de caché del proveedor y, si aparece, `Age`. Un `HIT` por sí solo no confirma el resultado: hay que comparar el cuerpo con el esperado. Un `MISS` tampoco significa necesariamente un fallo; puede corresponder a la primera solicitud de una combinación legítima.

Añade luego la petición sin preferencia explícita y vuelve a pedir el inglés. Un error común consiste en enviar `Vary` únicamente en las respuestas de idioma alternativo y omitirlo en la variante predeterminada. Así, una respuesta almacenada sin esa dimensión puede competir con las variantes que sí la declaran.

Por último, prueba una petición condicional con el ETag de la representación inicial. El validador debe corresponder a la representación elegida: si los bytes cambian por una codificación distinta, no se debe reutilizar un ETag fuerte como si esos bytes fueran idénticos. Para reproducir la revalidación con respuestas `304`, consulta [la guía específica del blog](/posts/http-etag-304-cache-revalidacion/).

El criterio de aceptación es sencillo: ninguna combinación soportada debe recibir un idioma o un cuerpo incompatible, tanto con caché vacía como después de llenarla. Solo después tiene sentido medir el porcentaje de aciertos, la cantidad de variantes y el tráfico al origen. Un indicador de rendimiento debe mejorar una respuesta correcta; no justificar la entrega de una representación equivocada.
