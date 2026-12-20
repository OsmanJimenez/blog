Llegas desde un enlace a `/guia/#instalacion`, la URL tiene el fragmento correcto y aun así parece que falta el título. El navegador movió la página; lo dejó justo detrás de la cabecera. Si la cabecera ocupa el mismo espacio para todos los destinos, declara ese espacio con **`scroll-padding-top` en el contenedor que se desplaza**. Si solo necesitas separación extra en ciertos destinos, usa **`scroll-margin-top` en esos elementos**. Una propiedad ajusta la zona de llegada, la otra ajusta la caja que intentas hacer visible.

Para una interfaz con escritura horizontal, `scroll-padding-block-start` y `scroll-margin-block-start` hacen el mismo trabajo a lo largo del eje de bloque. Los ejemplos usan esas variantes lógicas; puedes sustituirlas por las terminadas en `-top` si el requisito es el borde superior físico incluso en escritura vertical. La guía compara enlaces `#fragmento` y `scrollIntoView({ block: "start" })` en un documento sin *scroll snap*, y después muestra qué cambia cuando la cabecera pertenece a un panel interno.

## Reserva espacio donde existe la obstrucción

Imagina una página de documentación con una cabecera de 64 px y un índice que salta a varios encabezados. Al llegar a una sección, quieres mostrar el título completo y dejar 12 px de separación. La cabecera forma parte del marco del documento. Si mañana se añade una sección y su autor olvida una clase, el problema no debería volver. Por eso conviene declarar la compensación una vez, en el scroll principal:

```css
html {
  --cabecera: 64px;
  --respiro: 12px;
  scroll-padding-block-start: calc(var(--cabecera) + var(--respiro));
}

.cabecera {
  position: sticky;
  inset-block-start: 0;
  block-size: var(--cabecera);
  z-index: 1;
}
```

En modo estándar, `document.scrollingElement` permite identificar la caja de desplazamiento del documento. Para el viewport, la especificación propaga el `scroll-padding` de la raíz, `html`, al área visible. No lo asumas de `body`: si en el DOM de tu aplicación ese elemento tiene una regla con el valor correcto pero no gobierna el viewport, el navegador puede seguir intentando alinear el destino en el borde superior. La diferencia se ve comparando ambas declaraciones con el mismo HTML, no mirando solo el panel de estilos.

En un editor de bloques o un artículo embebido quizá no controles dónde se monta el componente. Si quieres un respiro propio para sus encabezados y el contenedor externo es responsabilidad de otra capa, haz local la regla. Pónsela al nodo con el `id` que aparece en el enlace. Si el `id` está en la sección y la regla solo en el `h2` interior, el destino nativo sigue siendo la sección.

```css
.contenido-prosa :is(h2, h3)[id] {
  scroll-margin-block-start: 12px;
}
```

Ese valor no tiene que incluir una segunda vez los 64 px que ya reserva el contenedor. Si el documento y los encabezados ya tenían cada uno una compensación de 76 px, un salto que alinea al inicio y dispone de espacio puede dejar 152 px. El hueco añadido no es un fallo de alineación intrínseco: ambas reglas están actuando. Decide qué capa es dueña de la cabecera y deja al destino únicamente el espacio adicional que pertenezca a su diseño.

Ni `scroll-padding` ni `scroll-margin` cambian cómo fluyen las cajas. Esa distinción aclara por qué no usar `padding-top` o `margin-top` como reemplazo general: cambiarían la posición de los elementos también al leer la página de corrido. Si una cabecera `fixed` además solapa el primer bloque antes de que haya ningún salto, ese es un problema de flujo inicial. Puedes necesitar una reserva de layout aparte del ajuste de desplazamiento. Con `sticky`, la cabecera mantiene su espacio normal en el flujo, pero puede cubrir contenido al quedar pegada durante un salto. No necesitas subir el `z-index` del título para esconder el problema.

## Un laboratorio: cambia la regla, no el encabezado

