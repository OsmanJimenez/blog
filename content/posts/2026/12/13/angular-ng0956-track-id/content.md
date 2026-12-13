Angular puede recrear una lista entera aun cuando los datos representen exactamente las mismas filas. Sucede cuando `@for` usa la referencia de cada objeto como clave, y un nuevo resultado de la API trae objetos nuevos. Una fila de un editor deja de ser el mismo nodo, el foco se puede perder y los controles locales se reinician. Si las filas tienen identidad propia, corrige la clave: `track row.id`, con un identificador estable y único dentro de la lista.

En una reproducción con Angular 22.3.3 y Chromium 158.0.8127.0, ejecutamos seis casos que cruzan las tres claves con un refresco y una inversión. Cuando usamos los IDs, el nodo de A conservó su identidad y su texto en los dos casos. Con índice también sobrevivió al refresco, pero al invertir la lista la nota pasó al nodo que ahora se presentaba como B. No medimos rendimiento ni probamos un formulario complejo.

Eso no equivale a suavizar el aviso con `track $index`. El índice identifica una posición, no una entidad. En una colección verdaderamente estática puede servir; en una con filtros, inserciones, reordenamientos o interacción dentro de una fila, la posición acaba perteneciendo a otra entidad. El síntoma entonces cambia: ya no necesariamente ves una lista que parpadea, pero puedes encontrar que el texto que estabas editando parece haberse movido al expediente de al lado.

## Qué relación le estás pidiendo a Angular que conserve

Considera una bandeja de reservas ficticias que se actualiza al terminar una petición. La respuesta inicial trae A y B. La siguiente vuelve a traer A y B, pero B cambió de estado. Si reutilizas un componente de fila que tiene un campo de notas, lo esperable es mantener ese campo mientras actualizas del servidor el estado. La cuestión no es si la referencia del objeto cambió, sino si la fila sigue representando la misma reserva.

```html
@for (row of rows(); track row.id) {
  <label>
    {{ row.name }} · {{ row.state }}
    <input [attr.data-id]="row.id" aria-label="Nota local" />
  </label>
} @empty {
  <p>No hay reservas para este filtro.</p>
}
```

`track row` usa identidad de referencia. Dos objetos con los mismos campos no son la misma referencia. En cambio, si el contrato del backend identifica la reserva con `row.id`, la actualización inmutable no destruye esa relación. Angular puede actualizar bindings y mover vistas que ya existen. El nodo `input` sin binding se conserva en la demostración; un formulario que vuelva a escribir por su cuenta el valor de todos los inputs puede aún sobrescribir el borrador. Corregir el seguimiento no sustituye la política de fusión de datos del formulario.

Evita introducir un ID nuevo en cada transformación. `map(row => ({ ...row, id: crypto.randomUUID() }))` es una clave diferente en cada lectura. Tampoco uses el nombre visible como identidad si puede editarse o si dos reservas pueden tener el mismo nombre. Un tipo `string` tampoco garantiza unicidad: esa propiedad viene del dominio y conviene probarla al cargar los datos.

## El experimento que distingue tres problemas

La primera prueba carga dos filas A/B, escribe una nota en A y reemplaza ambos objetos por clones con el mismo ID y orden. Guarda la referencia del primer `input` antes y después, no solo el texto visible. Una segunda prueba invierte A/B después de volver a cargar la página y determina si la nota se queda con A. La primera detecta reinstanciación; la segunda detecta asociación incorrecta. Con foco y notas selectivas, una inspección visual a veces detecta ambos fallos, pero una aserción explícita es mucho menos ambigua.

Para una prueba de navegador, deja el control deliberadamente sin binding y realiza el refresco sin que el botón se robe el foco. Si quieres medir foco, llama un disparador desde la prueba o usa un refresco ya programado; un clic sobre el botón cambia el foco por comportamiento nativo y volvería inconclusa la comparación. Para verificar identidad y valor, por el contrario, un clic sirve. Antes de comparar comprueba que la respuesta nueva efectivamente se pintó. Es un detalle importante: un test que lee demasiado pronto concluiría que todas las estrategias conservan el nodo original.

| Clave | Pregunta que responde | Qué comprobar |
|---|---|---|
| `track row` | ¿Es exactamente el mismo objeto? | Al reemplazar todos por clones, la fila con la nota se recrea. |
| `track $index` | ¿Es el mismo puesto? | En una inversión, el nodo del puesto cero sigue en cero y ahora representa B. |
| `track row.id` | ¿Es la misma reserva? | En una inversión, el nodo de A se mueve con A y su nota sigue allí. |

