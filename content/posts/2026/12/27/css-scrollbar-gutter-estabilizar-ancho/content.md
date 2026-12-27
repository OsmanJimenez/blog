Una lista de resultados ocupa menos altura cuando está vacía. Al cargar los datos aparece su barra de desplazamiento vertical y, de repente, todos los elementos parecen moverse unos píxeles hacia la izquierda. En una tabla también pueden cambiar las anchuras de las columnas y en una página centrada sucede algo similar al pasar de una vista corta a una extensa. No cambió el ancho exterior de la caja: cambió el espacio disponible para distribuir su contenido.

`scrollbar-gutter: stable` permite reservar por adelantado el espacio de una barra de desplazamiento clásica, incluso cuando todavía no hace falta. Se combina normalmente con `overflow-y: auto` y evita que su aparición modifique el ancho disponible. A diferencia de forzar `overflow-y: scroll`, no exige dibujar una barra cuando no hay contenido que desplazar.

```css
.resultados {
  max-block-size: 22rem;
  overflow-y: auto;
  scrollbar-gutter: stable;
}
```

:::note
El laboratorio utiliza Chromium 158.0.8127.0, Playwright Core 1.66.1 y Node.js 24.24.0. Se comprobaron cajas sintéticas y el viewport real de ese navegador, con barras clásicas de 15 píxeles CSS. Las barras superpuestas se explican mediante la especificación: el intento de cambiar al modo overlay con una bandera del motor conservó la geometría de barras clásicas, así que no se afirma haber probado ese otro modo. Tampoco se mide CLS de una aplicación en producción.
:::

## Primero distingue el ancho de la caja del ancho de su contenido

No todas las barras funcionan igual. CSS Overflow distingue dos comportamientos que dependen del navegador, el sistema operativo y las preferencias del usuario:

- Una barra **clásica** consume espacio del área interior. Si hay una barra de 15 píxeles junto al borde derecho, hay que descontarlos al distribuir el contenido.
- Una barra **superpuesta** (overlay) se dibuja sobre el contenido sin reservar ese espacio. Puede resultar menos visible hasta que alguien desplaza la página.

El canal reservado, o *gutter*, está junto al borde de la caja, antes de su zona de padding. Cuando hay una reserva pero no hay barra visible, el canal se pinta como una extensión del padding. No es necesario dibujar otro elemento HTML que simule ese espacio.

Supón una caja de 300 píxeles con bordes de dos píxeles a cada lado y sin padding. Antes de desbordarse quedan 296 píxeles internos. Si una barra clásica ocupa 15, el ancho disponible pasa a 281. Un hijo centrado de ancho constante cambia su coordenada horizontal 7,5 píxeles, aunque su padre continúe midiendo exactamente 300.

Eso se observa en elementos que usan `margin-inline: auto`, filas flexibles, textos que se ajustan a varias líneas y grids con columnas repartidas. A veces el efecto no se limita al movimiento horizontal: una etiqueta previamente ajustada en una sola línea podría ocupar dos, cambiar la altura de la fila y desplazar contenido inferior.

La solución correcta depende de identificar qué elemento es el responsable del desplazamiento. Puede ser el documento completo o un panel dentro de una aplicación. Poner la propiedad en el contenedor exterior no estabiliza automáticamente las cajas interiores, porque `scrollbar-gutter` no se hereda.

## Auto, stable y stable both-edges no hacen lo mismo

La propiedad acepta `auto` y `stable`, con la opción `both-edges` acompañando a `stable`. El valor predeterminado es `auto`. El efecto depende además de la política de overflow y del tipo de barra.

