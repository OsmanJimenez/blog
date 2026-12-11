Para crear diagramas de arquitectura de software gratis sin caer en herramientas con marcas de agua o límites de exportación, el criterio decisivo no es cuál tiene más iconos, sino **cómo va a vivir y mantenerse ese diagrama después de dibujarlo**. En la práctica, todas las opciones gratuitas sólidas se agrupan en tres familias: **editores visuales precisos** (`diagrams.net`), **pizarras colaborativas para diseño rápido** (`Excalidraw`) y **diagramas como código** (`Mermaid`, `PlantUML`, `Structurizr` y `D2`), ideales para vivir dentro de Git junto al código fuente.

Muchos equipos cometen el error de elegir una herramienta visual compleja para documentación técnica viva: el diagrama queda excelente el primer día, pero seis meses después nadie actualiza el archivo porque abrirlo y recolocar flechas resulta tedioso. Elegir la herramienta adecuada según la audiencia y la frecuencia de cambio evita que la documentación quede obsoleta en cuestión de semanas.

## Comparativa de herramientas gratuitas por caso de uso

| Herramienta | Tipo | Costo real | Formatos de exportación | Mejor uso |
| --- | --- | --- | --- | --- |
| **diagrams.net (draw.io)** | Editor visual (web y escritorio) | 100 % gratis y open source | `.drawio`, SVG, PNG, PDF, XML | Infraestructura cloud (AWS/GCP/Azure), redes, topologías detalladas |
| **Mermaid** | Diagramas como código | 100 % gratis (MIT) | Render nativo en Markdown, SVG, PNG | READMEs, GitHub, GitLab, wikis, ADR y documentación viva |
| **Excalidraw** | Pizarra colaborativa | Gratis (web/self-hosted); Plus opcional | `.excalidraw`, SVG, PNG | Sesiones de diseño en vivo, *brainstorming*, entrevistas de arquitectura |
| **PlantUML** | Diagramas como código | 100 % gratis (GPL/MIT) | SVG, PNG, PDF, ASCII | Diagramas UML rigurosos (secuencia, componentes, despliegue, C4-PlantUML) |
| **Structurizr (DSL + Lite)** | Modelado C4 como código | DSL y CLI open source; Lite gratuito | Vistas C4, SVG, PNG, PlantUML, Mermaid | Arquitectura multi-nivel con modelo único (C4: Contexto, Contenedores, Componentes) |
| **D2** | Diagramas como código | Motor core open source (MPL 2.0) | SVG, PNG, PDF | Diagramas técnicos limpios con auto-layout moderno y soporte SQL/iconos |

## 1. diagrams.net (draw.io): control visual total sin muros de pago

**diagrams.net** es el estándar gratuito cuando necesitas control milimétrico sobre la posición de cada bloque, librerías oficiales de iconos de nube (AWS, Azure, Google Cloud, Kubernetes, Cisco) y exportación limpia sin restricciones.

### Ventajas clave
- **Privacidad y propiedad del archivo:** no te obliga a crear cuenta. Puedes guardar directamente en disco local, en tu repositorio de GitHub/GitLab o en Google Drive/OneDrive.
- **Formato híbrido editable (`.drawio.svg` o `.drawio.png`):** permite exportar una imagen SVG o PNG que se visualiza en cualquier visor y que al mismo tiempo incrusta el XML editable del diagrama. Así cualquiera puede abrir el archivo con `diagrams.net` (o con la extensión oficial de VS Code) y modificarlo sin perder la fuente.
- **Sin límites artificiales:** no restringe número de figuras ni páginas.

Es la opción recomendada para **diagramas de infraestructura cloud, topologías de red y documentación entregable a clientes** donde la estética visual y los iconos estandarizados importan.

## 2. Mermaid: diagramas vivos dentro de Markdown y GitHub

**Mermaid** se ha convertido en el lenguaje de facto para documentación técnica en repositorios porque GitHub, GitLab, Notion, Obsidian y gran parte de los generadores estáticos lo renderizan directamente desde bloques de código Markdown.

