Dos solicitudes reservan la sala 7. La primera pide de 09:00 a 10:00; la segunda, de 09:30 a 10:30. Ambas tienen claves distintas si usas `UNIQUE (resource_id, starts_at, ends_at)`, pero están prometiendo la misma sala durante media hora. Para impedirlo en PostgreSQL, representa el horario con `tstzrange` y agrega `EXCLUDE USING gist (resource_id WITH =, slot WITH &&)`. La igualdad identifica el recurso y `&&` detecta si los horarios comparten algún instante. Si cancelar libera la sala, aplica la restricción solo a las reservas confirmadas.

Probamos esta decisión con datos sintéticos en Node.js 24.24.0 y PGlite 0.6.3, que informó PostgreSQL 19.0. La restricción única ordinaria aceptó los dos horarios. La exclusión rechazó el choque, dejó reservar la sala a partir de las 10:00 y permitió el mismo horario en otra sala. También comprobamos cancelación, reactivación, intervalos vacíos, extremos infinitos y representaciones diferentes del mismo instante. Fue una prueba secuencial en una instancia en memoria: no midió rendimiento, ni comportamiento con dos sesiones de un servidor real.

## Define el límite antes de elegir el índice

Una reserva de 09:00 a 10:00 ocupa el intervalo `[09:00, 10:00)`: incluye las 09:00 y excluye las 10:00. La siguiente puede empezar exactamente cuando termina la anterior. Con ambos extremos inclusivos, las dos compartirían el instante de las 10:00. Restar un segundo para evitarlo crea otro problema: si la base almacena fracciones de segundo, no estás expresando el límite, sino desplazándolo. Usa el extremo exclusivo desde el modelo y conserva el fin que verá la persona en el calendario.

La adyacencia no implica necesariamente que el recurso ya se pueda entregar. Si una sala necesita diez minutos de limpieza, define dos conceptos: lo que el cliente reservó y lo que se bloquea en la agenda. La exclusión debe proteger el intervalo de bloqueo. En cambio, si el tiempo de montaje se cobra dentro de la reserva, la duración visible podría incluirlo. No resuelvas una política de negocio cambiando el significado de `[)` solo en la interfaz.

