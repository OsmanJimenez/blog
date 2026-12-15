Un respaldo de SQLite puede abrirse, pasar `PRAGMA integrity_check` y aun así no contener el último pedido que la aplicación confirmó. En modo WAL, copiar solo `pedidos.db` mientras la aplicación sigue abierta permite ese fallo silencioso. Para una base activa, mi recomendación es crear la copia con `sqlite3.Connection.backup()` desde una conexión separada y **probar la restauración en otra ruta**. La comprobación debe incluir datos esperados, no solo que SQLite consiga leer el archivo.

El laboratorio de este artículo, ejecutado con Python 3.12.16 y SQLite 3.55.0, genera dos copias del mismo origen. La copia del archivo principal abrió y pasó los controles de integridad, pero solo tenía el pedido 1. La API de respaldo recuperó también el 2, que ya se había confirmado, y no el 3, que seguía sin confirmar. El ejercicio demuestra la pérdida bajo esas condiciones; no mide el rendimiento ni la contención de una aplicación real.

## Por qué una copia válida puede ser una copia atrasada

En modo WAL, una confirmación puede quedar registrada en `pedidos.db-wal` antes de que sus páginas se incorporen a `pedidos.db`. La base abierta sabe leer esas páginas y presentar una vista coherente: un usuario puede ver el pedido recién guardado aunque una herramienta que copie exclusivamente el archivo principal no lo vea. El archivo principal puede representar un estado anterior perfectamente válido, justo lo que hace difícil detectar el problema.

Un *checkpoint* copia páginas del WAL a la base principal. No es un respaldo: trabaja sobre el almacenamiento que ya usa la aplicación, no produce un artefacto independiente y no evita que una transacción nueva se confirme inmediatamente después. Si el problema que estás investigando es que el WAL no baja de tamaño, consulta [cómo interpretar el checkpoint y qué ocurre con los lectores abiertos](/posts/sqlite-wal-crece-checkpoint-lectores/). Si necesitas recuperar una base después de perder el origen, necesitas además una copia que se pueda abrir por separado.

