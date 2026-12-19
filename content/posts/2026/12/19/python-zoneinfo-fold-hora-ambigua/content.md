Un formulario recibe «1 de noviembre, 01:30» para una reserva en Nueva York. En 2026, ese día el reloj vuelve de las 02:00 a la 01:00. La hora solicitada existe dos veces. Añadir `ZoneInfo("America/New_York")` a un `datetime` no resuelve qué reserva quiso hacer la persona: Python elige un desplazamiento por defecto. La forma de detectarlo es **probar los dos valores de `fold`, convertir cada candidato a UTC y verificar que vuelve a la misma hora local**.

La misma comprobación detecta el problema opuesto. En marzo, cuando se adelanta el reloj, una hora como 02:30 puede no existir. Un objeto con zona horaria no es una prueba de validez: `datetime` permite construirlo, y hasta calcular un timestamp. Tu aplicación todavía tiene que decidir qué hacer con esa entrada.

El laboratorio de abajo se ejecutó con Python 3.12.16 y datos IANA 2026c del sistema. Comprobó cuatro entradas y reprodujo un resultado que importa si usas fechas como llaves: **dos horas locales que Python considera iguales pueden representar instantes separados por una hora**. No se probaron calendarios externos ni ajustes automáticos de reservas.

## Primero separa el horario de pared del instante

Un horario de pared es lo que se lee en el reloj. «01:30 del 1 de noviembre» no lleva implícito un orden global. Un instante es un punto de la línea temporal, como `2026-11-01T05:30:00+00:00`. Una zona IANA relaciona ambos usando reglas que dependen de fecha y lugar; no es un alias de un desplazamiento fijo.

Eso importa al definir tu contrato. Si el cliente ya envía un instante con desplazamiento, `01:30-04:00` y `01:30-05:00` son dos valores distintos. Si solo envía fecha, hora y ciudad, al servidor le falta una decisión en los casos ambiguos. Para un evento público quizá el organizador deba confirmarla. Para una ejecución recurrente quizá el producto deba publicar una política que diga qué hacer. En ningún caso es información que aparezca por conversión.

`ZoneInfo` usa nombres como `America/New_York`. Evita inferirlo de abreviaturas como EST: describir un lugar, expresar un desplazamiento y escoger un instante son operaciones distintas. Lo mismo aplica a equipos que suelen trabajar con UTC−05:00. Usar ese desplazamiento para todas las citas elimina la transición del modelo, no del horario de la persona que hizo la reserva fuera de Colombia.

## No uses `fold` como indicador de validez

`fold=0` y `fold=1` diferencian la primera y la segunda ocurrencia en un intervalo repetido. Sin embargo, `replace(tzinfo=zona, fold=1)` no certifica que haya una segunda ocurrencia. En un día ordinario, ambos intentos pueden producir exactamente el mismo instante; en un hueco pueden producir dos desplazamientos distintos a pesar de que ninguno sea válido. Por eso «si cambia el offset, es ambiguo» falla justo en el caso que quieres distinguir.

La comprobación ocurre en esta dirección:

1. Coloca la zona sobre la hora local sin convertir todavía lo que escribió el usuario.
2. Convierte el candidato a UTC. Esto identifica un instante.
3. Convierte ese instante de vuelta a la zona original y compara solo la fecha y hora locales.
4. Quédate con los instantes que vuelvan a la entrada. Elimina duplicados en UTC, no en la zona local.

Una ida y vuelta por la zona original sin cambiar a UTC no sirve: la conversión puede devolverte el mismo objeto sin reconstruir la hora de pared. Pasar por UTC obliga a reinterpretar el instante. En el hueco de marzo, uno de los intentos regresa por el lado anterior del salto y el otro por el posterior; ninguno regresa a las 02:30 solicitadas. En noviembre, ambos vuelven a 01:30, pero con offsets distintos.

## Un laboratorio para reproducir los tres resultados

Guarda el código como `horas-locales.py` y ejecútalo con `python horas-locales.py`. Hace falta la base de zonas del sistema o el paquete `tzdata` documentado por Python. Si el despliegue no trae ninguna de las dos, resuelve ese requisito explícitamente. No reemplaces una zona desconocida por UTC para que la petición pase: cambiarías su significado.

