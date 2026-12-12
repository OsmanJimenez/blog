Un sitio estático no necesita convertirse en SPA para que una imagen parezca desplazarse de una tarjeta a la ficha de detalle. Si ambas páginas son documentos del mismo origen, puedes declararlo con **`@view-transition` en CSS** y usar enlaces normales. El lector seguirá entrando por una URL, abriendo pestañas y usando Atrás como antes. Los navegadores que no puedan animar harán la navegación normal. En diciembre de 2026 MDN marca la regla como Baseline recién disponible; eso no implica compatibilidad con cada WebView o dispositivo anterior.

El objetivo no es disimular una página lenta. Es conservar el contexto al cambiar de escala: en una lista de herramientas, la ilustración de la tarjeta ocupa poco; en la ficha aparece en grande, y el movimiento deja claro que es la misma herramienta. Entrar a la ficha por URL directa sigue funcionando sin transición. Si buscas conservar documentos abiertos en iframes al seleccionar pestañas, esta técnica no mantiene instancias ni estado: ese es [otro problema de arquitectura](/posts/iframe-angular-sin-recargar-pestanas-orbit/).

## Dos documentos, un enlace, una identidad visual

Sirve estos fragmentos como `index.html` y `detalle.html`, con el mismo `vista.css` y un archivo propio `lupa.webp` disponible en la misma carpeta. No hace falta un router de cliente. Declara `lang="es"`, un título distinto y las etiquetas normales de documento en ambas páginas; el ejemplo abrevia los fragmentos para mostrar lo esencial.

```html
<!-- index.html -->
<link rel="stylesheet" href="./vista.css">
<main>
  <h1>Catálogo de herramientas</h1>
  <a class="ficha" href="./detalle.html">
    <img class="lupa" src="./lupa.webp" alt="" width="96" height="96">
    Ver guía de la lupa
  </a>
</main>
```

```html
<!-- detalle.html -->
<link rel="stylesheet" href="./vista.css">
<main>
  <a href="./index.html">Volver al catálogo</a>
  <h1>Guía de la lupa</h1>
  <img class="lupa" src="./lupa.webp" alt="" width="320" height="320">
  <p>Acerca la lupa para identificar el material antes de ajustar la luz.</p>
</main>
```

```css
/* vista.css */
img { max-width: 100%; height: auto; }

@media (prefers-reduced-motion: no-preference) {
  @view-transition { navigation: auto; }

  .lupa { view-transition-name: portada-lupa; }

  ::view-transition-group(portada-lupa) {
    animation-duration: 180ms;
  }

  ::view-transition-group(root) {
    animation-duration: 120ms;
  }
}
```

Desde la carpeta de la demo, ejecuta `python -m http.server 8000 --bind 127.0.0.1` y abre `http://127.0.0.1:8000/`. **Qué se comprobó:** en Chromium 158.0.8127.0 sin interfaz, servido por HTTP local, un clic real llegó a la ficha en ambas configuraciones. El evento `pagereveal` expuso una transición con movimiento normal y ninguna con movimiento reducido. Esto confirma navegación y activación de la mejora, no la calidad visual de la animación ni compatibilidad en Safari, Firefox o WebViews. No supongas que el efecto funciona al abrir como `file://`: sirve ambas páginas bajo el mismo protocolo, nombre de host y puerto. No mezcles `localhost` con `127.0.0.1` al enlazar porque son hosts distintos.

Las imágenes de la demo son redundantes respecto del nombre del enlace y del encabezado, por eso el ejemplo usa ALT vacío; si la ilustración de tu ficha comunica algo que el texto no dice, descríbelo. El nombre `portada-lupa` no reemplaza ese texto, ni es un identificador para el lector. Es el vínculo entre capturas: el navegador toma un estado visual del documento anterior, carga el nuevo y anima el cambio entre representaciones. La posición y el tamaño de ambas representaciones salen del layout. Dar dimensiones intrínsecas al arte evita que la geometría dependa de si descargó antes de la transición.

## Cuatro fallos que se parecen, pero se arreglan distinto

**La navegación funciona, pero no hay animación.** Revisa el CSS en los dos documentos y la preferencia de movimiento. La regla debe aplicarse en la salida y la llegada. Usa el enlace real: abrir la página en una pestaña nueva o recargarla no comprueba el mismo flujo. Revisa que un proxy no te redirija a otro origen. Si el destino está en un subdominio distinto, usar el mismo dominio registrable no basta. Con un sistema de pestañas de navegador no hay continuidad visual que este CSS deba imitar.

**Hay fundido general, pero la imagen no se comparte.** Revisa `view-transition-name` en las dos imágenes y que el selector no esté aplicado también a su contenedor, a copias responsivas visibles o a varias tarjetas con el mismo nombre. El nombre debe ser único entre los elementos renderizados en cada captura. Si tienes una lista real, asigna nombres por ID estable, por ejemplo `tarjeta-lupa` y `tarjeta-termometro`, y conserva el mismo identificador en las fichas de destino. No uses el índice de un arreglo reordenable, ni dejes recibir texto libre como valor CSS.