| Configuración de una caja con barras clásicas | Si el contenido cabe | Si necesita desplazamiento |
| --- | --- | --- |
| `overflow-y: auto` + `scrollbar-gutter: auto` | No reserva canal | Reserva el ancho de la barra |
| `overflow-y: auto` + `scrollbar-gutter: stable` | Reserva un canal | Conserva el canal |
| `overflow-y: auto` + `scrollbar-gutter: stable both-edges` | Reserva dos canales iguales | Conserva ambos |
| `overflow-y: scroll` + `scrollbar-gutter: auto` | Reserva el canal de scroll | Conserva el canal |
| `overflow-y: hidden` + `scrollbar-gutter: stable` | Reserva el canal | Conserva el canal aunque no se dibuje la barra |

`stable` conserva la anchura útil, pero no mantiene necesariamente el centro geométrico de la caja exterior. En el ejemplo anterior, el centro del contenido estará 7,5 píxeles hacia el interior del lado opuesto a la barra. Para una lista alineada al inicio esto puede ser irrelevante.

Con `stable both-edges`, si aparece una reserva en un borde del eje inline, se crea una equivalente en el borde opuesto. Un elemento centrado vuelve a coincidir con el centro exterior, a costa de tener menos espacio para el contenido. En un panel angosto, descontar dos canales solo para mantener la simetría puede producir un ajuste de líneas innecesario.

No hay que añadir márgenes físicos constantes ni compensar con `padding-right: 15px`. El ancho y la posición de la barra son decisiones del navegador y pueden cambiar también cuando la dirección del texto es RTL. La reserva expresa una relación con esos bordes lógicos sin adivinar el tamaño local. En CSS Overflow 3 controla los bordes inline; el ejemplo usa escritura horizontal, no una reserva de scrollbar horizontal en ambos ejes.

En cajas con barras superpuestas, `stable` no crea un canal: como la barra no consume ancho, su aparición tampoco provoca el cambio de anchura descrito. Si el problema es que una barra superpuesta oculta temporalmente parte de un botón o texto, se trata de otro requisito; podría necesitar separación interior deliberada, considerando el objetivo visual y las áreas de interacción. No se resuelve suponiendo que `both-edges` añade espacio en todos los sistemas.

## Medir el problema sin asumir cuánto mide la barra

Para componer una prueba reproducible hace falta una altura que pueda desbordarse y un contenido que cambie de tamaño. El laboratorio siguiente usa una caja de 300 por 100 píxeles, un hijo centrado de 80 y una clase que cambia su altura de 30 a 200. Mide el `clientWidth` del panel, el ancho exterior y la coordenada central del hijo antes y después.

Se añade después una segunda prueba para el documento. Los datos se obtienen de un motor de renderizado real, no de un cálculo simplificado de CSS. El script prepara páginas mediante Playwright sin servir contenido externo.

