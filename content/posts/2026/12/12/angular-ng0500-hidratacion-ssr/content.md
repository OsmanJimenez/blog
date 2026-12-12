Cuando Angular muestra **NG0500** en una página con SSR, no empieces quitando la hidratación. Primero localiza **el primer nodo que Angular esperaba y no encontró**. Compara tres cosas: el HTML de la respuesta HTTP, el árbol que resulta de interpretarlo y el árbol justo antes de que arranque la aplicación. Si el primero y el segundo ya no coinciden, el problema puede estar en la estructura HTML; si difieren el segundo y el tercero, busca quién modificó el DOM. Si los tres coinciden, revisa si el cliente está intentando hidratar un estado inicial diferente.

Aunque una ruta cargue al llegar desde el menú, puede seguir rota al abrir su URL directamente. En una visita interna es posible que Angular cree el DOM desde cero; al abrir la URL el primer documento llega del servidor y entra en juego la hidratación. Reproduce ambos recorridos, pero da prioridad a la navegación directa para este diagnóstico.

## Un fragmento que ya cambia antes de ejecutar Angular

Imagina una tarjeta SSR que muestra la disponibilidad de un producto. La plantilla siguiente parece expresar «un párrafo con una etiqueta debajo». En realidad, un párrafo no admite un elemento de bloque de ese tipo en su interior:

```html
<p>Disponibilidad<div>12 unidades</div></p>
```

Al encontrar el `div`, el analizador HTML cierra el párrafo. Cuando llega el `</p>` final, ya no está abierto el párrafo original; la secuencia termina dando lugar a otro párrafo vacío. El resultado estructural es **tres hermanos**, no un párrafo con un hijo. La plantilla corregida hace explícito el contenedor:

```html
<div class="disponibilidad">
  <p>Disponibilidad</p>
  <div>12 unidades</div>
</div>
```

Si «12 unidades» forma parte de la misma oración, otra solución es un `span` dentro de `p`; no elijas un bloque solo para obtener un estilo que CSS puede expresar. En una tabla, haz explícitos `thead` y `tbody` cuando correspondan: el navegador puede insertar `tbody` al interpretar filas directas. La comparación que importa no es «las dos capturas se ven igual», sino «los nodos llegan en el orden que el cliente reclama».

**Qué se comprobó:** en Node 24.24.0 con parse5 8.1.1 se verificó que el primer fragmento produce `p, div, p`, que el corregido tiene un único `div` superior y que una fila directa bajo `table` queda bajo un `tbody`. Es una prueba del analizador de HTML con datos sintéticos. No se arrancó una aplicación Angular SSR ni se afirma que la plantilla exacta compile en todas las versiones: el compilador también puede denunciar HTML inválido antes de que llegue al navegador.

```js
import assert from 'node:assert/strict';
import { parseFragment } from 'parse5';

const hijos = html => parseFragment(html).childNodes.map(n => n.tagName);

assert.deepEqual(hijos('<p>Disponibilidad<div>12 unidades</div></p>'),
  ['p', 'div', 'p']);
assert.deepEqual(hijos('<div><p>Disponibilidad</p><div>12 unidades</div></div>'),
  ['div']);
const tabla = parseFragment('<table><tr><td>12</td></tr></table>');
assert.equal(tabla.childNodes[0].childNodes[0].tagName, 'tbody');
```

En el proyecto real inspecciona también los **comentarios** de Angular. Pueden ser necesarios para la hidratación aunque sean invisibles al lector. Una función de minificación que conserva todas las etiquetas pero reordena nodos o elimina comentarios no es necesariamente inocua. Evita usar `innerHTML` sobre todo el documento para cotejarlo: esa serialización ya refleja las reparaciones del navegador y no sustituye la respuesta original.

## Aísla la capa donde cambió la estructura

**1. Guarda la respuesta de la URL exacta.** En DevTools, abre Red, filtra por Documento y mira la pestaña Respuesta. Hazlo con el mismo navegador y la misma sesión que reproduce el error, porque una página autenticada, una variante regional o una prueba A/B pueden servir distinto HTML. En un entorno de prueba sin sesión, también puedes comparar la respuesta pública con la del servidor de origen, si administras ambos puntos. Si el archivo generado es correcto y la respuesta no, investiga la cadena de despliegue antes de editar el componente.

**2. Observa qué árbol construye el navegador.** Carga el documento con JavaScript desactivado para aislar el análisis HTML, o pasa el fragmento recortado a un analizador conforme al estándar. Para no perder tiempo comparando miles de líneas, toma el componente que Angular marca, sus hermanos inmediatos y el contenedor padre. Incluye nodos de texto y comentarios. Si el hijo efectivo no tiene el padre que muestra la plantilla, corrige primero el marcado. Probar solo con un DOM de utilidades que construye elementos mediante `createElement` no reproduce lo que hace el analizador con la respuesta HTML.

**3. Vuelve a habilitar JavaScript y detén el arranque.** Pon un punto de interrupción al inicio del código cliente y, si el nodo muta después, usa un DOM breakpoint sobre su padre. Repite en un perfil sin extensiones. Investiga inicializadores propios, widgets externos, pruebas A/B y librerías que trasladan nodos. Una mutación puede ocurrir sin que el responsable sea el componente citado en el error: un script que inserta un hermano antes del componente ya cambió la posición desde la que Angular recorre el árbol.

