Si dos procesos necesitan impedir que se ejecute simultáneamente una operación sobre el mismo identificador, PostgreSQL ofrece dos caminos que no son intercambiables. `SELECT FOR UPDATE` bloquea filas existentes frente a operaciones incompatibles. Un advisory lock, o bloqueo consultivo, coordina participantes que utilizan voluntariamente la misma clave de aplicación, incluso antes de que exista la fila que van a crear.

La variante `pg_advisory_xact_lock` conserva esa exclusión durante la transacción que la adquiere y la libera automáticamente al terminar. No bloquea por sí sola un `UPDATE` sobre una tabla ni convierte una regla de negocio en una restricción de base de datos. Esa diferencia determina cuándo es segura la técnica y cuándo solamente proporciona una falsa sensación de protección.

En este artículo comprobamos el comportamiento con PostgreSQL 18.7 nativo en una instancia local aislada, dos conexiones JDBC independientes y 15 comprobaciones ejecutadas. No es una simulación ni un benchmark; las pruebas verifican colisiones de claves, liberación, rollback, visibilidad y la diferencia entre el bloqueo consultivo y el bloqueo de fila.

## El problema: un recurso lógico que todavía no tiene fila

Imagina una aplicación de inventario que importa registros de un catálogo externo. Dos trabajadores pueden recibir al mismo tiempo la orden de consolidar el producto 42. El resultado de la consolidación involucra varias tablas y, para un producto nuevo, puede que todavía no exista ninguna fila del resultado.

Si intentas tomar un bloqueo con esta consulta:

```sql
SELECT *
FROM resumen_producto
WHERE producto_id = 42
FOR UPDATE;
```

y el resultado está vacío, no has adquirido un bloqueo de fila sobre un registro inexistente que impida la creación futura de esa entidad. Otras operaciones y niveles de aislamiento pueden introducir mecanismos distintos de coordinación, pero esa sentencia por sí sola no materializa una reserva exclusiva del identificador ausente.

Una alternativa sería crear una fila coordinadora permanente, como una fila por producto en una tabla de control. Esto permite utilizar un bloqueo de fila de forma normal, a cambio de mantener ese registro, garantizar su existencia y definir quién puede modificarlo. En algunos dominios esa tabla es precisamente el estado duradero que se necesita. En otros, solamente sirve para representar un identificador lógico durante una operación corta.

Un advisory lock ofrece un recurso de exclusión en el gestor de bloqueos cuyo significado define la aplicación. El código puede tomar la clave del producto 42 dentro de un espacio de nombres de consolidación, sin depender de que la fila del resumen exista.

```sql
BEGIN;
SELECT pg_advisory_xact_lock(700, 42);

-- Leer estado actual, validar y aplicar escrituras relacionadas.

COMMIT;
```

Los dos números son valores definidos por la aplicación. En el ejemplo, 700 identifica exclusivamente la familia de operaciones de consolidación de catálogo, y 42 el producto. PostgreSQL no conoce esos significados, ni los relaciona automáticamente con una tabla o clave primaria.

## Qué garantiza cada mecanismo

| Aspecto | Advisory de transacción | SELECT FOR UPDATE |
| --- | --- | --- |
| Recurso | Clave lógica acordada por las aplicaciones | Filas que devuelve la consulta |
| Fila inexistente | Puede tomar la clave lógica | No hay fila que bloquear |
| UPDATE de un tercero que ignora el protocolo | No lo impide por sí solo | Puede bloquearlo si afecta a la fila |
| Lectura SELECT ordinaria | No se impide por el advisory | No se impide por el bloqueo de fila |
| Final de la transacción | Libera automáticamente | Libera automáticamente |
| Adquisición sin espera por conflicto | pg_try_advisory_xact_lock | FOR UPDATE NOWAIT |

La diferencia decisiva no es si ambos utilizan mecanismos internos de concurrencia de PostgreSQL, sino qué operación entra en conflicto con cada uno. Un `UPDATE` sobre el producto 42 no consulta espontáneamente el espacio de nombres 700. Una rutina que pide el mismo advisory lock sí encuentra la exclusión activa de otro participante.

Por eso es importante distinguir una garantía cooperativa de una regla de integridad. Si el requisito es que no existan dos filas para un mismo identificador, crea una restricción única. Si no pueden coexistir dos reservas temporales solapadas, utiliza la restricción apropiada cuando pueda representar esa invariante. La guía sobre [restricciones EXCLUDE para reservas sin solapamiento](/posts/postgresql-evitar-reservas-solapadas-exclude/) explica un ejemplo de esa protección que vive en la base de datos.

