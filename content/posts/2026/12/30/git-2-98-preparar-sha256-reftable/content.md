Git 2.98.0 se publicó el 21 de diciembre de 2026 y llegó después de la rama 2.56. El salto de numeración no representa cuarenta versiones omitidas de funcionalidad: el proyecto está señalando la proximidad de Git 3.0. Para quienes desarrollan herramientas de automatización que interactúan con Git, el aviso tiene consecuencias concretas.

Dos detalles que muchos scripts han tratado como invariables dejarán de ser valores predeterminados en los repositorios nuevos cuando llegue Git 3.0: los identificadores de objeto calculados con SHA-1 y las referencias representadas mediante archivos. El plan documentado los sustituye por SHA-256 y reftable respectivamente.

No hace falta esperar esa versión para encontrar dependencias incorrectas de ambos formatos. En un laboratorio ejecutado con Git 2.56.1 se crearon cuatro repositorios sintéticos para variar de forma independiente el algoritmo de hash y el almacenamiento de referencias. Un identificador de 64 caracteres fue rechazado por una validación tradicional de 40 caracteres, y una rama válida no apareció en la ruta que un script antiguo esperaba encontrarla.

La recomendación es revisar ahora esos puntos de integración, sin convertir los repositorios de producción ni interpretar Git 2.98 como si los cambios previstos de Git 3.0 ya estuvieran en vigor.

## Qué llegó en Git 2.98 y qué sigue pendiente