```python title="horas-locales.py"
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

def candidates(wall, zone):
    if wall.tzinfo is not None:
        raise ValueError("Se esperaba una hora local sin zona")
    instants = set()
    for fold in (0, 1):
        local = wall.replace(tzinfo=zone, fold=fold)
        utc = local.astimezone(timezone.utc)
        back = utc.astimezone(zone).replace(tzinfo=None)
        if back == wall:
            instants.add(utc)
    return sorted(instants)

ny = ZoneInfo("America/New_York")
bog = ZoneInfo("America/Bogota")
repeated = datetime(2026, 11, 1, 1, 30)
missing = datetime(2026, 3, 8, 2, 30)
normal = datetime(2026, 11, 1, 3, 30)

rows = (
    ("repetida", repeated, ny, ["2026-11-01T05:30:00+00:00", "2026-11-01T06:30:00+00:00"]),
    ("inexistente", missing, ny, []),
    ("normal", normal, ny, ["2026-11-01T08:30:00+00:00"]),
    ("Bogotá", repeated, bog, ["2026-11-01T06:30:00+00:00"]),
)
for label, wall, zone, expected in rows:
    actual = [dt.isoformat() for dt in candidates(wall, zone)]
    assert actual == expected, (label, actual)
    print(label, actual)

earlier = repeated.replace(tzinfo=ny, fold=0)
later = repeated.replace(tzinfo=ny, fold=1)
assert earlier == later
assert (later.astimezone(timezone.utc) - earlier.astimezone(timezone.utc)).total_seconds() == 3600
print("local igual", earlier == later, "instantes iguales", earlier.timestamp() == later.timestamp())
```

Salida observada:

```text
repetida ['2026-11-01T05:30:00+00:00', '2026-11-01T06:30:00+00:00']
inexistente []
normal ['2026-11-01T08:30:00+00:00']
Bogotá ['2026-11-01T06:30:00+00:00']
local igual True instantes iguales False
```

La hora repetida es el caso en el que el usuario necesita dos opciones. La inexistente es un error de entrada o una invitación a elegir otra hora. La normal produce exactamente un instante, incluso aunque hayas ensayado dos veces. Bogotá usa el mismo horario de pared que el primer caso, pero solo tiene una opción para esa fecha. Eso comprueba que el resultado viene de las reglas de la zona y no de una excepción escrita para el día del año.

La última línea no es un error del intérprete. Cuando dos `datetime` usan el mismo objeto de zona, su igualdad local no distingue el `fold`. Por eso el conjunto de candidatos guarda valores UTC. Si guardaras primero los objetos locales en un conjunto, podrías perder uno antes de convertirlo. Para ordenar eventos globales o calcular duración real entre las dos ocurrencias, convierte primero a UTC. Restar las dos fechas de pared como si fueran un cronómetro respondería otra pregunta.

## Diseña una respuesta que no decida por el usuario

En una API para reservas, es suficiente separar el contrato de entrada del resultado del resolvedor. Fecha y hora local más nombre de zona son la intención inicial. Para una única opción, guarda el instante y reenvía al cliente lo que se resolvió. Para dos opciones, devuelve ambas, con su UTC y la representación local con offset. En la interfaz queda más claro «01:30 (UTC−04:00), primera vez» frente a «01:30 (UTC−05:00), segunda vez» que mostrar dos radios idénticos.

Si el cliente elige una opción, el servidor puede verificar que el instante elegido siga siendo uno de los candidatos calculados para la zona y la entrada. No necesitas exponer `fold` como parte obligatoria del formulario: es útil dentro de Python, pero un instante de la lista es más interoperable. Tampoco deduzcas la elección de la zona del navegador si la cita tiene lugar en otra ciudad. Una persona en Bogotá puede reservar para Nueva York, y el dispositivo no conoce por sí solo esa intención.

Para cero opciones, no adoptes «mover una hora» como arreglo universal. Un negocio de entregas podría preferir proponer la hora válida siguiente; una agenda médica podría exigir confirmación; un recordatorio personal podría ofrecer omitir esa ocurrencia. Se parecen en la implementación, pero no en la promesa. Además no todos los cambios son de una hora. Si decides sugerir alternativas, deja claro que son propuestas y vuelve a pasarlas por el mismo resolvedor.

