Si una transacción SQLite consulta datos y después intenta modificarlos, el error `database is locked` puede aparecer inmediatamente, incluso con `busy_timeout` configurado. El problema no siempre es que el tiempo de espera sea demasiado corto. Puede que la conexión ya tenga una transacción de lectura que no se pueda convertir en una de escritura en las condiciones actuales.

Para una unidad de trabajo que sabes de antemano que necesita escribir, prueba `BEGIN IMMEDIATE`: solicita la transacción de escritura antes de ejecutar las lecturas de las que dependerá la decisión. Si otro escritor está activo, la competencia se concentra al comienzo. No convierte SQLite en una base con varios escritores simultáneos, ni elimina todos los posibles bloqueos. En cambio, permite distinguir un recurso temporalmente ocupado de una decisión calculada sobre una versión que ya no puedes actualizar.

En un laboratorio con CPython 3.12.16 y SQLite 3.55.0, dos conexiones a un mismo archivo reprodujeron `SQLITE_BUSY` en modo DELETE y `SQLITE_BUSY_SNAPSHOT` en WAL al pasar de lectura a escritura. En ambos escenarios el conflicto apareció en menos de una décima de milisegundo de la resolución usada; en cambio, otro `BEGIN IMMEDIATE` que competía por el escritor esperó aproximadamente 250 ms. La diferencia sirve para diagnosticar el lugar del conflicto, no como benchmark de rendimiento.

## El error aparece después de calcular algo importante

Imagina una herramienta local de inventario que registra consumos. Una operación necesita reservar dos unidades de un artículo. Lee diez unidades disponibles, confirma que son suficientes y calcula que deben quedar ocho. Mientras tanto otra conexión reserva una unidad. Aunque las dos interfaces hayan mostrado diez inicialmente, la segunda decisión de escritura ya no puede tratar la lectura inicial como si fuera vigente.

Una transacción no es solo una forma de juntar varias consultas. Define qué lecturas se consideran parte de una misma decisión y cuándo se publica su resultado. El valor de stock, la comprobación del límite y la escritura forman una unidad. Si una de esas partes falla, conviene pensar cómo repetir toda la operación, no solo la sentencia que arrojó la excepción.

El caso sería distinto si el programa únicamente mostrara un listado. No hay una intención de escritura que reservar, y hacerlo ocuparía un recurso que otro proceso podría usar. El modo de inicio debería derivarse de la operación, no de una política global aplicada a cualquier consulta.

## Qué hace realmente BEGIN

