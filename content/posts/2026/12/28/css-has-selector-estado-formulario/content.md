Un formulario tiene una tarjeta que debe resaltarse cuando su campo contiene un valor inválido; otra tarjeta tiene una casilla que cambia el aspecto de su contenedor al marcarse. Es fácil escribir una función que recorra el DOM y agregue una clase en los padres. Es más difícil mantener esa clase sincronizada cuando los controles reciben valores desde el navegador, se reinician o se vuelven a renderizar. El selector relacional `:has()` permite que la tarjeta reaccione a sus descendientes sin introducir ese estado duplicado.

No significa que debamos trasladar toda la lógica de validación a CSS. Su mejor uso es expresar relaciones visuales que ya existen en el DOM. Esta guía muestra cómo utilizarlo de forma acotada, cómo manejar la especificidad y cómo distinguir las condiciones que pertenecen a la interfaz de las que deben permanecer en el modelo de la aplicación.

Se comprobó el comportamiento de un formulario sintético utilizando Chromium 158.0.8127.0 y Playwright 1.66.0: siete comprobaciones de soporte, estilos de validación, selección y cascada pasaron. No se midió el rendimiento de un producto real ni se verificaron todos los navegadores o WebViews móviles.

## El selector responde a una relación, no a un evento

En CSS tradicional, la regla `.field input:invalid` selecciona un campo que es inválido dentro de un elemento con clase `.field`. Si la intención era cambiar el borde de `.field`, ese selector escoge el elemento equivocado. El selector relacional permite indicar que el elemento que se va a estilizar es la tarjeta, siempre que exista un descendiente que satisfaga la condición.

```css
.field:has(> input:invalid) {
  border-color: #d32f2f;
}
```

El carácter `>` limita la relación al hijo directo. No es una necesidad de sintaxis, pero expresa mejor el contrato en un componente cuyo campo siempre es hijo directo. Si hay un campo anidado bajo otro contenedor intermedio, la regla no lo detectará. Eso puede ser exactamente lo deseado si existen tarjetas dentro de tarjetas.

Sin ese carácter, `.field:has(input:invalid)` coincide si hay un campo inválido en cualquier profundidad bajo la tarjeta. La versión más amplia puede ser correcta para un grupo lógico de varios controles; no es automáticamente mejor. El diseño del componente tiene que definir qué estructura admite. De esa definición sale el selector que corresponde.

Un límite sintáctico importa en casos complejos: no se puede anidar un `:has()` dentro de otro ni depender de pseudoelementos en su argumento. El motor de estilos evalúa esa condición cuando corresponde al cálculo de estilos. No necesitas asociar manualmente un evento de entrada ni quitar una clase cuando cambia la validez. Si se retira el campo del DOM o pasa a ser válido, la condición de selección deja de cumplirse.

## No mostrar un error antes de que la persona pueda corregirlo

Un campo requerido vacío puede ser inválido desde que aparece la página. Resaltar todos los contenedores en rojo al cargar un formulario técnicamente podría coincidir con el estado de validez, pero sería una experiencia poco útil. Para este caso, existe `:user-invalid`, que permite representar el estado de invalidación cuando el navegador considera que ha existido la interacción pertinente.

```html
<form>
  <div class="field">
    <label for="email">Correo de contacto</label>
    <input id="email" name="email" type="email" required
           aria-describedby="email-hint">
    <p id="email-hint">Usa una dirección válida.</p>
  </div>
  <button type="submit">Continuar</button>
</form>
```

```css
.field {
  border: 2px solid #687582;
  border-radius: .6rem;
  padding: .75rem;
}
.field:has(> input:user-invalid) {
  border-color: #b42318;
}
.field:has(> input:focus-visible) {
  outline: 2px solid #235ea8;
  outline-offset: 2px;
}
```

En la regla se mantiene el grosor del borde cuando cambia su color. Así se evita modificar la geometría del campo cada vez que se invalida o se corrige. El foco visible utiliza un contorno exterior independiente, de modo que un usuario que navega con teclado pueda reconocerlo sin que esa indicación desaparezca por la presencia de un error.

La validación nativa usa atributos y restricciones del campo que el navegador conoce. Si la aplicación trabaja con reglas asincrónicas, como comprobar una disponibilidad en el servidor, ese resultado debe ser parte del estado de la aplicación. Se puede representar mediante `aria-invalid="true"` junto con un mensaje apropiadamente asociado y estilizarlo en el contenedor:

```css
.field:has(> input[aria-invalid="true"]) {
  border-color: #b42318;
}
```