Guarda el siguiente archivo como `anclas.html` y sírvelo con `python -m http.server 8000` desde su directorio. Abre `http://localhost:8000/anclas.html`. Empieza con `class="none"` en `html`, pulsa «Ir a tema» y mide las cajas con el segundo bloque. Repite para `margin`, `padding`, `both`, `split` y `wrong`, cambiando esa clase al inicio del archivo o restableciendo el scroll y quitando el fragmento entre casos. Haz una prueba aparte cargando la URL directamente con `#tema`: acertar desde el índice de una página ya abierta no garantiza que un enlace compartido resuelva en el mismo estado de carga.

```html title="anclas.html"
<!doctype html>
<html lang="es" class="none">
<meta charset="utf-8">
<title>Laboratorio de anclas</title>
<style>
  body { margin: 0; }
  header {
    position: sticky;
    inset-block-start: 0;
    block-size: 64px;
    background: #cee;
    z-index: 1;
  }
  .spacer { height: 900px; }
  h2 { margin: 0; line-height: 32px; }
  html.padding, html.both { scroll-padding-block-start: 76px; }
  html.margin #tema, html.both #tema { scroll-margin-block-start: 76px; }
  html.split { scroll-padding-block-start: 64px; }
  html.split #tema { scroll-margin-block-start: 12px; }
  html.wrong body { scroll-padding-block-start: 76px; }
</style>
<header><a href="#tema">Ir a tema</a></header>
<div class="spacer"></div>
<h2 id="tema">Tema</h2>
<div class="spacer"></div>
</html>
```

```js title="Medir en la consola"
const tema = document.querySelector("#tema");
const cabecera = document.querySelector("header");
function medir() {
  return {
    cajaScroll: document.scrollingElement.tagName,
    inicioTitulo: tema.getBoundingClientRect().top,
    finalCabecera: cabecera.getBoundingClientRect().bottom,
    scrollY,
    fragmento: location.hash,
  };
}
medir();
```

Para la variante programática repite desde el inicio, con la misma clase y sin fragmento. Ejecuta `tema.scrollIntoView({ block: "start" })` y vuelve a llamar a `medir()`. No confundas un resultado geométrico equivalente con la misma interacción: el enlace cambia el fragmento y puede guardarse o compartirse; llamar al método no actualiza la URL. Mantén el enlace nativo cuando quieras navegación por fragmentos y usa el método cuando la intención sea revelar un elemento desde un control de la aplicación.

### Qué se observó

La demo sintética se ejecutó sobre HTTP local con Chromium 158.0.8127.0 y Playwright, a 800 × 640 píxeles CSS. Se probó el clic en «Ir a tema» y, por separado, `scrollIntoView({ block: "start" })`. La cabecera terminó en `y = 64` en los seis casos; ambos recorridos dieron la misma geometría para cada variante.

| Clase en la raíz | Inicio del título | `scrollY` | Qué cambia |
| --- | ---: | ---: | --- |
| `none` | 0 px | 964 px | El título queda debajo de la cabecera. |
| `margin` | 76 px | 888 px | El destino reserva 76 px. |
| `padding` | 76 px | 888 px | El contenedor reserva 76 px. |
| `both` | 152 px | 812 px | El mismo ajuste se cuenta dos veces. |
| `split` | 76 px | 888 px | Se combinan 64 px de cabecera y 12 px de separación. |
| `wrong` | 0 px | 964 px | El ajuste de `body` no compensó el viewport en esta demo. |

Con el clic el fragmento terminó en `#tema`. Con la llamada al método siguió vacío. El objetivo no era probar todos los navegadores: esta medición cubre la raíz del documento en Chromium, no WebKit, Firefox, ampliación de texto, llegada desde otra página ni el panel interno de la siguiente sección. Esas son verificaciones del sitio donde integres la solución.

## Cuando el que se mueve es un panel interno

Configurar la raíz es correcto para el documento, pero no le dice a un `aside` con `overflow: auto` dónde debe parar. Es frecuente en una aplicación con dos columnas: la del menú lateral no se mueve y el artículo se desplaza dentro de la otra. Si la barra visible es interna, su propietario también es interno. Comprueba qué `scrollTop` cambia al desplazar con la rueda sobre la zona problemática. En DevTools puedes seleccionar el contenedor y comprobar que `scrollHeight > clientHeight`, además del `overflow` calculado. Una caja con `overflow: auto` puede no tener recorrido; procura no confundir existencia de la propiedad con un panel que de verdad se desplaza en ese ancho.

