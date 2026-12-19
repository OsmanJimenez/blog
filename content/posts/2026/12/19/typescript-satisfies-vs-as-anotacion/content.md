Si un registro de configuración debe cumplir un contrato compartido, pero los consumidores necesitan saber qué contiene cada entrada concreta, usa `satisfies` en lugar de convertir todo el registro mediante `as`. El operador permite detectar incompatibilidades al crear el objeto y conservar información específica que una anotación más amplia puede perder. No convierte los datos ni ejecuta validaciones en el navegador o en Node.js.

El caso más interesante no es una declaración con tres colores. Es una tabla de rutas, herramientas o módulos cuyos consumidores leen propiedades diferentes: un catálogo se refresca automáticamente, otro módulo no requiere esa función y ambos tienen una política de acceso. Una clave mal escrita puede dejar una funcionalidad sin configurar; una anotación demasiado general obliga a comprobar propiedades que el autor del objeto sabe que existen. Vamos a contrastar esas alternativas mediante el compilador y a examinar los casos en los que la supuesta conservación de tipos tiene matices.

## Un registro cuya forma no debe depender de los datos disponibles

Supongamos una aplicación que declara dos páginas locales. El equipo acuerda que cada página lleva una etiqueta, una ruta interna y un nivel de acceso. El intervalo de refresco es opcional porque no todas consultan datos. El contrato, además, exige que estén presentes las dos entradas.

```ts
type Page = {
  label: string;
  path: `/${string}`;
  access: "public" | "private";
  refreshMs?: number;
};
type PageKey = "catalog" | "preferences";
type Pages = Record<PageKey, Page>;
```

Las claves no se derivan del objeto porque, en este diseño, representan un inventario conocido de manera independiente. Si se elimina la configuración de preferencias por accidente, el contrato debe impedir el cambio. Si en cambio el catálogo de páginas estuviera destinado a crecer libremente mediante nuevos archivos, la política podría ser otra; veremos ese caso más adelante.

La ruta usa un tipo de plantilla que exige comenzar con una barra. No certifica que esa URL exista ni que sea segura. El valor de acceso solo admite dos alternativas; no implementa autorización. El intervalo indica la forma de la configuración, no que un número sea apropiado para un temporizador. Este diseño deliberadamente distingue las restricciones expresables en el sistema de tipos de las que tendría que verificar otro mecanismo.

## Anotar el registro o comprobar su tipo

La opción tradicional define el tipo explícito de la variable. Es una buena decisión cuando queremos que los consumidores solo dependan del contrato general.

```ts
export const annotated: Pages = {
  catalog: {
    label: "Catálogo", path: "/catalog",
    access: "public", refreshMs: 5000,
  },
  preferences: {
    label: "Preferencias", path: "/settings",
    access: "private",
  },
};
```

En la inicialización se comprueba que las claves y sus valores son compatibles con `Pages`. Sin embargo, si un consumidor accede a `annotated.catalog.refreshMs`, el tipo de esa propiedad puede incluir `undefined`. El compilador conoce el contrato general, según el cual el intervalo es opcional, y no expone al consumidor la certeza de que la entrada catálogo lo define.

Comparemos la misma estructura:

```ts
export const checked = {
  catalog: {
    label: "Catálogo", path: "/catalog",
    access: "public", refreshMs: 5000,
  },
  preferences: {
    label: "Preferencias", path: "/settings",
    access: "private",
  },
} satisfies Pages;
```

El segundo objeto también debe satisfacer todas las restricciones. A diferencia del anterior, su tipo permite usar directamente `checked.catalog.refreshMs.toFixed()`, porque esa entrada sí tiene el intervalo. Al intentar acceder a `checked.preferences.refreshMs`, el compilador rechaza en cambio una propiedad que no existe. El objeto no ha ganado propiedades opcionales solo por satisfacer el contrato.

Ambas decisiones son útiles y no hay que convertir todos los objetos anotados. En una API pública cuyo contrato debe permanecer estable aunque cambien las particularidades de la configuración interna, la anotación puede ser una ventaja. En un mapa de configuración declarado una sola vez y utilizado por otras piezas del programa, la precisión adicional reduce condiciones defensivas que no corresponden al dato real.

Podemos incluso utilizar ambos niveles: comprobar la declaración con `satisfies` y entregar su resultado a funciones que acepten `Pages`. El límite entre módulos sigue siendo explícito, pero el módulo propietario conserva la información que necesita para sus propias operaciones.

## Diferencia con una aserción: detectar la errata antes de ejecutar

Una aserción no es sinónimo de validación. TypeScript tiene reglas para impedir algunas conversiones entre tipos incompatibles, así que no es cierto que una aserción permita siempre cualquier cosa. El problema es apoyarse en ella cuando el objetivo real era verificar una declaración.

