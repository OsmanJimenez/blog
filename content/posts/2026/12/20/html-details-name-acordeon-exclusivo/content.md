Si tu interfaz admite que todas las secciones queden cerradas y abrir una debe cerrar la anterior, el navegador puede gestionar ese estado. Pon el mismo `name` en los `<details>` de una instancia. No hace falta que un manejador de clic recorra los paneles ni que el componente vuelva a escribir el atributo `open` después de cada interacción. La decisión más importante no está en el código: si alguien necesita comparar dos respuestas, normalmente conviene quitar el `name` y dejar que abra las dos.

En una página de documentación, por ejemplo, tiene sentido mostrar por separado cómo funciona una entrega a domicilio y cómo se recoge un pedido. Pero si la persona tiene que comparar las condiciones de ambos métodos, cerrar uno cada vez que abre el otro la obliga a memorizar lo que acaba de leer. En ese caso las dos secciones deben conservar su estado independiente. En cambio, si el detalle de cada opción es largo, secundario y no se compara con el de las demás, un acordeón exclusivo puede reducir el desplazamiento sin imponer ese costo.

## La exclusividad es de la instancia, no del contenedor

El nombre identifica al grupo de paneles en el mismo árbol del DOM. Los elementos pueden tener distintos padres. En una página tradicional, dos componentes renderizados en esquinas distintas pueden interferir si los dos emiten `name="faq"`. Cambiar la clase CSS del ancestro, renombrar el `id` del componente o añadir una etiqueta `<section>` no cambia esa regla. Si abrir «Cambios de reserva» cierra «Entrega» en otra sección, revisa primero los nombres que terminaron en el HTML antes de buscar un listener que cambie el estado.

Para producción, genera un nombre estable por instancia: `ayuda-pedido-917` y `ayuda-producto-917`, por ejemplo, identifican dos superficies distintas aunque compartan una entidad. El sufijo debe distinguir las instancias que coexisten, no solo el dato que renderizan. Si hay HTML del servidor y render en el cliente, ambos deben llegar al mismo nombre; no lo compongas con un valor aleatorio generado separadamente en cada fase. Un nombre vacío no agrupa. En un componente con Shadow DOM, no des por hecho que agrupar en un árbol enlaza con los nodos de otro: comprueba dónde vive el elemento real.

En los grupos con nombre, deja como máximo un `open` inicial en el código fuente. También puedes no poner ninguno. Si el negocio pide que siempre haya uno abierto, ese requisito es diferente: el control nativo permite activar de nuevo el resumen abierto y cerrar la última sección. Interceptar ese clic para volverla a abrir al siguiente evento suele crear un instante de cierre inútil y complica el soporte de teclado. Es mejor representar la regla directamente con un componente capaz de mantener exactamente una sección activa, o discutir si realmente hace falta.

El contenido de `<summary>` debe explicar qué descubre la persona al abrirlo. Un título como «Plazo para cambios» aporta más que «Ver más». Conserva el marcador nativo o reemplázalo con una indicación equivalente de estado, conserva un foco visible y evita anidar botones y enlaces como si fueran parte del título. Si un encabezado también necesita «Copiar enlace» o «Eliminar», trata esas acciones como controles separados y prueba el recorrido. El resumen es el activador del panel y merece un objetivo propio, sin depender de que el usuario sepa qué parte de una fila hace qué.

## Un caso mínimo de interferencia que un clic normal no descubre

El ejemplo siguiente está diseñado como prueba, no como plantilla. Los paneles `a` y `b` tienen `open` inicial en el mismo grupo a propósito: ese HTML no es válido como componente de producción. El panel `c` comparte nombre con ellos aunque está en otro contenedor. `d` tiene otro nombre y los paneles `u` y `v` no están agrupados; funcionan como controles para detectar si un código de cierre toca a más elementos de los que debería. Los `<summary>` son los objetivos de teclado, no se llama a `.click()` sobre cada `<details>`.

