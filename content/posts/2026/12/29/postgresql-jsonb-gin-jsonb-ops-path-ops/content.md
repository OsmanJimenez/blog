Una aplicación guarda documentos de catálogo en PostgreSQL como `jsonb`. Los registros tienen un conjunto variable de propiedades: estado, etiquetas, metadatos y datos de cada categoría. Se añade un índice GIN porque las búsquedas empiezan a tardar. Una consulta de contención se beneficia del índice; una segunda, aparentemente similar, no lo usa.

El primer punto de diagnóstico no es aumentar memoria ni reconstruir el índice. Hay que mirar **el operador que utiliza la consulta y la expresión sobre la que está aplicado**. Un índice GIN para `jsonb` no acelera cualquier acceso a un documento. Al elegir `jsonb_ops` o `jsonb_path_ops`, se decide qué claves registra el índice y qué clases de predicados puede resolver.

En esta guía diseñamos una comparación reproducible con datos inventados y consultas de tres tipos: presencia de claves, contención de valores y búsqueda dentro de un array. No proponemos un índice universal; queremos determinar qué decisión conserva la semántica del filtro y reduce el trabajo de la base de datos.

## Un GIN es un índice de componentes, no del resultado de cualquier expresión

Un B-tree convencional organiza valores de manera que ciertas búsquedas de igualdad, orden y rango puedan localizar entradas. GIN, por su parte, está concebido para valores que contienen múltiples componentes. Un documento `jsonb` puede contribuir con varias entradas al índice.

