Si tu archivo `base.db-wal` crece aunque el servicio siga funcionando, **mira cuántos frames logró aplicar el checkpoint y si hay una lectura con una transacción abierta**. Un lector puede conservar una versión anterior de la base mientras otras conexiones siguen confirmando escrituras. En ese caso, un checkpoint pasivo puede devolver un primer valor de cero y aun así dejar la mayor parte del WAL pendiente. Mirar solo «no hubo error» o el tamaño del archivo no distingue ese caso de una reserva de espacio reutilizable.

En un fixture con SQLite 3.53.1, una lectura abierta quedó viendo una fila mientras otra conexión llegó a 41. `wal_checkpoint(PASSIVE)` devolvió `(0, 64, 3)`: aplicó tres de 64 frames observados. Al cerrar esa lectura, un checkpoint `TRUNCATE` pasó a `(0, 0, 0)` y comprobamos que el archivo WAL quedó en cero bytes. Las cifras describen una base temporal, no sirven como umbrales para una instalación real. Lo reproducible es el contraste entre una lectura abierta y una lectura que ya terminó.

## No confundas un frame con una fila

WAL registra cambios en páginas antes de trasladarlos al archivo principal. Una misma página puede recibir más de un frame con el transcurso de varias transacciones; una transacción también puede tocar varias páginas. Por eso 64 frames no significa 64 filas insertadas ni 64 transacciones pendientes de confirmar. Las 40 inserciones ya eran visibles para lecturas nuevas antes del checkpoint; consolidar esas páginas es otra operación.

Cuando un lector inicia una lectura, SQLite fija el punto del WAL que corresponde a su vista. El checkpoint puede avanzar hasta donde no cambie el estado que ese lector debe ver. Esto permite que un dashboard lea datos y otro trabajo escriba al mismo tiempo, pero una exportación lenta puede fijar una vista mucho más tiempo de lo que su consulta tardó en encontrar la primera fila.

Existen tres señales distintas que no conviene combinar en una sola: el volumen del archivo en disco; cuántos frames contiene la zona activa del log; y cuántos de esos frames se han aplicado. Aun después de aplicar el log, SQLite puede reutilizar el espacio reservado sin truncar el archivo. Si el archivo se estabiliza en un tamaño alto mientras los frames listos para checkpoint se aplican, no hagas de ese tamaño una alarma automática de lectura atascada.

## Sostén y libera una lectura en una base desechable

Usa dos conexiones al mismo archivo temporal y quita el autocheckpoint solo para esta reproducción. El ejemplo pide Python 3.12 o superior porque usa `autocommit=True`, y abre la lectura explícitamente con SQL. `BEGIN` por sí solo no demuestra que ya se fijó el snapshot: ejecutamos el primer `SELECT` antes de escribir.

~~~python
from pathlib import Path
from tempfile import TemporaryDirectory
import sqlite3

with TemporaryDirectory() as tmp:
    path = Path(tmp) / "fixture.db"
    writer = sqlite3.connect(path, autocommit=True)
    reader = sqlite3.connect(path, autocommit=True)

    try:
        assert writer.execute("PRAGMA journal_mode=WAL").fetchone() == ("wal",)
        writer.execute("PRAGMA wal_autocheckpoint=0")
        writer.execute("CREATE TABLE notes(id INTEGER PRIMARY KEY, body BLOB)")
        writer.execute("INSERT INTO notes VALUES (1, zeroblob(900))")

        reader.execute("BEGIN")
        assert reader.execute("SELECT count(*) FROM notes").fetchone() == (1,)

        for i in range(2, 42):
            writer.execute("INSERT INTO notes VALUES (?, zeroblob(900))", (i,))

        assert reader.execute("SELECT count(*) FROM notes").fetchone() == (1,)
        busy, log, checked = writer.execute(
            "PRAGMA wal_checkpoint(PASSIVE)"
        ).fetchone()
        print("con lector", busy, log, checked)
        assert busy == 0 and 0 < checked < log

        reader.execute("COMMIT")
        assert writer.execute("SELECT count(*) FROM notes").fetchone() == (41,)
        print("sin lector", writer.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchone())
        assert path.with_name(path.name + "-wal").stat().st_size == 0
    finally:
        reader.close()
        writer.close()
~~~

El fixture ejecutado cerró la conexión lectora después del `COMMIT` y antes del `TRUNCATE`; conservarla abierta pero sin transacción no debería retener el snapshot. Deja el cierre final incluso si ajustas el script. Los totales exactos dependen de configuración y versión; mantén la aserción sobre la relación entre frames en lugar de exigir 64 para cualquier entorno.

