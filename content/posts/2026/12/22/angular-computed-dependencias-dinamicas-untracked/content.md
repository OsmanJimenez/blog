Una derivación en Angular puede dejar de actualizarse cuando una rama no lee una señal que antes sí consultaba. Esto no necesariamente es un defecto: las dependencias se construyen durante la ejecución de `computed`, no a partir de una lista estática de referencias. La pregunta útil es qué valores deben causar una nueva evaluación y cuáles pueden permanecer sin observar mientras no cambie el contexto.

Conviene ser muy cuidadoso con `untracked`: una lectura no observada puede incluir el dato más reciente durante una evaluación, pero no garantiza que la derivación vuelva a ejecutarse cuando ese dato cambie. Si el valor forma parte de lo que promete mostrar la interfaz, dejarlo fuera del seguimiento puede producir una vista aparentemente correcta que se queda obsoleta.

El laboratorio de este artículo utiliza Angular 22.3.4 y Node.js 24.24.0, sin crear una aplicación Angular ni montar un componente. Verifica resultados y número de evaluaciones mediante aserciones de Node; no mide rendimiento de renderizado ni comportamiento de la detección de cambios en una aplicación real.

## El mapa de dependencias depende del camino ejecutado

Imaginemos una herramienta de informes que alterna entre una vista resumida y una detallada. El título siempre debe aparecer. En detalle también se muestra cuántas filas contiene el informe. El conteo puede cambiar debido a una modificación en otra parte de la aplicación, aunque el usuario no esté viendo los detalles.

Si el cálculo devuelve el título en ambos casos y consulta el número de filas solo en la vista detallada, el número de filas no necesita invalidar la derivación mientras se muestre el resumen. Cuando el usuario cambia de modo y se vuelve a leer el resultado, cambia el conjunto de señales observadas. En ese momento se utiliza el número actual, no el que existía cuando se abrió el informe por primera vez.

Este diseño tiene una consecuencia valiosa: la rama activa representa qué información interviene realmente en el resultado mostrado. No hace falta suscribir manualmente el conteo al entrar a una vista y cancelar esa suscripción al salir. Angular reconstruye las dependencias observadas durante la derivación.

Hay tres detalles que conviene distinguir:

- La operación `computed(fn)` crea una señal derivada. La primera lectura demanda su resultado; la función no se evalúa necesariamente al construir la variable.
- Una actualización de un valor observado puede dejar ese resultado pendiente de validación. No implica que el cuerpo del cálculo se ejecute instantáneamente por cada escritura, aunque la aplicación tenga consumidores que puedan solicitar los datos después.
- Si una nueva ejecución no lee una señal que estaba observada previamente, esa dependencia ya no interviene en el cálculo de las siguientes lecturas. La relación no queda congelada en la primera evaluación.

El diseño de `computed` sigue el comportamiento de evaluación perezosa y almacenamiento del valor descrito en la [guía oficial de Angular](https://angular.dev/guide/signals). Por eso es importante separar lo que ocurre al escribir de lo que ocurre al reclamar el resultado. Un mensaje de consola dentro del cálculo puede ayudar a entender un ejemplo aislado, pero no equivale a medir cuántas veces se ha pintado un componente.

## Una prueba controlada con dos ramas

Usaremos cuatro señales. El modo es una decisión de presentación. El título forma parte de la salida siempre. La cantidad de filas solo interesa al modo detallado. El cuarto dato, un número de revisión de diagnóstico, se leerá deliberadamente sin seguimiento para mostrar qué pasa cuando una derivación devuelve también ese dato.

No se necesita CLI de Angular para reproducir esta parte. En un directorio nuevo, instala las versiones utilizadas en el laboratorio:

```bash
npm init -y
npm install --save-exact @angular/core@22.3.4 rxjs@7.8.2
node --version
```

Después guarda el siguiente archivo como `example.mjs`. El contador es instrumentación para esta prueba, no lógica de negocio que se recomiende incorporar dentro de una función derivada.

```javascript
import assert from 'node:assert/strict';
import {
  computed, signal, untracked, VERSION
} from '@angular/core';

console.log(process.version, VERSION.full);

const mode = signal('summary');
const title = signal('Informe');
const details = signal(3);
const pulse = signal(1);
let runs = 0;

const summary = computed(() => {
  runs++;
  const label = title();
  const body = mode() === 'full'
    ? `${details()} filas`
    : 'resumen';

  return `${label}: ${body} (#${untracked(pulse)})`;
});

