Si una carpeta vacía significa «filtro general del espacio», una restricción `UNIQUE (espacio, clave, carpeta)` de PostgreSQL permite un duplicado que quizá no esperabas: dos filtros con el mismo espacio, la misma clave y una carpeta `NULL`. Desde PostgreSQL 15 puedes expresar esa regla como `UNIQUE NULLS NOT DISTINCT (espacio, clave, carpeta)`. El filtro general sigue separado de los filtros de carpeta; lo que deja de permitirse es repetir la misma combinación cuando la carpeta no está asignada.

La diferencia se comprobó con cuatro filas sintéticas en PGlite 0.6.3, cuyo motor reportó PostgreSQL 19.0. La versión convencional aceptó dos filtros generales iguales. La restricción nueva rechazó los datos anteriores sin limpiar, un segundo intento de insertar el mismo filtro general y una actualización que habría creado el mismo conflicto. Es una prueba de semántica SQL en una instancia local, no una medición de bloqueos, duración o concurrencia de un servidor compartido.

## Primero define qué significa la ausencia

Imagina que guardas filtros de una aplicación por espacio de trabajo. El mismo nombre de filtro puede aparecer en una carpeta de equipo y en otra de proyectos porque los usuarios llegan a esas vistas por caminos distintos. También puede existir un filtro general del espacio, sin carpeta. El identificador interno de cada fila es un entero; la clave compuesta expresa otra cosa: en esta ruta del producto, ¿cuántos filtros llamados «bandeja» puede encontrar el usuario?

| Espacio | Clave | Carpeta | Relación con uno / bandeja / NULL |
| --- | --- | --- | --- |
| uno | bandeja | NULL | Mismo filtro general; no se puede repetir |
| uno | bandeja | equipo | Filtro de carpeta distinto; puede coexistir |
| dos | bandeja | NULL | Otro espacio; puede coexistir |
| uno | favoritos | NULL | Otra clave; puede coexistir |

