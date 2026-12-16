Si Ajv rechaza un objeto con `oneOf` aunque ambas opciones parezcan correctas, precisamente ahí está el problema: **deben coincidir exactamente una**, no «una o más». `anyOf` acepta una o más, pero no elige por ti qué significado tiene el objeto. Para un evento que debe activar un solo proceso, conserva `oneOf` y añade una propiedad obligatoria de tipo, con un valor diferente en cada rama. Para una regla que admite varias vías simultáneas, usa `anyOf` deliberadamente.

Aquí el caso es un catálogo de vídeos: dos clases de trabajo comparten propiedades y el objeto que trae las dos parece válido a primera vista. La comprobación usa instancias sintéticas, sin peticiones ni servicios externos. La pregunta no es qué opción consigue que el error desaparezca, sino qué conjunto de objetos debería aceptar el contrato y qué información podrá usar el consumidor después.

## Cuatro entradas bastan para localizar el conflicto

Imagina que los trabajos de un lote antiguo podían llevar un título para catalogar un vídeo o una duración para registrar la pieza exportada. El catálogo recibió ambos campos porque los pasos anteriores ya generan esos datos. La definición inicial pensaba en dos formas:

- Una rama exige `title` de tipo cadena.
- Otra exige `seconds` de tipo entero positivo.
- Ninguna prohíbe por sí sola los campos de la otra.

Por tanto, `{"title":"Órbita","seconds":48}` satisface ambas ramas. La presencia de dos campos no es una excepción ni una pista que el validador use para escoger. Valida la **misma instancia completa** contra cada condición. Con `oneOf`, ese resultado cuenta dos coincidencias y se rechaza; con `anyOf`, es una entrada válida.

| Datos | Ramas válidas | oneOf | anyOf |
|---|---:|---|---|
| `{}` | 0 | No | No |
| `{"title":"Órbita"}` | 1 | Sí | Sí |
| `{"seconds":48}` | 1 | Sí | Sí |
| `{"title":"Órbita","seconds":48}` | 2 | No | Sí |

No confundas el número de claves con el de ramas. Por ejemplo, un objeto con título y duración escrita como cadena puede satisfacer solo la rama de título, que no se ocupa de la duración. Esa variante revela un segundo riesgo: los campos que una rama no describe pueden conservarse sin haber sido validados por esa rama. Cuando otra parte del programa los usa, la suposición de que «Ajv ya comprobó todo» es demasiado amplia.

Si el significado del contrato fuera simplemente «para guardar un borrador hay que conocer al menos el título o la duración», la aceptación conjunta sería deseable. Quedarían dos decisiones legítimas: declarar el tipo de cada propiedad en el esquema común para validar cualquiera que esté presente, y usar `anyOf` con dos condiciones `required` para pedir al menos una. Lo que no haría es usar esa misma definición para despachar trabajos de tipos diferentes: la prueba de pertenencia no es una regla de enrutamiento.

## Añade una etiqueta que exprese la intención

Supón ahora que el procesador distingue `catalog` de `export`. La aplicación no debería inferir el tipo a partir de un campo incidental que mañana podrían compartir los dos trabajos. Con `kind` obligatorio y un `const` diferente en cada rama, un mismo objeto no puede satisfacer las dos etiquetas. La rama también valida los demás campos que necesite: tener la etiqueta correcta no convierte automáticamente una duración que es cadena en un entero.

`properties` no obliga al objeto a traer una clave. Si omites `required: ["kind"]`, una condición `properties: {kind: {const: "catalog"}}` no falla únicamente porque `kind` no exista. Si las dos ramas tienen los demás campos requeridos, podrías recuperar la ambigüedad inicial. El laboratorio exige la etiqueta por rama; también puede exigirse en el esquema común si todos los objetos tienen el mismo contrato en ese punto. Esa restricción debe viajar con la rama si luego la reutilizas fuera de la unión.

Con etiquetas mutuamente excluyentes, `oneOf` y `anyOf` producen el mismo conjunto de entradas aceptadas en **este** diseño: no puede haber dos coincidencias. Prefiero `oneOf` aquí porque declara lo que quiero proteger y detecta la regresión si otra persona agrega una variante solapada más adelante. Si el cliente recibe una etiqueta nueva que no conoce, eso es distinto de un campo extra inocuo: requiere una política explícita de compatibilidad del contrato.

## Laboratorio: reproduce la diferencia y comprueba la reparación

