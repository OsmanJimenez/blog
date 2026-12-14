Un índice parcial puede funcionar al ejecutar una consulta en el editor SQL y desaparecer cuando el servicio usa una sentencia preparada. No basta con mirar el literal que imprimió el log: con un **plan genérico**, PostgreSQL debe elegir un plan que funcione para todos los posibles valores de los parámetros, y `WHERE state = $1` no garantiza que `state` sea `'pending'`. Si el índice contiene solo filas pendientes, el servidor no puede basarse en él para esa consulta genérica.

La solución no es quitar todos los parámetros. Separa las invariantes del caso de uso de los valores que realmente cambian. Para una pantalla que solo lista pendientes, fija ese estado en la consulta y conserva como parámetros el cursor, el límite u otros filtros del usuario. Para una pantalla que admite cualquier estado, conserva su consulta general y evalúa un índice completo si la carga lo justifica.

Este diagnóstico compara tres planes con 50.000 filas sintéticas y 200 pendientes. Ejecutamos el fixture en PGlite, con PostgreSQL 19.0 embebido en PGlite 0.6.3, y comprobamos el **nombre del índice** bajo cada variante. No es una medición de latencia ni una garantía de que un conjunto de producción escoja el mismo plan.

## Reproduce la pérdida del índice sin el ORM

Empieza en una base desechable. Un dataset con pocas filas puede usar un recorrido secuencial incluso si el índice es elegible; con muchos estados pendientes tampoco obtienes el contraste que buscamos. Aquí generamos una minoría del 0,4 % y guardamos un índice ordenado por identificador solo para esa minoría.

~~~sql
CREATE TABLE tasks (
  id integer PRIMARY KEY,
  state text NOT NULL
);

INSERT INTO tasks
SELECT i,
       CASE WHEN i % 250 = 0 THEN 'pending' ELSE 'done' END
FROM generate_series(1, 50000) AS i;

CREATE INDEX tasks_pending ON tasks(id)
WHERE state = 'pending';

ANALYZE tasks;

PREPARE any_state(text) AS
SELECT id FROM tasks
WHERE state = $1 ORDER BY id LIMIT 20;

PREPARE pending_after(integer) AS
SELECT id FROM tasks
WHERE state = 'pending' AND id > $1
ORDER BY id LIMIT 20;
~~~

En `tasks_pending` la columna de búsqueda es `id`, no `state`. La cláusula de creación controla **qué filas entran en el índice**. Por eso un recorrido de ese índice puede producir los primeros identificadores pendientes ya ordenados, aun cuando no se le pase un identificador concreto. Si pides todas las filas con `state = 'done'`, ese recorrido no solo sería costoso: ni siquiera podría producir las filas correctas.

~~~sql
SET plan_cache_mode = force_custom_plan;
EXPLAIN (FORMAT JSON) EXECUTE any_state('pending');

SET plan_cache_mode = force_generic_plan;
EXPLAIN (FORMAT JSON) EXECUTE any_state('pending');
EXPLAIN (FORMAT JSON) EXECUTE pending_after(0);

RESET plan_cache_mode;
DEALLOCATE any_state;
DEALLOCATE pending_after;
~~~

Los modos forzados permiten construir un experimento controlado sin esperar la heurística del servidor. El resultado del fixture fue:

| Sentencia | Plan | Índice observado |
| --- | --- | --- |
| `any_state('pending')` | Personalizado | `tasks_pending` |
| `any_state('pending')` | Genérico | `tasks_pkey` |
| `pending_after(0)` | Genérico | `tasks_pending` |

En el primer escenario el plan se construye para el valor concreto y puede usar el índice parcial. En el segundo, el índice completo por identificador sirve para ordenar, pero además tiene que filtrar el estado. En el tercero, la consulta garantiza el predicado `state = 'pending'`, aunque el optimizador todavía no conozca el valor futuro de `$1` para el cursor. La preparación no es lo que invalida el índice: lo invalida depender de un valor desconocido para demostrar que el índice contiene todos los resultados posibles.

No saques la conclusión opuesta de que un literal fuerza un índice. Una consulta puede implicar el predicado y aun así elegir un plan secuencial por costos. También hay expresiones equivalentes para una persona que el optimizador no puede reconocer como implicaciones. Si el diagnóstico falla, empieza con el mismo predicado que usaste al crear el índice y estudia después la sintaxis adicional. El objetivo no es hacer magia con el orden de los filtros, sino identificar la primera diferencia que altera la elegibilidad o la estimación.

## Cómo reconocerlo en el servicio

Captura la forma real de la sentencia, no una reconstrucción que sustituye parámetros por comillas. Pregunta si el controlador envía consultas anónimas o prepara sentencias con nombre de forma persistente; ambos caminos pueden diferir según el cliente, el pool y su configuración. Una llamada en la consola no prueba que un pool reutilice el mismo plan. Analiza en una sola sesión y observa primero qué ocurre en ambos modos forzados. Después prueba `auto` con una secuencia de valores representativa en un entorno de ensayo.