**4. Comprueba los dos estados iniciales.** Si el DOM llega intacto, examina la primera rama que decide la plantilla. ¿El servidor renderiza el precio y el cliente ya muestra un mensaje de carga? ¿Un valor cambia según el huso horario, el reloj o el ancho de pantalla? ¿La aplicación lee una preferencia local para mostrar un bloque distinto solamente en el navegador? El error se evita con un estado inicial coherente y una actualización posterior o una presentación adaptable con CSS, no con una bandera de plataforma repartida por las plantillas.

## Elige el arreglo según la evidencia

| Lo que encuentras | Primer cambio defendible | Qué revisar después |
| --- | --- | --- |
| HTML reparado al interpretarse | Corregir anidamiento y hacer explícito el grupo de filas | Comparar respuesta y DOM inicial |
| Un widget agrega hermanos temprano | Reservar un host estable y montar el widget en un punto del ciclo de render adecuado | Que no invada estructura administrada por Angular |
| Estado servidor/cliente distinto | Compartir el mismo estado inicial o un placeholder semántico igual en ambos | Que la transición posterior no borre contenido significativo |
| Sobrescritura en CDN o minificador | Desactivar solo la transformación relevante para esas respuestas | Verificar la ruta desplegada y no solo el origen |

Para un widget de terceros, un `div` reservado desde la plantilla permite acordar quién controla el interior. Mover la inicialización después del render cliente puede servir, pero no conviene asumir que un callback global indica que todos los componentes diferidos ya hidrataron: delimita dónde muta el widget, conserva un host y verifica su propia interacción. Si la librería también maneja nodos que Angular considera suyos, retrasar su ejecución solo vuelve intermitente el conflicto.

`ngSkipHydration` es una medida de aislamiento para un **host de componente**, no una bandera libre sobre cualquier elemento HTML. Al saltarse la reutilización, Angular vuelve a renderizar ese componente y su subárbol en el cliente. Eso puede afectar continuidad visual y trabajo de arranque. Si un componente externo no se puede corregir hoy, úsalo como excepción estrecha con una prueba de regresión y una razón para retirarlo. Si añadirlo al componente raíz borra el error, has escondido el punto de fallo: no has demostrado que el DOM anterior se pueda reutilizar.

## Una prueba que falla en la ruta correcta

Haz que el escenario visite la URL SSR directamente. Captura errores de consola y excepciones de página **antes** de navegar. Espera a un resultado visible que solo se produzca al interactuar con el control; que aparezca texto enviado por el servidor no demuestra que Angular haya conectado eventos. Usa un estado reproducible de backend y comprueba también una visita sin datos, si la plantilla cambia de rama. Repite después detrás de la misma configuración de CDN que usa la ruta desplegada. Una comparación de capturas no sustituye esas comprobaciones.

El caso es complementario a las [pruebas de contratos HTTP en Angular](/posts/angular-pruebas-contratos-http-validar-json/): el payload puede satisfacer su esquema y aun así la UI puede hidratar dos estados distintos. Si necesitas reportar el fallo, comparte el primer nodo esperado/real, el fragmento mínimo y si ocurre con JavaScript desactivado; no hace falta volcar datos de la página. Ese trío normalmente determina si debe investigar quien escribe la plantilla, quien monta el widget o quien configura la capa que sirve HTML.

## Si sucede solo en producción o en una de las visitas

La combinación más difícil es una página que falla en una recarga pero no localmente. Haz una comparación por pares. Primero, replica la misma URL en el entorno que falla y en la respuesta de origen, conservando parámetros y las mismas condiciones de sesión. Después, compara dos versiones de producto con exactamente la misma respuesta de datos. Si cambia el HTML de origen, hay que seguir el dato o la compilación; si solo cambia la respuesta entregada, mira la transformación intermedia. No ajustes un componente para compensar una regla de caché que mezcla respuestas distintas.

Hay otra causa posible al desplegar: el documento y los archivos JavaScript pueden venir de versiones diferentes. Un fragmento agregado en el cliente nuevo no existirá en el HTML viejo, incluso si cada versión funciona sola. Compara las URL y hashes que el documento referencia con los que realmente entrega el hosting y verifica si el service worker o un cache intermedio sirvió un documento de una versión anterior. Conserva evidencia antes de limpiar caches: si limpiar borra el problema, todavía no sabes si la causa era un recurso de la versión equivocada o una preferencia persistida que modificaba la UI.

Cuando una preferencia local es el disparador, decide si el servidor debe conocerla o si es solo presentación. Si es únicamente color o densidad, suele poder aplicarse con CSS o un atributo sin producir ramas estructurales distintas. Si de verdad altera los datos, documenta de dónde sale ese estado y qué ve el lector antes de resolverlo. Renderizar un placeholder igual en ambos lados puede sostener la forma del DOM, pero no lo prefieras automáticamente: si el servidor ya puede entregar el dato real, ocultarlo hasta que cargue JavaScript pierde una ventaja de SSR.

## Qué debe quedar en el informe

Incluye una navegación directa que reproduzca el error, la ubicación del primer nodo distinto, por qué el cambio lo arregla y la misma comprobación en una compilación de producción. Como control, verifica que los gestores de eventos de ese componente responden una sola vez: si el arreglo consistió en retrasar un inicializador, podrías haber eliminado el error de arranque y dejado montajes duplicados al volver a la ruta. Compara la respuesta capturada del servidor con el estado del cliente tanto en el camino que falla como en uno que ya funcione. Esto es más útil para una revisión que una captura del mensaje completo sin indicar qué se movió.

Referencias: [enciclopedia NG0500](https://angular.dev/errors/NG0500), [hidratación en Angular](https://angular.dev/guide/hydration) y [procesamiento del HTML en WHATWG](https://html.spec.whatwg.org/multipage/parsing.html).
