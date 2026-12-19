Si intentas registrar una etiqueta que ya existe con `INSERT ... ON CONFLICT DO NOTHING RETURNING id`, PostgreSQL no devuelve una fila con el identificador existente. El resultado está vacío. Eso no significa que el identificador no exista: significa que la sentencia no insertó ninguna fila.

La solución depende de lo que deba ocurrir en caso de conflicto. Si realmente necesitas modificar la etiqueta, utiliza `DO UPDATE`. Si solo necesitas recuperar su identificador sin tocarla, evita una actualización ficticia. En PostgreSQL 18 y versiones anteriores puedes separar la inserción de una lectura posterior, teniendo en cuenta el aislamiento de la transacción. PostgreSQL 19 incorpora además `ON CONFLICT DO SELECT`, que permite obtener o crear la fila directamente.

En este artículo probamos las tres acciones en un motor local PGlite 0.6.3, cuya consulta `version()` identificó PostgreSQL 19.0, con datos sintéticos. El ejercicio comprueba qué filas devuelve cada operación, qué sucede con un disparador de actualización y qué valores permanecen en la tabla. No es una medición de rendimiento ni una prueba de concurrencia multiusuario.

## Por qué el conflicto no borra el identificador

Considera un catálogo de etiquetas reutilizadas por muchos documentos. Cada etiqueta tiene un identificador interno, pero la clave por la que la aplicación reconoce duplicados es su slug. Dos documentos distintos pueden compartir la etiqueta de audio; sus referencias apuntan al mismo registro sin tener que repetir el nombre de la etiqueta en cada documento.

La restricción única tiene una función distinta a la clave primaria. El identificador distingue una fila de todas las demás y el slug impide crear dos filas que representen la misma entidad lógica en este ejemplo. No conviene buscar por la descripción visible, porque el texto de presentación podría cambiar mientras que el slug continúa identificando la etiqueta.

Al escribir `ON CONFLICT (slug)` indicas qué conflicto debes tratar como alternativa a la inserción. Si otro dato provoca una infracción distinta, no quieres ignorarla y devolver una referencia equivocada. Evita omitir ese objetivo de conflicto en este caso: necesitas saber exactamente qué propiedad identifica la fila que vas a recuperar.

`RETURNING` tampoco es una cláusula de búsqueda. Describe el resultado de las filas que participan efectivamente en la acción. Con `DO NOTHING` las filas omitidas no entran en ese resultado. Con `DO UPDATE` pueden entrar las filas nuevas y las modificadas. Con `DO SELECT`, disponible desde la versión 19, también pueden entrar las filas seleccionadas al resolver el conflicto.

## Un laboratorio para observar las diferencias

Instala una versión fija del motor, por ejemplo en una carpeta temporal:

```bash
npm init -y
npm install --save-exact @electric-sql/pglite@0.6.3
```

La siguiente preparación contiene la clave única y una revisión entera. Un disparador de fila incrementa esa revisión cada vez que se ejecuta una actualización sobre la etiqueta, incluso si llega una asignación que conserva el mismo slug.

```js
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
const q = async (sql, args = []) =>
  (await db.query(sql, args)).rows;

console.log(await q('SELECT version()'));

await db.exec(`
CREATE TABLE tags (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slug text UNIQUE NOT NULL,
  label text NOT NULL,
  revision integer NOT NULL DEFAULT 1
);

CREATE FUNCTION bump_revision() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.revision := OLD.revision + 1;
  RETURN NEW;
END $$;

CREATE TRIGGER track_update BEFORE UPDATE ON tags
FOR EACH ROW EXECUTE FUNCTION bump_revision();
`);
```

Guarda el código en un archivo con extensión `.mjs`. Añade los bloques de las siguientes secciones en orden y termina con `await db.close()`. Para reproducir solamente los casos anteriores a `DO SELECT` también puedes ejecutar las consultas en una base PostgreSQL 18 ya instalada. Esa última prueba en la versión 18 no formó parte del laboratorio.

La revisión es un recurso deliberadamente visible para detectar un efecto secundario. Una aplicación real puede usar disparadores para mantener una fecha de modificación, preparar un historial o verificar otras condiciones. Que los cambios no sean visibles en el slug no es suficiente para considerar que la operación carece de efectos.

### Omitir el duplicado y recuperar después la fila

La primera inserción recibe la clave audio. PostgreSQL genera el identificador y aplica la revisión por defecto. Una petición posterior intenta registrar el mismo slug con una descripción distinta.

```js
const skip = `
  INSERT INTO tags(slug,label) VALUES ($1,$2)
  ON CONFLICT (slug) DO NOTHING
  RETURNING id,label,revision
