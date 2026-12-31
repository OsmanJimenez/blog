Un frontend recibe el resultado de una tarea de procesamiento de archivos. El servidor puede informar que sigue en cola, que terminó y tiene un archivo disponible o que falló. Cada caso lleva información diferente. Si el próximo despliegue introduce un estado de cancelación, interesa saber de antemano qué pantallas y funciones deberán adaptarse. Pero también interesa que un cliente antiguo no se rompa si recibe ese nuevo estado antes de actualizarse.

Una unión discriminada de TypeScript resuelve la primera parte: permite describir un conjunto cerrado de variantes y hace posible exigir que un consumidor las maneje todas mediante `never`. La segunda parte necesita una comprobación diferente. Un objeto recibido como JSON no se convierte en un miembro válido de esa unión solo porque se le aplique una aserción de tipo.

En una prueba reproducible con TypeScript 7.1.2 y Node.js 24.24.0, un dato mal tipado atravesó una aserción `as` sin producir ningún error del compilador. El código esperaba sumar uno a diez, pero obtuvo la cadena `"101"`. El mismo dato fue rechazado por un decodificador en ejecución. Además, al añadir una variante válida al modelo y no modificar su función de presentación, el compilador produjo el diagnóstico TS2345.

Son dos mecanismos complementarios: prevenir errores en código propio que opera sobre un dominio conocido y controlar la entrada de datos externos que pueden estar mal formados o evolucionar por separado.

## Modela cada variante con sus datos necesarios

Una interfaz que mezcla todos los campos opcionales hace difícil distinguir qué combinaciones significan algo en el dominio. En una tarea de exportación, ¿tiene sentido mostrar una cantidad de bytes antes de que termine? ¿Qué debería ocurrir si el estado es listo, pero no existe ese dato?

Una alternativa es una unión en la que cada caso define los campos que necesita un consumidor:

```ts
type JobEvent =
  | { kind: 'queued'; jobId: string }
  | { kind: 'ready'; jobId: string; bytes: number }
  | { kind: 'failed'; jobId: string; reason: string };
```

La propiedad compartida es `kind`, pero cada miembro le asigna un literal distinto. Este discriminante le permite a TypeScript reducir la unión a un miembro cuando se comprueba el valor de esa propiedad. No hace falta agregar un segundo booleano de éxito ni usar aserciones para acceder a los datos correspondientes.

Por ejemplo, comprobar que el estado es listo garantiza, dentro del contrato estático, que el objeto contiene `bytes`. El campo de error no está disponible en esa rama porque pertenece a otra variante. Esto resulta especialmente útil en vistas, reductores de estado, notificaciones y exportadores: cada función recibe una configuración coherente y expresa qué debe hacer según su tipo.

TypeScript usa tipado estructural. La unión no promete que un objeto de JavaScript sea físicamente incapaz de contener propiedades adicionales. Tampoco restringe por sí sola los valores numéricos a enteros no negativos. La declaración permite expresar los datos requeridos por cada alternativa para el código tipado; hay reglas del contrato que deben comprobarse al construir los objetos.

## Never hace visible una decisión que falta

Imagina que todo el cliente utiliza una función de presentación para convertir el evento en una etiqueta. Escribe cada alternativa explícitamente y convierte la rama restante en una comprobación exhaustiva:

```ts
function unreachable(value: never): never {
  throw new Error('Evento de dominio no manejado');
}

function label(event: JobEvent): string {
  switch (event.kind) {
    case 'queued': return 'En cola';
    case 'ready': return 'Listo: ' + event.bytes + ' bytes';
    case 'failed': return 'Error: ' + event.reason;
    default: return unreachable(event);
  }
}
```

La idea de `never` aquí no es que la función pueda recibir una clase especial de dato. Al eliminar todos los miembros de una unión mediante las comprobaciones anteriores, el compilador determina que ya no quedan alternativas posibles en esa rama. Por eso acepta entregar el argumento a una función cuyo parámetro es `never`.

Ahora añade un cuarto miembro: el sistema puede cancelar tareas. No modifiques la función que construye la etiqueta. En la rama restante ya queda una alternativa por resolver, por lo que el argumento no puede convertirse en `never`.