El atributo no realiza la validación ni vuelve seguro el envío del formulario. Acompaña la presentación accesible de un error que ya conoce el código de dominio. Un mensaje textual sigue siendo necesario cuando se debe explicar qué valor corregir: cambiar únicamente el color del borde no comunica el significado a todos los usuarios.

Además, no se deben mezclar las políticas para mostrar errores de interacción con las reglas de elegibilidad de una acción. Un formulario con un campo incorrecto no se convierte en válido porque el error todavía no sea visible. La decisión de enviar tiene que usar el resultado de validación, no la presencia de un borde rojo.

## La cascada puede hacer que la regla parezca no funcionar

La especificidad de `:has()` incorpora la especificidad más alta entre los selectores de sus argumentos. Este comportamiento permite escribir una regla precisa, pero puede volver difícil de sobreescribir una variante de componente si se añaden clases o identificadores a la condición.

```css
.panel:has(> .featured) { color: red; }
.panel { color: green; }
```

Aunque la segunda regla aparezca más tarde, la primera tiene más especificidad al incluir las dos clases. La causa del color rojo no es que CSS considere más importante cualquier condición relacional; se trata de los pesos acumulados concretos de esa declaración.

Si el estilo condicional se define como un valor que otras variantes del mismo componente pueden sobreescribir sin aumentar especificidad, puede utilizarse `:where()`.

```css
.panel:where(:has(> .featured)) { color: red; }
.panel { color: green; }
```

La parte contenida en `:where()` no agrega especificidad. Por ello, en este segundo ejemplo, la primera regla tiene el peso de `.panel`, igual que la segunda. Manteniendo las demás condiciones de cascada iguales, el orden de aparición determina el color.

Si se colocan las reglas en capas de cascada, primero hay que considerar la prioridad de esas capas. Aumentar especificidad por reflejo para ganar una regla de otra capa puede no resolver el problema. La guía sobre [prioridad de capas CSS](/posts/css-layer-prioridad-important-estilos-sin-capa/) explica ese orden con ejemplos independientes.

Hay una razón arquitectónica para prestar atención a esto en un sistema de diseño. Un estilo de estado que sea casi imposible de matizar puede obligar a todos los consumidores a introducir selectores más largos o `!important`, convirtiendo una pequeña relación en una acumulación de deuda. Define qué reglas son invariantes y qué reglas deben permitir variantes; usa la especificidad correspondiente.

## Casos que no necesitan un estado duplicado

Un grupo de opciones puede utilizar un radio o checkbox nativo y mantener un estilo de tarjeta mientras el control está seleccionado.

```html
<label class="choice">
  <input type="checkbox" name="remote">
  Incluir modalidad remota
</label>
```

```css
.choice {
  display: flex;
  align-items: center;
  gap: .5rem;
  background: white;
}
.choice:has(> input:checked) {
  background: #e0f2fe;
}
```

El estado de interacción es el del control y su estilo reacciona a una relación del DOM. Si un botón de reiniciar formulario limpia el checkbox, la condición deja de cumplirse sin necesitar un manejador dedicado a limpiar la clase de la tarjeta.

Otro caso es ajustar pequeñas decisiones de diseño según la presencia de contenido. Una tarjeta que contiene una imagen puede reservar una distribución distinta únicamente cuando hay una figura real. Otra puede reducir el espacio bajo un encabezado seguido inmediatamente de una descripción auxiliar. El selector relacional también permite seleccionar un elemento anterior en relación con un hermano siguiente, no solo padres.

En cambio, cuando el elemento que debe cambiar no comparte una relación clara dentro del DOM —por ejemplo, una notificación flotante ajena al formulario— suele ser más consistente utilizar el estado de aplicación. Un selector que recorra `body` para buscar cualquier campo inválido y después modifique toda la pantalla puede parecer conveniente, pero introduce una dependencia amplia y difícil de controlar.

Tampoco debe confundirse con una consulta de contenedor. Si una tarjeta cambia su diseño porque el espacio disponible es estrecho, eso depende del tamaño del contenedor, no de la relación entre sus nodos. La [guía de container queries](/posts/css-container-queries-tarjeta-reutilizable/) desarrolla esa decisión.

## Una prueba con Chromium y Playwright

El laboratorio ejecutado incluyó dos tarjetas, un formulario y una regla específica de cascada. Se cargó un documento sintético directamente en Playwright usando `page.setContent`, sin servidor ni servicios externos. Las declaraciones esenciales fueron:

