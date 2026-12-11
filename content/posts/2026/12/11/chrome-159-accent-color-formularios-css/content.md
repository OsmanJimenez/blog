Chrome 159 llegó al canal estable de Windows, macOS y Linux el 8 de diciembre de 2026. Entre los cambios de CSS hay uno fácil de pasar por alto si mantienes un sistema de diseño: `AccentColor` y `AccentColorText` ahora siguen el acento efectivo del elemento, no solo el acento del sistema. Si tu aplicación tiene un tema violeta y otro verde, una etiqueta puede tomar el mismo acento que su casilla nativa sin repetir el color. También funciona al revés: si usabas esas palabras clave para mostrar deliberadamente el acento del sistema, un contenedor temático puede hacer que dejen de mostrarlo.

## Qué cambia respecto a Chrome 158

`accent-color` no se estrenó en Chrome 159. Ya podías usar esa propiedad para teñir controles nativos que admiten un acento, como casillas, botones de opción, deslizadores y barras de progreso. El cambio es cómo Chromium resuelve dos **valores de color de CSS** que puedes usar en otras propiedades:

- `AccentColor` toma el acento efectivo del elemento en condiciones normales.
- `AccentColorText` toma el color de primer plano que el navegador elige para contrastar con ese acento. No es una instrucción para convertir en blanco cualquier texto ni una garantía para combinaciones arbitrarias.

En Chrome 158 y anteriores, no podías contar con que esos valores siguieran un violeta declarado mediante `accent-color`. En particular, **que el navegador reconozca la palabra clave no demuestra que la vincule con la propiedad**. Es la diferencia entre poder escribir `background-color: AccentColor` y obtener el mismo acento que se definió para ese componente.

El comportamiento sigue el [borrador de CSS Color 4](https://www.w3.org/TR/2026/CRD-css-color-4-20261207/): en modo de colores forzados no debe sustituirse la paleta del usuario por el acento de marca. Las [notas de Chrome 159](https://chromestatus.com/release-notes/159) documentan el cambio de Chromium. Ninguna fuente implica que todos los motores hayan cambiado el mismo día.

## Cómo cambiar el color de una casilla sin reemplazarla

Si solo quieres cambiar el color de una casilla, empieza por `accent-color` en una etiqueta o un contenedor. No escondas el control ni lo reconstruyas con un elemento que después necesite teclado, foco y semántica propios. Este ejemplo usa una casilla de verdad y una etiqueta visual a su lado:

```html
<label class="opcion">
  <input type="checkbox" name="avisos" checked />
  Recibir resumen semanal <span class="insignia">Semanal</span>
</label>
```

```css
.opcion {
  --acento: #5b21b6;
  --sobre-acento: #fff;
  accent-color: var(--acento);
}

.insignia {
  background-color: var(--acento);
  color: var(--sobre-acento);
  padding: 0.15em 0.55em;
  border: 1px solid transparent;
  border-radius: 0.35em;
}

@media (forced-colors: active) {
  .insignia {
    border-color: CanvasText;
  }
}
```

Esta base mantiene explícita la pareja de colores de la insignia. Si el navegador ignora `accent-color` en ese control, la casilla conserva su apariencia nativa y sigue siendo operable. Si el producto permite varios temas, cambia `--acento` y `--sobre-acento` juntos y verifica el contraste de cada pareja, en vez de conservar blanco para todos los fondos. En el modo de colores forzados, no uses `forced-color-adjust: none` para retener el violeta: lo importante es que la casilla, el foco y la etiqueta se distingan con la paleta elegida por el usuario.

Para comparar el comportamiento de Chrome 159 con el de un navegador anterior, añade temporalmente esta clase auxiliar a la casilla de prueba **en su contenedor**:

```css
.opcion.probar-acento .insignia {
  background-color: AccentColor;
  color: AccentColorText;
}
```

Cambia `--acento` de violeta oscuro a verde claro desde el inspector. En Chrome 159, con colores forzados desactivados, la insignia debe seguir el nuevo acento y el navegador resuelve su primer plano correspondiente. En una implementación que acepta los valores pero conserva su significado anterior, la insignia puede quedarse con el acento del sistema. Si no reconoce la sintaxis, las declaraciones anteriores siguen siendo la base. Una diferencia de tonalidad en partes concretas de la casilla no significa por sí sola que la prueba falló: el navegador conserva el dibujo de su control nativo.

## Por qué `@supports` no basta aquí

`@supports (color: AccentColor)` comprueba si el motor acepta ese valor para `color`; no comprueba qué acento termina usando. Un navegador con el comportamiento anterior puede responder que sí. Es fácil que una mejora razonable en un prototipo se convierta en una regresión visual al usar esa consulta para sobreescribir los tokens de todos los temas.

Si necesitas que el acento personalizado coincida en toda la matriz de navegadores, conserva los tokens explícitos como en el primer ejemplo. Si el color exacto es opcional y aceptas que un motor anterior muestre su acento del sistema, el par `AccentColor` y `AccentColorText` puede ser una mejora progresiva útil. Aplica ambos valores al mismo elemento y asegúrate de que el fondo al que acompaña el texto sea realmente `AccentColor`. No los uses para deducir el contraste sobre fotos, fondos con transparencia o degradados.

Tampoco usaría el número de versión como interruptor de producción. Chrome de escritorio, navegadores derivados, WebViews y Chrome en iOS no forman una única matriz de compatibilidad. Que la tienda muestre el número 159 en un dispositivo no prueba por sí solo el comportamiento de su motor. Para una prueba controlada, usa el comparador anterior y revisa la [prueba pública de interoperabilidad](https://wpt.fyi/results/css/css-ui/accent-color-text-keyword-resolution.html); para servir el sitio, conserva una base funcional aunque la mejora no esté disponible.

## Qué proyectos probar primero

**Bibliotecas de componentes con temas por contenedor.** Monta dos instancias del mismo selector con acentos diferentes, no dos páginas separadas. Así comprobarás que la insignia no toma el color del tema global y que una regla heredada no tiñe componentes vecinos. Añade una historia con un acento claro y otra con uno oscuro.

**Formularios y paneles con controles nativos.** Revisa casillas marcadas, vacías, deshabilitadas e indeterminadas si tu interfaz las usa. Comprueba foco por teclado y que pulsar sobre la etiqueta active la casilla. Una marca de selección, un texto o un icono deben seguir indicando el estado; el color de una insignia no debe ser el único indicio.

**Productos que mezclan acento del sistema y marca.** Busca `AccentColor` y `AccentColorText` antes de migrar nada. Si una vista de preferencias promete respetar la paleta del dispositivo, prueba esa vista dentro del contenedor temático real. Cuando deba conservar el comportamiento por defecto, evita que herede el acento de marca; `accent-color: auto` en su ámbito es un punto de partida, no una promesa de que todos los motores expongan el valor exacto del sistema.

Para cerrar la prueba, compara dos versiones de Chromium a ambos lados del cambio, un Firefox y Safari de tu matriz, y al menos un entorno donde puedas activar colores forzados. En aplicaciones híbridas, ejecuta el caso en el WebView que realmente usa el producto. No necesitas rehacer el formulario: empieza con la pantalla donde más valor tenga compartir el acento o más riesgo haya de heredarlo sin querer.