```html title="Panel con barra propia"
<section class="panel" aria-label="Documentación">
  <nav class="panel__barra" aria-label="En esta página">
    <a href="#migracion">Migración</a>
  </nav>
  <div class="panel__espacio"></div>
  <h2 id="migracion">Migración</h2>
  <div class="panel__espacio"></div>
</section>
```

```css
.panel {
  --barra: 48px;
  max-block-size: 24rem;
  overflow: auto;
  scroll-padding-block-start: calc(var(--barra) + 8px);
}
.panel__barra {
  position: sticky;
  inset-block-start: 0;
  block-size: var(--barra);
  background: Canvas;
}
.panel__espacio { block-size: 36rem; }
.panel h2 { margin: 0; line-height: 2rem; }
```

Aquí mide el título contra `panel__barra.getBoundingClientRect().bottom`, no contra `0`, porque el panel puede empezar a mitad de la ventana. En un diagnóstico, anota `panel.scrollTop` y `window.scrollY` antes y después. Una operación para llevar un elemento a la vista puede mover varios contenedores ancestros; que el interior se alinee bien no significa que el marco también haya quedado a la vista. Para una cabecera exterior y una barra interior, asigna a cada contenedor solo su obstrucción. No dupliques la suma completa en ambas cajas sin medir.

Si el contenedor necesita alinearse sin desplazar sus ancestros, primero verifica ese requisito: un enlace compartible normalmente sí debe revelar el panel en el documento. Para un botón local que solo debe mover un panel, una alternativa es operar explícitamente sobre ese contenedor. El coste es que tú pasas a calcular el punto, respetar sus bordes, hacer el ajuste de desplazamiento elegido y probar qué ocurre si el destino está en otra caja con overflow. Evita dar por hecho que `window.scrollTo` cubrirá ambos casos: solo controla la ventana y puede dejar intacta la posición del panel. La caja que se mueve decide dónde declarar el ajuste.

## Si la altura cambia, no conviertas el offset en una segunda altura

Con una cabecera de tamaño conocido por breakpoint, una variable CSS compartida es la opción más simple. Cambia su valor en el punto en que realmente cambia el layout y reutilízalo para la altura que ocupa la barra y el ajuste. Si por zoom al 200 %, traducción larga o un estado de búsqueda tienes una cabecera que se envuelve a dos filas, forzar `block-size` a un número constante para que cuadren los saltos puede truncar controles. En ese caso, la altura visual es una entrada medida, no un valor que el scroll pueda imponer a la barra.

Puedes montar un observador sobre la cabecera y actualizar una variable solo para el offset, sin realimentar la altura de la cabecera. Empieza con una estimación CSS de fallback, y si el código se ejecuta después de la navegación inicial no supongas que cambia retroactivamente el lugar donde cayó el fragmento. Mide cuándo se resolvió el salto, carga la geometría estable antes si puedes y evita disparar reposicionamientos cada vez que el usuario cambia el ancho o empieza a leer. Una cabecera contraída con `transform` también merece medición aparte: observar el tamaño de la caja no equivale a observar toda animación de su rectángulo visual.

Como alternativa, si el viewport queda casi consumido por la cabecera a gran zoom, la mejor corrección puede ser dejar de fijarla a esa altura de ventana. Reservar más espacio no sirve si queda una franja demasiado pequeña para entender el contexto. La técnica de W3C que sugiere liberar cabeceras fijas a alturas bajas sirve como punto de partida para revisar esta decisión. Mantén las opciones importantes usables aunque cambies si la barra acompaña o no el scroll.

## Cuándo el borde superior deja de ser una buena prueba

El caso más fácil de confundir es la última sección: si el documento solo admite unos pocos píxeles más de desplazamiento, el navegador no puede colocar un título pegado a la franja óptima aunque tu declaración esté bien. El resultado puede ser un título más bajo, no necesariamente tapado. Comprueba si `scrollTop` está cerca de `scrollHeight - clientHeight` para distinguir el límite de recorrido de un offset incorrecto. La segunda caja vacía del laboratorio separa deliberadamente ambos problemas. En producción, prioriza que el destino sea visible y reserva un espacio de cierre en el layout solo si necesitas que esa última sección se pueda alinear como las otras.

