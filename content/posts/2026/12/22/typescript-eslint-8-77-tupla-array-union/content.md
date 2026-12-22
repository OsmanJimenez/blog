typescript-eslint 8.77.0, publicado el 21 de diciembre de 2026, amplía una regla que quizá ya ejecutas en CI. `no-redundant-type-constituents` ahora puede marcar una **tupla redundante dentro de una unión con un arreglo compatible**. Si `[string, string] | string[]` representaba para ti «exactamente dos textos o una lista de textos», el segundo tipo ya aceptaba la primera forma. La anotación podía destacar un caso frecuente para quien lee el código, pero no imponía una restricción adicional al consumidor.

Comparamos 8.76.0 con 8.77.0 sobre cinco casos sintéticos, manteniendo el mismo código, ESLint y TypeScript. Aparecieron dos diagnósticos nuevos; el control de una unión entre un literal y su primitivo siguió marcado. El resultado no implica que todas las uniones de arreglo y tupla sean redundantes: una diferencia de mutabilidad o un elemento de otro tipo bastó para que dos casos no se marcaran.

## Qué cambió y a quién afecta

El [registro oficial de 8.77.0](https://github.com/typescript-eslint/typescript-eslint/releases/tag/v8.77.0) atribuye el cambio a la [implementación de la comparación de tuplas y arreglos](https://github.com/typescript-eslint/typescript-eslint/pull/13130). La [documentación de la regla](https://typescript-eslint.io/rules/no-redundant-type-constituents/) ya distingue esta comparación de la anterior entre literales y tipos primitivos. También describe intersecciones; el experimento de esta nota solo comprueba uniones.

La diferencia importa cuando el proyecto tiene activa la regla y el archivo entra en una configuración con información de tipos. Instalar una versión nueva no hace que ESLint analice archivos excluidos ni activa una regla que dejaste apagada. Si gestionas presets en un paquete compartido, mira la configuración final que recibe un archivo concreto, no solo la que crees haber escrito en la raíz. En un monorepo, `eslint --print-config ruta/al/archivo.ts` ayuda a comprobar esa capa antes de tocar los tipos.

## Cinco casos con dos versiones

La prueba se ejecutó con Node.js 24.24.0, TypeScript 5.9.3 y ESLint 9.39.2 en dos carpetas aisladas. Se fijaron esas versiones para mantener comparable el laboratorio; no es una recomendación de adoptar esa rama de ESLint en producción. El archivo `case.ts` fue el mismo en ambos directorios:

```ts title="case.ts"
export type A = [string, string] | string[];
export type B = readonly [string, string] | string[];
export type C = readonly [string, string] | readonly string[];
export type D = [string, number] | string[];
export type E = string | "demo";
```

| Caso | 8.76.0 | 8.77.0 | Qué observar |
| --- | --- | --- | --- |
| A | Sin diagnóstico | Tupla marcada | Las dos cadenas encajan en el arreglo mutable de cadenas. |
| B | Sin diagnóstico | Sin diagnóstico | La tupla de solo lectura no queda absorbida por el arreglo mutable. |
| C | Sin diagnóstico | Tupla marcada | La rama de arreglo de solo lectura admite esa forma de tupla. |
| D | Sin diagnóstico | Sin diagnóstico | El segundo elemento numérico no encaja en `string[]`. |
| E | Literal marcado | Literal marcado | La detección anterior sigue activa; no todo aviso después de actualizar es nuevo. |

El conteo observado fue **1 → 3** diagnósticos. No ejecutamos una migración de una aplicación, no medimos rendimiento y no comprobamos declaraciones de un paquete publicado. El resultado demuestra una diferencia de lint sobre esos cinco alias, no que el compilador haya cambiado el tipo permitido por la API. El artículo sobre [`satisfies` frente a anotación y aserción](/posts/typescript-satisfies-vs-as-anotacion/) trata otra decisión: cómo verificar una expresión preservando inferencia, no cómo interpretar esta advertencia en una declaración.

## Reproduce el resultado antes de tocar CI

En dos directorios temporales distintos, instala el conjunto indicado. Usa `8.76.0` en uno y `8.77.0` en otro. Si el comando se ejecuta dentro de un repositorio existente, no estás reproduciendo el aislamiento: puedes terminar leyendo otro archivo de configuración o mezclando cierres de dependencias.

```bash
npm install --save-dev eslint@9.39.2 typescript@5.9.3 typescript-eslint@8.76.0
```

Crea `case.ts` con las cinco líneas anteriores. Para que el parser pueda asociar los archivos con su proyecto, guarda también un `tsconfig.json` mínimo:

```json
{"compilerOptions":{"strict":true},"include":["case.ts"]}
```

La configuración habilita solo la regla bajo estudio, así no confundes otro diagnóstico con el cambio de versión:

```js title="eslint.config.mjs"
import tseslint from "typescript-eslint";

export default [{
  files: ["**/*.ts"],
  languageOptions: {
    parser: tseslint.parser,
    parserOptions: { project: "./tsconfig.json" },
  },
  plugins: { "@typescript-eslint": tseslint.plugin },
  rules: { "@typescript-eslint/no-redundant-type-constituents": "error" },
}];
```

Desde cada carpeta ejecuta `npx eslint -f json case.ts > result.json`. Es normal que salga con código 1: hay errores de lint deliberados incluso en el control de la versión anterior. En el JSON, compara `messages[].line` y `messages[].ruleId`; si están vacíos o aparece un error de análisis en vez de la regla, confirma primero que `case.ts` esté incluido en el proyecto y que la configuración se cargue desde el directorio previsto. No compares solo el código de salida, porque ambos ensayos pueden fallar de la misma forma para el shell mientras el conjunto de mensajes cambia.

## Tres respuestas según el contrato que querías modelar

**Si aceptas cualquier longitud, simplifica.** En `[string, string] | string[]`, una lista de cero, uno o tres elementos ya podía pasar. Si eso era correcto, publica `string[]` y explica en la documentación que dos valores constituyen el caso común. Un comentario de ejemplo comunica una convención sin fingir que la firma la obliga. Si el alias es público, comprueba resolución e inferencia en una muestra de consumidores antes de cambiarlo; un diagnóstico no sustituye la revisión de una API.

**Si la longitud es parte del contrato, usa una tupla sola.** Un par de etiquetas que siempre llega completo puede representarse como `readonly [primera: string, segunda: string]`. Eso sí cambia lo que pueden escribir los consumidores en TypeScript, a diferencia de eliminar solamente una rama redundante. Si el par nace de JSON, añade validación de longitud y tipos al leerlo: TypeScript no valida el cuerpo de una respuesta por el solo hecho de que exista una anotación.

**Si las dos formas tienen significados distintos, discrimínalas.** Por ejemplo, separa `{ modo: "par"; valores: readonly [string, string] }` y `{ modo: "lista"; valores: readonly string[] }`. Ambas admiten dos cadenas, pero ahora el campo `modo` conserva la diferencia que necesita el consumidor. El costo es un cambio estructural y pruebas adicionales de serialización. No lo introduzcas únicamente para silenciar lint: tiene sentido cuando leer dos cadenas como par activa un comportamiento distinto de leerlas como lista.

## Cómo revisar el salto de versión en un proyecto real

Ejecuta el mismo comando de lint antes y después, sobre el mismo conjunto de archivos. Conserva el resultado por regla y ruta. Si el paquete publica tipos, añade un consumidor de prueba que cubra al menos la longitud esperada, un caso inválido y la mutabilidad; si una rama representaba semántica de negocio o datos de entrada ambiguos, comprueba también qué valida realmente la aplicación. Esta separación evita que un cambio editorial en la firma termine eliminando una garantía real o dejando sin detectar una garantía que nunca existió.

No conviertas resultados sin regla activa en evidencia de que la actualización es inocua. Tampoco conviertas dos avisos nuevos en señal de incompatibilidad general. La pregunta práctica es más pequeña: **¿el arreglo ya aceptaba todo lo que representaba esa tupla?** Si sí, la forma corta suele decir lo mismo con menos ruido; si no, asegúrate de que la diferencia sea observable desde el código que consume el tipo.

## Fuentes

- [typescript-eslint 8.77.0, publicado el 21 de diciembre de 2026](https://github.com/typescript-eslint/typescript-eslint/releases/tag/v8.77.0).
- [typescript-eslint 8.76.0, versión usada como control](https://github.com/typescript-eslint/typescript-eslint/releases/tag/v8.76.0).
- [Propuesta e implementación de la comparación](https://github.com/typescript-eslint/typescript-eslint/pull/13130).
- [Documentación de no-redundant-type-constituents](https://typescript-eslint.io/rules/no-redundant-type-constituents/).
- [Manual de TypeScript: tipos de objeto, arreglos y tuplas](https://www.typescriptlang.org/docs/handbook/2/objects.html).
