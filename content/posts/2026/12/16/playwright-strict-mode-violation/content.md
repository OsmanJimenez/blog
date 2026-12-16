El mensaje `strict mode violation` significa que Playwright encontró más de un elemento para una operación que exige uno. No indica que el botón tarde en cargar. Si dos filas tienen un botón **Publicar**, elegir el primero hace que la prueba avance, pero deja sin responder la pregunta importante: ¿cuál de los dos borradores publicó? La corrección es localizar primero el borrador y luego su botón. Comprueba también que cambió el estado de ese borrador, no solo que apareció una confirmación.

Un buen criterio: si inviertes el orden de las filas y el comportamiento del producto no cambia, tampoco debería cambiar el destinatario del clic en tu E2E. Ese cambio de orden es el control del ejemplo siguiente. La interfaz es sintética: no publica nada, no abre sitios externos y registra el identificador elegido en un mensaje de estado.

## Empieza por separar coincidencias de disponibilidad

Una consulta como `page.getByRole('button', { name: 'Publicar', exact: true })` indica qué buscar, no captura un elemento para siempre. Playwright vuelve a resolver el localizador al usarlo. Esto permite seguir trabajando cuando un componente vuelve a renderizarse, siempre que el criterio siga representando la misma intención. También significa que guardar el resultado de `count()` no congela el DOM ni garantiza que la consulta tendrá la misma cardinalidad en el clic posterior.

