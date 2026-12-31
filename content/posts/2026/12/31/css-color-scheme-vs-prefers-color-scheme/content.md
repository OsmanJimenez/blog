Una aplicación adapta su fondo y sus tarjetas al modo oscuro del dispositivo, pero los campos de texto y las barras de desplazamiento siguen claros. Otro usuario elige el tema claro desde la configuración del producto y descubre que algunos controles conservan el aspecto oscuro. Ambos síntomas suelen indicar que el sitio está coordinando mal dos decisiones distintas.

`prefers-color-scheme` sirve para consultar la preferencia de apariencia que el navegador comunica a las hojas de estilo. `color-scheme` expresa qué esquemas admite la caja para que la interfaz dibujada por el propio navegador utilice colores adecuados. Ninguno de los dos sustituye a la paleta y los estados que define el producto.

La diferencia importa especialmente si tienes un selector de tres opciones: claro, oscuro y automático. El tema elegido en tu aplicación puede no coincidir con la preferencia que informa la consulta de medios.

En esta guía se ejecutaron 17 casos en Chromium 158.0.8127.0 con Playwright. Once comparan colores computados de un campo de entrada, colores del sistema CSS y preferencias emuladas; otros seis verifican un selector manual y automático que coordina estos valores con la paleta propia. No se midió el primer fotograma de una carga real, no se auditó el contraste de toda una aplicación y no se hicieron pruebas en otros motores ni en dispositivos físicos.

## Dos preguntas, dos mecanismos

Con una consulta de medios puedes cambiar la apariencia de tus componentes cuando se cumple una condición:

```css
:root {
  --surface: #fff;
  --text: #202124;
}

@media (prefers-color-scheme: dark) {
  :root {
    --surface: #151923;
    --text: #f2f3f5;
  }
}

body {
  background: var(--surface);
  color: var(--text);
}
```

Esto funciona para los colores que tú has asociado a esas variables. No significa necesariamente que el navegador adopte su variante oscura de un campo, un selector de fecha o una barra de desplazamiento. Tampoco significa que un SVG que fijó su propio color vaya a recibir el token automáticamente.

Para comunicar que ambas variantes están contempladas, añadirías una declaración distinta:

```css
:root {
  color-scheme: light dark;
}
```

La propiedad admite una lista de esquemas compatibles. El navegador puede negociar esa lista con la preferencia del usuario. Si la preferencia está entre las opciones y el motor la admite, es candidata al esquema utilizado; si no, el algoritmo contempla una preferencia de sustitución del usuario, después el primer esquema compatible de la lista y, como último recurso, el predeterminado del navegador. Los detalles están en CSS Color Adjustment.

No confundas esos nombres con paletas exactas. Un sitio con fondo marfil y texto café puede ser claro, aunque no use blanco y negro puros. Un sitio oscuro puede usar una superficie azul profundo en lugar de gris. El navegador no deduce de `dark` cuáles son los colores de tu marca ni cómo deben verse sus estados deshabilitados o de error.

`color-scheme` también se hereda. Si lo declaras en la raíz, se aplica a las cajas descendientes salvo que una regla establezca su propio valor. Esto permite que un formulario mantenga controles nativos en cada región sin convertirlos en widgets hechos a medida.

## Comprueba quién dibuja cada superficie

Los formularios mezclan colores que proceden de sitios diferentes: una etiqueta que diseñaste, un campo con estilo predeterminado, una sombra personalizada y un indicador de foco que puede depender del navegador.

La definición del esquema interviene en los colores predeterminados de controles especiales, barras de desplazamiento y otras partes de la interfaz proporcionadas por el navegador, según la especificación. También afecta los colores de sistema que puedes utilizar explícitamente en tus reglas CSS. Por ejemplo:

```css
.system-card {
  background: Canvas;
  color: CanvasText;
  border: 1px solid currentColor;
}
```

Esta pareja toma colores de la paleta del sistema CSS que corresponde al esquema. Resulta útil en una vista simple que debe integrarse con el entorno, donde no necesitas elegir colores de marca específicos.