El advisory lock puede complementar al esquema para organizar un flujo de cambios en varias tablas. No debería reemplazar una restricción que puede expresar los datos válidos independientemente de la aplicación que escriba.

## Bloquear y esperar, o consultar la disponibilidad

PostgreSQL distingue funciones de ámbito de sesión y de ámbito de transacción. También ofrece operaciones que esperan hasta obtener el recurso y otras que informan si está disponible sin esperar por ese conflicto.

```sql
-- Ámbito transaccional; espera si la clave está ocupada.
SELECT pg_advisory_xact_lock(700, 42);

-- Ámbito transaccional; devuelve true o false según disponibilidad.
SELECT pg_try_advisory_xact_lock(700, 42);

-- Ámbito de sesión, con liberación explícita.
SELECT pg_advisory_lock(700, 42);
SELECT pg_advisory_unlock(700, 42);
```

Existen además variantes compartidas con el sufijo `_shared`. Varios participantes pueden tomar simultáneamente bloqueos compartidos de la misma clave; una adquisición exclusiva entra en conflicto con esos bloqueos de otros titulares. Elegir un modo compartido requiere que los lectores cooperativos no ejecuten modificaciones que debieran ser exclusivas.

La variante `try` es especialmente útil cuando la aplicación puede responder que una operación ya está en curso o devolver el trabajo a una cola. Un resultado `false` no provoca por sí solo el rollback de la transacción. El código debe decidir qué hacer. Lo que nunca debería hacer es ignorar ese resultado y continuar ejecutando la sección que pretendía proteger.

Para la variante de espera puede configurarse un `lock_timeout` local dentro de la transacción según las necesidades operativas:

```sql
BEGIN;
SET LOCAL lock_timeout = '2s';
SELECT pg_advisory_xact_lock(700, 42);
-- Sección crítica.
COMMIT;
```

El valor anterior es ilustrativo, no una configuración dimensionada ni medida. Si vence el tiempo de espera y la sentencia produce un error, la aplicación debe manejar la transacción fallida antes de reutilizar la conexión. Un `statement_timeout` configurado también puede interrumpir la ejecución de la sentencia. La política de reintentos debe ser explícita, limitada y considerar que algunos errores requieren repetir una transacción completa, no solamente la instrucción de bloqueo.

## Diseñar claves sin colisiones involuntarias

El catálogo de funciones de PostgreSQL admite dos formatos: una clave de 64 bits, `bigint`, o un par de enteros de 32 bits. Ambos espacios de claves son independientes. No es correcto tomar el par `(700,42)` en un servicio y asumir que otro servicio que utiliza la clave grande 42 está coordinándose con él.

Usar el primer entero como espacio de nombres y el segundo como identificador funciona cuando el identificador de negocio cabe en el rango de un entero de PostgreSQL. El significado de cada espacio de nombres debe documentarse, igual que el de cualquier convenio compartido por varios servicios. Si diferentes operaciones asignan el mismo par sin querer, aparecerá contención entre recursos independientes. Si los participantes calculan claves diferentes para el mismo recurso, no habrá coordinación.

Las claves basadas en UUID, cadenas o identificadores compuestos requieren más cuidado. Un hash de 64 bits puede ser una elección consciente si todos los participantes usan exactamente la misma normalización y algoritmo, y se acepta que dos identificadores diferentes pueden producir una misma clave. No existe garantía matemática de una representación inyectiva de todos los UUID de 128 bits dentro de 64 bits.

Una colisión de ese tipo puede generar exclusión innecesaria entre recursos, reducir concurrencia y producir resultados de ocupado inesperados. Sin embargo, no es lo mismo que usar dos representaciones diferentes para un mismo recurso; este último error elimina directamente la exclusión que se quería asegurar. Una tabla de coordinación con identificadores únicos puede ser preferible cuando se exige una correspondencia exacta y verificable.

Los advisory locks son específicos de la base de datos: dos servicios conectados a bases diferentes no forman un único dominio de exclusión por utilizar los mismos números. Tampoco constituyen una elección de líder persistente que sobrevive a una caída del servidor. Si se necesita coordinar recursos fuera de PostgreSQL, hace falta evaluar el alcance del protocolo más allá de esta API.

## Laboratorio: separar la cooperación de la protección de filas