La documentación de [NG0956](https://angular.dev/errors/NG0956) describe la recreación causada por la expresión de seguimiento de identidad. Si en cambio la clave identifica dos elementos de la misma colección, Angular tiene otro diagnóstico: [NG0955](https://angular.dev/errors/NG0955). Un identificador compuesto puede subsanar la unicidad si el ID solo es único por organización. Serializar una tupla como `JSON.stringify([organizationId, id])` evita las colisiones accidentales de un separador arbitrario, pero en un template con listas grandes preferiría precalcular esa representación en el modelo de vista y medir antes de introducir transformaciones repetidas.

En una aplicación Angular de prueba, inicializa la señal con dos filas y expón estos dos disparadores en el componente. Cada operación parte de las filas cargadas; para distinguir los escenarios, empieza cada caso con una página nueva.

```ts title="refresco del componente de prueba"
rows = signal([
  { id: 'A', name: 'Reserva A', state: 'inicial' },
  { id: 'B', name: 'Reserva B', state: 'inicial' },
]);

refresh(reverse: boolean) {
  const next = this.rows().map(row => ({ ...row, state: 'actualizado' }));
  this.rows.set(reverse ? next.reverse() : next);
}
```

Enlaza dos botones a `refresh(false)` y `refresh(true)`. Antes de cada acción, llena `[data-id="A"]` y guarda una referencia real al nodo en el contexto de la página. Comprueba que el texto de la etiqueta cambió a «actualizado». Después lee el valor y verifica `node === original` en el contexto del navegador. Las comprobaciones solo por selector no distinguen si el nuevo nodo tiene casualmente los mismos atributos. Repite el montaje sustituyendo la expresión de seguimiento, sin tocar el resto del código.

Para decidir qué medir en tu aplicación, parte del síntoma. Si pierdes texto, observa identidad y valor. Si pierdes foco, registra el elemento activo sin que el disparador lo cambie por su cuenta. Si sospechas una caída de rendimiento, mide tareas y actualizaciones con un número de elementos parecido al real y sin confundir render con red. En la prueba pequeña solo nos interesaba separar el comportamiento de las tres claves; no es evidencia de cuánto ahorra una aplicación al migrar.

## Qué hacer con borradores que todavía no tienen ID del servidor

Una nueva fila editable puede existir antes de guardarse. Si usas `track row.serverId`, las nuevas filas se parecen en la clave porque ninguna tiene ID remoto; si usas `row.serverId ?? row.tempId`, el mismo registro cambia de clave cuando se confirma. Según cómo reemplaces el objeto, puedes perder la vista en el peor momento, justo cuando la API devuelve una respuesta y el usuario ya está escribiendo el siguiente dato.

Una política explícita es separar la identidad de la vista de la identidad persistida. Generas `clientKey` al insertar el borrador, mantienes esa clave al asociar el ID confirmado y normalizas la siguiente respuesta del servidor para reconciliar con el registro ya presente. La clave temporal vive en el estado de la sesión de edición o en la base local si necesitas restaurarla. Generarla en el template o en el mapeo que corre con cada respuesta anula esa estabilidad. Para un listado sin edición optimista, la alternativa más barata es esperar a que la API asigne el ID antes de representar la fila; evita una tabla de reconciliación a cambio de hacer visible la latencia del guardado.

La sincronización del formulario sigue siendo una decisión aparte. Cuando la API entrega un nuevo nombre y el campo no se ha tocado, quizá quieres actualizarlo. Cuando existe una edición pendiente, decide si gana la nota local, si avisas de un conflicto o si presentas las dos versiones. La clave te deja preservar el control mientras aplicas esa decisión. Si tienes un `FormArray`, comprueba además que muevas o asocies los controles por identidad cuando se reordenan, no solo que el template tenga `track row.id`.

## Depura la lista que falla, no toda la aplicación

1. Aísla una colección que reproduzca la pérdida de estado y registra dos lecturas de sus claves antes de cambiar código. Si el ID no es estable, el problema pertenece al mapeo o al contrato de datos.
2. Comprueba que cada clave sea única dentro del resultado visible. Si al juntar dos páginas aparecen repetidos, detecta si la paginación duplicó una fila o si tienes dos entidades distintas con un ID parcial.
3. Valida identidad de nodo y contenido editable después de un refresco con objetos nuevos. Después prueba insertar una fila antes de la activa y aplicar un filtro reversible.
4. Si el nodo persiste pero el texto cambia, inspecciona `setValue`, `patchValue` y cualquier valor enlazado al control antes de volver a culpar al render.
5. Si ese registro debe desaparecer con el filtro, decide dónde se guarda su borrador. Quitar una fila de la lista puede destruir su vista aun con la mejor clave; volver a mostrarla no equivale a mantenerla montada.

El último punto marca una frontera importante. Una clave estable une dos apariciones de una entidad durante una actualización, pero no convierte la vista en un almacenamiento duradero. En una virtualización por ventanas, por ejemplo, el diseño puede desmontar filas fuera del área visible; guarda los cambios importantes en un modelo independiente del nodo. De manera parecida, la [guía para validar contratos HTTP en Angular](/posts/angular-pruebas-contratos-http-validar-json/) ayuda cuando el problema es que el identificador ni siquiera llega con el tipo o la forma esperados.

## Cuándo usar otra estrategia

Con un conjunto de pasos fijos que jamás se reordena y donde cada posición es su propia identidad, seguir el índice es claro y barato. Si tu señal almacena objetos persistentes que no se recrean, la referencia puede funcionar; en cuanto agregas un refresco de JSON, un selector que clona objetos o una deserialización offline, ese supuesto merece revisión. El identificador de dominio resiste esos cambios sin obligarte a elegir mutaciones solo para evitar un warning.

También hay situaciones donde quieres reiniciar intencionalmente un componente. No uses una clave volátil en todo el listado para conseguirlo. Haz que el reinicio sea una acción explícita del elemento afectado o delimita la vista para que reconstruya solo lo que de verdad cambió. Eso hace reproducible el efecto y reduce el riesgo de perder borradores de otras filas.

La comprobación de cierre es sencilla: un refresco debe pintar el nuevo estado remoto, conservar la nota de la entidad correcta y dejar de recrear todo el listado sin necesidad. Si solo desaparece NG0956, todavía falta verificar el reordenamiento. El [control flow de Angular](https://angular.dev/guide/templates/control-flow) explica cuándo seguir IDs, índices o referencias. El contrato de tu lista determina cuál de las tres opciones conserva lo que el usuario reconoce como la misma fila.
