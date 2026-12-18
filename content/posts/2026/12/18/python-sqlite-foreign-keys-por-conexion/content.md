Si una tabla de SQLite acepta una fila cuyo padre no existe, comprueba primero la conexión que ejecutó la escritura. Que el esquema contenga `REFERENCES` no prueba que esa conexión esté aplicando la restricción. En Python 3.12 o posterior, abrir directamente con `autocommit=False` y ejecutar después `PRAGMA foreign_keys = ON` puede dejar la verificación apagada: Python ya abrió una transacción y SQLite no cambia esa opción dentro de ella.

La corrección consiste en habilitar y leer el ajuste antes de iniciar la primera transacción, en cada conexión física que crea la aplicación. En una prueba con Python 3.12.16 y SQLite 3.55.0, una conexión aceptó una tarea huérfana, y otra conexión al mismo esquema rechazó una escritura equivalente con `SQLITE_CONSTRAINT_FOREIGNKEY`. La segunda conexión también pudo detectar la fila que dejó la primera: activar el ajuste protege las escrituras posteriores, pero no sanea los datos existentes. La prueba usa una base sintética en memoria y no mide carga, bloqueos ni rendimiento de un pool.

## Distingue el esquema, la conexión y los datos

Imagina una aplicación donde cada tarea necesita pertenecer a una lista. La declaración `lista_id INTEGER NOT NULL REFERENCES lista(id)` expresa dos reglas diferentes. La columna no acepta nulos porque una tarea sin lista no existe en el modelo. Y el valor que sí recibe debe aparecer como identificador de una lista. Una declaración `REFERENCES` sin `NOT NULL` serviría para otra decisión: permitir tareas sin lista, pero verificar la relación cuando tienen una. No diagnostiques con un valor nulo si lo que quieres probar es una referencia no existente.