## Lee las tres columnas en el orden adecuado

- **Busy**: un uno indica que el modo solicitado no pudo completarse por contención en los casos descritos por SQLite. Cero no implica que se aplicó todo; el modo pasivo intenta lo posible sin esperar a que otros terminen.
- **Log**: número de frames del WAL que el checkpoint observó.
- **Checkpointed**: cuántos frames han sido volcados al archivo principal. Compara los dos últimos campos dentro del mismo resultado. Si no hay WAL aplicable, ciertos resultados pueden ser negativos; no los conviertas en una cantidad de bytes o en cero sin considerar qué modo de diario está vigente.

`PASSIVE` hace trabajo; no es una consulta de telemetría totalmente inocua. Si necesitas observar producción, coordina la frecuencia y mira las métricas existentes antes de programar checkpoints adicionales. `FULL`, `RESTART` y `TRUNCATE` hacen peticiones más fuertes y pueden esperar a lectores o escritores en función de sus modos y del manejador de ocupación. No uses `TRUNCATE` cada vez que crezca el archivo: limpiar espacio local puede aumentar la latencia de trabajo que todavía tiene que terminar.

## Distingue retención de un checkpoint que nunca se programó

Si mantienes muchos procesos, revisa el ajuste `wal_autocheckpoint` de la conexión que escribe. El ejemplo lo desactiva para hacer visible el avance parcial. En producción, valor cero en la conexión responsable significa que no hay ese mecanismo automático allí. Un checkpoint manual que progresa inmediatamente, incluso si la carga no cambió, puede apuntar a esa configuración en lugar de a un lector largo. Identifica quién era responsable del checkpoint antes de introducir otro ciclo en otra parte del sistema.

Cuando el tamaño sí es parte del problema, toma varias muestras separadas. Si después de una transacción larga vuelve a avanzar `checkpointed`, pero el archivo no se encoge, eso puede ser reutilización. Si `log` sigue subiendo y `checkpointed` queda fijo, hay una carga persistente que merece inspección. No traduzcas esa diferencia directamente a tamaño de datos de usuario: los frames son páginas del motor y hay metadatos de archivo. Incluye espacio libre del volumen y el costo del intervalo de observación en tu decisión.

Un repro más cercano al problema podría utilizar un lector que obtiene primero un lote de filas y se queda esperando que otra operación consuma sus datos. Mide el tiempo que el cursor permanece abierto y cuándo se confirma o se revierte la transacción. Repite devolviendo las filas a memoria y cerrando la lectura antes de esa espera, solo en un dataset de tamaño seguro. Si el checkpoint avanza, cambiaste una frontera que puede investigarse. Si no cambia, identifica lectores de otros procesos y verifica si hay un escritor o checkpoint simultáneo antes de atribuirlo a un defecto del motor.

## Encuentra quién conserva la vista antes de ajustar SQLite

Empieza en el proceso que posee la base. Instrumenta el tiempo entre abrir y cerrar transacciones de lectura, no solo la duración del `SELECT`. Un generador puede leer filas gradualmente mientras envía una descarga; un callback puede guardar el cursor y terminar de usarlo más tarde; una capa de persistencia puede dejar la transacción abierta hasta cerrar una respuesta. Si ves que las consultas tardan milisegundos pero las transacciones duran minutos, ya sabes qué frontera mirar.

Una opción es paginar y cerrar entre páginas si aceptar que una exportación cambie durante el recorrido es correcto. Si el resultado exige una vista consistente, cortar la transacción silenciosamente puede duplicar u omitir registros cuando el origen cambia. Considera generar una instantánea explícita por separado o programar esa exportación fuera del período de escrituras intensivas. Es un intercambio entre espacio, latencia y consistencia, no una bandera que deba aplicarse a todas las consultas.

Tampoco borres manualmente el archivo WAL porque parezca «temporal». Contiene parte del estado persistente mientras no se haya integrado en el archivo principal. Para copias coherentes usa un mecanismo compatible con SQLite y no copies solo el archivo principal en mitad de una ejecución activa. Repite la prueba en una copia desechable con varias lecturas y escrituras si sospechas que el entorno real tiene un problema de coordinación. Registra la hora del snapshot más viejo, el estado de frames y si los cambios vuelven a avanzar al acortar esa lectura. Esos tres datos valen más que fotografiar un archivo grande una sola vez.
