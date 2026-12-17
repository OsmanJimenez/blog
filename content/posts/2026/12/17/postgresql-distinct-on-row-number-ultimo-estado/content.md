Un tablero de pedidos no necesita todo su historial: necesita saber si cada pedido sigue en preparación, salió a reparto o ya se entregó. Si cada cambio vive en su propia fila, la dificultad no es calcular la fecha máxima. Es devolver la fila completa que corresponde a esa fecha y definir qué hacer cuando dos cambios comparten el mismo instante. En PostgreSQL, `DISTINCT ON` expresa esa selección directamente; `row_number()` conserva el orden dentro de cada grupo y permite pedir, con el mismo patrón, las dos o tres filas más recientes.

La decisión inicial no es de rendimiento. Primero fija qué significa «último». En este ejemplo, gana el mayor instante efectivo del evento y, si hay empate, el mayor identificador. El identificador no pretende representar el orden de confirmación de las transacciones: solo es el desempate elegido para este ejercicio. Si tu producto tiene una versión de negocio por pedido, probablemente esa versión sea una mejor clave para decidir qué cambio prevalece.

## Una fecha máxima no identifica necesariamente una fila

Supón que el pedido 10 tiene un evento «en tránsito» y otro «entregado», ambos a las 13:05. Agrupar por pedido y calcular `max(ocurrido_en)` devuelve una fecha correcta. Pero si vuelves a unir esa fecha al historial, ambas filas cumplen la condición y el pedido aparece duplicado. Calcular a la vez `max(evento_id)` tampoco basta: los dos máximos pueden pertenecer a filas distintas, por ejemplo cuando una corrección histórica ingresó más tarde que el evento reciente. Elegir una fila ordenada evita combinar columnas que nunca coexistieron.

Puedes probar con una tabla temporal, que desaparece al cerrar la conexión. Se usa `timestamptz` y las horas de entrada tienen zona explícita. En el ejemplo no se admiten fechas desconocidas. Eso simplifica la regla de orden, evita afirmar que un cambio sin fecha es reciente y elimina una diferencia silenciosa entre configuraciones de ordenación de nulos.

```sql
CREATE TEMP TABLE historia_demo (
    evento_id bigint PRIMARY KEY,
    pedido_id bigint NOT NULL,
    ocurrido_en timestamptz NOT NULL,
    estado text NOT NULL
);

INSERT INTO historia_demo VALUES
    (100, 10, '2026-12-17 13:00:00+00', 'preparando'),
    (101, 10, '2026-12-17 13:05:00+00', 'en tránsito'),
    (102, 10, '2026-12-17 13:05:00+00', 'entregado'),
    (200, 20, '2026-12-17 13:00:00+00', 'preparando'),
    (201, 20, '2026-12-17 13:06:00+00', 'en tránsito'),
    (202, 20, '2026-12-17 12:58:00+00', 'creado');
```

El pedido 10 comprueba el desempate: debe salir el evento 102, no el 101. El pedido 20 comprueba que el identificador no reemplaza al reloj efectivo: el 201 vence al 202, aunque su identificador sea menor. Si inviertes el orden de inserción y mantienes el mismo contrato, las dos respuestas esperadas deben seguir iguales. El orden físico de la tabla no es un criterio de negocio.

## DISTINCT ON: una fila cuando ya sabes cómo elegirla

```sql
SELECT DISTINCT ON (pedido_id)
       pedido_id, evento_id, estado, ocurrido_en
FROM historia_demo
ORDER BY pedido_id, ocurrido_en DESC, evento_id DESC;
```

La consulta conserva la primera fila de cada grupo de `pedido_id`. PostgreSQL exige que las expresiones de `DISTINCT ON` coincidan con las expresiones iniciales del `ORDER BY`. Aquí ordenamos primero por pedido, luego por fecha de mayor a menor y finalmente por identificador de mayor a menor. Así es como una sola cláusula dice a la vez qué constituye un grupo y cómo elegir su representante. Sin el identificador al final, la elección entre los eventos 101 y 102 no está especificada.

La consulta no ordena el tablero por actividad global reciente: el primer criterio sigue siendo el identificador del pedido. Si quieres mostrar primero los pedidos cuyo estado cambió más tarde, conserva el orden interno para elegir y aplica otro orden a las filas elegidas. Mover la fecha a la primera posición del `ORDER BY` interno no resuelve el requisito, sino que rompe el contrato de agrupación de la consulta.

