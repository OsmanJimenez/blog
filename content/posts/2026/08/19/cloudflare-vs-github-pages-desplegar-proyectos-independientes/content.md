Al publicar un sitio estático, documentación técnica, portafolio o proyecto independiente, elegir entre **GitHub Pages** y el ecosistema de **Cloudflare** (tanto **Cloudflare Pages** como **Cloudflare Workers Static Assets**) suele reducirse a la pregunta equivocada: "¿cuál es mejor?". Ambas ofrecen modalidades gratuitas muy sólidas, pero sus **condiciones de uso comercial, límites técnicos y margen de evolución** responden a necesidades distintas.

## Tres opciones reales, no dos

Antes de comparar cuotas conviene distinguir las tres plataformas actuales:

1. **GitHub Pages:** servicio de alojamiento estrictamente estático integrado directamente en repositorios de GitHub, con despliegue mediante GitHub Actions (`actions/deploy-pages`) y distribución sobre CDN Fastly.
2. **Cloudflare Pages:** plataforma orientada a sitios estáticos y *full-stack* en el borde (con *Pages Functions*), previsualizaciones automáticas por *pull request* y despliegue directo desde Git o CLI (`wrangler pages deploy`).
3. **Cloudflare Workers Static Assets:** evolución recomendada por Cloudflare para nuevos proyectos que combinan activos estáticos con código de Workers (SSR, APIs ligeras, KV, D1, R2) bajo una sola configuración (`wrangler.jsonc`).

## Tabla comparativa de cuotas gratuitas y capacidades

Los siguientes valores corresponden a la documentación oficial vigente; conviene revisarlos periódicamente antes de lanzar proyectos críticos.

| Criterio | GitHub Pages (Gratis) | Cloudflare Pages (Gratis) | Cloudflare Workers Static Assets (Gratis) |
|---|---|---|---|
| **Transferencia / Ancho de banda** | 100 GB/mes (límite blando) | Ilimitada para activos estáticos | Ilimitada para activos estáticos |
| **Tamaño máximo del sitio / archivos** | 1 GB recomendado por sitio | 20.000 archivos por despliegue; 25 MiB por archivo | 20.000 archivos por despliegue; 25 MiB por archivo |
| **Compilaciones incluidas** | Mediante GitHub Actions (repos públicos: minutos gratuitos; privados: 2.000 min/mes) | 500 compilaciones/mes (1 concurrente); ilimitadas si compilas en GitHub Actions y subes `dist/` | Compilación local o en GitHub Actions (`wrangler deploy`) |
| **Dominios personalizados y HTTPS** | Sí, certificado automático vía Let's Encrypt | Sí, SSL universal y DNS integrado en Cloudflare | Sí, rutas personalizadas y SSL universal |
| **Previsualizaciones por PR** | No nativas (requiere workarounds o ramas) | Sí, URL única automática por rama/PR | Sí, mediante Previews de Workers |
| **Lógica dinámica / SSR / APIs** | No (estricto 100 % estático) | Sí (*Pages Functions*, comparte 100.000 req/día del plan gratis de Workers) | Sí (Workers completos, 100.000 req/día en plan gratis) |
| **Uso comercial permitido** | **Restringido** (no permitido para negocios online, SaaS ni ecommerce) | **Permitido** (sujeto a términos estándar; sin procesar tarjetas directamente en plan gratis) | **Permitido** |

## El factor más subestimado: la política de uso comercial

La diferencia más determinante entre ambas plataformas rara vez es la velocidad de la CDN; es el marco legal de uso.

- **GitHub Pages** está diseñado explícitamente para documentación open source, portafolios personales, blogs técnicos no comerciales y páginas de proyectos. Su política de uso aceptable prohíbe operar negocios online, tiendas electrónicas o aplicaciones SaaS comerciales directamente sobre GitHub Pages.
- **Cloudflare (Pages y Workers)** permite proyectos comerciales, sitios monetizados, portales editoriales con publicidad y landing pages de productos SaaS desde el plan gratuito.

:::warning
Si un proyecto independiente nace como experimento editorial o SaaS con planes reales de monetización o tráfico comercial elevado, evaluar esta restricción desde el inicio evita migraciones urgentes cuando el sitio empieza a crecer.
:::

## Despliegue con GitHub Actions y evitar compilaciones duplicadas

Tanto GitHub Pages como Cloudflare se integran de forma excelente con **GitHub Actions**:

- **Con GitHub Pages:** todo vive dentro de un único proveedor sin necesidad de crear cuentas ni tokens externos. El workflow compila Astro/Vite, sube el artefacto y `actions/deploy-pages` publica de forma atómica con soporte nativo para `CNAME` y `.nojekyll`.
- **Con Cloudflare desde GitHub Actions:** si ya compilas, validas y ejecutas pruebas E2E en GitHub Actions, lo más eficiente es **desactivar el auto-deploy por Git en el dashboard de Cloudflare** y subir directamente `dist/` mediante `wrangler` al final del pipeline. Así ahorras cuota de builds de Cloudflare y garantizas que nunca se despliegue código que falló validaciones.

## Cuándo elegir cada plataforma

### Elige GitHub Pages cuando:
- El proyecto es documentación técnica, un portafolio profesional, una publicación personal o un proyecto open source sin operación comercial directa.
- Buscas cero configuración de credenciales externas y mantenimiento mínimo.
- Tu sitio es 100 % estático y se mantiene cómodamente por debajo de 1 GB y 100 GB/mes de transferencia.

### Elige Cloudflare Pages o Workers Static Assets cuando:
- El proyecto tiene vocación comercial, monetización o expectativas de alto volumen de tráfico sin techo de ancho de banda estático.
- Necesitas previsualizaciones automáticas por cada *pull request* para revisión visual o editorial.
- Prevés incorporar funciones ligeras en el borde (formularios, webhooks, cabeceras dinámicas, redirecciones complejas o almacenamiento KV/D1/R2) sin migrar de proveedor.

## Migración sin fricción gracias a la arquitectura estática

La mejor noticia al construir sitios estáticos estándar (como Astro con salida `dist/`) es que **no quedas atrapado en ningún proveedor**. Si mantienes tus URLs canónicas, `robots.txt`, `sitemap-index.xml` y redirecciones centralizadas en el repositorio, mover un sitio entre GitHub Pages y Cloudflare Pages se reduce a cambiar un registro DNS `CNAME` y un bloque de diez líneas en el workflow de CI/CD.

No existe un ganador universal: GitHub Pages destaca por simplicidad absoluta en proyectos personales y open source; Cloudflare sobresale cuando el proyecto exige libertad comercial, ancho de banda sin límite y margen para crecer hacia capacidades dinámicas en el borde.