Ese diagnóstico identifica un punto concreto donde falta tomar una decisión. Un retorno genérico como «Otro estado» en la cláusula por defecto habría permitido incorporar la nueva variante sin revisar esa función. Puede ser una conducta deliberada para un componente que solo necesita saber si un evento pertenece a un subconjunto, pero no es apropiada para un componente que se supone responsable de presentar todos los estados conocidos.

La función `unreachable` incluye además una excepción real. Si un valor incorrecto llega hasta allí por una conversión de tipo indebida, no se devuelve silenciosamente una etiqueta de éxito. Sin embargo, la excepción es una defensa ante un fallo del contrato interno, no el parser de los mensajes que recibe el cliente.

## JSON válido no significa evento válido

La entrada del exterior plantea otro problema. Un archivo puede contener una cadena bien formada según la sintaxis de JSON y, aun así, incumplir la estructura esperada. Considera esta respuesta ficticia:

```json
{"kind":"ready","jobId":"j1","bytes":"10"}
```

El campo `bytes` contiene una cadena, no un número. Este código tiene apariencia de estar tipado, pero no demuestra nada sobre esa propiedad:

```ts
const event = JSON.parse(
  '{"kind":"ready","jobId":"j1","bytes":"10"}'
) as JobEvent;

if (event.kind === 'ready') {
  console.log(event.bytes + 1);
}
```

La aserción desaparece en el JavaScript generado. El compilador confía en la información aportada al escribirla y el objeto sigue conservando la cadena original. La salida del laboratorio fue `101`, no `11`. Tal error podría terminar mostrando una cantidad incorrecta o construyendo una petición nueva con datos inválidos.

Conviene asignar el resultado de `JSON.parse` a `unknown` en el punto de entrada. Con ello la aplicación deja de asumir que sabe qué estructura está recibiendo y tiene que verificarla antes de operar con ella. El hecho de que otra función produzca una respuesta tipada, quizás mediante un genérico de la biblioteca HTTP, no modifica los datos que llegan realmente. La guía de [validación de contratos HTTP en Angular](/posts/angular-pruebas-contratos-http-validar-json/) desarrolla pruebas específicas para esa frontera.

Hay una distinción adicional entre estos tres casos:

- La entrada no cumple el contrato básico, o ni siquiera es JSON.
- Su envoltura básica es reconocible, pero el discriminante no forma parte de las variantes que comprende este cliente.
- La estructura completa corresponde a una variante que sí pertenece al dominio.

El segundo caso interesa especialmente cuando el productor y el consumidor se despliegan por separado. Un estado desconocido no debería traducirse arbitrariamente en éxito, ni tratarse siempre como un archivo corrupto. Puede ser un cambio de protocolo que requiere actualizar el cliente.

## Decodifica primero y entrega al dominio solo lo que conoce

El siguiente decodificador devuelve otra unión. Distingue una entrada reconocida, una variante no compatible y una entrada inválida. Esta unión es propia de la frontera de lectura; el modelo de evento que utilizan las funciones internas continúa siendo cerrado.

```ts
type DecodeResult =
  | { tag: 'known'; event: JobEvent }
  | { tag: 'unsupported'; kind: string }
  | { tag: 'invalid'; issue: 'json' | 'shape' };

function isObject(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

function decode(text: string): DecodeResult {
  let x: unknown;
  try {
    x = JSON.parse(text);
  } catch {
    return { tag: 'invalid', issue: 'json' };
  }

  if (!isObject(x) || typeof x.kind !== 'string' ||
      typeof x.jobId !== 'string' || x.jobId.trim().length === 0) {
    return { tag: 'invalid', issue: 'shape' };
  }

  const { kind, jobId } = x;
  switch (kind) {
    case 'queued':
      return { tag: 'known', event: { kind, jobId } };
    case 'ready':
      if (typeof x.bytes !== 'number' ||
          !Number.isSafeInteger(x.bytes) || x.bytes < 0) {
        return { tag: 'invalid', issue: 'shape' };
      }
      return { tag: 'known', event: { kind, jobId, bytes: x.bytes } };
    case 'failed':
      if (typeof x.reason !== 'string' ||
          x.reason.trim().length === 0) {
        return { tag: 'invalid', issue: 'shape' };
      }
      return { tag: 'known', event: { kind, jobId, reason: x.reason } };
    default:
      return { tag: 'unsupported', kind };
  }
}
```

