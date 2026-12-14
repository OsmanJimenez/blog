Si el botón de tus tarjetas está alineado pero la descripción empieza a distinta altura, no necesitas igualar sus títulos con JavaScript. Con **CSS subgrid** puedes compartir las filas del título, la descripción y la acción entre las tarjetas que ocupan una misma fila visual. La palabra clave es *compartir*: dos grillas internas con la misma declaración no comparten el cálculo de las alturas.

La diferencia es fácil de ver en un catálogo: una tarjeta dice «Manual breve» y la de al lado dice «Manual de actualización y recuperación del catálogo para equipos». Con una grilla interna independiente, la segunda descripción empieza más abajo. Con subgrid, el título más alto determina dónde comienza la descripción de ambas, sin recortar el texto. Este ejemplo usa tres tarjetas sintéticas, compara la coordenada de sus párrafos en Chromium y comprueba que el catálogo sigue apilándose a 340 px. No es una auditoría de todos los navegadores ni del diseño de un producto real.

## Alinea la parte que realmente quieres comparar

Imagina un catálogo de guías con tres piezas: el título, una descripción que explica el alcance y un enlace para consultar cada guía. Lo valioso no es que los contornos de las tarjetas terminen a la misma altura. Es que la vista pueda recorrer las descripciones de izquierda a derecha, sin buscar dónde acaba el título de cada tarjeta. Si lo único importante es alinear acciones al pie, una columna flex con `margin-block-start: auto` en el enlace suele ser suficiente. Si también importan las líneas intermedias, esa técnica se queda corta: distribuye espacio dentro de cada tarjeta sin ponerla de acuerdo con la de al lado.

Separa también esta decisión de la adaptación al ancho disponible. Las columnas del catálogo deciden cuántas tarjetas caben. La propia tarjeta puede cambiar sus estilos internos en función de su ancho, como en la [guía de container queries](/posts/css-container-queries-tarjeta-reutilizable/). Ninguna de esas consultas, por sí sola, comunica a una tarjeta cuánto mide el título de su vecina. Aquí el contrato de la cuadrícula es distinto: cada tarjeta ocupa tres pistas verticales y comparte sus tamaños.

## Monta un caso donde se vea el problema

Guarda este fragmento como parte de un HTML vacío. Duplica los artículos con títulos de diferente longitud. Evita usar texto de idéntico ancho: esa prueba puede pasar con o sin subgrid, y no diferencia los dos comportamientos.

~~~html
<section class="cards" aria-label="Guías disponibles">
  <article class="card">
    <h2>Manual breve</h2>
    <p>Una línea.</p>
    <a href="#breve">Consultar manual breve</a>
  </article>
  <article class="card">
    <h2>Manual de actualización y recuperación del catálogo para equipos</h2>
    <p>Una guía para actualizar sin perder los datos guardados.</p>
    <a href="#recuperar">Consultar manual de recuperación</a>
  </article>
  <article class="card">
    <h2>Notas</h2>
    <p>Una explicación.</p>
    <a href="#notas">Consultar notas</a>
  </article>
</section>
~~~

En una aplicación real, los enlaces deben apuntar a destinos que existan; aquí sirven solo para que los tres elementos tengan estructura y participación en el layout. Mantén encabezado, descripción y acción en ese orden en el DOM. Una cuadrícula visual no debería obligar a cambiar el orden de la lectura o del teclado. Conserva nombres distinguibles en los enlaces; si las tres acciones dicen solo «Ver más», se pierde contexto cuando una tecnología de asistencia presenta los enlaces de forma aislada.

La versión sin subgrid también debe poder usarse. Este CSS hace que el espacio sobrante quede en el cuerpo de la tarjeta y mantiene su enlace al final. Luego activa la mejora solo si el navegador reconoce la propiedad.

~~~css
.cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr));
  gap: 12px;
}
.card {
  display: grid;
  grid-template-rows: auto 1fr auto;
  gap: 12px;
  min-inline-size: 0;
}
.card h2, .card p { margin: 0; }
.card a { justify-self: start; }

@supports (grid-template-rows: subgrid) {
  .cards.enhanced .card {
    grid-row: span 3;
    grid-template-rows: subgrid;
  }
}
~~~

Agrega y quita la clase `enhanced` para hacer la comparación. En producción puedes usar el selector sin esa clase si todas las tarjetas del bloque cumplen el mismo contrato. `grid-row: span 3` no crea tres hileras de tarjetas. Reserva tres pistas de la grilla padre para una tarjeta. Dentro de ese espacio, `subgrid` toma prestadas las pistas en el eje de las filas. Las columnas internas siguen siendo independientes.

No necesitas hacer de cada elemento un hijo directo de la cuadrícula exterior ni quitar el envoltorio `article`. Pero sí necesitas que los tres bloques que quieres posicionar sean ítems del subgrid. Si agregas un `div` que agrupa descripción y enlace, esos dos elementos ya no ocupan pistas independientes. Si el componente necesita ese envoltorio por estructura, lo más simple es diseñar un bloque común que se alinee como una sola unidad, o replantear el contrato de la tarjeta, no introducir envoltorios con `display: contents` sin considerar sus efectos y distintas implementaciones.

