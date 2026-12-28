El plan de una consulta sobre un catálogo dice `Index Only Scan`, pero más abajo aparece `Heap Fetches: 60` para treinta filas devueltas. El nombre del nodo sugiere que PostgreSQL no necesita visitar la tabla; el contador demuestra que, en esa ejecución, sí la consultó. No es una contradicción: el índice contiene los valores solicitados, pero la base de datos todavía puede necesitar comprobar qué versión de una fila resulta visible para la transacción.

Esa distinción cambia la manera de diseñar un índice de cobertura. Añadir columnas mediante `INCLUDE` hace posible recuperar sus valores desde el índice, pero no activa automáticamente la condición que evita las visitas al almacenamiento principal de la tabla. Y ejecutar `VACUUM` una vez no garantiza que esa condición se mantenga mientras otros procesos modifican las filas.

Esta guía reproduce cuatro planes sobre los mismos datos sintéticos: antes y después de vacuum y después de una actualización. Se ejecutaron con PostgreSQL 19.0 embebido en PGlite 0.6.4, compilado a WebAssembly, en Node.js 24.24.0. El laboratorio verifica el mecanismo de visibilidad y no constituye una comparación de rendimiento de servidores PostgreSQL.

## Las dos condiciones para evitar el acceso a la tabla

Un índice B-tree de PostgreSQL organiza entradas con sus claves y referencias a versiones físicas de filas. El índice es una estructura separada del almacenamiento de la tabla, al que la documentación llama heap. Una búsqueda convencional puede usar el índice para localizar las referencias y después visitar el heap para obtener otros campos o comprobar qué versión de la fila debe ver la transacción.

La primera condición de un index-only scan es que el método de acceso pueda devolver los valores requeridos y que las columnas de la consulta estén disponibles en el índice. B-tree admite esa recuperación; otros métodos tienen contratos distintos. No se puede deducir de que exista un índice sobre una columna que cualquier consulta de la tabla resulte cubierta.

La segunda condición es independiente de la primera. PostgreSQL utiliza control de concurrencia multiversión, MVCC: una consulta puede necesitar verificar la visibilidad de una versión física de una fila respecto a su instantánea de transacción. La entrada del índice no contiene por sí sola toda la información necesaria para resolver ese control.

Para evitar revisar individualmente la visibilidad en el heap, el motor utiliza un mapa de visibilidad por tabla. Un bit indica, a nivel de página, que todas las tuplas de la página son visibles para las transacciones pertinentes. Cuando la condición se cumple, un index-only scan puede proporcionar el resultado sin ir a esa página del heap para hacer una consulta de visibilidad. El mapa es mucho más pequeño que el conjunto de páginas de la tabla, de modo que puede resultar particularmente valioso en tablas grandes.

Esta segunda condición tampoco se expresa mediante una restricción de negocio como `WHERE active = true`. Una fila puede llevar años activa y, aun así, compartir una página con otra fila modificada hace poco. La visibilidad física y las condiciones lógicas de una consulta son cosas diferentes.

## Diseñar un índice de cobertura para una consulta concreta

Supongamos que un servicio presenta los identificadores y precios de los primeros artículos de una categoría, en orden de identificador.

```sql
SELECT id, price
FROM goods
WHERE category = 42
ORDER BY id
LIMIT 30;
```

Un índice sobre la categoría ayuda a localizar los candidatos, pero no necesariamente satisface el orden y el acceso a todos los campos proyectados. Un índice B-tree compuesto sobre `(category, id)` puede encontrar el rango de esa categoría y recorrerlo en el orden solicitado. Agregar el precio como columna incluida permite recuperar también ese dato desde el índice.

```sql
CREATE INDEX goods_category_cover
ON goods(category, id)
INCLUDE(price);
```

En este diseño, `category` e `id` son claves del índice. El precio es una columna de carga útil: está presente en las entradas, pero no se utiliza de la misma manera que una clave para dirigir las búsquedas del árbol. Si posteriormente aparece una necesidad importante de filtrar por precio, habrá que revisar esa decisión. Un índice con el orden de claves anterior no se convierte automáticamente en un índice eficiente para encontrar todos los artículos más baratos sin especificar la categoría.

La consulta proyecta únicamente las columnas cubiertas. Si se cambia a `SELECT *` o se agrega un campo de descripción que no pertenece al índice, puede quedar fuera de su cobertura. Eso no justifica incluir todos los campos de una tabla: una columna de texto muy grande aumenta el volumen del índice y puede superar los límites permitidos de tamaño de entrada. Para un catálogo con una ficha de detalle extensa, separar la consulta de lista de la consulta de detalle puede ser la decisión correcta.

