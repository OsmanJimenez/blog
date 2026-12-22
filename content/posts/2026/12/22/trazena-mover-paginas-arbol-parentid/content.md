Mover una página de un árbol no debería implicar volver a guardar todo el documento ni permitir que una carpeta termine dentro de una de sus propias subcarpetas. Una manera de modelar el problema es almacenar cada página con un identificador estable, un identificador de padre y un segmento legible de URL. Al cambiar el padre, se calcula la nueva ruta y se valida que el movimiento no introduzca un ciclo. El contenido sigue asociado al mismo identificador.

Esta es una decisión que se puede estudiar en [Trazena](https://osmanjimenez.github.io/Trazena/), una aplicación pública de gestión del conocimiento. Revisamos el código del commit `f5dcc8fb4769fa3744d1090fd2bad22e764a6bc4` y ejecutamos diez comprobaciones sobre sus funciones puras con Node 24.24.0. El resultado muestra cómo una reubicación de una página afecta la ruta de su descendiente sin cambiar los identificadores. No iniciamos sesión ni modificamos el proyecto; no probamos la aplicación completa ni su sincronización.

## La identidad no es el lugar que ocupa la página

Imagina la documentación de un pequeño equipo. Una página con id `a` contiene un manual, la página `b` explica la instalación y la página `c` describe las instrucciones de Linux. El manual está en la raíz del espacio. El árbol puede representarse por cinco objetos planos:

| Identificador | Padre | Slug |
| --- | --- | --- |
| a | null | manual |
| b | a | instalacion |
| c | b | linux |
| d | null | archivo |
| e | d | manual |

Hay dos manuales, pero son entidades diferentes. Uno está en la raíz y el otro bajo Archivo. También puede haber dos páginas llamadas Instalación en ramas diferentes; sus rutas completas son distintas. Si el equipo quiere mover la primera a Archivo, solamente necesita cambiar la relación entre `a` y `d`, además de resolver la colisión de nombre con `e`. Las relaciones de las páginas `b` y `c` no cambian: permanecen bajo sus padres originales.

El tipo [Page en el modelo público de Trazena](https://github.com/OsmanJimenez/Trazena/blob/f5dcc8fb4769fa3744d1090fd2bad22e764a6bc4/packages/shared/src/models/domain.ts) separa `id`, `organizationId`, `workspaceId`, `parentId`, `slug`, posición y revisión. El contenido Markdown se representa mediante un objeto vinculado por `pageId`. Esta separación permite diferenciar tres operaciones: cambiar el título, mover la página y modificar su contenido. No son tres formas de sobrescribir la misma cadena.

La ruta legible es una representación útil para navegar, no una clave que identifica una entidad para siempre. Si se utiliza como clave primaria, una reorganización obliga a actualizar las referencias externas, comentarios, propiedades y otros registros asociados al contenido. Si se usa un identificador estable, esas relaciones pueden seguir intactas, aunque los enlaces visibles deban adaptarse. El coste es añadir una resolución entre identidad y dirección: no basta con tomar el texto de una URL y tratarlo como el nombre de un archivo.

## Detectar un ciclo antes de escribir el movimiento

Para mover una página, comprueba primero si el padre propuesto es ella misma o uno de sus descendientes. En el ejemplo, mover el manual `a` bajo Linux `c` es inválido: Linux pertenece a Instalación, que pertenece al manual. La nueva arista volvería desde el manual hacia su propio descendiente y formaría un circuito.

En el [módulo hierarchy.ts](https://github.com/OsmanJimenez/Trazena/blob/f5dcc8fb4769fa3744d1090fd2bad22e764a6bc4/packages/shared/src/utils/hierarchy.ts) la función `wouldCreateCycle` construye un mapa de identificador a padre y recorre los antecesores a partir del destino. Un conjunto de visitados empieza con el identificador de la página que se mueve. Si el recorrido llega a ese identificador, detecta el circuito. Si alcanza una raíz, devuelve que no ha encontrado ciclo. También interrumpe el recorrido si encuentra un identificador que ya había visitado.

La dirección del recorrido es una elección importante. Para saber si un padre candidato está debajo del nodo que se quiere mover, no es necesario recorrer todas las ramas del candidato, ni construir primero la representación visual del árbol. Se puede subir por la cadena de padres. El mapa requiere espacio proporcional al número de registros; a partir de ahí el recorrido depende de la longitud de esa cadena. Esto evita búsquedas lineales repetidas de cada padre, aunque crear el mapa en cada evento de arrastre sigue teniendo un coste. En una interfaz de arrastrar y soltar con muchos eventos por segundo, se puede plantear un mapa reutilizable que se reconstruya al cambiar el árbol. No medimos el rendimiento de esa alternativa.

Una comprobación de ciclos tampoco equivale a validar todo el grafo. Si el identificador del padre no existe en los datos recibidos, la función devuelve que no detectó un ciclo. No comprueba por sí misma la existencia, el estado activo, los límites del espacio ni los permisos. Tampoco garantiza que los registros originales formen un árbol único y conectado. Un comando que modifica datos debe comprobar esas condiciones de dominio antes de persistirlos. Este matiz resultó observable en el laboratorio.

## Reproducir el movimiento con las funciones del repositorio

Usamos el archivo TypeScript público tal cual, no una implementación aproximada de su algoritmo. El ejemplo requiere una versión de Node que pueda ejecutar TypeScript con eliminación de tipos; en este caso Node 24.24.0. No requiere instalar Angular ni acceder a una cuenta.

Clona el repositorio público y selecciona la versión revisada:

```bash
git clone https://github.com/OsmanJimenez/Trazena.git trazena-lab
cd trazena-lab
git checkout f5dcc8fb4769fa3744d1090fd2bad22e764a6bc4
```

En un archivo `lab.mjs` de la raíz del clon, utiliza exclusivamente datos ficticios:

```js
import assert from "node:assert/strict";
import {
  wouldCreateCycle,
  collectDescendantIds,
  ensureUniqueSlug,
  slugify,
  buildCanonicalPagePath
} from "./packages/shared/src/utils/hierarchy.ts";

const pages = [
  { id: "a", parentId: null, slug: "manual" },
  { id: "b", parentId: "a", slug: "instalacion" },
  { id: "c", parentId: "b", slug: "linux" },
  { id: "d", parentId: null, slug: "archivo" },
  { id: "e", parentId: "d", slug: "manual" }
];

assert.equal(wouldCreateCycle(pages, "a", "a"), true);
assert.equal(wouldCreateCycle(pages, "a", "c"), true);
assert.equal(wouldCreateCycle(pages, "a", "d"), false);
assert.equal(wouldCreateCycle(pages, "a", null), false);
assert.deepEqual(collectDescendantIds(pages, "a"), ["b", "c"]);

const slug = ensureUniqueSlug("manual", ["manual", "manual-2"]);
assert.equal(slug, "manual-3");

const moved = pages.map(p => p.id === "a"
  ? { ...p, parentId: "d", slug }
  : p);

assert.equal(
  buildCanonicalPagePath("equipo", "docs", pages, "c"),
  "/o/equipo/docs/manual/instalacion/linux"
);
assert.equal(
  buildCanonicalPagePath("equipo", "docs", moved, "c"),
  "/o/equipo/docs/archivo/manual-3/instalacion/linux"
);

assert.equal(slugify("  Instalación  "), "instalacion");
assert.equal(wouldCreateCycle(pages, "a", "fantasma"), false);
console.log("10 comprobaciones correctas");
```

Ejecuta `node lab.mjs`. En el ensayo las diez aserciones finalizaron correctamente. El conjunto de slugs disponibles se diseñó sintéticamente para incluir también `manual-2`; el algoritmo eligió `manual-3` sin depender del orden de la lista. Se comprobaron los resultados exactos siguientes:

- El conjunto de descendientes de la primera página fue `["b", "c"]`: el nodo de partida quedó excluido.
- El resultado de la ruta del nieto antes del cambio fue `/o/equipo/docs/manual/instalacion/linux`.
- Después: `/o/equipo/docs/archivo/manual-3/instalacion/linux`.
- Un destino ausente no produjo detección de ciclo. Esto no debe interpretarse como permiso para mover allí la página.

La prueba utiliza la función de ruta con los mismos identificadores antes y después y conserva padre e identidad de las hojas. La reasignación con `map` del ejemplo es una simulación del movimiento, no una invocación al almacén Angular del producto. Las pruebas no evalúan un cambio de espacio, la persistencia, el historial de rutas ni operaciones simultáneas.

## Resolver un conflicto entre hermanos no es renombrar todo el árbol

La función `slugify` normaliza la cadena a NFD, elimina las marcas combinantes de un rango concreto, pasa a minúsculas, reemplaza series no alfanuméricas por guiones y acota la longitud. No pretende ser una transliteración universal. Un texto que no produzca ningún carácter admisible utiliza un slug alternativo. La [normalización de cadenas de ECMAScript](https://tc39.es/ecma262/2026/multipage/text-processing.html#sec-string.prototype.normalize) explica la distinción entre representación Unicode y equivalencia textual.

Si dos nombres normalizados terminan en el mismo segmento, se necesita una segunda decisión. `ensureUniqueSlug` recibe el segmento de partida y los segmentos ya reservados por otras páginas. Utiliza un conjunto y prueba sufijos numéricos desde dos. Su alcance es importante: no sabe cuáles son los hermanos. Es el llamador quien delimita los registros según el espacio y el padre de destino.

Un test correcto debe incluir el caso sin colisión, una colisión directa, dos sufijos consecutivos ocupados, el propio registro excluido de los hermanos durante un movimiento y el caso de dos ramas donde está permitido repetir el nombre. Normalizar un texto no reserva el resultado; asignar un identificador de página tampoco vuelve automáticamente únicas todas las rutas.

La posición merece tratamiento separado del slug. El código del proyecto usa cadenas con saltos numéricos para generar posiciones y ordenarlas. No es necesario meter el orden visual de los hermanos en su dirección. Si se cambia la posición de Linux dentro de Instalación, conservar el slug evita alterar la URL por una simple operación de organización.

## Lo que hace el almacén y dónde termina la prueba

En el [almacén de conocimiento de Trazena](https://github.com/OsmanJimenez/Trazena/blob/f5dcc8fb4769fa3744d1090fd2bad22e764a6bc4/apps/web/src/app/core/state/knowledge.store.ts), el método `movePage` llama a la comprobación de ciclo y obtiene el conjunto de hermanos del destino para asignar el slug. Calcula el camino antiguo antes del movimiento; si existe, construye un alias de ruta asociado al identificador de la página movida. Después persiste la entidad y una operación pendiente de sincronización. Cuando cambia de espacio, recorre los descendientes para actualizar también su espacio.

Esa secuencia está escrita en el código público, pero no significa que nuestra prueba haya demostrado que todos los cambios conforman una sola transacción. Se observan llamadas separadas para guardar el alias, actualizar la página y persistir cada descendiente cuando cruza un espacio. Una interrupción entre instrucciones es un escenario que requiere una prueba específica del almacén. Tampoco verificamos que todas las antiguas rutas de descendientes se resuelvan después del movimiento. No hay que extrapolar el éxito de una función pura a una recuperación por alias o a la convergencia entre dispositivos.

Para ampliar el ensayo, crea una base de datos desechable y prueba una reubicación de tres generaciones. Registra las claves antes y después, los nuevos valores de padre y espacio, la ruta canónica de cada página y la cantidad de operaciones pendientes. Después simula un fallo inyectado entre dos escrituras y reabre la base. Un resultado aceptable debe preservar el contenido, distinguir movimientos completados de pendientes y permitir recuperar el estado. Si hay sincronización, prueba también que dos movimientos simultáneos no creen juntos una relación que ninguno detectaría en su copia inicial.

No se necesita conocer cómo trabaja un equipo real para ensayar estas condiciones: los identificadores y contenidos pueden ser inventados. En el caso local, conviene diferenciar la durabilidad de la escritura de la reconciliación remota. La [guía de cola offline e IndexedDB](/posts/sincronizacion-offline-pwa-outbox-indexeddb/) complementa ese paso.

## Cuándo guardar las rutas en vez de calcularlas

Una alternativa al identificador de padre es una ruta materializada: cada entidad conserva también la cadena de antecesores. Así algunas consultas de descendientes o prefijos resultan más cómodas, dependiendo del motor y del índice. El [manual oficial de MongoDB sobre rutas materializadas](https://www.mongodb.com/es/docs/manual/tutorial/model-tree-structures-with-materialized-paths/) muestra el patrón. En una base de datos donde el subárbol se consulta mucho más de lo que se modifica, ese coste adicional de escritura puede ser aceptable. No implica que el proyecto estudiado use MongoDB.

Al mover un subárbol de cientos de páginas, una ruta materializada puede requerir actualizar el prefijo de cada descendiente. Una lista de padres suele necesitar menos cambios en el lugar donde se guarda la relación, aunque otras propiedades denormalizadas puedan exigir actualizaciones adicionales. Ambas opciones pueden coexistir: guarda la relación primaria y construye una ruta derivada para consultas concretas. Decide cómo invalidarla o cómo regenerarla después de fallos antes de considerarla parte de un contrato.

Un árbol demasiado profundo plantea problemas distintos de la identidad. La representación recursiva puede agotar la pila; una estructura con muchos hermanos exige pensar en consultas e índices; los identificadores desconocidos deben tratarse como error o como entidad huérfana explícita. Añade pruebas para una cadena larga y un árbol ancho. No conviertas un cálculo teórico, ni este ejemplo de cinco páginas, en un benchmark.

La prueba esencial antes de integrar un editor jerárquico es que un movimiento preserve la identidad y produzca una ruta inequívoca. Para verificarlo, comprueba por separado la validez del destino, la ausencia de ciclo, el espacio resultante de todos los descendientes, la unicidad del slug entre hermanos y la recuperación de enlaces antiguos. Si una de estas invariantes falla, es mejor identificar qué capa debe corregirse que esconder el problema generando nuevas identidades para documentos existentes.