Introduzcamos una errata pequeña en el intervalo:

```ts
export const asserted = {
  catalog: {
    label: "Catálogo", path: "/catalog",
    access: "public", refeshMs: 5000,
  },
  preferences: {
    label: "Preferencias", path: "/settings",
    access: "private",
  },
} as Pages;
```

La variante anterior compiló en la prueba. Al leer `asserted.catalog.refreshMs` mediante Node.js obtuvimos `undefined`. El error está en el nombre de la propiedad: al convertir el tipo no se renombra el campo, no se copia el objeto y no se establece un valor predeterminado.

Al cambiar únicamente el final de la declaración por `satisfies Pages`, TypeScript emitió TS2561 e incluso propuso corregir la errata. La alternativa con anotación también puede detectar este error de propiedad sobrante en un literal recién escrito. No es una capacidad exclusiva del operador. Lo distintivo de `satisfies` es combinar esa verificación con un tipo de resultado que conserva los detalles relevantes.

Una conversión legítima mediante `as` puede comunicar al compilador una certeza que ya comprobamos y que el sistema de tipos no es capaz de reconstruir. Por ejemplo, en una integración con declaraciones externas incompletas. Cuanto más cerca quede de la evidencia y menos amplia sea, más fácil será revisarla. En una constante que nosotros mismos inicializamos, casi siempre es mejor corregir el dato o su contrato que imponer un tipo deseado.

## Ver los tipos que realmente conserva el compilador

Ejecutamos el caso sintético con TypeScript 5.9.3 y Node.js 24.24.0, utilizando comprobación estricta y activando también `exactOptionalPropertyTypes` y `noUncheckedIndexedAccess`. No se probó ninguna aplicación Angular ni se midió el impacto de una migración en código de producción.

Para observar los resultados puedes instalar esa versión concreta de TypeScript en un directorio desechable. Guarda el contrato y las tres declaraciones anteriores en `routes.ts`. Después ejecuta:

```bash
npm install --save-dev typescript@5.9.3
npx tsc --version
npx tsc --strict --exactOptionalPropertyTypes \
  --noUncheckedIndexedAccess --target es2022 \
  --module commonjs --skipLibCheck \
  --declaration routes.ts
```

El archivo generado `routes.d.ts` permite inspeccionar lo que un consumidor ve al importar cada variable sin depender de las indicaciones de un editor. En la prueba, el resultado de las declaraciones anteriores se observa así:

```ts
export declare const annotated: Pages;
export declare const checked: {
    catalog: {
        label: string;
        path: "/catalog";
        access: "public";
        refreshMs: number;
    };
    preferences: {
        label: string;
        path: "/settings";
        access: "private";
    };
};
export declare const asserted: Pages;
```

No todas las propiedades conservaron el valor literal exacto. Por ejemplo, la etiqueta figura como `string` y el intervalo como `number`, no como sus valores concretos. La ruta y el acceso conservaron información más estrecha gracias también al tipo contextual que reciben. Esa es una razón para inspeccionar el resultado en vez de imaginar que todo valor dentro de un objeto se transforma automáticamente en su tipo literal.

La declaración emitida es especialmente útil si estás diseñando una biblioteca: un tipo muy detallado puede mejorar la experiencia de uso, pero también revelar a los consumidores aspectos de la implementación que luego querrás cambiar. Antes de exportar un mapa completo, decide si las claves y los valores específicos forman parte de la superficie que deseas mantener.

## Claves obligatorias y extensiones accidentales

Los fallos que el compilador encuentre deben corresponder a riesgos reales del diseño. Si las claves proceden de `PageKey`, eliminar una entrada obligatoria debe producir un error, aunque la restante esté perfectamente escrita.

```ts
const missing = {
  catalog: { label: "Catálogo", path: "/catalog", access: "public" },
} satisfies Pages;
```

Ese ejemplo generó TS1360 debido a la ausencia de preferencias. También probamos añadir una clave que no pertenece al inventario:

```ts
const unexpected = {
  ...checked,
  experimental: { label: "Prueba", path: "/test", access: "private" },
} satisfies Pages;
```

Aquí apareció TS2353. Y, al sobrescribir catálogo con una ruta sin la barra inicial, el compilador devolvió TS2322. Tenemos tres tipos distintos de regresión: olvidar una entrada, introducir una entrada no prevista y cambiar un valor a una forma que incumple el contrato.

Pero TypeScript tiene un modelo estructural y las comprobaciones de propiedades excedentes son particularmente rigurosas en literales nuevos. No debe deducirse de estas pruebas que el tipo representa siempre un conjunto exacto y cerrado de claves. Por ejemplo, esta alternativa también se comprobó:

