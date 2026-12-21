Un manifiesto de Aivora puede declarar una dependencia obligatoria que no existe y aun así pasar el JSON Schema. También puede incluir un campo desconocido en la raíz, pero el mismo esquema rechaza un campo inesperado dentro de una entrada de `dependencies`. No son contradicciones: el contrato describe cómo se escribe el documento, no qué recursos están disponibles para usarlo.

El caso permite separar dos preguntas que suelen mezclarse en una sola luz verde: **¿la declaración tiene la forma correcta?** y **¿el conjunto de recursos que declara se puede resolver?** Esta distinción sirve para diseñar un importador o un catálogo de recursos versionados sin pedirle al esquema que responda por el estado de un catálogo externo. Revisamos el [esquema público de Aivora fijado por commit](https://github.com/OsmanJimenez/Aivora/blob/15fd1ba4f5aa3ebef80aacbe23340e8bb4bce71f/content-development-kit/schemas/aivora-manifest.schema.json) y ejecutamos ocho variantes sintéticas en Python 3.12.16 con jsonschema 4.26.0. No instalamos recursos ni ejecutamos la aplicación o su sincronización.

## Qué usa Aivora como contrato

El artefacto del kit declara JSON Schema 2020-12. En la raíz exige `schemaVersion`, `type`, `id` y `version`. La primera es una constante con valor `"1.0"`; la última es una cadena que debe ajustarse a un patrón con tres componentes numéricos y sufijos opcionales. No conviene intercambiarlas: actualizar el recurso de `1.2.0` a `1.3.0` no implica cambiar la versión de la forma del manifiesto. A la inversa, un cambio en la forma podría afectar a lectores de recursos que no cambiaron de contenido. El patrón tampoco debe presentarse como un comparador de versiones ni como una implementación completa de SemVer.

La propiedad `type` distingue cuatro clases: `skill`, `archetype`, `rule` y `knowledge`. Si el documento contiene `dependencies`, cada elemento tiene su propio tipo, identificador, versión y relación. Una relación puede ser `required`, `recommended`, `optional`, `compatible` o `related`. El esquema reconoce esas etiquetas; el catálogo o la herramienta que lo consuma tendría que decidir qué hacer con cada una. Por ejemplo, nada en la comprobación de un `enum` decide por sí solo si la ausencia de una dependencia recomendada debe ser un aviso o no aparecer en la interfaz.

El contraste más útil está en `additionalProperties`. En la raíz es `true`; en cada objeto dentro de `dependencies` es `false`. Un campo como `teamNote` entra en la raíz aunque el esquema no defina cómo interpretarlo. En cambio, una clave adicional como `relation`, escrita al lado de la válida `relationship`, no pasa dentro de la dependencia. Esto se desprende de dónde está escrita cada regla en el archivo y se puede comprobar sin levantar una aplicación Angular.

## La apertura tiene un costo y el cierre también

Aceptar datos adicionales a nivel raíz permite que una herramienta adjunte información sin que todos los lectores tengan que conocerla. Ese margen no equivale a decir que un consumidor reconozca el campo, que lo conserve al reexportar o que un segundo lector lo interprete igual. Si necesitas ese comportamiento, agrégalo como condición comprobable del importador y del exportador. La validación declarativa sola no controla una operación que lee, transforma y vuelve a escribir el documento.

Además, la apertura puede dejar pasar erratas en propiedades opcionales. Si escribes `displayname` donde querías `displayName`, el hecho de que el documento pase no significa que aparezca el nombre visible esperado. Cerrar toda la raíz detectaría la errata, pero también rechazaría las extensiones de lectores antiguos. Un punto intermedio para un contrato propio sería reservar un contenedor `extensions` o agregar un diagnóstico no bloqueante para claves raíz desconocidas: es una alternativa de diseño, no una característica observada de Aivora.

En las dependencias el costo cambia. Ese objeto es pequeño y cada campo participa en una decisión sobre otro recurso. Una clave que parezca una relación, pero no lo sea, puede dar a un editor humano la impresión de que la declaración hace algo. Detectarla con un error estructural es más barato que diagnosticar luego una resolución distinta de la esperada. Si mañana se necesita introducir una clave en cada dependencia, el cierre obliga a coordinar la actualización del esquema con los productores y lectores que usen esa entrada. No es «más estricto siempre es mejor»; es elegir la frontera en que un dato desconocido hace más daño que una extensión rechazada.

## Ocho cambios sobre un manifiesto desechable

Descarga el archivo público de la revisión citada como `aivora-manifest.schema.json`. En un entorno Python aislado instala `jsonschema==4.26.0`. El laboratorio solo usa el archivo local del esquema y un documento en memoria. Ni consulta el catálogo ni descarga las dependencias declaradas.

```python
from copy import deepcopy
from pathlib import Path
import json
from jsonschema import Draft202012Validator

schema = json.loads(Path("aivora-manifest.schema.json").read_text())
Draft202012Validator.check_schema(schema)
validator = Draft202012Validator(schema)

base = {
    "schemaVersion": "1.0", "type": "skill",
    "id": "resumir-acta", "version": "1.2.0",
    "dependencies": [{
        "type": "knowledge", "id": "formato-acta",
        "version": "1.0.0", "relationship": "required",
    }],
}
tests = [
    ("base", None, None, True),
    ("extra-root", "root", {"teamNote": "revisar notas"}, True),
    ("nested-typo", "dep", {"relation": "required"}, False),
    ("wrong-enum", "dep", {"relationship": "mandatory"}, False),
    ("unknown-version", "dep", {"version": "texto"}, True),
    ("missing-target", "dep", {"id": "no-existe"}, True),
    ("new-schema", "root", {"schemaVersion": "2.0"}, False),
    ("duplicate-tags", "root", {"tags": ["notas", "notas"]}, False),
]
for label, target, patch, valid in tests:
    item = deepcopy(base)
    if target:
        fields = item if target == "root" else item["dependencies"][0]
        fields.update(patch)
    errors = list(validator.iter_errors(item))
    assert (not errors) == valid, label
    print(label, [(list(e.absolute_path), e.validator) for e in errors])
```

Se prueban mutaciones independientes; de lo contrario una errata de una variante podría impedir ver el resultado de la siguiente. Los datos de nombre, versión y contenido son inventados. `check_schema` primero valida el propio contrato; luego `iter_errors` valida cada documento y conserva la ruta del error. No hay que interpretar un mensaje completo en inglés para decidir si la clave que falló era una relación o la versión del contrato.


## Qué mostró la prueba y qué falta por comprobar

| Variante | Resultado estructural | Lectura |
| --- | --- | --- |
| Base | Acepta | Incluye los campos obligatorios con los tipos esperados. |
| `teamNote` en la raíz | Acepta | No prueba que la aplicación muestre o conserve esa nota. |
| `relation` adicional dentro de la dependencia | Rechaza | `additionalProperties` falla en `dependencies[0]`. |
| `relationship: "mandatory"` | Rechaza | El texto no pertenece al `enum`. |
| `version: "texto"` dentro de la dependencia | Acepta | En esa posición el esquema solo exige una cadena. |
| `id: "no-existe"` dentro de la dependencia | Acepta | El identificador respeta el patrón; no hay catálogo que consultar. |
| `schemaVersion: "2.0"` | Rechaza | Falla la constante del esquema de esta revisión. |
| `tags: ["notas", "notas"]` | Rechaza | Los elementos del array de etiquetas deben ser únicos. |

El control de versión es fácil de perder en una revisión rápida: el campo de la raíz sí tiene un patrón, pero el campo del mismo nombre dentro de una dependencia no lo comparte. Pasar la validación con `"texto"` no confirma que sea una versión que el sistema acepte al resolver. Tampoco permite inferir qué sintaxis de rangos usa un eventual resolvedor. Si vas a imponer versiones exactas en un nuevo catálogo, decláralo y prueba esa política por separado. Si admites rangos, decide primero qué gramática están autorizados a emitir los productores y usa una implementación compatible con ella. No le atribuyas esa semántica a una cadena porque los valores que has visto hasta hoy parecen números.

La prueba de duplicados también tiene un alcance preciso. `uniqueItems` se aplicó a `tags`, no a toda representación posible de una dependencia. Por ejemplo, no verifica si dos entradas que apuntan al mismo tipo e identificador se contradicen al pedir distintas versiones. Una política sobre ese caso debe especificar qué significa identidad y cuándo pueden coexistir versiones. Esa decisión afecta el catálogo, no solo la sintaxis con que un autor declara una entrada.

Hay otra frontera anterior al esquema: primero alguien convirtió texto en un objeto. El esquema opera sobre ese objeto, no sobre cada carácter original. Si tu importador tiene una política para claves JSON repetidas, decídela durante el parseo. Esta prueba comprueba una lista con elementos repetidos, que sí se conservan al convertir JSON en una lista; no comprueba qué haría un parser ante dos miembros de objeto con el mismo nombre.

## Cómo llevar el caso a un importador

**Distingue tres etapas y sus errores.** Primero parsea y trata por separado un archivo que no sea JSON. Luego aplica el esquema con la revisión adecuada y devuelve claves como `ruta: dependencies[0].relationship` y `regla: enum`. En esa fase evita resolver nada: con los mismos bytes y el mismo esquema, el resultado estructural debe ser reproducible. Por último, comprueba el significado contra una instantánea conocida. En esa fase el error describe un estado, por ejemplo que el catálogo local no contiene un recurso requerido, no que el documento tenga una clave incorrecta.

**Arranca con un caso aislado y añade la dimensión temporal.** Usa un catálogo sintético con un recurso de conocimiento en la versión `1.0.0`. La misma declaración debe producir resultados distinguibles cuando el catálogo contiene el recurso, cuando el identificador no existe y cuando existe con otra versión. Luego repite el caso con una instantánea anterior: un manifiesto puede seguir siendo válido estructuralmente aunque el recurso que cita haya desaparecido del inventario local. El valor de esa prueba no es completar una instalación; es evitar que un estado del catálogo se diagnostique como si el autor hubiera escrito mal el archivo.

**Define qué significa no encontrar algo.** Una capa de resolución propuesta podría devolver un error para una dependencia requerida y un aviso para una recomendada, si esa es la política de tu producto. Pero hay diferencia entre «ausente de una instantánea disponible» e «inventario no disponible»: en el segundo caso, di que no pudiste resolver aún. Para verificar esto sin red, pasa un catálogo vacío en una prueba y simula un error de carga en otra. No uses la misma variable sin distinción para representar ambos resultados. Ninguna de estas pruebas propuestas se presenta como parte ya ejecutada del laboratorio ni del comportamiento en producción de Aivora.

**Haz independiente el cambio de forma del cambio de política.** Si un equipo añade un campo al contrato y a la vez cambia cómo busca versiones, una regresión deja de tener una causa evidente. Puedes probar primero la aceptación de documentos viejos y nuevos contra los esquemas que anuncian soportar. Luego comprueba la resolución con pares fijos de manifiesto y catálogo. Cuando algo cambia, identifica si el problema se introdujo al escribir, al validar o al resolver. Esa separación permite corregir la etapa responsable sin volver más permisivas las demás.

## Una regla para escoger dónde poner una validación

Pon en el esquema las comprobaciones que se puedan decidir viendo un solo documento: campos obligatorios, tipos, valores de un conjunto cerrado y límites estructurales. Reserva para otra etapa las que requieren buscar un recurso, comparar con una versión instalada o recorrer un conjunto de dependencias. Si un equipo quiere tratar una nota raíz como extensión compatible, necesita probar explícitamente la ida y vuelta; si quiere que una dependencia exista en un catálogo, necesita un catálogo para afirmarlo.

Para probar la diferencia en cualquier formato similar, toma una entrada válida, añade una clave que deba rechazarse y declara por separado una dependencia con forma válida pero inexistente. La primera debe fallar al validar el documento. La segunda debe llegar a la etapa que conoce el inventario. Si las dos aparecen como «manifiesto inválido», el sistema ha perdido la información que le dice al autor si debe corregir una línea o conseguir un recurso. Aivora ofrece aquí un caso concreto para revisar esa frontera, no una garantía de que cualquier importador que use su esquema haya implementado los pasos posteriores.

## Fuentes y referencias

- [Aivora: esquema público del manifiesto, revisión 15fd1ba](https://github.com/OsmanJimenez/Aivora/blob/15fd1ba4f5aa3ebef80aacbe23340e8bb4bce71f/content-development-kit/schemas/aivora-manifest.schema.json)
- [JSON Schema: propiedades de un objeto](https://json-schema.org/understanding-json-schema/reference/object)
- [JSON Schema: validación Draft 2020-12](https://json-schema.org/draft/2020-12/json-schema-validation)