La [referencia de transacciones de SQLite](https://www.sqlite.org/lang_transaction.html) describe los modos DEFERRED, IMMEDIATE y EXCLUSIVE. El primero, que también se utiliza cuando escribes `BEGIN` sin especificar el modo, no inicia necesariamente una lectura o escritura efectiva hasta el próximo acceso. Si ese acceso es un SELECT, dispone de una transacción de lectura. Para introducir un cambio necesitará dar el paso a escritura.

IMMEDIATE pide la transacción de escritura en ese mismo punto. Si no puede obtenerla, puede devolver `SQLITE_BUSY`. Cuando sí la consigue, la lectura que sustenta la operación ocurre con la escritura ya reservada. No hace falta adquirir después ese derecho en competencia con otro escritor.

EXCLUSIVE también comienza una escritura. En WAL se comporta como IMMEDIATE; con el diario de reversión, añade restricciones a las lecturas de otras conexiones. No es un modo universalmente mejor: puede reducir la concurrencia de lectura sin aportar nada a una transacción que solo necesitaba evitar el ascenso tardío.

| Operación | Punto de competencia | Decisión habitual |
| --- | --- | --- |
| Consultar un informe | Primer acceso | Lectura sin reservar escritura |
| Consultar y modificar varios datos relacionados | Inicio si usas IMMEDIATE | Reservar escritura, evaluar y terminar pronto |
| Modificar con una sola sentencia condicional | La propia escritura | No separar en SELECT previo si no lo necesitas |
| Impedir lecturas de otras conexiones fuera de WAL | BEGIN EXCLUSIVE | Solo ante un requisito explícito |

La tabla no sustituye comprobar el modo real del diario. Con lectores activos y diario de reversión, un COMMIT también puede dar `SQLITE_BUSY`. El hecho de que BEGIN haya sido exitoso no justifica omitir el manejo de errores de los pasos siguientes.

## Dos conexiones, dos conflictos diferentes

En modo DELETE se usa el mecanismo tradicional de diario de reversión. En el siguiente ensayo, A inicia una lectura y B obtiene permiso para escribir. La transacción de A intenta convertirse en escritora mientras B conserva su transacción de escritura. B podría necesitar que A termine su lectura para completar el commit, pero A está intentando conseguir una escritura que B ya ocupa. Esperar a que ambas avancen sin cambiar esa situación no resuelve la dependencia.

En WAL, la lectura puede coexistir con la escritura. B modifica y confirma la nueva versión mientras A mantiene su vista anterior. Para que A escriba, no basta con esperar a que B termine: ya terminó y los datos han cambiado. La documentación de [aislamiento](https://sqlite.org/isolation.html) explica este caso de ascenso imposible con el código extendido `SQLITE_BUSY_SNAPSHOT`. Es necesario liberar la versión antigua e iniciar una nueva transacción que consulte los datos actuales.

Comprueba ambos comportamientos con una base descartable. El script abre dos conexiones distintas en el mismo hilo y controla el orden de las sentencias; no necesita lanzar procesos paralelos ni confiar en que una carrera ocurra al azar. Requiere Python 3.12 o posterior debido al atributo `autocommit`. Se utiliza de forma explícita para que se vea cuándo se emiten BEGIN, COMMIT y ROLLBACK, sin aperturas implícitas del driver.

```python title="sqlite_concurrencia.py"
import sqlite3, tempfile, platform
from pathlib import Path
from time import perf_counter

def timed_busy(conn, sql):
    start = perf_counter()
    try:
        conn.execute(sql)
    except sqlite3.OperationalError as e:
        elapsed = round((perf_counter() - start)*1000, 1)
        print(e.sqlite_errorname, e.sqlite_errorcode, elapsed, "ms")
        return e.sqlite_errorcode
    raise AssertionError("se esperaba SQLITE_BUSY")

def scenario(path, mode):
    a = sqlite3.connect(path, autocommit=True)
    b = sqlite3.connect(path, autocommit=True)
    try:
        assert a.execute(f"PRAGMA journal_mode={mode}").fetchone()[0] == mode.lower()
        for conn in (a,b):
            conn.execute("PRAGMA busy_timeout=250")
        a.execute("CREATE TABLE inventario (id INTEGER PRIMARY KEY, stock INTEGER)")
        a.execute("INSERT INTO inventario VALUES(1,10)")
        a.execute("BEGIN DEFERRED")
        old = a.execute("SELECT stock FROM inventario WHERE id=1").fetchone()[0]
        b.execute("BEGIN IMMEDIATE")
        b.execute("UPDATE inventario SET stock=stock-1 WHERE id=1")
        if mode == "WAL":
            b.execute("COMMIT")
        print(mode, "deferred upgrade:")
        code = timed_busy(a, f"UPDATE inventario SET stock={old-2} WHERE id=1")
        assert code == (sqlite3.SQLITE_BUSY_SNAPSHOT if mode == "WAL" else sqlite3.SQLITE_BUSY)
        assert a.in_transaction
        a.execute("ROLLBACK")
        if b.in_transaction:
            b.execute("COMMIT")
        a.execute("BEGIN IMMEDIATE")
        current = a.execute("SELECT stock FROM inventario WHERE id=1").fetchone()[0]
        assert current == 9
        print(mode, "second immediate:")
        assert timed_busy(b, "BEGIN IMMEDIATE") == sqlite3.SQLITE_BUSY
        assert not b.in_transaction
        a.execute("UPDATE inventario SET stock=? WHERE id=1", (current-2,))
        a.execute("COMMIT")
        assert b.execute("SELECT stock FROM inventario").fetchone()[0] == 7
        print(mode, "final:", 7)
    finally:
        a.close()
        b.close()

print(platform.python_version(), sqlite3.sqlite_version)
with tempfile.TemporaryDirectory() as tmp:
    for mode in ("DELETE", "WAL"):
        scenario(Path(tmp)/f"{mode}.db", mode)
```

En el entorno indicado al inicio, la ejecución terminó así:

| Modo | Intento tras BEGIN DEFERRED y lectura | Segundo BEGIN IMMEDIATE | Stock final |
| --- | --- | --- | --- |
| DELETE | SQLITE_BUSY (5), 0,0 ms | SQLITE_BUSY (5), 251,7 ms | 7 |
| WAL | SQLITE_BUSY_SNAPSHOT (517), 0,0 ms | SQLITE_BUSY (5), 251,2 ms | 7 |

Los tiempos del primer intento se redondearon a una décima: no significan que ejecutar la sentencia ocupara exactamente cero tiempo. Los valores próximos a 250 ms tampoco prometen una latencia fija en otras máquinas. Las aserciones del script comprueban los códigos de error, el estado de las transacciones y la cantidad final; no fijan una duración exacta de ejecución.

Lo interesante ocurre entre el primer conflicto y el segundo. A libera su transacción original. Si B todavía no había confirmado, se le permite hacerlo antes de continuar. A solicita entonces IMMEDIATE y vuelve a consultar: obtiene nueve en vez de diez. B intenta convertirse en escritor mientras A posee la escritura y ahora debe competir por ella desde el comienzo, no después de calcular un nuevo stock.

Al terminar, la reserva de una unidad de B y la de dos de A dejan siete unidades. El laboratorio verifica ese resultado desde la otra conexión. No se ha probado un servicio con muchas peticiones, procesos simultáneos en una máquina real ni archivos compartidos por red. La ordenación deliberada de las dos conexiones permite comprobar el mecanismo sin confundirlo con pruebas de escala y disponibilidad.

## El límite de busy_timeout

En una conexión con `busy_timeout`, la biblioteca tiene una política de espera ante determinadas ocupaciones. La función subyacente [sqlite3_busy_timeout](https://www.sqlite.org/c3ref/busy_timeout.html) instala un manejador que vuelve a intentar obtener el recurso. Si se agota la espera sin adquirirlo, la operación devuelve SQLITE_BUSY.

No equivale a un temporizador mínimo aplicable a cualquier conflicto. La especificación del [busy handler](https://sqlite.org/c3ref/busy_handler.html) permite que SQLite no lo invoque cuando esperar podría provocar un bloqueo circular. También hay conflictos en los que la espera no cambia las condiciones de una versión de lectura. Subir la espera de 250 ms a treinta segundos no convierte la vista antigua en una vista válida para escribir.

Por eso una aplicación que encuentra `database is locked` debe conservar un poco más de información que ese mensaje. Registra, sin valores sensibles:

- la fase: BEGIN, lectura, modificación o COMMIT;
- el modo del diario y el modo de inicio empleado;
- la duración de la unidad de trabajo;
- el código y el nombre SQLite, cuando el driver los ofrece;
- el número de intentos y si la transacción seguía activa tras el error.

En Python 3.12 las excepciones provenientes de SQLite pueden proporcionar `sqlite_errorcode` y `sqlite_errorname`. La [lista de códigos de resultado](https://www.sqlite.org/rescode.html) distingue SQLITE_BUSY, SQLITE_BUSY_SNAPSHOT y SQLITE_LOCKED, entre muchos otros. No interceptes indiscriminadamente todas las excepciones OperationalError: una tabla inexistente, una consulta mal construida y un escritor ocupado no necesitan la misma respuesta.

El timeout se configura por conexión. Si una biblioteca abre conexiones nuevas para cada trabajo, comprueba que cada una herede el límite previsto. El ajuste no se almacena como una regla universal persistente de todas las conexiones que usen el archivo. En Python, `connect(timeout=...)` recibe segundos; el PRAGMA usa milisegundos. Confundir las unidades cambia la espera por un factor de mil si se conserva el mismo número.

## Reintenta una decisión, no su última sentencia

Una política acotada puede reservar escritura, consultar, validar el stock y actualizar dentro de una transacción corta. Si aparece un conflicto de ocupación revertible, cierra la unidad antes de dormir y reinténtala desde su principio. Una variante que usa los mismos métodos del laboratorio es la siguiente. Es una propuesta de integración, no el código de una API desplegada ni una prueba de todos los fallos de E/S.

```python title="reserva.py"
import sqlite3
from time import sleep
from random import uniform

def reservar(conn, articulo, cantidad):
    if cantidad <= 0:
        raise ValueError("cantidad no positiva")
    for intento in range(3):
        try:
            conn.execute("BEGIN IMMEDIATE")
            fila = conn.execute(
                "SELECT stock FROM inventario WHERE id=?",
                (articulo,)
            ).fetchone()
            if fila is None or fila[0] < cantidad:
                conn.execute("ROLLBACK")
                return False
            conn.execute(
                "UPDATE inventario SET stock=stock-? WHERE id=?",
                (cantidad, articulo)
            )
            conn.execute("COMMIT")
            return True
        except sqlite3.OperationalError as exc:
            if conn.in_transaction:
                conn.execute("ROLLBACK")
            code = getattr(exc, "sqlite_errorcode", None)
            if (code is None or
                (code & 0xff) != sqlite3.SQLITE_BUSY or
                intento == 2):
                raise
            sleep(uniform(0.01, 0.03) * (2 ** intento))
        except BaseException:
            if conn.in_transaction:
                conn.execute("ROLLBACK")
            raise
```

Esta función supone una conexión propia, en autocommit de SQLite, sin otra transacción ya activa. No es válido llamar a BEGIN dentro de otra transacción iniciada por el framework o por el cliente. Los savepoints permiten dividir el trabajo interno, pero no terminan por sí solos una transacción exterior ni descartan su versión de lectura.

La máscara sobre el código extendido obtiene el código primario SQLite para reconocer la familia BUSY. El límite de tres intentos y las pausas ilustran una política localizada; en producción hay que escogerlas junto con el tiempo máximo de una petición. Con un timeout de 250 ms, tres operaciones bloqueadas pueden acumular aproximadamente 750 ms de espera de bloqueo, más el resto del trabajo y las pausas. El PRAGMA por sí solo no es un límite temporal global.

No incluyas correos enviados o llamadas a servicios remotos dentro de ese bloque. Si una transacción SQLite acaba en rollback, esos efectos externos no se revierten automáticamente. Sepáralos de la decisión local y, si pueden repetirse, usa un identificador estable de operación y un flujo que compruebe si ya se aplicó. Una petición cuya confirmación se perdió no debe volver a descontar una reserva por el mero hecho de que el cliente vio un timeout.

## Cuándo evitar incluso la lectura inicial

Para este ejemplo sencillo, una escritura condicional expresa la comprobación de stock directamente:

```sql
UPDATE inventario
SET stock = stock - :cantidad
WHERE id = :id
  AND stock >= :cantidad
  AND :cantidad > 0;
```

La aplicación comprueba cuántas filas modificó la sentencia. Si no cambió ninguna, no se satisfizo la condición. Esta variante evita el intervalo entre leer y escribir y no necesita llevar a memoria el valor previo del stock. Aún puede competir por el permiso de escritura, pero no hay una decisión tomada en una transacción de lectura anterior que deba recalcularse.

La propuesta no resuelve por sí misma una operación que también escribe un detalle de inventario, añade una anotación y modifica otro artículo. Si esas acciones deben ser indivisibles, vuelve a formularlas como una unidad con resultados comprobables. Puedes seguir usando la sentencia condicional dentro de una transacción IMMEDIATE.

La disciplina de duración importa. Reservar al inicio y después esperar al usuario para que acepte una confirmación retiene el turno de escritor durante toda esa pausa. Para formularios, prepara y valida los datos que no requieren acceso a la base antes de empezar. Confirma dentro de la transacción únicamente lo que depende del estado actual, registra los cambios y termina.

También evita dejar cursores abiertos mientras se realizan trabajos ajenos al almacenamiento. WAL puede permitir lecturas mientras un escritor avanza, pero una lectura prolongada puede impedir que el motor complete ciertas operaciones de checkpoint. Es otro problema, que se reproduce de forma independiente en la guía de [diagnóstico del crecimiento del WAL](/posts/sqlite-wal-crece-checkpoint-lectores/). No uses el tamaño del archivo WAL para decidir si el conflicto actual corresponde a una promoción de lectura a escritura.

Un ensayo siguiente que merezca ejecutarse en tu propia aplicación debería provocar dos solicitudes contra el mismo dato, comprobar el orden de las confirmaciones y verificar que una cantidad nunca quede negativa. Repite también con una negativa explícita de negocio, no solo con una excepción. Si el tiempo en el que la escritura permanece ocupada domina el servicio pese a esos cambios, considera una cola de escrituras en la aplicación o una base con otra arquitectura de concurrencia. La elección requiere medir el patrón real, no confiar en que un timeout mayor arregle indefinidamente una transacción que empezó en el modo equivocado.