```ts
const indirect = {
  ...checked,
  experimental: { label: "Prueba", path: "/test", access: "private" },
};
export const stillExtra = indirect satisfies Pages;
```

Compiló y la declaración emitida incluyó la clave experimental. El valor intermedio tenía las propiedades requeridas y otras adicionales, situación compatible con el tipado estructural. No es una filtración de datos realizada por el operador; sencillamente no impone igualdad exacta de claves en toda expresión.

Por eso conviene situar `satisfies` junto al literal donde se editan las entradas del registro, no agregarlo tardíamente esperando que inspeccione todas las propiedades extraídas de otro objeto. Si una clave adicional tiene consecuencias importantes en tiempo de ejecución, escribe una comprobación de las claves reales.

## Cuando no conocemos de antemano el inventario

En otros registros las claves son abiertas. Podemos describir los valores individuales mediante `Page`, pero no exigir una lista previa de nombres. Compare estas alternativas reutilizando el objeto correcto:

```ts
export const loose: Record<string, Page> = checked;
export const precise = {
  ...checked,
} satisfies Record<string, Page>;

export const lookups = {
  catalog: loose.catalog,
  absent: loose.doesNotExist,
};
```

En la prueba de compilación, `lookups.catalog` y `lookups.absent` terminaron ambos como `Page | undefined`. Esto ocurrió porque el registro anotado admite cadenas arbitrarias como índices y se activó `noUncheckedIndexedAccess`. En cambio, `precise.doesNotExist` ni siquiera es una propiedad conocida. El contrato abierto restringe los valores durante la creación, pero no añade una firma de índice genérica a la variable resultante.

La primera alternativa encaja en un diccionario que realmente cambia en ejecución y en el que una clave introducida por el usuario puede estar ausente. También obliga a manejar correctamente esa ausencia. La segunda es atractiva si escribimos un catálogo estático y queremos que un acceso a una entrada mal escrita falle en compilación. El tipo de su inventario se puede derivar con `keyof typeof precise`, sin mantener manualmente una unión aparte.

No mezcles ambos requisitos: si el negocio demanda claves obligatorias, derivarlas de la lista presente ocultaría una eliminación accidental. Si el registro constituye en sí mismo el inventario y puede crecer, derivarlas es una forma razonable de evitar duplicación.

## Precisión no significa que el objeto sea inmutable

El operador no congela el valor. Si un registro debe tratarse como una constante con información literal y propiedades de solo lectura, podemos combinar `as const` con la verificación del contrato.

```ts
export const asConst = {
  catalog: {
    label: "Catálogo", path: "/catalog",
    access: "public", refreshMs: 5000,
  },
  preferences: {
    label: "Preferencias", path: "/settings",
    access: "private",
  },
} as const satisfies Pages;
```

En la prueba, el archivo de declaraciones conservó `readonly label: "Catálogo"` y `readonly refreshMs: 5000`. Una reasignación a la etiqueta generó TS2540. No hubo ninguna llamada a `Object.freeze`: la protección es estática. Con arrays o referencias externas, conviene revisar el contrato de mutabilidad porque `as const` puede resultar incompatible con una interfaz que requiere arrays modificables.

Existe otro detalle menos obvio. La comprobación usa el tipo objetivo como contexto para inferir el literal. Por eso esta prueba produjo resultados diferentes para dos objetos aparentemente iguales:

```ts
export const narrowBoolean = {
  enabled: true,
} satisfies { enabled: boolean };

export const mutableBoolean = {
  enabled: true,
};

narrowBoolean.enabled = false;  // TS2322
mutableBoolean.enabled = false; // válido
```

La propiedad inferida en el primer objeto fue `true`, mientras que la del segundo fue `boolean`. Si pretendemos conmutar la bandera, una anotación explícita puede representar mejor su evolución. No hay contradicción con la regla del operador: la comprobación conserva un tipo específico en vez de sustituirlo por el contrato, pero el contexto puede participar en la inferencia inicial.

## La frontera de los datos remotos

El tipo de TypeScript desaparece cuando emitimos JavaScript. La configuración descargada de un servidor, leída de un archivo o recuperada del almacenamiento no se verifica usando `satisfies`.

En la prueba, esta línea compiló:

```ts
export const fromAny = JSON.parse('{"access":99}') satisfies Page;
console.log("fromAny.access:", fromAny.access);
```

La salida en Node.js fue `fromAny.access: 99`. La expresión seguía siendo de tipo `any`; el operador no convierte una fuente de datos no tipada en un objeto confiable. Una variable declarada como `unknown` sí obliga a aportar información sobre su forma: `const attempted = untrusted satisfies Page` no compila.