En una carpeta nueva con Node.js, ejecuta `npm init -y` y `npm install --save-exact ajv@8.17.1`. Guarda este código como `lab.cjs` y ejecútalo con `node lab.cjs`. Se usa el dialecto por defecto de Ajv 8.17.1, draft-07, y no se habilita ninguna opción que modifique el objeto. El ejemplo permite propiedades adicionales salvo donde se indica lo contrario: el objetivo inicial es medir el solapamiento, no cerrar las formas desde el principio.

```js
const assert = require('node:assert/strict');
const Ajv = require('ajv');
const ajv = new Ajv({ allErrors: true, strict: true });
const title = { type: 'string', minLength: 1 };
const seconds = { type: 'integer', minimum: 1 };

const branches = [
  { required: ['title'], properties: { title } },
  { required: ['seconds'], properties: { seconds } }
];
const one = ajv.compile({ type: 'object', oneOf: branches });
const any = ajv.compile({ type: 'object', anyOf: branches });
for (const [value, expectedOne, expectedAny] of [
  [{}, false, false],
  [{ title: 'Órbita' }, true, true],
  [{ seconds: 48 }, true, true],
  [{ title: 'Órbita', seconds: 48 }, false, true]
]) {
  assert.equal(one(value), expectedOne);
  assert.equal(any(value), expectedAny);
}
const both = { title: 'Órbita', seconds: 48 };
assert.equal(one(both), false);
const ambiguity = one.errors.find(error => error.keyword === 'oneOf');
assert.deepEqual(ambiguity.params.passingSchemas, [0, 1]);

const tagged = {
  type: 'object',
  oneOf: [
    {
      required: ['kind', 'title'],
      properties: { kind: { const: 'catalog' }, title },
      additionalProperties: false
    },
    {
      required: ['kind', 'seconds'],
      properties: { kind: { const: 'export' }, seconds },
      additionalProperties: false
    }
  ]
};
const validate = ajv.compile(tagged);
const explicit = new Ajv({ discriminator: true, strict: true }).compile({
  ...tagged,
  discriminator: { propertyName: 'kind' }
});
for (const [value, expected] of [
  [{ kind: 'catalog', title: 'Órbita' }, true],
  [{ kind: 'export', seconds: 48 }, true],
  [{ kind: 'export', seconds: '48' }, false],
  [{ kind: 'export' }, false],
  [{ kind: 'preview', seconds: 48 }, false],
  [{ seconds: 48 }, false],
  [{ kind: 'export', seconds: 48, title: 'Órbita' }, false]
]) {
  assert.equal(validate(value), expected, JSON.stringify(value));
  assert.equal(explicit(value), expected, JSON.stringify(value));
}
console.log('Ramas del objeto ambiguo:', ambiguity.params.passingSchemas);
console.log('Matriz aprobada: 4 casos iniciales y 7 etiquetados');
```

En Node.js 24.24.0 y Ajv 8.17.1 se observaron las ramas `[0, 1]` en el objeto ambiguo y pasaron las cuatro entradas originales y las siete etiquetadas. El laboratorio separa dos diagnósticos. Si ninguna rama pasa, revisa qué condición mínima falta o qué tipo llegó mal. Si pasan ambas, revisa qué regla permitiría distinguirlas sin depender del orden de definición. En esta versión de Ajv, `params.passingSchemas` identifica las dos ramas en la entrada deliberadamente ambigua. Para automatizar decisiones de negocio, no usaría ni ese campo interno del diagnóstico ni el texto en inglés del mensaje: usaría la etiqueta validada. Para depurar pruebas, sí es útil registrar la palabra clave, la ruta del esquema y la ubicación de la instancia. Lee o copia los errores antes de volver a invocar el mismo validador, porque son el resultado de esa llamada.

La última entrada etiquetada trae título y duración. Se rechaza por una decisión aparte: cada variante declara `additionalProperties: false` y solo admite sus propias claves. Si el catálogo quiere incluirlos juntos, declara ambos tipos donde correspondan y ajusta ese resultado de prueba. La etiqueta sigue impidiendo dos coincidencias, aunque permitas las dos propiedades. Si un productor añade de forma inocua un identificador de correlación y el receptor tiene la forma cerrada, la nueva entrada será rechazada; antes de cerrar un contrato público, define qué extensiones se permiten o cómo se versionará.

Si necesitas reutilizar una definición común, prueba también las claves compartidas después de extraerla a `$ref`. En draft-07, `additionalProperties` solo toma en cuenta las propiedades declaradas en el mismo objeto de esquema, no las que se declaran en otro subschema de un `allOf`. Por ejemplo, una rama cerrada que desconoce el nuevo identificador puede rechazarlo aunque otra parte de la composición lo haya validado. Haz el cierre en una definición que conozca las propiedades, o evalúa `unevaluatedProperties` en un dialecto que la admita y con la clase adecuada de Ajv. El laboratorio no requiere ese cambio de dialecto.

