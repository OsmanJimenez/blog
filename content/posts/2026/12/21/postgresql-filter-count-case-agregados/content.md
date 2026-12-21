Usa `COUNT(*) FILTER (WHERE estado = 'entregado')` si quieres contar entregas, y `COUNT(importe) FILTER (WHERE estado = 'entregado')` si quieres contar entregas con importe conocido. La diferencia no se nota mientras todas las entregas tengan importe, pero se vuelve visible al primer dato incompleto. Si prefieres escribirlo con `CASE`, el equivalente del primer contador es `COUNT(CASE WHEN estado = 'entregado' THEN 1 END)`, **sin** `ELSE 0`. Cero es un valor y `COUNT` lo cuenta.

El ejemplo que sigue es un tablero sintético de entregas. Mantiene una fila por sede, incluso para una sede sin pedidos. También distingue un importe igual a cero de un importe que todavía no se conoce. Es una prueba de resultados, no una comparación de tiempos de ejecución: ni la sintaxis más corta garantiza un plan más barato ni la variante con `CASE` es necesariamente lenta.

## Decide qué es una fila antes de contarla

Esta pantalla tiene tres preguntas distintas: cuántos pedidos se registraron, cuántos se entregaron y cuántos de los entregados tienen un importe conocido. La primera sirve para medir carga operativa; la segunda, para medir cumplimiento; la tercera, para saber cuántos pedidos respaldan el total monetario. Si la interfaz presenta un solo número llamado «procesados», quien lo lee no puede distinguir una sede que no entregó nada de otra que entregó pedidos sin registrar sus importes.

Crea dos tablas temporales en la misma sesión. La clave de `pedidos` no acepta nulos, a diferencia de `importe` y `estado`. Esa asimetría es deliberada: más adelante permitirá distinguir un pedido real con datos ausentes de la fila que fabrica el `LEFT JOIN` para conservar una sede vacía.

```sql
CREATE TEMP TABLE sedes (
  id integer PRIMARY KEY,
  nombre text NOT NULL
);
CREATE TEMP TABLE pedidos (
  id integer PRIMARY KEY,
  sede_id integer NOT NULL REFERENCES sedes(id),
  estado text,
  importe numeric
);
INSERT INTO sedes VALUES
  (1, 'Norte'), (2, 'Sur'), (3, 'Este'), (4, 'Oeste');
INSERT INTO pedidos VALUES
  (10, 1, 'entregado', 120),
  (11, 1, 'entregado', NULL),
  (12, 1, 'pendiente', 40),
  (13, 1, NULL, 8),
  (20, 2, 'pendiente', 30),
  (21, 2, 'entregado', 0),
  (30, 4, 'entregado', NULL);
```

La fila 11 permite separar entrega de importe conocido. La 13 tiene importe pero no estado: no debe entrar a la suma de entregas. La 21 evita que una solución convierta por accidente un cero válido en ausencia. Este no tiene filas en `pedidos`; Oeste sí tiene una entrega, aunque no tiene un importe conocido. Una prueba con dos sedes llenas de datos completos no detectaría ninguna de esas confusiones.

## Conserva las sedes y elige las entradas de cada agregado

```sql
SELECT
  s.nombre,
  COUNT(p.id) AS pedidos,
  COUNT(*) FILTER (WHERE p.estado = 'entregado') AS entregados,
  COUNT(p.importe) FILTER (WHERE p.estado = 'entregado') AS con_importe,
  COUNT(p.id) FILTER (WHERE p.estado IS NULL) AS estado_desconocido,
  SUM(p.importe) FILTER (WHERE p.estado = 'entregado') AS total,
  AVG(p.importe) FILTER (WHERE p.estado = 'entregado') AS promedio
FROM sedes s
LEFT JOIN pedidos p ON p.sede_id = s.id
GROUP BY s.id, s.nombre
ORDER BY s.id;
```

| Sede | Pedidos | Entregados | Con importe | Estado desconocido | Total | Promedio |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Norte | 4 | 2 | 1 | 1 | 120 | 120 |
| Sur | 2 | 1 | 1 | 0 | 0 | 0 |
| Este | 0 | 0 | 0 | 0 | NULL | NULL |
| Oeste | 1 | 1 | 0 | 0 | NULL | NULL |