```html title="acordeon.html"
<!doctype html>
<html lang="es">
<meta charset="utf-8">
<title>Prueba de acordeones</title>
<section>
  <details id="a" name="faq" open>
    <summary>Entrega</summary>Información de la entrega
  </details>
  <details id="b" name="faq" open>
    <summary>Retiro</summary>Información del retiro
  </details>
</section>
<aside>
  <details id="c" name="faq">
    <summary>Cambios</summary>Condiciones para un cambio
  </details>
  <details id="d" name="producto" open>
    <summary>Producto</summary>Información del producto
  </details>
</aside>
<details id="u" open><summary>Uno</summary>Primera ficha</details>
<details id="v" open><summary>Dos</summary>Segunda ficha</details>
</html>
```

En la consola, esta función muestra qué atributo existe realmente después de cada operación. Es mejor observar el estado del elemento que inferirlo por el color del encabezado: un CSS que indique abierto y un panel que el navegador mantiene cerrado no significan lo mismo.

```js title="Inspección del estado"
const estado = () => Object.fromEntries(
  [...document.querySelectorAll('details')].map(d => [d.id, d.open])
);
estado();
```

Abre la página y registra el primer estado. Lleva el foco primero a «Retiro» y pulsa Enter. Luego lleva el foco a «Cambios» y pulsa Espacio una vez para abrirlo y otra para volverlo a cerrar. No hace falta conservar el foco del navegador entre cada consulta de consola: si lo has movido al escribir, regresa al resumen correspondiente con Tab y comprueba dónde estás. Así separas la comprobación de estado del DOM de una prueba de orden de tabulación; ambas son útiles, pero ninguna sustituye a la otra.

Para comprobar un flujo no originado en el teclado, usa las dos líneas siguientes. JavaScript puede pedir la apertura sin simular un clic. Hacer que `open` exista, incluso con el texto `false`, es una orden de apertura. Para cerrar `b`, asigna `b.open = false` o elimina el atributo con `removeAttribute`.

```js title="Cambio programático"
document.querySelector('#a').open = true;
document.querySelector('#b').setAttribute('open', 'false');
estado();
```

### Cómo interpretar las cinco lecturas

Reproduje las cinco lecturas con Chromium 158.0.8127.0 y Playwright: el HTML se cargó en una página aislada, las teclas se enviaron directamente a cada resumen y la última operación modificó el atributo y la propiedad en el DOM. La tabla recoge lo observado. No se probó el orden de tabulación manual, un lector de pantalla, la URL al recargar ni otro motor.

El grupo `faq` está formado por `a`, `b` y `c`. El caso de dos atributos iniciales sirve para ver en qué momento se aplica la exclusividad, no para enseñar a confiar en cómo se corrige un documento inválido. Hay dos situaciones distintas: al insertar un elemento ya abierto en un grupo ocupado, se puede cerrar el que acaba de insertarse; al pedir que se abra un miembro que está en el grupo, se cierra el que ya estaba abierto. A un componente que monta o vuelve a ordenar paneles le importa esa distinción. Si la apertura inicial es importante, expresa una sola selección válida desde el origen y pruébala en el DOM resultante, no solo en una captura de las propiedades de entrada.

| Operación | `a` | `b` | `c` | Qué se está comprobando |
| --- | --- | --- | --- | --- |
| Cargar con dos `open` iniciales | abierto | cerrado | cerrado | El ejemplo fuerza la corrección de la entrada inválida. |
| Enter en Retiro | cerrado | abierto | cerrado | El control nativo cede el turno a otro miembro. |
| Espacio en Cambios | cerrado | cerrado | abierto | Otro contenedor no delimita el grupo. |
| Espacio en Cambios de nuevo | cerrado | cerrado | cerrado | Cero abiertos también es un estado válido. |
| Abrir `a`, luego asignar `open="false"` a `b` | cerrado | abierto | cerrado | La mera presencia del atributo solicita apertura. |