Para reservas de horas concretas usa `tstzrange`, con extremos `timestamptz`. `09:00-05:00` y `14:00Z` son el mismo instante. PostgreSQL no conserva como parte del valor el identificador de la zona original; la representación al consultar depende de la zona de la sesión. Si planificas horarios recurrentes de cada sede, guarda por separado la zona IANA y la regla local, y materializa cada ocurrencia en instantes antes de reservar. Si el negocio alquila por días civiles y no por horas, considera `daterange`: es otro contrato, no un redondeo de UTC. La [documentación de fechas y horas](https://www.postgresql.org/docs/18/datatype-datetime.html) explica esta diferencia.

Pide un inicio y un fin no nulos. Un extremo nulo en el constructor significa un rango sin límite, no una hora por diligenciar. Además, con `[)`, una duración cero produce un rango vacío y un rango vacío no se solapa con otro. Por eso la exclusión no reemplaza la condición `starts_at < ends_at`. Si la API no admite ningún extremo infinito, compruébalo explícitamente: PostgreSQL distingue los valores especiales de timestamp infinito de un límite omitido del rango.

## Construye la restricción en el esquema

Guarda esto como `schema.sql` en un directorio de prueba. El rango es una columna generada para que un cliente no pueda enviar un horario y guardar otro rango por error. Se almacena en la tabla y se recalcula cuando cambian las fechas. En una tabla con múltiples organizaciones y números de sala reutilizados, agrega también la organización a la exclusión con igualdad, salvo que el identificador de sala ya sea global.

```sql title="schema.sql"
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE booking (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  resource_id integer NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'confirmed',
  slot tstzrange GENERATED ALWAYS AS
    (tstzrange(starts_at, ends_at, '[)')) STORED,
  CONSTRAINT booking_finite_time CHECK (
    isfinite(starts_at) AND isfinite(ends_at) AND starts_at < ends_at
  ),
  CONSTRAINT booking_valid_status CHECK (status IN ('confirmed', 'cancelled')),
  CONSTRAINT booking_no_overlap
    EXCLUDE USING gist (resource_id WITH =, slot WITH &&)
    WHERE (status = 'confirmed')
);
```

GiST es el método de índice de la restricción. PostgreSQL tiene soporte para indexar rangos por solapamiento; la extensión [`btree_gist`](https://www.postgresql.org/docs/18/btree-gist.html) aporta la clase de operador que permite comparar también el entero `resource_id` con igualdad en ese mismo GiST. No necesitas crear un segundo GiST idéntico para activar la regla. Una consulta que solo liste la agenda ordenada por inicio es un problema distinto: revisa su plan antes de decidir si necesita un B-tree adicional.

El `WHERE` forma parte de la restricción, no de una consulta de la aplicación. Una fila cancelada queda en el historial sin impedir otra reserva. Volverla a confirmar reintroduce la fila en la regla y puede fallar aunque no cambien las fechas. Si tu producto tiene apartados provisionales que sí ocupan la sala, inclúyelos explícitamente en el conjunto de estados bloqueantes. No intentes poner `now()` en el predicado para que el mero paso del tiempo libere una fila: el predicado del índice requiere expresiones inmutables. Toca hacer una transición de estado al expirar el apartado, y vigilar el retraso de ese proceso.

## Repite la prueba: choque, adyacencia y reactivación

Ejecuta el ejemplo en un directorio aislado, al lado de `schema.sql`. No apunta a un servidor ni reutiliza la base de otra aplicación. En PGlite se carga el módulo extendido al abrir la instancia y después se habilita con SQL. En PostgreSQL servidor, confirma que el proveedor ofrece la extensión y que el rol de migraciones puede instalarla. Es un requisito de despliegue, no un permiso que deba recibir cada conexión de la API.

```bash
npm init --yes
npm install --save-exact @electric-sql/pglite@0.6.3
node verify.mjs
```

```js title="verify.mjs"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
const db = await PGlite.create({ extensions: { btree_gist } });
try {
  console.log((await db.query("SELECT version()")).rows[0].version);
  await db.exec(readFileSync(new URL("./schema.sql", import.meta.url), "utf8"));
  await db.exec(`
    CREATE TABLE naive (
      resource_id integer NOT NULL,
      starts_at timestamptz NOT NULL,
      ends_at timestamptz NOT NULL,
      UNIQUE (resource_id, starts_at, ends_at)
    );
    INSERT INTO naive
      VALUES (7, '2026-12-22 09:00-05', '2026-12-22 10:00-05'),
             (7, '2026-12-22 09:30-05', '2026-12-22 10:30-05');
  `);
  assert.equal((await db.query("SELECT * FROM naive")).rows.length, 2);
  console.log("UNIQUE accepted both overlapping rows");
  const t = (hhmm, offset = "-05:00") => `2026-12-22T${hhmm}:00${offset}`;
  const add = (resource_id, starts, ends, status = "confirmed") =>
    db.query(`
      INSERT INTO booking (resource_id, starts_at, ends_at, status)
      VALUES ($1, $2, $3, $4) RETURNING id
    `, [resource_id, starts, ends, status]);
  const fail = async (promise, code, constraint) => {
    await assert.rejects(promise, e => {
      assert.equal(e.code, code);
      assert.equal(e.constraint, constraint);
      console.log(code, constraint);
      return true;
    });
  };

  const initial = await add(7, t("09:00"), t("10:00"));
  await fail(add(7, t("09:30"), t("10:30")), "23P01", "booking_no_overlap");
  await add(7, t("10:00"), t("11:00"));
  await add(8, t("09:30"), t("10:30"));
  await fail(add(7, t("14:00", "Z"), t("15:00", "Z")), "23P01", "booking_no_overlap");
  await fail(add(7, t("12:00"), t("12:00")), "23514", "booking_finite_time");
  await fail(add(7, t("12:00"), "infinity"), "23514", "booking_finite_time");
  const cancelled = await add(7, t("09:30"), t("10:30"), "cancelled");
  await fail(db.query("UPDATE booking SET status = 'confirmed' WHERE id = $1", [cancelled.rows[0].id]), "23P01", "booking_no_overlap");
  await db.query("UPDATE booking SET status = 'cancelled' WHERE id = $1", [initial.rows[0].id]);
  await add(7, t("09:30"), t("10:00"));
  const result = await db.query("SELECT resource_id, status, count(*)::int AS total FROM booking GROUP BY 1, 2 ORDER BY 1, 2");
  assert.deepEqual(result.rows, [
    { resource_id: 7, status: "cancelled", total: 2 },
    { resource_id: 7, status: "confirmed", total: 2 },
    { resource_id: 8, status: "confirmed", total: 1 },
  ]);
  console.table(result.rows);
} finally {
  await db.close();
}
```

El control inserta exactamente dos filas en `naive` y demuestra que cambiar el inicio y el fin basta para pasar el `UNIQUE` ordinario. Después se prueba la regla de la agenda: la reserva de 09:30 no entra en la sala 7, la que arranca a las 10:00 sí, y usar la sala 8 conserva una agenda independiente. El intento que usa `14:00Z` tampoco entra: compararlo como texto con `09:00-05:00` sería incorrecto. La comparación se hace sobre el valor temporal.

El rango vacío y el extremo infinito obtuvieron `23514` para `booking_finite_time`. El choque y la reactivación obtuvieron `23P01` para `booking_no_overlap`. La prueba terminó con dos confirmadas y dos canceladas en la sala 7, más una confirmada en la sala 8. En particular, confirmar la fila cancelada no la modificó al fallar. Y cancelar la primera reserva abrió de nuevo el tramo 09:30–10:00, pero no la hora siguiente: no se liberó más tiempo del que correspondía.

No todas las entradas inválidas van a producir el mismo error. Si el extremo inferior es posterior al superior, el constructor del rango puede fallar antes de que se evalúe la condición de la tabla. Si la API quiere dar una explicación consistente para intervalos invertidos, valida también los parámetros de entrada. Esta validación ayuda al usuario; no sustituye las restricciones de los datos persistidos.

## Busca disponibilidad para orientar, no para confirmar

Para mostrar a una persona el horario ocupado, consulta las reservas confirmadas que solapan exactamente con el intervalo que está explorando. Reutilizar `&&` y el mismo predicado evita que la pantalla y el esquema usen diferentes convenciones en el borde.

```sql
SELECT id, starts_at, ends_at
FROM booking
WHERE resource_id = $1
  AND status = 'confirmed'
  AND slot && tstzrange($2::timestamptz, $3::timestamptz, '[)')
ORDER BY starts_at;
```

Una respuesta sin filas solo describe lo visible cuando se consultó. Entre leer y confirmar, otra persona puede reservar. Con `READ COMMITTED`, dos transacciones que solo hacen `SELECT` antes de insertar podrían observar la agenda vacía si ninguna confirmó todavía. Meter el par de operaciones en una transacción normal no transforma esa lectura en un bloqueo sobre el hueco. Y añadir `FOR UPDATE` a una consulta que no encontró filas no bloquea una fila inexistente. Si se usa una lectura previa, toma el `INSERT` o el `UPDATE` de confirmación como la decisión final.

En una API que escribe dentro de una transacción explícita, captura el error, revierte la transacción o el punto de guardado correspondiente y responde a continuación. Una traducción posible para `23P01` de `booking_no_overlap` es HTTP 409 con un identificador funcional estable, por ejemplo, `BOOKING_SLOT_TAKEN`. Refresca la disponibilidad para proponer otra hora. Lee el código SQLSTATE y el nombre de la restricción del driver, no parsees el texto del error: puede cambiar con el idioma. Tampoco envíes a la interfaz el detalle crudo; podría incluir el rango de otra reserva. Los [códigos de error de PostgreSQL](https://www.postgresql.org/docs/18/errcodes-appendix.html) separan violaciones de integridad de fallos transitorios de concurrencia. Reintentar ciegamente el mismo horario ocupado no es lo mismo que reintentar una transacción que recibió `40001`.

Una petición repetida después de perder la respuesta también puede encontrar el intervalo ocupado, incluso si creó ella misma la reserva. Eso no hace a la exclusión una solución de idempotencia. Si el producto necesita distinguir “este pedido ya se procesó” de “otra reserva ganó el horario”, persiste una clave de idempotencia aparte. La [guía sobre idempotencia HTTP con Spring y PostgreSQL](https://blog.osmanjimenez.dev/posts/idempotencia-http-post-spring-postgresql/) desarrolla ese otro contrato.

## Audita las filas históricas antes de activar la exclusión

En un esquema nuevo el cambio es pequeño; en una agenda existente importa cómo llegas a un estado consistente. Primero identifica filas con extremos ausentes, iguales, invertidos o infinitos y estados fuera del contrato. No las arregles con una regla masiva como “conserva la reserva más nueva”: quizá la más antigua ya tiene una confirmación válida. Pide al negocio una decisión explícita, conserva una traza de la corrección y separa los errores de carga de los solapamientos reales.

Después, sobre filas reparadas, esta consulta detecta parejas incompatibles aun si la tabla todavía no tiene `slot`. La desigualdad sobre los identificadores evita reportar cada pareja dos veces. Las comparaciones estrictas sobre los extremos preservan la adyacencia. Prueba primero en una copia o limita la auditoría a un conjunto de recursos: una unión contra la misma tabla con muchos choques puede producir un resultado grande.

```sql
SELECT a.resource_id, a.id AS booking_a, b.id AS booking_b
FROM booking AS a
JOIN booking AS b
  ON a.resource_id = b.resource_id
 AND a.id < b.id
 AND a.starts_at < b.ends_at
 AND b.starts_at < a.ends_at
WHERE a.status = 'confirmed' AND b.status = 'confirmed'
ORDER BY a.resource_id, a.id, b.id;
```

No confundas un resultado vacío en una copia con una migración lista para cualquier horario. En PostgreSQL 18, [`ALTER TABLE`](https://www.postgresql.org/docs/18/sql-altertable.html) no admite `NOT VALID` para agregar una exclusión; tampoco puedes asociarle por la vía de `USING INDEX` un GiST construido aparte como si fuera un B-tree único. Ensaya el cambio con un volumen de datos representativo. Evalúa el tiempo de bloqueo, la construcción del índice y el costo de añadir la columna generada almacenada; puedes comparar con una exclusión sobre una expresión si quieres evitar guardar el rango como columna. Decide cómo coordinar escrituras durante la migración y pon un límite a la espera de bloqueo. Si una fila incompatible aparece entre la auditoría y la operación DDL, la migración debe fallar en vez de fingir que se activó.

La prueba del artículo no midió ese despliegue. Como seguimiento en un servidor desechable, prepara dos sesiones con la tabla vacía. En A, arranca una transacción, inserta 09:00–10:00 para la sala 7 y déjala abierta. En B, intenta insertar 09:30–10:30 para la misma sala. Con el primer cambio aún sin confirmar, observa la espera y anota el resultado al confirmar A; B no debe quedar con una segunda reserva confirmada. Repite con datos nuevos y revierte A en lugar de confirmarla: B debería poder entrar sin el conflicto anterior. Verifica el estado con una tercera lectura después de resolver ambas transacciones. Si configuras un tiempo máximo de espera, distingue un timeout de la violación de exclusión. Son pasos propuestos, no un ensayo de concurrencia realizado aquí.

## Cuándo elegir otra opción

Si el recurso se vende exclusivamente en casillas de duración fija y alineadas, una clave única por recurso y casilla expresa bien la regla. La ventaja es un esquema simple y una consulta que puede usar B-tree. Una reserva que ocupa varias casillas debe reclamar todas en una transacción y no dejar una parte confirmada si falla la última. Esa opción pierde atractivo si necesitas intervalos arbitrarios o añadir un margen variable de preparación. Un `UNIQUE (resource_id, starts_at, ends_at)` no convierte por sí solo intervalos arbitrarios en casillas. La guía de [unicidad y nulos](https://blog.osmanjimenez.dev/posts/postgresql-unique-nulls-not-distinct/) trata otro eje: qué valores cuentan como iguales, no qué intervalos se intersectan.

Desde PostgreSQL 18, [`UNIQUE (resource_id, slot WITHOUT OVERLAPS)`](https://www.postgresql.org/docs/18/sql-createtable.html) es una alternativa declarativa si toda fila está sujeta a la regla temporal. Requiere un rango o multirrango y no admite uno vacío; GiST y las clases apropiadas siguen formando parte del mecanismo. Es una buena opción si separas reservas vigentes de historial y quieres expresar una clave temporal. Cuando las canceladas se quedan en la misma tabla, el predicado del `EXCLUDE` expresa la diferencia en una sola definición. Y si permites vender tres cupos simultáneos en lugar de exclusividad, ninguna de estas dos reglas calcula la capacidad: tendrás que modelar unidades reservables o controlar el agregado con otra estrategia transaccional.

Mantén la consulta previa de la agenda para orientar al usuario, la escritura protegida como fuente de verdad y el nombre de la restricción como parte del contrato de manejo de errores. Antes de pasar a producción, confirma que se cumplan los tres casos que definen este modelo: dos reservas simultáneas de la misma sala no pueden persistir juntas, las adyacentes no se rechazan y cancelar libera solo el intervalo correcto.

## Fuentes y referencias

- [PostgreSQL 18: tipos rango y restricciones](https://www.postgresql.org/docs/18/rangetypes.html)
- [PostgreSQL 18: CREATE TABLE, EXCLUDE y WITHOUT OVERLAPS](https://www.postgresql.org/docs/18/sql-createtable.html)
- [PostgreSQL 18: extensión btree_gist](https://www.postgresql.org/docs/18/btree-gist.html)
- [PostgreSQL 18: tipos de fecha y hora](https://www.postgresql.org/docs/18/datatype-datetime.html)
- [PostgreSQL 18: códigos SQLSTATE](https://www.postgresql.org/docs/18/errcodes-appendix.html)
- [PostgreSQL 18: ALTER TABLE y restricciones](https://www.postgresql.org/docs/18/sql-altertable.html)
- [PostgreSQL 18: niveles de aislamiento](https://www.postgresql.org/docs/18/transaction-iso.html)
- [PGlite: extensiones incorporadas y btree_gist](https://pglite.dev/extensions/)