```js title="scrollbar-gutter.mjs"
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_BIN || undefined,
  headless: true,
  ignoreDefaultArgs: ['--hide-scrollbars'],
  args: ['--disable-features=OverlayScrollbar'],
});

let total = 0;
const eq = (real, expected, label) => {
  assert.deepEqual(real, expected, label);
  total++;
};
const check = (value, label) => {
  assert.ok(value, label);
  total++;
};

try {
  const page = await browser.newPage({
    viewport: { width: 900, height: 600 },
    deviceScaleFactor: 1,
  });

  await page.setContent(`
    <!doctype html>
    <style>
      body { margin: 0; }
      .panel {
        box-sizing: border-box;
        width: 300px;
        height: 100px;
        border: 2px solid;
      }
      .panel > div {
        width: 80px;
        height: 30px;
        margin-inline: auto;
      }
      .panel.tall > div { height: 200px; }
    </style>
    <div class="panel"><div></div></div>
  `);

  const results = await page.evaluate(() => {
    const box = document.querySelector('.panel');
    const child = box.firstElementChild;
    const out = {};
    for (const [name, overflow, gutter] of [
      ['auto', 'auto', 'auto'],
      ['stable', 'auto', 'stable'],
      ['both', 'auto', 'stable both-edges'],
      ['scroll', 'scroll', 'auto'],
      ['hidden', 'hidden', 'stable'],
      ['hiddenAuto', 'hidden', 'auto'],
      ['clip', 'clip', 'stable'],
      ['visible', 'visible', 'stable'],
    ]) {
      box.style.overflowY = overflow;
      box.style.scrollbarGutter = gutter;
      for (const tall of [false, true]) {
        box.classList.toggle('tall', tall);
        const outer = box.getBoundingClientRect();
        const inner = child.getBoundingClientRect();
        out[name + ':' + tall] = {
          width: box.clientWidth,
          outerWidth: outer.width,
          center: inner.x + inner.width / 2,
          outerCenter: outer.x + outer.width / 2,
          overflow: box.scrollHeight > box.clientHeight,
        };
      }
    }
    return out;
  });

  const short = results['auto:false'];
  const long = results['auto:true'];
  const gutter = short.width - long.width;

  check(await page.evaluate(() =>
    CSS.supports('scrollbar-gutter', 'stable')
  ), 'El motor reconoce la propiedad');
  eq(short.outerWidth, 300, 'Ancho exterior corto');
  eq(long.outerWidth, 300, 'Ancho exterior largo');
  eq(short.width, 296, 'Ancho interno inicial');
  eq(short.overflow, false, 'Sin excedente inicial');
  eq(long.overflow, true, 'Con excedente');
  check(gutter > 0, 'El laboratorio requiere barras clásicas');

  eq(results['stable:false'].width, long.width, 'Reserva corta');
  eq(results['stable:true'].width, long.width, 'Reserva larga');
  eq(results['stable:false'].center,
    results['stable:true'].center, 'Sin desplazamiento');
  eq(Math.abs(long.center - short.center), gutter / 2, 'Salto original');
  eq(results['stable:false'].center, long.center, 'Centrado estable');

  eq(results['both:false'].width, short.width - 2 * gutter, 'Dos canales');
  eq(results['both:true'].width, results['both:false'].width, 'Dos canales largos');
  eq(results['both:false'].center, short.outerCenter, 'Centro exterior corto');
  eq(results['both:true'].center, short.outerCenter, 'Centro exterior largo');

  eq(results['scroll:false'].width, long.width, 'Scroll sin desbordar');
  eq(results['scroll:true'].width, long.width, 'Scroll con desbordamiento');
  eq(results['hidden:true'].width, long.width, 'Reserva en hidden');
  eq(results['hiddenAuto:true'].width, short.width, 'Hidden sin reserva');
  eq(results['clip:true'].width, short.width, 'Clip sin reserva');
  eq(results['visible:true'].width, short.width, 'Visible sin reserva');

  console.table(results);

  // Segunda parte: el viewport.
  // Guardar las líneas de la sección siguiente aquí.
```

La prueba exige explícitamente una barra clásica. Si el motor reconoce la propiedad pero la diferencia calculada es cero, no debemos interpretar ese resultado como «se demostró stable»: simplemente no se ha reproducido la condición geométrica que exige el ensayo. En un navegador configurado para usar barras superpuestas se espera que el ancho no cambie, pero ese sería otro caso de prueba.

La configuración `ignoreDefaultArgs` evita que Playwright añada su opción habitual para ocultar las barras en ciertos lanzamientos headless. La bandera de Chromium solicita deshabilitar overlay; la aserción del ancho constituye la comprobación efectiva de que la condición se logró, no el nombre de la bandera.

### Resultado del panel de prueba

| Configuración | Ancho antes | Ancho después | Centro del hijo antes y después |
| --- | ---: | ---: | --- |
| Auto sin reserva | 296 | 281 | 150 → 142,5 |
| Stable | 281 | 281 | 142,5 → 142,5 |
| Stable both-edges | 266 | 266 | 150 → 150 |
| Scroll forzado | 281 | 281 | 142,5 → 142,5 |
| Hidden con stable | 281 | 281 | 142,5 → 142,5 |

