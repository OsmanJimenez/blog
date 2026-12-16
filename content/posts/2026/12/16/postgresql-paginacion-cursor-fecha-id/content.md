Una API que lista eventos en orden descendente puede perder registros aunque el cursor sea válido y la consulta no arroje errores. El fallo aparece cuando la última fila de una página comparte fecha con otras que todavía no has devuelto. Si la segunda consulta solo dice `created_at < cursor_fecha`, se salta esas filas; si usa `<=`, vuelve a traer la última. No hace falta cambiar el tipo de fecha, agregar milisegundos artificiales ni deduplicar en el frontend: hace falta representar el límite completo.

Para un historial por cuenta en PostgreSQL, empieza por `ORDER BY created_at DESC, id DESC`, guarda ambas claves de la última fila **devuelta** y usa `(created_at, id) < ($fecha, $id)` para la siguiente página. Ambas columnas deben ser no nulas en esta implementación. Un B-tree con la cuenta primero y las dos claves después permite evaluar si el motor puede arrancar cerca del cursor y entregar la página ya ordenada. El cursor estabiliza el recorrido ante algunas escrituras concurrentes, pero no congela el historial.

El ejemplo usa un conjunto mínimo de eventos sintéticos que puedes ejecutar en una sesión SQL sin tocar tablas reales. Verifiqué el recorrido en PostgreSQL 19.0 (PGlite 0.6.3): fecha sola, desempate, inserción y borrado del cursor. La prueba es funcional y embebida; no mide latencia ni el plan de tu instalación.

## Provoca el empate antes de mirar el rendimiento

Imagina la sección «Actividad reciente» de un producto. Cada cuenta tiene su propio historial y los procesos pueden insertar varios eventos al mismo instante. La interfaz muestra primero los más recientes y carga dos filas por página para que el ejemplo sea fácil de inspeccionar. Los identificadores no determinan el orden temporal: solo deciden quién va primero si la fecha coincide.

```sql
CREATE TEMP TABLE activity_demo (
  account_id bigint NOT NULL,
  id bigint PRIMARY KEY,
  created_at timestamptz NOT NULL,
  label text NOT NULL
);

INSERT INTO activity_demo VALUES
  (7, 106, '2026-12-16 10:00:01.123456+00', 'Exportación'),
  (7, 105, '2026-12-16 10:00:00.123456+00', 'Creación'),
  (7, 104, '2026-12-16 10:00:00.123456+00', 'Edición'),
  (7, 103, '2026-12-16 10:00:00.123456+00', 'Comentario'),
  (7, 102, '2026-12-16 09:59:59.123456+00', 'Archivo'),
  (8, 107, '2026-12-16 10:00:00.123456+00', 'Otra cuenta');

CREATE INDEX activity_demo_seek
  ON activity_demo (account_id, created_at DESC, id DESC);
```

En la primera consulta sobran los cursores y condiciones alternativas. Mantén este camino separado de la consulta de continuación, que tiene un predicado adicional. Esto también simplifica la lectura de ambos planes: no hay una rama con `OR $cursor IS NULL` que interpretar. Devuelve tres filas como máximo para decidir si hay página siguiente sin ejecutar un conteo completo.

```sql
SELECT id, created_at, label
FROM activity_demo
WHERE account_id = 7
ORDER BY created_at DESC, id DESC
LIMIT 3;
```

El orden observado fue `106, 105, 104`. La respuesta muestra `106, 105`; la fila `104` solo confirma que hay más. El cursor conserva la pareja de `105`. Si usas la tercera fila para crearlo, el predicado estricto excluirá precisamente ese elemento que el usuario nunca vio. Si llega una página con dos filas o menos, no necesitas cursor siguiente con esta convención. La existencia de la fila adicional vale para esa consulta; una eliminación posterior puede dejar vacía la página siguiente.

Para ver el error de una sola columna, sustituye el predicado por `created_at < TIMESTAMPTZ '2026-12-16 10:00:00.123456+00'`. Queda solo `102`: `104` y `103` desaparecen. Con `<=` aparece `105` otra vez; en un grupo grande de empates puedes repetir el mismo límite en varias llamadas. El problema no es una anomalía del motor, sino que la API eligió un orden de dos claves y luego tradujo el cursor a una sola.

## La consulta siguiente debe implementar exactamente el mismo orden

```sql
SELECT id, created_at, label
FROM activity_demo
WHERE account_id = 7
  AND (created_at, id) <
      (TIMESTAMPTZ '2026-12-16 10:00:00.123456+00', 105)
ORDER BY created_at DESC, id DESC
LIMIT 3;
```

