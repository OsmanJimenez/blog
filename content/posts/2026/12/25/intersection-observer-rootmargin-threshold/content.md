Si una tarjeta de un catálogo empieza a descargar sus recursos justo cuando aparece en pantalla, el usuario puede quedarse mirando un espacio vacío. Si, en cambio, se cargan todas las tarjetas desde el comienzo, se pierde buena parte de la ventaja de la carga diferida. La solución no siempre consiste en sustituir un evento de scroll por otro: importa decidir cuándo anticipar el trabajo y cuándo considerar que una pieza ya ocupa una superficie suficiente del área visible.

Con Intersection Observer, `rootMargin` modifica la región contra la que se calcula la intersección; `threshold` establece los umbrales de proporción que interesan a quien recibe las notificaciones. Son dos controles distintos. Para preparar imágenes antes de que entren por la parte inferior de un panel, una configuración inicial razonable es `rootMargin: '0px 0px 100px 0px'` y `threshold: 0`. Para iniciar una acción cuando una tarjeta ocupa al menos la mitad de su propio rectángulo dentro del panel sin anticipación, interesa un umbral de 0.5 y un margen de cero, verificando además la proporción en la entrada.

El laboratorio de este artículo ejecutó Chromium 158.0.8127.0 con Playwright Core 1.66.1 y Node.js 24.24.0. Comparó diez posiciones concretas de desplazamiento y verificó que una acción de una sola ejecución se disparaba al alcanzar medio elemento. No midió tráfico, decodificación de imágenes, métricas de rendimiento ni el comportamiento de otros navegadores. Las decisiones de descarga que se presentan después son propuestas de integración.

## Primero: elegir quién define el área de interés

Imagina una página de escritorio con una barra lateral fija y una lista de tarjetas en una columna que se desplaza de forma independiente. El viewport completo no describe la porción de la lista que interesa a la tarea de preparación. El usuario podría mover la lista sin desplazar un solo píxel de la ventana.

Cuando se pasa `root: null`, el observador toma el contexto de visualización implícito. Esto resulta natural para un documento que crece verticalmente y usa el desplazamiento de la página. Si el trabajo se organiza alrededor de una galería con su propio scroll, conviene probar con el elemento desplazable como raíz explícita. Los objetivos deben pertenecer a su árbol y satisfacer las relaciones de contenedor descritas por la especificación.

No significa que el viewport implícito ignore todos los recortes. El algoritmo considera también los antepasados que limitan el área de un elemento. La distinción aparece cuando se quiere expandir una región particular: ampliar el viewport no elimina el recorte de un panel situado dentro de él.

En una interfaz que alterna entre escritorio y móvil, puede cambiar quién controla el scroll. Un observador creado para una columna que ya dejó de ser el contenedor adecuado seguirá utilizando esa raíz. En lugar de ajustar solo el estilo, revisa el montaje y desmontaje de los observadores cuando cambia esa relación. La configuración inicial de un observador no se puede editar como si fuera una propiedad reactiva; para cambiarla se construye otro.

## Qué cambia realmente con el margen

El margen usa cuatro lados como en CSS: superior, derecho, inferior e izquierdo. Un desplazamiento positivo expande la región de interés en ese lado; uno negativo la contrae. No modifica el estilo del panel ni su tamaño físico.

Supongamos que tenemos una región de 200 píxeles de altura y una tarjeta de 100 píxeles que comienza en la coordenada 340 del contenido. Sin margen, el borde inferior de la región alcanza la tarjeta cuando el scroll está en 140. Con una ampliación inferior de 100 píxeles, ese contacto sucede cuando el scroll está en 40.

El punto importante es que el contenido aún no aparece en pantalla. El observador ofrece una señal para preparar recursos, no una orden de dibujarlos. Podemos iniciar una petición, consultar una caché o preparar una representación antes de que el usuario llegue al contenido.

