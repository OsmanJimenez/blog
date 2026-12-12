Si dos planes devuelven veinte filas pero uno lee cientos de páginas y el otro solo unas cuantas, la diferencia real no está en el `LIMIT`: está en **dónde puede parar el plan**. `EXPLAIN (ANALYZE, BUFFERS)` muestra cuántas filas emitió cada nodo, qué trabajo descartó y cuántos accesos a bloques contabilizó. Empieza por esos datos antes de decidir que necesitas más RAM o que todo `Seq Scan` es un problema.

En el caso reproducido aquí, una lista de trabajos filtrada por espacio de trabajo pasó de recorrer la tabla y ordenar candidatos a usar un índice que ya entregaba las primeras veinte filas en orden. El contador de accesos a bloques compartidos en el nodo raíz pasó de **736 a 18** en este ensayo local, y una aserción verificó que eran las mismas veinte filas en el mismo orden. **No es un benchmark de disco ni de producción:** se ejecutó en PGlite 0.6.3 (motor PostgreSQL 19.0 compilado a WebAssembly), sobre datos construidos para aislar el efecto. El ejemplo de SQL es reproducible también en un PostgreSQL de desarrollo; los números pueden variar.

## Genera datos que aíslen el cambio

Usa una base desechable. Este caso tiene cien espacios con distribución uniforme y agrupa deliberadamente la fecha para que el orden por identificador sea explícito. Los datos de una aplicación real podrían concentrarse en un cliente, tener huecos y cambiar tanto que los planes esperados no se sostengan.

```sql
CREATE TABLE jobs (
  id bigint PRIMARY KEY,
  workspace_id integer NOT NULL,
  created_at timestamptz NOT NULL,
  status text NOT NULL
);

INSERT INTO jobs
SELECT g, g % 100, timestamptz '2026-01-01T00:00:00Z'
  + (g / 100) * interval '1 minute', 'done'
FROM generate_series(1, 100000) AS g;

ANALYZE jobs;

EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)
SELECT id, created_at, status
FROM jobs
WHERE workspace_id = 7
ORDER BY created_at DESC, id DESC
LIMIT 20;
```

Sin índice sobre `workspace_id`, el plan observado tiene un `Seq Scan` que examina la tabla. Solo 1.000 filas pasan el filtro; 99.000 quedan fuera. Un `Sort` con estrategia `top-N heapsort` conserva los mejores candidatos, evitando un ordenamiento completo, pero **debe ver todos los candidatos**: el último trabajo leído podría ser el más reciente. El `LIMIT` recorta la salida, no esa exploración. El plan inicial no es absurdo: sin otra forma de localizar esas filas, el recorrido secuencial hace su trabajo.

```sql
CREATE INDEX jobs_workspace_recency
  ON jobs (workspace_id, created_at DESC, id DESC);
ANALYZE jobs;
```

Ejecuta otra vez la consulta y el mismo `EXPLAIN`. Con igualdad en la primera columna del índice, la primera parte delimita el tramo de un espacio concreto. Las siguientes claves satisfacen el orden solicitado. El `Index Scan` se detiene cuando `Limit` tiene veinte filas y desaparece el `Sort`. No es un `Index Only Scan` en esta prueba: se proyecta `status`, que no está en el índice. El motor busca las filas de tabla que necesita. Estos fueron los resultados observados:

| Dato del plan | Sin índice compuesto | Con índice compuesto |
| --- | --- | --- |
| Nodo debajo de `Limit` | `Sort` | `Index Scan` |
| Filas emitidas por el escaneo | 1.000 | 20, por terminación anticipada |
| Descartadas por el filtro del escaneo | 99.000 | No aparece ese filtro en el escaneo |
| `Buffers: shared hit` en la raíz | 736 | 18 |
| Resultado comparado por el test | Mismas 20 filas | Mismas 20 filas, mismo orden |

La comparación de resultados se hizo sobre el arreglo ordenado de valores, no solo contando filas. Para repetirla, guarda el `SELECT` antes de crear el índice y ejecútalo de nuevo después. Compara las filas en el orden devuelto a través del cliente; si solo compruebas un conjunto o ese total, un cambio en el criterio de desempate podría quedar oculto.

## Lee los números sin confundirlos con latencia

**`cost` no está en milisegundos.** Es la estimación interna del planificador. La primera cifra estima trabajo antes de poder devolver filas; la segunda, trabajo para completar el nodo según la estimación. Un plan con `Limit` puede consumir solo parte del nodo inferior. En este ejemplo el escaneo indexado parecía capaz de devolver más de mil filas si se agotaba, pero realmente entregó veinte: esa diferencia es esperable por el corte temprano, no una prueba de estadísticas malas.

**`actual rows` se interpreta con `loops`.** En un nodo ejecutado una vez, léelo directamente. En un lado interno de un `Nested Loop`, mira cuántas veces se repitió y cuántas filas por vuelta emitió en promedio; una operación pequeña repetida miles de veces puede dominar el trabajo. Compara estimado y real en el nodo donde sospechas una diferencia de selectividad. No diagnostiques una estimación desalineada antes de descartar cortes por `LIMIT`, `EXISTS` u otro consumidor que deja de pedir filas.

**`shared hit` no significa una lectura física.** Cuenta accesos que encontraron el bloque en los buffers compartidos de PostgreSQL. `shared read` indica bloques que PostgreSQL tuvo que llevar a esos buffers; el sistema operativo aún podría entregarlos desde su caché. Un servidor «caliente» puede seguir haciendo trabajo excesivo: localizar, copiar o procesar páginas tiene costo aunque no haya una sola espera física de disco. Y los contadores no son bloques únicos: un mismo bloque puede tocarse más de una vez.