```mermaid
flowchart LR
    U[Cliente Web] -->|HTTPS| CF[Cloudflare Edge / WAF]
    CF -->|Proxy| API[API Gateway / Workers]
    API --> AUTH[Servicio de Identidad]
    API --> DB[(Base de Datos)]
    API --> Q[[Cola de Eventos]]
    Q --> W[Worker Asíncrono]
```

### Por qué funciona tan bien en equipos de ingeniería
- **Versionado nativo en Pull Requests:** si agregas un nuevo microservicio o cambias una cola de mensajes, actualizas tres líneas de texto en el mismo *commit* donde modificaste el código.
- **Cubre el 80 % de las necesidades diarias:** soporta diagramas de flujo (`flowchart`), secuencia (`sequenceDiagram`), entidad-relación (`erDiagram`), estados (`stateDiagram-v2`) y clases (`classDiagram`).
- **Barrera de entrada mínima:** cualquier desarrollador entiende la sintaxis en cinco minutos sin instalar Java ni binarios externos.

Si documentas una base de código modular —por ejemplo al explicar capas y adaptadores como en [arquitectura hexagonal en frontend sin sobreingeniería](/posts/arquitectura-hexagonal-frontend-sin-sobreingenieria/)—, incluir un bloque Mermaid junto a los registros de decisión (ADR) mantiene sincronizados el diseño y la implementación.

## 3. Excalidraw: rapidez y claridad para pensar en voz alta

**Excalidraw** adopta deliberadamente un estilo de trazo a mano alzada. Esa decisión estética tiene un efecto psicológico muy útil en reuniones de diseño: comunica que el diagrama es un **borrador abierto a discusión**, lo que invita a cuestionar supuestos antes de escribir código, en lugar de dar la falsa impresión de una especificación cerrada.

### Cuándo usarlo
- Sesiones colaborativas en tiempo real con enlace compartido (cifrado de extremo a extremo en la versión web).
- Entrevistas técnicas de diseño de sistemas.
- Esquemas conceptuales rápidos para artículos técnicos o presentaciones.

Además, dispone de una biblioteca comunitaria gratuita con iconos de arquitectura, contenedores, bases de datos y flujos, y una extensión para VS Code que permite guardar archivos `.excalidraw.svg` dentro del repositorio.

## 4. PlantUML: rigor UML y secuencias complejas

Cuando los diagramas de secuencia tienen múltiples participantes, bloques condicionales (`alt`/`else`), bucles, notas laterales o necesitas generar diagramas de componentes UML formales con el ecosistema **C4-PlantUML**, **PlantUML** sigue ofreciendo una expresividad que Mermaid aún no iguala en ciertos detalles.

```text title="checkout-sequence.puml"
@startuml
actor Usuario
participant "Frontend SPA" as Web
participant "API Pedidos" as Api
queue "Cola Pagos" as Queue
database "PostgreSQL" as Db

Usuario -> Web : Confirmar pedido
Web -> Api : POST /v1/orders
Api -> Db : INSERT order (pending)
Api -> Queue : Publicar OrderCreated
Api --> Web : 202 Accepted (orderId)
Web --> Usuario : Mostrar estado en proceso
@enduml
```

Su principal contrapartida es la dependencia de Java y Graphviz para renderizar en local (aunque puedes usar la imagen Docker oficial o un servidor PlantUML interno para evitar instalar dependencias en cada máquina).

## 5. Structurizr y el modelo C4: un solo modelo, múltiples vistas

En sistemas medianos o grandes, el mayor problema de dibujar diagramas sueltos es la **inconsistencia**: renombras un servicio en el diagrama de contexto pero olvidas actualizarlo en el diagrama de contenedores y en el de despliegue.

**Structurizr** (creado por Simon Brown, autor del modelo C4) resuelve esto separando el **modelo** de las **vistas**. Describes personas, sistemas, contenedores y relaciones una sola vez en un archivo `workspace.dsl`, y Structurizr genera automáticamente todas las vistas coherentes entre sí:

```text title="workspace.dsl"
workspace "Plataforma Editorial" "Arquitectura general en modelo C4" {
    model {
        lector = person "Lector" "Consulta artículos técnicos desde navegador."
        plataforma = softwareSystem "Portal Editorial" "Sitio estático con búsqueda local." {
            web = container "Sitio Estático" "Generado con Astro y Pagefind" "HTML/CSS/JS"
            cdn = container "Edge CDN" "Distribución global y TLS" "Cloudflare"
        }

        lector -> cdn "Visita mediante HTTPS"
        cdn -> web "Sirve activos estáticos"
    }

    views {
        systemContext plataforma "Contexto" {
            include *
            autoLayout
        }
        container plataforma "Contenedores" {
            include *
            autoLayout
        }
    }
}
```

Puedes ejecutar **Structurizr Lite** localmente con un contenedor Docker sin costo alguno para navegar interactivamente por las vistas, o exportar el modelo hacia PlantUML y Mermaid desde la CLI oficial.

## 6. D2: diagramas declarativos modernos con diseño limpio

**D2** (*Declarative Diagramming*) es una alternativa moderna en la categoría de diagramas como código. Su sintaxis resulta muy legible, permite anidar contenedores de forma natural, soporta tablas SQL, clases e iconos externos, y produce archivos SVG visualmente más limpios por defecto que los diseños clásicos de Graphviz.

```text title="architecture.d2"
direction: right

cliente: Navegador {
  shape: person
}

edge: Cloudflare Edge {
  waf: WAF y TLS
  worker: API Worker
  waf -> worker
}

datos: Persistencia {
  db: Base de Datos {
    shape: cylinder
  }
  cache: Caché KV {
    shape: stored_data
  }
}

cliente -> edge.waf: HTTPS
edge.worker -> datos.cache: Lectura rápida
edge.worker -> datos.db: Escrituras y consultas
```

Con un solo comando (`d2 architecture.d2 architecture.svg`) generas un SVG listo para incrustar en documentación o portales estáticos, y puedes integrarlo fácilmente en un flujo de compilación automática.

## Reglas prácticas para que tus diagramas realmente se entiendan

La herramienta importa menos que la claridad visual. Antes de publicar o compartir cualquier diagrama de arquitectura, aplica estas cinco reglas:

1. **Un solo nivel de abstracción por diagrama:** no mezcles usuarios finales, balanceadores de carga, tablas SQL y clases TypeScript en el mismo lienzo. Sigue la separación del modelo C4 (Contexto → Contenedores → Componentes).
2. **Etiqueta siempre las flechas con protocolo y dirección:** una flecha sin texto no dice si es una llamada síncrona `HTTPS/REST`, una lectura `SQL`, un evento asíncrono o una consulta `DNS`. Si el flujo involucra despliegue estático o proxies perimetrales, documenta explícitamente los saltos (por ejemplo, cómo se conectan [Cloudflare y GitHub Pages en un dominio personalizado](/posts/configurar-dominio-personalizado-cloudflare-github-pages/)).
3. **Incluye título y leyenda cuando uses colores o formas:** nunca asumas que quien lee el diagrama recuerda qué significa un rectángulo punteado o un bloque naranja.
4. **Usa SVG para documentación web y texto fuente en Git:** los PNG pixelados son difíciles de leer en pantallas HiDPI y casi imposibles de mantener cuando cambia la arquitectura.
5. **Limita la densidad:** si un diagrama supera los 12–15 nodos y las flechas comienzan a cruzarse en todas direcciones, divídelo en dos vistas más enfocadas en lugar de reducir el tamaño de la fuente.

:::tip
Si no sabes por dónde empezar hoy mismo: adopta **Excalidraw** para explorar ideas en pizarra, **Mermaid** (o **D2**) para la documentación viva dentro de Git, y **diagrams.net** cuando necesites entregables visuales de infraestructura cloud con iconos oficiales.
:::
