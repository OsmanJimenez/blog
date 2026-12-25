Una tienda permite registrar códigos de inventario con diferencias de mayúsculas y espacios: ` Item-8421 `, por ejemplo, debería identificar la misma pieza que `ITEM-8421`. Queremos conservar la representación original, buscar rápidamente la identidad que resulta de normalizar el texto e impedir que dos registros tengan esa misma identidad. Las tres necesidades se pueden satisfacer sin obligar a cada cliente de la API a actualizar dos campos.

**Si el valor calculado solo se necesita para localizar filas o garantizar unicidad, empieza por un índice de expresión. Si también quieres exponer esa clave como un atributo de la fila, usa una columna generada y, cuando proceda, un índice sobre ella.** La segunda alternativa añade un nombre al modelo de datos, pero no convierte por sí sola cualquier búsqueda equivalente en una búsqueda indexada.

El 25 de diciembre comprobamos la diferencia con un laboratorio de 10.000 filas por tabla, ejecutado mediante PGlite 0.6.4 (motor PostgreSQL 19.0 en WebAssembly), Node.js 24.24.0 y npm 11.21.3. Las trece aserciones verificaron resultados, planes elegidos, restricciones y actualización del campo generado. No medimos tiempo, consumo de almacenamiento, concurrencia ni latencia de una instancia PostgreSQL de servidor. El propósito es mostrar contratos SQL y comportamiento del planificador en un entorno pequeño y reproducible; no establecer cuál opción es universalmente más rápida.

## Una clave derivada no siempre necesita una columna

Pensemos en un catálogo donde el código original procede de una planilla y debe mantenerse para que un operador pueda identificar la fila exacta del archivo. Para decidir si dos entradas representan la misma pieza, sin embargo, se adopta una regla de comparación: eliminar los espacios que rodean el texto y convertirlo a minúsculas.

Este criterio es específico de los códigos del ejemplo. No asumimos que sea adecuado para nombres de personas, contraseñas, rutas de archivos o direcciones electrónicas en todos los sistemas. La normalización debe formar parte de un contrato de identidad y describirse antes de crear una restricción. Cambiarla posteriormente puede juntar registros que antes se consideraban distintos.

Consideremos la alternativa de añadir manualmente un atributo llamado `sku_key` al objeto enviado por una API y guardarlo con el código. Ahora hay dos representaciones que cualquier importador, tarea de mantenimiento y aplicación antigua deberían mantener coordinadas. Incluso si la interfaz actual siempre las genera juntas, una escritura mediante SQL puede romper esa relación.

No es necesario asumir ese riesgo. PostgreSQL ofrece dos mecanismos que calculan una expresión a partir de los valores de la fila sin aceptar una copia arbitraria del resultado. Ambos funcionan en el motor y son útiles cuando existe más de un camino para escribir los datos.

