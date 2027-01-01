Usa `GROUP BY ROLLUP(region, canal)` cuando un informe necesita el detalle por región y canal, el subtotal de cada región y el total general. Si el negocio necesita combinaciones diferentes, como subtotales por canal sin subtotal regional, enuméralas mediante `GROUPING SETS`. En ambos casos añade `GROUPING(region, canal)` al resultado: el motor puede devolver `NULL` tanto porque falta un dato de origen como porque la columna dejó de formar parte de un agrupamiento.

Una venta sin canal conocido no es un subtotal. Confundir ambos puede hacer que un exportador cuente una fila varias veces o que un endpoint sobrescriba resultados al construir un mapa.

El laboratorio usa datos ficticios y el motor nativo PostgreSQL 18.7 en modo *stand-alone*. Comprueba valores, cardinalidad, máscaras, equivalencia y el plan real; no mide latencia.

## Construye un conjunto que descubra el error

Una venta no tiene canal registrado y otra no tiene región. Esas dos ausencias son deliberadas: sin ellas, una consulta incorrecta basada en `IS NULL` podría pasar las pruebas.

Ejecuta los ejemplos en una sola sesión aislada.

```sql title="Datos sintéticos"
CREATE TEMP TABLE ventas_lab (
  region text,
  canal text,
  importe numeric(10, 2) NOT NULL
);

INSERT INTO ventas_lab VALUES
  ('Andina', 'web',    120),
  ('Andina', 'web',     30),
  ('Andina', 'tienda',  80),
  ('Andina', NULL,      20),
  ('Caribe', 'web',     90),
  ('Caribe', 'tienda',  60),
  (NULL,     'web',     40);

ANALYZE ventas_lab;
```

Antes de escribir el informe, fija dos invariantes independientes: la tabla tiene siete ventas y su importe acumulado es 440. La región Andina aporta 250, Caribe aporta 150 y la región desconocida aporta 40. La venta con canal desconocido aporta 20 dentro de Andina, no es un subtotal.

Un `GROUP BY region, canal` convencional produce seis grupos: las dos ventas web de Andina se acumulan en una fila de 150. Faltan el subtotal regional y el total general.

## ROLLUP agrega niveles jerárquicos

```sql title="Detalle, subtotal y total general"
SELECT
  region,
  canal,
  GROUPING(region, canal) AS mascara,
  COUNT(*) AS ventas,
  SUM(importe) AS total
FROM ventas_lab
GROUP BY ROLLUP(region, canal)
ORDER BY GROUPING(region),
         region NULLS LAST,
         GROUPING(canal),
         canal NULLS LAST;
```

