Una ventana de confirmación ocupa el centro de la pantalla. El catálogo situado detrás se ve oscurecido, pero al pulsar Tab el foco alcanza su botón de compra. La interfaz parece modal con el ratón y deja de serlo con el teclado. Agregar `aria-hidden="true"` al catálogo no corrige esa incongruencia: el atributo cambia la exposición semántica, no la posibilidad de interactuar. **Si necesitas que una región visible quede temporalmente fuera de la interacción, utiliza `inert`; si necesitas un diálogo modal, considera primero `dialog.showModal()`.**

El 24 de diciembre de 2026 contrastamos estas alternativas en Chromium 158.0.8127.0 mediante Playwright 1.66.1 y Node.js 24.24.0. En una página de laboratorio, veinticuatro aserciones comprobaron la navegación con Tab, el foco solicitado mediante JavaScript, los clics de puntero y programáticos, la reincorporación de los controles y el árbol de accesibilidad de Chromium consultado mediante CDP. No usamos lectores de pantalla ni dispositivos móviles reales: la inspección del árbol no sustituye esas pruebas.

## Dos problemas que no son equivalentes

Un navegador mantiene varias representaciones relacionadas de una página. El DOM contiene elementos y atributos; el motor de presentación calcula cajas, texto y capas; el sistema de interacción decide qué nodo puede recibir foco o un evento de puntero; y el árbol de accesibilidad expone información sobre nombres, roles y estados a herramientas asistivas.

Al pintar un rectángulo semitransparente delante de una sección, modificamos sobre todo la apariencia y, dependiendo del hit testing, la trayectoria del puntero. La sección sigue existiendo en el DOM. Al colocar `aria-hidden` modificamos información semántica. Ninguna de esas acciones implica por sí sola que se haya retirado un botón del orden de tabulación.

