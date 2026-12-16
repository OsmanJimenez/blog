Un botón puede cambiar bien al activar el modo oscuro de toda la página y quedarse con los colores claros dentro de un panel oscuro. Son dos pruebas diferentes. En la primera, el navegador vuelve a resolver las variables en el mismo elemento donde se declararon. En la segunda, si el alias del botón se resolvió en el elemento raíz, el panel puede heredar el color ya resuelto aunque cambie el token semántico dentro de sus límites.

[Atralume](https://github.com/OsmanJimenez/Atralume/tree/e0e6b76445ca6aa65310a889386a3fa3b0d13b15), un sistema de diseño Angular, es un caso concreto para seguir ese recorrido: una paleta de referencia, un significado para cada color y un contrato que el componente puede consumir sin conocer el modo. También permite ver dónde hace falta declarar de nuevo un alias para no perder el significado al anidar un tema. El código analizado está fijado a un commit público. La prueba ejecutada comprueba los valores de cuatro referencias del botón en Node.js 24.24.0; el ejemplo CSS posterior se basa en las reglas de la especificación y queda como ejercicio de navegador, no como resultado de una auditoría visual de la biblioteca.

## Sigue el color hasta el botón, no hasta una cifra de la paleta

En el [archivo de tokens del botón](https://github.com/OsmanJimenez/Atralume/blob/e0e6b76445ca6aa65310a889386a3fa3b0d13b15/libs/angular/tokens/source/components/button.tokens.json), el fondo del contenedor apunta a `atr.sys.color.primary` y la etiqueta apunta a `atr.sys.color.on-primary`. Esas dos referencias expresan una pareja: fondo principal y color del contenido que se dibuja encima. No hay una promesa de que un tono concreto deba ser el color de todos los botones. La decisión de qué tono cumple cada papel aparece en los tokens de [tema claro](https://github.com/OsmanJimenez/Atralume/blob/e0e6b76445ca6aa65310a889386a3fa3b0d13b15/libs/angular/tokens/source/system/light.tokens.json) y [tema oscuro](https://github.com/OsmanJimenez/Atralume/blob/e0e6b76445ca6aa65310a889386a3fa3b0d13b15/libs/angular/tokens/source/system/dark.tokens.json). Los colores físicos viven en la [paleta de referencia](https://github.com/OsmanJimenez/Atralume/blob/e0e6b76445ca6aa65310a889386a3fa3b0d13b15/libs/angular/tokens/source/reference/color.tokens.json).

| Tema | Camino del fondo | Camino de la etiqueta |
| --- | --- | --- |
| Claro | `primary` → `primary.40` → `#0066cc` | `on-primary` → `primary.100` → `#ffffff` |
| Oscuro | `primary` → `primary.80` → `#a7c7ff` | `on-primary` → `primary.20` → `#003060` |

La tabla sale de leer esos JSON, no de medir píxeles en Storybook. Para reproducirla, descarga o clona el repositorio y selecciona el commit citado. Ejecuta este archivo desde la raíz con Node.js. Lee únicamente los cuatro archivos necesarios; no ejecuta los scripts del proyecto ni instala dependencias.

```js title="resolver-boton.mjs"
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const read = (name) => JSON.parse(readFileSync(
  "libs/angular/tokens/source/" + name,
  "utf8"
));
const references = read("reference/color.tokens.json").atr.ref.color;
const button = read("components/button.tokens.json").atr.comp.button;

const paths = ["light", "dark"].map((mode) => {
  const system = read("system/" + mode + ".tokens.json").atr.sys.color;
  return [button.container.color, button.label.color].map((entry) => {
    const role = entry.$value.slice(1, -1).split(".").at(-1);
    const alias = system[role].$value;
    const [palette, tone] = alias.slice(1, -1).split(".").slice(-2);
    return references[palette][tone].$value;
  });
});

assert.deepEqual(paths, [
  ["#0066cc", "#ffffff"],
  ["#a7c7ff", "#003060"],
]);
console.log(paths);
```

La prueba de esta ruta es intencionalmente estrecha. No interpreta todos los tipos y referencias del formato de tokens, no valida colores de estados y no demuestra que el CSS publicado reproduce los JSON. Eso requiere un paso aparte. Tampoco usaría estos cuatro valores como prueba permanente del contrato si los tonos están destinados a evolucionar: para la regresión cotidiana interesa que las referencias lleguen a valores válidos y que la pareja cumpla los requisitos de contraste aplicables. Aquí se fijan números porque documentan un commit concreto.

## El punto donde la herencia deja de hacer lo que imaginabas

Piensa en un portal con una página global clara y una previsualización oscura acotada a una sección. Puedes variar los tokens del sistema en esa sección sin cambiar sus hijos. Pero la [especificación de variables CSS](https://www.w3.org/TR/css-variables-1/#defining-variables) distingue entre declarar una variable y heredar su valor computado. Si `--boton-fondo: var(--sistema-acento)` se declaró en la raíz, sustituir `--sistema-acento` dentro de una sección no vuelve a evaluar esa declaración heredada. El nuevo valor semántico existe en la sección; el alias heredado puede conservar el que se calculó más arriba.

Este ejemplo usa nombres propios, colores del caso y HTML puro. Es una reducción del problema, no el CSS de distribución de Atralume. Abre el documento, inspecciona ambos botones con las herramientas del navegador y añade la clase `reconectar` a la sección. La predicción de la especificación es que, sin la clase, el botón interior conserva la pareja clara y, con la clase, usa la oscura. Compara `backgroundColor` y `color` en estilos computados en vez de confiar en diferencias sutiles de pantalla.

```html title="tema-local.html"
<!doctype html>
<meta charset="utf-8">
<style>
  :root {
    --sistema-acento: #0066cc;
    --sistema-sobre-acento: #fff;
    --boton-fondo: var(--sistema-acento);
    --boton-texto: var(--sistema-sobre-acento);
  }

  [data-tema="oscuro"] {
    --sistema-acento: #a7c7ff;
    --sistema-sobre-acento: #003060;
    background: #20262f;
    padding: 1rem;
  }

  .reconectar[data-tema] {
    --boton-fondo: var(--sistema-acento);
    --boton-texto: var(--sistema-sobre-acento);
  }

  button {
    background-color: var(--boton-fondo);
    color: var(--boton-texto);
    padding: .5rem 1rem;
  }
</style>
<button id="exterior">Guardar</button>
<section data-tema="oscuro">
  <button id="interior">Guardar</button>
</section>
```

El arreglo no duplica los colores de la paleta. Duplica la declaración de que el fondo y el texto del botón se conectan a dos papeles del sistema en un límite nuevo. Es una diferencia importante: si una persona cambia el tono de la marca, solo debe actualizarse la decisión semántica o su referencia, no cada selector que use el tono. En producción puedes agrupar la regla de conexión en un selector compartido con todas las fronteras de tema en lugar de repetirla a mano.

Como control, prueba a cambiar solo el fondo sin reconectar el texto. El navegador puede pintar perfectamente esa combinación y aun así producir una pareja no contemplada por el diseño. Por eso revisaría los dos valores juntos, no únicamente el fondo. Añade un botón fuera del panel y no lo elimines del ejercicio: además de saber que el botón interno cambió, quieres saber que el externo no lo hizo. La independencia de ambas ramas del DOM es parte de lo que se pretende conseguir al anidar un tema.

## Qué hace Atralume para no duplicar la interfaz

El [generador de tokens](https://github.com/OsmanJimenez/Atralume/blob/e0e6b76445ca6aa65310a889386a3fa3b0d13b15/tools/tokens.mjs) define una salida clara con `:root` y el selector de tema claro, y una salida oscura con el selector de tema oscuro. [La hoja de temas](https://github.com/OsmanJimenez/Atralume/blob/e0e6b76445ca6aa65310a889386a3fa3b0d13b15/libs/angular/src/styles/themes.scss) también declara el caso `system`, con ramas dependientes de `prefers-color-scheme` y conexiones del botón a las variables semánticas en ese ámbito. Es distinto de configurar siempre `color-scheme: dark`: esa propiedad informa al navegador sobre esquemas admitidos, pero no convierte por sí sola tus variables de diseño en una paleta oscura. En el código hay decisiones separadas para los colores del diseño y el esquema del navegador.

La política de la aplicación sigue siendo otra decisión. Si se ofrece un selector claro, oscuro o sistema, los modos explícitos no deberían cambiar cuando el usuario modifica la preferencia del sistema operativo. En modo sistema sí esperas que el cambio de preferencia sea observable. El estado que la aplicación guarda es la elección de modo, no la lista de colores resultante. Para un sitio que entrega HTML antes de hidratarse, comprueba qué atributo existe en la primera respuesta y cuál recibe el navegador antes del primer pintado: de lo contrario, puedes resolver correctamente la cascada y aun mostrar un destello del tema equivocado.

El [puente de estilos con Taiga UI](https://github.com/OsmanJimenez/Atralume/blob/e0e6b76445ca6aa65310a889386a3fa3b0d13b15/libs/angular/src/styles/taiga-bridge.scss) ilustra el mismo problema en una frontera de dependencias. Por ejemplo, `--tui-background-base` referencia la superficie semántica de Atralume y el acento principal de Taiga referencia el acento semántico. El archivo aplica el mapeo también en ámbitos como `[data-atr-theme]` y `[tuiTheme]`. En vez de enseñar al consumidor a rastrear clases internas de un botón ajeno, conecta las superficies públicas de ambos sistemas. [La documentación del puente](https://github.com/OsmanJimenez/Atralume/blob/e0e6b76445ca6aa65310a889386a3fa3b0d13b15/docs/architecture/taiga-ui-token-bridge.md) describe las variables mapeadas y explica que las superposiciones trasladadas a otro contenedor todavía deben probarse por separado.

Esa separación no sale gratis. Al actualizar Taiga UI hay que comprobar si su API pública de temas conserva los nombres y significados usados por el puente. También hay que mirar dónde se monta un selector, un diálogo o un menú que pertenece visualmente al panel oscuro. Una superposición que termina bajo el cuerpo del documento no hereda del panel que contiene su disparador. No se arregla oscureciendo todo el documento: primero identifica el nodo donde aparece y prueba cómo se propaga allí el contexto temático sin alterar otros paneles abiertos.

## Decide cuántos niveles merecen existir

Si solo mantienes una aplicación pequeña sin personalización por componente, que un botón consuma directamente un par semántico puede ser suficiente. Eliminas un nivel de alias y haces más fácil seguir el valor en el inspector. El inconveniente aparece cuando el diseño del botón debe poder evolucionar o personalizarse de manera independiente: cambiar un color semántico global para arreglar un solo botón puede modificar selección, enlaces y otros controles que no tenían ningún defecto.

Para un sistema de diseño con varios consumidores, el nivel de componente es defendible: nombra una intención local, como el fondo del botón, y define dónde se puede ajustar sin reescribir su implementación. Evita, en cambio, crear un token por cada selector y propiedad solo porque puedes hacerlo. Empieza por pares y decisiones que realmente necesitan mantenimiento independiente. Si el contrato expuesto es demasiado grande, acaba haciendo que cada detalle visual sea difícil de cambiar sin romper aplicaciones ajenas.

Otro enfoque es emitir CSS diferente por tema y cargar una hoja a la vez. Puede encajar si cada despliegue tiene una sola marca y el tema se elige al compilar. Es menos apropiado si necesitas comparar modos simultáneamente, respetar cambios de preferencia del sistema o previsualizar un tema en un panel dentro de otro. En esos casos, tener los ámbitos disponibles y dejar que la cascada haga la selección es más sencillo que intercambiar hojas completas. La organización en tokens en [el formato DTCG](https://www.designtokens.org/tr/2025.10/format/) no te obliga a un único método de distribución: el JSON declara nombres y referencias; la salida para navegador todavía debe representar los ámbitos que exige el producto.

## Qué validaría antes de integrar el patrón en otra biblioteca

Primero probaría que los archivos de entrada no apuntan a referencias ausentes y que cada modo conserva los pares que un componente necesita. Después comprobaría los estilos computados del mismo botón dentro y fuera de un panel oscuro, y repetiría el ejercicio inverso con un panel claro dentro de una página oscura. Luego probaría `system` en los dos esquemas del navegador y compararía con los dos modos explícitos. Si el mismo componente se abre desde una superficie diferente, incluiría ese caso antes de dar por buena la distribución.

Para la prueba de interfaz completaría la matriz con reposo, puntero, foco y estado deshabilitado. Un buen contraste en el par base no cubre siempre el de sus variantes. Si se usa una superficie translúcida, el color final depende también de lo que hay debajo. Revisa el foco con teclado y las superposiciones en su ubicación real, no solo en una captura del botón aislado. El [Storybook público de Atralume](https://atralume.osmanjimenez.dev/) estaba accesible al preparar este caso; sirve como punto de partida para explorar la biblioteca, no como prueba de que esa publicación corresponde exactamente al commit analizado.

La decisión reutilizable aquí es pequeña: el componente pide colores con significado, el tema decide cuáles son y el selector de ámbito mantiene conectados ambos niveles. Si el modo global pasa pero falla la vista anidada, no empieces cambiando el color ni añadiendo especificidad. Localiza dónde se declaró el alias, dónde cambia su dependencia y qué valor acaba heredando el control.