La prueba devolvió `104, 103, 102`: los dos primeros se devuelven y el nuevo límite será `103`. La comparación de filas de PostgreSQL recorre las columnas de izquierda a derecha. Una fecha inferior ya decide que la fila va después; si las fechas son iguales, el id inferior decide el empate. El operador es estricto: ni el cursor ni una copia de la misma pareja vuelven a aparecer. La clave primaria garantiza que la pareja sea única.

No mezcles dos direcciones cambiando únicamente el texto del `ORDER BY`. En `created_at DESC, id ASC`, ir hacia delante significa fecha **menor**, o misma fecha e id **mayor**. Una comparación simple de filas con `<` aplicaría la dirección equivocada al empate. Escribe las dos ramas explícitas, comprueba el plan y considera ese orden otro contrato de cursor, no una variación accidental. Si ambas columnas son ascendentes, el caso simétrico sí usa `>`.

Tampoco basta con añadir `NULLS LAST` si permites fechas nulas. El ordenamiento las ubica; el comparador ordinario puede producir un valor desconocido cuando necesita comparar una clave nula. La fila desaparece del filtro aunque esté al final del orden visual. Para un historial donde no existe un evento sin fecha, fija `NOT NULL` y limpia los registros antiguos antes de habilitar la ruta. Si el nulo es parte del producto, diseña una fase explícita para ese grupo y añade pruebas al cruce del límite. No lo escondas con un valor centinela que pueda coincidir con una fecha real.

## Conserva la pareja sin perder precisión en la API

El ejemplo tiene seis decimales. Si el controlador convierte `created_at` a un `Date` de JavaScript antes de construir el cursor, puedes reducir su precisión a milisegundos y cambiar el límite. Imagina que devuelves `10:00:00.123456+00` pero la consulta siguiente recibe `10:00:00.123000+00`: las filas que comparten la fecha original ya no coinciden con la rama del desempate. El id puede estar intacto y aun así perderás registros.

Separa la representación de interfaz, que puede redondear, de la clave de recorrido. Conserva la marca temporal exacta como texto, con normalización horaria explícita, y lee un `bigint` como cadena decimal si pudiera superar el rango entero exacto del cliente. Haz una prueba de ida y vuelta con una fecha de seis decimales y con un id superior a `9007199254740991`. Que el JSON se decodifique no demuestra que la consulta reciba la misma pareja; compara los parámetros del controlador con la fila que generó el token, sin volcar secretos en logs.

Una carga interna razonable del cursor puede contener versión, fecha, id y un identificador del conjunto de filtros. En la API la trataría como opaca: el cliente la devuelve, no arma una nueva. Base64url sirve como codificación, no como cifrado ni garantía de integridad. Si firmas el token, sigue validando formato, tipos, versión y alcance; además, comprueba el permiso de la cuenta en cada petición. Un usuario no gana acceso a la cuenta 8 por presentar un cursor que menciona ese número. El filtro de cuenta sale de la autorización vigente, no de un valor confiado del cursor.


## El índice tiene que servir al filtro y al orden

El prefijo `account_id` permite limitar el recorrido a una cuenta mediante igualdad. A continuación están la fecha y el id en el orden que solicita la página. El índice empieza precisamente por la condición que puedes mantener fija en todo el recorrido y no mezcla filas de otras cuentas al buscar la siguiente pareja. Esto importa incluso con ids globales: un índice que empiece por fecha puede encontrar las claves correctas y aun así recorrer muchos registros de otras cuentas antes de completar su página.

Con seis filas, no esperes un `Index Scan` a la fuerza. PostgreSQL puede preferir leer y ordenar la tabla pequeña. La prueba del empate responde «¿devuelvo las filas correctas?»; una segunda prueba, con una distribución representativa y estadísticas actualizadas, responde «¿cómo llego a ellas?». Mezclar ambas conduce a desactivar planes secuenciales y luego anunciar una mejora que no existe en condiciones normales.

Para ensayar el plan en la misma sesión sin datos reales, agrega muchos eventos sintéticos repartidos por cuenta, usa `ANALYZE activity_demo` y ejecuta `EXPLAIN (ANALYZE, BUFFERS)` sobre las consultas con parámetros y tamaños que realmente usarías. Incluye una cuenta con muchos eventos y otra con pocos, y registra la versión de PostgreSQL. Si quieres comparar con offset, toma el cursor de la fila inmediatamente anterior a la página profunda que medirás. Verifica que ambas consultas entregan los mismos ids antes de comparar buffers o filas procesadas. Un lugar diferente en la lista puede tener una distribución diferente; comparar dos páginas distintas no separa el costo del método.