El primero es el [índice sobre una expresión](https://www.postgresql.org/docs/18/indexes-expressional.html). En vez de indexar directamente el texto almacenado, se indexa el resultado de una función o una expresión escalar. El índice mantiene la correspondencia entre esa clave y las filas. La tabla conserva el código original y no expone una columna adicional para la identidad derivada.

El segundo es una [columna generada](https://www.postgresql.org/docs/18/ddl-generated-columns.html). Podemos leer la identidad como atributo de la tabla sin escribir de nuevo la expresión cada vez que se proyecta el campo. Su definición incluye una fórmula que el motor aplica a los datos de origen. En el caso STORED el resultado se guarda en la tabla; un índice adicional sobre esa columna conserva otra estructura de acceso.

La documentación de PostgreSQL 18 también distingue las columnas generadas VIRTUAL, calculadas en las lecturas, de las STORED, calculadas al escribir. Comparamos solo STORED de manera explícita. No inferimos de la prueba resultados sobre consultas indexadas de columnas virtuales ni hacemos suposiciones sobre versiones anteriores.

## Dos tablas, una misma política de identidad

La primera tabla conserva su código original y dispone de un índice único que utiliza la representación normalizada:

```sql
CREATE TABLE expr (
  id int PRIMARY KEY,
  sku text NOT NULL
);
CREATE UNIQUE INDEX expr_key
  ON expr (lower(btrim(sku)));
```

El índice no es una segunda columna visible en una consulta. Si queremos mostrar al operador tanto el texto recibido como la identidad utilizada en la búsqueda, debemos proyectar la función con un alias:

```sql
SELECT sku, lower(btrim(sku)) AS sku_key
FROM expr;
```

En la segunda tabla añadimos el atributo derivado con nombre, y dejamos que una restricción de unicidad genere su estructura de índice automáticamente:

```sql
CREATE TABLE gen (
  id int PRIMARY KEY,
  sku text NOT NULL,
  sku_key text GENERATED ALWAYS AS
    (lower(btrim(sku))) STORED,
  CONSTRAINT gen_key UNIQUE (sku_key)
);
```

Ambas estructuras preservan la representación original. La diferencia en la proyección es que la segunda ofrece `sku_key` directamente a quienes leen la tabla. También tenemos una restricción UNIQUE con nombre, además del índice que la respalda. No crearemos al lado de esa restricción otro índice idéntico sobre la misma columna: duplicaría una estructura sin añadir capacidad de búsqueda para el caso que estamos estudiando.

La diferencia parece de estilo, pero tiene consecuencias para el diseño de interfaces entre servicios. Si una exportación, una vista y varios módulos de consulta necesitan referirse al valor calculado, un nombre estable facilita que esos consumidores compartan el mismo significado. Si únicamente tenemos una búsqueda y el dato no es parte del modelo de lectura, una columna puede ser una carga de mantenimiento innecesaria.

## Mismo resultado, distintos caminos de acceso

La consulta contra el índice de expresión debe proporcionar una condición compatible con la clave que el índice mantiene:

```sql
SELECT id FROM expr
WHERE lower(btrim(sku)) = 'item-8421';
```

Contra la columna generada podemos expresar exactamente la misma intención de otra forma:

```sql
SELECT id FROM gen WHERE sku_key = 'item-8421';
```

Existe una tercera variante que parece equivalente. Repetimos la expresión de origen, aunque la tabla ya disponga de la columna generada:

```sql
SELECT id FROM gen
WHERE lower(btrim(sku)) = 'item-8421';
```

Las tres condiciones arrojan la misma fila en el laboratorio. Sin embargo, el tercer plan escogido fue un recorrido secuencial. En aquella tabla solo estaba indexado `sku_key`, no la expresión de la condición. El planificador no reemplazó la fórmula por el atributo generado en esa consulta.

Esta observación importa cuando migramos una API que llevaba varios años consultando un campo a través de funciones SQL. Añadir la columna generada al esquema sin modificar el repositorio de consultas podría mantener la misma búsqueda anterior, aunque ahora exista un índice sobre el nuevo atributo. Si solo añadimos la estructura y comparamos que las respuestas de la API sigan siendo correctas, no habremos verificado que se use el camino de acceso deseado.

El motor no exige una coincidencia de texto carácter por carácter entre una expresión indexada y una consulta; el planificador trabaja con las expresiones analizadas y sus reglas. Tampoco debemos interpretar ello como una capacidad general de demostrar toda equivalencia lógica entre dos fórmulas. Al incorporar más transformaciones, tipos, funciones u operadores, comprobamos la consulta real y no únicamente una simplificación construida a mano.

## Laboratorio reproducible

En un directorio de trabajo aislado, instala PGlite con la versión exacta del experimento. No hace falta levantar un servidor ni aportar credenciales. Se crean únicamente tablas en una base local en memoria.

```bash
npm init -y
npm install --save-exact @electric-sql/pglite@0.6.4
```

Guarda este archivo como `lab.mjs` y ejecútalo con `node lab.mjs`. Las consultas son estáticas y los códigos de inventario son completamente sintéticos. En una aplicación que reciba un valor de un formulario, es imprescindible utilizar parámetros de la consulta en lugar de concatenar entradas externas.


```js title="lab.mjs"
import {PGlite} from '@electric-sql/pglite'
import assert from 'node:assert/strict'
const db=new PGlite()
const q=async sql=>(await db.query(sql)).rows
console.log(await q('select version()'))
await db.exec(`
CREATE TABLE expr(id int primary key, sku text not null);
CREATE UNIQUE INDEX expr_key ON expr (lower(btrim(sku)));
CREATE TABLE gen(id int primary key, sku text not null,
  sku_key text GENERATED ALWAYS AS (lower(btrim(sku))) STORED,
  CONSTRAINT gen_key UNIQUE(sku_key));
INSERT INTO expr SELECT g,' Item-'||g||' ' FROM generate_series(1,10000) g;
INSERT INTO gen(id,sku) SELECT * FROM expr;
ANALYZE expr;
ANALYZE gen;
`)
async function plan(sql) {
  const result=await q('EXPLAIN (FORMAT JSON) '+sql)
  const p=result[0]['QUERY PLAN'][0].Plan
  return [p['Node Type'],p['Index Name']??null]
}
const e="SELECT id FROM expr WHERE lower(btrim(sku))='item-8421'"
const g="SELECT id FROM gen WHERE sku_key='item-8421'"
const w="SELECT id FROM gen WHERE lower(btrim(sku))='item-8421'"
for(const sql of [e,g,w]) {
  assert.deepEqual(await q(sql),[{id:8421}])
  console.log(await plan(sql))
}
assert.deepEqual(await plan(e),['Index Scan','expr_key'])
assert.deepEqual(await plan(g),['Index Scan','gen_key'])
assert.deepEqual(await plan(w),['Seq Scan',null])
for(const table of ['expr','gen']) {
  await assert.rejects(q(`INSERT INTO ${table}(id,sku) VALUES(10001,'ITEM-8421')`),e=>e.code==='23505')
}
await assert.rejects(q("UPDATE gen SET sku_key='manual' WHERE id=8421"),e=>e.code==='428C9')
await db.exec("UPDATE gen SET sku=' NEW ' WHERE id=8421")
assert.deepEqual(await q("SELECT sku,sku_key FROM gen WHERE id=8421"),[{sku:' NEW ',sku_key:'new'}])
assert.deepEqual(await q(g),[])
await db.exec("INSERT INTO expr VALUES(10001,'ITEM-8421') ON CONFLICT (lower(btrim(sku))) DO NOTHING")
assert.deepEqual(await q('SELECT count(*)::int AS n FROM expr'),[{n:10000}])
await db.exec("INSERT INTO gen(id,sku) VALUES(10001,'NEW') ON CONFLICT ON CONSTRAINT gen_key DO NOTHING")
assert.deepEqual(await q('SELECT count(*)::int AS n FROM gen'),[{n:10000}])
console.log('13 checks passed')
await db.close()
```

La ejecución terminó con la versión del motor y tres planes, resumidos aquí por tipo de acceso e índice:

| Consulta | Identificador devuelto | Tipo de acceso | Índice |
| --- | ---: | --- | --- |
| Expresión en tabla expr | 8421 | Index Scan | expr_key |
| Columna sku_key en gen | 8421 | Index Scan | gen_key |
| Expresión en tabla gen | 8421 | Seq Scan | Ninguno |

Las trece comprobaciones concluyeron correctamente. Las tres primeras verifican filas devueltas, las tres siguientes inspeccionan la estructura de los planes. Dos más comprueban el rechazo de una clave duplicada; otra, el rechazo de una escritura directa sobre el valor generado. Las restantes verifican la actualización del resultado, la desaparición de la coincidencia antigua y dos variantes de manejo de conflictos.

No se ejecutó `EXPLAIN ANALYZE` ni se alteraron parámetros de costes para forzar índices. Usamos [EXPLAIN con formato JSON](https://www.postgresql.org/docs/18/using-explain.html) para comprobar la elección del planificador, no para medir duración. El comando ANALYZE del montaje actualiza las estadísticas de las tablas después de la carga de datos; no equivale a ejecutar cada consulta para cronometrarla.

Esta elección de planes pertenece a la distribución sintética del ejemplo. En una tabla diminuta, o si una clave identifica una parte muy grande del inventario, el planificador puede considerar más barato recorrer toda la tabla incluso cuando existe un índice utilizable. Para comprobar esta decisión en un entorno distinto, primero reproduzcamos el predicado con datos representativos y luego revisemos la distribución y los parámetros. No es un error que una base elija un recorrido secuencial cuando constituye el acceso más económico.

## La unicidad se impone antes que cualquier consulta de disponibilidad

En ambas tablas se rechaza una entrada nueva con el código `ITEM-8421` porque ya existe ` Item-8421 `. El código de error observado es 23505: violación de una restricción de unicidad. La comparación es de la identidad derivada, no de la cadena de entrada.

Esta propiedad evita que una búsqueda previa en la interfaz se convierta en el único sistema de protección. Dos operaciones concurrentes podrían consultar si el código existe antes de crear el artículo. Una comprobación de disponibilidad mejora la experiencia de usuario, pero no reemplaza la regla en la base. El índice único mantiene la invariante; la aplicación debe interpretar los posibles conflictos cuando intenta insertar.

Las dos formas tienen también una diferencia sintáctica útil cuando se utiliza `INSERT ... ON CONFLICT`. Sobre el índice de expresión, PostgreSQL admite inferir el índice único a partir de una expresión compatible. El objetivo en nuestro caso es:

```sql
ON CONFLICT (lower(btrim(sku))) DO NOTHING
```

En la tabla con una restricción de unicidad de columna podemos identificarla por nombre:

```sql
ON CONFLICT ON CONSTRAINT gen_key DO NOTHING
```

Ambas variantes fueron ejecutadas y conservaron 10.000 filas. No intentamos usar el nombre del índice de expresión como si fuera una restricción UNIQUE de tabla: no se creó una restricción con ese nombre. Si necesitamos ejecutar un UPSERT, debemos definir explícitamente qué pasa con los datos de origen del registro que ya existe. El ejemplo usa DO NOTHING para no sobrescribir la representación original cuando llega otra escritura equivalente. Eso es una decisión del flujo, no una obligación de SQL.

La [referencia de INSERT](https://www.postgresql.org/docs/18/sql-insert.html) describe otros criterios de inferencia de índices y las condiciones para actualizar en caso de conflicto. Para consumidores que trabajan con parámetros, es preferible encapsular la consulta de inserción y tratar el resultado de ausencia de fila como parte del contrato, en lugar de traducir indistintamente cualquier excepción de base de datos a «ya existe».

## Actualizar datos de origen sin permitir incoherencias

La prueba intenta asignar directamente una cadena a `sku_key` y el motor la rechaza con el código 428C9. En cambio, cambiar `sku` a un nuevo valor produce automáticamente `new` en la columna generada. Esto permite controlar la identidad desde un único campo editable.

Conviene distinguir esa restricción de un valor predeterminado. Un DEFAULT calcula o proporciona un valor cuando se omite una columna durante la inserción; no representa necesariamente una función permanente de otra columna. En cambio, para una columna generada el motor mantiene la definición de la expresión. La sintaxis permite especificar DEFAULT en una columna generada, pero no sustituir el resultado por una representación escrita a mano.

Un trigger que mantenga una columna ordinaria puede ser apropiado cuando la lógica necesita capacidades distintas de una fórmula de la propia fila. Un atributo escrito por la aplicación puede convenir si se trata de una instantánea histórica, cuyo valor no debería recalcularse automáticamente al cambiar la entrada. Ese no es el caso de una clave de inventario definida por una función inmutable de la cadena actual.

Los dos mecanismos estudiados tienen restricciones. PostgreSQL requiere que las funciones empleadas en expresiones de índices sean inmutables y las columnas generadas también tienen restricciones de expresión, como no depender de subconsultas ni de otros registros. Un «estado actual» calculado con la hora presente no es una transformación fija de la fila. Una columna generada no sustituye las relaciones o restricciones que modelan reglas entre registros.

## Migración de una tabla que ya recibe escrituras

En una base existente, empezar por revisar la identidad que queremos imponer puede ahorrar una migración fallida:

```sql
SELECT lower(btrim(sku)) AS sku_key,
       count(*) AS cantidad
FROM productos
GROUP BY lower(btrim(sku))
HAVING count(*) > 1;
```

La consulta es una propuesta de inspección, no se ejecutó sobre datos de una aplicación real. Un grupo con más de una fila exige decidir si se fusionan entidades, si se corrigen los datos o si nuestra definición de identidad es demasiado agresiva. Evitaría eliminar filas automáticamente solo porque coinciden después de convertir a minúsculas. También conviene decidir si se permiten claves vacías: eliminar los espacios puede convertir una cadena no nula en una cadena vacía. NOT NULL no impone que el código tenga caracteres útiles.

Para migrar una tabla grande hacia un índice de expresión, estudiaría [CREATE INDEX CONCURRENTLY](https://www.postgresql.org/docs/18/sql-createindex.html) cuando la actividad de escritura lo exija. El proceso tiene sus propias restricciones transaccionales, hace trabajo adicional y puede fallar si hay conflictos; no lo ejecutamos en este laboratorio. Añadir una columna STORED calculada a filas existentes implica otro tipo de trabajo de esquema, que debe evaluarse en una copia representativa y con conocimiento de los bloqueos. No se puede cuantificar ese impacto extrapolando una ejecución sobre tablas de 10.000 filas en memoria.

La validación de una migración debe abarcar tanto la integridad de los datos como la transición de las consultas. Es útil enumerar los puntos donde se construye el predicado de identidad, incluidos reportes, búsquedas administrativas e importaciones. Las consultas que empleen la fórmula anterior no se benefician automáticamente del índice sobre la columna generada, tal como vimos aquí. Si durante un despliegue gradual convivieran dos mecanismos, no mantendría ambos índices indefinidamente sin medir el coste de escritura y verificar si cada uno sigue siendo utilizado.

## Una decisión basada en los consumidores de la clave

| Necesidad principal | Opción que evaluaría primero |
| --- | --- |
| Encontrar una fila por un valor calculado | Índice de expresión |
| Garantizar unicidad según una función | Índice único de expresión |
| Leer el valor derivado como atributo normal | Columna generada |
| Consultar y garantizar unicidad sobre ese atributo | Columna generada con UNIQUE |
| Conservar una instantánea aunque cambie el origen | Columna ordinaria con política de escritura |

La diferencia de almacenamiento tampoco debe perderse de vista. Un índice de expresión almacena las claves calculadas en la estructura del índice. Una columna STORED almacena el resultado como parte de la fila y, si la indexamos, mantenemos una segunda estructura de acceso. Ambas alternativas requieren mantenimiento durante las escrituras; antes de comparar costes, definiría las consultas, su frecuencia, la frecuencia de actualizaciones y el tamaño esperado de la tabla. Para analizar otros planes de acceso y evitar confundir un plan con una medición, sirve de complemento la guía [PostgreSQL: EXPLAIN ANALYZE y BUFFERS](/posts/postgresql-explain-analyze-buffers/).

En nuestro inventario, si solo existe un buscador y una regla de no duplicidad, el índice sobre la expresión resuelve ambas necesidades sin ampliar el esquema de lectura. Elegiría la columna generada cuando la identidad sea parte explícita del contrato de la aplicación, con consultas y operaciones de escritura adaptadas para utilizarla. No permitiría que la conveniencia de nombrar un resultado calculado se convierta en una promesa de rendimiento sin verificar el predicado real.