Una tarjeta con `background: #ece3d1`, en cambio, conserva ese valor aunque el formulario cercano pase a oscuro bajo las condiciones ordinarias de la prueba. Si quieres dos variantes de la tarjeta, debes proporcionar sus dos apariencias o emplear valores que se resuelvan de manera apropiada según el entorno.

No mezcles indiscriminadamente un fondo explícito con texto predeterminado. Puedes terminar con blanco sobre un fondo claro si el texto toma un color del esquema oscuro. Define y verifica las parejas de superficie y texto de tus propios componentes. La guía sobre [accent-color y los colores de acento en formularios](/posts/chrome-159-accent-color-formularios-css/) analiza un mecanismo complementario: teñir ciertos controles nativos sin reemplazar sus funciones. El acento no selecciona el esquema de apariencia.

## Laboratorio: mide los controles sin inferir valores por el nombre de la propiedad

Para reproducir los primeros once casos, crea un documento HTML de prueba sin bibliotecas ni recursos externos. Coloca deliberadamente un color de fondo propio que dependa de la consulta y otro control que no tenga estilos de color. El texto fijo de marca sirve únicamente como sonda del experimento; no pretende ofrecer una pareja cromática lista para producción.

```html
<!doctype html>
<meta charset="utf-8">
<style>
  :root { --paper: #f4e9d0; }
  @media (prefers-color-scheme: dark) {
    :root { --paper: #23304a; }
  }
  .brand {
    background: var(--paper);
    color: #9c4528;
  }
  .system {
    background: Canvas;
    color: CanvasText;
  }
</style>

<p id="brand" class="brand">Marca</p>
<p id="sys" class="system">Sistema</p>
<label>Nombre <input id="field" value="Ana"></label>
<section id="local">
  <p id="inner" class="system">Sistema local</p>
  <label>Apellido <input id="localfield" value="Paz"></label>
</section>
```

Desde las herramientas de desarrollo puedes emular las variantes de `prefers-color-scheme`. En Chromium, abre el panel Rendering, busca la emulación de esa característica de medios, elige claro u oscuro y comprueba la consulta en la consola.

```js
const colors = id => {
  const style = getComputedStyle(document.getElementById(id));
  return [style.backgroundColor, style.color];
};

console.log({
  query: matchMedia("(prefers-color-scheme: dark)").matches,
  root: getComputedStyle(document.documentElement).colorScheme,
  token: colors("brand"),
  system: colors("sys"),
  field: colors("field"),
  local: colors("inner"),
  localField: colors("localfield")
});
```

Aplica una sola variante cada vez sobre la página de referencia y cambia la emulación como indica la tabla. Cuando la variante incluye un valor en la raíz, se añade al selector `:root`. Si incluye un valor local, se aplica a `#local`.

| Preferencia emulada | Declaración añadida | Consulta oscura | Campo global | Campo local |
| --- | --- | --- | --- | --- |
| Clara | Ninguna | No | Claro | Claro |
| Oscura | Ninguna | Sí | Claro | Claro |
| Clara | Raíz light dark | No | Claro | Claro |
| Oscura | Raíz light dark | Sí | Oscuro | Oscuro |
| Oscura | Raíz light | Sí | Claro | Claro |
| Clara | Raíz dark | No | Oscuro | Oscuro |
| Oscura | Raíz only light | Sí | Claro | Claro |
| Oscura | Raíz light dark; local light | Sí | Oscuro | Claro |
| Clara | Raíz light dark; local dark | No | Claro | Oscuro |
| Oscura | Solo meta light dark | Sí | Oscuro | Oscuro |
| Oscura | Meta light dark; raíz light | Sí | Claro | Claro |

La comparación no depende de si un gris específico parece más o menos oscuro al observarlo. En Chromium 158.0.8127.0, las sondas de colores del sistema mostraron `Canvas` blanco (255, 255, 255) y `CanvasText` negro (0, 0, 0) bajo el esquema claro. En el oscuro, mostraron (18, 18, 18) y blanco, respectivamente. El campo nativo pasó de fondo blanco y texto negro a fondo (59, 59, 59) y texto blanco.