Al leer el plan, mira si la pareja aparece como `Index Cond` y no solo como `Filter`. El segundo puede ser correcto funcionalmente pero impedir que el motor salte directamente a la frontera. Busca si hubo ordenamiento y cuánto trabajo hizo; lee los buffers y las filas reales bajo `Limit`. Si pruebas varios tamaños, mantén claro qué se calentó en caché. No prometas latencia constante por cambiar la consulta: filtros residuales, lecturas desde la tabla y distribución de las filas siguen afectándola. Si el endpoint admite filtros arbitrarios, no agregues una familia de índices sin medir qué combinaciones son frecuentes y cuánto cuesta mantenerlos al insertar.

## Un cursor estable no es una foto del historial

Prueba otro caso con el conjunto pequeño, antes de añadir la carga sintética. Después de leer `106, 105`, inserta `(7, 108, '2026-12-16 10:00:02.123456+00', 'Nuevo evento')`. En el ensayo, `OFFSET 2` devolvió `105, 104`, repitiendo la primera fila de ese par. El cursor de `105` devolvió `104, 103, 102` tanto después de insertar como después de borrar la fila `105`. La inserción queda delante del corte y se verá al refrescar la primera página. También puedes borrar `105`: como el cursor guarda los valores, no necesita buscar esa fila para seguir.

Ahora cambia de fecha un evento todavía no leído para que quede delante de la frontera. Ese evento podría ya no aparecer en el recorrido. Si mueves al pasado una fila entregada, incluso podría reaparecer. Por eso para un historial vivo prefiero ordenar por una fecha de creación que el producto no edita. Hacerlo por «última actividad» puede ser una decisión válida, pero describe el comportamiento al usuario: estás navegando un ranking que cambia entre llamadas, no terminando de recorrer una copia fija. Una inserción tardía con fecha anterior al corte también puede entrar en una página futura.

En el aislamiento habitual `Read Committed`, dos consultas consecutivas pueden ver cambios confirmados entre ellas. Ejecutar cada petición en su propia transacción no las une en una sola instantánea. Para una exportación que exija reproducir exactamente el conjunto, considera un trabajo de servidor que materialice la selección o una transacción controlada con instantánea estable. Esa alternativa conserva una vista coherente, pero añade coste de estado, almacenamiento o vida de la transacción. No mantendría una transacción abierta durante el tiempo indeterminado que alguien deja una pestaña visible. Si solo necesitas que no se cuelen novedades en tareas append-only y eliges una marca de corte, documenta cómo la defines y qué hace ante inserciones tardías y cambios de filtro. Una fecha máxima por sí sola no es una foto.

## Cuándo dejar OFFSET y qué comprobar antes del cambio

`OFFSET` puede ser la solución más clara en una lista corta y poco mutable donde se exige saltar de la página 2 a la 14, especialmente si ya existe un orden total y el coste medido es aceptable. El cursor compuesto responde mejor a «siguiente» en una lista de actividad: almacena una posición, no un número de página ni un conteo. Si el requisito es volver atrás, implementa una consulta separada con la frontera de la primera fila, invierte el orden de lectura y luego reordena la lista para mostrarla. Prueba ese camino con empates en vez de asumir que cambiar un símbolo basta para la experiencia completa.

Antes de desplegar, cubriría cinco casos: una página corta sin siguiente; un empate partido entre páginas; el límite construido desde la última fila mostrada; un token de otra cuenta o de otros filtros; y un recorrido después de insertar o borrar en las inmediaciones del cursor. Sobre un conjunto fijo, concatena las páginas y exige la misma secuencia que el `SELECT` ordenado sin límite. Sobre un conjunto vivo, prueba por separado el contrato elegido. Finalmente examina el plan con profundidad real usando el [manual oficial de PostgreSQL](https://www.postgresql.org/docs/current/using-explain.html).

El cambio que evita perder eventos no es cambiar `LIMIT` ni tapar duplicados: es que el orden, el índice, la serialización y el predicado cuenten la misma historia sobre dónde terminó la página.


## Fuentes

- [PostgreSQL: Comparación de filas](https://www.postgresql.org/docs/current/functions-comparisons.html)
- [PostgreSQL: Índices y orden](https://www.postgresql.org/docs/current/indexes-ordering.html)
- [PostgreSQL: LIMIT y OFFSET](https://www.postgresql.org/docs/current/queries-limit.html)
- [PostgreSQL: Aislamiento de transacciones](https://www.postgresql.org/docs/current/transaction-iso.html)