El entorno editorial inició PostgreSQL 18.7 nativo en Linux a partir de los binarios fijados de Zonky Embedded Postgres 18.7.0, sin contenedores, y escuchó exclusivamente en loopback. Se usó JDBC 42.7.8 con OpenJDK 21.0.13.1. Las dos conexiones reportaron PID de backend diferentes, por lo que no se trató de consultas sucesivas dentro de una misma sesión.

Puedes reproducir el escenario con dos clientes SQL independientes conectados a una base de pruebas desechable. En esta base, crea la tabla sintética:

```sql
CREATE TABLE demo_advisory (
  id integer PRIMARY KEY,
  cantidad integer NOT NULL
);

INSERT INTO demo_advisory VALUES (42, 0);
```

La prueba automatizada usó esta misma tabla sin la restricción NOT NULL. No utilices tablas de producción para probar bloqueos.

En la **sesión A**:

```sql
BEGIN;
SELECT pg_advisory_xact_lock(700, 42);
```

Sin cerrar la transacción, en la **sesión B**:

```sql
BEGIN;
SELECT pg_try_advisory_xact_lock(700, 42); -- false
SELECT pg_try_advisory_xact_lock(700, 43); -- true
SELECT pg_try_advisory_xact_lock((700::bigint << 32) | 42::bigint); -- true

UPDATE demo_advisory SET cantidad = 1 WHERE id = 42;
COMMIT;
```

El resultado crítico es que la actualización de B se confirma a pesar de que A conserva el advisory lock del producto. En un protocolo real, B habría pedido la misma clave y habría abortado o pospuesto la operación al no conseguirla.

Ahora, en A:

```sql
SELECT cantidad FROM demo_advisory WHERE id = 42; -- 1
UPDATE demo_advisory SET cantidad = 99 WHERE id = 42;
ROLLBACK;
```

Y en B:

```sql
BEGIN;
SELECT pg_try_advisory_xact_lock(700, 42); -- true
SELECT cantidad FROM demo_advisory WHERE id = 42; -- 1
COMMIT;
```

El rollback de A hizo dos cosas independientes: revirtió su escritura y liberó el bloqueo de transacción. La escritura confirmada por B no se perdió.

A continuación, en A adquiere un bloqueo sobre la fila existente:

```sql
BEGIN;
SELECT * FROM demo_advisory WHERE id = 42 FOR UPDATE;
```

Y en B:

```sql
BEGIN;
SELECT * FROM demo_advisory WHERE id = 42 FOR UPDATE NOWAIT;
-- Error SQLSTATE 55P03, recurso no disponible.
ROLLBACK;

SELECT cantidad FROM demo_advisory WHERE id = 42; -- 1
```

A diferencia de la exclusión por clave lógica, la segunda adquisición sobre la misma fila falla aunque B no conozca ningún espacio de nombres de advisory locks. La lectura ordinaria sigue funcionando. Después de ejecutar `ROLLBACK` en A, B vuelve a adquirir el bloqueo de fila con `NOWAIT` y obtiene cantidad 1.

## La trampa de los locks que sobreviven a un rollback

Se probó también la variante de sesión. En A:

```sql
BEGIN;
SELECT pg_advisory_lock(700, 42);
ROLLBACK;
```

En B, la consulta `pg_try_advisory_xact_lock(700, 42)` todavía devuelve false. A debe liberar el bloqueo de sesión mediante `pg_advisory_unlock(700,42)` o finalizar la sesión. Las adquisiciones múltiples de un mismo bloqueo de sesión requieren las correspondientes liberaciones para dejarlo disponible. En el laboratorio se adquirió una vez y, después del unlock, B consiguió la clave.

Este comportamiento puede ser problemático con agrupadores de conexiones: devolver una conexión lógica al pool no implica necesariamente cerrar la sesión física que mantiene el recurso. Para un flujo corto que debe durar exactamente lo que dura una transacción, la variante transaccional evita tener que administrar una liberación independiente.

También requiere una frontera transaccional real. Con autocommit, una consulta aislada a `pg_advisory_xact_lock` termina su transacción al finalizar la sentencia; una actualización posterior no queda protegida por aquel bloqueo. El último caso del laboratorio reprodujo justamente esta situación: B obtuvo la clave después de la sentencia aislada de A.

## Consultar la contención y controlar el alcance

