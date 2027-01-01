Una página puede aparecer entre los resultados de un buscador y no resolver una consulta. También puede contener una respuesta excelente que nadie encuentra porque su URL no se indexa.

En Google, la elegibilidad para las respuestas generativas empieza por las prácticas fundamentales de SEO. El trabajo editorial consiste en responder con precisión, conservar el contexto y comprobar cada afirmación. Ningún formato garantiza que una IA cite una página.

Proponemos un contrato verificable para publicar una respuesta técnica. El laboratorio descarga HTML de tres páginas públicas del ecosistema de Osman Jimenez y distingue lo observado de lo que todavía necesita medición.

## SEO, AEO y GEO: tres objetivos de trabajo

SEO (*Search Engine Optimization*) es el conjunto de prácticas orientadas a que los buscadores descubran y comprendan las páginas y las consideren para las búsquedas pertinentes. AEO (*Answer Engine Optimization*) suele utilizarse para hablar de la capacidad de responder preguntas concretas, con independencia de si la respuesta se presenta como un fragmento de texto, en una interfaz conversacional o mediante otros formatos. GEO (*Generative Engine Optimization*) pone el foco en la presencia de las fuentes dentro de respuestas sintetizadas por sistemas generativos.

No son tres protocolos que impongan esquemas de publicación diferentes. La [guía de Google para sus funciones de búsqueda generativa](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide) señala que las recomendaciones de SEO siguen siendo la base. Tampoco exige dividir los artículos en fragmentos de un tamaño específico, repetir términos de búsqueda o añadir un esquema particular para sus respuestas de IA.

Podemos utilizar las siglas como una separación de responsabilidades dentro del equipo editorial:

| Perspectiva | Pregunta de revisión | Evidencia que necesitamos |
|---|---|---|
| SEO | ¿Es accesible la página correcta y puede descubrirse? | Respuesta HTTP, canonical, enlaces, inspección de URL e indexación |
| AEO | ¿Puede una persona resolver su duda sin adivinar las condiciones? | Respuesta directa, alcance, procedimiento y comprobación |
| GEO | ¿Cuándo aparece el contenido como fuente de una respuesta generada y se atribuye bien? | Reportes de la plataforma o una evaluación documentada de respuestas |

La última columna no admite sustituir métricas observadas por pronósticos. Un informe de estructura HTML no permite afirmar que un asistente utilizará la página en su próxima respuesta.