Los porcentajes tienen una particularidad: la especificación los resuelve respecto al ancho de la región no dilatada. Un margen inferior del 50 % no equivale necesariamente a media altura del panel. Si la intención de diseño es anticipar 100 píxeles verticales, la unidad explícita evita esa confusión. Para una galería horizontal, en cambio, puede resultar más útil expandir el lado derecho, o ambos lados si el usuario puede desplazarse en las dos direcciones.

También conviene distinguir el margen de intersección de las propiedades CSS de desplazamiento y alineación. Ninguna instruye al navegador para descargar un recurso. Aquí solo cambia la región geométrica usada por el observador.

## El umbral no es una distancia en píxeles

La proporción de intersección se calcula normalmente dividiendo el área del rectángulo intersectado entre el área del rectángulo delimitador de la tarjeta. Por eso una tarjeta de 100 píxeles de altura y otra de 500 que tengan el mismo ancho pueden cruzar el umbral de 0.5 en momentos distintos.

Un umbral de 1 puede incluso resultar inalcanzable. Si la tarjeta ocupa 400 píxeles de alto, la raíz mide 200 y no existe margen, la tarjeta no puede quedar completamente incluida en ese panel aunque el usuario explore su contenido entero pasando por todas sus secciones. Para una interfaz con elementos de tamaño variable, exigir que cada elemento esté totalmente incluido puede dejar operaciones pendientes indefinidamente.

Otra trampa: el mero hecho de recibir una entrada no significa que se cumplió el umbral. El registro inicial permite conocer la situación del elemento aun cuando esté fuera de la raíz. Las notificaciones posteriores incluyen entradas y salidas. Si necesitas iniciar una acción una vez alcanzado el 50 %, escribe la condición explícita `entry.isIntersecting && entry.intersectionRatio >= 0.5`.

Hay una diferencia entre la geometría descrita por la especificación W3C y el comportamiento efectivo observado en Chromium en este laboratorio. Con umbral cero se registró contacto de bordes con `isIntersecting` verdadero y proporción cero. Con umbral 0.5 se observó proporción positiva de 0.1 pero `isIntersecting` falso. La definición de intersección de la especificación considera la geometría, incluidos bordes adyacentes, independientemente del umbral. No extrapoles la particularidad de este navegador a todos los motores ni uses `isIntersecting` solo para decidir que una mitad de la tarjeta está incluida. Comprueba ambos campos según el objetivo de la acción.

## Laboratorio: tres configuraciones frente al mismo panel

Usamos un documento sintético con posiciones y tamaños constantes, sin peticiones externas. Para reproducir la comparación puedes guardar el HTML siguiente y abrirlo en una ventana de al menos 640 píxeles de altura; el CSS evita que el margen por defecto del documento desplace el ejemplo.

```html
<style>
  body { margin: 0 }
  #panel { width: 200px; height: 200px; overflow: auto }
  #before { height: 340px }
  #target { width: 100px; height: 100px; background: coral }
  #after { height: 400px }
</style>
<div id="panel">
  <div id="before"></div>
  <div id="target"></div>
  <div id="after"></div>
</div>
```

El código de prueba se puede pegar en la consola del navegador mientras el documento está activo. Para inspeccionar el estado en cada posición concreta, el laboratorio construyó un observador por muestra y lo desconectó después de la primera notificación. Esta decisión reduce ambigüedad al comparar estados; no es una recomendación para implementar un observador por tarjeta en producción.

```js
const panel = document.querySelector('#panel');
const target = document.querySelector('#target');

function snapshot(rootMargin, threshold = 0) {
  return new Promise(resolve => {
    const observer = new IntersectionObserver(([entry]) => {
      observer.disconnect();
      resolve([
        entry.isIntersecting,
        Number(entry.intersectionRatio.toFixed(3))
      ]);
    }, { root: panel, rootMargin, threshold });

    observer.observe(target);
  });
}

const rows = [];
for (const top of [0, 40, 60, 80, 140, 150, 190, 240, 390, 450]) {
  panel.scrollTop = top;
  rows.push({
    top,
    natural: await snapshot('0px'),
    anticipado: await snapshot('0px 0px 100px 0px'),
    mitad: await snapshot('0px', 0.5)
  });
}
console.table(rows);
```

