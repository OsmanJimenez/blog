En PostgreSQL, prueba **BRIN** si tu tabla crece por el final y las filas de fechas próximas suelen quedar en páginas próximas. El índice puede ser pequeño porque resume rangos de páginas, no porque encuentre directamente cada fila. Empieza por **B-tree** si necesitas búsquedas muy selectivas aunque las fechas estén dispersas, o si tu consulta principal combina orden y un límite pequeño. La decisión no depende solo de cuántas filas tiene la tabla: depende de cuántas páginas puede descartar el índice para la consulta que te importa.

En un laboratorio con 120.000 eventos sintéticos, el BRIN de fecha ocupó 24 KiB frente a 2.656 KiB del B-tree. Con inserción cronológica el plan usó BRIN; al dispersar las mismas fechas, con la misma consulta y un BRIN del mismo tamaño, eligió un recorrido secuencial. Son observaciones de un laboratorio en PGlite, no cifras de capacidad ni latencia para producción. Se verificó el plan elegido, los bloques de la tabla y el tamaño del índice. No se midieron escrituras concurrentes, tamaño en almacenamiento real ni latencia de una aplicación.

## Un índice que contesta «¿en qué páginas podría estar?»

Imagina un registro de eventos donde un escritor agrega lotes cronológicos. Si un rango de páginas contiene fechas desde el lunes a las 08:00 hasta las 10:00, consultar el miércoles permite descartar el rango completo. Si se buscan eventos del lunes a las 09:15, ese mismo rango es candidato: PostgreSQL tiene que visitar sus páginas y volver a evaluar la condición para cada fila que encuentre. La clase de operadores minmax de BRIN para este caso guarda mínimos y máximos por rango de páginas. El índice no afirma que una fecha intermedia exista, solo que no puede excluirla.

Esa distinción separa el tamaño del índice del costo de la consulta. Con un archivo cronológico, incluso un resumen relativamente grueso puede descartar casi toda la tabla. Con fechas dispersas, los mínimos y máximos de cada rango se abren tanto que muchos parecen candidatos. En el límite, si cada rango contiene alguna fecha muy antigua y otra reciente, una búsqueda de dos horas puede coincidir con casi todos los resúmenes aunque solo devuelva unas cuantas filas. El índice sigue siendo pequeño, pero el filtro deja de ser útil para esa consulta.

B-tree organiza las claves por su valor y puede recorrer el intervalo de claves relevante. No requiere que el orden de fechas se parezca al orden físico. Eso no significa que acceder a las filas sea gratuito: si cada coincidencia vive en una página distinta y la consulta necesita columnas que no contiene el índice, el motor todavía debe visitar esas páginas. En el laboratorio se eligió deliberadamente contar una columna que no está en el índice, para que la comparación incluyera ese acceso.

## Laboratorio: fechas idénticas, distribución diferente

Se ejecutó con PostgreSQL 19.0 en PGlite 0.6.3 y Node.js 24.24.0. Puedes usar el mismo SQL en una base desechable con PostgreSQL. Se usa una fecha sin zona para fijar el ejercicio; eso no es una recomendación de modelo temporal. En un sistema que recibe instantes de varios husos, define la semántica de la columna y del intervalo antes de comparar índices.

Crea primero la tabla ordenada. El campo de relleno hace que el motor necesite más páginas que con una tabla de una sola columna:

~~~sql
CREATE TABLE events (
  ts timestamp NOT NULL,
  payload text
);

INSERT INTO events
SELECT timestamp '2025-01-01' + i * interval '1 minute',
       repeat('x', 100)
FROM generate_series(0, 119999) AS g(i)
ORDER BY i;

ANALYZE events;

CREATE INDEX ev_ts ON events USING brin (ts)
WITH (pages_per_range = 32);
~~~

Con un índice a la vez, registra el tamaño, la correlación estimada y el plan. `count(payload)` devuelve 120 para esta muestra: todos los eventos del intervalo tienen relleno no nulo. La salida principal de `EXPLAIN` muestra una fila para el agregado y 120 en el nodo que entrega las coincidencias.

~~~sql
SELECT pg_relation_size('ev_ts') AS bytes, correlation
FROM pg_stats
WHERE tablename = 'events' AND attname = 'ts';

EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, TIMING OFF)
SELECT count(payload)
FROM events
WHERE ts >= timestamp '2025-02-01'
  AND ts < timestamp '2025-02-01 02:00';
~~~

Para el segundo plan ejecuta `DROP INDEX ev_ts; CREATE INDEX ev_ts ON events USING btree (ts);` y repite ambas consultas. Para el escenario desordenado recrea la tabla desde cero con el mismo bloque y cambia solo `ORDER BY i` por `ORDER BY (i * 15487::bigint) % 120001`. Vuelve a medir cada índice por separado. No usamos `enable_seqscan = off`: dejar que el planificador elija es parte de la prueba. Al tener los dos índices a la vez contestarías una pregunta distinta, la de qué plan ofrece el sistema cuando ambos están presentes.

| Inserción | Único índice de fecha | Plan elegido para el intervalo | Bloques candidatos de tabla o descarte |
| --- | --- | --- | --- |
| Cronológica | BRIN, 24 KiB | Bitmap Heap Scan | 32 bloques marcados como `lossy`; 1.736 filas descartadas al verificar |
| Cronológica | B-tree, 2.656 KiB | Index Scan | 120 coincidencias entregadas por el escaneo |
| Dispersa | BRIN, 24 KiB | Seq Scan | 119.880 filas no coincidieron con el filtro |
| Dispersa | B-tree, 2.656 KiB | Bitmap Heap Scan | 120 bloques exactos para 120 coincidencias |