En los cinco pasos `d`, `u` y `v` siguieron abiertos. Comprueba ese control cuando repitas el laboratorio. Sin ese control podrías escribir un script que cierra todo lo demás al encontrar un panel abierto y creer que reproduce el comportamiento nativo. El caso de `u` y `v` también es una comprobación sencilla para separar el soporte de `<details>` del soporte de grupos: si tu navegador abre y cierra cada panel pero deja varios de `faq` abiertos, hay desplegables funcionales, pero todavía no la exclusividad que esperabas.

Como verificación adicional en tu entorno, lleva a esta prueba una segunda variante válida: quita el `open` de `b` en el HTML inicial y cambia el nombre de `c` a `cambios-pedido`. Después de abrir `b`, abrir `c` debería preservar `b` porque ahora no comparten grupo. Eso prueba la corrección concreta para dos componentes que se molestan entre sí, en vez de celebrar que quitar JavaScript no produjo un error de consola. Prueba además el clic en un navegador de destino: que el estado responda a los controles de teclado no demuestra cómo se presentan esos controles en todos los dispositivos, ni cómo los anuncia una tecnología de asistencia.

## Si escuchas cambios, no mantengas dos dueños del estado

Hay proyectos que necesitan enviar una señal cuando queda abierta la ficha de ayuda o guardar qué subsección se estaba leyendo. Eso no obliga a reimplementar el cierre de los otros paneles. Puedes escuchar `toggle` directamente en cada elemento y leer su `open`. El evento describe un cambio de estado, pero no siempre revela quién lo causó: abrir un miembro cierra otro, el código también puede abrir paneles y varias modificaciones sucesivas del mismo elemento pueden combinarse antes de que su evento se entregue. Sumarlos como «clics de usuario» te daría una métrica distinta de la que pretendías medir.

```js title="Registrar el estado visible sin reescribirlo"
for (const panel of document.querySelectorAll('details[name="faq"]')) {
  panel.addEventListener('toggle', () => {
    if (panel.open) console.info('Panel visible:', panel.id);
  });
}
```

El ejemplo registra apertura efectiva; no registra motivos ni mide tiempo de lectura. Si necesitas distinguir una intención explícita, observa aparte las acciones del control y nombra la señal de acuerdo con lo que viste. Si necesitas sincronizar una vista secundaria, lee cuál de todos los paneles está abierto cuando actualizas esa vista, en lugar de asumir un orden fijo entre la notificación del que se cerró y la del que se abrió. Una indicación visual local, como el cambio de color del resumen, se puede derivar con `details[open] > summary` sin depender del evento. No uses solo el color para indicar estado.

El caso más frágil es un framework que renderiza todos los `open` a partir de un estado que nunca actualiza al cierre nativo y después vuelve a escribirlos al montar una vista. Si decides dejar el estado en manos de HTML, configura el estado inicial una vez y deja que el navegador procese las interacciones normales; cualquier persistencia debe observar el resultado. Si la URL o un flujo de negocio tiene que ser la fuente de verdad, recorre también qué pasa al volver atrás, al montar otra vez el componente y cuando una actualización de datos elimina el panel activo. En esa arquitectura un controlador deliberado puede tener sentido. Lo importante es no tener un controlador y el navegador intentando imponer decisiones diferentes en respuesta a la misma acción.

## Tres reglas de producto y tres implementaciones

| Si necesitas… | Implementación que probaría primero | Qué deberías exigirle a la prueba |
| --- | --- | --- |
| Comparar dos respuestas o conservar varias abiertas | `<details>` independientes, sin `name` común | Abrir un segundo panel no oculta el que se está consultando. |
| Ahorrar espacio dejando cero o una respuestas abiertas | `<details name>` con un nombre por instancia | Abrir una cierra la anterior del mismo grupo, no las de otro. |
| Mantener exactamente un panel abierto o coordinar la apertura con un flujo de negocio | Un acordeón propio con botones y estado explícito | El requisito se conserva al usar teclado, volver atrás y reemplazar datos. |

