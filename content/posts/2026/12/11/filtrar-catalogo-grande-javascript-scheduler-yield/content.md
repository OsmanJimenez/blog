El catálogo tiene los datos en memoria. No hay una petición que esperar. Aun así, escribes dos letras en el filtro y la segunda tarda en aparecer. Cuando por fin sale la lista, haces clic en «Cancelar» y descubres que el navegador registró el clic, pero lo atendió cuando ya no quedaba nada por cancelar. La primera tentación es ponerle `async` a la función. La pregunta que importa es otra: **¿en qué punto puede el navegador volver a atender la interfaz?**

Para responderla vamos a comparar tres versiones del mismo filtro: una síncrona, otra que intercala promesas ya resueltas y otra que cede el hilo cooperativamente entre fragmentos. Las tres recorren el mismo catálogo sintético y conservan una vista previa del mismo tamaño. No haré pasar la duración de este ejercicio por una mejora universal. El objetivo es ver dónde se abren oportunidades de atender el teclado y de pintar, y detectar qué parte del trabajo conviene eliminar antes de repartirla.

## Por qué el teclado se queda detrás del filtro

El hilo principal de una página comparte recursos entre JavaScript, la gestión de eventos y el trabajo necesario para actualizar lo que ves. Cuando llega un evento, su manejador se ejecuta como parte de una tarea. Si lo ocupas con un recorrido largo, no puedes esperar que otro manejador de JavaScript entre a interrumpir el bucle a la mitad. El navegador tampoco tiene una única cola FIFO que ordena todo lo que ocurre: el estándar distingue fuentes de tareas, colas y oportunidades de renderizado. Para diagnosticar una pausa, basta empezar con una regla: si tu JavaScript no devuelve el control, el navegador tiene menos oportunidades de atender otra cosa. [Modelo del bucle de eventos en el estándar HTML](https://html.spec.whatwg.org/multipage/webappapis.html#event-loops).

`await Promise.resolve()` sí interrumpe una función `async` y deja su continuación para una microtarea. Eso no equivale a ceder al siguiente evento de teclado. En el punto de control de microtareas, se agota esa cola, incluidas las microtareas nuevas que se generen durante el proceso. Si cada fragmento del filtro agenda enseguida otro mediante una promesa resuelta, puedes tener el código dividido y aun así posponer las tareas que querías dejar pasar. Encadenar `queueMicrotask()` tiene el mismo problema.

`await scheduler.yield()` programa la continuación a través de otra tarea. Así permite que el navegador tenga una oportunidad de procesar otras actividades antes de seguir. No garantiza que se ejecute un clic específico, que el temporizador de tu demo vaya primero o que cada cesión produzca un frame. Cuando la API no está disponible, `setTimeout` sirve como alternativa para salir de la cadena de microtareas, pero no conserva la misma priorización. Tras suficientes anidamientos se aplica un mínimo de 4 ms a los temporizadores cortos, y el navegador puede retrasarlos más. Eso cambia cuánto tarda el trabajo completo, sobre todo si generas cientos de fragmentos. [Dividir tareas largas, Chrome Developers](https://developer.chrome.com/docs/modern-web-guidance/guides/performance/break-up-long-tasks?hl=es) y [temporizadores del estándar HTML](https://html.spec.whatwg.org/multipage/timers-and-user-prompts.html#timers).

Una tarea larga es una señal de diagnóstico: la especificación de Long Tasks usa el umbral de 50 ms para notificar trabajo que supera ese límite. No significa que 49 ms sea un presupuesto razonable por fragmento; una animación, el layout o un evento pendiente también necesitan tiempo. Y lo inverso importa: trocear el trabajo en operaciones inferiores a 50 ms no vuelve fluida la interfaz si el navegador sigue sin poder recuperar control entre ellas. [Long Tasks API](https://www.w3.org/TR/longtasks-1/).

## Un experimento local sin dependencias

Guarda el siguiente bloque como `catalogo.html` y ábrelo en un navegador. Pruébalo primero con una sola pestaña visible y el perfil de CPU normal. El HTML precalcula las claves del catálogo al cargar, y el recorrido mide solo el filtrado posterior. Es un modelo de un catálogo en memoria, no una sugerencia de cargar cientos de miles de objetos en cualquier aplicación. Cambia `180_000` si tu equipo ni siquiera llega a dividir el recorrido o si la preparación inicial es demasiado pesada; no compares dos modos con tamaños distintos.

Los tres modos actualizan la misma interfaz y no escriben en el DOM cada vez que encuentran una coincidencia. La marca del temporizador se añade al registro como pista de orden, no como simulación fiable de un clic humano. No añadimos esperas artificiales ni bucles para quemar CPU. En un equipo rápido puede que el problema no sea visible hasta que amplíes el catálogo o uses una limitación de CPU en DevTools. El hecho de que no lo notes en ese equipo también es un resultado útil.

```html
<!doctype html>
<html lang="es">
<meta charset="utf-8">
<title>Catálogo local: tareas y microtareas</title>
<label>Buscar <input id="q" value="audio"></label>
<label>Modo
  <select id="modo">
    <option value="sync">Síncrono</option>
    <option value="micro">Promesa resuelta</option>
    <option value="yield">Ceder al navegador</option>
  </select>
</label>
<button id="iniciar">Filtrar</button>
<button id="cancelar">Cancelar</button>
<p id="estado" role="status"></p>
<pre id="traza"></pre>
<script>
const q = document.querySelector('#q');
const modo = document.querySelector('#modo');
const estado = document.querySelector('#estado');
const traza = document.querySelector('#traza');
const familias = ['Audio', 'Video', 'Red', 'Iluminación'];
const catalogo = Array.from({ length: 180_000 }, (_, id) => {
  const nombre = familias[id % familias.length] + ' · equipo ' + id;
  return { nombre, clave: nombre.toLocaleLowerCase('es') };
});
const presupuestoMs = 6;
let revision = 0;

function ceder() {
  return typeof globalThis.scheduler?.yield === 'function'
    ? globalThis.scheduler.yield()
    : new Promise(resolve => setTimeout(resolve, 0));
}

async function filtrar() {
  const propia = ++revision;
  const inicio = performance.now();
  const busqueda = q.value.trim().toLocaleLowerCase('es');
  const estrategia = modo.value;
  const vistaPrevia = [];
  let total = 0;
  let pausas = 0;
  let corte = inicio + presupuestoMs;
  traza.textContent = '';
  function anotar(marca) {
    if (propia !== revision) return;
    const ms = (performance.now() - inicio).toFixed(1);
    traza.textContent += ms + ' ms · ' + marca + '\n';
  }

  estado.textContent = 'Filtrando…';
  anotar('inicio: ' + estrategia);
  setTimeout(() => anotar('temporizador atendido'), 0);

  for (let i = 0; i < catalogo.length; i++) {
    const registro = catalogo[i];
    if (registro.clave.includes(busqueda)) {
      total++;
      if (vistaPrevia.length < 5) vistaPrevia.push(registro.nombre);
    }

    // Comprueba el reloj periódicamente, no en cada elemento.
    if (estrategia !== 'sync' && i % 256 === 0 && performance.now() >= corte) {
      if (++pausas === 1) anotar('antes de la primera pausa');
      if (estrategia === 'micro') await Promise.resolve();
      else await ceder();
      if (propia !== revision) return;
      corte = performance.now() + presupuestoMs;
    }
  }

  estado.textContent = total + ' coincidencias. ' + vistaPrevia.join(' | ');
  anotar('resultados listos; pausas: ' + pausas);
}

document.querySelector('#iniciar').addEventListener('click', filtrar);
q.addEventListener('input', () => {
  revision++;
  estado.textContent = 'Consulta editada. Pulsa Filtrar.';
});
document.querySelector('#cancelar').addEventListener('click', () => {
  revision++;
  estado.textContent = 'Búsqueda cancelada.';
  traza.textContent += 'cancelación atendida\n';
});
</script>
</html>
```

El contador de revisión identifica qué ejecución tiene permiso para actualizar la pantalla. Editar el campo invalida la ejecución anterior, al igual que cancelarla o empezar otra. El trabajo viejo revisa ese permiso al volver de la cesión y sale sin publicar resultados parciales. El modo síncrono no puede recibir el clic mientras está recorriendo el arreglo; el valor de una bandera no cambia si todavía no se ejecutó el manejador que la actualiza. El modo de microtareas tiene la misma limitación práctica con este bucle. Dividir trabajo no es solo una optimización: también permite que una interacción posterior invalide un cálculo que ya no aporta nada.

Si ambas versiones troceadas tienen al menos una pausa, en la de microtareas el marcador del temporizador debe aparecer después de los resultados, en ausencia de cancelación. En la cooperativa puede aparecer antes: tuvo una oportunidad de ejecutarse mientras la búsqueda estaba incompleta. El orden exacto depende de la programación del navegador; una secuencia en la que el temporizador aparece tarde no demuestra que ceder no sirva. Y si ves cero pausas, no estás comparando formas de reanudar el trabajo: en esa ejecución no había nada que reanudar. Comprueba además que, sin cancelación, las tres variantes arrojan el mismo total y la misma vista previa para una búsqueda idéntica.

## Qué verificó la prueba y qué queda por verificar

En una comprobación técnica con Node, un DOM simulado y un reloj inyectado para forzar pausas, las tres variantes produjeron 45.000 coincidencias para «audio». En la secuencia simulada, el marcador quedó detrás de los resultados en los modos síncrono y de microtareas. Con la alternativa de `setTimeout` apareció entre la primera pausa y los resultados. La prueba también confirmó que una ejecución invalidada no reemplazó el estado de cancelación. Esto comprueba la lógica del ejemplo y el orden observado en ese entorno; no mide pintura, no verifica la prioridad nativa de `scheduler.yield()` y no sustituye una traza en tu navegador.

## Cómo leer la latencia sin confundirla con la duración del filtro

Graba el caso en el panel Performance de DevTools. Primero ejecuta solo una operación; después repite intentando escribir o cancelar mientras se filtra. Usa el mismo catálogo, el mismo término y el mismo dispositivo para comparar. Mantén visible la pestaña y evita cargarla por primera vez durante la grabación si estás midiendo solo el filtro. Si también te importa el arranque, grábalo por separado: este HTML precalcula las claves en un bloque de inicialización y ese bloque puede causar su propia pausa antes de que la página esté lista. Que el filtro posterior responda mejor no resuelve automáticamente la inicialización.

Al inspeccionar eventos reales, separa tres tramos: **retraso de entrada**, desde la interacción hasta que comienzan sus manejadores; **procesamiento**, cuando corren sus manejadores; y **retraso de presentación**, hasta que el navegador puede ofrecer el siguiente frame. Una tarea larga que empezó antes del clic forma parte del problema aunque tu manejador dure poco. Si tu búsqueda deja pasar el clic pero después añades miles de nodos, una parte de la espera reaparecerá como trabajo de presentación. [Guía de INP](https://web.dev/articles/inp) y [cómo optimizar INP](https://web.dev/articles/optimize-inp).

Mide también el tiempo hasta que llegan los resultados finales. Un mensaje de «Filtrando…» que aparece pronto es una señal útil, pero no demuestra que el resultado tarde menos. Al ceder añades overhead y puedes alargar el trabajo completo a cambio de que la página se pueda usar en el intervalo. Son dos medidas legítimas de experiencia y pueden moverse en sentidos distintos. Una sola traza de laboratorio permite explicar una interacción; no equivale a una métrica INP de campo. Como referencia, INP usa el percentil 75 de visitas para evaluar una página, con 200 ms como umbral de «bueno». No conviertas esos 200 ms en presupuesto para un manejador individual.

Antes de cambiar valores, mira qué domina la traza. Si el tiempo está en calcular coincidencias, prueba un presupuesto inicial corto y ajusta según el dispositivo objetivo. Si está en normalizar texto repetidamente, prepara las claves una vez. Si arrasas con el layout al presentar resultados, limita o virtualiza la lista: en el experimento solo mostramos cinco nombres, así que no estamos midiendo ese cuello de botella. Si el recorrido tiene pocas coincidencias y la pantalla solo necesita los primeros diez, quizás puedas terminar temprano en lugar de contar todos. Pero cortar temprano cambia el contrato si el usuario espera un total exacto. Ahorrar trabajo empieza por aclarar qué dato realmente necesita la vista.

## Cuándo elegir cesión, un índice o un Worker

La cesión cooperativa conviene cuando el trabajo se puede pausar entre operaciones pequeñas, quieres mantener libre la interfaz y no necesitas trasladar el catálogo. No puede cortar una operación individual costosa: si cada entrada ejecuta un análisis complejo, un límite de tiempo medido fuera de esa llamada solo detendrá la próxima entrada, no la que ya bloqueó. El límite de 6 ms del ejemplo es un punto de partida, no un plazo garantizado. Incluso revisamos el reloj cada 256 registros, así que el tiempo real por fragmento puede pasarse. Cuando cada registro cuesta más, chequea más seguido o cambia la unidad de trabajo.

Para muchas consultas sobre el mismo conjunto, considera un índice. Un índice por prefijos sirve si el filtro busca el inicio de una palabra; no ofrece por sí solo las mismas coincidencias que `includes` en cualquier posición. Construirlo consume memoria y tiempo de arranque, y debe actualizarse al cambiar el catálogo. Tiene sentido cuando esa inversión se recupera con suficientes consultas. Para cálculos complejos que siguen ocupando CPU incluso después de reducir el trabajo, un Web Worker puede ejecutar el filtro fuera del hilo principal. Mide cuánto cuesta enviar los datos o inicializar el índice; no pases el catálogo completo en cada pulsación. El DOM sigue en el hilo principal, y una respuesta del Worker también debe llevar un identificador si puede llegar después de que el filtro cambió.

Un debounce responde a otra pregunta: cuántas veces iniciar el trabajo mientras se escribe. Puede reducir bastante la cantidad de recorridos, pero el que finalmente arranca todavía puede bloquear la página si se ejecuta de un tirón. Usar `requestAnimationFrame` para meter el cálculo completo tampoco lo resuelve: su callback forma parte del trabajo previo a pintar un frame y puede retrasarlo. Usa el temporizador del debounce para evitar trabajo inútil, la cesión para permitir que la interfaz progrese y un índice o Worker cuando hacer la misma búsqueda siga costando demasiado.

Antes de elegir una técnica, comprueba tres propiedades: el mismo término produce el mismo resultado en todas las variantes; una consulta vieja no reemplaza a otra más reciente; y el control de cancelación funciona antes de que termine un caso que de verdad necesita varios fragmentos. Una mejora útil no consiste en poder decir que el filtro ahora es «asíncrono». Consiste en que el teclado, la navegación y la cancelación siguen disponibles, y en saber cuánto pagas por mantenerlos disponibles.