function observe(expected, count) {
  const actual = summary();
  assert.equal(actual, expected);
  assert.equal(runs, count);
  console.log(actual, runs);
}

assert.equal(runs, 0);
observe('Informe: resumen (#1)', 1);

details.set(4);
observe('Informe: resumen (#1)', 1);

pulse.set(2);
observe('Informe: resumen (#1)', 1);

mode.set('full');
assert.equal(runs, 1);
observe('Informe: 4 filas (#2)', 2);

details.set(5);
observe('Informe: 5 filas (#2)', 3);

mode.set('summary');
observe('Informe: resumen (#2)', 4);

details.set(6);
observe('Informe: resumen (#2)', 4);

pulse.set(3);
observe('Informe: resumen (#2)', 4);

title.set('Vista');
observe('Vista: resumen (#3)', 5);
```

El comando `node example.mjs` completó las aserciones sin errores. Este es el resumen de las observaciones reales:

| Operación antes de leer | Salida | Evaluaciones acumuladas |
| --- | --- | ---: |
| Primera lectura | Informe: resumen (#1) | 1 |
| Filas = 4 | Informe: resumen (#1) | 1 |
| Revisión = 2 | Informe: resumen (#1) | 1 |
| Modo detallado | Informe: 4 filas (#2) | 2 |
| Filas = 5 | Informe: 5 filas (#2) | 3 |
| Modo resumido | Informe: resumen (#2) | 4 |
| Filas = 6 | Informe: resumen (#2) | 4 |
| Revisión = 3 | Informe: resumen (#2) | 4 |
| Título = Vista | Vista: resumen (#3) | 5 |

Se observan dos fenómenos diferentes. Por una parte, el conteo se relaciona con la derivación solo durante la vista detallada. Por otra, la revisión no se rastrea en ningún modo. El número de revisión de la cadena pasa de 1 a 2 al entrar en detalle porque esa operación obliga a ejecutar el cálculo y allí se obtiene el valor actualizado. No cambia al escribir exclusivamente en la revisión.

La aserción colocada entre el cambio a modo detallado y la lectura confirma otro aspecto: en este ejemplo sin componentes ni efectos, la escritura no ejecutó directamente la función derivada. Esto es intencionalmente un laboratorio del modelo reactivo, no un ensayo de Angular en el navegador.

## La ubicación de una lectura también decide la dependencia

Un cambio aparentemente inocente durante una refactorización puede producir una derivación que observa más señales de las necesarias. Por ejemplo, para simplificar una función condicional un desarrollador podría extraer todas las llamadas a señales al comienzo.

Prueba lo siguiente al final del archivo anterior:

```javascript
let eagerRuns = 0;

const eager = computed(() => {
  eagerRuns++;
  const n = details();
  return mode() === 'full' ? n : 0;
});

assert.equal(eager(), 0);
assert.equal(eagerRuns, 1);
details.set(7);
assert.equal(eager(), 0);
assert.equal(eagerRuns, 2);

