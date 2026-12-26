El primer paso de un build de Docker que instala dependencias de un monorepo no necesita conocer todos los archivos de código. Eso ya era cierto con `pnpm fetch`, pero la selección de una sola aplicación mediante filtros tenía un problema cuando sus manifiestos todavía no estaban disponibles. **pnpm 12.31.0 modifica esa resolución para apoyarse en el lockfile compartido.** La consecuencia interesante no es una nueva manera de descargar paquetes, sino evitar que la capa de dependencias reciba más información de la necesaria para saber qué debe descargar.

La versión estable se publicó el 25 de diciembre de 2026 a las 01:17:48 UTC, según las [notas oficiales de lanzamiento](https://github.com/pnpm/pnpm/releases/tag/v12.31.0). Comparamos su comportamiento con 12.30.1 utilizando Node.js 24.24.0 y un workspace sintético de cuatro proyectos. Las dos versiones terminaron con código cero al ejecutar la descarga filtrada; sin embargo, en la antigua no apareció ningún paquete en la tienda virtual y el intento posterior de instalación sin Internet falló. En la nueva se prepararon los cinco paquetes necesarios para la aplicación y sus proyectos dependientes.

La prueba ejecutó pnpm realmente en directorios separados, con almacenes inicialmente vacíos. No ejecutó Docker, no midió tiempos de build ni consumo de memoria y no evaluó aplicaciones empresariales. La receta de contenedor que veremos es una aplicación propuesta del comportamiento observado, no el resultado de una compilación de imagen.

## El problema que resuelve la versión

Imagina que un mismo repositorio reúne una API, una interfaz de administración, un paquete de utilidades y varias herramientas de desarrollo. La API debe publicarse en una imagen propia. Si el proceso de construcción comienza copiando todos los manifiestos del repositorio, cualquier edición de uno de ellos puede invalidar la capa de Docker que instala dependencias, incluso aunque no cambie ninguna resolución.

Ya existía una alternativa: copiar el lockfile y la configuración de workspace, ejecutar fetch y, después de copiar el resto del proyecto, instalar desde los datos preparados. Esta estrategia es particularmente útil en ejecutores donde no se conserva un almacén de paquetes entre compilaciones y sí se pueden recuperar capas de una imagen.

Pero descargar todo el monorepo puede incorporar dependencias de aplicaciones que nunca se ejecutarán dentro de esa imagen. La petición de la comunidad era poder aprovechar también los filtros cuando el directorio solo contiene archivos de configuración y el lockfile. El [hilo de esa propuesta](https://github.com/orgs/pnpm/discussions/16441) permite entender la motivación del cambio.

Con la versión 12.31.0, pnpm puede interpretar selectores de rutas y relaciones entre proyectos consultando los importadores del lockfile compartido. El selector de ejemplo `{packages/app}...` indica el proyecto en esa ubicación y sus dependencias de workspace, no cualquier ruta cuyo texto empiece por app. El sufijo de tres puntos es importante: quitarlo cambia qué proyectos se seleccionan.

Es una mejora incremental. No reemplaza el grafo del monorepo ni resuelve automáticamente las dependencias omitidas en sus manifiestos. Tampoco elimina la obligación de mantener la configuración del workspace disponible o actualizada.

## Dos filtros que no significan lo mismo

Hay una distinción relevante antes de probar la novedad: `--filter-prod` no es equivalente a `--prod`. La primera opción interviene en cómo se recorren las relaciones entre proyectos; la segunda indica que se excluyan dependencias de desarrollo de la instalación o descarga.

Por ejemplo, app puede declarar un paquete shared de workspace en dependencies y otro paquete dev en devDependencies. El proyecto dev puede depender a su vez de un paquete externo para realizar análisis de código. El filtro de producción puede dejar dev fuera del conjunto de proyectos seleccionado sin eliminar automáticamente todas las dependencias de desarrollo declaradas por app.

| Opción | Pregunta que responde |
| --- | --- |
| `--filter` | ¿Qué proyectos y dependencias de workspace selecciono? |
| `--filter-prod` | ¿Qué proyectos selecciono si no sigo las relaciones de desarrollo? |
| `--prod` | ¿Quiero preparar los paquetes únicamente necesarios para producción? |

Esta confusión tiene implicaciones prácticas. Una aplicación TypeScript puede necesitar el compilador, generadores de código o loaders durante el build, aunque no los conserve para ejecutar el resultado. Por eso un filtro de producción combinado con una descarga exclusivamente de producción no es universalmente correcto en una etapa de compilación.

La documentación de [selección de proyectos](https://pnpm.io/filtering) describe los selectores, mientras que el [comando fetch](https://pnpm.io/cli/fetch) describe las opciones de descarga. Lo importante es diseñar ambos pasos juntos, no elegir el filtro de una receta e introducir otro en la fase de instalación.

## Laboratorio: cuatro proyectos y seis paquetes

El caso mínimo tiene una aplicación, un paquete compartido, un proyecto para desarrollo y una aplicación ajena a la primera. Las versiones externas son exactas. No interesa aquí qué versión de esas pequeñas bibliotecas tiene más funciones: solo interesa observar qué sucede con sus snapshots.

Esta configuración crea cuatro proyectos dentro de un workspace nuevo. Ejecuta los comandos en una carpeta desechable, no en un repositorio que estés utilizando para trabajar.

```sh
mkdir -p source/packages/{app,shared,other,dev}
cat >source/pnpm-workspace.yaml <<'YAML'
packages:
  - packages/*
YAML
echo '{"private":true}' >source/package.json
echo '{"name":"app","version":"1.0.0","dependencies":{"shared":"workspace:*","is-number":"7.0.0"},"devDependencies":{"dev":"workspace:*","is-odd":"3.0.1"}}' >source/packages/app/package.json
echo '{"name":"shared","version":"1.0.0","dependencies":{"yocto-queue":"1.1.1"}}' >source/packages/shared/package.json
echo '{"name":"other","version":"1.0.0","dependencies":{"kleur":"4.1.5"}}' >source/packages/other/package.json
echo '{"name":"dev","version":"1.0.0","dependencies":{"picocolors":"1.1.1"}}' >source/packages/dev/package.json
```

Construimos un lockfile con la versión nueva y sin ejecutar scripts de instalación. En la prueba se usaron dos instalaciones locales de la CLI, descargadas como alias de npm, para evitar cambios de versión automáticos por parte del entorno. Los siguientes comandos expresan el mismo procedimiento:

```sh
mkdir tools
(cd tools && npm install --ignore-scripts --no-save --no-package-lock \
  pnpm-old@npm:pnpm@12.30.1 pnpm-new@npm:pnpm@12.31.0)
OLD="$PWD/tools/node_modules/pnpm-old/bin/pnpm.mjs"
NEW="$PWD/tools/node_modules/pnpm-new/bin/pnpm.mjs"
node "$OLD" --version
node "$NEW" --version

(cd source && node "$NEW" install --lockfile-only --ignore-scripts)
```

El inventario esperado contiene seis snapshots externos: is-number en versiones 6.0.0 y 7.0.0, is-odd 3.0.1, kleur 4.1.5, picocolors 1.1.1 y yocto-queue 1.1.1. Aparece la versión 6.0.0 de is-number porque is-odd la necesita de forma transitiva. Este detalle muestra por qué contar líneas de dependencies no equivale a contar paquetes resueltos.

Los enlaces locales a shared y dev no son tarballs publicados en el registro. Pertenecen al propio árbol de trabajo. El experimento compara los paquetes externos importados a la tienda virtual, no el número total de archivos.

En la siguiente fase copiamos solamente pnpm-lock.yaml y pnpm-workspace.yaml. Conservamos ambos ejecutables fuera de la carpeta que representa la primera capa del contenedor. Cada caso tiene su propio store para no confundir una descarga nueva con los datos de una ejecución anterior.

```sh
for version in old new; do
  cli="$OLD"
  if [ "$version" = new ]; then cli="$NEW"; fi
  for mode in filter filter-prod unfiltered; do
    dir="$PWD/$version-$mode"
    mkdir "$dir"
    cp source/pnpm-lock.yaml source/pnpm-workspace.yaml "$dir/"
    args=()
    if [ "$mode" != unfiltered ]; then
      args=("--$mode" "{packages/app}...")
    fi
    (cd "$dir" && node "$cli" fetch "${args[@]}" \
      --ignore-scripts --store-dir "$dir/store")
  done
done

dir="$PWD/new-filter-prod-prod"
mkdir "$dir"
cp source/pnpm-lock.yaml source/pnpm-workspace.yaml "$dir/"
(cd "$dir" && node "$NEW" fetch --filter-prod '{packages/app}...' \
  --prod --ignore-scripts --store-dir "$dir/store")
```

Las comillas del selector son deliberadas. Evitan que el shell intente interpretar los caracteres especiales del argumento. Los comandos usan Bash; una terminal distinta podría necesitar una sintaxis diferente para manejar los argumentos de la prueba.

## Resultados: el cero que engaña

Verificamos siete inventarios leyendo las carpetas reales de la tienda virtual y comparando igualdad de conjuntos, no solo el mensaje de progreso del gestor. Todas las comparaciones coincidieron con los resultados de la tabla.

| Comando fetch | 12.30.1 | 12.31.0 |
| --- | ---: | ---: |
| Sin filtro | 6 | 6 |
| `--filter '{packages/app}...'` | 0 | 5 |
| `--filter-prod '{packages/app}...'` | 0 | 4 |
| `--filter-prod '{packages/app}...' --prod` | No ejecutado | 2 |

La versión anterior terminó correctamente desde la perspectiva del proceso, pero sin una tienda virtual con las dependencias seleccionadas. Este es el comportamiento observado en estos directorios, no una afirmación de que todas las combinaciones de filtros antiguas fallaran: los manifiestos, ausentes deliberadamente, son la variable esencial.

La versión nueva evitó importar kleur cuando se seleccionaba el grafo de app. La opción filter-prod excluyó también picocolors, que pertenece al proyecto dev. Sin embargo, todavía preparó is-odd y su dependencia is-number 6.0.0 porque is-odd es una dependencia de desarrollo de app, un proyecto que sí seguía seleccionado.

Finalmente, al combinar filter-prod con prod, solo quedaron is-number 7.0.0 y yocto-queue 1.1.1. Es el resultado esperado para los dos proyectos de producción de este caso.

El total obtenido no representa bytes descargados, ahorros de disco ni capas de Docker. Hay paquetes con cientos de archivos y otros que contienen apenas unas líneas. Una comparación de dos proyectos reales debe medir esos aspectos directamente.

## El criterio definitivo: instalar offline

Una descarga puede devolver cero sin preparar nada útil. Por eso después de la fase anterior copiamos todos los manifiestos y exigimos que la instalación utilice únicamente el almacén de cada caso, sin resolver desde el registro y sin actualizar la resolución bloqueada.

```sh
for version in old new; do
  cli="$OLD"
  if [ "$version" = new ]; then cli="$NEW"; fi
  dir="$PWD/$version-filter"
  cp -r source/packages "$dir/"
  cp source/package.json "$dir/"
  (cd "$dir" && node "$cli" --filter '{packages/app}...' \
    install --offline --frozen-lockfile --ignore-scripts \
    --store-dir "$dir/store")
done

dir="$PWD/new-filter-prod-prod"
cp -r source/packages "$dir/"
cp source/package.json "$dir/"
(cd "$dir" && node "$NEW" --filter-prod '{packages/app}...' \
  install --prod --offline --frozen-lockfile --ignore-scripts \
  --store-dir "$dir/store")
```

Con 12.30.1 el intento falló con `ERR_PNPM_NO_OFFLINE_TARBALL`, indicando que no estaba disponible el snapshot local de is-number 7.0.0. Con 12.31.0, el mismo flujo se completó; app obtuvo is-number, is-odd y los enlaces a shared y dev. La instalación exclusiva de producción con 12.31.0 también se completó y dejó disponibles is-number y shared en app, además de yocto-queue dentro de shared. El proyecto dev no recibió su directorio node_modules.

Con ambos pasos ejecutados podemos distinguir un comando fetch que terminó sin errores de uno que preparó suficiente contenido para su consumidor. Usar offline no convierte el contenedor en un entorno aislado de red para cualquier script arbitrario. En este laboratorio desactivamos scripts explícitamente. Una prueba de hermeticidad para un proyecto real requiere ejecutar la compilación con la red restringida y verificar también los binarios descargados por sus herramientas.

## Cómo trasladarlo a una imagen Docker

Para una aplicación que produce código JavaScript previamente construido, puede tener sentido una etapa que prepare las dependencias de producción antes de introducir los archivos de aplicación. Este fragmento ilustra la estrategia, no es una imagen completa lista para publicar:

```dockerfile
FROM node:24.24.0 AS dependencies
WORKDIR /workspace
RUN npm install --global pnpm@12.31.0
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm fetch --filter-prod '{packages/app}...' --prod \
  --store-dir /pnpm/store
COPY . .
RUN pnpm --filter-prod '{packages/app}...' install \
  --prod --offline --frozen-lockfile --store-dir /pnpm/store
```

El cambio sustancial es la primera instrucción COPY. La fase de fetch recibe archivos que describen un grafo estable, pero no todos los manifiestos sujetos a cambios de scripts, metadatos o números de versión. La segunda instrucción COPY introduce el árbol real antes de crear sus enlaces de workspace. Si el proyecto usa parches, un archivo de configuración adicional o dependencias locales, habrá que copiar también los insumos necesarios en el orden adecuado, como explica la [guía de Docker de pnpm](https://pnpm.io/docker).

La imagen debe fijar una versión de Node y de pnpm coherente con el proyecto. Este ejemplo fija las versiones del laboratorio, pero no verifica la disponibilidad del tag de Docker ni el comportamiento del empaquetamiento de una aplicación. Un equipo que depende de una política de reproducibilidad más estricta debería fijar también el digest de la imagen y la plataforma.

Cuando el artefacto debe compilarse dentro del contenedor, cambiaría la primera etapa a fetch con filter normal, seguido de una instalación igualmente filtrada sin prod. Después se puede construir y preparar una distribución de ejecución reducida en otra etapa. No conviene copiar sin más todos los node_modules del workspace a la imagen final y deducir que su peso se ha optimizado: algunos enlaces dependen de que las rutas originales también existan.

## Qué revisar antes de migrar

Una actualización de gestor de paquetes tiene alcance diferente a cambiar una dependencia de la aplicación. En 12.31.0 también cambió el comportamiento de algunos comandos congelados. Por ejemplo, las notas documentan una [corrección de frozen-lockfile cuando falta el lockfile](https://github.com/pnpm/pnpm/issues/19315): el comando no debe crear el archivo al fallar. También anuncian controles de permisos pendientes y correcciones de seguridad. Estas novedades no se ejercitaron en este laboratorio; necesitan sus propias pruebas si el proyecto depende de esos comportamientos.

Un monorepo que publica varios servicios independientes puede beneficiarse de la descarga filtrada. Uno que publica todos los proyectos juntos quizá prefiera fetch sin filtros por simplicidad. Y un equipo que ya tiene un cache mount persistente de BuildKit podría encontrar que su cuello de botella no está en transferir paquetes, sino en compilar TypeScript o construir módulos nativos.

Antes de aceptar la modificación, prepararía tres comprobaciones:

- Ejecutar una compilación de cada servicio en un almacén vacío y verificar la instalación offline con el mismo filtro.
- Modificar únicamente código fuente y comprobar si se reutiliza la capa de dependencias en el CI real; modificar una versión de paquete y comprobar que sí se reconstruye cuando corresponde.
- Comparar los paquetes y el tamaño del resultado final, no solo el número de descargas de la fase fetch. Mantener pruebas funcionales que detecten archivos ausentes en los proyectos compartidos.

Estas comprobaciones separan una mejora del gestor de un resultado industrial medido. Si usas GitHub Actions para construir y desplegar imágenes, la reutilización de capas también depende de cómo gestionas la concurrencia y el almacenamiento de compilaciones. La guía sobre [concurrencia de despliegues en GitHub Actions](/posts/github-actions-concurrency-despliegues/) aborda esa otra dimensión del proceso.

La ventaja de pnpm 12.31.0 es que ahora podemos hacer una prueba convincente antes de copiar los manifiestos: el lockfile contiene la selección necesaria y la tienda virtual puede prepararse con ella, siempre que se cumplan las condiciones del workspace compartido. El criterio de adopción no debería ser que fetch muestre un mensaje más rápido, sino que la instalación posterior funcione sin improvisar descargas y que la imagen conserve exactamente las dependencias que requiere el servicio.
