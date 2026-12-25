Una tarjeta necesita mostrar visualmente cuánto ha avanzado una operación. El diseñador propone un indicador circular que se llena en una transición suave. El desarrollador define una variable CSS con el ángulo del relleno, anima su valor desde cero hasta el ángulo objetivo y descubre que el indicador se llena de golpe en lugar de mostrar el recorrido.

El problema no es necesariamente el gradiente. Las propiedades personalizadas sin registrar almacenan secuencias de tokens cuyo significado se determina al utilizarlas. El navegador no tiene por qué interpretar esos tokens como un ángulo interpolable. **Registra el tipo de la propiedad personalizada con `@property` y anima el dato que consume el gradiente**, en vez de intentar interpolar dos imágenes de fondo completas.

En un laboratorio del 25 de diciembre de 2026 usamos Chromium 158.0.8127.0 y Playwright Core 1.66.1 con Node.js 24.24.0. Once aserciones comprobaron la interpolación angular, el cambio discreto de una variable no registrada, la API JavaScript equivalente, la respuesta a un tipo incorrecto y dos modalidades de herencia. No medimos los tiempos de pintura, no capturamos una comparación de píxeles ni ejecutamos otros motores o dispositivos reales.

## Un valor con tipo y otro sin tipo

Un gradiente cónico distribuye colores alrededor de un punto. En este caso, modificaremos la posición de una parada de color en torno al centro. El resultado se parece a un disco que avanza desde las doce en punto. En lugar de animar el fondo como una imagen, el navegador puede calcular una nueva imagen cada vez que cambie el ángulo consumido.