La [documentación de restricciones de PostgreSQL 15](https://www.postgresql.org/docs/15/ddl-constraints.html) muestra ambas políticas. Por defecto, en una restricción única los nulos se tratan como distintos. `NULLS NOT DISTINCT` indica que para esa regla no lo son. Si alguna fila de la tabla representa «todavía no sabemos la carpeta», y el negocio necesita guardar muchas filas en ese estado, no deberías convertir ese conjunto de desconocidos en un solo filtro general. Puede ser mejor distinguir el estado pendiente de un alcance general deliberado y restringir solo los registros que ya representan un destino publicado.

La regla mira la combinación completa, no cada columna de forma aislada. Si las tres columnas aceptaran nulos, se aplicaría la política nueva en las tres, no solamente en la última. Por eso el ejemplo declara `espacio` y `clave` obligatorios. La restricción tampoco altera cómo funcionan las comparaciones de una consulta. Aún se busca la carpeta vacía con `IS NULL`. Si recibes un parámetro que admite nulos y quieres comparar la carpeta con él, `carpeta IS NOT DISTINCT FROM $1` describe una igualdad que también considera el caso nulo con nulo. Es un [predicado de comparación](https://www.postgresql.org/docs/18/functions-comparison.html) distinto de cambiar la política de un índice. La expresión no autoriza inferir que el optimizador siempre elegirá el mismo plan que con un `=` para un valor conocido.

## Reproduce el fallo antes de cambiar la definición

Ejecuta el ejemplo en una base desechable, con autocommit. Empieza con una restricción normal y verifica que las cuatro filas se escriben:

```sql
CREATE TABLE filtro (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  espacio text NOT NULL,
  clave text NOT NULL,
  carpeta text,
  CONSTRAINT filtro_scope_old UNIQUE (espacio, clave, carpeta)
);

INSERT INTO filtro (espacio, clave, carpeta)
VALUES ('uno','bandeja',NULL), ('uno','bandeja',NULL),
       ('uno','bandeja','equipo'), ('dos','bandeja',NULL);

SELECT espacio, clave, carpeta, array_agg(id ORDER BY id) AS ids
FROM filtro
GROUP BY espacio, clave, carpeta
HAVING count(*) > 1;
```

En el laboratorio la consulta encontró un solo grupo: `uno, bandeja, NULL`, con los identificadores 1 y 2. `GROUP BY` ya agrupa los nulos de la misma combinación, por eso esta consulta detecta la colisión que la declaración anterior dejaba pasar. Intenta agregar la restricción nueva como una operación aislada; con esos datos debe fallar.

```sql
ALTER TABLE filtro ADD CONSTRAINT filtro_scope
  UNIQUE NULLS NOT DISTINCT (espacio, clave, carpeta);
```

Lo que se observó fue `23505` (violación de unicidad). Si estás en una transacción manual, resuélvela antes de continuar; esperar que la siguiente sentencia arregle una transacción ya abortada complica el diagnóstico. La prueba descartó la fila 2 porque era inventada, equivalente a la 1 y no tenía referencias. **Eso no es una política de saneamiento para una tabla real**: no borres el registro más antiguo o el más reciente solo para que el despliegue pase.

Con los datos artificiales saneados, la operación que sustituyó la regla anterior fue:

```sql
DELETE FROM filtro WHERE id = 2; -- Solo para esta prueba desechable.

ALTER TABLE filtro
  ADD CONSTRAINT filtro_scope
    UNIQUE NULLS NOT DISTINCT (espacio, clave, carpeta),
  DROP CONSTRAINT filtro_scope_old;
```

Repite ahora la inserción `('uno','bandeja',NULL)` y un `UPDATE filtro SET carpeta = NULL WHERE id = 3`, cada uno por separado. Ambas operaciones devolvieron `23505` en la prueba; el filtro de equipo no puede convertirse en un segundo filtro general sin resolver antes qué fila debe sobrevivir. Después, la prueba sí insertó `('uno','favoritos',NULL)` y `('uno','bandeja','otra')`. Estos controles positivos importan: si solo compruebas que una escritura falla, también pasaría tu prueba una regla demasiado amplia que prohibiera todos los filtros generales posteriores.

## Prepara la migración como una decisión de datos

Antes de reemplazar una restricción, genera un inventario de los grupos que van a colisionar. En la tabla de prueba usamos `array_agg` para inspeccionar los identificadores. Si el conjunto puede ser grande, empieza por contar los grupos y cuántas filas hay en cada uno; inspecciona luego los identificadores de un grupo por vez. Un arreglo agregado con millones de elementos no mejora la revisión. Incluye la definición real de la clave y el mismo criterio que vas a imponer: una consulta de diagnóstico que omite una columna podría inventar miles de conflictos, y una que ignora los grupos con nulos ocultaría justo el fallo que buscas.

Para los filtros generales duplicados, compara el contenido y las referencias antes de elegir quién sobrevive. Dos filtros con la misma clave pueden tener criterios de búsqueda distintos. Si uno lo usa una vista guardada y otro un enlace compartido, conservar cualquiera sin revisar rompe una expectativa diferente. Lleva a revisión un ejemplo de cada grupo conflictivo y separa los casos que se pueden combinar automáticamente de los que requieren renombrar, cambiar de alcance o consultar al dueño del dato. Un alta de prueba sin dependencias sirve para comprobar la sintaxis; no representa ninguna de esas decisiones.

Si la tabla es pequeña y hay una ventana controlada, reemplazar la restricción en una transacción es más directo. Considera que `ALTER TABLE` puede necesitar un bloqueo fuerte y amplía el trabajo si además metes un saneamiento costoso en la misma transacción. Un análisis previo tampoco es una garantía: el escritor antiguo todavía puede crear duplicados entre el diagnóstico y la nueva regla. Coordina los escritores y prueba una inserción entre fases con dos sesiones en un servidor de ensayo. No confíes en un chequeo de aplicación que hace primero un `SELECT` y después un `INSERT` sin una protección de base de datos: dos solicitudes pueden observar al mismo tiempo que no existe un filtro.

Para una tabla grande y sin particiones, considera construir primero un índice único concurrentemente y adjuntarlo después como restricción. Es un recorrido de migración para evaluar, no una corrida de carga realizada en este artículo:

```sql
-- Fuera de un bloque de transacción:
CREATE UNIQUE INDEX CONCURRENTLY filtro_scope_idx
  ON filtro (espacio, clave, carpeta) NULLS NOT DISTINCT;

-- Después de confirmar que el índice está válido:
ALTER TABLE filtro
  ADD CONSTRAINT filtro_scope UNIQUE USING INDEX filtro_scope_idx,
  DROP CONSTRAINT filtro_scope_old;
```

Según [CREATE INDEX](https://www.postgresql.org/docs/18/sql-createindex.html), el modo concurrente permite que continúen las escrituras, pero hace dos recorridos y espera transacciones que podrían interferir. Un conflicto puede dejar un índice inválido. No repitas a ciegas con `IF NOT EXISTS`: tener un objeto con el nombre esperado no demuestra que se creó correctamente. Inspecciona `indisvalid`, `indisready` y `indnullsnotdistinct` en [pg_index](https://www.postgresql.org/docs/18/catalog-pg-index.html), junto con la definición del índice. Un índice único inválido tras ciertas fases incluso puede seguir imponiendo unicidad. Verifica el estado y sigue un plan explícito de retiro o reconstrucción antes de acomodar el script a ese resultado.

El [manual de ALTER TABLE](https://www.postgresql.org/docs/18/sql-altertable.html) exige que el índice al que se adjunta la restricción sea B-tree con orden por defecto, sin expresiones ni predicado. La segunda fase todavía necesita modificar la tabla y puede esperar por un bloqueo; la primera no convierte todo el proceso en libre de bloqueos. Revisa que el ejecutor de migraciones no envuelva la primera sentencia en una transacción. También busca clientes que usen el nombre de la restricción anterior, y comprueba dependencias o referencias de esquema antes de quitarla: el reemplazo no es una razón para forzar un `CASCADE`.

## Elige qué hacer cuando la base detecta el conflicto

Para una pantalla que administra filtros, lo normal es que un segundo nombre en el mismo alcance sea un error de negocio. Interpreta el SQLSTATE y el nombre de la restricción correspondiente antes de mostrar «Ya existe un filtro general con ese nombre»; tu tabla puede tener otras reglas de unicidad que necesiten un texto distinto. No conviertas todas las violaciones en éxito: puede que el operador quisiera una configuración diferente para el filtro y no se haya guardado.

Si un instalador únicamente quiere crear un filtro predeterminado al arrancar, la repetición del alta no siempre es un error. El [comando INSERT](https://www.postgresql.org/docs/18/sql-insert.html) permite orientar el comportamiento a esa restricción:

```sql
INSERT INTO filtro (espacio, clave, carpeta)
VALUES ('uno', 'bandeja', NULL)
ON CONFLICT ON CONSTRAINT filtro_scope DO NOTHING
RETURNING id;
```

En el laboratorio devolvió cero filas. Eso significa «esta sentencia no insertó un filtro», no «la fila previa tiene necesariamente la configuración que esperaba tu proceso». Si el solicitante precisa ese identificador o debe validar atributos, resuelve ese caso de manera explícita. No cambies a `DO UPDATE` solo para conseguir un `RETURNING` sin revisar qué comportamiento quieres: puedes convertir una operación que no debía tocar la fila existente en una escritura observable para otras sesiones o para disparadores de actualización.

## Alternativas cuando el nulo no representa lo que necesitas

Si la carpeta debe existir para cualquier filtro, `NOT NULL` y una restricción única normal son más sencillos: eliminan la opción de guardar una ausencia y la aplicación no necesita interpretarla. Si los filtros generales tienen reglas, permisos y ciclo de vida propios, otra posibilidad es separarlos en una tabla. Ganas un modelo más explícito y una clave más simple allí; pagas con más caminos de escritura, consultas combinadas y una migración mayor. Úsalo cuando esa separación ya tenga sentido para el producto, no solo para evitar sintaxis de una versión de PostgreSQL.

En versiones anteriores a 15, para **una sola** columna nullable puedes conservar el índice convencional para las carpetas concretas y sumar un índice único sobre `(espacio, clave) WHERE carpeta IS NULL`. Es una forma de declarar la excepción sin inventar un valor especial. Si en el futuro aparecen dos columnas nullable con políticas independientes, añadir combinaciones de índices parciales puede volverse difícil de mantener. Un índice con `COALESCE` y un sustituto fijo también puede funcionar, pero solo si ese sustituto jamás se confunde con datos válidos y la restricción que lo reserva se mantiene junto a la definición. Usar la cadena vacía por conveniencia corrige un caso mientras mezcla dos valores que tu producto quizás distingue.

En una revisión de esquema, prueba juntos tres casos: el duplicado nulo exacto debe rechazarse, otra carpeta para el mismo nombre debe coexistir y otro espacio también debe poder guardar su filtro general. Luego valida el camino de actualización al cambiar de carpeta. Esa combinación confirma qué ausencia consideras una clave real sin convertir todos los nulos en una sola categoría de negocio.

Una restricción de unicidad también complementa el diseño de [operaciones HTTP idempotentes](/posts/idempotencia-http-post-spring-postgresql/), pero no reemplaza la lógica de identificar qué solicitud se repite. En otro sistema, una clave ausente podría significar que la operación no participa en deduplicación. Aquí significa un filtro general dentro de un espacio y sí forma parte de la identidad. Explicita esa interpretación antes de cambiar una restricción compartida con otras funciones.

## Fuentes

- [PostgreSQL 15: restricciones](https://www.postgresql.org/docs/15/ddl-constraints.html)
- [PostgreSQL 18: predicados de comparación](https://www.postgresql.org/docs/18/functions-comparison.html)
- [PostgreSQL 18: CREATE INDEX](https://www.postgresql.org/docs/18/sql-createindex.html)
- [PostgreSQL 18: ALTER TABLE](https://www.postgresql.org/docs/18/sql-altertable.html)
- [PostgreSQL 18: catálogo pg_index](https://www.postgresql.org/docs/18/catalog-pg-index.html)
- [PostgreSQL 18: INSERT](https://www.postgresql.org/docs/18/sql-insert.html)
