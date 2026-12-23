Una aplicación importa los estilos de una biblioteca de componentes. El equipo añade una clase propia para modificar el botón de confirmación, pero el navegador conserva el color anterior. Se escribe un selector más largo, después un identificador y finalmente `!important`. El cambio funciona hasta que otro módulo vuelve a introducir el conflicto. Al migrar el diseño a `@layer`, incluso una regla normal que estaba funcionando puede dejar de aplicarse, aunque se encuentre al final del archivo.

El problema tiene una explicación concreta: las capas se comparan antes que la especificidad. Dentro del mismo origen CSS y contexto, las declaraciones normales sin capa tienen prioridad sobre las que están dentro de una capa. Además, las declaraciones importantes invierten el orden de prioridad entre capas. No se puede resolver un problema de prioridad entre capas aumentando el número de selectores.

En esta guía examinamos siete conflictos mediante el valor calculado por Chromium 158.0.8127.0 en un laboratorio sintético realizado el 23 de diciembre de 2026. La prueba utiliza Node.js 24.24.0 y Playwright Core 1.66.1, sin instalar una biblioteca de producción. Las recomendaciones de migración que siguen son propuestas derivadas de ese comportamiento y de la especificación; no equivalen a una auditoría de compatibilidad en todos los navegadores.

## La especificidad deja de ser una buena primera hipótesis

Una declaración normal de un componente puede ganar a un selector con identificador perteneciente a una biblioteca cuando ambos se alojan en capas explícitas:

```css
@layer vendor, components;

@layer components {
  .button { color: blue; }
}

@layer vendor {
  #confirm { color: red; }
}
```

```html
<button id="confirm" class="button">Confirmar</button>
```

El resultado es azul, aunque el bloque de la biblioteca aparece después y su selector tiene mayor especificidad. La primera línea establece el orden global de esas dos capas. En cambio, al eliminar únicamente el envoltorio `@layer vendor` de la biblioteca, el color vuelve a ser rojo. Añadir al bloque `components` otro identificador no solucionaría el conflicto en ese segundo escenario.

Esta distinción importa especialmente cuando se integran hojas generadas, utilidades, temas compartidos y dependencias CSS. La pregunta de quien busca por qué un estilo no se aplica no debería empezar necesariamente por cómo hacer el selector más específico. Conviene comprobar de dónde viene cada declaración, si es importante y qué capa ocupa.