## Qué añade discriminator y qué no

El esquema etiquetado ya funciona sin `discriminator`: son `required`, `const` y `oneOf` de JSON Schema los que determinan la validez. La segunda compilación muestra una extensión que Ajv admite con el ajuste `discriminator: true`. Indica que la elección de rama se puede hacer a partir de `kind`. Para que Ajv la compile, la etiqueta debe ser requerida, las alternativas deben declarar valores únicos con `const` o `enum` en esa propiedad y `oneOf` debe estar en el mismo esquema que el discriminador. El ejemplo usa ramas en línea. La implementación de Ajv no admite `mapping`: no presupongas que toda descripción OpenAPI es intercambiable con su implementación.

Usaría el primer esquema como base si lo consumen verificadores diferentes. Si Ajv es el único consumidor y seleccionar una rama proporciona mejores diagnósticos, consideraría la extensión. `discriminator` no soluciona el desacuerdo sobre si un objeto representa una o dos acciones y no sustituye las validaciones de la rama. El ejercicio contrasta resultados de aceptación en siete entradas, no compara velocidad ni pretende verificar todos los clientes OpenAPI.

Tampoco activaría `removeAdditional`, `useDefaults` o `coerceTypes` para corregir los ejemplos rojos. Esas opciones cambian los datos y pueden transformar el problema observado. Si un puente de importación necesita convertir la duración de una cadena decimal a entero, define la transformación, separa la entrada original de la salida y valida explícitamente el resultado. Es más fácil saber si se rechazó un contrato o si una normalización cambió el trabajo. En un test de diagnóstico también evita reutilizar como siguiente entrada el mismo objeto que acabas de mutar.

## Cómo escoger la regla y probarla antes de migrar

Primero mira qué hará el receptor con un ejemplo que cumpla dos condiciones. Si puede ejecutar ambas acciones como parte del mismo flujo, quizá el contrato deba admitir la combinación con `anyOf` o, si se trata de una lista de tareas, usar un arreglo de objetos etiquetados. Si debe elegir un único camino, exige la etiqueta. Si un consumidor quiere interpretar «la primera rama aplicable», esa prioridad no la define `oneOf` ni `anyOf`; necesitarías una regla separada, documentada y comprobable.

Si productores antiguos aún no envían `kind`, hacerla obligatoria es un cambio incompatible para ellos. Separa la versión nueva de la antigua o traduce entradas cuyo significado puedas determinar sin adivinar. Para los objetos que ya eran ambiguos, no deduzcas la etiqueta por el orden de las ramas. Acuerda a qué flujo pertenecen, recházalos con un mensaje accionable o revisa si en realidad son dos trabajos. Fija un momento para retirar la compatibilidad temporal y asegúrate de no aceptar etiquetas que los consumidores todavía no saben despachar.

En el repositorio probaría un objeto por etiqueta, otro sin etiqueta, uno con etiqueta desconocida, otro con etiqueta válida pero datos incorrectos y uno que satisfaga los campos de dos variantes. Este último tiene que obtener el resultado que decidiste, no el resultado de una coincidencia accidental. Añadiría dos casos de compatibilidad: el campo nuevo que puede ignorarse y el valor nuevo que requiere otra versión o acción. Como control final, ejecuta la misma matriz en las dos capas que realmente validan si hay una puerta de entrada y un procesador: que ambas importen el mismo JSON no garantiza que usen el mismo dialecto ni las mismas opciones.

La elección queda así: **«por lo menos una condición»** pide `anyOf`; **«este mensaje tiene exactamente un significado»** pide ramas incompatibles entre sí y `oneOf`. Antes de cambiar una palabra clave, crea la entrada que satisface ambas ramas. Ese es el ejemplo que demuestra si reparaste el contrato o solo cambiaste cuál entrada deja de mostrar el error.

## Fuentes

- [JSON Schema: combinación booleana de esquemas](https://json-schema.org/understanding-json-schema/reference/combining)
- [JSON Schema: propiedades de un objeto](https://json-schema.org/understanding-json-schema/reference/object)
- [Ajv: dialectos, composición y discriminator](https://ajv.js.org/json-schema.html)
- [Ajv: preguntas frecuentes sobre properties y additionalProperties](https://ajv.js.org/faq.html)
- [Ajv: modificar datos durante la validación](https://ajv.js.org/guide/modifying-data.html)