La vista `pg_locks` permite inspeccionar los advisory locks. Con el formato del par de enteros y los valores positivos de este ejemplo, la consulta siguiente identifica el bloqueo activo:

```sql
SELECT pid, classid, objid, objsubid, mode, granted
FROM pg_locks
WHERE locktype = 'advisory'
  AND database = (SELECT oid FROM pg_database
                  WHERE datname = current_database())
  AND classid = 700
  AND objid = 42
  AND objsubid = 2;
```

El laboratorio comprobó que existía una asociación concedida para esa clave mientras A mantenía el ámbito transaccional. En esta vista, un par de enteros utiliza las columnas classid, objid y objsubid 2. Para una clave bigint, objsubid es 1 y las columnas contienen sus dos mitades. Si hay esperas, `pg_blocking_pids(pid)` ayuda a localizar los procesos bloqueadores. Los bloqueos de fila normalmente no se muestran como una fila por cada tupla en pg_locks; una espera puede manifestarse como bloqueo sobre el identificador de transacción.

Evita adquirir advisory locks sobre resultados de consultas masivas sin controlar la evaluación de las funciones. Una expresión que pide un lock junto con un LIMIT podría adquirir más bloqueos de los esperados por el orden de evaluación. Selecciona primero las claves que realmente necesitas y después adquiere deliberadamente los bloqueos correspondientes.

Tomar varios recursos requiere un orden acordado para reducir riesgos de interbloqueo. PostgreSQL detecta los ciclos de espera y cancela una transacción, pero la aplicación debe estar preparada para el resultado. Los advisory locks consumen recursos del gestor de bloqueos compartido; no son un mapa ilimitado donde dejar claves ocupadas durante días. Mantén las transacciones cortas y observa tanto su duración como las conexiones que quedan inactivas con una transacción abierta.

## Qué se ejecutó y cómo elegir la alternativa

Las quince comprobaciones automatizadas verificaron:

| Escenario | Resultado observado |
| --- | --- |
| Dos conexiones | PID diferentes |
| Misma clave, clave distinta y espacio bigint | false, true y true |
| Vista pg_locks | 1 bloqueo concedido para el par |
| Escritura no cooperativa | UPDATE confirmado |
| Rollback transaccional | clave liberada y escritura revertida |
| FOR UPDATE NOWAIT | SQLSTATE 55P03; lectura ordinaria disponible |
| Rollback de fila | nueva adquisición exitosa |
| Lock de sesión | retenido tras rollback |
| Unlock de sesión | true; nueva adquisición exitosa |
| Autocommit | clave transaccional disponible al acabar sentencia |

Todas pasaron. Las sentencias del laboratorio se ejecutaron con JDBC, alternando las llamadas mientras ambas conexiones permanecían abiertas; los bloques SQL anteriores permiten reproducir manualmente los escenarios sin el harness. No se midió espera real bajo carga, tamaño óptimo de pools ni comportamiento de réplicas o sistemas externos.

El advisory lock tampoco cambia el nivel de aislamiento. Si necesitas leer el estado actualizado después de adquirirlo, en READ COMMITTED conviene hacerlo en una sentencia posterior; cada sentencia obtiene su propio snapshot. En REPEATABLE READ, un snapshot fijado antes de esperar por el recurso no se actualiza por conseguir el bloqueo. Evalúa el aislamiento y sus reintentos junto con el mecanismo elegido.

Para una cola con filas disponibles y trabajadores que pueden procesar elementos diferentes, [FOR UPDATE SKIP LOCKED](/posts/postgresql-skip-locked-cola-trabajos/) puede ser más apropiado. Si el conflicto es infrecuente y quieres evitar que un dato editado por dos usuarios se sobrescriba silenciosamente, considera el [bloqueo optimista con columna de versión](/posts/postgresql-bloqueo-optimista-version-update/). Cuando varias transacciones necesitan proteger invariantes de lectura y escritura más generales, SERIALIZABLE junto con un manejo correcto de reintentos puede servir mejor.

El bloqueo consultivo encaja cuando el recurso tiene una identidad lógica estable y todos los participantes respetan el acuerdo. Antes de adoptarlo, verifica que ninguna ruta de escritura pueda incumplir el protocolo inadvertidamente, que los errores terminen el ámbito transaccional y que ninguna llamada a servicios externos prolongue innecesariamente su duración. La garantía útil no es que PostgreSQL almacene un número bloqueado, sino que la operación que importa quede realmente protegida durante todo el intervalo necesario.