El esquema viaja con la base de datos. En cambio, `PRAGMA foreign_keys` afecta el estado de la conexión que ejecuta la instrucción. Activarlo en una consola para crear el esquema, en un proceso de migración o en la primera conexión de un pool no configura las demás. El valor inicial puede depender de cómo se compiló SQLite; por eso no conviene asumir ni que siempre está apagado ni que el binario que funciona en desarrollo selecciona el mismo valor que el de producción. La [documentación de soporte de claves foráneas](https://www.sqlite.org/foreignkeys.html) también describe cómo detectar una implementación que no devuelve un valor para ese ajuste.

Hay una tercera pregunta: ¿el contenido actual cumple las relaciones declaradas? Ver un `1` en el pragma no demuestra eso. Una versión anterior de la aplicación pudo escribir sin comprobación; una importación pudo usar una conexión diferente. En ese caso, es perfectamente posible tener referencias inválidas antiguas y nuevas escrituras protegidas. La inspección del esquema, la lectura del ajuste y la auditoría de datos son controles complementarios.

## Abre la conexión en el orden correcto

Para utilizar el modo de transacciones gestionadas por Python, abre primero con `autocommit=True`, habilita y comprueba el pragma y luego cambia a `autocommit=False`. Durante la preparación no debes ejecutar trabajo de negocio. Ese estado es solo la ventana en la que puedes configurar SQLite antes de que Python inicie la transacción. Si no puedes constatar el resultado, cierra la conexión y trata el problema como un fallo de inicialización, no como una advertencia que permita continuar sin integridad.

Este ejemplo abre dos conexiones sucesivas a la misma base en memoria. La primera conexión permanece abierta para conservar la base. Los parámetros de la URI sirven para compartir **esta** base de prueba entre conexiones; no son un requisito de la solución. Para una base normal en disco basta con pasar su ruta y omitir `uri=True`. No uses la base de una aplicación real para insertar las filas inválidas del experimento.

```python title="prueba_claves_foraneas.py"
import sqlite3
from contextlib import closing

def conectar(uri):
    c = sqlite3.connect(uri, uri=True, autocommit=True)
    try:
        c.execute("PRAGMA foreign_keys = ON")
        if c.execute("PRAGMA foreign_keys").fetchone() != (1,):
            raise RuntimeError("SQLite no activó las claves foráneas")
        c.autocommit = False
        return c
    except BaseException:
        c.close()
        raise

uri = "file:ejemplo_fk?mode=memory&cache=shared"
with closing(sqlite3.connect(uri, uri=True, autocommit=True)) as inicial:
    inicial.executescript("""
        CREATE TABLE lista (id INTEGER PRIMARY KEY);
        CREATE TABLE tarea (
            id INTEGER PRIMARY KEY,
            lista_id INTEGER NOT NULL REFERENCES lista(id)
        );
        INSERT INTO lista VALUES (1);
    """)
    with closing(sqlite3.connect(uri, uri=True, autocommit=False)) as mal:
        mal.execute("PRAGMA foreign_keys = ON")
        assert mal.in_transaction
        print("Configurada tarde:", mal.execute("PRAGMA foreign_keys").fetchone())
        mal.execute("INSERT INTO tarea VALUES (10, 99)")
        mal.commit()

    with closing(conectar(uri)) as bien:
        print("Configurada antes:", bien.execute("PRAGMA foreign_keys").fetchone())
        try:
            bien.execute("INSERT INTO tarea VALUES (11, 99)")
        except sqlite3.IntegrityError as error:
            bien.rollback()
            print(error.sqlite_errorname)
        else:
            raise AssertionError("Se aceptó una referencia inexistente")
        bien.execute("INSERT INTO tarea VALUES (12, 1)")
        bien.commit()
        print("Filas:", bien.execute("SELECT * FROM tarea ORDER BY id").fetchall())
        print("Infracciones:", bien.execute("PRAGMA foreign_key_check").fetchall())
```

La salida observada fue:

```text
Configurada tarde: (0,)
Configurada antes: (1,)
SQLITE_CONSTRAINT_FOREIGNKEY
Filas: [(10, 99), (12, 1)]
Infracciones: [('tarea', 10, 'lista', 0)]
```

La primera parte presupone que la compilación local parte con la protección desactivada. Si la primera lectura devuelve `1`, eso no contradice la regla del pragma: la conexión pudo empezar con la protección activa. Para aislar el efecto en esa compilación, abre la conexión defectuosa con `autocommit=True`, fija el pragma en `OFF` en la base temporal, cambia a `autocommit=False` y repite la activación tardía. No adaptes un entorno de producción para que coincida con la salida del ejemplo; el resultado relevante es que el intento dentro de la transacción no modifica el estado previo.

El paso negativo importa más que obtener una configuración prometedora. La excepción demuestra que el motor rechazó una fila deliberadamente inválida, y la inserción válida demuestra que la conexión no está rechazando cualquier operación. La consulta final distingue ambas tareas: la huérfana antigua permanece, y la tarea con una lista existente sí se guardó. No se ensayó el borrado de un padre ni una cascada; esas decisiones dependen de la declaración concreta del esquema.

## No confundas los dos sentidos de autocommit

La [referencia de sqlite3 para Python 3.12](https://docs.python.org/3.12/library/sqlite3.html#transaction-control) distingue el atributo que controla Python del estado de transacción de SQLite. Con `autocommit=False`, la biblioteca abre una transacción al conectar y vuelve a abrir otra al confirmar o deshacer. Por eso una solución que llama a `commit()` justo antes del pragma es engañosa: puede terminar un lote, pero no necesariamente coloca la conexión en el estado que necesitas para cambiar la opción. Además, al confirmar podrías guardar trabajo que no te correspondía confirmar.

Puedes consultar `in_transaction` para observar el estado de SQLite. Usa ese dato para diagnosticar, no para diseñar una rutina que interrumpa arbitrariamente el trabajo en curso. Cambiar `autocommit` a `True` en una conexión con trabajo pendiente puede confirmarlo. Para cambiar la configuración de un pool ya en servicio, es más fácil razonar sobre conexiones nuevas y la retirada de las antiguas que alternar el modo en una conexión prestada.

Si tu aplicación controla las transacciones con SQL explícito, puedes conservar `autocommit=True` después de activar el pragma y emitir `BEGIN`, `COMMIT` o `ROLLBACK` cuando corresponda. En ese modo los métodos Python `commit()` y `rollback()` no realizan esa tarea. La alternativa da control sobre cuándo empieza cada transacción, pero obliga a cubrir salidas por error y no es intercambiable con el ejemplo. En versiones anteriores a Python 3.12 el atributo no existe; bajo el control legado, prepara la conexión antes de la primera instrucción que abra una transacción y haz explícita la estrategia utilizada por esa versión.

## Lleva el control al pool y al proceso de importación

Si una biblioteca crea conexiones por ti, busca el punto de inicialización de cada conexión física. Conviene que una prueba de integración abra varias a través de la configuración real, no que tome una sola conexión elegida por azar. Obtén el valor del pragma, ejecuta una escritura inválida con datos sintéticos y confirma que las escrituras correctas siguen funcionando. Si el problema aparece después de una reconexión o al arrancar un proceso de trabajo nuevo, comprueba ese camino también. Un diagnóstico que solo pasa en la primera conexión no cubre el ciclo de vida que genera la inconsistencia.

Para una base existente, corre primero `PRAGMA foreign_key_check` sobre una copia adecuada. El resultado identifica la tabla hija, la fila cuando tiene `rowid`, la tabla padre y el identificador de la relación. Este último sirve para consultar las relaciones de la tabla con `PRAGMA foreign_key_list`. Si hay infracciones, clasifícalas antes de tocar filas: quizá haya que reconstruir listas legítimas, remapear claves que cambiaron en una importación o descartar tareas que nunca debieron almacenarse. No borres las filas por el mero hecho de que aparezcan en la auditoría. Establece la regla de producto, conserva una copia recuperable y verifica que la misma consulta ya no devuelva infracciones tras el saneamiento.

También diferencia `foreign_key_check` de una comprobación estructural de la base. La [referencia de pragmas](https://www.sqlite.org/pragma.html#pragma_foreign_key_check) describe qué revela cada comando. Ver una comprobación general satisfactoria no equivale a tener todas las referencias resueltas. Si la tabla declara varias claves foráneas, revisa la relación concreta que el pragma indica antes de deducir qué columna corregir. Y si los errores solo surgen con una parte de las tablas, inspecciona cómo se declaró la clave padre: la documentación de SQLite detalla los requisitos de unicidad y de intercalación aplicables a esa referencia.

## Ajusta la prueba al contrato de datos

Para reproducir un problema de borrado, no reutilices únicamente el caso de inserción inválida. Una relación con la acción predeterminada y otra con `ON DELETE CASCADE` esperan consecuencias distintas: una impide confirmar un estado inconsistente y la otra introduce la eliminación de filas hijas. Comprueba el conjunto de filas que debe sobrevivir. Si el dominio exige conservar historial, una cascada probablemente no sea la herramienta correcta. Tampoco asumas que cada restricción se verifica en el mismo instante: una clave declarada diferida puede admitir un estado provisional durante una transacción y rechazarlo al confirmar. En ese caso, la prueba debe incluir el `commit`, no detenerse después de ejecutar el `INSERT`.

Finalmente, revisa el recorrido de los datos y no solo la conexión que atiende solicitudes. Una tarea de mantenimiento, una herramienta de importación o un script antiguo son escritores con sus propias conexiones. Centralizar el ajuste en una fábrica es útil si esos caminos pasan por ella; si cada herramienta abre directamente el archivo, documenta cómo asegura su configuración y prueba sus efectos por separado. Guíate por tres señales distintas: la restricción existe en el esquema, el intento inválido falla en cada clase de conexión y la auditoría de las filas históricas sale limpia. Ninguna de las tres sustituye a las demás.

Si ya ejecutas copias de seguridad, como en [la guía de backup en caliente de SQLite](/posts/sqlite-backup-en-caliente-python/), añade la comprobación de integridad referencial a una restauración de prueba. El hecho de que se abra la copia no confirma que las tablas estén relacionadas según tu contrato. Abrir dos conexiones sobre la copia con la misma configuración que el servicio permite verificar que ambas parten del estado esperado sin tocar la base que sigue recibiendo escrituras. Si una migración reconstruye una tabla, devuelve los errores de integridad como una salida diferente de un problema de bloqueo, porque reintentar no repara una fila huérfana.

En las pruebas del pool, evita medir una sola escritura si el pool conserva conexiones previamente abiertas. Introduce un caso que retire una conexión y obligue al adaptador a abrir otra. Comprueba el valor del pragma antes de la primera operación y luego una inserción inválida que deba rechazarse. Repite una inserción válida para descartar una configuración que impida todo acceso. Son controles propuestos para ese servicio, no una validación que haya hecho el laboratorio en memoria.

## Fuentes

- [SQLite: soporte de claves foráneas](https://www.sqlite.org/foreignkeys.html)
- [SQLite: comprobación de claves foráneas](https://www.sqlite.org/pragma.html#pragma_foreign_key_check)
- [Python 3.12: control de transacciones en sqlite3](https://docs.python.org/3.12/library/sqlite3.html#transaction-control)