`;

console.log(await q(skip, ['audio', 'Audio']));
console.log(await q(skip, ['audio', 'Otra etiqueta']));
console.log(await q(
  'SELECT id,label,revision FROM tags WHERE slug=$1',
  ['audio']
));
```

Salida observada:

```text
[{id:1,label:"Audio",revision:1}]
[]
[{id:1,label:"Audio",revision:1}]
```

La segunda petición no sustituyó el texto por Otra etiqueta. Después de la lectura independiente recuperamos el identificador original y verificamos que la revisión permanece intacta. Un resultado vacío en la inserción se convierte en una rama explícita del programa: hay que resolver la referencia antes de continuar.

La forma más útil de comunicar ese comportamiento es distinguir el registro nuevo del registro reutilizado. Si tu API devuelve un objeto con el identificador y la decisión adoptada, el cliente no necesita deducirla de un valor nulo que también podría representar un error. No confundas una consulta que devuelve cero filas con una consulta que devuelve una única fila cuyas columnas son nulas.

### Actualizar para recuperar el ID, aunque no cambie el dato

Una alternativa que suele aparecer en soluciones de una sola consulta es asignar a una columna su valor actual. La expresión parece preservar todo: solo se altera el camino que recorre el motor para devolver la fila.

```js
const noop = `
  INSERT INTO tags AS t(slug,label) VALUES ($1,$2)
  ON CONFLICT (slug) DO UPDATE SET slug=t.slug
  RETURNING id,label,revision
`;

console.log(await q(noop, ['audio', 'Otra etiqueta']));
```

Salida observada:

```text
[{id:1,label:"Audio",revision:2}]
```

El identificador y el texto siguen siendo los mismos, pero la revisión subió. La sentencia no es una lectura: llegó al disparador de actualización. La revisión hace visible que la actualización se ejecutó.

En un PostgreSQL convencional eso también puede implicar trabajo de escritura, bloqueo de la fila, gestión de versiones antiguas de registros o actividad de replicación. No hemos medido bytes escritos, tiempos ni consumo; el coste dependerá de la tabla, sus índices, la frecuencia de conflictos y su configuración. Lo importante es no asumir que la ausencia de una modificación aparente elimina ese trabajo.

Otro problema aparece cuando conservas el valor existente por conveniencia, pero el usuario realmente solicitó reemplazarlo: terminarías entregando una fila que parece confirmar la edición y que todavía contiene el dato anterior. Una consulta que combina obtener y actualizar necesita expresar qué parte del contenido es modificable. La clave de identidad de la etiqueta no debería cambiar accidentalmente durante una operación cuyo propósito es referenciarla.

### Actualizar solamente cuando existe una diferencia

Si la operación legítima es cambiar el texto de presentación, puedes comparar el valor actual con el propuesto. La referencia `EXCLUDED` permite utilizar la fila que se intentaba insertar, separándola de la fila cuyo slug ya existe.

```js
const update = `
  INSERT INTO tags AS t(slug,label) VALUES ($1,$2)
  ON CONFLICT (slug) DO UPDATE
  SET label=EXCLUDED.label
  WHERE t.label IS DISTINCT FROM EXCLUDED.label
  RETURNING id,label,revision
`;

console.log(await q(update, ['audio', 'Audio digital']));
console.log(await q(update, ['audio', 'Audio digital']));
```

Salida observada:

```text
[{id:1,label:"Audio digital",revision:3}]
[]
```

La primera actualización modifica el texto y la revisión aumenta. La segunda detecta que no es necesario volver a escribir el mismo texto; en consecuencia, no hay una fila en el resultado. El `WHERE` pertenece a la acción de resolución del conflicto: no convierte la actualización omitida en una selección.

`IS DISTINCT FROM` resulta práctico si una columna puede contener valores nulos, porque distingue entre dos valores idénticos, uno nulo y otro no nulo, o dos nulos. En nuestro esquema el texto es obligatorio, pero esta expresión permite trasladar la decisión a columnas opcionales sin depender de una comparación que podría producir un resultado desconocido.

La documentación de PostgreSQL advierte además que el conflicto puede bloquear una fila incluso si el filtro de actualización termina descartándola. Por tanto, el resultado vacío no es evidencia de que no se adquirió ningún bloqueo.

## Una sola consulta con CTE: cuándo sí devuelve el ID

Para servidores sin la acción `DO SELECT`, otra forma consiste en combinar los resultados de la inserción con una lectura de la tabla. Una expresión común de tabla guarda temporalmente el resultado de la operación de escritura; la consulta exterior usa ese resultado si existe o busca la etiqueta anterior si la inserción no se produjo.