Lee la consulta en dos niveles. Primero, la unión decide qué filas están disponibles y el agrupamiento establece una fila de salida por sede. Después, cada agregado con `FILTER` recibe solo las filas donde su propia condición es verdadera. El filtro de entregas no reduce el contador de pedidos ni elimina sedes. El manual describe esa selección por agregado en [expresiones de PostgreSQL](https://www.postgresql.org/docs/current/sql-expressions.html#SYNTAX-AGGREGATES).

Hay dos decisiones separadas incluso dentro de un mismo agregado. En `COUNT(p.importe) FILTER (...)`, el filtro acepta las dos entregas de Norte; después `COUNT(p.importe)` solo cuenta la que tiene un valor no nulo. En `COUNT(*) FILTER (...)` no hay argumento de columna que pueda quedar nulo: cada fila aceptada cuenta. El estado desconocido de la fila 13 no es falso en sentido lógico: `NULL = 'entregado'` da un resultado desconocido. Como el filtro necesita verdadero, el resultado práctico es que la fila queda fuera del contador de entregas. Para reconocerla en otra métrica se usa `IS NULL`, no `= NULL`.

¿Por qué la métrica de estado desconocido usa `COUNT(p.id)` y no `COUNT(*)`? En Este, el `LEFT JOIN` devuelve una fila con todos los campos de `p` en nulo. Esa fila satisface `p.estado IS NULL` pero no tiene pedido. La clave `p.id` impide que se cuele en el contador. Si quieres expresar la misma protección con `COUNT(*)`, agrega `p.id IS NOT NULL` al predicado. El truco de contar una clave solo es correcto cuando la clave identifica inequívocamente una fila real del lado opcional.

## La traducción a CASE: cambia el valor, no la población

Estas dos expresiones son equivalentes para este contador:

```sql
COUNT(*) FILTER (WHERE p.estado = 'entregado')
COUNT(CASE WHEN p.estado = 'entregado' THEN 1 END)
```

La primera descarta las filas no entregadas para ese agregado. La segunda sí evalúa una expresión por fila, pero devuelve `NULL` en los casos no verdaderos, incluido el desconocido. Como `COUNT(expresión)` ignora nulos, ambas producen el mismo número. Si el contador original requiere un importe informado, el `THEN` debe devolver `p.importe`, no el literal 1. Esa elección conserva la diferencia entre pedido real y atributo informado.

El error más fácil de introducir en una revisión es escribir `COUNT(CASE WHEN p.estado = 'entregado' THEN 1 ELSE 0 END)`. Todas las ramas retornan un valor, así que cuenta todas las filas de entrada. En Norte da cuatro, no dos. En Este da uno, no cero: cuenta hasta la fila artificial de la unión. El error queda oculto en una fixture donde todas las filas están entregadas. Conviene mantener en la prueba al menos un pendiente y una sede vacía, no limitarse a comprobar el caso feliz.

`SUM(CASE WHEN ... THEN 1 ELSE 0 END)` es otra forma de contar coincidencias sobre un grupo con filas de entrada, pero cambia el contrato si la entrada del agregado se queda completamente vacía: `SUM` devuelve nulo y `COUNT` devuelve cero. El [manual de agregados](https://www.postgresql.org/docs/current/functions-aggregate.html) documenta ese comportamiento. Si necesitas un conteo sin valor nulo en todos los caminos, `COUNT` evita depender de una normalización posterior.

## El mismo cero que rompe el conteo también altera el promedio

Para sumar importes conocidos de entregas, el equivalente de `SUM(p.importe) FILTER (...)` es `SUM(CASE WHEN ... THEN p.importe END)`. Si añades `ELSE 0`, ya no preservas el significado en todos los casos. En Este, la fila artificial cae en `ELSE 0` y la suma devuelve cero. En Oeste hay una entrega con importe nulo y ninguna fila alternativa que aporte ese cero: la suma sigue nula. Una decisión de presentación queda así ligada al contenido accidental del grupo, no a lo que el tablero pretende comunicar.

Con `AVG` el efecto es todavía más visible en Norte. El único importe conocido de una entrega es 120. Usar `AVG(CASE WHEN p.estado = 'entregado' THEN p.importe ELSE 0 END)` hace participar en el promedio al pendiente y al pedido sin estado como dos ceros. La entrega de importe desconocido sigue sin participar. El resultado incorrecto es 40: 120 repartido entre tres valores. No es una variante de redondeo ni un problema de precisión. Cambió el denominador.

La versión sin `ELSE` conserva los nulos y, para estos agregados, preserva el conjunto de valores no nulos. Eso no convierte `CASE` en un sustituto universal de `FILTER`. Un agregado que **sí** conserve entradas nulas puede distinguir entre excluir una fila y añadir un nulo. Piensa en `array_agg`: filtrar las entregas evita agregar los pendientes; retornar `NULL` para los pendientes reservaría posiciones adicionales en el array. La documentación de funciones agregadas indica cuáles preservan nulos. Antes de migrar una consulta, revisa esa propiedad en el agregado concreto.

## Cuándo usar WHERE, y cuándo usar ON

Si el reporte solo pretende listar sedes con entregas, un `WHERE p.estado = 'entregado'` es razonable. Aplicarlo a toda la consulta anterior produjo Norte, Sur y Oeste: Este no pasa el predicado y desaparece. El total de pedidos también deja de representar la población original. Eso no corrige ni empeora el SQL por sí solo; cambia la pregunta.

Si todas las métricas se refieren a entregas pero necesitas conservar todas las sedes, puedes poner `AND p.estado = 'entregado'` en el `ON` del `LEFT JOIN`. Entonces `COUNT(p.id)` es un contador válido de entregas y devuelve cero para las sedes sin coincidencias. En esa variante ya no puedes deducir pedidos no entregados de la misma unión, porque quedaron fuera antes de agrupar. Elige `FILTER` si necesitas varias poblaciones simultáneas: conserva una unión común y deja sus diferencias al lado de las métricas. El [tutorial de PostgreSQL](https://www.postgresql.org/docs/current/tutorial-agg.html) compara la selección previa con los filtros de agregados individuales.

Una cosa que `FILTER` no arregla es una unión que multiplica los pedidos. Si cada pedido tiene varias líneas y agregas después de unirlas, un pedido entregado con tres líneas puede contarse tres veces. Es posible aplicar `COUNT(DISTINCT p.id) FILTER (...)` para ese conteo, pero no copiar la solución a una suma de importes del pedido: `SUM(DISTINCT p.importe)` colapsaría pedidos diferentes que casualmente tienen el mismo importe. Para conservar la unidad de observación, agrega antes el detalle a una fila por pedido o separa los agregados de cada granularidad. Reserva `DISTINCT` para cuando la identidad que deduplicas corresponda realmente a la métrica.

## Comprueba la reescritura con controles negativos

La prueba se ejecutó en una sesión en memoria de PGlite 0.6.3, cuyo servidor reportó PostgreSQL 19.0. Reprodujo la tabla completa, el conteo con `CASE` sin alternativa, los controles con ceros y el efecto de mover el estado a `WHERE`. No probó otros motores ni rendimiento de producción.

```sql
SELECT
  s.nombre,
  COUNT(CASE WHEN p.estado = 'entregado' THEN 1 END) AS correcto,
  COUNT(CASE WHEN p.estado = 'entregado' THEN 1 ELSE 0 END) AS cuenta_de_mas,
  COUNT(*) FILTER (WHERE p.estado IS NULL) AS nulo_sin_clave,
  SUM(CASE WHEN p.estado = 'entregado' THEN p.importe ELSE 0 END) AS suma_con_ceros,
  AVG(CASE WHEN p.estado = 'entregado' THEN p.importe ELSE 0 END) AS promedio_con_ceros
FROM sedes s
LEFT JOIN pedidos p ON p.sede_id = s.id
GROUP BY s.id, s.nombre
ORDER BY s.id;

SELECT COUNT(*) AS conteo_vacio, SUM(1) AS suma_vacia
FROM pedidos
WHERE false;
```

El resultado esperado de `correcto` es 2, 1, 0 y 1 en el orden de la tabla. El control `cuenta_de_mas` devuelve 4, 2, 1 y 1. `nulo_sin_clave` inventa un pedido sin estado en Este. La última consulta devuelve **una fila** con 0 y nulo, respectivamente, porque no usa `GROUP BY`: esto es distinto de una consulta agrupada que no encuentre ningún grupo y devuelva cero filas. Es una diferencia útil para el contrato de un endpoint: no se procesa igual un resultado sin filas que una fila con métricas vacías.

Para una migración, compara tanto el conjunto de claves como los valores. Un diff solo sobre las sedes presentes en ambas consultas no detecta etiquetas desaparecidas. Incluye un control que haga fallar la prueba intencionalmente con `ELSE 0`; así compruebas que la fixture tiene capacidad de detectar la regresión que esperas. Prueba aparte las fechas de corte y los estados que el sistema puede añadir después. Si hay interés en rendimiento, usa [EXPLAIN ANALYZE y BUFFERS](/posts/postgresql-explain-analyze-buffers/) sobre datos representativos, no sobre siete filas temporales.

La decisión práctica queda así: usa `FILTER` cuando todas las métricas compartan población base pero cada una tenga su propia condición; usa `CASE` si la compatibilidad lo requiere o si realmente quieres cambiar el valor que recibe el agregado. Normaliza un total nulo con `COALESCE` únicamente si ese es el contrato de salida: conserva también el conteo de importes conocidos para que un cero real siga siendo distinguible de un cero de presentación. El objetivo no es evitar la palabra `CASE`; es que la consulta diga qué cuenta incluso cuando a una fila le falta información.

## Fuentes y referencias

- [PostgreSQL: expresiones de agregados](https://www.postgresql.org/docs/current/sql-expressions.html#SYNTAX-AGGREGATES)
- [PostgreSQL: funciones de agregado](https://www.postgresql.org/docs/current/functions-aggregate.html)
- [Tutorial de agregados de PostgreSQL](https://www.postgresql.org/docs/current/tutorial-agg.html)