```sql
SELECT pedido_id, evento_id, estado, ocurrido_en
FROM (
    SELECT DISTINCT ON (pedido_id)
           pedido_id, evento_id, estado, ocurrido_en
    FROM historia_demo
    ORDER BY pedido_id, ocurrido_en DESC, evento_id DESC
) AS elegidos
ORDER BY ocurrido_en DESC, evento_id DESC;
```

Aquí sale primero el 201 y después el 102. La diferencia entre «qué fila gana» y «en qué orden se presentan los ganadores» también importa al paginar: pon la paginación de la lista sobre el resultado ya reducido, no sobre una página arbitraria de eventos del historial. Limitar eventos antes de agrupar puede dejar pedidos afuera aunque sí tengan un estado vigente.

## row_number: el mismo contrato sirve para mirar hacia atrás

```sql
WITH enumerados AS (
    SELECT pedido_id, evento_id, estado, ocurrido_en,
           row_number() OVER (
               PARTITION BY pedido_id
               ORDER BY ocurrido_en DESC, evento_id DESC
           ) AS posicion
    FROM historia_demo
)
SELECT pedido_id, evento_id, estado, ocurrido_en
FROM enumerados
WHERE posicion = 1
ORDER BY pedido_id;
```

La ventana empieza a numerar por separado en cada pedido. La consulta exterior retiene la posición uno y ordena el resultado para quien lo consume. Es importante conservar las dos claves en el orden de la ventana: escribir `row_number()` no vuelve determinista un empate por sí solo. También importa que `posicion = 1` viva afuera de la consulta que calcula la ventana; el filtro de esa misma consulta opera antes de producir la numeración.

Cambiar la condición a `posicion <= 2` permite mostrar el estado anterior junto con el actual. En el ejercicio son 102 y 101 para el pedido 10, y 201 y 200 para el pedido 20. Si tu pantalla exige recuperar todos los eventos de la última fecha, eso ya es otra regla: `rank()` ordenado solo por fecha puede dejar varias filas con rango uno. En ese caso, añadir el identificador a la ventana eliminaría precisamente el empate que el producto quiere conservar. Escribe la política en el nombre de la consulta o en una prueba: «una fila por pedido» no es equivalente a «todos los cambios de la última fecha».

## Filtrar el historial antes o después cambia la pregunta

Un error sutil aparece al pedir únicamente pedidos entregados. Si añades `WHERE estado = 'entregado'` dentro del historial, seleccionas el último evento de entrega de cada pedido que alguna vez se entregó. En cambio, si filtras el estado después de obtener la fila vigente, respondes «¿qué pedidos están entregados ahora?». Imagina que el historial contiene una entrega revertida seguida por una nueva salida a reparto. La primera lectura lo incluye, la segunda no. No es una diferencia de sintaxis entre las dos técnicas: es el lugar donde aplicas el filtro.

Un corte temporal puede requerir el orden contrario. Para reconstruir el tablero a las 13:04, restringe primero los eventos a ese instante y solo después elige el último de cada pedido. Si seleccionas primero la fila vigente y luego descartas las que son posteriores al corte, pierdes pedidos que sí tenían una fila anterior válida. Distingue también la hora efectiva del evento y la hora de registro: «lo que sucedió antes de las 13:04» puede diferir de «lo que el sistema sabía a las 13:04» si un evento llega tarde. Un solo timestamp no permite reconstruir ambas vistas de forma fiable.

Si pueden existir pedidos sin eventos, ninguna de las dos consultas puede inventar una fila para ellos. Parte del catálogo de pedidos y haz un `LEFT JOIN` contra los elegidos si el tablero debe mostrarlos. No conviertas automáticamente la ausencia en «creado»: quizá el historial todavía no llegó o existe una inconsistencia que se debe exponer. Mantener un estado explícito para ese caso hace más fácil comprobar el tablero y detectar problemas de ingestión.

## Qué mirar en EXPLAIN sin convertir seis filas en un benchmark

Para el contrato del ejemplo, este B-tree coincide con la secuencia utilizada para escoger ganadores:

```sql
CREATE INDEX historia_demo_orden_idx
    ON historia_demo (
        pedido_id, ocurrido_en DESC, evento_id DESC
    );

ANALYZE historia_demo;
```

Un índice B-tree puede entregar filas ordenadas, evitando un ordenamiento separado si el planificador elige un recorrido apropiado. Aquí el orden combina una clave ascendente con dos descendentes. Invertir el recorrido de un índice completamente ascendente invierte sus columnas en conjunto; no convierte por sí solo una mezcla de direcciones en el orden solicitado. Si haces que la fecha sea opcional, fija explícitamente el significado de los nulos: para orden descendente, PostgreSQL pone los nulos primero por defecto. Si lo que quieres es ignorarlos al escoger, puedes excluirlos o especificar `NULLS LAST`, con un índice cuyo orden concuerde cuando sea necesario.