El caso listo verifica no solo que la propiedad tenga tipo numérico, también que sea un entero seguro y no negativo. Cero es un valor aceptado por este contrato ficticio: una comprobación basada únicamente en la veracidad del campo lo rechazaría sin justificación. Si el servicio real exige por lo menos un byte, debe declarar esa regla y probarla por separado.

La implementación reconstruye un objeto para cada alternativa aceptada en lugar de propagar el JSON original. Esa proyección permite tolerar un campo adicional sin transferirlo al dominio. No equivale a una validación estricta de todas las propiedades del mensaje: en algunos protocolos esa tolerancia es deseable, en otros conviene rechazar cualquier clave no prevista.

Tampoco debería generalizarse la función `isObject` como una comprobación de que cualquier objeto JavaScript es un documento JSON seguro. Este decodificador recibe texto y analiza el resultado de `JSON.parse`. Otras entradas, como objetos de extensiones, complementos o APIs locales, pueden necesitar comprobar prototipos, getters y otras condiciones adicionales. Para documentos externos muy grandes también conviene establecer límites antes de analizarlos. Aquí el ejemplo comprueba una estructura pequeña, sin medir seguridad frente a entradas arbitrarias ni consumo de memoria.

El predicado de tipo explícito `x is Record<string, unknown>` obliga al autor de esa función a implementar correctamente la comprobación. TypeScript no prueba que un predicado explícito esté diciendo la verdad en todas las ramas. Es mejor construir un parser pequeño probado que escribir un guard que devuelve siempre verdadero con el único propósito de hacer compilar el código.

## Trata el resultado de la decodificación como una decisión visible

La capa de presentación puede aplicar una segunda comprobación exhaustiva al resultado de la frontera:

```ts
function present(result: DecodeResult): string {
  switch (result.tag) {
    case 'known':
      return label(result.event);
    case 'unsupported':
      return 'Estado no compatible';
    case 'invalid':
      return 'Respuesta inválida: ' + result.issue;
    default:
      return unreachable(result);
  }
}
```

La función no necesita duplicar los detalles de cada evento ni leer directamente propiedades de una respuesta externa. El caso conocido delega la decisión al modelo de dominio y los demás usan mensajes que no atribuyen significados inventados.

Si el backend incorpora una variante nueva y el cliente antiguo recibe ese valor, el decodificador puede mantener la experiencia controlada mientras se actualiza la aplicación. Si después el equipo decide soportarla, debe modificar tanto el dominio como el decodificador y los consumidores exhaustivos. El compilador obliga a actualizar los consumidores cuando cambia la unión, pero no detecta automáticamente que el parser aún trata como desconocido un nuevo discriminante. Para eso sirven las pruebas compartidas del protocolo.

En algunos casos, permitir una variante desconocida no es aceptable: por ejemplo, un flujo que depende de tomar una acción según el estado de una operación. La política debería detener esa acción hasta entender el significado, no tratar el mensaje desconocido como un éxito silencioso. Para observabilidad, registrar una clasificación estable puede ser útil sin volcar datos potencialmente sensibles de la respuesta completa en logs.

## Laboratorio: dos verificaciones distintas y sus resultados

La prueba se ejecutó en un directorio independiente con Node.js 24.24.0 y el compilador TypeScript 7.1.2, instalado desde el paquete público. Se guardaron los tipos, las funciones anteriores y una colección de trece casos en `events.ts`. Esta es una muestra de la tabla de entrada y los resultados comprobados:

| Entrada | Resultado esperado y observado |
| --- | --- |
| queued con identificador | En cola |
| ready con bytes igual a 0 | Listo: 0 bytes |
| failed con motivo red | Error: red |
| ready con bytes como cadena | Respuesta inválida: shape |
| ready con bytes negativos | Respuesta inválida: shape |
| ready con entero fuera del rango seguro | Respuesta inválida: shape |
| failed sin motivo | Respuesta inválida: shape |
| paused con identificador | Estado no compatible |
| queued con identificador solo de espacios | Respuesta inválida: shape |
| null | Respuesta inválida: shape |
| Array de eventos | Respuesta inválida: shape |
| JSON truncado | Respuesta inválida: json |
| queued con campo adicional | En cola |

Las trece aserciones compararon el resultado de `present(decode(text))` con la etiqueta esperada. Una aserción adicional verificó que el resultado normalizado no incluía la propiedad adicional de la última entrada. Para reproducirlo, junto al código anterior se puede utilizar este patrón de prueba y repetirlo con cada caso de la tabla:

```ts
const text = '{"kind":"ready","jobId":"j1","bytes":"10"}';
const expected = 'Respuesta inválida: shape';
const got = present(decode(text));
if (got !== expected) {
  throw new Error('Resultado inesperado: ' + got);
}
```

Estos comandos reproducen la comprobación con el código reunido en el archivo indicado y fijan la misma versión instalada en el laboratorio:

```bash
npm install --save-exact typescript@7.1.2
npx tsc --version
npx tsc --strict --noEmit --target ES2022 events.ts
npx tsc --strict --target ES2022 --module ES2022 --outDir dist events.ts
node dist/events.js
```

La comprobación de tipos terminó con código de salida 0 y la ejecución imprimió las etiquetas de la tabla, seguidas de:

```text
PASS 13 cases + projection
assertion: bytes+1 = 101
```

Para la prueba negativa se copió el archivo como `new-variant.ts` y únicamente se amplió `JobEvent` con el miembro `{ kind: 'cancelled'; jobId: string }`. Al ejecutar el compilador en modo estricto y sin emitir JavaScript, terminó con código 2. La parte relevante del diagnóstico fue:

```text
error TS2345: Argument of type '{ kind: "cancelled"; jobId: string; }' is not assignable to parameter of type 'never'.
```

La evidencia confirma tanto el rechazo durante la ejecución como la detección de una variante omitida al revisar tipos. No mide compatibilidad entre versiones desplegadas de un servidor real ni demuestra que cualquier parser de mensajes sea seguro. El ejemplo no tiene red, concurrencia, almacenamiento ni un protocolo de autenticación.

## Cuándo elegir una biblioteca de esquemas

Para tres eventos pequeños, un decodificador explícito puede ser sencillo de mantener y permite definir con precisión la política sobre las variantes desconocidas. Si el contrato crece a centenares de campos y varios servicios lo comparten, repetir manualmente los tipos, comprobaciones y documentación aumenta el riesgo de incoherencias.

Un esquema de validación compartido, un validador que lo ejecute y tipos generados o inferidos pueden reducir esa duplicación. Pero sigue siendo necesario definir la política de versionado y decidir qué hacer cuando un documento no coincide con el esquema. El artículo de [oneOf y anyOf en JSON Schema con Ajv](/posts/json-schema-oneof-anyof-ajv/) explora cómo expresar las alternativas en esa capa.

Otra técnica de TypeScript, `satisfies`, permite comprobar la relación de un objeto escrito en el propio código con un tipo declarado, conservando información inferida. Es útil, por ejemplo, para revisar una tabla de etiquetas de variantes durante el desarrollo, como explica la guía sobre [satisfies y las anotaciones de tipo](/posts/typescript-satisfies-vs-as-anotacion/). No sustituye la decodificación de datos externos ni crea una comprobación en ejecución.

La decisión de diseño es mantener dos garantías independientes. Las entradas externas todavía pueden sorprender al cliente incluso cuando su código compila; el dominio tiene derecho a operar con alternativas conocidas solo después de validar y proyectar esas entradas. A partir de ahí, `never` permite detectar los consumidores que aún no se han adaptado cuando se incorpora un nuevo miembro, en lugar de descubrir la ausencia de ese caso cuando ya circula un mensaje real.