El caso desordenado tiene correlación estimada de aproximadamente 0,007 en esa ejecución; el ordenado dio 1. No interpretes ese número como un requisito de selección del plan ni un umbral portable. `ANALYZE` muestrea y una correlación global puede ocultar que enero quedó ordenado y febrero recibió un reproceso mezclado. Lo directamente observado es que el plan cambió al alterar la distribución, aun cuando no cambiaron el número de filas, la consulta o el tamaño de BRIN.

Para leer el resultado, toma **`Heap Blocks: lossy`** como páginas a revisar, no coincidencias, y **`Rows Removed by Index Recheck`** como trabajo de filtrado posterior. En cambio, **`Rows Removed by Filter`** en el escaneo secuencial describe lo que descartó al recorrer la tabla; no lo atribuyas al BRIN que no usó. Tampoco compares la cifra de `actual rows` del nodo BRIN con el total de eventos de negocio. El conteo de bloques y los nodos que acceden a la tabla describen mejor el mecanismo. La [guía de EXPLAIN ANALYZE y BUFFERS](/posts/postgresql-explain-analyze-buffers/) explica cómo leer los accesos sin tratar todos los hits como lecturas de almacenamiento.

## La distribución que tendrás, no la que trae el CSV inicial

En sistemas de monitoreo es importante distinguir dos relojes. `received_at` lo asigna el receptor al insertar; `occurred_at` lo asigna el dispositivo cuando sucede el hecho. La primera fecha suele crecer con la llegada, si ese es el flujo de escritura. La segunda puede llegar atrasada o en ráfagas, por ejemplo cuando un dispositivo recupera conectividad. Si una alerta consulta por fecha del evento, tener un BRIN eficaz para fecha de recepción no rescata esa alerta: está indexada la columna equivocada. Conviene formular primero qué significa «últimas dos horas» en cada consulta y observar qué hacen los rangos reales con ese campo.

La carga inicial también puede engañar. Un CSV ordenado entra con correlación alta; las importaciones históricas y correcciones posteriores pueden ocupar páginas recientes con fechas antiguas. Eso no obliga a rechazar BRIN en toda la tabla. Prueba intervalos activos y antiguos, ventanas de distinta amplitud y un intervalo que atraviese una carga tardía. Si solo la parte reciente tiene buena localidad, usa esa evidencia al decidir si vale la pena separar datos por períodos, conservar otro índice para consultas puntuales o tolerar que las consultas grandes hagan un recorrido secuencial. Particionar aporta su propio costo de esquema y mantenimiento; no es una reparación automática del desorden dentro de cada partición.

## Cómo ajustar el tamaño del rango sin perseguir una cifra mágica

El parámetro `pages_per_range` cuenta páginas del almacenamiento, no filas ni minutos. Un rango más pequeño produce más entradas de resumen y acota los falsos candidatos; uno más grande reduce entradas, pero cualquier coincidencia obliga a comprobar un tramo más amplio. La misma configuración cubre distintas cantidades de eventos si cambia el ancho de fila. En un entorno aislado prueba 16, 32 y 128 como puntos de partida, no como recomendación universal: en el laboratorio solo se ejecutó la variante de 32. Para cada variante registra tamaño y bloques del plan en tu ventana habitual y en la peor ventana plausible. Si bajas el valor y aún casi todas las páginas parecen candidatas, probablemente el cuello es la dispersión, no el tamaño del resumen.

Vigila también los rangos nuevos no resumidos. La [documentación de BRIN](https://www.postgresql.org/docs/19/brin.html) describe la participación de VACUUM, la opción `autosummarize` y la función `brin_summarize_new_values`. Avanzar la frontera de resumen ayuda a mantener la capacidad de descartar páginas recién agregadas; no convierte fechas mezcladas en contiguas. Si una consulta reciente se degrada después de una importación, verifica la forma de escritura y los planes antes de multiplicar índices o forzar un escaneo.

Si el endpoint principal es `ORDER BY ts DESC LIMIT 20`, empieza por B-tree: puede entregar claves en orden y detenerse tras obtener las filas requeridas. El plan BRIN típico con mapa de páginas no entrega las filas en orden de fecha. Si el caso dominante es un agregado de varios días sin ordenar en una tabla muy grande y estable físicamente, mide si BRIN descarta páginas suficientes, y compáralo también contra el escaneo secuencial. Con una ventana que cubre casi toda la tabla puede ser mejor leerla secuencialmente, independientemente de que haya un índice.

La decisión de mantener ambos índices merece dos consultas justificadas y dos métricas: lecturas representativas y costo de escribir y mantener cada estructura. Haz la comparación en una copia controlada con el patrón de escritura realista, comprueba que las consultas devuelven lo mismo y repite con caché y parámetros comparables. Aprobar BRIN porque ocupa 24 KiB en un ejemplo es tan incompleto como descartarlo porque una consulta estrecha hizo rechecks. Apruébalo cuando el plan de tu carga descarta páginas de forma consistente, el costo total cabe en tu presupuesto y la localidad no depende de que nadie vuelva a importar datos atrasados.
