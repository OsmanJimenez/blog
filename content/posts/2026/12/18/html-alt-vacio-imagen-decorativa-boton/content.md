Si una imagen no añade nada al texto o a la acción que la acompaña, escribe `alt=""`. No es lo mismo que omitir `alt`: el vacío expresa una decisión, mientras que la ausencia no ofrece una alternativa. Si la imagen es el único contenido de un botón o un enlace, comprueba primero de dónde sale el nombre de ese control. Un icono oculto con `aria-hidden="true"` no puede hacer de etiqueta por sí solo.

Probamos seis casos locales en Chromium 158.0.8127.0. La imagen decorativa con `alt=""` no apareció en la instantánea de accesibilidad; la misma imagen sin atributo sí apareció como una imagen sin nombre. Tres variantes produjeron un botón llamado «Descargar informe» y una variante expuso un botón sin nombre. La prueba inspeccionó el árbol con Playwright: no reprodujo el habla de un lector de pantalla ni verificó otros motores.

## El contexto decide si la imagen es decorativa

El [árbol de decisión de W3C WAI](https://www.w3.org/WAI/tutorials/images/decision-tree/) empieza por preguntarse qué aporta la imagen en ese lugar. Un círculo verde junto a «Disponible» puede ser decoración. Ese mismo círculo dentro de una tabla donde el color es el único indicador tiene información que no se puede tirar. En ese caso, mejor mostrar también el estado como texto: ayuda a quien no distingue colores, a quien usa el teclado y a quien consume la página sin ver la imagen. Si se añade el texto, el círculo ya puede tener alternativa vacía sin perder el dato.

El contexto también cambia qué escribir. En una ficha que ya dice «Descarga de informes», una ilustración de una carpeta archivada puede ser solo ambiente. En un botón que solo contiene una flecha, la alternativa no es «Flecha hacia abajo», salvo que la dirección sea lo importante para la tarea. Si el botón descarga un informe, «Descargar informe» expresa la función. Si reproduce la siguiente pista o mueve una fila hacia abajo, necesita otro nombre aunque muestre el mismo dibujo. Por eso conviene almacenar la intención del icono en el componente consumidor, no en el archivo de imagen reutilizado.

Las [imágenes decorativas](https://www.w3.org/WAI/tutorials/images/decorative/) no deben introducir ruido en la lectura. Pero una captura que documenta el orden de dos controles o un gráfico con valores no se vuelve decorativo porque cueste explicarlo. Describe lo que cambia la conclusión y añade los detalles largos cerca de la figura, mediante texto o tabla. Poner todos los datos en una sola cadena de `alt` hace la explicación difícil de recorrer y no da una tabla reutilizable. Si el texto del artículo ya comunica íntegramente el dato, vuelve a evaluar si esa imagen aporta una segunda perspectiva o solo lo repite.

## Qué cambia entre vacío, ausente y oculto

Un atributo presente y vacío identifica intencionalmente una imagen que el usuario no necesita para entender ese lugar de la página. Quitar el atributo para «limpiar» el marcado elimina la señal. Según el navegador y la tecnología de asistencia, una imagen sin alternativa puede anunciarse de alguna forma, incluso con información poco útil derivada del recurso. No hay que apostar por un anuncio exacto: en la prueba de esta guía Chromium conservó un nodo de imagen sin nombre.

`aria-hidden="true"` opera sobre la exposición a las tecnologías de asistencia. No retira visualmente el elemento, no añade una alternativa y no le quita de manera general el foco de teclado a un elemento que pueda recibirlo. Por eso no debería usarse en el botón ni en un contenedor que abarque controles interactivos. Si ocultas un dibujo interno que no aporta información, conserva una etiqueta real en el botón. En un `img` decorativo suele bastar `alt=""`; añadir ambos por sistema no corrige un componente que olvidó su propio nombre.

Si ves `alt=" "`, sustitúyelo por la cadena vacía cuando el objetivo sea indicar decoración. Evita también valores como «imagen», «icono» o el nombre del archivo: llenan un atributo, pero no dicen qué función cumple. Cuando sí existe una alternativa real, redáctala en el mismo idioma que la interfaz y piensa si seguirá siendo correcta cuando el archivo visual cambie.

## Reproduce la diferencia entre seis casos

Guarda este HTML en un archivo de prueba. Para que se vea un recurso válido, crea `marca.gif` con cualquier GIF pequeño de prueba o sustituye esa ruta por una imagen propia. El laboratorio usó un GIF local embebido para no depender de solicitudes externas. Todos los casos usan el mismo dibujo: lo que cambia es su propósito o cómo se nombra el control.

~~~html
<p>Disponible <img alt="" src="marca.gif"></p>
<p>Disponible <img src="marca.gif"></p>

<button>
  <img alt="" src="marca.gif"> Descargar informe
</button>

<button>
  <img alt="Descargar informe" src="marca.gif">
</button>

<button>
  <img alt="Descargar informe" aria-hidden="true" src="marca.gif">
</button>

<button aria-label="Descargar informe">
  <img alt="" src="marca.gif">
</button>
~~~

El atributo ausente en el segundo párrafo y el quinto ejemplo son controles negativos deliberados, no patrones para copiar en producción. Con una página Playwright ya abierta, `await page.locator('body').ariaSnapshot()` muestra una representación de roles y nombres. Estos fueron los resultados observados, en orden:

| Caso | Lo que mostró la instantánea |
| --- | --- |
| Estado y decoración con alternativa vacía | Párrafo con «Disponible», sin nodo de imagen |
| Estado y decoración sin atributo | Párrafo con «Disponible» e imagen sin nombre |
| Botón con palabra visible e imagen decorativa | Botón «Descargar informe» |
| Botón con alternativa funcional en la única imagen | Botón «Descargar informe» e imagen con ese nombre |
| Botón cuya única imagen está oculta a asistencia | Botón sin nombre |
| Botón nombrado directamente e imagen decorativa | Botón «Descargar informe» |

La instantánea no promete que el lector anuncie cada nodo de la tabla de una forma determinada. En particular, el botón cuyo nombre se deriva de la imagen conserva un hijo en la representación observada, pero no conviene inferir cuántas palabras oirá alguien. La prueba que interesa para un control consiste en poder identificarlo por su rol y nombre y realizar la acción correcta, no en exigir que cada motor publique la misma jerarquía interna.

## Elige una sola fuente principal para el nombre

Si puedes dejar texto visible, esa es la opción que elegiría. El nombre accesible tiende a acompañar al rótulo que todo el mundo ve, simplifica la traducción y evita que el icono necesite una explicación paralela. Si una acción es poco frecuente o puede confundirse con otra, ahorrarse unos caracteres con un botón de solo icono puede trasladar el costo al usuario. Un texto corto suele ser una mejor inversión.

Cuando el diseño requiere un botón de solo icono, dar un `aria-label` localizado al control y dejar el dibujo decorativo separa la acción de sus recursos visuales. Otra opción, documentada para [imágenes funcionales por WAI](https://www.w3.org/WAI/tutorials/images/functional/), es nombrar la acción desde la alternativa de la imagen si es el único contenido que identifica el control. Funciona para un botón o enlace con una imagen apropiada, pero introduce la dependencia que vio el laboratorio: si otra capa marca la imagen como oculta, el nombre puede desaparecer.

No añadas un `aria-label` distinto al texto visible por rutina. El nombre calculado puede dejar de coincidir con las palabras que una persona ve y podría usar al controlar la interfaz por voz. Tampoco dupliques sistemáticamente el nombre en el texto y en el `alt` del icono. Por ejemplo, «Descargar informe Descargar informe» no es una mejora. El [algoritmo de nombre accesible](https://www.w3.org/TR/accname-1.2/) ayuda a entender por qué un atributo explícito, el contenido o los nodos ocultos tienen papeles distintos. En una revisión, inspecciona el nombre final en vez de sumar atributos hasta que una advertencia desaparezca.

Si hay tres descargas juntas, considera si «Descargar informe» tres veces permite elegir. Cuando cada control pertenece a un documento distinto, una etiqueta como «Descargar informe de ventas» puede ser útil, siempre que conserve el rótulo visible si existe. Si el nombre del archivo cruza varias líneas o cambia con la traducción, puedes derivar el nombre de piezas visibles mediante referencias, pero comprueba que los identificadores sean únicos cuando se repiten tarjetas. No hagas que cada tarjeta dependa de un único ID estático de la plantilla.

## Lleva el criterio a los tests del producto

En una pantalla real, prueba el patrón que elegiste por su nombre específico. Por ejemplo, usa `getByRole('button', { name: 'Descargar informe', exact: true })` sobre un bloque que contenga un único informe. Si aparecen varios resultados, quizá haga falta distinguir el nombre o acotar la prueba a un bloque con significado. Elegir el primer resultado por posición solo cambia qué elemento toma el test; no resuelve la ambigüedad de la interfaz.

Después ejecuta la acción y comprueba su resultado con un documento sintético. Que el selector encuentre el botón no demuestra que el archivo se descargó, ni que el teclado pueda llegar al control. Recorre el formulario con Tab, verifica que el foco se vea y activa el botón con el teclado. Si un componente pasa a un estado deshabilitado, confirma que el nombre siga explicando la acción aunque esta no esté disponible. Si el icono cambia con la carga, distingue el estado temporal de la acción permanente en lugar de renombrar arbitrariamente el botón en cada renderizado.

Un caso negativo útil no tiene por qué obligarte a versionar una captura de todo el árbol. Puedes montar el botón de solo icono con el componente de dibujo del producto y comprobar que el botón conserva un nombre al actualizar las dependencias o cambiar el tipo de recurso. Para íconos que acompañan palabras, comprueba que el nombre sea exactamente el visible, sin repetirlo. Y para una figura informativa, prueba que el nombre del recurso explique el dato pertinente, no que contenga una palabra genérica.

El laboratorio es un control pequeño para Chromium. Antes de afirmar compatibilidad de una biblioteca, verifica la combinación de navegador y lector de pantalla que te importa, en el idioma y tamaño de ventana del producto. Si el componente representa una tarjeta, revisa también la posición y el orden de lectura con los datos que realmente recibe. La pregunta final es sencilla: si quitas el dibujo o dejas de verlo, ¿sigues sabiendo qué dice este contenido y qué hace este control? Si la respuesta es no, el dibujo no es decorativo en ese lugar o la acción todavía no tiene una etiqueta adecuada.

En un sistema de componentes, conviene mantener una prueba con dos instancias del mismo icono: una al lado de una palabra visible y otra como único contenido de un botón. La primera no necesita repetir el nombre y la segunda sí necesita una etiqueta funcional. Así puedes modificar el icono compartido sin que una corrección local quite información en la otra instancia. Una etiqueta accesible tampoco compensa un control con una zona de pulsación diminuta; son comprobaciones independientes.

## Fuentes

- [W3C WAI: árbol de decisión para alt](https://www.w3.org/WAI/tutorials/images/decision-tree/)
- [W3C WAI: imágenes decorativas](https://www.w3.org/WAI/tutorials/images/decorative/)
- [W3C WAI: imágenes funcionales](https://www.w3.org/WAI/tutorials/images/functional/)
- [W3C: cálculo del nombre y descripción accesibles](https://www.w3.org/TR/accname-1.2/)