console.log('eager:', eagerRuns);
```

Se obtuvo `eager: 2`. El resultado visible continuó siendo cero, pero el cálculo se reevaluó al actualizar el conteo. El dato ya se había leído antes de decidir qué resultado devolver. El segundo cálculo, por tanto, no es equivalente al primero en las dependencias aunque parezca equivalente para todos los resultados resumidos.

Esto no significa que debamos evitar siempre extraer variables. Si una condición del producto exige reaccionar al conteo incluso estando en modo resumido, leerlo explícitamente puede ser lo adecuado. La recomendación es que la organización del cálculo refleje el contrato de actualización, no que la evaluación más corta gane por defecto. Es fácil ocultar una lectura al encapsularla en una función auxiliar: si esa función llama a señales mientras se está evaluando el `computed`, también puede incorporarlas como dependencias.

## Cuándo sí tiene sentido untracked

La API [untracked](https://angular.dev/api/core/untracked) admite ejecutar una lectura o una función sin incorporar las señales consultadas a la dependencia reactiva de ese tramo. Se trata de una herramienta de aislamiento de lecturas, no de una manera de forzar actualizaciones ni de una instrucción para que Angular borre un valor cacheado.

En el ejemplo, la revisión termina formando parte de la cadena devuelta. Esta decisión se tomó para demostrar el riesgo: el resultado queda en una revisión anterior si ningún otro dato obliga a volver a evaluar. Si un requisito establece que la vista debe mostrar siempre la revisión vigente, esa solución es incorrecta.

Para el mismo informe hay alternativas según la necesidad:

| Necesidad | Técnica |
| --- | --- |
| El usuario debe leer siempre la revisión más reciente | Lectura normal en la derivación que la muestra |
| El diagnóstico debe recordar el valor exacto al procesar una operación | Capturar el valor en la propia operación y guardar explícitamente ese registro |
| Un efecto debe responder al cambio de modo pero adjuntar un dato incidental a una traza | Leer el dato incidental dentro de `untracked`, si ese dato no debe disparar el efecto |
| La vista puede ignorar el conteo cuando no hay detalle | Leer el conteo únicamente dentro de la rama que lo utiliza |

La tercera fila exige especial atención al usar servicios auxiliares. Una función de diagnóstico podría consultar otras señales internamente. Si esas consultas no deben controlar el momento en que se ejecuta un efecto, delimitar la llamada puede ser razonable. Pero no conviene envolver un efecto entero indiscriminadamente en `untracked`: desaparecería también el seguimiento de lecturas que sí deberían determinar cuándo se activa.

La documentación de [reactividad en Angular](https://angular.dev/essentials/signals) y la [API de computed](https://angular.dev/api/core/computed) ayudan a escoger entre una derivación y otro mecanismo de sincronización. Aquí el resultado deseado es un valor calculado, por lo que su propietario natural es una derivación. Una acción externa, en cambio, tiene costes, errores o tiempos de ejecución que hacen inapropiado depender de cuántas veces alguien consulta ese valor. No conviene esconder peticiones HTTP, almacenamiento persistente ni telemetría real dentro de un `computed` esperando que el seguimiento de dependencias lo convierta en un protocolo de ejecución.

## Diseñar pruebas alrededor de la promesa de la vista

Una prueba de valor inicial no detecta el problema de la revisión. Todo parece correcto al crear la vista y leer por primera vez la salida. El fallo aparece posteriormente, cuando cambia el dato excluido del seguimiento. De forma similar, una prueba que obliga artificialmente a cambiar el título en todas las comprobaciones podría recalcular la salida y ocultar que la revisión no se actualiza independientemente.

Al revisar un componente, se puede construir una tabla con las señales de origen, ramas en las que intervienen y salida esperada después de cada escritura independiente. Las pruebas del laboratorio usan ese procedimiento. Cambiar el conteo después de cerrar el detalle comprueba que la dependencia se retiró, no solo que funcionaba cuando la pantalla se abrió inicialmente.

En aplicaciones con plantillas, hay un segundo nivel de prueba. Verifica por separado cómo responde la interfaz cuando cambian los datos, incluyendo abrir y cerrar un panel, mostrar su estado vacío y volver tras una operación. Una aserción sobre el getter no comprueba que los nodos de la interfaz se actualizaron cuando correspondía. Esa integración debe ejecutarse con el entorno de pruebas del proyecto y la estrategia de renderizado que realmente utiliza.

Cuando una derivación usa objetos o arreglos, presta atención también a cómo se publica un cambio. Si modificas directamente una propiedad de un objeto almacenado en una señal y no produces una escritura reactiva que Angular detecte según su regla de igualdad, el problema puede parecer de dependencias aunque en realidad el consumidor nunca recibió un cambio de valor. Prueba primero el comportamiento con una actualización inmutable que devuelva una nueva referencia y, en un test separado, comprueba las reglas de igualdad personalizadas si existen. No uses `untracked` como una forma de solucionar esos síntomas.

El problema tampoco es idéntico al de una búsqueda remota que debe descartar resultados antiguos. Allí importa además qué petición sigue en curso; el artículo sobre [Signals y RxJS en una búsqueda remota](/posts/angular-signals-rxjs-busqueda-remota-switchmap/) trata esa otra dimensión. Las dependencias dinámicas aquí sirven para representar qué partes de estado local participan en una derivación. Ambas decisiones pueden convivir: las ramas seleccionan datos y una estrategia explícita gestiona la asincronía.

Una regla práctica para una revisión de código es preguntar primero qué debería cambiar en la pantalla si cambia únicamente cada una de las fuentes. Si la respuesta describe un cambio obligatorio, conserva el seguimiento. Si el dato solo importa en un contexto determinado, ubica la lectura en ese contexto. Si la lectura es incidental a una operación, considera `untracked`, pero deja clara la consecuencia y prueba también el escenario en que solo cambia ese dato. El objetivo no es contar menos evaluaciones, sino que el resultado mantenga una relación comprobable con su estado de origen.