Todas las coordenadas están en píxeles CSS. El ancho exterior sigue siendo 300. La prueba cuantifica el coste de reservar canales y muestra que estabilizar no es lo mismo que centrar respecto al borde exterior. El caso forzado con `scroll` consigue la estabilidad, pero utiliza un mecanismo de desplazamiento aun cuando no haga falta; `stable` permite reservar el hueco sin exigir esa representación.

La prueba de `overflow: hidden` sin reserva recupera 296 píxeles mientras que con `stable` conserva 281. `visible` y `clip` no reservan un canal con esa propiedad. Es importante no confundir `hidden` con `clip`: además de sus reglas de recorte, una caja con `hidden` admite desplazamiento programático; `clip` no crea un contenedor desplazable por ese solo valor.

## Cuando el salto ocurre en toda la página: usa html, no body

Si la página completa cambia de ancho, la reserva debe llegar al viewport. CSS Overflow contempla una regla específica: en el elemento raíz, la propiedad se aplica al viewport. A diferencia de las propiedades de overflow, no se propaga al viewport desde el elemento `body`.

```css
html {
  scrollbar-gutter: stable;
}
```

Esto interesa cuando una aplicación tiene rutas cortas y extensas, o cuando abre un diálogo que exige bloquear temporalmente el desplazamiento de fondo. Si al bloquear la página desaparece una barra clásica, sin reserva el espacio recuperado puede alterar la posición de la interfaz. Con la reserva en la raíz y una política de overflow compatible, la geometría puede mantenerse.

La segunda parte del laboratorio crea un bloque fijo centrado, uno fluido y otro con `width: 100vw`. Alterna una altura baja, una alta y el bloqueo `overflow: hidden`. Conserva los mismos 900 píxeles de viewport y comprueba resultados relevantes para esas tres situaciones.

```js title="scrollbar-gutter.mjs — continuación"
  await page.setContent(`
    <!doctype html>
    <style>
      html, body { margin: 0; }
      main { width: 300px; margin-inline: auto; }
      .fluid { width: 100%; height: 20px; }
      .units { width: 100vw; height: 20px; }
      .height { height: 10px; }
      body.tall .height { height: 900px; }
      html.locked { overflow: hidden; }
    </style>
    <main>Centrado</main>
    <div class="fluid"></div>
    <div class="units"></div>
    <div class="height"></div>
  `);

  const root = await page.evaluate(() => {
    const html = document.documentElement;
    const body = document.body;
    const read = () => ({
      client: html.clientWidth,
      inner: innerWidth,
      x: document.querySelector('main').getBoundingClientRect().x,
      fluid: document.querySelector('.fluid').getBoundingClientRect().width,
      units: document.querySelector('.units').getBoundingClientRect().width,
      scroll: html.scrollWidth,
    });
    const out = {};
    for (const target of ['none', 'body', 'html']) {
      html.style.scrollbarGutter = target === 'html' ? 'stable' : 'auto';
      body.style.scrollbarGutter = target === 'body' ? 'stable' : 'auto';
      body.classList.remove('tall');
      html.classList.remove('locked');
      out[target + ':short'] = read();
      body.classList.add('tall');
      out[target + ':long'] = read();
      html.classList.add('locked');
      out[target + ':locked'] = read();
    }
    return out;
  });

  const a = root['none:short'];
  const b = root['none:long'];
  const c = root['none:locked'];
  const d = root['html:short'];
  const e = root['html:long'];
  const f = root['html:locked'];
  eq(a.inner, 900, 'Viewport configurado');
  eq(a.fluid, 900, 'Fluido corto');
  eq(b.fluid, a.fluid - gutter, 'Fluido largo');
  eq(Math.abs(a.x - b.x), gutter / 2, 'Salto de página');
  eq(c.x, a.x, 'El bloqueo restaura el ancho previo');
  eq(root['body:short'].fluid, a.fluid, 'Body no reserva viewport');
  eq(root['body:long'].fluid, b.fluid, 'Body con desbordamiento');
  eq(d.fluid, a.fluid - gutter, 'Raíz prepara el hueco');
  eq(e.fluid, d.fluid, 'Raíz conserva ancho al crecer');
  eq(f.fluid, d.fluid, 'Reserva persiste al bloquear');
  eq([d.x, e.x, f.x], [d.x, d.x, d.x], 'Centro raíz estable');
  eq(d.units, d.fluid, '100vw con reserva raíz');
  eq(b.units, 900, '100vw sin reserva estable');
  check(b.scroll > b.client, 'Desbordamiento horizontal en 100vw sin reserva');
  eq(d.client - d.fluid, gutter, 'clientWidth raíz sin barra visible');
  eq(e.client, e.fluid, 'clientWidth con barra real');
  eq(f.client, a.client, 'clientWidth raíz tras bloqueo');

  console.table(root);
  console.log('Aserciones superadas:', total);
} finally {
  await browser.close();
}
```