Ejecuta `EXPLAIN (ANALYZE, BUFFERS)` ante cada consulta en una base de prueba. Como punto de partida, busca `Unique` en la consulta con `DISTINCT ON` y `WindowAgg` en la que numera. Comprueba si hay un `Sort` en la entrada, si aparece un recorrido del índice y cuántas filas pasaron por los nodos inferiores. Si el índice entrega un historial ya ordenado, todavía puede ser necesario recorrer muchas entradas para producir pocos ganadores: que desaparezca el sort no significa que la consulta saltó directamente a un elemento por cada pedido. En una tabla de seis filas es razonable que el planificador prefiera leer toda la tabla y ordenar. Eso no invalida el diseño del índice.

Para evaluar una carga real, replica por una parte el número de pedidos y, por otra, cuántos eventos acumula cada pedido y qué tan desiguales son esos historiales. Prueba la consulta global y la misma consulta restringida al conjunto de pedidos que la pantalla realmente muestra. Revisa las filas estimadas frente a las observadas, el método de ordenamiento, y si el plan utilizó disco. Si la salida requiere el estado y el recorrido va al heap, considera un índice que incluya `estado` solo después de medir el costo: agregar carga útil agranda el índice, y un recorrido estrictamente por índice también depende de la visibilidad de las páginas. En un historial escrito continuamente no supongas que todas pueden evitarse.

Ejecutamos el conjunto de seis filas en PostgreSQL 19.0 mediante PGlite 0.6.3. Las variantes eligieron `102, 201`; al ordenar para la presentación, apareció `201, 102`. Tras crear el índice y ejecutar `ANALYZE`, los dos planes usaron `Seq Scan` y `Sort`: uno terminó en `Unique`, y el otro usó `WindowAgg`. El ejercicio no mide tiempos ni predice el plan de una instalación real. Antes de elegir para producción, compara consultas equivalentes sobre la misma distribución y con los mismos filtros. Un índice que acelera un tablero consultado cada segundo puede justificarse; el mismo índice quizá no compense para un informe poco frecuente en una tabla con muchas escrituras.

## Una decisión para cada forma del tablero

Si trabajas solo con PostgreSQL y necesitas exactamente un ganador por grupo, empezaría con `DISTINCT ON`: el criterio se lee junto a la agrupación y es fácil incluir una prueba que cubra fechas empatadas. Si necesitas las últimas N filas, conservar la posición o escribir una consulta que puedas trasladar a motores que soporten ventanas pero no esa extensión, empezaría por `row_number()`. Verifica igual la sintaxis concreta y el plan al cambiar de motor.

Si el tablero consulta solo unos pocos pedidos conocidos, evalúa un `LEFT JOIN LATERAL` que para cada pedido busque sus eventos con `ORDER BY ocurrido_en DESC, evento_id DESC LIMIT 1`. Con el índice anterior, ese patrón ofrece al planificador búsquedas acotadas por pedido en vez de reducir el historial completo. Para un listado que cubre casi todos los pedidos, repetir una búsqueda por grupo puede no convenir. Y si la pregunta domina la carga y el historial crece sin parar, quizá valga mantener por separado una proyección de «estado actual». Eso adelanta trabajo a la escritura y obliga a definir cómo reconstruirla, cómo encajar eventos fuera de orden y qué pasa si se escribe el historial pero falla la actualización de la proyección.

La comprobación final cabe en una revisión de cambios: prueba un empate exacto; prueba un evento registrado tarde con una fecha anterior; prueba el corte temporal; prueba el filtro de estado después de escoger; y decide si los pedidos sin historial aparecen. Si cualquiera de esas pruebas no tiene una respuesta acordada, cambiar `DISTINCT ON` por una ventana no solucionará el problema. Acordado el contrato, ambas consultas son legibles, y el plan puede decidirse con evidencia en lugar de un titular sobre cuál es siempre más rápida.

## Fuentes

- [PostgreSQL: SELECT y DISTINCT ON](https://www.postgresql.org/docs/current/sql-select.html)
- [PostgreSQL: funciones de ventana](https://www.postgresql.org/docs/current/functions-window.html)
- [PostgreSQL: índices y ordenación](https://www.postgresql.org/docs/current/indexes-ordering.html)
- [PostgreSQL: uso de EXPLAIN](https://www.postgresql.org/docs/current/using-explain.html)
- [PostgreSQL: recorridos solo por índice](https://www.postgresql.org/docs/current/indexes-index-only-scans.html)
