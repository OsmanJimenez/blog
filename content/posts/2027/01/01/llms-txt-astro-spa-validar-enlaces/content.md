Una tienda puede tener miles de productos, un portafolio cientos de fichas y una documentación técnica varias versiones de una API. Cuando un agente con acceso web necesita responder una pregunta concreta, descargar toda esa información no suele ser la mejor estrategia. Necesita saber dónde está la fuente adecuada, qué describe y qué relación tiene con el resto del sitio.

**El archivo `llms.txt` es un índice editorial en Markdown para agentes que decidan consultarlo.** No es una orden para que un modelo aprenda tu sitio, ni una garantía de aparición en respuestas generativas. En esta guía veremos el formato v2.1 de noviembre de 2026, cómo publicarlo en Astro y en una aplicación de página única (SPA), y cómo comprobar desde fuera que devuelve texto real y apunta a documentos cuya URL preferida es coherente.

La diferencia entre un archivo útil y otro meramente decorativo no está en su tamaño, sino en la precisión de sus enlaces, la selección de fuentes y su mantenimiento junto al contenido público. Al final puedes reproducir una comprobación HTTP que se ejecutó sobre dos sitios reales: el portafolio y el blog de Osman Jimenez.

## Qué problema resuelve llms.txt y cuál no

En el diseño propuesto por [Jeremy Howard](https://llmstxt.org/), un cliente lee el índice, identifica las entradas relacionadas con su tarea y solicita únicamente los documentos de interés. El detalle no tiene que estar duplicado en el índice. Una ficha técnica explica una biblioteca; un artículo documenta una prueba; una página de política indica condiciones. Cada recurso mantiene su propio contenido.

Es útil imaginar un agente de código que investiga si una versión de una biblioteca permite personalizar una función. Un índice puede apuntarle al manual correcto, mientras que descargar una página principal con veinte tarjetas de navegación no basta para responder. De manera similar, un asistente que responde sobre un portafolio debería llegar a la ficha del proyecto y no atribuirle características deducidas del nombre.

El consumidor decide si utiliza este mecanismo. Puede ignorarlo, seguir otras fuentes o disponer de un sistema de búsqueda propio. La presencia del archivo no prueba que ningún agente lo haya descargado. Tampoco es un mecanismo para imponer instrucciones al modelo: su contenido es información externa, no una autoridad sobre la tarea, los permisos o las preferencias del usuario.

### La postura oficial de Google Search

La [guía de Google sobre optimización para funciones generativas](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide) afirma que Search no usa estos archivos especiales para sus sistemas de búsqueda, incluidas sus funciones generativas. Google puede descubrir e indexar archivos de distintos formatos; eso no equivale a otorgarles un tratamiento especial. Elaborar `llms.txt` para otros consumidores es una decisión perfectamente compatible con mantener buenas prácticas de SEO.

| Recurso | Función | Qué no demuestra |
| --- | --- | --- |
| `robots.txt` | Comunica reglas de rastreo a clientes que las respeten | Que una URL sea privada o esté fuera del índice |
| Sitemap | Facilita descubrir URLs preferidas e indexables | Que todas se rastreen o indexen |
| Canonical | Señala una URL preferida para contenido equivalente | Que Google elija necesariamente esa versión |
| `llms.txt` | Orienta a consumidores interesados en fuentes concretas | Que modelos o buscadores lo usen |
| HTML semántico | Presenta contenido y vínculos accesibles | Posición o citación garantizada |

Estas funciones son complementarias. Consulta la [documentación de robots.txt](https://developers.google.com/search/docs/crawling-indexing/robots/intro), la [guía de sitemaps](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap) y las [reglas de canonicalización](https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls). No conviertas una lista de recomendaciones en un control de acceso. Los recursos confidenciales requieren autorización real: una cuenta, una política de acceso o una ruta no publicada.

## El formato v2.1: un índice, no un volcado del sitio

La propuesta mantiene una estructura sencilla y unas convenciones que permiten analizar el archivo con herramientas. Su [historial de cambios](https://llmstxt.org/changes.html) sitúa v2 en agosto de 2026 y v2.1 en noviembre del mismo año. No se trata de una versión de Markdown ni de un protocolo HTTP negociado mediante una cabecera.

- El encabezado inicial de nivel uno identifica el sitio o proyecto. Es la única sección obligatoria.
- Una cita Markdown breve puede resumir el propósito y el alcance.
- En la zona introductoria, `Base URL:` es una directiva opcional de v2.1 para resolver enlaces relativos.
- Los detalles introductorios pueden organizarse usando párrafos y títulos de nivel tres o inferiores.
- Las secciones de nivel dos agrupan recursos; admiten una introducción breve seguida de enlaces Markdown, con una descripción opcional después de cada enlace.
- Los enlaces a recursos externos se expresan de forma absoluta.

Este ejemplo usa un dominio reservado para documentación. Las rutas son ilustrativas y no representan un despliegue existente.

  ```markdown title="llms.txt"
  # Biblioteca de componentes

  > Documentación de interfaces, accesibilidad y ejemplos públicos.

  Base URL: https://example.com/docs/

  ### Alcance

  La documentación enlazada corresponde a la edición estable.
  Los ejemplos incluyen explicaciones y limitaciones.

  ## Uso

  Recursos para integrar los componentes.

  - [Instalación](install.md): Requisitos y primer ejemplo.
  - [Formularios](forms.md): Estados y validación accesible.

  ## Referencias

  - [Versiones](https://example.com/releases/): Cambios públicos.
  ```

El enlace relativo `forms.md` se resolvería contra `https://example.com/docs/`, incluso si alguien copia el archivo desde otro lugar. Si falta la directiva, la base es la URL desde la que se obtuvo el archivo. La propuesta contempla normalizar la barra final de la base. No concatentes cadenas a mano: usa el constructor `URL` en JavaScript o una función equivalente.

El nombre `Optional` ya no tiene una interpretación mecánica especial desde v2. Puedes mantener una sección secundaria con ese nombre si ayuda a lectores, pero no asumir que un cliente omitirá automáticamente sus enlaces.

### Índices por subruta y documentos Markdown

Un archivo en `/docs/llms.txt` describe el contenido bajo `/docs/`; si coincide con uno en la raíz, la propuesta favorece al más específico. Esto es conveniente cuando una SPA tiene módulos realmente diferenciados o un proyecto vive dentro de un subdirectorio de alojamiento estático.

Desde v2 se contemplan variantes Markdown de páginas y mecanismos de descubrimiento con relaciones de enlace. Para una página HTML puedes señalar su representación Markdown mediante `rel="alternate"` y `type="text/markdown"`; la relación `describedby` puede indicar el índice pertinente. También se pueden emitir como relaciones en la cabecera HTTP `Link`. No anuncies una variante que no existe.

Un portafolio con fichas HTML accesibles puede comenzar enlazando esas fichas. No hay obligación técnica de crear una copia Markdown de cada página en el primer día. Si ofreces dos representaciones, ambas deberían partir del mismo documento: evitar que la copia para máquinas contenga fechas, condiciones o capacidades distintas de las que leería una persona.

## Implementación en Astro: manual o derivada de una fuente editorial

Astro copia los archivos del directorio `public/` al resultado de compilación sin procesarlos, según su [referencia de importaciones y recursos](https://docs.astro.build/en/guides/imports/). Un sitio de pocas páginas puede mantener `public/llms.txt` como cualquier otro archivo revisado en el control de versiones. Es una alternativa que no requiere adaptador, base de datos ni un servidor de aplicación.

El inconveniente aparece al publicar contenido con frecuencia. Si una colección editorial ya controla qué entradas están publicadas, sus títulos y sus URLs, duplicar esa selección en un texto escrito a mano abre una segunda fuente de verdad. Una opción es usar un endpoint de Astro generado durante la compilación, como describe su [documentación de endpoints](https://docs.astro.build/en/guides/endpoints/).

En el siguiente ejemplo autocontenido los registros son ficticios. Se filtran los borradores, se construye la URL absoluta y se publica texto. En un proyecto real, reemplaza la lista por el servicio editorial que también consume el archivo de artículos.

```ts title="src/pages/llms.txt.ts"
import type { APIRoute } from "astro";

const records = [
  {
    title: "Guía pública",
    path: "/docs/guide/",
    summary: "Conceptos y primer ejemplo.",
    published: true,
  },
  {
    title: "Próxima guía",
    path: "/docs/upcoming/",
    summary: "Todavía no publicada.",
    published: false,
  },
];

const origin = "https://example.com";

function oneLine(s: string): string {
  return s.replace(/[\r\n]/g, " ").trim();
}

export const prerender = true;
export const GET: APIRoute = () => {
  const items = records
    .filter((item) => item.published)
    .map((item) => {
      const name = oneLine(item.title)
        .replace(/[\[\]\\]/g, "\\$&");
      const url = new URL(item.path, origin);
      return `- [${name}](${url.href}): ${oneLine(item.summary)}`;
    });

  const body = [
    "# Biblioteca de componentes",
    "",
    "> Documentación pública de la edición estable.",
    "",
    "## Guías",
    "",
    ...items,
    "",
  ].join("\n");

  return new Response(body, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
};
```

Como control aislado, se ejecutó el cuerpo de este endpoint en Node.js 24.24.0, retirando únicamente las anotaciones de tipo. La respuesta fue 200, texto UTF-8 y 172 bytes; contenía la guía pública y excluía el borrador. Esta prueba verifica la lógica, no sustituye un build de Astro.

Con la salida estática, Astro produce el archivo durante el build. La cabecera del endpoint expresa el tipo de representación; en un despliegue de archivos estáticos, es el servidor de producción o CDN quien finalmente decide cómo servir esos bytes. Inspecciona el resultado publicado. Un test de desarrollo local no detecta una regla de alojamiento incorrecta.

El ejemplo presupone rutas relativas controladas por el equipo. Si tu índice incluye contenido aportado por usuarios, valida los protocolos, los orígenes autorizados y la sintaxis antes de serializar. No uses descripciones sin escapar que puedan introducir nuevas secciones o enlaces con otro significado. Tampoco hagas públicos estados de borrador, URLs con credenciales, identificadores privados ni enlaces temporales de descarga.

En un blog podemos ordenar por categoría, incluir una entrada de archivo general y elegir una muestra acotada de artículos pertinentes. La publicación programada introduce una consideración adicional: usa la misma regla de elegibilidad temporal que emplea el resto del sitio. El índice no debería anunciar un artículo que todavía no tiene una ficha pública.

## Implementación en una SPA: cuidado con el fallback HTML

En una aplicación Angular, React, Vue o Svelte empaquetada como SPA, el archivo no necesita formar parte del router de cliente. Debe ser un recurso independiente, accesible mediante una solicitud HTTP sin ejecutar JavaScript. Por ejemplo, Vite documenta que su [directorio `public`](https://vite.dev/guide/assets.html#the-public-directory) conserva los nombres de los archivos en la salida de producción.

En el alojamiento común de SPA, una petición a una ruta desconocida puede devolver `index.html` para que el router resuelva la navegación. Esa estrategia puede generar una falsa prueba de éxito: abrir `/llms.txt` y recibir HTTP 200, pero con la aplicación HTML en lugar del índice.

La solución concreta depende de la plataforma, pero el criterio es universal. Publica el archivo como recurso estático, garantiza que el alojamiento busque el recurso antes de aplicar el fallback, y verifica la respuesta final. Una ruta no encontrada debería seguir comportándose según las reglas de la aplicación, sin convertir los recursos de texto conocidos en páginas HTML.

La [guía de Google sobre JavaScript y SEO](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics) explica la diferencia entre obtener HTML, renderizar JavaScript e indexar. `llms.txt` no modifica esos pasos. Si las fichas son importantes para una persona o un cliente sin renderizador, prioriza HTML significativo, URLs de detalle y una estrategia de renderizado estático o de servidor cuando resulte apropiada.

Si el problema está en una caché que sigue entregando una versión antigua del archivo, revisa primero las cabeceras y la política de invalidación. Esta guía sobre [variantes HTTP y claves de caché](/posts/http-vary-variantes-clave-cache/) ayuda a entender cómo una CDN puede reutilizar representaciones. No introduzcas una dimensión de caché inventada solo porque el consumidor sea un agente. Si las pruebas pasan en red pero fallan al navegar, lee también el análisis del [precache y las redirecciones de service workers](/posts/service-worker-precache-redireccion-navegacion-offline/).

## Laboratorio reproducible: respuestas reales y URLs canónicas

La comprobación utiliza solo peticiones GET a los archivos públicos. No modifica los sitios, no identifica al cliente como Googlebot y no accede a sus registros privados. Selecciona cuatro URLs presentes en cada índice.

Su objetivo es comprobar tres propiedades distintas: el transporte HTTP, la representación de texto y la correspondencia entre la URL enlazada y `rel="canonical"` del HTML devuelto. Un índice correcto puede contener enlaces externos o no HTML; este laboratorio elige deliberadamente ocho documentos HTML para comprobar su canonicalización.

```python title="check_llms.py"
from urllib.request import Request, urlopen
from urllib.parse import urljoin
from html.parser import HTMLParser
import re

class CanonicalLinks(HTMLParser):
    def __init__(self):
        super().__init__()
        self.canonical = []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if (
            tag == "link"
            and "canonical" in a.get("rel", "").lower().split()
        ):
            self.canonical.append(a.get("href", ""))

def fetch(url):
    request = Request(url, headers={
        "User-Agent": "Mozilla/5.0 (compatible; editorial-link-check/1.0)"
    })
    with urlopen(request, timeout=30) as response:
        return (
            response.status, response.geturl(),
            response.headers, response.read()
        )

samples = {
    "https://osmanjimenez.dev/llms.txt": [
        "/", "/experiencia/", "/proyectos/", "/proyectos/atralume/"
    ],
    "https://blog.osmanjimenez.dev/llms.txt": [
        "/", "/posts/", "/editorial-policy/",
        "/posts/rag-contexto-largo-lost-in-the-middle/"
    ],
}

for source, paths in samples.items():
    status, final, headers, raw = fetch(source)
    assert status == 200 and final == source
    assert headers.get_content_type() == "text/plain"
    text = raw.decode("utf-8-sig")
    assert text.splitlines()[0].startswith("# ")
    urls = re.findall(r"^\s*-\s+\[[^\]]+\]\(([^)]+)\)", text, re.M)
    base_match = re.search(r"^Base URL:\s*(\S+)$", text, re.M)
    base = base_match.group(1).rstrip("/") + "/" if base_match else final
    links = {urljoin(base, u) for u in urls}
    print(source, status, headers.get_content_type(),
          len(raw), len(urls), len(links))

    for path in paths:
        target = urljoin(source, path)
        assert target in links
        code, dest, h, html = fetch(target)
        parser = CanonicalLinks()
        parser.feed(html.decode("utf-8", errors="replace"))
        canonicals = [urljoin(dest, u) for u in parser.canonical]
        assert code == 200 and dest == target
        assert h.get_content_type() == "text/html"
        assert canonicals == [target]
        print(path, "200 y canonical coincide")
```

La expresión regular cuenta vínculos de una forma concreta: listas Markdown simples que aparecen en estos dos archivos. No es un parser v2.1 completo; no interpreta todos los escapes, títulos opcionales ni URLs con paréntesis. Para validar índices arbitrarios, usa un parser de Markdown y comprueba también la estructura de las secciones. Los destinos que se visitan están fijados explícitamente, de manera que el programa no sigue indiscriminadamente URLs extraídas de contenido externo.

### Resultados observados

La consulta se realizó el 1 de enero de 2027, antes de la publicación de este artículo. Las cifras corresponden al cuerpo HTTP recibido, sin convertirlo a HTML ni asumir que ambos índices han de tener el mismo tamaño en futuros despliegues.

| Índice | Estado | Tipo con juego de caracteres | Bytes | Entradas detectadas | URLs únicas |
| --- | --- | --- | ---: | ---: | ---: |
| [Portafolio](https://osmanjimenez.dev/llms.txt) | 200 | `text/plain; charset=utf-8` | 11.498 | 41 | 38 |
| [Blog](https://blog.osmanjimenez.dev/llms.txt) | 200 | `text/plain; charset=utf-8` | 10.468 | 41 | 41 |

Las ocho páginas elegidas devolvieron HTTP 200 sin cambio de URL final, contenido HTML y una única declaración canonical coincidente con la URL solicitada. En el portafolio comprobamos inicio, experiencia, proyectos y la ficha pública de Atralume. En el blog comprobamos inicio, archivo de artículos, política editorial y el artículo sobre [RAG y posición de la evidencia](/posts/rag-contexto-largo-lost-in-the-middle/).

La diferencia entre número de entradas y número de URLs únicas del portafolio indica repeticiones en esa extracción: inicio, experiencia y proyectos aparecieron dos veces. No implica necesariamente un error de contenido: un recurso puede aparecer en más de una sección temática. Sí invita a valorar si esa repetición añade contexto o si se puede ahorrar espacio con una referencia mejor organizada.

:::note
La prueba no mide indexación, incremento de tráfico, entrenamiento, calidad de respuestas ni adopción de llms.txt por un proveedor. Tampoco certifica todos los enlaces de los índices: valida las ocho URLs HTML seleccionadas. No se consultó Search Console.
:::

## Mantener el índice como parte de la calidad del sitio

Una buena integración convierte esta comprobación en una puerta del pipeline. En la compilación verifica que exista el archivo, que el contenido comience con el título esperado y que cada entrada salga de datos publicados. En el despliegue comprueba que el tipo de contenido y las URLs preferidas siguen siendo correctos. Una tarea periódica de comprobación de enlaces puede detectar cambios fuera del repositorio, sin confundir indisponibilidad temporal con un borrado definitivo.

Conviene separar los documentos de HTML y Markdown, los enlaces externos y los recursos especiales. No tiene sentido exigir una etiqueta canonical HTML dentro de un archivo de texto. Y cuando una URL redirige a otra, hay que evaluar si el índice debe actualizarse a la definitiva, no contar el 200 posterior a la redirección como si las dos direcciones fueran idénticas.

Revisa los textos con la misma exigencia editorial que los títulos visibles. Describe lo que hay, no lo que algún día habrá. Si una API o una aplicación funciona sin conexión, enlaza la explicación concreta de esa capacidad. Si una política cambia, la información de referencia debe cambiar con ella. Un índice pequeño que conduce a evidencia mantenida vale más que cientos de enlaces poco claros.

La idea es ofrecer una puerta más a un sitio bien organizado. No sustituir el contenido, el sitemap, las rutas, las políticas de rastreo o la observabilidad de quien lo opera.