Los resultados de la ejecución se resumen como pares de intersección y proporción (S = sí, N = no):

| Scroll en px | Natural, umbral 0 | Margen inferior 100, umbral 0 | Natural, umbral 0.5 |
| ---: | ---: | ---: | ---: |
| 0 | N / 0 | N / 0 | N / 0 |
| 40 | N / 0 | S / 0 | N / 0 |
| 60 | N / 0 | S / 0.2 | N / 0 |
| 80 | N / 0 | S / 0.4 | N / 0 |
| 140 | S / 0 | S / 1 | N / 0 |
| 150 | S / 0.1 | S / 1 | N / 0.1 |
| 190 | S / 0.5 | S / 1 | S / 0.5 |
| 240 | S / 1 | S / 1 | S / 1 |
| 390 | S / 0.5 | S / 0.5 | S / 0.5 |
| 450 | N / 0 | N / 0 | N / 0 |

Diez aserciones sobre las filas completas coincidieron con esta tabla. El observador con margen reconoce el contacto cien píxeles antes que el natural; el umbral de la mitad satisface la condición cuando se alcanza el scroll 190. La prueba adicional usó un observador persistente, movió el panel por las posiciones 150, 190, 240, 0 y 190 esperando entre movimientos, y registró una única ejecución en 190 al dejar de observar el objetivo. La undécima aserción verificó ese registro.

Observa también la fila 140. El margen ampliado produce una proporción de 1, pero la región física original solo toca el borde de la tarjeta. Una métrica de visibilidad que mezclara estos resultados contabilizaría como completamente incluida una tarjeta que el usuario aún no puede ver.

## Una integración con dos políticas independientes

En un catálogo de productos o galería documental, prepara recursos cuando estén cerca y separa ese trabajo de las interacciones que dependen de la inclusión geométrica real. Puedes implementar la preparación con una sola instancia del observador para varios objetivos que comparten raíz y política.

Este ejemplo de integración no forma parte del laboratorio anterior. Asume que cada imagen tiene un atributo `data-src` válido y que la tarjeta está en el contenedor desplazable. El marcador de estado permite que varias notificaciones no produzcan la misma acción.

```js
function observeCards(panel, cards) {
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;

      const img = entry.target.querySelector('img[data-src]');
      if (!img || !img.dataset.src) continue;

      if (img.dataset.state === 'loading') continue;

      img.dataset.state = 'loading';
      observer.unobserve(entry.target);

      img.addEventListener('load', () => {
        img.dataset.state = 'loaded';
      }, { once: true });

      img.addEventListener('error', () => {
        img.dataset.state = 'failed';
      }, { once: true });

      img.src = img.dataset.src;
    }
  }, {
    root: panel,
    rootMargin: '0px 0px 100px 0px',
    threshold: 0
  });

  cards.forEach(card => observer.observe(card));
  return () => observer.disconnect();
}
```

Las imágenes de este ejemplo conservan su espacio mediante las dimensiones declaradas desde el HTML. Un recurso fallido queda marcado como tal; no reintentamos automáticamente cada vez que el usuario mueve el scroll. En un sistema de producción conviene ofrecer una política explícita de reintento, con un máximo y condiciones que impidan reiterar peticiones ante una respuesta permanentemente errónea. Si la operación se transforma en una descarga controlada mediante `fetch`, la cancelación al abandonar la vista también requiere gestionar la petición activa: desconectar el observador no cancela peticiones que ya se iniciaron.

Si quieres contabilizar que una pieza se incluyó al menos a la mitad durante cierto tiempo, usa un observador diferente con margen cero. Controla la proporción, las entradas y salidas, y un temporizador cuya actividad se suspenda al ocultar la página. Aun así, el cálculo geométrico no demuestra que una persona haya mirado la tarjeta. Puede estar cubierta por otra capa, o la atención del usuario estar centrada en otra parte.

