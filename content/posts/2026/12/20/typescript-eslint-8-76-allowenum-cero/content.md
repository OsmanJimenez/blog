TypeScript permite escribir `if (estado)` cuando `estado` es un enum. Que el código compile no significa que la condición exprese lo que querías. Por ejemplo, `Borrador = 0` puede representar un pedido perfectamente válido y aun así caer en la misma rama que `undefined`. La versión estable **typescript-eslint 8.76.0**, publicada el 14 de diciembre de 2026, agrega `allowEnum` a `strict-boolean-expressions` para que cada proyecto pueda decidir si acepta esa conversión en enums no nulos. **La opción está desactivada por defecto** y no cambia cómo se ejecuta JavaScript.

Comparé 8.75.0 y 8.76.0 con el mismo código, ESLint 9.39.1, TypeScript 5.9.3 y Node.js 24.24.0. Al activar solo `allowEnum`, la versión nueva deja de señalar el enum numérico y el de texto; mantiene el diagnóstico del enum que también admite `undefined`. La anterior rechaza la configuración porque no reconoce la opción. A pesar del cambio de diagnóstico, el programa sigue devolviendo `false` para el miembro numérico cero y para un miembro cuyo valor es una cadena vacía.

## Qué pregunta deberías hacerle al enum

En una pantalla que decide qué acciones mostrar para un pedido, al menos tres preguntas se parecen cuando se escriben deprisa:

- **¿Se cargó un estado?** Comprueba `estado !== undefined`, o `estado != null` si el contrato usa tanto `null` como `undefined` para ausencia.
- **¿Está enviado?** Comprueba `estado === State.Sent`. Añadir otro estado positivo al enum no ampliará la condición por accidente.
- **¿El valor se convierte a verdadero?** Esa es la pregunta que responde `if (estado)`. No equivale a ninguna de las dos anteriores.