## Demuestra que la alineación cambió

La prueba mide el borde superior de los párrafos. No compara capturas completas ni presupone una tipografía exacta. Es suficiente porque la afirmación que queremos verificar es geométrica: dos descripciones vecinas deben arrancar en la misma línea cuando los títulos tienen alturas distintas.

~~~js
const tops = [...document.querySelectorAll('.card p')]
  .map(element => element.getBoundingClientRect().top);
console.table(tops);
~~~

En el fixture ejecutado, a 850 px, dos párrafos tuvieron coordenadas de 47 y 101 px con grillas independientes; después de activar subgrid, las tres coordenadas coincidieron en 101 px. A 340 px, las tres descripciones volvieron a tener posiciones verticales diferentes, en orden ascendente, porque las tarjetas quedaron en una columna. Se comprobó además que no apareciera scroll horizontal en ese fixture. No esperes el mismo valor numérico con otra tipografía o un borde: lo importante es la igualdad entre vecinos, y el orden cuando se apilan.

Si conviertes esto en una prueba automatizada, espera la carga de fuentes antes de observar las coordenadas cuando el sitio use tipografía externa. En capturas con zoom o escalado, puedes aceptar una diferencia menor de un píxel CSS en lugar de fallar por redondeo. Mide también el número de columnas o la coordenada X: comparar por error una tarjeta de otra hilera te dará un falso fallo. Haz una comprobación independiente de overflow en un viewport estrecho y, si tu área útil es un panel lateral, repite con un contenedor estrecho aunque la ventana sea ancha.

## Conserva el contrato al mezclar clases de tarjeta

Supón que la interfaz muestra seis resultados: tres guías y tres entregables. Cada guía termina en un enlace; cada entregable puede tener un botón y un mensaje de estado. No conviertas el mensaje de estado en una cuarta fila por accidente. Trata botón y mensaje como un solo bloque de acción si el significado es el mismo, o muestra los dos tipos en secciones distintas si sus filas no representan conceptos comparables. No todos los bloques de una interfaz tienen que compartir pistas solo porque se ven como tarjetas.

Otro detalle: una tarjeta que ocupe dos columnas puede cambiar el momento en que la grilla termina de llenar una hilera. Si decides destacar la última, prueba el cambio con número impar de resultados, texto ampliado y un par de filtros que reduzcan el catálogo a uno o dos elementos. `auto-fit` puede colapsar columnas vacías y volver más anchas las tarjetas restantes; eso cambia el salto en títulos y párrafos sin que haya un error. Si el ancho máximo de la tarjeta es un requisito, decláralo en el diseño del catálogo y prueba ese comportamiento aparte.

Para un test de integración, usa tres casos que devuelvan fallos diferentes: una tarjeta con título largo y otra con título corto en la misma hilera; seis tarjetas que necesitan al menos dos hileras; y un estado reducido a una sola entrada. No exijas que las alturas de una hilera coincidan con las de otra. La segunda hilera puede tener un título más alto y su propia línea de descripción: esa independencia entre grupos conserva densidad sin sacrificar claridad.

## Resuelve la cuarta pieza antes de publicar

Agrega una etiqueta opcional como «Actualizado» y mira si cae donde esperas. Este es el caso que suele romper el componente: si aparecen cuatro bloques en un subgrid de tres pistas, no hay una cuarta pista de filas independiente disponible en ese eje. Define si la etiqueta forma parte del encabezado y comparte su bloque, o cambia el contrato de todas las tarjetas para reservar cuatro pistas y posicionar cada parte explícitamente. No dejes a la colocación automática decidir qué significa cada posición si distintos tipos de tarjeta pueden omitir una pieza.

Si un título contiene un identificador largo sin espacios, prueba `overflow-wrap: anywhere` en **ese texto** y no impongas el corte a todos los controles. Si hay descripciones significativamente más largas que las demás, se elevará la fila compartida para todas las tarjetas de esa hilera. Eso es correcto, pero tal vez el diseño no lo quiera: un catálogo de resultados heterogéneos puede leerse mejor sin alineación interna. Un catálogo comparativo, con campos equivalentes y textos limitados editorialmente en vez de truncados, suele beneficiarse más.

Por último, no midas todo con `ResizeObserver` solo para reproducir un comportamiento que CSS ya representa. Tal enfoque agrega sincronización entre componentes, depende de cambios de fuente, de estado y de pantalla, y puede requerir otro ciclo de medición al aplicar las alturas. Una alternativa con alturas fijas es más simple de programar, pero frágil frente a traducciones y ampliación de texto. Mantén el fallback flexible si la alineación no es esencial; usa subgrid cuando la coincidencia de varias pistas sea el criterio buscado. La decisión puede revisarse en un solo estado: dos títulos desiguales, texto visible y acciones navegables a ambos anchos.