También importa qué le pediste al navegador. `block: "start"` exige una alineación hacia el inicio si hay recorrido. Con `block: "nearest"`, el navegador intenta minimizar el movimiento y un elemento ya visible puede quedarse donde estaba; un test que espera siempre 76 px estaría comprobando otra intención. Si la página usa desplazamiento suave, leer la posición de inmediato puede capturar un fotograma intermedio. Para depurar, desactiva el suavizado o espera una posición estable. El desplazamiento suave no debe ser un requisito para que el contenido quede accesible ni un motivo para forzar movimiento en quien prefiera reducirlo.

La comprobación más útil no es un pixel fijo por sí solo, sino una relación: el borde superior del elemento que debe quedar a la vista debe ser igual o mayor que el borde inferior de la superficie que lo tapa, con una tolerancia pequeña si hay tamaños fraccionarios. Añade una expectativa exacta en la demo, donde todo mide números conocidos, y una expectativa geométrica relativa en tu sitio real. Comparar cajas evita que un cambio legítimo en el tamaño de la cabecera vuelva frágil el test. Asegúrate además de que el destino tenga un `id` único y que el enlace siga funcionando sin JS; no tapes una resolución incorrecta de URL con más margen.

## Verificación antes de quitar un parche en JavaScript

Si tienes un parche que intercepta enlaces y resta manualmente la altura de la barra, revisa qué más hacía antes de eliminarlo. Algunos parches suprimen el cambio de URL o reconstruyen el historial con `pushState`. Otros se ocupan de esperar a que un cliente renderice un destino que aún no existe. Si solo corregía la geometría, un enlace y el estilo son suficientes; si esperaba render, eso es una responsabilidad de navegación distinta. Quita una parte a la vez y comprueba:

1. **Desde un enlace directo:** abre una ruta con fragmento en una pestaña nueva y confirma que el título queda a la vista. Repite con «Atrás» y «Adelante» para probar que conservaste el comportamiento nativo.
2. **Con teclado:** activa el enlace con Enter y verifica dónde continúa la navegación con Tab. Un título visible en una captura no demuestra que los enlaces o controles enfocados permanezcan visibles. Revisa este recorrido por separado, en particular si hay menús fijos en ambos extremos.
3. **En tamaños que cambian la barra:** repite en móvil, zoom, menú de varias líneas y modos de escritura que tu producto soporte, además de un destino al final. Para distinguir dirección del texto y eje de bloque, consulta la [guía de propiedades lógicas y escritura vertical](/posts/css-propiedades-logicas-rtl-writing-mode/).
4. **En un panel con scroll propio:** revisa la coordenada del destino tanto respecto de la barra interna como respecto del viewport exterior. Si hay dos obstrucciones, la prueba debe poder descubrir cuál de las dos sigue cubriéndolo.

La decisión resultante queda así: `scroll-padding` para lo que tapa todo un contenedor, `scroll-margin` para la separación propia de un destino y ambas solo cuando cada una representa una contribución distinta. Empieza con esa asignación y mide los bordes antes de recurrir a cálculos manuales.

## Fuentes y referencias

- [CSSWG: CSS Scroll Snap, área óptima del contenedor](https://drafts.csswg.org/css-scroll-snap-1/#scroll-padding)
- [CSSWG: CSS Scroll Snap, área del elemento de destino](https://drafts.csswg.org/css-scroll-snap-1/#scroll-margin)
- [CSSWG: CSSOM View, scrollIntoView](https://drafts.csswg.org/cssom-view/#dom-element-scrollintoview)
- [WHATWG: desplazarse al fragmento](https://html.spec.whatwg.org/multipage/browsing-the-web.html#scroll-to-the-fragment)
- [W3C: uso de media queries para liberar cabeceras fijas](https://www.w3.org/WAI/WCAG22/Techniques/css/C34)
- [W3C: foco no oculto (mínimo)](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html)
