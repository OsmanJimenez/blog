Una consulta que excluye registros mediante `NOT IN` puede terminar sin devolver ninguna fila cuando la subconsulta contiene un solo `NULL`. PostgreSQL no está confundiendo ese dato con todos los identificadores del conjunto: está aplicando lógica de tres valores. En muchos casos, `NOT EXISTS` expresa mejor la intención: conservar cada registro para el que no exista una coincidencia. Pero el cambio tampoco es neutro si la clave de la tabla exterior admite nulos. La pregunta importante es qué debe ocurrir cuando todavía no conocemos esa clave.

En este laboratorio reproducimos la diferencia en PostgreSQL 19.0 compilado a WebAssembly, mediante PGlite 0.6.3, Node.js 24.24.0 y npm 11.21.3. Diez comprobaciones del conjunto de identificadores y una de los resultados booleanos pasaron con datos sintéticos. La prueba verifica semántica SQL, no tiempos de ejecución, planes óptimos en producción ni equivalencia entre todos los motores de bases de datos.

## Un inventario que desaparece al cargar una exclusión

Imaginemos un catálogo de equipajes que debe pasar por una estación de inspección. Cada pieza tiene un identificador propio y un código de clasificación, que puede estar pendiente de asignación. Una segunda tabla contiene los códigos bloqueados; algunos bloqueos están inactivos y otros esperan el código definitivo.

La consulta debería seleccionar las piezas que no coinciden con ningún bloqueo activo. Para reproducir una situación en que falla la expresión más intuitiva, creamos estas tablas dentro de una base de pruebas descartable.

```sql
CREATE TABLE inventario (
  id integer PRIMARY KEY,
  codigo integer
);

CREATE TABLE bloqueos (
  id integer PRIMARY KEY,
  codigo integer,
  activo boolean NOT NULL
);

INSERT INTO inventario VALUES
  (1,10), (2,20), (3,NULL), (4,20), (5,30);

INSERT INTO bloqueos VALUES
  (101,10,true),
  (102,NULL,true),
  (103,30,false),
  (104,10,true);
```

Los duplicados son deliberados: dos piezas distintas comparten código 20 y dos bloqueos activos apuntan al código 10. La pieza 5 tiene un código que coincide únicamente con un bloqueo inactivo. No utilizamos el código como clave primaria porque representa una clasificación, no la identidad de la pieza.

La consulta problemática es:

```sql
SELECT i.id
FROM inventario i
WHERE i.codigo NOT IN (
  SELECT b.codigo FROM bloqueos b WHERE b.activo
)
ORDER BY i.id;
```

El resultado observado es vacío. No devuelve las piezas de código 20 ni la de código 30, aunque ninguna tiene un bloqueo activo con ese código. El problema no se detectaría mediante un manejo de excepciones de la aplicación: la sentencia se ejecutó correctamente. Incluso un endpoint que devuelve HTTP 200 puede entregar silenciosamente una lista vacía incorrecta.

## Por qué no es equivalente a comparar dos listas en JavaScript

SQL utiliza `TRUE`, `FALSE` y un resultado desconocido representado por `NULL`. La igualdad ordinaria entre un valor conocido y uno desconocido no permite determinar si coinciden. La expresión `20 <> NULL` tampoco puede asegurar que ambos sean diferentes.

Para un ejemplo escalar como `20 NOT IN (10, NULL)`, el significado se puede entender mediante esta combinación:

```sql
SELECT
  20 <> 10 AS diferencia_conocida,
  20 <> NULL::integer AS diferencia_desconocida,
  (20 <> 10 AND 20 <> NULL::integer) AS resultado;
```

La primera comparación es verdadera; la segunda es desconocida y la combinación también. El filtro `WHERE` conserva exclusivamente las filas cuya condición es verdadera. Tanto falso como desconocido descartan filas, pero no representan el mismo estado lógico.

Si el código exterior vale 10, sí hay una coincidencia conocida; en ese caso la exclusión es falsa incluso con el nulo presente. Si vale 20 o 30 y hay un nulo en el conjunto derecho, la exclusión es desconocida. Conviene observar estas diferencias sin utilizar el propio filtro que estamos diagnosticando.

```sql
SELECT i.id,
  i.codigo NOT IN (
    SELECT b.codigo FROM bloqueos b WHERE b.activo
  ) AS no_in,
  NOT EXISTS (
    SELECT 1 FROM bloqueos b
    WHERE b.activo AND b.codigo = i.codigo
  ) AS no_existe
FROM inventario i ORDER BY i.id;
```

Resultado real del laboratorio:

| id | no_in | no_existe |
| --- | --- | --- |
| 1 | false | false |
| 2 | NULL | true |
| 3 | NULL | true |
| 4 | NULL | true |
| 5 | NULL | true |

No hay que asumir que otros predicados o combinaciones de expresiones pierden automáticamente todas las filas al introducir un nulo. Este caso corresponde al `NOT IN` escalar que busca excluir códigos. Una comparación de filas con varias columnas tiene reglas adicionales que dependen también de los otros componentes.

La documentación de [subconsultas de PostgreSQL](https://www.postgresql.org/docs/19/functions-subquery.html) y la de [operadores lógicos](https://www.postgresql.org/docs/19/functions-logical.html) permiten verificar precisamente esta distinción.

## NOT EXISTS: conservar una fila cuando no hay coincidencia

La expresión alternativa evalúa si la subconsulta devuelve al menos una fila para cada pieza exterior. Es importante correlacionarla mediante `b.codigo = i.codigo`. Un `NOT EXISTS` que omite esa correlación pregunta por toda la tabla, no por el registro actual.

```sql
SELECT i.id
FROM inventario i
WHERE NOT EXISTS (
  SELECT 1 FROM bloqueos b
  WHERE b.activo
    AND b.codigo = i.codigo
)
ORDER BY i.id;
```

El resultado comprobado es 2, 3, 4, 5. El bloqueo activo con código desconocido no coincide mediante la igualdad ordinaria con ninguna pieza; tampoco con la pieza 3, cuyo código es nulo. Las piezas 2 y 4 conservan sus identidades originales aunque tengan el mismo código. Los dos bloqueos repetidos del código 10 no multiplican filas del inventario.

El literal `1` no tiene significado para la relación: solo nos importa que exista una fila. Es preferible no introducir expresiones con efectos secundarios en esa lista, ni asumir que se recorrerán todas las filas de la subconsulta. El optimizador puede reorganizar la ejecución.

Ahora tenemos el punto de decisión más importante: ¿la pieza 3 debe circular mientras su código sea desconocido? La base de datos no puede deducir qué establece el proceso de inspección. Hay al menos tres contratos razonables, que conviene distinguir incluso si con algunos datos producen el mismo resultado.

### Contrato A: una clasificación pendiente no es elegible

Si no se puede autorizar el paso de ninguna pieza sin clasificación, excluimos explícitamente los códigos exteriores nulos, con independencia del estado de la tabla de bloqueos:

```sql
SELECT i.id FROM inventario i
WHERE i.codigo IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM bloqueos b
    WHERE b.activo AND b.codigo = i.codigo
  )
ORDER BY i.id;
```

Resultado: 2, 4 y 5. La ausencia de un bloqueo no equivale a una autorización cuando faltan datos que el proceso considera obligatorios. Esta condición mantiene el contrato aunque todos los bloqueos desaparezcan. También permite que otra consulta muestre la cola de piezas pendientes, sin mezclarlas con las elegibles.

### Contrato B: el código desconocido forma parte de una clase especial

Si un bloqueo activo sin código expresa que las piezas sin clasificar deben detenerse, podemos aplicar una comparación que considere dos nulos como equivalentes a efectos de la clasificación:

```sql
SELECT i.id FROM inventario i
WHERE NOT EXISTS (
  SELECT 1 FROM bloqueos b
  WHERE b.activo
    AND b.codigo IS NOT DISTINCT FROM i.codigo
)
ORDER BY i.id;
```

Con el conjunto original el resultado también es 2, 4 y 5. No obstante, no representa el mismo contrato. Si el bloqueo de código nulo deja de estar activo, la pieza 3 puede volver a ser elegible.

El laboratorio reprodujo esta segunda situación manteniendo solamente los bloqueos activos cuyo código no es nulo dentro de la subconsulta. El resultado fue 2, 3, 4 y 5. La diferencia respecto al contrato A no depende de una excepción ni de un detalle del plan de ejecución. Es una condición de negocio distinta, expresada por el operador [IS NOT DISTINCT FROM](https://www.postgresql.org/docs/19/functions-comparison.html).

No es recomendable convertir esta regla en `COALESCE(codigo,-1)` indiscriminadamente. Si el catálogo llega a admitir el código -1 como valor real, la comparación confunde una clasificación válida con una ausente. La comparación explícita evita introducir ese valor artificial y su correspondiente obligación de reservarlo para siempre.

### Contrato C: ignorar bloqueos que todavía no tienen código

Filtrar los nulos interiores también consigue que `NOT IN` deje de quedar invalidado por un código pendiente:

```sql
SELECT i.id FROM inventario i
WHERE i.codigo NOT IN (
  SELECT b.codigo
  FROM bloqueos b
  WHERE b.activo AND b.codigo IS NOT NULL
)
ORDER BY i.id;
```

El laboratorio devuelve 2, 4 y 5. En este caso la pieza 3 sigue sin aparecer, pues la comparación de su código desconocido frente al 10 no es verdadera. Pero al quedar vacía la subconsulta, la regla cambia: con una subconsulta que retorna cero valores, incluso `NULL NOT IN` resulta verdadero. Se comprobó que tanto `NOT IN` como `NOT EXISTS` sin filas interiores devuelven los cinco identificadores.

Ese caso límite importa al iniciar un sistema o desactivar temporalmente sus bloqueos. Si queremos excluir nulos exteriores incluso cuando no existe ningún bloqueo, necesitamos la condición exterior explícita. Filtrar únicamente la subconsulta no lo garantiza.

## Otra forma de escribir el anti-join: LEFT JOIN

Una unión externa permite conservar las piezas sin correspondencia y distinguirlas con una columna interior no anulable. Por ejemplo, para reproducir el contrato B:

```sql
SELECT i.id
FROM inventario i
LEFT JOIN bloqueos b
  ON b.activo
 AND b.codigo IS NOT DISTINCT FROM i.codigo
WHERE b.id IS NULL
ORDER BY i.id;
```

La clave primaria de `bloqueos` no puede ser nula en las filas almacenadas. Por eso, un `b.id` nulo después de la unión indica que no se encontró una correspondencia. Resultado verificado: 2, 4 y 5.

Si cambiamos el filtro por `WHERE b.codigo IS NULL`, aparece también la pieza 3. En ese caso sí existe un bloqueo activo que coincide según nuestra regla, pero el código interior de esa fila es realmente nulo. Confundir el nulo añadido por la unión con el nulo que ya estaba en la tabla produce una autorización equivocada. No todas las columnas interiores son intercambiables para detectar ausencia.

Otro error durante una refactorización es trasladar `b.activo` desde el criterio de unión hacia el filtro exterior. La condición pertenece a la definición de qué constituye una coincidencia. Las filas sin coincidencia tienen columnas interiores nulas y un filtro posterior sobre su actividad puede eliminarlas. La documentación de [expresiones de tabla](https://www.postgresql.org/docs/19/queries-table-expressions.html) distingue el papel de ambas cláusulas.

Cuando solo se necesita comprobar ausencia, preferimos expresar esa intención con `NOT EXISTS`. Si el resto del informe ya utiliza una unión externa, la variante con clave interior no anulable puede resultar igualmente legible, siempre que respete las mismas condiciones.

## Cómo reproducir y validar el cambio

El ensayo completo puede repetirse en una base PostgreSQL de pruebas o con [PGlite](https://github.com/electric-sql/pglite) mediante un proyecto temporal:

```bash
mkdir sql-antijoin
cd sql-antijoin
npm init -y
npm install --save-exact @electric-sql/pglite@0.6.3
```

Guarda las sentencias de creación e inserción de la primera sección en `fixture.sql`. El siguiente comprobador utiliza el mismo conjunto de consultas y resultados que el ensayo realizado; la salida del primer `SELECT version()` permite registrar la versión efectiva en el entorno del lector.

```js
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
try {
  console.log((await db.query('SELECT version()')).rows);
  await db.exec(await readFile('fixture.sql', 'utf8'));

  const ids = async (where) => (
    await db.query(
      'SELECT i.id FROM inventario i WHERE ' + where
      + ' ORDER BY i.id'
    )
  ).rows.map(row => row.id);

  const casos = [
    [
      'i.codigo NOT IN (SELECT codigo FROM bloqueos WHERE activo)',
      [],
    ],
    [
      'NOT EXISTS (SELECT 1 FROM bloqueos b WHERE b.activo AND b.codigo=i.codigo)',
      [2,3,4,5],
    ],
    [
      'i.codigo IS NOT NULL AND NOT EXISTS (SELECT 1 FROM bloqueos b WHERE b.activo AND b.codigo=i.codigo)',
      [2,4,5],
    ],
    [
      'NOT EXISTS (SELECT 1 FROM bloqueos b WHERE b.activo AND b.codigo IS NOT DISTINCT FROM i.codigo)',
      [2,4,5],
    ],
    [
      'i.codigo NOT IN (SELECT codigo FROM bloqueos WHERE activo AND codigo IS NOT NULL)',
      [2,4,5],
    ],
    [
      'i.codigo NOT IN (SELECT codigo FROM bloqueos WHERE false)',
      [1,2,3,4,5],
    ],
    [
      'NOT EXISTS (SELECT 1 FROM bloqueos WHERE false)',
      [1,2,3,4,5],
    ],
    [
      'NOT EXISTS (SELECT 1 FROM bloqueos b WHERE b.activo AND b.codigo IS NOT NULL AND b.codigo IS NOT DISTINCT FROM i.codigo)',
      [2,3,4,5],
    ],
  ];
  for (const [where, expected] of casos) {
    assert.deepEqual(await ids(where), expected);
  }
  for (const [column, expected] of [
    ['id', [2,4,5]],
    ['codigo', [2,3,4,5]],
  ]) {
    const { rows } = await db.query(
      'SELECT i.id FROM inventario i LEFT JOIN bloqueos b'
      + ' ON b.activo AND b.codigo IS NOT DISTINCT FROM i.codigo'
      + ' WHERE b.' + column + ' IS NULL ORDER BY i.id'
    );
    assert.deepEqual(rows.map(r=>r.id), expected);
  }
  console.log('Diez conjuntos de identificadores verificados');
} finally {
  await db.close();
}
```

Guárdalo como `lab.mjs` y ejecuta `node lab.mjs`. Para reproducir también la comprobación booleana adicional, antes del cierre ejecuta la proyección de la segunda sección y compara los valores de `no_in` con el arreglo `[false, null, null, null, null]`.

Las sentencias construidas aquí son constantes del laboratorio, no texto recibido de un usuario. Si trasladas la idea a una consulta parametrizada, conserva los parámetros aparte y no concatenes criterios libres procedentes de formularios.

## Qué revisar antes de modificar una consulta real

Primero identifica si ambos campos son realmente no anulables en el punto donde intervienen en la consulta. Una columna declarada `NOT NULL` en una tabla física puede aparecer como nula en la proyección de un `LEFT JOIN` anterior. Una función que transforma el código también puede introducir valores ausentes. No basta con verificar el esquema original cuando el conjunto derecho se construye desde varias relaciones.

Segundo, inspecciona los datos que realmente recibe la exclusión. Contar nulos en toda la tabla de bloqueos puede dar una falsa alarma si esos registros están inactivos y la consulta ya los excluye. Una comprobación inicial útil sería:

```sql
SELECT
  count(*) AS activos,
  count(*) FILTER (WHERE codigo IS NULL) AS sin_codigo
FROM bloqueos WHERE activo;
```

El artículo sobre [COUNT con FILTER y CASE](/posts/postgresql-filter-count-case-agregados/) complementa esa revisión cuando se necesitan conteos por estado. El diagnóstico no debe convertir un dato incompleto en un cero o un identificador ficticio.

Tercero, define las pruebas de regresión en términos de las claves de las filas que deben sobrevivir. Un simple conteo puede ocultar que ha salido indebidamente una fila mientras otra se ha perdido. Conserva casos con duplicados exteriores, coincidencias duplicadas, tablas vacías, un bloqueo inactivo y nulos en ambos lados. Prueba que una modificación errónea del predicado realmente hace fallar la suite.

Cuarto, si no se permiten claves nulas por contrato, considera una restricción `NOT NULL` después de corregir o clasificar las filas existentes. Eso impide que una futura importación rompa la premisa. No la añadas automáticamente si el estado pendiente es legítimo: obligaría a inventar un código o impediría guardar el registro en etapas anteriores del flujo.

Por último, evalúa rendimiento únicamente después de asegurar la semántica. PostgreSQL puede transformar distintas formulaciones en planes diferentes según las restricciones, cardinalidades, distribución, estadísticas e índices disponibles. La comparación tolerante a nulos tampoco debe darse por equivalente a la igualdad en términos de indexación. Revisa [EXPLAIN y BUFFERS](/posts/postgresql-explain-analyze-buffers/) con datos representativos y consulta la documentación de [uso de EXPLAIN](https://www.postgresql.org/docs/19/using-explain.html). Una muestra de cinco filas en WebAssembly no proporciona una conclusión de velocidad para un servidor con millones de registros.

La corrección útil no consiste en reemplazar cada `NOT IN` del proyecto por `NOT EXISTS`. Consiste en hacer explícita la pregunta: ¿buscamos ausencia de coincidencia conocida, excluir clasificaciones pendientes o bloquear una clase desconocida? Si la prueba codifica esa decisión, la incorporación futura de un solo nulo dejará de ser un fallo silencioso.