## Cuándo preferir el navegador sin observadores propios

| Necesidad | Estrategia inicial | Coste o límite |
| --- | --- | --- |
| Imagen decorativa alejada del inicio | `loading="lazy"` | La distancia anticipada la decide el navegador |
| Petición de datos antes de llegar al final | Observador con elemento centinela | Hay que controlar concurrencia y fin de resultados |
| Preparar tarjetas dentro de una galería | Observador con raíz explícita | Revisar el recorte de antepasados y el ciclo de vida |
| Animación sincronizada con cada posición | Técnica de animación ligada al desplazamiento | Un observador es asíncrono, no entrega cada píxel |
| Listado de miles de elementos | Virtualización complementada por observación | Mantener solo un rango razonable de nodos |

Para imágenes normales, prueba primero el mecanismo nativo del HTML: en especial, no retrases por defecto la imagen principal que ocupa la primera pantalla. Un observador propio añade control para preparar datos, montar componentes o reservar trabajos adicionales, pero no debería replicar innecesariamente una función del navegador.

Un margen enorme puede activar muchas operaciones de forma simultánea. Un margen demasiado pequeño hace que los recursos lleguen tarde. El ajuste no debería partir exclusivamente del tamaño promedio de las tarjetas. Como hipótesis de partida puedes multiplicar la velocidad de scroll por el tiempo de preparación: si en una medición propia el usuario se desplaza 500 px/s y el recurso tarda 0.3 s, la distancia sugerida sería de 150 px. Es un cálculo de diseño, no un dato medido en nuestro laboratorio. La rapidez de la red cambia; limita solicitudes simultáneas y compara cuántas preparaciones realmente se consumen.

Para un catálogo grande, además de anticipar datos conviene repartir el trabajo que bloquea la interacción. La observación no fragmenta automáticamente operaciones costosas. La guía sobre [filtrar un catálogo grande sin bloquear la interfaz](/posts/filtrar-catalogo-grande-javascript-scheduler-yield/) aborda esa otra responsabilidad.

## Qué comprobar si el margen parece no funcionar

Empieza por imprimir `entry.rootBounds`, `entry.boundingClientRect` e `entry.intersectionRect` en un caso mínimo. Si la ampliación inferior aparece en el primero pero el último sigue vacío, revisa los contenedores intermedios que recortan el objetivo. Un margen aplicado a la raíz no elimina automáticamente el clipping de otro antepasado. La especificación diferencia este cálculo del margen de contenedores desplazables anidados; antes de usar opciones más recientes, comprueba su disponibilidad en los navegadores concretos del producto.

Si la raíz y el objetivo parecen correctos, compara la proporción real con el umbral elegido. Una tarjeta grande a la que se exige una proporción de 1 puede no cumplir nunca la condición. A continuación comprueba que el callback no esté usando solo el primer elemento de un lote de notificaciones: el navegador puede entregar varias entradas juntas.

Finalmente, retira observadores anteriores cuando cambie la vista. Un sistema con tarjetas desmontadas, remontadas y reutilizadas puede mantener callbacks que apuntan a elementos que ya no representan el mismo recurso. El contrato entre la tarjeta y su identidad de datos debe mantenerse estable durante cada operación. El indicador de carga tiene que corresponder al recurso vigente, no a una operación iniciada para la tarjeta anterior.

La prueba de aceptación útil para esta decisión consiste en separar geometría y red. Comprueba primero con posiciones controladas como las de la tabla que los objetivos satisfacen la política elegida. Después usa recursos reales propios, registra las solicitudes iniciadas, las completadas antes del ingreso y las que nunca llegaron a utilizarse, con un escenario de desplazamiento repetible. Compara varias configuraciones del margen y la concurrencia. Conserva aquellos valores que reduzcan esperas sin acumular trabajo inútil y vuelve a comprobarlos en el dispositivo móvil que realmente uses. El objetivo no es recibir más notificaciones, sino realizar las operaciones adecuadas cerca del momento en que aportan valor.