```js
const cte = `
  WITH ins AS (
    INSERT INTO tags(slug,label) VALUES ($1,$2)
    ON CONFLICT (slug) DO NOTHING
    RETURNING id,label,revision
  )
  SELECT * FROM ins
  UNION ALL
  SELECT id,label,revision FROM tags
  WHERE slug=$1 AND NOT EXISTS (SELECT 1 FROM ins)
`;

console.log(await q(cte, ['audio', 'Audio nuevo']));
console.log(await q(cte, ['video', 'Vídeo']));
```

Salida observada:

```text
[{id:1,label:"Audio digital",revision:3}]
[{id:7,label:"Vídeo",revision:1}]
```

Para una fila preexistente y ya visible, recuperamos sus valores sin disparar la actualización. Para una fila nueva, recuperamos los valores devueltos por la inserción. El `NOT EXISTS` impide utilizar la búsqueda alternativa si ya tenemos el resultado. La comunicación entre el bloque que escribe y el que consulta sucede mediante las filas de `RETURNING`, no suponiendo que la nueva fila será visible al escanear la tabla dentro de la misma sentencia.

No obstante, este ejemplo es secuencial. Una CTE no implica que todas las posibles ejecuciones concurrentes devuelvan exactamente una fila. El siguiente análisis explica por qué no debemos elevar esas dos salidas a una garantía general.

## Qué cambia con dos conexiones simultáneas

Imagina dos transacciones que quieren crear el mismo slug en el nivel de aislamiento Read Committed. La primera inserta la etiqueta sin confirmar todavía. La segunda empieza su consulta mientras ese cambio no está confirmado.

1. La consulta de la segunda transacción toma una instantánea en la que no aparece la etiqueta de la primera.
2. Su intento de insertar encuentra un posible conflicto de unicidad. Debe esperar a saber si la otra transacción confirma o revierte.
3. Si la primera confirma, la segunda puede seguir la acción `DO NOTHING`. La restricción se respeta aunque la fila recién confirmada no fuera visible para su instantánea original.
4. Si una CTE intenta entonces buscar esa etiqueta utilizando la misma instantánea de su sentencia, tampoco tiene por qué verla. No hay resultado ni en la inserción ni en la lectura alternativa.

Este caso límite se deduce de las reglas documentadas de Read Committed y las CTE con modificaciones. No se simuló con dos conexiones en el laboratorio.

Separar ambos pasos permite que el siguiente `SELECT` utilice una nueva instantánea en Read Committed. Si la primera transacción ya confirmó su inserción, normalmente podrás recuperar la fila. Aun así, una tercera transacción podría eliminarla o modificar la clave entre ambas operaciones. Define cuándo se permite borrar una etiqueta y si es necesario mantenerla disponible mientras la vinculas con el documento.

Una estrategia acotada sin `DO SELECT` puede seguir esta estructura:

- Intentar la inserción y usar directamente la fila devuelta si aparece.
- Si no aparece, emitir una segunda consulta por la clave única dentro de la transacción.
- Si sigue faltando y el modelo permite cambios concurrentes de identidad, repetir la resolución hasta un límite establecido o devolver un error de conflicto temporal.
- Crear la referencia con una clave foránea y confirmar la transacción únicamente cuando esa operación completa tenga éxito.

Cuando se requiere impedir una eliminación durante la creación de la referencia, evalúa una lectura con el bloqueo adecuado, como `FOR KEY SHARE`, según las garantías de tu relación y los cambios concurrentes permitidos. Un bloqueo compartido de clave no congela necesariamente todos los campos. Tampoco una relectura posterior en Repeatable Read funciona como en Read Committed: la vista de datos permanece ligada a la instantánea de la transacción y pueden aparecer errores de serialización. Cuando corresponda, debes repetir la transacción completa, no ocultar el fallo dentro de un bucle indefinido que conserva una instantánea anterior.

Una prueba con dos conexiones de PostgreSQL real, con orden de confirmación controlado, debe formar parte de la integración si esa garantía es crítica.

## PostgreSQL 19 ofrece la acción que faltaba

PostgreSQL 19 incluye `DO SELECT` para recuperar la fila que causa el conflicto sin ejecutar la actualización ficticia. No lo confundas con `DO NOTHING` seguido de una búsqueda local en la aplicación: el motor decide dentro de la propia operación si inserta una fila o retorna la existente.

Con el estado anterior del laboratorio:

```js
const get = `
  INSERT INTO tags(slug,label) VALUES ($1,$2)
  ON CONFLICT (slug) DO SELECT
  RETURNING id,label,revision