Hay tres situaciones distintas. Con dos coincidencias, un clic estricto rechaza elegir. Con cero, el clic espera que aparezca un candidato y puede agotar el plazo; revisa el nombre, la carga o el ámbito. Con una, el clic aún puede fallar si el elemento no está en condiciones de recibirlo. Los [controles de accionabilidad](https://playwright.dev/docs/actionability) comprueban, entre otras cosas, si el elemento está visible, estable, habilitado y recibe eventos para una acción de clic. Aumentar el timeout no convierte dos botones válidos en uno; `force` tampoco expresa cuál era el botón correcto.

Durante el diagnóstico, el reporte del fallo te da la consulta y los elementos que coincidieron. Abre la traza si el fallo solo ocurre en CI y revisa el DOM alrededor de la acción. ¿Las coincidencias pertenecen a filas distintas? ¿A la vista principal y a un diálogo? ¿A dos copias que aparecen durante una transición? En el primer caso falta identidad. En el segundo falta ámbito. En el tercero puede faltar una señal de que la transición terminó, o puede haber un problema de interfaz si los dos controles se ofrecen al mismo tiempo cuando deberían ser mutuamente excluyentes.

## Demuestra el fallo que ocultaría `first()`

Crea un directorio desechable, instala Playwright con su Chromium y guarda el siguiente archivo como `lab.cjs`:

```bash
npm init -y
npm install --save-exact playwright@1.62.1
npx playwright install chromium
node lab.cjs
```

El escenario tiene dos borradores llamados «Informe». Sus códigos visibles son diferentes. El script comprueba dos órdenes y al final retira el borrador objetivo para ver qué pasa cuando la identidad deja de existir.

```js title="lab.cjs"
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const data = [
  { id: 'd-61', name: 'Informe' },
  { id: 'd-84', name: 'Informe' },
];
const fixture = rows => `<main><ul aria-label="Borradores">${rows.map(
  ({id,name}) => `<li data-testid="draft-${id}">
    <h2>${name}</h2><span>${id}</span>
    <button type="button" data-id="${id}">Publicar</button>
  </li>`
).join('')}</ul><p role="status">Sin acción</p></main>
<script>for (const button of document.querySelectorAll('button')) {
  button.addEventListener('click', () => {
    document.querySelector('[role=status]').textContent =
      'Publicado: ' + button.dataset.id;
  });
}</script>`;

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
  });
  try {
    const page = await browser.newPage();
    const list = page.getByRole('list', { name: 'Borradores' });
    const globalAction = page.getByRole('button', { name: 'Publicar', exact: true });
    const specific = list.getByRole('listitem').filter({
      has: page.getByText('d-84', { exact: true }),
    }).getByRole('button', { name: 'Publicar', exact: true });
    const byId = list.getByTestId('draft-d-84')
      .getByRole('button', { name: 'Publicar', exact: true });
    const status = page.getByRole('status');

    console.log('Playwright', require('playwright/package.json').version,
                'Chromium', browser.version());
    for (const rows of [data, [...data].reverse()]) {
      await page.setContent(fixture(rows));
      assert.equal(await globalAction.count(), 2);
      await assert.rejects(globalAction.click(), /strict mode violation/);
      assert.equal(await status.textContent(), 'Sin acción');
      await globalAction.first().click();
      assert.equal(await status.textContent(), 'Publicado: ' + rows[0].id);
      await specific.click();
      assert.equal(await status.textContent(), 'Publicado: d-84');
      await byId.click();
      assert.equal(await status.textContent(), 'Publicado: d-84');
      console.log(rows.map(row => row.id).join(','),
                  'global: 2 (ambiguo); first:', rows[0].id,
                  '; con ámbito y con test ID: d-84');
    }
    // Control negativo: el ID esperado ya no existe.
    await page.setContent(fixture([data[0]]));
    assert.equal(await specific.count(), 0);
    assert.equal(await byId.count(), 0);
    console.log('Sin d-84: cero coincidencias, sin caer en d-61');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
```

El resultado observado fue el siguiente. En el orden `d-61, d-84`, el clic general encuentra dos botones y no modifica «Sin acción». El clic con `first()` actualiza el estado, pero publica `d-61`, que no era el objetivo. Invertir la lista cambia su resultado a `d-84` aunque no cambie ni una línea de la prueba. Las consultas con ámbito e identificador seleccionan `d-84` en ambos órdenes. Al quitar ese borrador, los dos localizadores específicos pasan a cero coincidencias: no se conforman con el único botón que queda.

Aquí el efecto es una línea de texto controlada por un evento síncrono. En un flujo real no copies el uso de `textContent()` como mecanismo para esperar guardados o respuestas de red. Con Playwright Test, una aserción como `await expect(page.getByRole('status')).toHaveText('Publicado: d-84')` vuelve a intentar la lectura hasta que el estado coincide o se agota el plazo. Si tu producto no expone el ID en el estado, verifica un efecto visible en la fila objetivo, como el cambio de «Borrador» a «Publicado», y, si el riesgo lo justifica, que el borrador vecino no cambió. No necesitas comprobar cada efecto técnico en cada E2E, pero sí algo que distinga a ambas filas.

La prueba se ejecutó con Node.js 24.24.0, Playwright 1.62.1 y Chromium 158.0.8127.0 en modo sin interfaz. El laboratorio cubre una lista nativa y un evento local; no prueba persistencia, lectores de pantalla, otras familias de navegador ni las transiciones asíncronas de tu aplicación.

## Cómo escoger un ámbito que tenga significado

Parte de lo que haría una persona. En una tabla de solicitudes, encontraría la fila por un número de solicitud y usaría su botón. En un panel de configuración, distinguiría la sección «Notificaciones» de la sección «Privacidad». Dentro de una confirmación, respondería al diálogo titulado «Publicar borrador», no al botón de fondo con la misma palabra. Los [localizadores recomendados](https://playwright.dev/docs/locators) se pueden encadenar para expresar esa secuencia en lugar de esconderla en un selector que dependa del árbol completo.

En el ejemplo, `filter({ has: page.getByText('d-84', { exact: true }) })` describe el contenido que tiene que existir **dentro** de cada elemento de lista. Aunque el localizador interno se construye a partir de `page`, Playwright lo evalúa desde cada candidato exterior. Si usas como filtro interno una consulta que exige encontrar primero la lista completa y después el texto, estarías pidiéndole a cada fila que contenga una lista antecesora que en realidad está fuera de ella. Con `hasText: 'd-84'` también puedes filtrar, pero una coincidencia de subcadena puede confundir `d-84` con `d-841`. Una celda por rol y nombre exacto en una tabla, o un texto exacto de un código visible en una lista, expresa mejor cuándo deben diferenciarse.

No cambies los nombres accesibles de todos los botones únicamente para que un test pase. Repetir «Publicar» puede ser razonable si la lista hace claro el contexto. En otros diseños la repetición sí puede dificultar usar el producto, por ejemplo si se navega directamente de botón en botón y el contexto no se anuncia. En ese caso, revisar el marcado y el nombre accesible tiene valor para la experiencia, no solo para la automatización. Usa elementos nativos cuando sea posible y no confundas el nombre accesible calculado con cualquier texto de un ancestro. Parte del nombre puede venir de un elemento referenciado por `aria-labelledby`, y un botón que visualmente solo muestra un icono podría tener un nombre correcto o no tener ninguno. La [especificación de nombre accesible](https://www.w3.org/TR/accname-1.2/) describe cómo se calcula; que un localizador por rol funcione no sustituye una auditoría de accesibilidad.

### Cuando el dato distintivo no es visible

Un identificador de prueba es un buen contrato si la aplicación permite títulos iguales y no muestra ninguna clave única de forma natural. El ejemplo combina un `data-testid` en la fila con rol y nombre en el botón. El primero enlaza con la identidad del dato preparado; el segundo sigue comprobando que existe una acción identificable como «Publicar». Poner el mismo ID en todos los botones con el valor `publish-button` y buscarlo desde la página completa repetiría el problema original con otra API.

El valor debe surgir del identificador estable del modelo de prueba, no de la posición, tiempo actual o texto traducido. Si el backend genera claves, haz que el mecanismo de preparación devuelva la clave creada. Usa la que corresponde al caso en vez de adivinarla. Conviene que cada ejecución pueda crear sus propios datos y no dependa de cuál registro ya existía en un entorno compartido. De otro modo, una consulta semánticamente correcta puede encontrar dos objetos creados por ejecuciones distintas y el defecto estaría en el aislamiento de datos. El costo de este enfoque es que el atributo y su significado se vuelven parte del contrato entre aplicación y pruebas: renombrarlo indiscriminadamente rompe ese contrato, aunque el diseño visible no cambie.

Si el escenario verifica traducciones, usa el nombre esperado para el idioma de esa ejecución además de la identidad del registro. Si la traducción no pertenece al objetivo, no mezcles en la misma prueba dos comprobaciones que no necesitas. Fija el idioma del contexto de prueba o descarta solo la dependencia de texto que no aporte información, manteniendo una aserción sobre el resultado visible. Un selector estable ayuda a encontrar un objeto; por sí mismo no demuestra que su control sea usable o que el usuario vea la etiqueta adecuada.

## Qué cambiar en una suite que ya falla

Escoge una prueba que use `first()` sobre una lista de entidades. Añade dos registros con el mismo título pero distintas claves. Ejecuta el caso en ambos órdenes y verifica explícitamente qué entidad cambió. Si el resultado depende del orden y el producto no promete ese orden, reemplaza la búsqueda por una consulta encadenada según identidad. Si el orden **sí** es el requisito, conserva el uso de posición, pero verifica primero el orden y el contenido de la lista. «Abre el primer resultado de una búsqueda ordenada por fecha» no es lo mismo que «abre mi borrador, que hoy aparece primero». Solo la primera frase define al elemento por su posición.

Una aserción de cardinalidad es útil si el producto exige que el elemento sea único. Por ejemplo, dentro de un diálogo de confirmación debería haber un único botón «Confirmar», y `toHaveCount(1)` puede dejar claro qué condición se incumple antes del clic. No añadas la misma aserción a cada acción por costumbre: la acción ya comprueba la unicidad y la aserción agrega una espera sin resolver ninguna ambigüedad si tu criterio sigue siendo global. Si hay dos candidatos durante una transición legítima, espera una señal propia del flujo, como que el diálogo previo se oculte o que aparezca el encabezado del nuevo paso. Evita una pausa fija que pase en tu máquina y deje de ser suficiente bajo carga.

Al llevarlo al resto de la suite, corrige primero operaciones que modifican datos y comprobaciones capaces de pasar contra una fila equivocada. En un page object, una función como `borrador(id).publicar()` puede reunir la consulta y ayudar a que nuevas pruebas no vuelvan a usar el orden como identidad. Aun así, deja la verificación del resultado en el escenario, donde queda claro qué cambio pertenece a cada caso. Si un refactor de estilos rompe muchos E2E que dependen de cadenas de clases, aprovecha el fallo para recuperar esta separación: rol y nombre para la acción que importa, ámbito para situarla, dato estable para distinguir repetidos y una aserción observable para demostrar que ocurrió lo correcto.

### Referencias primarias

- [Playwright: localizadores, filtros y modo estricto](https://playwright.dev/docs/locators).
- [Playwright: condiciones de accionabilidad](https://playwright.dev/docs/actionability).
- [Playwright: aserciones con reintentos](https://playwright.dev/docs/test-assertions).
- [W3C: cálculo del nombre accesible](https://www.w3.org/TR/accname-1.2/).