El [manual de enums de TypeScript](https://www.typescriptlang.org/docs/handbook/enums.html) describe por qué el primer miembro numérico sin inicializador vale cero. En un enum de cadenas, que un valor sea una cadena no obliga a que tenga contenido. En ambos casos la [conversión a booleano que usa JavaScript](https://www.typescriptlang.org/docs/handbook/2/narrowing.html#truthiness-narrowing) sigue siendo la misma, con o sin ESLint. Cambiar el cero a uno o rellenar una cadena vacía solo para evitar el diagnóstico podría romper valores que ya viajan por una API o están guardados. Cambia primero la condición, no la representación de todos los estados.

La novedad de 8.76.0 es el permiso para enums **no nulos**. Por separado, `allowNullableEnum` ya existía y controla los que pueden estar ausentes. La [documentación de la regla](https://typescript-eslint.io/rules/strict-boolean-expressions/#allowenum) avisa precisamente de los miembros falsos. Si tu proyecto acepta un enum de indicadores como señal de activación, habilitar el permiso para un módulo puede encajar. No es una forma de volverlo booleano ni de acreditar que sus valores siempre serán verdaderos.

## Reproduce la diferencia sin actualizar todo el proyecto

Usa dos directorios vacíos, uno por variante. En cada uno instala la versión de `typescript-eslint` que quieras contrastar y conserva las otras dos fijas. El número `VERSION` del ejemplo se reemplaza por `8.75.0` o `8.76.0`; no hace falta migrar el compilador TypeScript para comprobar el cambio. La regla sí necesita información de tipos: el ejemplo incluye un proyecto TS estricto y el analizador de typescript-eslint con su servicio de proyecto.

```bash
npm install --save-exact eslint@9.39.1 typescript@5.9.3 typescript-eslint@VERSION
```

```json title="tsconfig.json"
{"compilerOptions":{"strict":true},"include":["example.ts"]}
```

```js title="eslint.config.mjs"
import tseslint from 'typescript-eslint';

const mode = process.env.ENUM_MODE;
const options = {
  default: {},
  allow: { allowEnum: true },
  nullable: { allowNullableEnum: true },
  both: { allowEnum: true, allowNullableEnum: true },
}[mode] ?? {};

export default [{
  files: ['*.ts'],
  languageOptions: {
    parser: tseslint.parser,
    parserOptions: {
      projectService: true,
      tsconfigRootDir: import.meta.dirname,
    },
  },
  plugins: { '@typescript-eslint': tseslint.plugin },
  rules: {
    '@typescript-eslint/strict-boolean-expressions': ['error', options],
  },
}];
```

```ts title="example.ts"
enum State { Draft, Sent }
enum Code { Empty = '', Present = 'present' }

function hasState(state: State): boolean {
  return state ? true : false;
}
function hasMaybeState(state: State | undefined): boolean {
  return state ? true : false;
}
function hasCode(code: Code): boolean {
  return code ? true : false;
}
function isSent(state: State): boolean {
  return state === State.Sent;
}
function hasValue(state: State | undefined): boolean {
  return state !== undefined;
}

console.table([
  { input: 'Draft', truthiness: hasState(State.Draft), sent: isSent(State.Draft), defined: hasValue(State.Draft) },
  { input: 'Sent', truthiness: hasState(State.Sent), sent: isSent(State.Sent), defined: hasValue(State.Sent) },
  { input: 'undefined', truthiness: hasMaybeState(undefined), sent: false, defined: hasValue(undefined) },
  { input: 'empty code', truthiness: hasCode(Code.Empty), sent: null, defined: null },
]);
```

En Bash, ejecuta los cuatro modos y luego compila y ejecuta el ejemplo. Conviene observar tanto el número de diagnósticos como el código de salida. Una opción desconocida es un error de configuración: no equivale a obtener cero hallazgos. El bucle siguiente registra los estados; no uses `set -e` al copiarlo sin capturar antes los fallos esperados.

```bash
for mode in default allow nullable both; do
  printf '\nModo: %s\n' "$mode"
  ENUM_MODE="$mode" npx --no-install eslint example.ts
  printf 'Salida ESLint: %s\n' "$?"
done

npx --no-install tsc --strict --target ES2022 --skipLibCheck example.ts --outDir dist
node dist/example.js
```

| Configuración | typescript-eslint 8.75.0 | typescript-eslint 8.76.0 |
| --- | --- | --- |
| Sin permisos adicionales | Tres diagnósticos; salida 1 | Tres diagnósticos; salida 1 |
| Solo `allowEnum: true` | Opción desconocida; salida 2 | Un diagnóstico, el enum con `undefined`; salida 1 |
| Solo `allowNullableEnum: true` | Dos diagnósticos, los enums no nulos; salida 1 | Dos diagnósticos, los enums no nulos; salida 1 |
| Ambos permisos | Opción desconocida; salida 2 | Sin diagnósticos en esta muestra; salida 0 |

La tabla salió de una ejecución con la regla aislada y el formato JSON de ESLint. Los tres avisos por defecto correspondieron a `hasState`, `hasMaybeState` y `hasCode`. Ninguna versión señaló `isSent` o `hasValue`. Un detalle práctico: la instalación anterior no ignora la opción nueva. Si la agregas a una configuración compartida antes de alinear el lockfile y los proyectos que todavía usan 8.75, el lint puede dejar de correr para todos esos consumidores.

En ambos entornos compilados, `Draft` resultó falso por conversión pero existente por comparación explícita; `Sent` fue verdadero en ambas comprobaciones; `undefined` no existía, y la cadena vacía resultó falsa. El permiso doble produce un lint verde para este ejemplo sin cambiar ninguno de esos resultados. Ese control es lo que permite separar la política del linter de la lógica de tu producto. No medí rendimiento ni probé todos los miembros de enum, versiones de TypeScript o configuraciones de monorepo.

## Cuándo actualizar y cuándo dejar el permiso apagado

Si mantienes una suite con estados que significan **presencia** o **valor concreto**, conserva el valor por defecto. Cambia cada condición ambigua por la comparación que corresponda y añade dos pruebas que fallen por razones distintas: el primer miembro con valor cero debe contar como presente; una entrada ausente no. Si un nuevo estado agrega comportamiento, prueba también que no se confunda con `Sent`. Cuando el problema viene de un mapa que debe cubrir todos los estados, otra pieza del diseño es impedir omisiones al escribirlo; el artículo sobre [`satisfies` frente a `as` y la anotación](https://blog.osmanjimenez.dev/posts/typescript-satisfies-vs-as-anotacion/) muestra cómo expresar ese contrato en TypeScript. Eso no reemplaza probar la semántica de una condición.

Si sí necesitas permitir esa conversión, úsala donde represente un contrato deliberado y limita su alcance a los módulos que lo cumplen. Por ejemplo, un enum de modos que representa explícitamente `Disabled = 0` puede encajar en un control que pregunta si el modo está activado. Una comparación con `Disabled` comunica mejor esa decisión cuando el cero solo tiene sentido para ese enum. Si aun así permites la conversión en la regla, no actives `allowNullableEnum` por arrastre: perderías la señal en estados opcionales de otros casos. Comprueba que el lint siga deteniéndose donde el valor de ausencia importa, y que todos los consumidores de la configuración resuelvan una versión que reconozca la opción.

Lo que merece probar después de la actualización no es si el linter puede callarse, sino si **cero, vacío y ausente** siguen produciendo las tres decisiones que necesitas. Mantener el permiso apagado y escribir esa diferencia de forma explícita suele ser la decisión más fácil de revisar.

## Fuentes y referencias

- [typescript-eslint: publicación estable 8.76.0](https://github.com/typescript-eslint/typescript-eslint/releases/tag/v8.76.0)
- [typescript-eslint: implementación de allowEnum, PR #13132](https://github.com/typescript-eslint/typescript-eslint/pull/13132)
- [typescript-eslint: regla strict-boolean-expressions](https://typescript-eslint.io/rules/strict-boolean-expressions/#allowenum)
- [TypeScript: manual de enums](https://www.typescriptlang.org/docs/handbook/enums.html)
- [TypeScript: acotación mediante conversión a booleano](https://www.typescriptlang.org/docs/handbook/2/narrowing.html#truthiness-narrowing)