Esas cifras son mediciones de un entorno, no tokens universales. Otro navegador, apariencia o configuración de accesibilidad puede elegir valores distintos. Lo que importa de las once verificaciones automatizadas es la relación entre estados y no la coincidencia de un tono particular.

En los mismos casos el fondo de la sonda de marca siguió exclusivamente la consulta: (244, 233, 208) con preferencia clara y (35, 48, 74) con preferencia oscura. El texto fijado por el autor permaneció (156, 69, 40). Observa lo que ocurre al elegir raíz clara con preferencia oscura: el campo es claro, pero la sonda de marca toma el fondo oscuro. Esa discordancia es exactamente la situación que puede crear un selector manual incompleto.

Tampoco `getComputedStyle(root).colorScheme` informa siempre del nombre del esquema final utilizado. En el caso donde la raíz admitía ambas variantes, devolvió `light dark` en los dos escenarios. Cuando solo existía la metaetiqueta, devolvió `normal`, aun cuando los campos y la sonda de sistema eran oscuros. El valor computado de la propiedad y la selección que hace el motor para renderizar sus colores son conceptos diferentes.

## Un selector de tema que mantiene coherencia entre colores y campos

Para un proyecto nuevo, define un único estado de preferencia de la aplicación que admita claro, oscuro o automático. En el modo automático se deja que la consulta decida los tokens; los dos modos manuales deben controlar tanto los tokens como la declaración de esquemas compatibles.

```html
<meta name="color-scheme" content="light dark">
```

```css
:root {
  color-scheme: light dark;
  --surface: #fff;
  --text: #202124;
}

@media (prefers-color-scheme: dark) {
  :root {
    --surface: #151923;
    --text: #f2f3f5;
  }
}

:root[data-theme="light"] {
  color-scheme: light;
  --surface: #fff;
  --text: #202124;
}

:root[data-theme="dark"] {
  color-scheme: dark;
  --surface: #151923;
  --text: #f2f3f5;
}

body {
  background: var(--surface);
  color: var(--text);
}
```

En lugar de crear un segundo estado únicamente para los campos nativos, ambos contratos se derivan del atributo de la raíz. Con un control de selección de tema puedes aplicar esa preferencia al cambiar su valor:

```js
function applyTheme(choice) {
  const root = document.documentElement;

  if (choice === "auto") {
    root.removeAttribute("data-theme");
  } else if (choice === "light" || choice === "dark") {
    root.dataset.theme = choice;
  } else {
    throw new RangeError("Tema no reconocido");
  }
}
```

Las reglas del atributo tienen mayor especificidad que la regla base de la raíz dentro de la consulta. Así, elegir claro directamente en la aplicación funciona aunque el dispositivo tenga preferencia oscura. Al volver a automático, retirar el atributo permite que el CSS responda de nuevo al entorno. No es necesario mantener una copia de la preferencia del sistema en una variable JavaScript para que los colores CSS funcionen.

El segundo ensayo automatizado aplicó esa misma combinación de reglas a un documento con un campo nativo. Se cambiaron las seis combinaciones posibles en una sola página:

| Preferencia del navegador | Elección del producto | Superficie propia | Campo nativo |
| --- | --- | --- | --- |
| Clara | Automático | Clara | Claro |
| Clara | Claro | Clara | Claro |
| Clara | Oscuro | Oscura | Oscuro |
| Oscura | Automático | Oscura | Oscuro |
| Oscura | Claro | Clara | Claro |
| Oscura | Oscuro | Oscura | Oscuro |

Los seis casos pasaron. Se comprobó además que la respuesta de `matchMedia()` siguiera la preferencia emulada del navegador y no el tema manual aplicado a la raíz. Eso permite distinguir la preferencia del entorno de la decisión del producto.

La prueba ejecutada cambia directamente el atributo y la emulación; no implementa almacenamiento persistente ni una pantalla de configuración completa. En producción, si recuerdas la elección manual, asegúrate de que la fuente de ese estado se aplica lo suficientemente pronto tanto al acceder directamente a una ruta como al recargar. Una aplicación renderizada en servidor podría utilizar una preferencia del usuario disponible antes de generar el documento; una aplicación estática debe cuidar cómo recupera su elección inicial. El almacenamiento también puede no estar disponible, por lo que es útil conservar la opción automática como base funcional.