| Regla aplicada | Ancho fluido corto | Ancho fluido largo | Ancho durante bloqueo | Coordenada izquierda del centrado |
| --- | ---: | ---: | ---: | --- |
| Ninguna | 900 | 885 | 900 | 300 → 292,5 → 300 |
| Stable en body | 900 | 885 | 900 | 300 → 292,5 → 300 |
| Stable en html | 885 | 885 | 885 | 292,5 → 292,5 → 292,5 |

La reserva en la raíz mantuvo el ancho y la coordenada del elemento durante las tres condiciones. El mismo ajuste en `body` no tuvo efecto sobre ese viewport. El ensayo bloquea con `html { overflow: hidden }`; no cubre todas las bibliotecas de diálogos ni todas las estrategias de bloqueo, por ejemplo aquellas que fijan el cuerpo, cambian de contenedor desplazable o añaden padding por JavaScript.

Si ya existe una compensación calculada por un componente de diálogo, no combines a ciegas ese padding con la nueva reserva. Verifica que la implementación no termine descontando el espacio dos veces y que también mantenga el desplazamiento al cerrar. El control de foco sigue siendo una responsabilidad independiente: consulta [HTML inert y aria-hidden en diálogos](/posts/html-inert-vs-aria-hidden-dialogos/).

### Dos detalles que afectan al diagnóstico

Primero, `window.innerWidth - document.documentElement.clientWidth` no refleja necesariamente un hueco reservado pero sin barra visible. En la prueba con la raíz estable y la página corta, las dos medidas devolvieron 900 mientras el bloque fluido tenía 885. Al volver visible la barra, `clientWidth` pasó a 885 y el bloque no se movió. Es compatible con la regla especial de CSSOM View para la raíz, que excluye el ancho de una barra renderizada.

Para diagnosticar un salto en el documento mide directamente la coordenada de un hito visual o el ancho de un bloque del contenido. Una utilidad que solo mida la diferencia entre el viewport y el `clientWidth` podría decidir compensar un desplazamiento inexistente.

Segundo, `100vw` no siempre coincide con `100%`. En este motor, sin reserva estable y con contenido largo, el primer valor conservó 900 y el bloque fluido midió 885: el ancho basado en unidades del viewport podía crear desbordamiento adicional. Con la reserva en `html`, ambos midieron 885 incluso en la página corta. CSS Values Level 4 contempla reducir las unidades de viewport si el espacio de la barra se reserva incondicionalmente desde la raíz. Ese comportamiento no debe proyectarse sobre versiones anteriores sin comprobarlo. Para ocupar el ancho normal de un bloque, `width: 100%` suele expresar mejor la intención que `100vw`.

## Dónde aplicarlo en una interfaz de producto

La propiedad resulta útil cuando mantener las relaciones entre elementos es más importante que aprovechar todos los píxeles durante una vista de contenido corto.

**Tablas o listas que cambian con un filtro.** Si el conjunto pasa de dos filas a doscientas, reserva el canal desde el primer momento en la región que se desplaza. Si una cabecera debe alinear columnas con una tabla interior, procura que ambas compartan la misma regla de dimensionado. Poner stable solo en las filas y no reservar nada en una cabecera independiente puede mejorar la estabilidad interna, pero no garantiza la alineación entre contenedores distintos.