Copiar también el WAL después de copiar la base principal no sustituye un protocolo de snapshots. Entre ambas lecturas puede cambiar el estado del sistema y la copia secuencial no garantiza que los archivos correspondan a un mismo instante. La [documentación de WAL](https://www.sqlite.org/wal.html) trata el archivo WAL como parte del estado persistente de una base activa. No borres ni separes el WAL del original para simplificar un respaldo.

## Laboratorio: dos copias con un pedido confirmado en el WAL

El experimento crea tres pedidos ficticios. Tras confirmar el pedido 1 fuerza un checkpoint para tener una referencia conocida. Luego confirma el pedido 2 con el *autocheckpoint* desactivado en la conexión de escritura y deja sin confirmar el pedido 3. Se conserva abierta esa conexión durante ambas copias. Así se puede distinguir un respaldo atrasado de otro que confundió datos confirmados con cambios privados de una transacción.

Guarda este ejemplo como `backup_demo.py` y ejecútalo con `python backup_demo.py`. Todo se crea en un directorio temporal. La instrucción que desactiva el *autocheckpoint* sirve para controlar el experimento; no es una configuración recomendada para producción.

```python title="backup_demo.py"
import shutil
import sqlite3
import sys
import tempfile
from contextlib import closing
from pathlib import Path

def pedidos(path):
    with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)) as db:
        assert db.execute("PRAGMA integrity_check").fetchall() == [("ok",)]
        assert db.execute("PRAGMA foreign_key_check").fetchall() == []
        return db.execute("SELECT id FROM orders ORDER BY id").fetchall()

with tempfile.TemporaryDirectory() as tmp:
    p = Path(tmp)
    src, raw, snap = (p / name for name in (
        "live.db", "file-only.db", "snapshot.db"
    ))
    ticks = []
    with closing(sqlite3.connect(src)) as writer:
        assert writer.execute("PRAGMA journal_mode=WAL").fetchone()[0] == "wal"
        writer.execute("PRAGMA wal_autocheckpoint=0")
        writer.execute("CREATE TABLE orders(id INTEGER PRIMARY KEY)")
        writer.execute("INSERT INTO orders VALUES(1)")
        writer.commit()
        assert writer.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchone()[0] == 0

        writer.execute("INSERT INTO orders VALUES(2)")
        writer.commit()
        writer.execute("INSERT INTO orders VALUES(3)")
        assert Path(str(src) + "-wal").stat().st_size > 0

        shutil.copyfile(src, raw)
        with closing(sqlite3.connect(src.as_uri() + "?mode=ro", uri=True)) as reader:
            with closing(sqlite3.connect(snap)) as dst:
                reader.backup(dst, pages=1, progress=lambda *stats: ticks.append(stats))
                assert dst.execute("PRAGMA journal_mode=DELETE").fetchone()[0] == "delete"

        assert not Path(str(snap) + "-wal").exists()
        restored = p / "restored.db"
        shutil.copyfile(snap, restored)
        print(sys.version.split()[0], sqlite3.sqlite_version)
        print("copy", pedidos(raw), "backup", pedidos(restored), "steps", ticks)
        assert pedidos(raw) == [(1,)]
        assert pedidos(restored) == [(1,), (2,)]
        writer.rollback()
```

La salida observada fue:

```text
3.12.16 3.55.0
copy [(1,)] backup [(1,), (2,)] steps [(0, 1, 2), (101, 0, 2)]
```

El tercer valor de cada tupla de progreso es el total de páginas, no el total de pedidos. En esa base se copiaron dos páginas en dos pasos; `101` corresponde a `SQLITE_DONE`. Los tamaños y el número de llamadas pueden variar. La línea importante no es la del progreso: es la que demuestra que el control negativo pasó la integridad estructural a pesar de haber perdido el pedido 2.

El ejemplo cambia a `DELETE` en el destino, no en el original. Eso permite probar explícitamente que el artefacto que se va a trasladar se abre sin un WAL propio. Se cierra la conexión antes de copiar el respaldo a la ruta de restauración. No copies un destino que otra herramienta mantiene abierto ni uses una conexión compartida con el escritor como atajo: mantén el proceso de respaldo y su archivo de destino bajo un solo dueño.

## Cómo llevar el flujo a producción

**Usa una ruta temporal nueva.** Crea el respaldo en un directorio controlado, con permisos restringidos y, si vas a renombrar el resultado localmente, en el mismo sistema de archivos que el destino final. Abre el origen en modo de solo lectura, usando una ubicación absoluta para no terminar trabajando sobre una base vacía creada por error. El usuario del proceso debe poder acceder al estado WAL requerido; no coloques un archivo principal aislado en otro directorio y lo llames origen. Si el origen no se puede abrir correctamente, el trabajo debe fallar en vez de seguir con una copia antigua.

**Copia sin mantener indefinidamente un lector abierto antes del trabajo.** La [API de SQLite](https://www.sqlite.org/backup.html) permite copiar en pasos y no necesita mantener un bloqueo de lectura sobre el origen durante toda la operación. En Python, un `pages` positivo divide el trabajo en pasos, pero `backup()` sigue siendo una llamada bloqueante para quien la ejecuta. No la ejecutes en el hilo que responde peticiones sensibles a latencia. Tampoco conviertas `pages=1` en política porque salió bien en el laboratorio: bases grandes y sistemas con escrituras continuas exigen ajustar el tamaño y medir duración, latencia de escritura y espacio utilizado. Si se escribe desde otra conexión durante la copia, SQLite puede reiniciar trabajo; no prometas que el resultado representa exactamente el primer instante del proceso. La prueba anterior mantiene una escritura sin confirmar, pero no simula un caudal sostenido de confirmaciones simultáneas.

**Separa copia, validación y retención.** No aceptes un archivo solo porque apareció en disco. Cierra el destino, ábrelo de nuevo en solo lectura y verifica integridad, versión del esquema y un mínimo de datos del negocio. Solo después promuévelo con un nombre definitivo. Un renombrado en el mismo sistema de archivos ayuda a impedir que un consumidor vea un archivo a medio escribir, pero por sí solo no prueba durabilidad ante un corte de energía. Si almacenas respaldos fuera del host, calcula un hash, súbelos por un canal seguro y confirma que el objeto remoto está disponible antes de retirar la copia anterior. El hash detecta alteraciones tras la generación; no puede detectar una transacción ausente desde el principio.

**Diseña el proceso para que falle sin empeorar el incidente.** Un volumen lleno puede dejar un archivo temporal parcial: conserva el último respaldo válido y limpia solo el directorio temporal. Evita dos tareas sobre el mismo destino; si el agendador lanza un respaldo mientras el anterior sigue activo, registra ese solapamiento y toma una decisión explícita. Mide hora de finalización, tamaño, tiempo de restauración y último marcador verificado, no filas privadas ni valores sensibles. Si el respaldo necesita un tiempo máximo, no confundas `sleep` de la API con un límite de ejecución: monitorea el trabajo fuera del proceso y trata cualquier interrupción como una copia no verificada.

## Cómo saber si la restauración sirve

Con una base cerrada de prueba, copia el artefacto a una ruta nueva y utiliza la misma versión de la aplicación que debería recuperarla. No restaures sobre una base activa. Un proceso que conserva conexiones abiertas puede continuar operando sobre un archivo anterior mientras otro observa el nuevo; los archivos laterales de una ejecución previa tampoco deben mezclarse con los de la restauración.

Aplica tres comprobaciones separadas:

1. **Estructura.** `PRAGMA integrity_check` verifica la integridad de la base; `foreign_key_check` comprueba referencias. En el laboratorio no hay relaciones entre tablas: un resultado vacío no demuestra nada sobre claves foráneas de un esquema real. Para un control frecuente, considera `quick_check` y reserva la revisión completa según el tamaño y el riesgo.
2. **Cobertura funcional.** Comprueba la versión del esquema, ejecuta consultas que usa la aplicación y confirma que está un marcador escrito y confirmado antes de iniciar el respaldo. Elige un marcador de prueba que siga existiendo cuando se ejecute la verificación. Comparar el conteo o el máximo de una base restaurada con el origen activo sin una referencia temporal puede fallar correctamente si ya hubo nuevas escrituras.
3. **Recuperación operativa.** Levanta una instancia aislada, mide desde la descarga hasta la primera lectura correcta y comprueba que puedes acceder al sistema externo que guarda los respaldos. Si existen varios archivos de base de datos o adjuntos fuera de SQLite, respáldalos por separado con una estrategia de consistencia explícita. Un `backup()` sobre la base `main` no incluye automáticamente todas las bases adjuntas ni el directorio de documentos.

Conviene probar también casos negativos con datos sintéticos: un archivo truncado que debe rechazarse, una copia íntegra pero atrasada como la del ejemplo, y un artefacto que no debe publicarse porque falla una validación. Para ejercicios de recuperación, una hora reciente en el nombre del archivo no demuestra qué datos contiene.

## Cuándo elegir otra estrategia

**`VACUUM INTO`** también puede producir una copia consistente y compacta en un nuevo archivo según la [documentación de SQLite](https://www.sqlite.org/lang_vacuum.html). Puede interesar al exportar una base donde ya no se necesita preservar páginas libres. No es el mismo mecanismo incremental que la API de respaldo y exige comprobar espacio, duración y el comportamiento de los consumidores del resultado. Por ejemplo, si una tabla no declara una clave explícita y alguna herramienta externa depende de su `rowid`, no supongas que un proceso de compactación conserva esa identidad.

**Una copia en frío** puede ser adecuada si existe una ventana de mantenimiento. Detén los escritores, cierra las conexiones y comprueba el estado en el disco antes de mover archivos. No asumas que dejar de recibir solicitudes implica que el último proceso cerró sus conexiones. Si la base todavía tiene un WAL asociado, sigue las reglas de SQLite para conservar su estado; no uses el nombre del archivo como prueba de que es prescindible.

**Un snapshot de almacenamiento** puede ser útil si necesitas respaldar varios archivos juntos y la plataforma garantiza el mismo punto de captura para todos los volúmenes pertinentes. Un trabajo que copia cada archivo por separado no ofrece esa propiedad. La garantía debe venir del sistema de almacenamiento y de tus pruebas de restauración, no de la velocidad de la copia.

Si una aplicación pequeña debe seguir disponible y el objetivo es recuperar una sola base SQLite, empieza por la API de respaldo y un ensayo de restauración. La aceptación no es «se creó un `.db`»: es «abrí una copia independiente, tiene el estado confirmado que esperaba y sé cuánto tardaría en volver a usarla».