Una variable no registrada puede representar un ángulo, pero también una cadena de texto, una distancia o una expresión compuesta. Es una característica útil al construir sistemas de diseño. Sin embargo, cuando la animación necesita producir un estado intermedio, la propiedad sigue careciendo de una definición que indique cómo interpolar sus valores. El mecanismo que establece esa definición está descrito en [CSS Properties and Values API](https://drafts.css-houdini.org/css-properties-values-api/).

```css
@property --progress-angle {
  syntax: '<angle>';
  inherits: false;
  initial-value: 0deg;
}

.dial {
  width: 8rem;
  aspect-ratio: 1;
  border-radius: 50%;
  --progress-angle: 0deg;
  background: conic-gradient(
    #19a7ce var(--progress-angle),
    #22334b 0deg
  );
  transition: --progress-angle 500ms linear;
}

.dial[data-state="done"] {
  --progress-angle: 360deg;
}

@media (prefers-reduced-motion: reduce) {
  .dial { transition: none; }
}
```

Con esta propuesta, cuando cambie el atributo de estado, el estilo calculado contendrá ángulos intermedios. La función de gradiente los consume y calcula el relleno correspondiente. No hace falta escribir un temporizador que actualice la variable cada pocos milisegundos.

El segundo color tiene una parada situada en cero. Según las reglas de colocación de paradas de [CSS Images Level 4](https://www.w3.org/TR/css-images-4/), una parada no puede quedar antes de una anterior: su posición efectiva se lleva hacia delante hasta coincidir con ella. Esta técnica genera una separación nítida entre el avance y el fondo. Si quieres una transición difusa entre ambos colores, define dos paradas separadas en lugar de aprovechar esa coincidencia.

El indicador anterior no es todavía un componente accesible de progreso. La regla solo resuelve la representación visual. Un componente real necesita exponer el estado mediante texto o un elemento nativo de progreso, por ejemplo. El valor semántico debe provenir de la operación, no de una animación que representa el cambio con cierto retraso.

## Los tres descriptores no son intercambiables

Registrar una propiedad exige especificar qué significa y cómo se comporta cuando no hay una declaración local. En el ejemplo utilizamos un tipo de ángulo, un valor inicial de cero y evitamos que el dato se herede.

| Descriptor | Qué decide | Ejemplo de elección |
| --- | --- | --- |
| `syntax` | Qué valores son válidos y cómo se interpretan | `'<angle>'`, `'<number>'`, `'<color>'` |
| `inherits` | Si el valor se recibe del elemento padre | `false` para el avance particular de una tarjeta |
| `initial-value` | Valor inicial cuando no corresponde otra declaración válida | `0deg` para una aguja situada al principio |

Para tipos específicos, el valor inicial debe poder calcularse sin depender de otros elementos o propiedades, según las restricciones de la especificación. Un valor como `0deg` cumple esa condición. En una propiedad de longitud, utilizar una medida absoluta como `0px` evita depender de la relación entre la fuente de un elemento y sus antecesores. No conviene copiar un valor inicial basado en una unidad relativa sin comprobar si ese registro seguirá siendo válido.

No todas las variables del sistema necesitan registrarse. Los tokens que guardan una lista de sombras o expresiones libres pueden seguir siendo propiedades personalizadas ordinarias. Registra aquellos datos que requieren un tipo concreto, un comportamiento de herencia distinto o una interpolación definida.

La herencia tampoco es un detalle estético. Si el ángulo de una tarjeta se hereda por defecto, un indicador dentro de esa misma tarjeta podría recibir un avance que pertenece a la operación exterior. Por otra parte, en una paleta temática suele ser deseable que los componentes descendientes compartan el mismo tono. Las dos decisiones son razonables; corresponden a responsabilidades diferentes.

## Un laboratorio controlado sin esperas arbitrarias

La comprobación siguiente utiliza la API de animaciones web para fijar exactamente el tiempo de reproducción. Es útil porque una prueba que espera 250 milisegundos con un temporizador depende de cuándo el sistema operativo programe el navegador. Aquí podemos seleccionar cada instante y leer el estilo calculado sin evaluar la fluidez perceptiva.

Instala las versiones que utilizamos en una carpeta temporal de Linux compatible con el binario de Chromium:

```bash
npm install --save-dev --save-exact @sparticuz/chromium@158.0.1 playwright-core@1.66.1
```


```js title="lab.mjs"
import { chromium } from 'playwright-core';
import chromiumBin from '@sparticuz/chromium';
import assert from 'node:assert/strict';
const browser = await chromium.launch({
  executablePath: await chromiumBin.executablePath(),
  args: chromiumBin.args,
  headless: true
});
try {
  const page = await browser.newPage();
  await page.setContent(`<style>
    @property --sweep {
      syntax: '<angle>'; inherits: false; initial-value: 0deg;
    }
    @property --inherit-angle {
      syntax: '<angle>'; inherits: true; initial-value: 0deg;
    }
    .dial { width: 100px; height: 100px; }
    #typed {
      --sweep: 0deg;
      background: conic-gradient(#19a7ce var(--sweep), #22334b 0deg);
    }
    #raw {
      --raw: 0deg;
      background: conic-gradient(#19a7ce var(--raw), #22334b 0deg);
    }
    #invalid {
      --sweep: 19px;
      --raw: 19px;
      background: conic-gradient(#19a7ce var(--raw, 0deg), #22334b 0deg);
    }
    #parent { --sweep: 180deg; --inherit-angle: 180deg; }
    #dynamic { --dynamic-angle: 0deg; }
  </style>
  <div id="typed" class="dial"></div><div id="raw" class="dial"></div>
  <div id="invalid" class="dial"></div>
  <div id="parent"><div id="child"></div></div>
  <div id="dynamic"></div>`);
  const result = await page.evaluate(async () => {
    const el = id => document.getElementById(id);
    const val = (id, prop) => getComputedStyle(el(id)).getPropertyValue(prop).trim();
    const bg = id => getComputedStyle(el(id)).backgroundImage;
    CSS.registerProperty({ name:'--dynamic-angle', syntax:'<angle>', inherits:false, initialValue:'0deg' });
    const animate = (id, prop) => {
      const a = el(id).animate([{[prop]:'0deg'}, {[prop]:'360deg'}], {duration:1000, fill:'both', easing:'linear'});
      a.pause();
      return a;
    };
    const typed = animate('typed','--sweep');
    const raw = animate('raw','--raw');
    const dynamic = animate('dynamic','--dynamic-angle');
    await Promise.all([typed.ready, raw.ready, dynamic.ready]);
    const samples = [];
    for (const t of [0,250,500,750,1000]) {
      for (const a of [typed,raw,dynamic]) a.currentTime = t;
      samples.push([val('typed','--sweep'),val('raw','--raw'),val('dynamic','--dynamic-angle'),bg('typed')]);
    }
    return { samples, invalidTyped:val('invalid','--sweep'), invalidRaw:val('invalid','--raw'), invalidBg:bg('invalid'),
      inherited:val('child','--inherit-angle'), isolated:val('child','--sweep') };
  });
  assert.deepEqual(result.samples.map(r=>r[0]),['0deg','90deg','180deg','270deg','360deg']);
  assert.deepEqual(result.samples.map(r=>r[1]),['0deg','0deg','360deg','360deg','360deg']);
  assert.deepEqual(result.samples.map(r=>r[2]),['0deg','90deg','180deg','270deg','360deg']);
  for (const [i, angle] of [[1,'90deg'],[2,'180deg'],[3,'270deg']]) assert.ok(result.samples[i][3].includes(angle));
  assert.equal(result.invalidTyped,'0deg');
  assert.equal(result.invalidRaw,'19px');
  assert.equal(result.invalidBg,'none');
  assert.equal(result.inherited,'180deg');
  assert.equal(result.isolated,'0deg');
  console.log(browser.version(),JSON.stringify(result,null,2),'11 assertions pass');
} finally { await browser.close(); }
```

Ejecuta el fichero con `node lab.mjs`. El script carga una página local en memoria y crea tres animaciones lineales de un segundo. Todas empiezan y terminan en los mismos ángulos y se pausan antes de asignar los tiempos de muestreo.

Los resultados de la lectura de cada propiedad fueron:

| Tiempo (ms) | Variable registrada por CSS | Variable no registrada | Variable registrada por JS |
| ---: | ---: | ---: | ---: |
| 0 | 0deg | 0deg | 0deg |
| 250 | 90deg | 0deg | 90deg |
| 500 | 180deg | 360deg | 180deg |
| 750 | 270deg | 360deg | 270deg |
| 1000 | 360deg | 360deg | 360deg |

El cambio de la variable ordinaria se produjo en el punto medio bajo la animación del laboratorio. No hay un valor entre cero y 360 grados porque el tipo de animación es discreto. En cambio, las dos propiedades registradas avanzaron en pasos que coinciden con el porcentaje temporal de la animación.

También verificamos que la cadena calculada del fondo registrado contenía `90deg`, `180deg` y `270deg` en los instantes intermedios correspondientes. Eso confirma que el cambio se reflejó en el gradiente calculado; no prueba que el navegador haya pintado 60 imágenes por segundo en un dispositivo determinado. La [especificación de Web Animations](https://www.w3.org/TR/web-animations-1/) describe cómo controlar el tiempo de reproducción.

Si cambias la duración, las muestras deben ajustarse a la nueva escala. Si cambias la curva de aceleración, no esperes que el ángulo coincida con una proporción lineal del tiempo. Lo interesante del método es que separa el comportamiento matemático que quieres comprobar de la programación de tareas del sistema operativo.

La alternativa programática utiliza `CSS.registerProperty`. Es conveniente si un editor visual necesita declarar propiedades antes de reproducir una animación creada por el usuario. El registro se hace en el documento, no por cada elemento. Registrar una segunda vez el mismo nombre mediante esta API puede lanzar una excepción. No distribuyas registros de un mismo token entre varias instancias de un componente: centraliza su definición o elige el mecanismo declarativo si no necesitas establecerlo durante la ejecución.

## ¿Por qué no funciona el valor de respaldo de var()?

El caso `--raw: 19px` muestra otro problema habitual: el gradiente espera una posición válida, pero recibe una medida incompatible en una parada de un gradiente cónico, que requiere ángulo o porcentaje. El ejemplo contiene un respaldo de cero grados en la llamada a `var()`.

Podría parecer que ese segundo argumento de `var()` se utiliza si falla el tipo de dato. Sin embargo, el valor de una propiedad personalizada ordinaria puede existir y contener tokens que después resulten inválidos para el contexto en el que se sustituyen. El respaldo no constituye un validador de los tipos de la propiedad consumidora.

En el laboratorio se obtuvo `19px` al consultar la variable no registrada, y el fondo calculado fue `none`. El registro angular, por su parte, devolvió `0deg` para el valor inválido de la propiedad registrada configurada sin herencia y con ese valor inicial.

Esta diferencia es importante para un componente que recibe tokens de personalización desde un tema externo. Si el nombre permite cualquier valor, un error puede desaparecer hasta que se consume en un cálculo más complejo. Si se registra el tipo angular, se establece una frontera sintáctica. Aun así, un valor de `900deg` sería un ángulo válido: registrar no equivale a validar el rango funcional de una operación.

La decisión práctica consiste en documentar qué tipo representa cada token, controlar sus rangos en el origen de los datos y definir un estado visual sensato para aquellas propiedades que no puedan interpretarse. Las [reglas de sustitución de variables CSS](https://www.w3.org/TR/css-variables-1/) explican el comportamiento de los valores inválidos durante el cálculo.

En la misma prueba verificamos una propiedad angular heredable y otra no heredable en un hijo cuyo padre tenía `180deg`. Sus resultados fueron `180deg` y `0deg`, respectivamente. No hubo que ejecutar ninguna función JavaScript para propagar o reinicializar ese estilo.

## Alternativas cuando cambia la naturaleza de la animación

Un indicador circular puede construirse con SVG, rotando una figura con CSS o mediante un elemento con una máscara. Cada solución es adecuada para una clase de problema.

El gradiente cónico registrado resulta expresivo cuando el relleno angular es el dato principal. Es fácil mantener el color y el ángulo como propiedades separadas. Se puede añadir una segunda parada para representar una franja de tolerancia o una marca de objetivo sin redibujar una figura en un programa de ilustración.

Si lo que quieres es mover una aguja sobre un fondo fijo, en cambio, considera una transformación sobre un elemento separado. Lo importante no es interpolar la distribución de una imagen, sino modificar su orientación. La propiedad `transform` existe con su propia semántica de animación y quizás no necesites registrar nada.

SVG ofrece un camino natural para representar trazados, segmentos no circulares, agujas con formas particulares o composiciones que contienen marcadores. El SVG también permite seleccionar elementos individuales y definir su estilo. El coste es añadir esa geometría y mantener su relación con el dato de progreso. Un indicador con varios recorridos suele ser más fácil de entender como trazados que como una colección de gradientes superpuestos.

Una solución JavaScript basada en fotogramas es otra opción si necesitas sincronizar una escena con un reloj externo, controlar estados dependientes de varias fuentes o evaluar manualmente una trayectoria no soportada por los estilos. A cambio tienes que definir la duración, cancelación, reemplazo y limpieza de las animaciones. Para una transición angular sencilla, CSS mantiene cerca la definición visual y la interpolación.

No presupongas que registrar una propiedad transforma toda animación que la utiliza en una operación barata para la GPU. El gradiente puede requerir pintura durante la animación. Una transformación sobre una figura separada puede tener otro perfil de trabajo. Si el mismo efecto se reproduce en decenas de tarjetas, utiliza herramientas de rendimiento del navegador para identificar qué cambia realmente. Nuestro experimento no incluye mediciones de CPU, GPU, consumo o duración de fotogramas.

## Cómo integrar el comportamiento en un sistema de diseño

En una biblioteca de componentes, prefiero un nombre específico como `--dial-progress-angle` antes que registrar `--angle`. Los registros tienen alcance de documento y los nombres cortos pueden coincidir con otras hojas de estilo. La definición debe permanecer estable aun cuando el mismo componente aparezca en varios lugares. Los valores, por otra parte, pueden cambiar mediante la cascada de cada instancia.

Un anillo de avance también debería respetar el criterio de movimiento reducido. Si la persona prefiere una interfaz menos animada, eliminar la duración preserva la información sin exigir que observe todo el recorrido. La consulta `prefers-reduced-motion` está definida en [Media Queries Level 5](https://www.w3.org/TR/mediaqueries-5/). No confundas reducir el movimiento con esconder el contenido: a menudo basta con que el estado final se muestre inmediatamente.

La compatibilidad de las propiedades registradas ha evolucionado; la explicación de [web.dev sobre su disponibilidad](https://web.dev/blog/at-property-baseline?hl=es-419) ofrece el contexto. Para entornos web integrados o navegadores que no controlas, prueba que el indicador sigue mostrando el valor final sin registro. Una transición discreta o la ausencia de transición puede ser una degradación aceptable. Valida tus destinos en lugar de deducir su soporte de la versión que utilizó este laboratorio.

Antes de incorporar el indicador al catálogo, comprobaría tres contratos: que valores representativos producen ángulos coherentes, que un dato externo inválido no destruye el fondo y que dos instancias simultáneas muestran estados independientes. El laboratorio enseña cómo probar el estilo calculado de forma reproducible; la lectura del progreso por tecnologías asistivas, su contraste y el comportamiento con configuraciones de movimiento reducido necesitan sus propias pruebas de integración.

Si el usuario interactúa con un control que modifica el porcentaje, transmite el estado a la variable desde una única fuente de verdad. No leas continuamente el estilo calculado para deducir el avance real: durante la transición representa el estado de presentación, no necesariamente un porcentaje de trabajo confirmado. Esta separación entre datos y presentación hace que el componente sea reutilizable incluso cuando la fuente de actualización se sustituye por una operación remota.

La ganancia de `@property` en este caso es concreta: el ángulo se convierte en un dato interpolable, validable sintácticamente y con un comportamiento de herencia explícito. El gradiente conserva su responsabilidad como representación. Así podrás modificar el diseño o el origen del progreso sin convertir cada ajuste visual en una nueva implementación de animación.
