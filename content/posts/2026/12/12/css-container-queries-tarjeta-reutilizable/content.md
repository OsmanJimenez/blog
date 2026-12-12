Si una tarjeta aparece en una cuadrícula de resultados y también en un panel lateral, **el ancho del navegador no identifica el espacio que tiene la tarjeta**. En escritorio las dos instancias pueden recibir exactamente la misma media query y aun así medir, por ejemplo, 560 y 240 píxeles. Con una container query, el componente puede colocar imagen y texto en paralelo solo cuando su ranura es ancha; la página sigue decidiendo dónde va cada ranura.

Esta guía muestra una tarjeta presente dos veces en el mismo documento, con idéntico marcado y sin JavaScript que mida el DOM. El criterio de aceptación no es «cambia cuando achico la ventana» sino «a la misma ventana, la tarjeta estrecha se apila y la ancha tiene dos columnas». Esa prueba distingue el caso que la técnica resuelve de otro ejemplo de responsive por viewport.

**Qué se comprobó:** en Chromium 158.0.8127.0, con viewport de 1.000 píxeles, el estilo computado mostró dos columnas en la ranura ancha y una en la estrecha. Reducir la primera a 330 px dejó ambas en una columna; ampliar la segunda a 520 px produjo dos columnas solo allí. No se probó compatibilidad entre navegadores ni con escritorios de lectura asistida.

## Separa el contenedor de la tarjeta que cambia

Declara `container: recurso / inline-size` sobre un wrapper que reciba su ancho del layout. Usa la query para aplicar reglas a sus **descendientes**, no al propio wrapper que participa como contenedor. Si solo tienes un nodo y quieres cambiarlo al medirse a sí mismo, introduce un wrapper o mueve la regla al elemento interno. La separación también facilita tests: una cosa es dónde la página pone la ficha y otra cómo se presenta por dentro.

```html
<section class="demo">
  <div class="ranura ancha">
    <article class="tarjeta">
      <div class="preview" aria-hidden="true"></div>
      <div class="texto">
        <h2>Guía de campo</h2>
        <p>Verifica rutas que no aparecen en el mapa.</p>
      </div>
    </article>
  </div>
  <aside class="ranura estrecha">
    <article class="tarjeta">
      <div class="preview" aria-hidden="true"></div>
      <div class="texto">
        <h2>Guía de campo</h2>
        <p>Verifica rutas que no aparecen en el mapa.</p>
      </div>
    </article>
  </aside>
</section>
```

```css
.demo { display: grid; gap: 1rem; }
.ranura { container: recurso / inline-size; max-inline-size: 100%; }
.ancha { inline-size: 560px; }
.estrecha { inline-size: 240px; }
.tarjeta { display: grid; gap: .75rem; padding: .75rem; }
.preview { min-block-size: 5rem; background: #ffc078; border-radius: .4rem; }
.texto { min-inline-size: 0; overflow-wrap: anywhere; }

@container recurso (min-width: 28rem) {
  .tarjeta {
    grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
    align-items: center;
  }
}
```

Los 560 y 240 píxeles fijan el contraste en esta demo; en una cuadrícula real, el layout de la página reparte columnas con `grid` y determina esos tamaños. **La base apilada es la alternativa que funciona aunque el navegador no reconozca la query.** No hagas que el contenido dependa de revelar un botón solo en modo ancho. Si puedes conseguir que un conjunto de fichas baje de tres columnas a una con una cuadrícula que usa `auto-fit`, úsala para la **lista**; eso no resuelve qué hace cada ficha por dentro cuando también vive fuera de esa lista.

La muestra usa `min-width`, una consulta sobre el ancho físico en la escritura horizontal del ejemplo. Para un componente cuya compatibilidad con modos de escritura vertical sea un requisito, diseña el umbral en el eje lógico y prueba esas variantes, no solo intercambies nombres de propiedades. Con `inline-size` se evita imponer contención de tamaño en ambos ejes, que sería innecesaria aquí y podría afectar altura calculada a partir del contenido.

## Encuentra el umbral con el contenido que se puede romper

Los 28 rem no son «el breakpoint de tabletas». Provienen del espacio que necesitas para dos elementos útiles. Empieza por el caso que más exige: frase traducida más larga, modo con letra aumentada, título de tres líneas o marca con palabras muy largas. Si tu foto se comprime hasta volverse ilegible, define primero cuánto puede ocupar y cuánto contenido debe seguir visible a su lado. Suma los márgenes y separaciones reales de dentro de la tarjeta; una query mira el tamaño del contenedor, no el ancho final de cada celda.

Comprueba anchos a ambos lados del umbral y en el mismo ancho real de viewport emitido por la app. No elijas un valor solo porque el panel de dispositivos muestra 768 px. Un umbral en rem permite que las decisiones sigan relacionadas con el tamaño de letra raíz, pero no garantiza que todos los modos de zoom y fuentes alternativas se vean igual. Prueba zoom y teclado, y conserva el orden del DOM para que lo leído y el foco no cambien inesperadamente entre diseños. En una tarjeta con acciones, asegura que las acciones sigan apareciendo después de su título y descripción.