```html
<style>
  .field { border: 2px solid gray }
  .field:has(> input:user-invalid) { border-color: red }
  .group:has(> input:checked) { background: gold }
  .field:has(> input:focus-visible) { outline: 3px solid blue }
  .panel:where(:has(> .featured)) { color: red }
  .panel { color: green }
</style>
<form>
  <label class="field" id="field">
    Correo <input id="email" required type="email">
  </label>
  <button id="submit">Guardar</button>
</form>
<label class="group" id="group">
  Activar <input id="flag" type="checkbox">
</label>
<div class="panel" id="panel">
  <span class="featured">Ejemplo</span>
</div>
```

El código de comprobación, con una página de Playwright ya creada, verifica estilos calculados en vez de buscar una clase en la etiqueta.

```js
import assert from 'node:assert/strict';

const border = () => page.locator('#field')
  .evaluate(x => getComputedStyle(x).borderTopColor);

const background = () => page.locator('#group')
  .evaluate(x => getComputedStyle(x).backgroundColor);

assert.equal(
  await page.evaluate(() => CSS.supports('selector(:has(*))')),
  true
);
assert.equal(await border(), 'rgb(128, 128, 128)');
await page.locator('#submit').click();
assert.equal(await border(), 'rgb(255, 0, 0)');
await page.locator('#email').fill('demo@example.test');
assert.equal(await border(), 'rgb(128, 128, 128)');
assert.equal(await background(), 'rgba(0, 0, 0, 0)');
await page.locator('#flag').check();
assert.equal(await background(), 'rgb(255, 215, 0)');
assert.equal(
  await page.locator('#panel').evaluate(x => getComputedStyle(x).color),
  'rgb(0, 128, 0)'
);
```

Las siete aserciones pasaron en el Chromium indicado. Esto confirma que el campo empezó sin borde de error, se invalidó tras intentar enviar, se recuperó cuando se introdujo una dirección válida, la casilla cambió el contenedor y la regla final de igual especificidad ganó.

No se comprobó el indicador de foco con teclado, aunque estuviera presente en el documento. Tampoco se midió el tiempo de recálculo de estilos ni se comprobó la compatibilidad con navegadores de versiones antiguas. Una prueba de renderizado en una versión moderna no sustituye esos experimentos.

## Compatibilidad y coste: acotar antes de medir

El soporte de `:has()` está extendido en navegadores modernos, pero una aplicación puede ejecutarse en WebViews con calendarios de actualización diferentes. Una mejora que sea únicamente decorativa puede introducirse de manera progresiva. El estilo base conserva la legibilidad y la versión con selector relacional añade el realce:

```css
.field input:invalid {
  border-color: #b42318;
}
@supports selector(:has(*)) {
  .field:has(> input:user-invalid) {
    border-color: #b42318;
  }
}
```

El fallback puede necesitar su propia política para no mostrar todos los errores al entrar. En el caso de una función esencial que deba mantener exactamente la misma apariencia en navegadores sin soporte, es razonable mantener una clase derivada del modelo y no aceptar una degradación. Utilizar `:has()` como mejora no exige eliminar toda alternativa del código.

Respecto al rendimiento, las relaciones amplias aumentan el ámbito que potencialmente puede verse afectado por cambios. Es diferente preguntar si una tarjeta tiene un hijo directo marcado que preguntar si cualquier punto del DOM contiene un elemento con determinada propiedad. El efecto real depende del documento, frecuencia de cambios y optimizaciones del motor.

Para investigar un problema existente, Chrome DevTools ofrece estadísticas de selectores dentro de eventos de recálculo de estilos. Una prueba comparativa propuesta consiste en grabar la misma interacción en el mismo conjunto de datos con dos reglas equivalentes, una acotada y otra amplia, y revisar los eventos de recálculo. Activa las estadísticas solo durante el diagnóstico, porque su propia captura añade sobrecarga. Compara intentos de coincidencia y tiempo efectivo, no solo el número de caracteres del selector.

No se debe deducir una cifra general de mejora a partir de un selector que pasa una prueba funcional. Puede ser que el coste dominante de una interfaz corresponda a renderizar componentes, ejecutar JavaScript o cambiar el diseño, no al selector. Si no se observa un problema de rendimiento, prioriza una regla legible y bien delimitada.

En resumen, el selector relacional resulta especialmente útil cuando el estado visual del padre depende de un estado ya representado por un hijo. Permite eliminar la sincronización incidental de clases, pero no desplaza validaciones, permisos ni comandos de negocio. El mejor selector es el que describe exactamente una relación del componente y mantiene su estilo comprobable, accesible y fácil de sobreescribir cuando el sistema de diseño lo requiera.