La coordinación temprana importa: el estándar HTML permite anunciar los esquemas compatibles mediante una metaetiqueta, para que el navegador pueda elegir un fondo inicial antes de cargar toda la hoja de estilo. Esto no garantiza que el primer dibujo coincida con una elección manual que todavía no has recuperado. La prueba de metaetiqueta verificó los colores computados finales, no la duración de un posible destello. Para evaluar ese aspecto se necesitan pruebas de carga fría y capturas temporales.

Tampoco es equivalente a configurar `theme-color`, que describe un color que los navegadores pueden usar en partes de su propia interfaz externa al documento. No reemplaza el contrato de los controles que viven dentro de la página.

## Cuándo conviene fijar un esquema local

Es posible que la aplicación sea oscura pero contenga una previsualización de un documento destinado a imprimir sobre papel blanco. Una región puede declarar solamente el esquema claro sin obligar al resto a cambiar:

```css
.document-preview {
  color-scheme: light;
  background: #fff;
  color: #202124;
}
```

Del mismo modo una demostración de un componente oscuro puede declarar `dark` dentro de un sitio claro. Los dos ensayos de regiones anidadas confirmaron que sus campos siguieron la declaración local y que los campos globales conservaron la apariencia de su propia región.

Si esa previsualización también consume tokens del sistema de diseño, recuerda que cambiar el esquema del navegador no redefine por sí solo las variables semánticas de los descendientes. Al anidar temas, la [resolución de alias y tokens de Atralume](/posts/atralume-tokens-css-temas-anidados/) explica un problema diferente que también puede producir colores inesperados. En un límite temático real hay que coordinar ambos contratos.

La palabra clave `only` sirve para rechazar la sustitución del esquema por el navegador en casos donde un modo de adaptación automática intentaría cambiarlo. Por ejemplo, `color-scheme: only light` puede proteger temporalmente una región que aún no admite colores oscuros. El comportamiento específico de esas transformaciones visuales depende del navegador y de sus opciones. No es un interruptor genérico contra la preferencia del sistema: en la prueba ordinaria con esa regla, la consulta oscura siguió siendo verdadera. Tampoco reemplaza las opciones de accesibilidad de colores forzados.

El laboratorio no activó ningún modo de transformación automática de colores; solo emuló las dos preferencias normales. Para revisar una variante de ese mecanismo, el artículo sobre [modo oscuro adaptativo de Safari 27.3 beta](/posts/safari-27-3-beta-modo-oscuro-adaptativo/) describe qué conviene evaluar visualmente en ese entorno específico. No utilices el resultado de Chromium para inferir el comportamiento de la beta de otros motores.

## Qué verificar después de cambiar el CSS

La prueba más útil no es una captura del inicio en modo oscuro. Empieza por registrar la preferencia de la consulta, la elección del producto, los colores de sus superficies y el estado de los campos. En cada variante, provoca un error de formulario y revisa los textos de ayuda, estados deshabilitados, foco visible y controles especializados.

Si una página declara que admite ambos esquemas, revisa que cada uno tenga colores propios suficientemente contrastados y que no dependa de una inversión accidental del navegador. Incluye regiones que cambian de tema localmente, si tu producto las tiene. Prueba la recarga tras guardar una elección manual, vuelve a automático y cambia la preferencia del dispositivo mientras la página está abierta. Esos casos complementan la matriz de colores computados.

Finalmente, añade pruebas con zoom, navegación por teclado y las configuraciones de accesibilidad de tu público. Un resultado consistente de fondo y texto no demuestra por sí solo que un calendario emergente, un control de búsqueda o un indicador de selección siga siendo legible. En aplicaciones que se ejecutan dentro de un WebView, verifica además el motor que realmente utiliza el dispositivo.

La regla que simplifica el mantenimiento es clara: la preferencia del navegador informa, el usuario del producto decide si quiere seguirla y el tema efectivo debe coordinar la paleta propia con las superficies que dibuja el navegador.