La [especificación de cascada de nivel 5](https://www.w3.org/TR/css-cascade-5/) define los criterios de orden. Para el caso reducido de declaraciones de autor que compiten por la misma propiedad, sobre el mismo elemento y en el mismo contexto de encapsulación, la siguiente tabla explica las prioridades. No representa la totalidad de la cascada: animaciones, transiciones y declaraciones de otros orígenes introducen otros criterios.

| Prioridad creciente para declaraciones normales | Prioridad creciente para declaraciones importantes |
| --- | --- |
| Primera capa declarada | Declaraciones fuera de capas |
| Capas intermedias | Última capa declarada |
| Última capa declarada | Capas intermedias |
| Declaraciones fuera de capas | Primera capa declarada |

Una declaración importante vence a una normal en este contexto. Los estilos adjuntos directamente al elemento mediante el atributo `style` tienen una precedencia distinta frente a las reglas de hojas de estilo de la misma importancia. Evita tratar el atributo en línea como si fuese simplemente otra capa llamada «inline».

En la misma capa y con los demás criterios empatados, la especificidad sigue siendo relevante. Dos selectores con igual especificidad pueden resolverse por orden de aparición; la proximidad de ámbito también interviene en los casos pertinentes de `@scope`, descritos en [CSS Cascade 6](https://www.w3.org/TR/css-cascade-6/). En el ejemplo inicial no hay ámbitos, animaciones ni estilos de usuario personalizados.

## Un laboratorio con siete botones independientes

El siguiente archivo permite comprobar la prioridad sin depender del aspecto visual de los botones, que podría variar con el sistema operativo. Cada prueba mira exclusivamente la propiedad `color`. Se utiliza un botón distinto para evitar que el resultado de una prueba contamine a la siguiente.

```html
<!doctype html>
<meta charset="utf-8">
<style>
@layer guard, vendor, components, utilities;

@layer components {
  .button { color: blue; }
  .same { color: blue; }
  #same { color: purple; }
  .locked { color: blue !important; }
  .important { color: blue !important; }
  .undo { color: blue; }
}

@layer vendor {
  #normal { color: red; }
  #legacy { color: red; }
  #locked { color: red !important; }
  #undo { color: red; }
}

@layer guard {
  .locked { color: green !important; }
}

@layer utilities {
  .undo { color: revert-layer; }
}

.legacy { color: orange; }
.locked { color: orange !important; }
.important { color: orange !important; }
</style>

<button id="normal" class="button">normal</button>
<button id="legacy" class="button legacy">legacy</button>
<button id="same" class="same">same</button>
<button id="locked" class="locked">locked</button>
<button id="important" class="important">important</button>
<button id="undo" class="undo">undo</button>
<button id="inline" class="button" style="color: teal">inline</button>
<pre id="result"></pre>

<script>
const expected = {
  normal: 'rgb(0, 0, 255)',
  legacy: 'rgb(255, 165, 0)',
  same: 'rgb(128, 0, 128)',
  locked: 'rgb(0, 128, 0)',
  important: 'rgb(0, 0, 255)',
  undo: 'rgb(0, 0, 255)',
  inline: 'rgb(0, 128, 128)'
};

document.querySelector('#result').textContent = JSON.stringify(
  Object.entries(expected).map(([id, want]) => {
    const actual =
      getComputedStyle(document.getElementById(id)).color;

    return { id, actual, pass: actual === want };
  })
);
</script>
```

Guarda el archivo como `layer.html` en un espacio de pruebas y ábrelo con el navegador. El código de comprobación presenta el valor real y el resultado booleano de comparar con la expectativa. Se puede repetir con Chromium sin interfaz mediante el siguiente ejecutor. El laboratorio utilizó los paquetes fijados `@sparticuz/chromium@158.0.1` y `playwright-core@1.66.1` en Linux; esta distribución de Chromium no es necesariamente apropiada para todos los sistemas operativos.

```bash
npm install --no-save @sparticuz/chromium@158.0.1 playwright-core@1.66.1
node run.mjs
```

```js title="run.mjs"
import chromium from '@sparticuz/chromium';
import { chromium as pw } from 'playwright-core';
import fs from 'node:fs';

const browser = await pw.launch({
  executablePath: await chromium.executablePath(),
  headless: true,
  args: chromium.args
});
const page = await browser.newPage();
await page.setContent(fs.readFileSync('layer.html', 'utf8'));
const results = JSON.parse(await page.locator('#result').textContent());
console.log(browser.version(), JSON.stringify(results, null, 2));
await browser.close();
if (results.some(r => !r.pass)) process.exit(1);
```

Observamos siete comprobaciones correctas y código de salida cero.

| Botón | Color calculado | Explicación |
| --- | --- | --- |
| normal | `rgb(0, 0, 255)` | components gana frente a vendor, sin importar el ID |
| legacy | `rgb(255, 165, 0)` | Regla normal fuera de capa |
| same | `rgb(128, 0, 128)` | El ID gana dentro de components |
| locked | `rgb(0, 128, 0)` | Primero guard, al invertir la prioridad de las importantes |
| important | `rgb(0, 0, 255)` | Importante en capa gana a importante sin capa |
| undo | `rgb(0, 0, 255)` | revert-layer deshace la contribución de utilities |
| inline | `rgb(0, 128, 128)` | Declaración normal adjunta al elemento |

Todos los valores son observaciones del motor indicado, no mediciones de velocidad. La prueba no comprueba la inclusión de dependencias a través de un empaquetador, ni la implementación en Firefox, Safari o WebViews. Tampoco garantiza que el uso de capas reduzca el tamaño de una hoja o el tiempo de renderizado.

## Por qué la primera capa podría ser la de protección

El botón locked hace visible la inversión que suele sorprender. Aunque el identificador de vendor es muy específico, la declaración importante de guard gana porque guard fue registrada antes que vendor. Si todas esas declaraciones fuesen normales y se mantuviera el resto del ejemplo, la declaración sin capa ganaría entre las cuatro que definen el color.

Para organizar una biblioteca propia en un contexto real, podríamos declarar una capa inicial muy pequeña para las restricciones difíciles de negociar y documentar explícitamente qué declaraciones deben conservar la importancia:

```css
@layer protections, reset, vendor, theme, components, utilities;

@layer protections {
  [data-ui-hidden] {
    display: none !important;
  }
}
```

Ese ejemplo supone que el atributo representa una condición estricta de la interfaz, no un estilo meramente ornamental. No conviene emplearlo como una alternativa genérica a un contrato de estado del componente. Si existe una restricción sobre poder mostrar contenido, además de CSS deben evaluarse su semántica HTML, la accesibilidad y la lógica que gobierna el estado.

La capa de protecciones no debería albergar reglas visuales sin motivo. El orden invertido hará que otras capas no puedan anular fácilmente esas declaraciones importantes, incluso si las reglas pertenecen al tema del producto. Una regla incorrecta allí puede obligar a modificar la propia capa o a plantear una excepción deliberada.

Para sobreescribir una dependencia que ya trae declaraciones importantes, primero estudia si expone propiedades personalizadas, variantes o una configuración pública. Cambiar el valor que consume la biblioteca suele resultar menos frágil que disputar la regla que lo utiliza. Si ninguna API permite el ajuste, una excepción pequeña dentro de una capa anterior y con una razón recogida en el código puede ser más auditable que repartir declaraciones importantes por cada componente.

## Migrar una dependencia sin desatar otra guerra de selectores

El mayor riesgo de introducir capas en una aplicación existente no suele ser la sintaxis. Es creer que se ha migrado el conjunto de estilos cuando aún quedan reglas normales fuera de las capas. Veamos una estructura propuesta para una aplicación que consume un paquete visual de terceros, posee componentes propios y permite variantes del tema.

```css
@layer protections, reset, vendor, theme, components, utilities;

@import url("./normalize.css") layer(reset);
@import url("./library.css") layer(vendor);
@import url("./theme.css") layer(theme);
@import url("./components.css") layer(components);
@import url("./utilities.css") layer(utilities);
```

Las rutas son ilustrativas. En un sistema de compilación real deben resolverse a los recursos que efectivamente necesita la aplicación. Las importaciones CSS tienen requisitos de ubicación; la declaración de orden de capas sin bloques puede precederlas, como en el ejemplo, pero no debes colocarlas después de reglas de estilo ordinarias.

Antes de reorganizar una aplicación conviene registrar una referencia reproducible. Selecciona un conjunto de elementos compartidos: el botón primario, el campo de entrada, los mensajes de estado y los estados de teclado. Guarda el valor calculado para las propiedades que definen su contrato visual, no solo el estado por defecto. Así puedes determinar qué cambió cuando una dependencia pasa de no tener capa a quedar en vendor.

El segundo paso es identificar las hojas que realmente recibe el navegador en cada ruta. Inspeccionar solo los archivos fuente puede engañar: una dependencia importada dos veces podría aparecer tanto dentro de vendor como fuera de las capas. En ese caso la copia sin capa conservará prioridad normal. También puede haber estilos inyectados por componentes que se cargan de manera diferida o por bibliotecas que generan reglas durante la ejecución. No los asumas encapsulados por una capa que solo has declarado en la hoja principal.

En el tercero, declara el orden antes de cargar módulos que crean capas. La primera aparición fija su posición relativa. Reabrir una capa más adelante permite añadirle reglas, pero no moverla como si fuera una línea de configuración mutable. Dos rutas que carguen archivos en diferente orden no deberían definir cada una su propia jerarquía desde cero.

El cuarto consiste en migrar por responsabilidad y no por extensión de archivo. Si una hoja llamada theme contiene utilidades y correcciones de terceros, introducir el archivo completo dentro de theme no convierte automáticamente sus reglas en temas coherentes. Identifica la razón por la que se introdujo cada excepción y decide si corresponde a una capa, a una variable o a un componente.

Finalmente, mantiene las reglas sin capa como una deuda identificable durante la transición. Si se decide permitir temporalmente un archivo heredado fuera de capas, las reglas nuevas en components no podrán corregirlo con especificidad. El cambio debe hacerse explícito: retirar la declaración heredada, moverla a una capa de menor prioridad normal o acordar una excepción limitada. Comprueba la razón del cambio de prioridad y no solamente que el color final sea correcto.

## revert-layer frente a especificar el valor anterior

El botón undo representa otra posibilidad de diseño: una utilidad que quiere dejar de sobrescribir un valor, sin conocer cuál es el color del componente. Establecer azul explícitamente en esa utilidad funcionaría con el tema actual, pero repetiría una decisión que debería pertenecer al componente.

`revert-layer` permite descartar la contribución de la capa actual a esa propiedad y continuar el proceso de cascada. La ventaja es que al cambiar el color de components no tendrás que modificar la utilidad. Si utilities no aporta otro color y components deja de declarar uno, el resultado puede depender de vendor u otros criterios aplicables; no existe garantía de recuperar un valor concreto. Tampoco equivale siempre a `inherit`, que solicita el valor del elemento padre, ni a `initial`, que solicita el valor inicial de la propiedad.

Esto es especialmente útil cuando una utilidad de alto nivel establece un estilo por defecto y una variante decide ceder la responsabilidad a otra capa. No conviene usarlo para ocultar un conflicto cuyo origen no se entiende. Identifica primero qué capas participan, porque una futura reordenación puede modificar el valor que queda disponible.

## Diagnosticar un caso que no responde al cambio esperado

En las herramientas de desarrollo, localiza el elemento que está mostrando el resultado incorrecto. Examina la propiedad concreta en el panel de estilos calculados y abre su declaración de origen. Una propiedad personalizada utilizada por un componente puede resolverse en otro elemento o a través de herencia, por lo que es posible que la causa no se encuentre en la regla que escribe `color`, sino en la definición del valor que consume esa regla.

Antes de aumentar especificidad, haz estas comprobaciones:

- ¿La declaración candidata coincide realmente con el elemento y se encuentra dentro de una condición activa, como una media query?
- ¿Alguna regla usa `!important` o existe un estilo adjunto al elemento?
- ¿Ambas reglas se encuentran en la misma capa o una está fuera?
- ¿Cuándo se registró por primera vez cada capa?
- Si todos esos criterios coinciden, ¿cuál es la especificidad según [Selectors Level 4](https://www.w3.org/TR/selectors-4/#specificity-rules)?

También conviene verificar estados como hover, teclado, disabled y modo de contraste forzado. La prioridad de una regla CSS no determina por sí sola si la aplicación resulta accesible. Un color que coincide con el esperado podría tener un contraste insuficiente; una capa podría cancelar un indicador de foco sin que las pruebas de geometría lo detectasen. Este problema es independiente de [cómo verificar los indicadores de foco visibles](/posts/css-focus-visible-vs-focus-teclado/).

## Cuándo escoger otra estrategia

Las capas permiten ordenar responsabilidades de alcance global, pero no aíslan selectores. Un selector demasiado amplio de vendor seguirá afectando a elementos que coincidan con él si no existe una declaración de mayor prioridad. Para evitar fugas de estilo entre componentes, considera el alcance de estilos del framework, CSS Modules cuando esté disponible o Shadow DOM cuando la arquitectura y la integración lo permitan. Esas opciones abordan un problema distinto de quién gana en la cascada.

Usar selectores simples y una convención de nombres también puede ser suficiente para una aplicación pequeña cuyo CSS controla un único equipo. Una migración amplia impone un costo de revisión y puede alterar precedencias previamente implícitas. Para un sistema que integra varias dependencias con estilos globales, declarar capas puede dar un contrato más sencillo de validar que seguir acumulando identificadores o excepciones locales.

La prueba de aceptación no es contar cuántas reglas fueron encerradas en un bloque. Consiste en identificar quién debe decidir cada propiedad, comprobar que la declaración esperada gana en el CSS compilado y que el mismo contrato se mantiene cuando cambia el orden de carga. Repite estas comprobaciones en los navegadores y dispositivos que realmente admite el producto, y no confundas el éxito de siete casos aislados con una migración completa.

## Referencias técnicas

- [W3C: CSS Cascading and Inheritance Level 5](https://www.w3.org/TR/css-cascade-5/).
- [W3C: CSS Cascading and Inheritance Level 6](https://www.w3.org/TR/css-cascade-6/).
- [W3C: Selectors Level 4, especificidad](https://www.w3.org/TR/selectors-4/#specificity-rules).
- [Chrome for Developers: capas de cascada](https://developer.chrome.com/blog/cascade-layers).