En 2024, Aggarwal y sus colaboradores publicaron [GEO: Generative Engine Optimization](https://arxiv.org/abs/2311.09735) en KDD. Su propuesta evaluó modificaciones del contenido en un conjunto de consultas y utilizó métricas adaptadas a respuestas con citas, en lugar de limitarse a la posición en una lista de enlaces. Sus resultados experimentales dependen del método, los dominios y los sistemas evaluados; no permiten proyectar tráfico para cualquier sitio.

## La cadena de acceso, recuperación y atribución

Accesibilidad, indexación, recuperación y atribución son condiciones distintas. Una página indexada puede no recuperarse para una consulta; una fuente recuperada puede no aparecer finalmente entre los enlaces de respaldo.

La [explicación de Google sobre atribución y exactitud](https://developers.google.com/search/docs/fundamentals/gen-ai-attribution-factuality) describe cómo sus funciones generativas aprovechan los resultados del índice, pueden efectuar consultas relacionadas y sintetizan información con el apoyo de fuentes relevantes. Esto explica por qué una buena página sobre una tarea muy específica puede complementar a una guía general, sin que sea necesario duplicar la guía para cada formulación de esa pregunta.

Para revisar la base técnica en Google, comprueba de manera independiente:

1. Que el servidor entrega la página pública y permite recuperar su contenido con los rastreadores pertinentes.
2. Que la indexación no se bloqueó por accidente y que la URL canónica expresa la relación prevista con posibles duplicados.
3. Que la página puede mostrarse con un fragmento informativo, si el objetivo editorial es participar en las respuestas generativas de Search.
4. Que la propiedad no está excluida de esas funciones mediante el [control de Search generative AI en Search Console](https://support.google.com/webmasters/answer/16908024).

Ese último control, desplegado globalmente en 2026 según la documentación, gestiona la participación del sitio en las funciones generativas de Search y Discover descritas allí. No debe confundirse con permisos para entrenar modelos. Google distingue los [controles relacionados con el uso de contenido](https://developers.google.com/search/docs/fundamentals/gen-ai-controls), entre ellos el control de Search, Google-Extended y las directivas relativas a fragmentos. Antes de modificar cualquiera, identifica el producto y el propósito que quieres permitir o restringir.

El artículo sobre [SEO técnico en portales editoriales estáticos](https://blog.osmanjimenez.dev/posts/seo-tecnico-portales-editoriales-estaticos/) desarrolla el papel de canonical, sitemap y robots.txt. La inspección de URL en Search Console sirve para investigar la indexación; no hay que deducirla de la presencia en el sitemap.

## Redactar una respuesta que conserve sus condiciones

Tomemos una consulta técnica: «¿Puedo procesar un documento en el navegador sin enviarlo a un servidor?». Una afirmación como «sí, todo es privado» puede ser demasiado amplia. No distingue entre una operación local y el comportamiento completo de la aplicación.

Una respuesta más útil empieza por indicar cómo se ejecuta el procesamiento y en qué circunstancias se cumple la afirmación. Por ejemplo, si el archivo se carga con una entrada local y el procesamiento se realiza en JavaScript o WebAssembly, explica ese flujo. Después describe cómo inspeccionar las solicitudes de red durante la operación, incluyendo dependencias cargadas, peticiones a terceros o mecanismos de telemetría. Esta es una propuesta editorial, no un resultado de prueba de un producto concreto.

Para resolver esta incertidumbre, propongo cinco componentes:

- **Respuesta y alcance:** qué es posible, para quién, con qué versión y bajo qué condiciones.
- **Fundamento:** qué documentación primaria explica el comportamiento y qué mecanismos intervienen.
- **Procedimiento:** pasos concretos, comandos o ejemplos que permitan intentar reproducirlo.
- **Evidencia:** entradas utilizadas, entorno de ejecución, resultados y casos que no se probaron.
- **Decisión:** cuándo emplear la alternativa y cuándo cambiar de estrategia.

Si inspeccionaste la red en Chromium, no atribuyas automáticamente el resultado a una aplicación Android. Si una librería tiene una limitación de memoria, no deduzcas una limitación universal del navegador.

Para ver un caso de contenido especializado que delimita estas capacidades, consulta [procesar PDF, imágenes y videos en el navegador: límites](https://blog.osmanjimenez.dev/posts/procesar-pdf-imagenes-videos-navegador-limites/). Una página complementaria debe desarrollar otro problema, no repetir la definición con sinónimos.

## Estructura semántica, entidades y autoría

Los títulos y encabezados deben indicar el problema abordado y los cambios de tema para que una persona localice la prueba o sus limitaciones. Usa tablas cuando comparar propiedades tenga valor y explica en texto los hechos imprescindibles que representes en imágenes.

No hay una cantidad universal de palabras por fragmento. Si un comando exige una versión mínima, vincula esa condición a la instrucción en vez de fragmentar artificialmente el procedimiento.

Los datos estructurados permiten describir entidades de manera explícita. En un portafolio, una persona, su perfil y sus trabajos son elementos diferentes. En un portal, un artículo no representa necesariamente la colección que lo contiene ni su autor equivale al propietario del dominio. Utilizar identificadores persistentes para entidades reales evita que dos representaciones del mismo recurso parezcan descripciones de personas o proyectos distintos.

La [política de datos estructurados de Google](https://developers.google.com/search/docs/appearance/structured-data/sd-policies) exige que el marcado represente el contenido visible. Un JSON-LD sintácticamente válido no acredita experiencia, no verifica las afirmaciones del artículo y no asegura una presentación enriquecida. Tampoco debe utilizarse para declarar una empresa, valoración de usuarios o credencial inexistente.

La autoría merece una revisión específica. Atribuye el texto a quien lo preparó y declara las fuentes y pruebas empleadas. Si corresponde al equipo editorial, esa es la autoría correcta y no hay que presentarlo como una experiencia personal del propietario. La [guía sobre contenido útil y fiable](https://developers.google.com/search/docs/fundamentals/creating-helpful-content) invita a revisar quién creó el contenido, cómo lo produjo y con qué finalidad. Es una manera más útil de evaluar la confianza que intentar obtener una puntuación única de E-E-A-T, que Google no define como factor individual de clasificación.

## Laboratorio: inspeccionar tres HTML públicos

La diferencia entre una ficha de proyectos, un artículo y un directorio de aprendizaje se puede comprobar antes incluso de ejecutar JavaScript. El 1 de enero de 2027 se realizó una observación sobre tres URLs públicas del ecosistema de Osman Jimenez con Python 3.12.16. No se utilizaron cuentas privadas de analítica ni se solicitó a un generador que citara el dominio.

El programa siguiente realiza tres peticiones GET con una cabecera de cliente convencional y usa exclusivamente la biblioteca estándar. Lee los H1, la declaración canonical, las directivas robots y los tipos JSON-LD de primer nivel o dentro de un grafo. Comprueba la presencia del tipo de entidad esperado en cada página.

```python title="auditar_html.py"
import json
from html.parser import HTMLParser
from urllib.request import Request, urlopen

class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.h1 = 0
        self.canonical = []
        self.robots = []
        self.ld = []
        self.in_ld = False

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "h1":
            self.h1 += 1
        if tag == "link" and a.get("rel") == "canonical":
            self.canonical.append(a["href"])
        if tag == "meta" and a.get("name") == "robots":
            self.robots.append(a.get("content", ""))
        if tag == "script" and a.get("type") == "application/ld+json":
            self.in_ld = True
            self.ld.append("")

    def handle_data(self, data):
        if self.in_ld:
            self.ld[-1] += data

    def handle_endtag(self, tag):
        if tag == "script":
            self.in_ld = False

    def types(self):
        for block in self.ld:
            obj = json.loads(block)
            nodes = obj if isinstance(obj, list) else obj.get("@graph", [obj])
            for n in nodes:
                kind = n.get("@type", [])
                yield from [kind] if isinstance(kind, str) else kind

pages = {
    "proyectos": ("https://osmanjimenez.dev/proyectos/", "Person"),
    "articulo": (
        "https://blog.osmanjimenez.dev/posts/"
        "seo-tecnico-portales-editoriales-estaticos/",
        "BlogPosting",
    ),
    "rutas": ("https://blog.osmanjimenez.dev/rutas/", "CollectionPage"),
}

for name, (url, expected) in pages.items():
    page = Page()
    with urlopen(Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=20) as r:
        status = r.status
        final = r.url
        xrobots = r.headers.get("X-Robots-Tag", "")
        page.feed(r.read().decode("utf-8"))
    kinds = sorted(set(page.types()))
    directives = ",".join([*page.robots, xrobots]).lower()
    assert status == 200 and final == url
    assert page.canonical == [url] and page.h1 == 1
    assert expected in kinds
    assert "noindex" not in directives and "nosnippet" not in directives
    assert "max-snippet:0" not in directives.replace(" ", "")
    print(name, status, page.h1, "canonical=OK", expected)
```

En la ejecución, las tres respuestas fueron HTTP 200, conservaron la URL solicitada y superaron las comprobaciones. Esta es la salida resumida:

| Página | HTTP | H1 | Canonical | Tipo comprobado |
|---|---:|---:|---|---|
| [Índice de proyectos](https://osmanjimenez.dev/proyectos/) | 200 | 1 | Autorreferente | Person |
| Artículo sobre SEO técnico | 200 | 1 | Autorreferente | BlogPosting |
| [Rutas de aprendizaje](https://blog.osmanjimenez.dev/rutas/) | 200 | 1 | Autorreferente | CollectionPage |

Al examinar el grafo del índice de proyectos se encontró un nodo Person con el identificador `https://osmanjimenez.dev/#person`. En el artículo de SEO, el objeto BlogPosting atribuye la publicación a «Equipo Editorial» y enlaza su página de autor. Son observaciones puntuales del HTML transmitido, no una comprobación de cómo un buscador reconcilia entidades.

El directorio de rutas organiza los artículos en recorridos temáticos. Ese tipo de navegación aporta una utilidad diferente de la cronología del blog: una persona puede seguir una secuencia sobre un área de ingeniería. No hace falta transformar esa colección en una cadena de preguntas artificiales para explicar qué contiene.

:::note
Este script no sigue robots.txt, no analiza la semántica completa del grafo ni simula Googlebot. Tampoco inspecciona la selección real de canonical en un índice, la representación visual tras cargar JavaScript, la configuración de Search Console o las citas de una respuesta generada. Si falla un día, investiga la URL antes de atribuirlo a una pérdida de posicionamiento.
:::

## Medir respuestas generativas sin confundir citas, tráfico y calidad

Las métricas deben corresponder al fenómeno que queremos observar. La [documentación del informe de rendimiento de IA generativa de Search Console](https://support.google.com/webmasters/answer/16984139) describe las impresiones, clics y CTR de las funciones AI Overviews y AI Mode consideradas por ese informe. Puede no aparecer si las impresiones son insuficientes, entre otras causas. No representa todo el tráfico del asistente Gemini, ni el de otros buscadores.

En Bing, [AI Performance en Webmaster Tools](https://blogs.bing.com/webmaster/2026/2/Introducing-AI-Performance-in-Bing-Webmaster-Tools-Public-Preview/) introdujo un recuento agregado de citas y datos por página relativos a las experiencias compatibles. Su [ampliación de junio de 2026](https://blogs.bing.com/search/2026/6/New-AI-Visibility-Insights-in-Bing-Webmaster-Tools-Intents-Topics-Citation-Share-Compare/) añadió agrupaciones temáticas, comparación temporal y cuota de citas por consulta de recuperación. Microsoft distingue esta última de la cuota de tráfico y de una clasificación de calidad.

Separa los registros en lugar de sumar resultados incompatibles:

- Impresiones y clics orgánicos por página y periodo.
- Impresiones de las funciones de IA de Google cuando el informe esté disponible.
- Citas observadas en Bing, con el alcance concreto de su reporte.
- Acciones útiles de los lectores que llegan al portal, si se pueden medir respetando sus preferencias de privacidad.

Una cita no equivale a una visita ni acredita corrección. Si faltan observaciones, registra «sin datos suficientes», no ausencia confirmada de menciones.

Para estudiar atribución cualitativa, selecciona un conjunto pequeño de preguntas propias del portal, por ejemplo doce tareas reales que las publicaciones cubren. Anota la fecha, el idioma, el servicio y las opciones utilizadas. Registra por separado si aparece un enlace, si la afirmación asociada está respaldada por esa página y si la respuesta conserva sus restricciones técnicas. Si no aparece una respuesta generada, clasifica ese caso como no observado, no como una cita perdida. Es una propuesta de evaluación futura, no una medición ejecutada de este sitio.

## Una rutina editorial antes de publicar

Empieza por problemas importantes de la audiencia. Identifica una limitación o afirmación pendiente, añade una prueba con su entorno y referencias pertinentes; verifica después que la página pública entrega esa información.

Evita generar preguntas frecuentes por cuotas o una URL para cada sinónimo. Responde una duda nueva en su contexto; crea otro documento si exige un procedimiento distinto. La [política de spam de Google](https://developers.google.com/search/docs/essentials/spam-policies) incluye la creación a escala orientada principalmente a manipular los resultados, con independencia de la herramienta utilizada.

La incorporación de automatización obliga a revisar también las afirmaciones y metadatos, no solo la sintaxis. El artículo sobre [automatización editorial con agentes de IA sin CMS](https://blog.osmanjimenez.dev/posts/automatizacion-editorial-agentes-ia-sin-cms/) presenta una arquitectura para organizar ese trabajo. Una buena canalización favorece la revisión y publicación responsable; no sustituye la comprobación de los hechos.

SEO aporta la infraestructura de descubrimiento; AEO ayuda a diseñar respuestas completas; GEO invita a observar su representación en sistemas de síntesis. La visibilidad requiere medición posterior. La utilidad y trazabilidad pueden comprobarse al preparar la página, incluso cuando nadie la ha citado todavía.