La estructura del índice también cambia los costes de escritura. Si el precio se actualiza continuamente, almacenarlo dentro del índice de cobertura obliga a mantener esas entradas. No se trata simplemente de sumar una aceleración de lectura gratuita. Conviene revisar la frecuencia de actualizaciones y qué consultas representan una parte significativa del trabajo de la aplicación.

## Laboratorio: el mismo nodo con cuatro contadores diferentes

Para observar las diferencias de manera reproducible, creamos una base efímera con veinte mil registros. Los datos son enteramente sintéticos. Los identificadores son sucesivos, las categorías y precios se generan mediante restos de una división entera y la nota inicial es una cadena constante.

```sql
CREATE TABLE goods (
  id integer PRIMARY KEY,
  category integer NOT NULL,
  price integer NOT NULL,
  note text NOT NULL DEFAULT ''
);

INSERT INTO goods(id, category, price, note)
SELECT n, n % 100, n % 1000, 'x'
FROM generate_series(1, 20000) n;

CREATE INDEX goods_category_cover
ON goods(category, id) INCLUDE(price);

ANALYZE goods;
SET enable_seqscan = off;
SET enable_bitmapscan = off;
```

Las dos opciones del planificador se cambiaron en este laboratorio para aislar el mecanismo estudiado y desalentar los otros recorridos. No son parámetros que deban aplicarse globalmente en producción para obligar a usar el índice. La consulta real debe evaluarse con las opciones normales, bajo los datos y estadísticas representativos.

Cada observación utiliza la misma consulta y los mismos atributos de plan:

```sql
EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
SELECT id, price
FROM goods
WHERE category = 42
ORDER BY id
LIMIT 30;
```

La primera observación se realizó directamente después del análisis de estadísticas. Después se ejecutó `VACUUM (ANALYZE) goods` y se volvió a observar. La tercera medición se tomó tras cambiar únicamente una columna que no formaba parte del índice:

```sql
UPDATE goods
SET note = 'updated'
WHERE category = 42 AND id <= 3042;
```

Finalmente se ejecutó otro vacuum y se repitió la consulta.

| Momento del laboratorio | Nodo observado | Filas del nodo | Heap Fetches |
|---|---|---:|---:|
| Después del INSERT y ANALYZE | Index Only Scan | 30 | 16 |
| Después de VACUUM (ANALYZE) | Index Only Scan | 30 | 0 |
| Después de actualizar note | Index Only Scan | 30 | 60 |
| Después del segundo VACUUM | Index Only Scan | 30 | 0 |

Son los valores observados en esa ejecución, no cifras universales. El número inicial depende de la forma en que quedaron distribuidas y marcadas las páginas. Tras la actualización se observaron más visitas que filas devueltas; no debe interpretarse el contador como filas de respuesta, ya que el recorrido puede necesitar examinar referencias candidatas o versiones de tuplas para resolver la visibilidad. Las cuatro observaciones conservaban el nodo index-only y devolvían treinta filas. Eso basta para demostrar la diferencia entre el tipo de plan y la capacidad efectiva de evitar visitas al heap.

Un lector puede reproducir el experimento en una base PostgreSQL dedicada o con PGlite en un proyecto temporal. Para esta segunda ruta, la secuencia de JavaScript es mínima:

```js
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
try {
  // Ejecuta primero la creación y carga del laboratorio.
  // Usa db.exec para las instrucciones SQL de preparación.
  const sql = `
    EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
    SELECT id, price
    FROM goods
    WHERE category = 42
    ORDER BY id LIMIT 30
  `;

  const { rows } = await db.query(sql);
  console.log(rows[0]['QUERY PLAN'][0].Plan);
} finally {
  await db.close();
}
```

La base embebida permite verificar la semántica del motor sin configurar un servicio remoto. No reproduce el almacenamiento, procesos de autovacuum, concurrencia ni caché de un servidor multiusuario. Comparar tiempos entre la ejecución WebAssembly y un servidor nativo sería una pregunta diferente que este experimento no responde.

## Por qué actualizar una columna ajena al índice cambia el resultado

Puede sorprender que actualizáramos `note` y no `price`. Desde el punto de vista del conjunto de campos de la consulta, el resultado parece idéntico. El trabajo físico del almacenamiento no lo es. PostgreSQL crea nuevas versiones de filas al actualizar datos y mantiene las reglas de visibilidad. Una modificación de una página puede invalidar su marca de visibilidad hasta que un vacuum pueda volver a establecer la condición necesaria.

Esto sucede incluso cuando ciertas actualizaciones pueden utilizar HOT, una optimización que evita escribir nuevas entradas de índice en situaciones específicas. No hay que confundir «la actualización permite ahorrar trabajo del índice» con «la página se mantiene como completamente visible». Las decisiones de mantenimiento del índice y las decisiones de visibilidad son mecanismos relacionados pero distintos.