La clase de operadores define cómo se relacionan los valores indexados con los predicados de búsqueda. La documentación de [GIN](https://www.postgresql.org/docs/19/gin.html) enumera las operaciones soportadas por ambas clases para `jsonb`:

| Operador | Propósito general | jsonb_ops | jsonb_path_ops |
| --- | --- | --- | --- |
| `@>` | Contención de otro valor JSONB | Sí | Sí |
| `?` | Existencia de clave o elemento de texto del nivel superior | Sí | No |
| `?|` | Existencia de cualquiera de varias claves o elementos | Sí | No |
| `?&` | Existencia de todos los especificados | Sí | No |
| `@?` | Evaluar si una expresión JSONPath encuentra algún resultado | Sí, cuando extrae cláusulas indexables | Sí, cuando extrae cláusulas indexables |
| `@@` | Evaluación de un predicado JSONPath | Sí, cuando extrae cláusulas indexables | Sí, cuando extrae cláusulas indexables |

Que un operador figure en la tabla no garantiza que el plan siempre elija ese índice. La selectividad, el volumen de datos, las estadísticas y la forma concreta de una ruta influyen en la elección. Tampoco todos los patrones JSONPath pueden aprovechar las mismas cláusulas de acceso.

La clase `jsonb_ops` es la predeterminada. Para un documento con una propiedad anidada, registra elementos de las claves y valores que aparecen en él. Cuando una consulta exige varios componentes, se combinan las búsquedas necesarias y se revisan las coincidencias reales. Esto aporta flexibilidad cuando hay distintos tipos de predicados sobre el documento completo.

`jsonb_path_ops` crea entradas más específicas a partir de valores y el camino de claves que conduce a ellos. Esa representación suele ocupar menos espacio y puede buscar con más precisión en consultas de contención, especialmente cuando determinadas claves aparecen repetidamente. La contrapartida es perder el soporte para los operadores directos de existencia. Tampoco se generan entradas útiles para algunas estructuras que carecen de valores, como determinados objetos vacíos; son casos que requieren especial atención.

No se trata de una versión «optimizada» de la misma funcionalidad. Es una clase distinta, cuya ventaja depende de los filtros que forman parte del contrato de consultas.

## Crear un catálogo sintético con distribución conocida

El siguiente laboratorio puede ejecutarse en una base de pruebas de PostgreSQL 19. No requiere extensiones. Trabaja con una tabla temporal para no modificar datos reales. Los conteos esperados se deducen de la distribución de los identificadores; los costes, tamaños y tiempos se deben medir en la instancia del lector.

```sql title="preparar-catalogo.sql"
CREATE TEMP TABLE catalogo_demo (
    id integer PRIMARY KEY,
    doc jsonb NOT NULL
);

INSERT INTO catalogo_demo (id, doc)
SELECT
    n,
    jsonb_build_object(
        'status', CASE WHEN n % 50 = 0
                       THEN 'pendiente'
                       ELSE 'publicado' END,
        'tipo', CASE WHEN n % 2 = 0
                     THEN 'libro'
                     ELSE 'mapa' END,
        'tags', CASE WHEN n % 40 = 0
                     THEN '["urgente", "digital"]'::jsonb
                     ELSE '["digital"]'::jsonb END,
        'meta', CASE WHEN n % 100 = 0
                     THEN '{}'::jsonb
                     ELSE jsonb_build_object(
                         'region', 'r-' || n % 17
                     ) END
    ) ||
    CASE WHEN n % 3 = 0
         THEN jsonb_build_object('prioridad', 'alta')
         ELSE '{}'::jsonb END
FROM generate_series(1, 20000) AS n;

ANALYZE catalogo_demo;
```

Son veinte mil registros. Los múltiplos de cincuenta tienen estado pendiente (400); los múltiplos de tres tienen una propiedad superior llamada prioridad (6.666); los de cuarenta contienen la etiqueta urgente (500). Todos tienen la etiqueta digital. Esta última será especialmente útil para observar cómo una consulta muy poco selectiva puede no beneficiarse del índice.

Primero ejecuta los conteos y revisa que la semántica corresponda a lo esperado:

```sql
SELECT count(*) FROM catalogo_demo
WHERE doc @> '{"status":"pendiente"}';

SELECT count(*) FROM catalogo_demo
WHERE doc ? 'prioridad';

SELECT count(*) FROM catalogo_demo
WHERE (doc -> 'tags') ? 'urgente';

SELECT count(*) FROM catalogo_demo
WHERE doc @> '{"tags":["urgente"]}';
```

Las dos últimas búsquedas cuentan 500 en este conjunto, porque todos los documentos respetan la forma de un array de cadenas para `tags`. No hay garantía de equivalencia sobre datos arbitrarios: por ejemplo, `doc -> 'tags' ? 'urgente'` también puede comprobar una propiedad dentro de un objeto JSON si la forma de `tags` cambia. Define las invariantes del documento antes de reescribir filtros.

En una aplicación cuyo documento pueda provenir de fuentes heterogéneas, incluso resultaría razonable complementar la flexibilidad con restricciones para las propiedades utilizadas por el negocio.

## Probar la clase predeterminada y observar el plan

Crea únicamente el índice predeterminado en la misma sesión temporal:

```sql
CREATE INDEX catalogo_gin_ops
ON catalogo_demo USING gin (doc jsonb_ops);

EXPLAIN (ANALYZE, BUFFERS)
SELECT id FROM catalogo_demo
WHERE doc @> '{"status":"pendiente"}';

EXPLAIN (ANALYZE, BUFFERS)
SELECT id FROM catalogo_demo
WHERE doc ? 'prioridad';

EXPLAIN (ANALYZE, BUFFERS)
SELECT id FROM catalogo_demo
WHERE (doc -> 'tags') ? 'urgente';
```

Esperamos que las dos primeras consultas tengan una vía de acceso GIN compatible. En particular, el plan de contención podría incluir un `Bitmap Index Scan` y, después, un `Bitmap Heap Scan`: la búsqueda localiza candidatos y se leen las filas para confirmar las condiciones y devolver los identificadores. El planificador puede preferir un escaneo secuencial, especialmente en filtros que recuperan una fracción considerable de los registros.

La tercera consulta no aplica `?` directamente a `doc`. Primero extrae una parte del documento y luego usa el operador sobre ese resultado. La expresión indexada no es la misma. Este detalle explica muchas consultas que «deberían usar GIN» según su autor pero terminan recorriendo la tabla entera.

Una opción es reescribirla respetando la forma garantizada del documento, como vimos antes:

```sql
EXPLAIN (ANALYZE, BUFFERS)
SELECT id FROM catalogo_demo
WHERE doc @> '{"tags":["urgente"]}';
```

Otra opción, especialmente cuando casi todas las consultas se concentran en las etiquetas, consiste en indexar solo esa expresión:

```sql
CREATE INDEX catalogo_tags_gin
ON catalogo_demo USING gin ((doc -> 'tags'));

EXPLAIN (ANALYZE, BUFFERS)
SELECT id FROM catalogo_demo
WHERE (doc -> 'tags') ? 'urgente';
```

El índice sobre una expresión permite conservar el predicado original. No registra necesariamente todas las propiedades del documento, lo que puede reducir el tamaño y el mantenimiento frente a un GIN general. A cambio es específico para esa expresión. Una búsqueda que examine características distintas necesita otra decisión.

Al usar un índice de expresión hay que conservar una forma de predicado compatible. En particular, `->` devuelve un valor JSONB, mientras `->>` obtiene una representación textual. Si se cambia la operación, también puede cambiar el acceso disponible.

En lugar de crear un índice de expresión por cada propiedad, revisa qué filtros aparecen con mayor frecuencia y cuáles tienen selectividad suficiente para merecerlo.

## Repetir la comparación con jsonb_path_ops

En el laboratorio únicamente, elimina los índices de comparación para estudiar el otro candidato sin que ambos compitan en el mismo plan:

```sql
SELECT pg_size_pretty(pg_relation_size('catalogo_gin_ops'));
SELECT pg_size_pretty(pg_relation_size('catalogo_tags_gin'));

DROP INDEX catalogo_gin_ops;
DROP INDEX catalogo_tags_gin;

CREATE INDEX catalogo_gin_path
ON catalogo_demo USING gin (doc jsonb_path_ops);

EXPLAIN (ANALYZE, BUFFERS)
SELECT id FROM catalogo_demo
WHERE doc @> '{"status":"pendiente"}';

EXPLAIN (ANALYZE, BUFFERS)
SELECT id FROM catalogo_demo
WHERE doc ? 'prioridad';

EXPLAIN (ANALYZE, BUFFERS)
SELECT id FROM catalogo_demo
WHERE doc @? '$.status ? (@ == "pendiente")';

SELECT pg_size_pretty(pg_relation_size('catalogo_gin_path'));
```

El primer predicado sigue siendo indexable mediante la nueva clase. El segundo ya no está cubierto por ella. La consulta JSONPath busca una condición sobre el estado; su operador está soportado, y el motor puede extraer una comparación apropiada de la ruta. No es una invitación a trasladar todos los filtros a JSONPath sin medirlos.

El tamaño concreto del índice depende de los documentos. El hecho de que `jsonb_path_ops` pueda almacenar entradas más específicas no autoriza a afirmar que reduce un determinado porcentaje en cualquier aplicación. En un entorno real, registra el tamaño, el coste estimado, el número de páginas visitadas y las filas candidatas. Si puedes recopilar varias ejecuciones con un método consistente de caché y carga, distingue la latencia observada del coste estimado.

No hay que escoger únicamente el candidato que hizo más rápida una consulta de muestra. Si el producto permite explorar dinámicamente campos opcionales, romper el acceso de existencia para ahorrar memoria podría perjudicar el conjunto de la carga.

Si quieres confirmar la elegibilidad técnica de un índice cuando PostgreSQL prefiere un escaneo secuencial, puedes usar temporalmente `SET LOCAL enable_seqscan = off` dentro de una transacción de diagnóstico. Esto solo desincentiva determinados planes; no convierte un operador no soportado en uno indexable ni representa un benchmark de producción. Termina la transacción y vuelve a medir con la configuración normal.

## El caso de estructuras vacías

Probar únicamente búsquedas de valores favorece las consultas que mejor encajan con `jsonb_path_ops`. También necesitamos revisar el comportamiento de documentos con objetos vacíos.

```sql
SELECT count(*) FROM catalogo_demo
WHERE doc @> '{"meta":{}}';
```

En este conjunto todos los registros tienen una propiedad `meta` de tipo objeto, así que el filtro devuelve los veinte mil. La contención de un objeto vacío no significa «objeto exactamente vacío». Un objeto con propiedades adicionales también contiene la estructura vacía donde se requiere un objeto. Si se necesita identificar únicamente los metadatos vacíos, el predicado explícito podría ser:

```sql
SELECT count(*) FROM catalogo_demo
WHERE doc -> 'meta' = '{}'::jsonb;
```

Esperamos 200 registros, no 20.000. Esta segunda consulta utiliza igualdad sobre una expresión, y no debe suponerse que el GIN sobre el documento la acelera. Un índice de expresión de otra clase o una columna dedicada podrían corresponder mejor al caso.

La [documentación sobre indexación JSONB](https://www.postgresql.org/docs/19/datatype-json.html) señala el límite de `jsonb_path_ops` cuando una estructura no posee valores para generar entradas específicas. En documentos con formas vacías frecuentes, inclúyelas en la carga de evaluación. No confundas el soporte formal del operador con la capacidad de restringir eficientemente el conjunto de candidatos.

## Cuándo conviene dejar una propiedad fuera del documento

Si el estado de cada registro se filtra, ordena, valida y modifica constantemente, quizá sea mejor una columna relacional. El uso de JSONB para la parte variable de una estructura no obliga a introducir también allí los atributos estables de mayor importancia.

Un índice de expresión B-tree puede resolver una necesidad intermedia:

```sql
CREATE INDEX catalogo_estado_btree
ON catalogo_demo ((doc ->> 'status'));

EXPLAIN (ANALYZE, BUFFERS)
SELECT id FROM catalogo_demo
WHERE doc ->> 'status' = 'pendiente';
```

El B-tree corresponde a la igualdad de texto y podría admitir otras operaciones de orden de acuerdo con su semántica. No equivale a un GIN del documento entero. Si se necesita una comparación numérica, el tipo debe definirse y validarse: ordenar texto no equivale a ordenar números, y una conversión puede fallar cuando la forma del documento lo permite.

Una columna o un modelo separado también aporta otras garantías, como restricciones y relaciones más transparentes. Conservar todo en un documento por flexibilidad puede trasladar los costes al mantenimiento de muchas expresiones indexadas y a la dificultad de verificar sus tipos.

## Resultados del laboratorio ejecutado

Ejecutamos las sentencias sobre PostgreSQL 19.0, mediante [PGlite 0.6.4](https://pglite.dev/docs/about) en memoria con Node 24.24.0; es un motor Postgres compilado para WebAssembly, no una instancia de producción. Se comprobaron 15/15 aserciones: siete conteos y ocho comprobaciones de elegibilidad de planes con `EXPLAIN (FORMAT JSON)` y la búsqueda recursiva de sus nombres de índice. Para estas comprobaciones de elegibilidad se desincentivó temporalmente el escaneo secuencial mediante `SET enable_seqscan = off` en la sesión aislada, y luego se restauró la configuración.

| Evidencia comprobada | Resultado |
| --- | --- |
| Contención de estado pendiente | 400 filas |
| Clave prioridad | 6.666 filas |
| Etiqueta urgente mediante expresión y contención | 500 filas en cada caso |
| Contención de meta como objeto vacío | 20.000 filas |
| Igualdad exacta de meta con objeto vacío | 200 filas |
| JSONPath estado pendiente | 400 filas |
| GIN general jsonb_ops | 352.256 bytes |
| GIN de tags | 49.152 bytes |
| GIN general jsonb_path_ops | 180.224 bytes |

El plan pudo usar `catalogo_gin_ops` para contención y existencia, no para el predicado sobre la expresión de etiquetas mientras no existía su índice específico. El índice de expresión resolvió ese acceso. Con `catalogo_gin_path` se comprobó contención y JSONPath, pero no existencia directa. El último ensayo identificó el B-tree de estado para la igualdad textual.

La medición confirma la direccionalidad del ejemplo: en este conjunto sintético el índice path ocupó menos bytes que el general, mientras el de etiquetas fue mucho más pequeño porque indexaba una sola parte del documento. No se midió latencia comparable de un PostgreSQL servidor, concurrencia, escrituras ni carga del sistema de archivos real. Repite las consultas, tamaños y planes con tus datos, especialmente sin forzar el tipo de acceso, antes de tomar la decisión.

## Lista de decisión antes de crear el índice real

1. Extrae los predicados reales de la aplicación; no te limites al nombre de la columna.
2. Distingue existencia, contención, igualdad escalar y ordenación.
3. Verifica el tipo y la ubicación de la expresión situada a la izquierda del operador.
4. Selecciona un conjunto de documentos que incluya atributos ausentes, estructuras vacías, valores frecuentes y datos selectivos.
5. Mide los candidatos por separado y examina `EXPLAIN (ANALYZE, BUFFERS)` con los filtros que realmente ejecuta el servicio.
6. Incluye las escrituras: cada índice tiene que mantenerse cuando cambian los documentos. En GIN, la lista de entradas pendientes y su limpieza también afectan el comportamiento.
7. Considera restricciones, columnas normalizadas e índices de expresión cuando los atributos sean estables.
8. Ensaya cualquier creación o retirada de índices fuera de producción y planifica su impacto operativo.

Tenemos una [guía para interpretar EXPLAIN y BUFFERS](/posts/postgresql-explain-analyze-buffers/). En este caso, presta atención al número de candidatos que entrega el índice y a cuántas filas o páginas necesitan comprobarse. Un nombre de índice en el plan no prueba por sí solo que la consulta sea eficiente.

La regla práctica final es elegir `jsonb_ops` cuando necesitas variedad de predicados sobre documentos y `jsonb_path_ops` cuando la carga está dominada por contención o rutas compatibles y sus limitaciones son aceptables. Si las consultas se concentran en una propiedad concreta, compara el índice de expresión o la columna relacional. Primero se diseña la semántica del filtro; después se mide la forma de encontrar las filas.