**Paneles laterales con altura delimitada.** La propiedad no impone una altura. Una lista que crece sin límite quizá nunca genere su propia barra porque está desbordando el documento. Si usa flex o grid, confirma que el hijo pueda contraerse en el eje apropiado (`min-block-size: 0` cuando sea necesario), y que el contenedor que debe desplazarse tenga una restricción real. Para otro caso de tamaño mínimo implícito, revisa [por qué min-width: 0 evita desbordamientos en Flexbox](/posts/css-flex-min-width-cero-texto-desborda/).

**Tarjetas y áreas estrechas.** Evalúa el coste de `both-edges` antes de introducirlo globalmente. Una reserva que cambia el ancho útil puede cruzar el umbral de una regla de `@container` aun cuando el marco exterior no cambie. Conviene ensayar la disposición con la anchura utilizable definitiva, como se desarrolla en [CSS Container Queries](/posts/css-container-queries-tarjeta-reutilizable/).

No escondas las barras con `scrollbar-width: none` para evitar el salto. Además de eliminar una pista visual de contenido desplazable, puede perjudicar a personas que dependen del control de la barra con ratón. Los estilos y dimensiones de las barras deben respetar las preferencias del usuario; el espacio que reservan no es uniforme entre plataformas.

Un fallback sencillo para motores sin soporte puede ser forzar el scroll en una región cuyo ancho deba permanecer estable:

```css
.resultados {
  max-block-size: 22rem;
  overflow-y: auto;
  scrollbar-gutter: stable;
}

@supports not (scrollbar-gutter: stable) {
  .resultados {
    overflow-y: scroll;
  }
}
```

Solo úsalo si esa barra extra es aceptable en el diseño. El reconocimiento de la propiedad mediante `@supports` no indica si se está utilizando una barra clásica o superpuesta, y el fallback no intenta detectar ninguna de las dos.

## Reproducir y decidir si lo solucionaste

Guarda consecutivamente los dos bloques JavaScript en `scrollbar-gutter.mjs` (la primera parte deja abierto el bloque `try`). En un proyecto temporal instala Playwright Core, apunta a Chromium si ya lo tienes, o instala su distribución correspondiente.

```sh
npm init -y
npm install --save-exact playwright-core@1.66.1
npx playwright-core install chromium
node scrollbar-gutter.mjs
```

En el entorno de esta guía se ejecutó con un binario de Chromium 158.0.8127.0 ya disponible; `CHROMIUM_BIN` sirve para seleccionarlo sin depender de una instalación nueva de navegador. Si utilizas otro sistema o modo de barras, no esperes exactamente 15 píxeles. La aserción de gutter positivo evita aceptar como prueba clásica un entorno donde ese espacio no se consume.

El script debe concluir con 39 aserciones superadas en la configuración comprobada. Para trasladar ese diagnóstico a tu interfaz, repite los cambios de contenido, mide las posiciones relevantes entre estados y comprueba el comportamiento con barras clásicas y superpuestas en dispositivos disponibles. No confundas que no haya salto con haber mejorado automáticamente el indicador CLS: la métrica considera desplazamientos visibles inesperados, ventanas de tiempo y su relación con las interacciones. Aquí se han comparado geometrías, no puntuaciones ni tráfico del sitio.

Una prueba útil incluye también ventanas estrechas, contenido largo, foco de teclado en la región, aumento del tamaño de letra, carga posterior de datos y apertura o cierre del diálogo si corresponde. Si el problema persiste, separa el cambio de anchura causado por la barra de otros desplazamientos como imágenes sin dimensiones reservadas, barras fijas o filas cuyo contenido crece. Reserva espacio cuando ese espacio deba conservarse, no como una corrección global para cualquier cambio de diseño.