Para decidir si importa, selecciona dos momentos de la paginación: primera página y un cursor cercano al final. Un índice que escanea identificadores hasta encontrar 20 pendientes puede verse razonable en uno y revisar muchas filas en el otro. Si usas un `EXPLAIN (ANALYZE, BUFFERS)` para la consulta de lectura, la sentencia se ejecuta; empieza con `EXPLAIN` simple si hay cualquier duda y reserva el análisis real para una carga aprobada. Mira filas descartadas y páginas tocadas, además del tiempo. La [guía de filas, loops y buffers](/posts/postgresql-explain-analyze-buffers/) explica cómo leer esas señales sin confundir el costo estimado con milisegundos.

Revisa también que el comportamiento no sea producto de estadísticas obsoletas o de una distribución distinta. Si los pendientes ya no alcanzan el 0,4 % sino que representan una fracción alta de la tabla, hay otra pregunta: ¿sigue compensando mantener el índice parcial? No copies el porcentaje del fixture como umbral. Un cambio en la frecuencia de estados modifica la selectividad, y un cambio en la consulta cambia cuántas columnas hay que buscar fuera del índice. Usa la mezcla propia y registra parámetros, versión, estimaciones y páginas para que otra persona pueda repetir la comparación.

## Revisa el cursor junto al predicado

Si vas a enriquecer el ejemplo con un filtro por organización, añade una columna y crea un escenario donde una organización tenga pocos pendientes y otra tenga muchos. El índice parcial por `id` todavía puede ser elegible, pero podría recorrer pendientes de otros equipos hasta producir 20 del equipo pedido. Un índice parcial por `(organization_id, id)` atiende mejor esa forma si siempre existe el filtro de igualdad por organización. Si también necesitas una lectura global, ese mismo índice no entrega todos los IDs globales ya ordenados de la misma forma. Son dos contratos de acceso, no una optimización universal.

Repite el ejercicio con una lista vacía y otra calurosa en caché. La lista vacía importa: el motor puede recorrer gran parte del índice para demostrar que no hay suficientes coincidencias cuando el orden y los filtros no encajan. La segunda ejecución caliente puede esconder ese trabajo en mediciones solo de tiempo. Anota en la hoja de prueba el predicado, el orden, si el plan es reusable y cuántas filas esperaba el optimizador. Agrega los resultados exactos de la consulta, no solo el texto del plan: el orden del cursor es una condición funcional.

Si la ruta permite que el usuario cambie el orden, usa opciones de orden explícitas. Todos los modos no tienen por qué recibir su propio índice en la primera versión. Elige primero el que representa la mayor parte del trabajo real y compara dos variantes aisladas para que la diferencia sea atribuible. En la PR, evita afirmar que la palabra «preparada» explica por sí misma un problema de producción. Explica qué condición no puede probar el plan genérico y adjunta un plan que muestre el contraste.

## Elige el cambio más pequeño que preserve el contrato

- **Ruta solo para pendientes.** Separa esa ruta lógica en una sentencia con el literal fijo. Mantén los filtros variables enlazados por parámetros. Evita interpolar estados, IDs o texto del usuario para conseguir un plan custom: no es necesario y rompe la separación entre SQL y datos.
- **Ruta para cualquier estado.** Prueba `CREATE INDEX ... ON tasks(state, id)` en el entorno de ensayo. Permite buscar por estado conocido durante la ejecución y recorrer en orden para esta consulta, pero ocupa espacio para todos los estados y aumenta el trabajo de escrituras. Compara el beneficio del índice completo con el costo de mantenerlo junto a otros.
- **Plan personalizado como mitigación.** Si no puedes cambiar la consulta, prueba el efecto bajo una conexión controlada. No configures `force_custom_plan` globalmente por una consulta: el trabajo extra de planificación puede perjudicar otras. Si ensayas un ajuste local, confirma el ámbito real al trabajar con pool y verifica el regreso a `auto`.
- **Sin índice añadido.** Si la consulta es rara y el escaneo no afecta tiempos ni recursos, puedes dejar la forma general sin sobreoptimizar. Poner un índice parcial distinto por cada estado no convierte la tabla automáticamente en particiones ni evita el mantenimiento extra.

Fija también una prueba de corrección. El listado especializado debe excluir un registro recién pasado a `done` y devolver exactamente los IDs esperados después de un cursor conocido. La consulta general debe devolver ambos estados cuando se pidan por separado. Ver un índice en el plan no detecta un error de paginación o de semántica. Cuando eso pasa, la optimización más rápida sigue siendo incorrecta. Usa esta pregunta como criterio de revisión: «¿Qué predicado sabe el planificador incluso si todavía no conoce mis parámetros?». Si la respuesta coincide con el predicado del índice, recién entonces tiene sentido medir el beneficio.