**Los padres incluyen lo que hicieron sus hijos.** Si el `Limit`, el `Sort` y el `Seq Scan` muestran los mismos 736 hits, no son 2.208. Mira el nodo raíz para el total de la ejecución y usa el subárbol para localizar dónde aparece el trabajo. Separa los contadores de planificación si el plan los imprime. Si ves `temp read/written`, investiga operaciones que usaron archivos temporales, como ordenamientos o hashes: comprueba primero qué nodo y qué volumen intervienen antes de aumentar memoria para todas las sesiones.

**`TIMING OFF` conserva filas y duración total de la sentencia, pero evita cronometrar cada nodo.** Sirve cuando lo que quieres comparar es trabajo lógico. Si vas a medir latencia del producto, incorpora red, serialización, concurrencia, estado de caché y rendimiento desde el cliente. No uses los milisegundos de este laboratorio para predecir el SLA del endpoint.

## Cuándo no desplegar este índice

Si casi todas las peticiones devuelven la tabla completa, las lecturas aleatorias del acceso por índice podrían ir peor que un recorrido secuencial. Si muchas rutas buscan solo por fecha entre todos los espacios, la primera clave de este índice no es la alineación natural con esa consulta. Si el problema es una unión con cardinalidad muy mal estimada, primero revisa estadísticas, distribución de parámetros, tipos y correlación de columnas; un índice no corrige por sí solo el modelo de cardinalidad. Un plan extraído con un literal tampoco representa siempre cómo la aplicación usa su consulta preparada.

Una cobertura con `INCLUDE (status)` podría evitar consultas a la tabla para algunas lecturas cuando la visibilidad lo permite, pero aumenta lo que debes mantener y escribir. No se probó aquí. Tampoco es gratis el índice básico: ocupa espacio, introduce trabajo al insertar y puede modificar el costo de otras operaciones. Decide qué consulta justifica pagarlo; no conviertas todas las columnas del filtro y la proyección en una sola regla automática.

Para verificar en un entorno representativo, captura el plan anterior, el nuevo y casos de espacios pequeños y grandes. Usa la misma consulta, mismos parámetros y volumen comparable; conserva una muestra de resultados para detectar una pérdida de equivalencia. Observa ambos estados de caché sin intervenir la caché de producción para fabricarlos. Si deseas comparar la experiencia real, mide la ruta de API por separado; la guía de [trazas para un HTTP 500](/posts/rastrear-http-500-opentelemetry-traceparent/) muestra cómo separar capas en lugar de cargarle al motor todo el tiempo de una operación.

`ANALYZE` dentro de `EXPLAIN` **ejecuta** la sentencia. Para examinar escrituras, usa una copia desechable: incluso una transacción revertida no convierte en inocuos todos los posibles efectos de funciones o secuencias. El diagnóstico más útil termina con una explicación precisa: cuál nodo dejó de hacer trabajo, qué evidencia lo mostró y qué comportamiento no cambió.

## Del plan al caso de una lista paginada

La primera página representa solo una parte de la carga. Si la API ofrece páginas avanzadas con `OFFSET`, el mismo índice puede encontrar las filas en orden y, aun así, tener que recorrer y descartar cientos o miles antes de entregar la siguiente página. No llames a eso un fallo del índice. Mira cuántas filas consume el escaneo con un desplazamiento real y decide si es razonable permitir un salto arbitrario. Si la interfaz está pensada para avanzar a partir de «último valor que ya vi», una consulta por cursor puede expresar un rango que sigue el orden del índice:

```sql
SELECT id, created_at, status
FROM jobs
WHERE workspace_id = $1
  AND (created_at, id) < ($2::timestamptz, $3::bigint)
ORDER BY created_at DESC, id DESC
LIMIT 20;
```

Esta variante no formó parte del ensayo anterior. Para ponerla a prueba, usa exactamente las dos claves del último trabajo de la página anterior, no la fecha sola. Si varios trabajos comparten timestamp, la primera clave por sí sola puede saltar filas; con orden ascendente tendrías que invertir la comparación. Ejecuta dos páginas sobre datos estáticos, concaténalas y compara con las primeras cuarenta filas del orden entero. Luego prueba inserciones y actualizaciones entre páginas antes de decidir qué consistencia prometes: un cursor de orden no equivale a una instantánea congelada de la tabla.

### Cuando la consulta es rápida localmente pero la API sigue lenta

Cronometra separadamente adquisición de conexión, ejecución y consumo de filas. Un p95 alto en la capa HTTP con un plan estable puede venir de esperar una conexión, de transportar columnas innecesarias o de un salto de red, nada de lo cual se deduce de `shared hit`. Si la base es el cuello, registra también variante de parámetros, concurrencia y plan. Asegúrate de que los dos resultados provengan de la misma configuración: comparar el primer plan después de reconstruir datos con el segundo en un caché que ya calentaste mezcla causas. Si la única evidencia es tiempo de reloj, repite con orden alternado; si el árbol y los bloques cambian de forma coherente, tienes evidencia adicional de que la mejora se debe al trabajo evitado.

Documentación: [lectura de planes](https://www.postgresql.org/docs/18/using-explain.html), [opciones SQL de EXPLAIN](https://www.postgresql.org/docs/18/sql-explain.html) e [índices multicolumna](https://www.postgresql.org/docs/18/indexes-multicolumn.html).