La [regla ACT de accesibilidad del W3C](https://www.w3.org/WAI/standards-guidelines/act/rules/6cfa84/) identifica precisamente la contradicción de tener componentes alcanzables con navegación secuencial dentro de una región que se pretende excluir de las tecnologías asistivas. Si el foco llega a un elemento que no debería ser anunciado, el usuario puede perder referencias esenciales sobre lo que está haciendo.

Por su parte, el [estándar HTML](https://html.spec.whatwg.org/multipage/interaction.html#the-inert-attribute) define regiones inertes: sus descendientes en el árbol plano dejan de ser objetivos normales de la interacción de usuario, además de quedar fuera de la exposición accesible. El navegador considera ese estado durante sus propias operaciones de foco y selección, no únicamente al interpretar atributos ARIA.

| Recurso | Para qué sirve | No resuelve por sí solo |
| --- | --- | --- |
| aria-hidden="true" | Excluir semántica redundante de tecnologías asistivas | Bloquear teclado, puntero o ejecución de acciones |
| inert | Retirar temporalmente una región de la interacción y exposición accesible | Pintar el fondo, proporcionar cierre o gestionar la autorización |
| tabindex="-1" | Retirar un elemento individual del orden secuencial | Retirar el foco programático y todos sus descendientes |
| pointer-events: none | Alterar el hit testing del puntero | Tabulación y exposición accesible |
| hidden | Evitar que se muestre contenido, salvo excepciones o estilos que lo contradigan | Diseñar una región visible pero suspendida |

La palabra «visible» importa: una pestaña completamente sustituida por otra puede no necesitar seguir renderizada. Un asistente que deja el fondo a la vista, en cambio, transmite continuidad espacial. Conserva una referencia visual al contexto anterior mientras obliga a resolver una decisión. En ese segundo caso, hacer inerte la región puede resultar más apropiado que ocultarla visualmente.

## Comprueba lo que ocurre en el navegador

La siguiente reproducción mantiene tres destinos de foco: un botón anterior, un botón dentro de una región y otro posterior. Se omiten deliberadamente los estilos de modal para evitar una causa de bloqueo adicional: el puntero puede alcanzar físicamente el fondo si el atributo no modifica la interacción.

Crea una carpeta fuera del proyecto principal e instala las versiones utilizadas:

```bash
npm install --save-exact playwright@1.66.1 @sparticuz/chromium@158.0.1
```

Chromium empaquetado por Sparticuz se utiliza aquí para ejecutar el navegador en un entorno Linux aislado. En un entorno de desarrollo convencional puedes instalar tu Chromium con Playwright y adaptar la configuración de lanzamiento. Las versiones exactas son las de la prueba editorial, no una recomendación de actualización.

Guarda este código como `lab.mjs`. El CDP (Chrome DevTools Protocol) permite comprobar la representación de un botón antes de intentar enfocarlo. Hacemos esa observación antes del foco porque un navegador puede aplicar mecanismos de recuperación cuando una página intenta ocultar un elemento enfocado. No podemos interpretar el árbol en ese estado conflictivo como un contrato general de ARIA.

```js title="lab.mjs"
import { chromium } from 'playwright';
import lambdaChromium from '@sparticuz/chromium';
import assert from 'node:assert/strict';

const browser = await chromium.launch({
  executablePath: await lambdaChromium.executablePath(),
  args: lambdaChromium.args
});
console.log('Browser', browser.version());
const page = await browser.newPage({
  viewport: { width: 640, height: 400 }
});
const markup = '<button id="first">Abrir</button>' +
  '<section id="background"><button id="target">Guardar fondo</button></section>' +
  '<button id="last">Cerrar</button>';
let count = 0;
const eq = (actual, expect) => {
  assert.equal(actual, expect);
  count++;
};
const active = () => page.evaluate(() => document.activeElement.id);
const cdp = await page.context().newCDPSession(page);

async function axHas(name) {
  const { nodes } = await cdp.send('Accessibility.getFullAXTree');
  return nodes.some(n => !n.ignored &&
    n.name?.value === name && n.role?.value === 'button');
}

for (const mode of ['normal', 'aria', 'inert']) {
  await page.setContent(markup);
  await page.evaluate(mode => {
    window.clicks = 0;
    const target = document.querySelector('#target');
    target.addEventListener('click', () => window.clicks++);
    const background = document.querySelector('#background');
    if (mode === 'aria') background.setAttribute('aria-hidden', 'true');
    if (mode === 'inert') background.inert = true;
  }, mode);
  const ax = await axHas('Guardar fondo');
  eq(ax, mode === 'normal');

  await page.locator('#first').focus();
  await page.keyboard.press('Tab');
  const tab = await active();
  eq(tab, mode === 'inert' ? 'last' : 'target');

  await page.locator('#first').focus();
  await page.evaluate(() => document.querySelector('#target').focus());
  const focus = await active();
  eq(focus, mode === 'inert' ? 'first' : 'target');

  await page.locator('#first').focus();
  const { x, y, width, height } =
    await page.locator('#target').boundingBox();
  await page.mouse.click(x + width / 2, y + height / 2);
  const hits = await page.evaluate(() => window.clicks);
  eq(hits, mode === 'inert' ? 0 : 1);

  await page.evaluate(() => document.querySelector('#target').click());
  eq(await page.evaluate(() => window.clicks), hits + 1);

  await page.evaluate(() => {
    document.querySelector('#background').inert = false;
    document.querySelector('#background').removeAttribute('aria-hidden');
  });
  await page.locator('#first').focus();
  await page.keyboard.press('Tab');
  eq(await active(), 'target');

  console.log({ mode, ax, tab, focus, hits });
}

await page.setContent('<button id="opener">Abrir</button>' +
  '<section id="wrap"><button id="under">Fondo</button>' +
  '<dialog id="modal"><button id="close">Cerrar modal</button></dialog></section>');
await page.locator('#opener').focus();
await page.evaluate(() => document.querySelector('#modal').showModal());
eq(await active(), 'close');
eq(await axHas('Fondo'), false);
await page.evaluate(() => document.querySelector('#under').focus());
eq(await active(), 'close');
eq(await page.evaluate(() => document.querySelector('#wrap').inert), false);
await page.evaluate(() => document.querySelector('#modal').close());
eq(await active(), 'opener');
eq(await axHas('Fondo'), true);
console.log(count, 'assertions passed');
await browser.close();
```

Ejecuta `node lab.mjs` para comparar los tres estados. Las dieciocho primeras aserciones corresponden a las tres variantes de región, con seis comprobaciones cada una. Las seis restantes corresponden al diálogo nativo. Usamos coordenadas de clic en lugar de forzar la acción de un locator: interesa observar el hit testing real sin que el mecanismo de reintentos de Playwright convierta la prueba en un tiempo de espera.

El resultado observado fue:

| Modo | Botón en AX antes del foco | Destino de Tab desde Abrir | Foco solicitado al fondo | Eventos del clic de puntero |
| --- | --- | --- | --- | --- |
| normal | Sí | Guardar fondo | Guardar fondo | 1 |
| aria-hidden | No | Guardar fondo | Guardar fondo | 1 |
| inert | No | Cerrar | Permanece en Abrir | 0 |

En ambas variantes con atributo, al retirarlo se vuelve a alcanzar el botón de fondo con Tab. En el diálogo modal nativo, el foco inicial quedó en Cerrar modal, el botón exterior no apareció en el árbol accesible ni recibió foco programático, y al cerrar se restauró el foco en Abrir. Todas las aserciones se cumplieron.

Un detalle es especialmente importante: en los tres casos, incluso con la región inerte, llamar explícitamente al método `click()` aumentó el contador en una unidad. Inert no deshabilita las funciones JavaScript ni convierte una acción de negocio en imposible. Si una rutina de la aplicación invoca un método de guardado sin comprobar el estado de la operación, seguirá siendo responsable de sus efectos. El navegador protege la interacción ordinaria; no reemplaza validaciones de permisos, estados pendientes ni reglas del servidor.

La constatación es limitada a las versiones y al documento de laboratorio. No demuestra que una combinación concreta de lector de pantalla y navegador anuncie correctamente un diálogo complejo, tampoco evalúa selección de texto, búsqueda en página o contenido incrustado.

## Cuándo elegir el diálogo que ya trae HTML

Si el usuario debe resolver una decisión antes de continuar, normalmente empieza con un elemento `dialog`. La diferencia con un cuadro personalizado no se reduce a la apariencia: llamar a `showModal()` pide al navegador que trate ese documento como bloqueado salvo la región del diálogo activo y sus descendientes. No es necesario recorrer todos los botones del resto de la página y asignarles atributos.

El [patrón de diálogo modal de WAI](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/) describe requisitos que siguen siendo relevantes aunque uses HTML nativo: un nombre que identifique la tarea, una estrategia de foco inicial, una forma de cerrar y un destino razonable al terminar. No confundas el mecanismo de bloqueo con una experiencia completamente diseñada.

En una confirmación corta podemos indicar inicialmente la acción de cancelar, tanto para que el teclado encuentre una opción útil como para evitar que una pulsación accidental confirme de inmediato. El ejemplo siguiente es una propuesta de implementación, no la página exacta del laboratorio:

```html
<button id="open">Revisar cambios</button>
<dialog id="review" aria-labelledby="review-title">
  <h2 id="review-title">Revisar cambios</h2>
  <p>Los cambios preparados todavía no se han aplicado.</p>
  <form method="dialog">
    <button autofocus value="cancel">Volver</button>
    <button value="accept">Aplicar</button>
  </form>
</dialog>
```

```js
const dialog = document.querySelector('#review');
document.querySelector('#open').addEventListener('click', () => {
  dialog.returnValue = '';
  dialog.showModal();
});
dialog.addEventListener('close', () => {
  if (dialog.returnValue !== 'accept') return;
  // Ejecutar la acción solo después de verificar su estado y permisos.
});
```

La comparación entre `show()` y `showModal()` es crucial. La primera crea un diálogo no modal; abrirlo mediante la propiedad `open` tampoco equivale a solicitar modalidad. No sustituyas indiscriminadamente estas operaciones si el usuario debe poder trabajar simultáneamente en la página y la ventana flotante, como sucede con ciertas herramientas de inspección.

Algunas bibliotecas de componentes insertan el diálogo en un portal al final de `body`. Otras lo dejan en la jerarquía del componente que lo abrió. HTML permite que un diálogo modal nativo escape de la inercia de un ancestro, pero esa excepción no es una propiedad general de cualquier elemento con `role="dialog"`. Un panel personalizado que vive dentro de una región inerte no puede recuperar interacción simplemente añadiendo `inert="false"`.

## Diseñar una región inerte a propósito

Si un componente personalizado necesita modalidad, separa físicamente el fondo del panel activo. Una estructura simple tiene dos ramas hermanas, un contenedor para aplicación y otro para la capa. No hagas inerte el elemento raíz que contiene a ambos. Esa distinción debe sobrevivir a la creación de portales, a renderizados condicionales y a la inserción de notificaciones.

El orden de actualización también importa. Antes de volver inerte una región que contiene el foco, coloca el foco en el panel que ya se puede utilizar. Al cerrar, libera primero el fondo y después devuelve el foco al control que abrió el panel, siempre que siga existiendo. Si el botón fue eliminado al completar la operación, elige un destino acorde a la nueva vista; por ejemplo el encabezado de resultados con `tabindex="-1"`.

La propiedad DOM `element.inert` admite asignar verdaderos y falsos. El atributo HTML en cambio es booleano por presencia: escribir literalmente `inert="false"` continúa haciendo inerte el elemento. Utiliza la propiedad o retira el atributo. Un binding de plantilla que escriba una cadena en lugar de alternar la presencia puede hacer que el formulario parezca permanentemente bloqueado. Revisa qué valor quedó realmente en el DOM, no solo el booleano de tu estado de componente.

Para capas simultáneas evita que cada instancia decida por su cuenta cuándo habilitar el fondo. Si el panel A abre el panel B, cerrar B debe rehabilitar A, no la aplicación que sigue detrás de ambos. Un coordinador de capas puede llevar una pila de regiones activas, preservar el estado inerte anterior de cada elemento y calcular qué ramas quedan disponibles al retirar la capa superior. Una simple variable global de verdadero o falso puede fallar precisamente en esa transición.

Y recuerda que inerte no significa visualmente apagado. El usuario debe poder distinguir la región disponible: un fondo oscurecido, controles temporalmente atenuados y una capa con contraste suficiente aportan contexto. Evita silenciar contenido imprescindible que el diálogo exige consultar mientras la operación está abierta.

## Revisar implementaciones existentes

Una auditoría útil no empieza contando atributos. Empieza reproduciendo una tarea concreta, usando teclado, puntero y, cuando sea viable, tecnologías asistivas. Identifica tres aspectos: qué acciones quedan disponibles mientras está abierta una capa, qué información sigue expuesta y dónde termina el foco al cerrar.

Primero prueba Tab y Shift+Tab desde el control que abre el diálogo. Repite hasta superar ambos extremos de la secuencia. Confirma que no llegas a botones del fondo; distingue una eventual salida a la interfaz del propio navegador de un salto a contenidos del documento. Luego intenta pulsar sobre coordenadas del fondo sin forzar una acción de automatización.

En segundo lugar inspecciona la representación accesible. Si descubres botones con antecesores que incluyen `aria-hidden="true"`, no los declares deshabilitados únicamente para silenciar una advertencia. Comprueba si pertenecen al flujo actual o a contenido que debería quedar fuera de interacción. La [guía de uso de ARIA del W3C](https://www.w3.org/TR/using-aria/) advierte sobre esconder elementos enfocables; el conflicto es de comportamiento, no de sintaxis.

Por último, reproduce las transiciones difíciles, no solamente el primer ciclo correcto. Abre dos veces, cierra con Escape si corresponde al patrón, desmonta el componente desde otra navegación, simula un error de la operación y prueba cuando se elimina el disparador. Las aplicaciones que conservan varias rutas en memoria pueden mantener una región inerte después de cerrar el último diálogo si el desmontaje no libera el estado correspondiente.

Si eliges un patrón personalizado, necesitarás además pruebas específicas de gestión del foco, semántica de modalidad, cierre y restauración; inert por sí solo no construye un widget modal completo. [Un diálogo y un popover tienen responsabilidades diferentes](/posts/html-popover-vs-dialog/), y mantener una indicación visible de foco continúa siendo necesario aunque aislemos correctamente el fondo.

La señal de una solución apropiada no es que la consola deje de advertir sobre ARIA. Es que el estado de interacción, lo que se anuncia y lo que se muestra describan la misma tarea, y que al finalizarla la interfaz recupere su comportamiento previo sin dejar controles accesibles solo para una parte de sus usuarios.