Un vacuum normalmente elimina o identifica versiones que ya no se necesitan, y mantiene el mapa de visibilidad. Sin embargo, una transacción antigua puede seguir necesitando ver determinada versión. Dependiendo del estado de las filas y de las instantáneas activas, puede no ser posible marcar inmediatamente todas las páginas modificadas. Por eso la secuencia del laboratorio, con una sola base embebida y sin otras sesiones concurrentes, no debe trasladarse literalmente a la operación de un sistema en producción.

Cuando se detecta un número elevado de heap fetches, la siguiente pregunta no debería ser «¿cómo fuerzo un vacuum ahora?». Primero hay que entender qué tablas reciben modificaciones, qué proporción de páginas puede ser visible y si existen transacciones largas u otras condiciones que limitan el mantenimiento.

## Diagnóstico: distinguir capacidad, selección y efectividad

Un análisis reproducible separa tres evidencias:

1. **Capacidad de cobertura.** Revisa las columnas requeridas por la consulta, las claves y las columnas incluidas. Verifica que el método del índice puede devolver esos datos.
2. **Decisión del planificador.** Ejecuta `EXPLAIN` con parámetros reales y configuración normal para conocer qué plan fue elegido. Las estadísticas y los costes estimados pueden hacer preferible otro recorrido incluso existiendo un índice compatible.
3. **Efectividad durante la ejecución.** Observa `EXPLAIN (ANALYZE, BUFFERS)` en un contexto controlado. Si el nodo es index-only, revisa `Heap Fetches`, filas reales del nodo y buffers. El contador por sí solo no dice cuánto tardó una consulta ni qué coste correspondió a cada nivel de almacenamiento.

La guía de [EXPLAIN ANALYZE y BUFFERS](/posts/postgresql-explain-analyze-buffers/) desarrolla la lectura de mediciones reales. Recuerda que `EXPLAIN ANALYZE` ejecuta la sentencia: esto es especialmente importante en operaciones de modificación. Para este diagnóstico la consulta del laboratorio es un SELECT sobre datos no sensibles; no se recomienda ejecutar explicaciones de escrituras reales a ciegas.

En una base autorizada para análisis, PostgreSQL expone estadísticas de tablas como `pg_stat_user_tables`. Los campos de filas vivas o muertas estimadas y las fechas de vacuum orientan una investigación, aunque no reemplazan una observación del plan. Un indicador orientativo de visibilidad es la relación entre `relallvisible` y `relpages` en `pg_class`; son estimaciones del catálogo, no un contador exacto de las páginas visitadas por una consulta específica.

Para analizar el mapa con herramientas más detalladas existe la extensión oficial `pg_visibility`, que expone funciones sobre bits de visibilidad. No debe instalarse una extensión ni cambiarse la configuración de mantenimiento de un servidor sin seguir su proceso autorizado. Utiliza primero los indicadores disponibles.

## Elegir una alternativa si el beneficio no se sostiene

Una tabla de eventos inmutables o históricos consultados repetidamente suele ser una candidata interesante para el índice de cobertura: los datos cambian poco después de insertarse y pueden llegar a tener una gran proporción de páginas marcadas como visibles. Sigue siendo necesario analizar las consultas dominantes y las estadísticas del conjunto real.

En un catálogo con precios y disponibilidad actualizados cada pocos segundos, incorporar numerosos campos a un índice puede producir una estructura costosa mientras las visitas al heap continúan siendo frecuentes. En ese escenario, un índice más pequeño que localice y ordene las filas puede resultar una alternativa más equilibrada, aunque el recorrido ordinario tenga que obtener información de la tabla.

Para comparar ambos diseños, prepara una réplica o entorno de pruebas con una distribución similar, alterna las mismas consultas y operaciones de actualización, registra planes, buffers, latencia y tamaño de índices. No basta con medir solo un SELECT en una tabla recién aspirada y vacía de transacciones activas. Esa prueba favorecería un caso ideal que quizá no existe durante el horario normal del producto.

Evita también confundir el índice de cobertura con los índices parciales o los de expresiones. Un índice parcial limita qué filas tienen entradas mediante una condición; un índice de expresión almacena el resultado de una expresión; un índice con columnas incluidas amplía los valores disponibles en las entradas. Pueden combinarse, pero resuelven preguntas diferentes. La comparación sobre [índices parciales y planes genéricos](/posts/postgresql-indice-parcial-plan-generico/) muestra por qué una condición lógica del plan puede impedir el uso de una estructura que, sobre el papel, parecía adecuada.

Si una consulta se beneficia realmente del diseño, deberías poder explicar qué campos están cubiertos, cuándo espera encontrar páginas visibles y qué coste de mantenimiento acepta el sistema. Solo entonces `Index Only Scan` deja de ser una etiqueta atractiva en el resultado de EXPLAIN y se convierte en una estrategia de lectura que puede evaluarse con evidencia.