**El diseño se mueve, pero el contenido tarda o parpadea.** El destino sigue siendo otra respuesta HTTP. Optimiza la respuesta y reserva espacio para recursos; no subas la duración para tapar la demora. Si una sola imagen no aporta clara continuidad, quita el mapeo y compara el enlace sin transición. Una página que tarda el mismo tiempo con o sin fundido necesita un diagnóstico de red y render, no otro easing.

**El lector perdió orientación o no tolera el movimiento.** Que los controles estén visibles no garantiza una navegación accesible. Comprueba que el título de la página describa el destino, que la primera acción útil sea alcanzable por teclado y que el botón Atrás tenga sentido. Si usas saltos por fragmento, especialmente dentro de la misma página, verifica también ese camino como caso normal de navegación. No bloquees acciones adicionales con JavaScript a la espera de una animación decorativa. Mantener la regla dentro de `no-preference` es aquí más predecible que aplicar la transición a todos y tratar de neutralizar varios pseudo-elementos después.

## La decisión de llevarlo a un sitio real

Hay tres opciones distintas: enlaces nativos sin transición, transición entre documentos con CSS, o transición dentro de un documento actualizada por JavaScript. La primera es un buen destino final para listados densos o navegación frecuente sin continuidad visual. La segunda encaja si ya tienes páginas independientes y el lector gana al reconocer un elemento. La tercera puede tener sentido cuando ya existe una actualización dentro de una vista y no hay un nuevo documento; no uses `document.startViewTransition()` para reemplazar por reflejo un enlace entre páginas.

En un diseño con Astro estático no necesitas introducir un router global para probarlo. Arranca con un solo par de rutas y deja las demás normales si no hay un elemento que merezca continuidad. Si el sitio ya usa un router cliente, primero comprueba qué links llegan a generar documentos: sumar dos mecanismos puede hacer que depures dos caminos diferentes para lo que parece un solo clic.

Prueba cuatro recortes antes de extenderlo: abrir catálogo → ficha y volver; entrar a la ficha por URL directa; activar reducción de movimiento en el sistema o las herramientas del navegador; repetir con una ventana estrecha y una conexión lenta. Toma nota de la versión de cada navegador utilizado. Para depurar un test puedes registrar la propiedad `viewTransition` de los eventos `pageswap` y `pagereveal` cuando esté implementada, pero no hagas que el producto dependa de esos eventos. El criterio de aceptación es que todas las rutas sigan siendo útiles incluso cuando no existe ninguna animación.

## Prueba también qué pasa sin la mejora

En una revisión sobre una página de catálogo, el primer control es sencillamente quitar `navigation: auto`. Mantén HTML, destinos y estilos restantes. La versión sin transición debe preservar el orden de la información, permitir navegar con Enter y llegar al mismo encabezado. Luego activa el CSS y prueba un clic real desde la página de salida. Si solo haces `goto()` por script o recargas el destino, no estás necesariamente activando la transición de navegación que deseas probar. En una automatización, registra en el destino si `pagereveal` expuso un objeto de transición, pero verifica por separado título, URL y acción del lector. El evento confirma participación, no evalúa por sí solo la suavidad.

Para una regresión en móvil, usa un elemento cuya posición sea razonablemente predecible en ambos diseños. Si el listado muestra una imagen arriba y el detalle la lleva fuera del área visible, la transición puede resultar más confusa que útil: el lector pierde la referencia casi de inmediato. También revisa páginas con una barra fija o cabecera que cubre el destino. Los pseudo-elementos de la transición se dibujan en una capa propia; no supongas que sus relaciones visuales serán idénticas a una animación CSS aplicada directamente a la imagen viva.

### Una sola forma de nombrar cada entidad

En el catálogo real, conviene derivar el nombre de transición del identificador público del elemento. Por ejemplo, usa un prefijo fijo más un slug que ya validas. Prueba el catálogo con dos tarjetas que apuntan a la misma ficha (una en recomendados y otra en el listado). Si las dos copias renderizadas comparten el nombre, decides cuál es elegible para el efecto o desactivas el nombre en una de ellas; no dejes la selección al azar. La regla tiene que funcionar cuando cambie el filtro, el número de columnas o el orden de aparición.

Si vas a publicar detrás de redirecciones, visita el vínculo como lo recibe un lector, no solo la URL final conocida por el equipo. Un enlace a la versión sin barra, a otro host o a un intermediario de seguimiento puede seguir siendo navegable y no cumplir las condiciones de la transición. Usa un enlace directo a la ruta canónica de ese documento cuando controles el sitio. No alteres las redirecciones necesarias solo para conservar un movimiento: perder la transición en un caso excepcional es un costo mucho menor que cambiar URLs por estética.

Referencias: [regla CSS y compatibilidad en MDN](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/%40view-transition), [View Transitions entre documentos](https://developer.mozilla.org/en-US/docs/Web/API/View_Transition_API/Using) y [ejemplos de mejora progresiva de Chrome](https://developer.chrome.com/docs/modern-web-guidance/guides/ui-behaviors/directional-navigation-transitions?hl=es).