Según la [documentación de expresiones de tabla de PostgreSQL](https://www.postgresql.org/docs/18/queries-table-expressions.html#QUERIES-GROUPING-SETS), un `ROLLUP` desarrolla los prefijos de su lista de agrupación más el conjunto vacío. En esta consulta existen tres niveles: `(region, canal)`, `(region)` y `()`. El último acumula todas las ventas seleccionadas, incluso cuando no quedan filas de entrada.

Este fue el resultado observado; `NULL` representa el valor SQL ausente.

| Región | Canal | Máscara | Ventas | Total |
| --- | --- | ---: | ---: | ---: |
| Andina | tienda | 0 | 1 | 80 |
| Andina | web | 0 | 2 | 150 |
| Andina | NULL | 0 | 1 | 20 |
| Andina | NULL | 1 | 4 | 250 |
| Caribe | tienda | 0 | 1 | 60 |
| Caribe | web | 0 | 1 | 90 |
| Caribe | NULL | 1 | 2 | 150 |
| NULL | web | 0 | 1 | 40 |
| NULL | NULL | 1 | 1 | 40 |
| NULL | NULL | 3 | 7 | 440 |

Las dos filas Andina con canal ausente representan una venta de 20 y el subtotal de 250. En las dos últimas filas coinciden ambas dimensiones, pero sus niveles y medidas son distintos.

No sumes los diez resultados: el importe global ya está en la fila de máscara 3. Detalles y subtotales describen las mismas operaciones en diferentes niveles.

## GROUPING distingue el NULL real del subtotal

La función [GROUPING](https://www.postgresql.org/docs/18/functions-aggregate.html#FUNCTIONS-GROUPING-TABLE) devuelve una máscara entera. Cada argumento ocupa un bit: el último corresponde al bit menos significativo. El valor cero indica que esa dimensión participa en el agrupamiento que originó la fila; el valor uno indica que no participa. La función no pregunta si el valor concreto de la dimensión es nulo.

Con dos dimensiones, la máscara se interpreta de esta manera:

| Máscara decimal | Binario | Región participa | Canal participa | Nivel |
| ---: | --- | --- | --- | --- |
| 0 | 00 | Sí | Sí | Detalle |
| 1 | 01 | Sí | No | Subtotal regional |
| 2 | 10 | No | Sí | Subtotal por canal |
| 3 | 11 | No | No | Total general |

El `ROLLUP(region, canal)` elegido no genera la máscara 2, porque no solicita agrupar únicamente por canal. En cambio, `ROLLUP(canal, region)` desarrolla una jerarquía distinta. No cambies el orden de las dimensiones sin ajustar el significado del informe y el contrato de la máscara. Si los argumentos de `GROUPING` continúan siendo `(region, canal)`, la máscara del subtotal por canal será 2.

Hay una alternativa más explícita para construir etiquetas legibles: consultar cada dimensión por separado.

```sql title="Etiquetas sin perder el origen"
SELECT
  region,
  canal,
  GROUPING(region, canal) AS mascara,
  CASE
    WHEN GROUPING(region) = 1 THEN 'Todas las regiones'
    WHEN region IS NULL THEN 'Región no registrada'
    ELSE region
  END AS etiqueta_region,
  CASE
    WHEN GROUPING(canal) = 1 THEN 'Todos los canales'
    WHEN canal IS NULL THEN 'Canal no registrado'
    ELSE canal
  END AS etiqueta_canal,
  SUM(importe) AS total
FROM ventas_lab
GROUP BY ROLLUP(region, canal);
```

Con solo `COALESCE(canal, 'Todos los canales')` confluyen los dos significados. El `CASE` comprueba primero el bit del agrupamiento y después la ausencia del dato.

:::note
Conserva las dimensiones originales y la máscara en la respuesta de la API. Las etiquetas traducidas sirven para renderizar, no para identificar filas. Una región real podría tener un nombre que coincida con la etiqueta reservada; almacena el nivel de agrupación por separado.
:::

Si seleccionas expresiones como `date_trunc('month', fecha)`, los argumentos de `GROUPING` deben corresponder exactamente a las expresiones agrupadas en el nivel de consulta. Otra opción consiste en preparar las dimensiones con nombre en una subconsulta y agrupar sus columnas en el nivel exterior; así el contrato resulta más fácil de leer.

## GROUPING SETS te permite pedir solo los niveles necesarios

Ahora el área comercial necesita detalle, consolidado por canal y total general, pero los subtotales regionales residen en otra pantalla.

```sql title="Subtotales seleccionados"
SELECT
  region,
  canal,
  GROUPING(region, canal) AS mascara,
  COUNT(*) AS ventas,
  SUM(importe) AS total
FROM ventas_lab
GROUP BY GROUPING SETS (
  (region, canal),
  (canal),
  ()
)
ORDER BY mascara, region NULLS LAST, canal NULLS LAST;
```

Aquí aparecen diez filas: seis detalles, tres subtotales de máscara 2 y el total general. La distribución de los subtotales cambia: el canal tienda suma 140, web suma 280 y el canal desconocido suma 20. Este último subtotal tiene ambas dimensiones visualmente nulas, pero su máscara 2 lo distingue del total de 440.

Si también hiciera falta el consolidado por región, podrías enumerar `(region)` como cuarto conjunto. Con dos dimensiones, el resultado de esos cuatro conjuntos equivale a `GROUP BY CUBE(region, canal)`. El laboratorio devolvió trece filas y las máscaras 0, 1, 2 y 3 para `CUBE`. Su expansión considera cada subconjunto de dimensiones; el número de conjuntos crece como dos elevado al número de elementos independientes. Por eso conviene evitar un cubo sobre numerosas dimensiones si la pantalla solo utiliza unos pocos niveles.

| Construcción | Conjuntos para dos columnas | Uso práctico |
| --- | --- | --- |
| GROUP BY región, canal | Detalle | Consulta de una sola granularidad |
| ROLLUP(región, canal) | Detalle, por región, general | Jerarquía de arriba hacia abajo |
| GROUPING SETS | Los elegidos | Combinar niveles específicos |
| CUBE(región, canal) | Detalle, por región, por canal, general | Explorar ambas dimensiones |

Hay un caso menos evidente cuando se combinan varios constructores: pueden aparecer conjuntos repetidos. En PostgreSQL, `GROUP BY GROUPING SETS ((), ())` devuelve dos grupos generales. Si lo que quieres es eliminar **conjuntos repetidos**, `GROUP BY DISTINCT GROUPING SETS ((), ())` devuelve uno. Esta variante no convierte automáticamente el resultado de la consulta en un `SELECT DISTINCT`.

## Compara con UNION ALL sin ocultar diferencias

La [referencia oficial de SELECT](https://www.postgresql.org/docs/18/sql-select.html) explica que agrupar por conjuntos equivale semánticamente a combinar las consultas de agrupación individuales mediante `UNION ALL`. Puedes escribir esas consultas explícitamente, asignar los mismos indicadores a cada rama y utilizarlas como una implementación de referencia para tus pruebas.

```sql title="Dos implementaciones comprobables"
CREATE TEMP VIEW por_rollup AS
SELECT region, canal,
       GROUPING(region, canal) AS mascara,
       COUNT(*) AS ventas, SUM(importe) AS total
FROM ventas_lab
GROUP BY ROLLUP(region, canal);

CREATE TEMP VIEW por_union AS
SELECT region, canal, 0 AS mascara,
       COUNT(*) AS ventas, SUM(importe) AS total
FROM ventas_lab GROUP BY region, canal
UNION ALL
SELECT region, NULL::text, 1,
       COUNT(*), SUM(importe)
FROM ventas_lab GROUP BY region
UNION ALL
SELECT NULL::text, NULL::text, 3,
       COUNT(*), SUM(importe)
FROM ventas_lab;

SELECT COUNT(*) AS diferencias
FROM (
  (SELECT * FROM por_rollup EXCEPT ALL
   SELECT * FROM por_union)
  UNION ALL
  (SELECT * FROM por_union EXCEPT ALL
   SELECT * FROM por_rollup)
) AS d;
```

El contador fue cero. La prueba conserva multiplicidades y verifica ambas direcciones. La implementación manual permite identificar cada rama y resulta útil si estas requieren distintas estructuras de entrada.

¿Por qué no comparar con `EXCEPT` sin `ALL`, o reemplazar `UNION ALL` por `UNION`? Porque las versiones sin `ALL` pueden eliminar duplicados y esconder una diferencia de cardinalidad. Si proyectas solo canal y suma para la venta Andina con canal desconocido, `ROLLUP(canal)` produce dos filas idénticas a simple vista: ambas tienen canal nulo e importe 20. Una representa un detalle, la otra un total. El laboratorio confirmó dos filas en esa proyección y una si introduces `DISTINCT`. La [documentación de operaciones entre conjuntos](https://www.postgresql.org/docs/18/queries-union.html) detalla estas diferencias.

## Qué cambia en el plan de ejecución

Que dos consultas sean equivalentes en significado no obliga a PostgreSQL a ejecutarlas del mismo modo. Puedes inspeccionar ambas vistas con exactamente los mismos datos y estadísticas:

```sql
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, SUMMARY OFF)
SELECT * FROM por_rollup;

EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, SUMMARY OFF)
SELECT * FROM por_union;
```

Estos son los elementos observados del plan en el laboratorio de siete ventas, sobre PostgreSQL 18.7 x86-64 nativo; se omiten costes estimados y otros atributos para facilitar la lectura.

| Elemento observado | ROLLUP | UNION ALL de tres ramas |
| --- | --- | --- |
| Nodo de raíz | MixedAggregate | Append |
| Escaneos secuenciales de la tabla | 1 | 3 |
| Filas por escaneo | 7 | 7 en cada rama |
| Filas de salida | 10 | 10 |

En esa ejecución, `MixedAggregate` manejó las claves por región y canal, por región y el grupo vacío en un mismo nodo. La versión de tres ramas utilizó dos `HashAggregate` y un `Aggregate`. No se utilizó una configuración de optimización especial para forzar los nodos.

:::caution
Esto demuestra el plan elegido para este ejemplo, no una mejora porcentual de rendimiento. Datos voluminosos, orden disponible, índices, distribución de claves y memoria pueden producir otros planes. En una consulta con uniones costosas también importa cuánto trabajo comparte el plan y cuánto materializa.
:::

En informes grandes observa ordenamientos, derrames a archivos temporales, lotes hash y discrepancias entre filas estimadas y reales. Evitar relecturas puede requerir más estado simultáneo para múltiples agrupamientos; mide resultados y luego rendimiento con datos representativos.

La guía de [EXPLAIN ANALYZE y BUFFERS](/posts/postgresql-explain-analyze-buffers/) desarrolla cómo leer estos indicadores. Puedes contrastarla con la [referencia oficial de EXPLAIN](https://www.postgresql.org/docs/18/using-explain.html), que advierte frente a extrapolar planes de tablas pequeñas.

## No confundas los filtros de filas con los filtros de grupo

Para ocultar detalles inferiores a 100 sin alterar los totales, no filtres operaciones con `WHERE`. Aplica una condición posterior a la agregación.

```sql
SELECT region, canal, GROUPING(region, canal) AS mascara,
       SUM(importe) AS total
FROM ventas_lab
GROUP BY ROLLUP(region, canal)
HAVING GROUPING(region, canal) <> 0
       OR SUM(importe) >= 100;
```

Permanecieron cinco filas: web Andina por 150, tres subtotales y el total de 440. Los detalles ocultos siguen incluidos. Si el total debe sumar solo los detalles mostrados, requiere otra consulta.

`WHERE` decide qué filas base participan; `HAVING` decide qué grupos calculados sobreviven. Si además quieres contar solo ventas que cumplan una condición concreta, [FILTER y CASE para agregados](/posts/postgresql-filter-count-case-agregados/) explica cómo modificar la entrada de una medida sin alterar forzosamente todas las demás agrupaciones.

## Una entrada vacía también forma parte del contrato

Prueba el mismo informe con un filtro que no encuentre ventas.

```sql
SELECT GROUPING(region, canal) AS mascara,
       COUNT(*) AS ventas,
       SUM(importe) AS total
FROM ventas_lab
WHERE false
GROUP BY ROLLUP(region, canal);
```

El motor devolvió una sola fila con máscara 3, cero ventas y suma `NULL`. No existen grupos de detalle ni subtotales regionales, pero el conjunto vacío genera la fila general. Las [funciones de agregado de PostgreSQL](https://www.postgresql.org/docs/18/functions-aggregate.html) documentan que, salvo `count`, los agregados como `sum` retornan nulo cuando no tienen entradas.

Si el contrato necesita 0, usa `COALESCE(SUM(importe), 0)` para esa medida. No afecta las dimensiones ni distingue niveles. Un filtro sin operaciones no equivale al conjunto de agrupación vacío, que simplemente omite todas las dimensiones.

## Lista de comprobación antes de entregar el informe

- Conserva `GROUPING(...)` como parte del contrato y documenta el orden de sus argumentos.
- Verifica al menos una dimensión nula real en los datos, además de la fila general.
- Usa un `ORDER BY` explícito que coloque detalles y subtotales de manera reproducible; la agrupación no garantiza el orden de salida.
- Distingue medidas aditivas de promedios y proporciones. No calcules un promedio global promediando los promedios regionales sin considerar sus denominadores.
- Revisa los filtros antes y después de agrupar. Ocultar una fila no necesariamente excluye sus ventas de un total.
- Si la API pagina las filas agrupadas, no supongas que calcular totales desde una página parcial reproduce la consulta completa. Define la granularidad y el alcance del total.
- Comprueba la equivalencia como multiconjunto con `EXCEPT ALL`, no solo comparando el primer resultado de cada consulta.
- Inspecciona el plan de ejecución con tus propios datos antes de cambiar una consulta estable por una sola razón de rendimiento.

El valor de `ROLLUP` y `GROUPING SETS` no se limita a escribir menos código: permiten que la consulta describa explícitamente las granularidades de un informe. Al incluir la máscara y probar datos incompletos, la API conserva el significado de cada resultado desde SQL hasta la última fila que presenta el usuario.