El lanzamiento está documentado en las [notas oficiales del tag v2.98.0](https://github.com/git/git/blob/v2.98.0/Documentation/RelNotes/2.98.0.adoc). La versión es estable, no una candidata de Git 3.0.

Entre las novedades de mayor interés para el trabajo cotidiano se encuentran el nuevo subcomando experimental de `git history squash`, mejoras en la comprobación de conectividad de objetos al transferir cambios, ajustes de rendimiento de `git log --follow` y la posibilidad de consultar rutas adicionales con `git repo info`.

En el ámbito de los formatos de almacenamiento se estandarizó la terminología de las opciones para referencias. La documentación de Git 2.98 presenta `--ref-storage-format` y conserva `--ref-format` como alias deprecado. También introduce una opción separada para el almacenamiento de objetos, `--object-storage-format`, que no debe confundirse con el algoritmo de hash.

El [documento de próximos cambios incompatibles](https://github.com/git/git/blob/v2.98.0/Documentation/BreakingChanges.adoc), fijado al mismo tag, distingue los cambios propuestos para Git 3.0. A fecha de esta revisión no anuncia una fecha definitiva para esa versión.

| Concepto | Git 2.98 | Plan para repositorios nuevos en Git 3.0 |
|---|---|---|
| Algoritmo de identificadores de objeto | SHA-1 sigue siendo el predeterminado | SHA-256 predeterminado |
| Almacenamiento de referencias | Formato basado en archivos predeterminado | reftable predeterminado |
| Opciones de formato de referencias | Nombre nuevo y alias deprecado | Usar terminología nueva |
| Compatibilidad con SHA-1 | Disponible | No se plantea eliminar su formato en este cambio |

El proyecto también ha señalado una futura dependencia de Rust para compilar Git desde su código fuente. Eso interesa especialmente a mantenedores de distribuciones o equipos que construyen sus propios binarios, no implica que un usuario deba instalar Rust para ejecutar cada comando del cliente ya compilado.

El problema práctico de esta noticia no está en aprender otro flujo para crear commits: está en verificar herramientas que rodean al cliente, como scripts de CI, lectores de repositorios, aplicaciones de escritorio, integraciones con agentes o procesos de publicación.

## Identificar un commit sin asumir una longitud fija

Imagina una herramienta que registra el commit de un despliegue en un archivo JSON. Su esquema exige una cadena hexadecimal de exactamente 40 caracteres. Es una comprobación habitual para un identificador SHA-1 completo, pero no describe cualquier identificador completo de Git.

Un hash SHA-256 tiene 256 bits; su representación hexadecimal completa necesita 64 caracteres. Si la herramienta recibe un identificador correcto de un repositorio con ese algoritmo, el esquema anterior lo rechaza. Otra implementación podría truncarlo automáticamente, lo que es peor si espera que la versión abreviada sea siempre una clave inequívoca.

Tampoco basta cambiar todas las expresiones regulares para permitir indistintamente longitudes de 40 y 64 caracteres. Una cadena de longitud correcta no prueba que el objeto exista ni que sea un commit. Además, no todas las entradas válidas para los comandos Git son identificadores hexadecimales completos: una rama o etiqueta puede designar un objeto, y una abreviatura se interpreta dentro del repositorio correspondiente.

Cuando la intención sea resolver un nombre a un commit, conviene que Git haga esa resolución:

```bash
git rev-parse --verify 'HEAD^{commit}'
git rev-parse --show-object-format
```

El primer comando exige que la referencia resuelva a un commit, directamente o a través de un objeto que pueda dereferenciarse hasta él. El segundo informa del algoritmo usado para almacenar objetos. Estos ejemplos utilizan nombres controlados. Si una integración acepta un argumento externo, debe proteger el límite entre argumentos y opciones, por ejemplo colocando `--end-of-options` antes de la revisión, y comprobar el código de salida.

Al persistir un resultado es preferible separar el identificador, el algoritmo y el contexto del repositorio. Un registro de compilación podría almacenar `repositoryId`, `objectFormat` y `commitOid` como campos separados. No son datos personales ni una recomendación para cambiar el historial: se trata de conservar suficiente contexto para interpretar una cadena de forma correcta.

La base de datos del catálogo de artefactos también merece revisión. Un `CHAR(40)`, un índice con una clave derivada de los primeros ocho caracteres o un parser que toma posiciones fijas pueden convertirse en puntos de incompatibilidad. La longitud del identificador es solo una parte de la transición.

## Una rama no es necesariamente un archivo

Una rama Git designa una referencia que apunta a un objeto. Es común que un repositorio con el formato tradicional permita encontrar ramas locales en `.git/refs/heads/`. Esa coincidencia visible lleva a desarrollar utilidades que intentan leer el contenido de esas rutas directamente.

Incluso con el formato tradicional, Git puede agrupar referencias en `packed-refs`. La rama continúa existiendo pero su archivo individual puede desaparecer. Los árboles de trabajo vinculados introducen otra razón para no asumir que la raíz del proyecto contiene siempre una carpeta `.git` convencional. El artículo sobre [Git worktree](/posts/git-worktree-trabajar-varias-ramas/) explica la convivencia de varios árboles de trabajo en un mismo repositorio.

Reftable profundiza esa separación entre referencia lógica y representación física. Utiliza tablas para registrar referencias y reflogs. Las notas sobre cambios futuros destacan ventajas como eliminar la dependencia de nombres de archivos del sistema operativo para representar los nombres de las ramas. Dos nombres que solo difieren en mayúsculas pueden plantear problemas en sistemas con rutas insensibles a esa distinción; la representación como registros reduce esa dependencia.

El cambio de formato no significa que se abandonen las referencias. Git continúa ofreciendo comandos para acceder a ellas. Por ejemplo:

```bash
git show-ref --verify --hash refs/heads/main
git for-each-ref --format='%(refname) %(objectname)' refs/heads/
```

El primero consulta una referencia concreta, y el segundo permite enumerar ramas y objetos sin recorrer carpetas internas. Un script que necesite interpretar esas salidas debe validar los códigos de salida y conservar nombres completos cuando su lógica depende de que la referencia pertenezca a un espacio concreto.

Esta distinción importa también si un editor detecta modificaciones mediante observadores de archivos. Vigilar únicamente `.git/refs/heads/main` no es un método fiable para determinar que la rama cambió. La herramienta debe abstraer la notificación y volver a consultar la referencia; si decide emplear observación de almacenamiento interno, tendrá que implementar y verificar específicamente cada backend compatible.

## Laboratorio ejecutado: combina ambos formatos

La siguiente prueba utiliza un directorio temporal y no altera ningún repositorio real. El comando de inicialización usa la ortografía histórica de Git 2.56.1, la versión disponible durante el ensayo. En Git 2.98 sigue documentada como alias, aunque al actualizar automatizaciones nuevas debe preferirse el nombre `--ref-storage-format`.

La matriz combina SHA-1 y SHA-256 con almacenamiento `files` y `reftable`. Para cada combinación crea un commit vacío. Luego compara un parser rígido, una inspección del archivo de la rama y una consulta mediante los comandos oficiales.

Guarda el siguiente archivo como `format-matrix.sh` y ejecútalo con Bash en una versión de Git que soporte explícitamente ambos formatos.

```bash title="format-matrix.sh"
#!/usr/bin/env bash
set -euo pipefail
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
  # Git 2.56.1: option spelling used in this executed test.
for hash in sha1 sha256; do
  for refs in files reftable; do
    repo="$root/$hash-$refs"
    git init -q -b main --object-format="$hash" --ref-format="$refs" "$repo"
    git -C "$repo" -c user.name=Demo -c user.email=demo@example.invalid \
      -c commit.gpgsign=false commit -q --allow-empty -m initial

    oid=$(git -C "$repo" rev-parse --verify HEAD)
    actual_hash=$(git -C "$repo" rev-parse --show-object-format)
    actual_refs=$(git -C "$repo" rev-parse --show-ref-format)
    old_hash=no
    [[ "$oid" =~ ^[0-9a-f]{40}$ ]] && old_hash=yes
    direct_ref=no
    [[ -f "$repo/.git/refs/heads/main" ]] && direct_ref=yes
    portable_ref=$(git -C "$repo" show-ref --verify --hash refs/heads/main)
    [[ "$portable_ref" == "$oid" ]]
    [[ "$actual_hash" == "$hash" && "$actual_refs" == "$refs" ]]
    printf '%s %s %s %s %s\n' "$actual_hash" "$actual_refs" "${#oid}" "$old_hash" "$direct_ref"
  done
done
repo="$root/sha1-files"
git -C "$repo" pack-refs --all
[[ ! -f "$repo/.git/refs/heads/main" ]]
git -C "$repo" show-ref --verify --hash refs/heads/main >/dev/null
echo 'packed-refs: OK'
```

El resultado observado, con Git 2.56.1, fue:

| Hash | Referencias | Longitud del OID | Regex de 40 caracteres | Archivo de rama individual |
|---|---|---:|---|---|
| SHA-1 | files | 40 | Acepta | Existe |
| SHA-1 | reftable | 40 | Acepta | No existe |
| SHA-256 | files | 64 | Rechaza | Existe |
| SHA-256 | reftable | 64 | Rechaza | No existe |

En los cuatro repositorios, `git show-ref --verify --hash refs/heads/main` devolvió el mismo identificador que `git rev-parse --verify HEAD`. La prueba también puso las referencias tradicionales del primer repositorio en formato empaquetado mediante `git pack-refs --all`. Después desapareció el archivo individual de la rama, pero la consulta de Git siguió siendo correcta.

El laboratorio no mide el rendimiento de los formatos ni verifica la capacidad de GitHub, GitLab u otro proveedor para alojar esas cuatro combinaciones. Tampoco pretende demostrar qué valores predeterminados utilizará un binario futuro. Prueba que dos dependencias comunes del almacenamiento interno ya fallan antes de la transición.

Para comprobar la ortografía de la nueva versión, la [documentación de inicialización fijada a Git 2.98.0](https://github.com/git/git/blob/v2.98.0/Documentation/git-init.adoc) y la [documentación de rev-parse de ese mismo tag](https://github.com/git/git/blob/v2.98.0/Documentation/git-rev-parse.adoc) registran los nombres siguientes:

```bash
git init --object-format=sha256 --ref-storage-format=reftable demo
git -C demo rev-parse --show-object-format
git -C demo rev-parse --show-ref-storage-format
```

Esta variante de comandos está confirmada por documentación, pero no fue ejecutada con un binario 2.98 en el laboratorio. Para una aplicación que soporta varias generaciones de Git, la decisión de utilizar el alias antiguo o el nombre nuevo debe depender de las versiones mínimas que se hayan probado. No se debe confundir una salida inesperada de `rev-parse` con la confirmación de que la opción está soportada.

## Qué debería actualizar un equipo y qué no

El paso inmediato no consiste en migrar los repositorios existentes. Un equipo puede empezar por identificar cómo consume Git desde el código de sus herramientas.

| Punto de revisión | Sustitución propuesta |
|---|---|
| Esquema de identificadores de 40 caracteres | Identificadores completos interpretados según algoritmo y repositorio |
| Lectura de `.git/refs/heads` | Consultas mediante show-ref y for-each-ref |
| Detección de formato por archivos internos | Consultas de formato soportadas por la versión instalada |
| Comandos con revisión y opciones mezclados | Argumentos separados, revisión validada y códigos de salida comprobados |
| Pruebas únicamente sobre un clon tradicional | Matriz de formatos y versión de cliente controlados |

En un script de Bash, invocar Git en subprocesos suele resultar suficiente y reduce el conocimiento que debe mantener el proyecto sobre el almacenamiento. En una aplicación que realiza miles de consultas, lanzar un proceso por cada referencia puede ser costoso. Se puede enumerar las referencias en una sola operación o utilizar interfaces por lotes cuando se consulten objetos.

Otra alternativa es una biblioteca Git integrada. Puede ofrecer consultas rápidas y estructuras tipadas, pero el equipo debe verificar que la versión concreta de esa biblioteca admita los dos formatos de referencias y el algoritmo de objeto elegido. La compatibilidad del ejecutable Git no implica automáticamente la de todas las bibliotecas, editores o servicios que interactúan con él.

Una prueba local no resuelve tampoco el intercambio de repositorios de diferentes algoritmos. No conviene convertir un repositorio existente ni publicar otro con un formato nuevo sin comprobar las capacidades del servidor, los clientes de CI, las políticas de firma, el manejo de webhooks y la forma en que las integraciones reciben los identificadores. Si es necesario validar un servicio remoto, utiliza un proyecto de pruebas autorizado y aislado de los datos de producción.

La versión 2.98 incluye cambios útiles de rendimiento y comportamiento independientes de esta transición. Por ejemplo, sus nuevas opciones de comprobación de conectividad interesan a servidores Git propios que procesan repositorios grandes. No deberían activarse para intentar resolver la incompatibilidad de un parser de identificadores: son problemas distintos.

Antes de incorporar una versión nueva al pipeline, registra la versión real de Git que ejecutará cada agente, ejecuta una matriz reproducible de formatos y compara las salidas que consume tu aplicación. Una actualización satisfactoria del cliente no demuestra por sí sola que el generador de URLs, la base de datos de artefactos y los procesos que relacionan un despliegue con un commit conserven sus garantías.

Git 2.98 ofrece una advertencia útil: los conceptos que permanecen son el objeto, su identidad dentro de un repositorio y la referencia lógica. Cuanto menos dependa un programa de cómo esas piezas se representan físicamente, más preparado estará para los cambios anunciados de Git 3.0.