`;

console.log(await q(get, ['audio', 'Audio alternativo']));
console.log(await q(get, ['foto', 'Foto']));
console.log(await q(
  'SELECT id,slug,label,revision FROM tags ORDER BY id'
));

await db.close();
```

Las dos primeras consultas devolvieron:

```text
[{id:1,label:"Audio digital",revision:3}]
[{id:9,label:"Foto",revision:1}]
```

El estado final verificado fue:

| id | slug | label | revision |
| --- | --- | --- | --- |
| 1 | audio | Audio digital | 3 |
| 7 | video | Vídeo | 1 |
| 9 | foto | Foto | 1 |

La revisión de audio sigue siendo tres. La petición de obtenerlo no pasó por el disparador de fila que registra escrituras. La fila nueva de foto sí se creó con su valor por defecto. Esto es justo lo que necesitamos cuando el contrato dice obtener o crear y no hay autorización para editar el valor de una fila existente.

Según la documentación de la versión 19, la acción proporciona resolución atómica de insertar o seleccionar el conflicto, sin filtros que descarten la fila y si no ocurre un error independiente. En Read Committed puede esperar por la otra transacción y devolver la fila conflictiva que esta confirme. Esa garantía está documentada por PostgreSQL; nuestra prueba solo verificó los caminos secuenciales. También existe una variante que obtiene un bloqueo de fila de forma explícita si la operación posterior lo requiere.

No debemos describir `DO SELECT` como una operación que carece de cualquier efecto de escritura: puede crear una fila y evaluar valores por defecto o disparadores de inserción. La diferencia comprobada es que no ejecuta el camino de actualización sobre nuestro registro conflictivo. Revisa la versión efectiva de producción y los permisos del usuario de la base antes de usar la nueva sintaxis.

## El identificador tampoco es un contador de intentos

En la tabla final aparecen los identificadores 1, 7 y 9. No faltan etiquetas: se intentaron inserciones que obtuvieron números de la secuencia antes de detectar el conflicto. No se puede deducir cuántas etiquetas se crearon únicamente observando el último identificador.

Las secuencias de PostgreSQL sirven para asignar valores distintos, no prometen numeración sin huecos. Una reversión o un intento de inserción conflictivo puede consumir un valor que nunca se utilizará en una fila existente. Si necesitas contar elementos, consulta las filas reales. Si el negocio requiere una numeración estrictamente consecutiva de comprobantes, ese requisito es diferente de la generación de claves de una tabla y tiene que diseñarse de forma separada.

## Cómo decidir qué devolver al consumidor

| Intención | Mecanismo | Resultado al existir la clave |
| --- | --- | --- |
| Crear una fila solo si es nueva | `DO NOTHING RETURNING` | Cero filas |
| Cambiar su contenido | `DO UPDATE SET ... RETURNING` | Fila modificada |
| Cambiar únicamente si hay diferencia | `DO UPDATE ... WHERE ... RETURNING` | Cero filas si no cambia |
| Obtener o crear en PostgreSQL 18 | Insertar, luego leer | Depende de la relectura y del aislamiento |
| Obtener o crear en PostgreSQL 19 | `DO SELECT RETURNING` | Fila conflictiva sin actualización |

Comprueba por separado la etiqueta inicial, una petición repetida con otros datos y una edición real. Añade una prueba que inspeccione la revisión de la fila después de cada paso; limitarte a comparar el ID dejaría pasar la actualización ficticia. Las pruebas de concurrencia requieren además controlar transacciones que se solapen.

La próxima vez que una inserción con conflicto no devuelva el identificador esperado, empieza por decidir qué quieres hacer con el registro existente. Un resultado vacío puede ser la respuesta correcta de la sentencia. La solución no debe conseguir una fila a cualquier precio, sino expresar correctamente si la aplicación pretende crearla, modificarla o reutilizarla.

## Fuentes

- [PostgreSQL 18: INSERT y resolución de conflictos](https://www.postgresql.org/docs/18/sql-insert.html)
- [PostgreSQL 18: niveles de aislamiento](https://www.postgresql.org/docs/18/transaction-iso.html)
- [PostgreSQL 18: consultas WITH y sentencias que modifican datos](https://www.postgresql.org/docs/18/queries-with.html)
- [PostgreSQL 19: INSERT, incluida la acción DO SELECT](https://www.postgresql.org/docs/19/sql-insert.html)
- [PostgreSQL 19: aislamiento de transacciones](https://www.postgresql.org/docs/19/transaction-iso.html)
- [PostgreSQL 18: funciones y comportamiento de las secuencias](https://www.postgresql.org/docs/18/functions-sequence.html)