Para un contrato pequeño podemos escribir una guarda explícita:

```ts
const payload: unknown = JSON.parse('{"access":99}');

function isPage(x: unknown): x is Page {
  if (x === null || typeof x !== "object") return false;
  if (!("label" in x) || typeof x.label !== "string") return false;
  if (!("path" in x) || typeof x.path !== "string" ||
      !x.path.startsWith("/")) return false;
  if (!("access" in x) ||
      (x.access !== "public" && x.access !== "private")) return false;
  if ("refreshMs" in x &&
      (typeof x.refreshMs !== "number" ||
       !Number.isFinite(x.refreshMs))) return false;
  return true;
}

console.log("isPage(payload):", isPage(payload));
```

La salida comprobada fue `isPage(payload): false`. La guarda es deliberadamente limitada a este ejemplo y opera sobre valores previamente analizados como JSON. Un esquema ejecutable puede ser más fácil de mantener y permite establecer restricciones adicionales: un intervalo positivo, un conjunto exacto de propiedades o la semántica de la ruta. Antes de aceptar un JSON, también hay que manejar la excepción de análisis. El contrato de tipos no reemplaza esas operaciones. Si el objeto procede de una petición HTTP, complementa esta distinción con la [guía de pruebas de contratos HTTP y validación JSON en Angular](/posts/angular-pruebas-contratos-http-validar-json/).

## Convertir la intención en pruebas repetibles

Las decisiones anteriores se pueden reflejar en una pequeña prueba de tipos como parte de la integración continua. En el caso sintético, una segunda compilación de ejemplos negativos devolvió doce diagnósticos, entre ellos los siguientes:

| Operación | Resultado observado |
| --- | --- |
| Omitir preferencias | TS1360 |
| Escribir `refeshMs` | TS2561 |
| Añadir una clave explícita desconocida al literal | TS2353 |
| Ruta sin barra inicial | TS2322 |
| Leer intervalo de catálogo anotado sin comprobar | TS18048 |
| Leer intervalo de catálogo comprobado | Sin error |
| Leer intervalo de preferencias comprobado | TS2339 |
| Cambiar la etiqueta de solo lectura | TS2540 |
| Cambiar el booleano inferido como `true` | TS2322 |
| Comprobar directamente un `unknown` | TS1360 |
| Escribir `refreshMs: undefined` con exactitud de opcionales | TS2375 |
| Leer una clave abierta sin comprobar ausencia | TS18048 |
| Leer una clave no incluida en el mapa preciso | TS2339 |

Conviene mantener separado el archivo de ejemplos intencionalmente incorrectos y no incorporarlo a una compilación normal sin indicar cuáles errores son esperados. Una opción para convertir los fallos en regresiones detectables consiste en usar `@ts-expect-error` inmediatamente antes de cada expresión que debe ser inválida y ejecutar el compilador con `--noEmit`. Si una expresión deja de producir un error, el compilador señala la directiva innecesaria. No basta para certificar que aparece exactamente el diagnóstico previsto; revisa también el mensaje cuando la prueba sea crítica.

En repositorios con varias versiones de TypeScript, utiliza la versión prevista por las dependencias bloqueadas y las opciones reales de configuración. Por ejemplo, `exactOptionalPropertyTypes` impide asignar explícitamente `undefined` a la propiedad opcional del ejemplo, aunque la lectura todavía pueda producirlo. Ese detalle no sería igual si la opción estuviera deshabilitada. No supongas que `strict` la activa automáticamente.

El resultado deseable no es que el código emplee un operador moderno, sino que los datos declarados queden comprobados, las funciones externas reciban un contrato apropiado y los valores dinámicos se validen cuando corresponde. Si no puedes explicar qué información se preserva y cuál se omite, primero extrae las declaraciones emitidas y decide qué tipo de registro quieres mantener.

## Fuentes

- [TypeScript 4.9: operador satisfies](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-4-9.html)
- [TypeScript Handbook: tipos de objetos y propiedades excedentes](https://www.typescriptlang.org/docs/handbook/2/objects.html)
- [TypeScript Handbook: aserciones y tipos literales](https://www.typescriptlang.org/docs/handbook/2/everyday-types.html)
- [TypeScript 3.4: const assertions](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-3-4.html)
- [TypeScript TSConfig: exactOptionalPropertyTypes](https://www.typescriptlang.org/tsconfig/exactOptionalPropertyTypes.html)
- [TypeScript TSConfig: noUncheckedIndexedAccess](https://www.typescriptlang.org/tsconfig/noUncheckedIndexedAccess.html)