### Fallos que parecen un breakpoint mal puesto

- **La regla nunca entra.** Comprueba que el nombre de la query coincide con el del contenedor, y que el elemento afectado es descendiente. Un ancestro más cercano con el mismo nombre también puede cambiar qué se mide. En DevTools localiza el contenedor real antes de cambiar 28 rem a 12 rem.
- **La ranura se encoge cuando enciendes la contención.** El ancho no puede depender del mismo contenido cuyo estilo va a cambiar con él. Asigna ancho desde un grid o flex padre, o un tamaño adaptable exterior. No quites la contención y reemplaces el CSS por un listener global para compensar un layout exterior indefinido.
- **Aparece desplazamiento horizontal incluso al apilar.** El ancho mínimo del texto, imágenes con tamaño intrínseco o palabras largas pueden ser los responsables. `minmax(0, …)` y `min-inline-size: 0` dejan que se encoja el grid; decide aparte cómo envolver contenido. No tapes un enlace cortado con `overflow: hidden` sin verificar cómo se usa.
- **Las dos fichas parecen iguales en escritorio.** Eso puede ser lo correcto si las dos ranuras ya miden más que el umbral. Prueba un documento que tenga dos tamaños reales de contenedor al mismo tiempo, y comprueba el estilo computado en cada tarjeta, no el nombre de la clase.

En un sistema de diseño, la regla vive mejor con el componente que en cada página anfitriona. Deja en la página las decisiones sobre cuándo se oculta una barra lateral o cómo refluye toda la cuadrícula. Si una integración necesita distintos diseños incluso con el mismo espacio, un parámetro explícito de apariencia puede ser más honesto que simular anchos. Para los criterios al sacar un patrón similar a una biblioteca propia, consulta [cómo diseñar una librería de componentes](/posts/disenar-libreria-componentes-sin-convertirla-en-carga/). La pregunta de revisión es: ¿funciona la tarjeta cuando la saco de su primera pantalla?


## Qué probar al incorporar la tarjeta a una biblioteca

La prueba de dos ranuras complementa una historia aislada de Storybook, no la reemplaza. En la historia aislada, el contenedor exterior a menudo ocupa todo el canvas. Añade una versión con ancho limitado por un padre y otra que viva dentro de una columna flexible con hermanos; para el primero comprueba que el foco nunca sale del área visible, y para el segundo que un texto largo no ensancha la columna. Si la biblioteca expone tokens de espaciado, prueba el mismo breakpoint con el mayor padding permitido. De lo contrario habrás calibrado la regla en el único ejemplo que casualmente tenía poco espacio interior.

Las container queries con nombre también son un contrato de composición. Si un componente encapsula otro y los dos declaran el mismo nombre, el nombre más cercano que sea elegible puede cambiar la regla que gana. Usa un nombre descriptivo del componente en vez de algo genérico como `panel` cuando puedan anidarse. A la inversa, un nombre privado no arregla un DOM incorrecto: si la tarjeta se monta mediante un portal en otro punto del documento, ya no es descendiente de la ranura original. Prueba el árbol real; en componentes que se montan fuera del padre quizá encaje un modo explícito o un contenedor dentro del punto de montaje.

Para una revisión con Playwright, registra primero el ancho del viewport y del wrapper; no dejes que el test solo mire CSS calculado sin comprobar sus condiciones de entrada. Después comprueba dos valores de `grid-template-columns` en el mismo viewport o mide las posiciones relativas de preview y texto. Si solo hay una diferencia de color accidental, ambas pruebas deberían detectarlo como un fallo de layout. Conserva finalmente un recorrido sin `@container`: retira temporalmente la regla y verifica que se puede acceder a todo el texto. Ese recorrido protege a navegadores o entornos embebidos que no aplican la característica.


### Decide qué parte de la ficha es adaptable

La técnica del ejemplo altera distribución, no contenido. Ese límite evita mantener dos marcados paralelos donde un enlace se arregla en escritorio pero queda roto en panel lateral. Si el desglose de información exige una versión compacta, procura que lo desplazado siga siendo alcanzable con una interacción clara; no lo quites mediante CSS solo en la ranura estrecha. Si una miniatura tiene texto importante, no la declares decorativa por analogía con el cuadrado del ejemplo. El propósito de la imagen y su texto alternativo se mantienen al cambiar de una a dos columnas.

Un componente muy pequeño con un `flex-wrap` puede no necesitar una query. Por ejemplo, una fila de chips de filtros que solo continúa en la línea siguiente se resuelve naturalmente con flexbox; una tarjeta que debe cambiar la relación de foto a texto, alinear los bloques y conservar ambas zonas suele beneficiarse de declarar un umbral. Antes de elegir, prueba los dos extremos con contenido realista, no con «Título corto». La opción más sencilla es la que conserva el orden y tamaño que necesitas en ambos contenedores, sin exportar decisiones específicas de una página.

Fuentes: [CSS Containment Level 3](https://www.w3.org/TR/css-contain-3/) y [guía de container queries de MDN](https://developer.mozilla.org/es/docs/Web/CSS/Guides/Containment/Container_queries).