En la tercera fila hay una obligación adicional: un indicador visual no informa por sí solo si el botón controla un panel abierto o cerrado. El patrón del [W3C para acordeones](https://www.w3.org/WAI/ARIA/apg/patterns/accordion/) describe encabezados con botones, `aria-expanded` que acompaña al estado y `aria-controls` para identificar el panel. Si la sección visible no puede cerrarse, el patrón también contempla indicar esa restricción. No traslades ese marcado al resumen nativo como receta: el navegador ya aporta semántica para `<summary>`, y una segunda declaración de estado puede desincronizarse. Usa el patrón para el componente propio, y comprueba allí tanto el estado como el manejo de Enter y Espacio.

Esta decisión no es la misma que elegir una capa. Si la información debe mostrarse encima, abrirse como menú o pedir una confirmación modal, desplegar un bloque en el flujo no cumple ese contrato. La guía de [cuándo usar `popover` o `<dialog>`](https://blog.osmanjimenez.dev/posts/html-popover-vs-dialog/) separa precisamente esos comportamientos. Tampoco uses los resúmenes como sustituto de pestañas: en un sistema de pestañas el usuario selecciona una vista de un conjunto y espera la semántica de ese patrón, no una colección de secciones que se abren y cierran.

## Decide qué pasa donde no hay exclusividad nativa

La [documentación de Chrome para desarrolladores](https://developer.chrome.com/docs/css-ui/exclusive-accordion) sitúa la implementación de grupos a partir de Chromium 120, Firefox 130 y Safari 17.2 en su tabla de motores. No deduzcas la versión de una WebView o de un dispositivo gestionado solo por el nombre del navegador que lo contiene. Si el despliegue llega a equipos antiguos, una comprobación de comportamiento aporta más que saber si el navegador reconoce el elemento. Carga dos desplegables con el mismo nombre, abre el segundo por teclado y lee la propiedad del primero: que `open` funcione por separado no contesta si existe exclusión.

En contenido de ayuda, la degradación preferible suele ser aceptar varios paneles abiertos: la persona sigue accediendo a todas las respuestas y no tienes otro código que mantener. No merece la pena cargar un cierre manual si el único impacto es ver algo más de contenido. Si la exclusividad sí importa en un navegador sin soporte, usa un respaldo definido y con ámbito de instancia. Pruébalo tanto con el motor que lo necesita como con uno que ya aplica exclusividad para asegurarte de que no actúan dos mecanismos. Si el respaldo corre en `toggle`, recuerda que la notificación es posterior al cambio y no equivale a la exclusión inmediata del navegador; si el producto exige una transición inmediata y controlada, esa diferencia forma parte de la decisión.

Antes de retirar el acordeón actual, haz una comprobación breve en la página donde lo vas a usar. Renderiza dos instancias, abre un panel de la primera y otro de la segunda y comprueba que ambos siguen abiertos. Recorre los resúmenes con Tab en los dos sentidos; activa uno con Enter y otro con Espacio. Comprueba dónde queda el foco si un cambio programático cierra una sección que lo contenía. Por último, amplía el texto y revisa que las etiquetas largas y el indicador de apertura se sigan entendiendo sin depender del puntero. Si necesitas garantizar anuncios con lectores de pantalla concretos, inclúyelos en tu matriz de prueba: un DOM que se abre correctamente es necesario, pero no prueba qué oyó una persona.

Lo que conviene eliminar al migrar no es cualquier JavaScript, sino el código que duplica una regla que el navegador ya puede cumplir. Si la exclusividad no ayuda, elimina también la regla: una página de ayuda no gana nada ocultando una respuesta que la persona todavía está usando.

## Fuentes y referencias

- [WHATWG HTML: elemento details y grupos con name](https://html.spec.whatwg.org/multipage/interactive-elements.html#the-details-element)
- [Chrome for Developers: acordeón exclusivo y compatibilidad](https://developer.chrome.com/docs/css-ui/exclusive-accordion)
- [W3C WAI APG: patrón para acordeones](https://www.w3.org/WAI/ARIA/apg/patterns/accordion/)