Hay flujos en los que preguntar sería un costo innecesario. Un trabajo automático que genera un informe puede fijar por diseño «ejecutar solo en la primera repetición» y «si no hay hora válida, ejecutar en la próxima ventana». Debe elegir la política antes de desplegar, probarla y registrar qué candidato se usó. No confundas ese caso con una reserva que pudo elegir otro instante. Tampoco uses la aceptación técnica del `datetime` como si fuera la política del negocio.

## Qué guardar depende de si el usuario prometió una hora o un instante

Para un evento aceptado y único, el instante UTC es una buena base para notificaciones, orden cronológico y duración. Guarda también la zona de presentación si necesitas volver a mostrar el horario que vio la persona. Dos zonas pueden compartir el mismo offset en un día y divergir después.

Para una recurrencia como «cada lunes a las 09:00 en Nueva York», preservar solo UTC contesta otra pregunta. Si sumas siete días al instante y vuelves a la zona, la hora local puede cambiar al pasar una transición. Preserva la regla de calendario y el nombre de zona, calcula cada próxima hora local y resuélvela con una política explícita en los bordes. Si hay una regla de negocio sobre cambios de tzdata, decide también si recalcular las fechas futuras aún no confirmadas. El laboratorio no demuestra una política de recurrencias; demuestra el paso de resolución que esta necesita.

No uses el instante como única clave de una tabla de reservas si dos personas pueden reservar recursos distintos al mismo tiempo. Identidad de negocio e instante no son lo mismo. La comprobación de UTC aquí evita colapsar dos repeticiones de un reloj. No sustituye una restricción de disponibilidad por sala, persona o recurso, ni previene confirmaciones concurrentes desde dos clientes.

## Cómo probarlo sin depender de la zona del servidor

Fija fecha, hora y zona en el fixture. Crea al menos un control ordinario, un salto y una repetición. Registra la versión de la base de zonas si tus resultados dependen de fechas futuras o de reglas recientes. Si ejecutas la misma suite en imágenes distintas, verifica de dónde toma Python los datos: `zoneinfo` puede usar los datos del sistema o el paquete `tzdata`, y sus versiones no tienen por qué coincidir. Haz que una zona ausente se vea como fallo de entorno, no como cita inválida.

En integración, prueba que un candidato de la primera ocurrencia no se vuelva la segunda después de pasar por JSON y base de datos. Conserva el desplazamiento de una respuesta de usuario o convierte al instante UTC explícito. Añade una prueba que rechace un valor elegido que no estaba entre los candidatos. Comprueba también que el texto que muestra el cliente distingue las dos opciones: un almacenamiento correcto no ayuda si el formulario enseña dos opciones idénticas. Los asserts de aquí comprueban solo la resolución y la diferencia temporal, no esos pasos de la interfaz.

Una pista útil al depurar: imprime, por separado, el valor local solicitado, la zona IANA, los candidatos UTC y la hora de pared de regreso. Si los candidatos regresan a una hora diferente, es un hueco; si dos instantes regresan a la misma entrada, es una repetición. Esa salida te dice dónde se perdió la distinción. Registrar solo «01:30» o solo «UTC−05:00» mezcla síntomas que requieren decisiones distintas.

## Qué decisión tomar

Usa una conversión directa cuando ya conoces el instante. Si recibes una hora de pared en una zona, valida por ida y vuelta: cero candidatos requiere resolver un hueco, uno se puede aceptar y dos requieren una decisión. Y si vas a comparar los resultados entre sí, lleva primero ambos a UTC. Es un cambio pequeño que evita transformar una ambigüedad de calendario en una reserva aparentemente confirmada.

## Fuentes

- [Python 3.12: ZoneInfo y datos de zonas horarias](https://docs.python.org/3.12/library/zoneinfo.html)
- [Python 3.12: datetime y comparación de fechas](https://docs.python.org/3.12/library/datetime.html#datetime-objects)
- [PEP 495: desambiguación de tiempos locales](https://peps.python.org/pep-0495/)
