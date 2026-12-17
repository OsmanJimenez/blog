Si un commit desapareció después de un `git reset`, no necesitas devolver la rama al lugar anterior para rescatarlo. Busca el estado previo en el reflog de la copia donde ocurrió el cambio, inspecciona el commit y ponle un nombre con `git branch rescate/mi-cambio HASH`. Esa operación deja en su sitio tanto la rama actual como los archivos abiertos. Después puedes decidir si integras todo o solo un cambio.

La diferencia entre rescatar e integrar es importante. Al rescatar, proteges un objeto que ya existe. Al integrar, cambias la historia visible de alguna rama o aplicas un parche sobre otro estado. Si mezclas ambas decisiones en un segundo reset, es fácil perder de vista los cambios que se hicieron después del accidente. El objetivo inicial no es restaurar toda la sesión, sino volver a tener una referencia comprobable al commit.

## El commit ya no aparece: qué cambió y qué no

Imagina una rama `tema` con un commit de base y otro que añade un informe. Antes del reset, la rama apunta al informe y Git llega al commit de base siguiendo su enlace al padre. Después de mover la rama al commit de base, ese enlace ya no sirve para recorrer la historia en sentido contrario. El padre no guarda una lista de sus hijos. Por eso `git log` desde la punta actual deja de mostrar el informe, incluso si el objeto del commit sigue físicamente en el repositorio.

`git log` y `git reflog` responden preguntas distintas. El primero recorre los padres de una referencia: ¿cómo llegamos a este estado según la historia de commits? El segundo registra cambios locales de referencias: ¿a qué estado apuntó esta referencia antes? El reflog de `HEAD` también registra, entre otras acciones, cambios de rama. Esto hace que sea un buen primer lugar de búsqueda si la persona no recuerda desde qué rama ejecutó el reset. No es un respaldo externo ni una lista de todos los archivos editados.

No interpretes la primera fila cuyo texto dice `reset` como el commit perdido. Esa fila normalmente muestra el destino al que se movió la referencia, no su punta anterior. En un caso sencillo el commit buscado está en la fila inmediatamente anterior en el tiempo, que aparece más abajo porque se listan de más reciente a más antiguo. Si hubo más acciones o cambios de rama, la distancia cambia. Guarda el identificador exacto, no una posición como `HEAD@{1}`, que puede pasar a referirse a otro estado después de nuevas operaciones.

## Primero protege lo que todavía tienes a mano

Si acabas de notar la pérdida en un repositorio real, detén los cambios de rama y no hagas una limpieza. Empieza con lecturas y verifica en qué copia estás:

~~~bash
git rev-parse --show-toplevel
git status --short --branch
git branch --show-current
git reflog show --date=iso HEAD
git reflog show --date=iso refs/heads/tema
~~~

Cambia `tema` por el nombre real. Si `git branch --show-current` no imprime nada, puede que estés en un `HEAD` separado: revisa igualmente el reflog de `HEAD` y no des por hecho que se movió una rama existente. Si el comando sobre `refs/heads/tema` falla, no significa por sí solo que el commit no exista; la referencia puede tener otro nombre o haber sido eliminada. La propia salida del reflog es una pista, no un diagnóstico completo.

Haz estas comprobaciones en la misma copia donde trabajaste. Un clon nuevo no hereda el reflog local del original. Si usas varios worktrees, identifica el worktree donde ocurrió la acción para buscar en su historial de `HEAD`; las ramas compartidas son otra pista. Un directorio con el mismo nombre en otra máquina no equivale al repositorio local que registró el cambio. Si hubo un reset por un intento de corregir una combinación o un rebase, identifica ese contexto antes de dar ningún paso que modifique archivos.

Si hay cambios sin confirmar que siguen presentes, protégelos por separado. Una copia de esos archivos fuera del repositorio, incluyendo los no rastreados que sean importantes, no altera el índice. Conviene conservarlos antes de cualquier integración o traslado. No supongas que un `git diff` sin opciones los captura todos: no representa por sí solo los cambios ya preparados ni los archivos que Git todavía no rastrea. Y si tu procedimiento de recuperación incluye una copia del repositorio completo, comprueba que contiene los metadatos y objetos pertinentes, no solo la carpeta de trabajo visible.

## Confirma el candidato antes de ponerle nombre

Lee primero un resumen y luego el cambio que importa. En los comandos, reemplaza `HASH` por el identificador del reflog:

~~~bash
git show --no-patch --format=fuller HASH
git show --stat HASH
git show HASH -- informe.txt
~~~

No te quedes con un mensaje como «ajustes finales»: en una sesión con varios intentos puede repetirse. Contrasta fecha, autor, nombres de archivo y contenido. El parche de `git show` representa los cambios del commit, mientras que `git show HASH:informe.txt` muestra el contenido del archivo en esa instantánea si la ruta existía. Si buscabas dos cambios relacionados, comprueba ambos y averigua si son ancestros uno del otro. Rescatar la punta correcta preserva los padres alcanzables; rescatar una punta anterior no conserva por sí sola la que venía después.

Una vez identificado el commit:

~~~bash
git branch rescate/informe HASH
git rev-parse --verify rescate/informe
git show --no-patch --format='%h %s' rescate/informe
git status --short --branch
~~~

No uses opciones de fuerza para reutilizar el nombre si ya existe. Elige uno diferente y verifica qué referencias quedaron. `git branch` sin cambiar de rama solo crea una referencia local, no hace un checkout de ese estado ni publica nada. La salida de `status` debe seguir describiendo tu rama y tu árbol activos. Mantén el nombre de rescate mientras decides qué integrar: el commit ya tiene una referencia ordinaria y no depende solo de que su entrada permanezca en el reflog.

## Ensayo en un repositorio descartable

El bloque siguiente está hecho para Bash. Crea un directorio temporal, configura una identidad solo para esa copia y para si cualquiera de los pasos falla. El reset que simula el accidente se ejecuta únicamente dentro de ese repositorio nuevo y sobre un archivo inventado. No lo traslades a una copia de trabajo real.

~~~bash
(
  set -eu
  laboratorio=$(mktemp -d)
  cd "$laboratorio"
  git init -q -b tema
  git config user.name 'Laboratorio Git'
  git config user.email 'lab@example.invalid'
  printf 'Base\n' > notas.txt
  git add notas.txt
  git commit -qm 'Base'
  printf 'Informe listo\n' > informe.txt
  git add informe.txt
  git commit -qm 'Añadir informe'

  # Simula el accidente solo dentro del laboratorio.
  git reset --hard HEAD^
  git reflog show -n 3 HEAD

  # En esta secuencia controlada, la segunda fila es el informe.
  candidato=$(git rev-parse 'HEAD@{1}')
  test "$(git show "$candidato:informe.txt")" = 'Informe listo'
  rama_actual=$(git symbolic-ref HEAD)
  punta_actual=$(git rev-parse HEAD)
  git branch rescate/informe "$candidato"

  test "$(git symbolic-ref HEAD)" = "$rama_actual"
  test "$(git rev-parse HEAD)" = "$punta_actual"
  test ! -e informe.txt
  test "$(git rev-parse rescate/informe)" = "$candidato"
  git log --oneline HEAD..rescate/informe
  printf 'Laboratorio: %s\n' "$laboratorio"
)
~~~

El laboratorio pasó en Git 2.56.1, en un repositorio desechable. El reflog mostró el reset seguido del commit «Añadir informe»; la rama de rescate conservó ese commit sin cambiar HEAD ni restaurar el archivo fuera de ella. Las aserciones comprueban propiedades distintas. La primera comprueba que el candidato realmente contiene el informe. Las siguientes comprueban que ni la rama activa ni su punta se movieron y que el archivo no reapareció inesperadamente en el directorio. La última confirma que la rama nueva apunta al objeto esperado. El rango final debe listar el commit del informe porque existe en rescate, pero no es alcanzable desde la punta actual. Los hashes no son parte del resultado esperado: dependen del momento y de la configuración del repositorio. En una recuperación real no automatices la selección de la segunda fila; ese atajo solo vale después de la secuencia controlada que acabamos de construir.

## Integra solo después de entender las dos historias

Antes de integrar, puedes inspeccionar el alcance en ambas direcciones:

~~~bash
git log --oneline HEAD..rescate/informe
git log --oneline rescate/informe..HEAD
git diff --stat HEAD rescate/informe
~~~

La primera lista los commits exclusivos del rescate. La segunda lista los que están en tu rama actual, pero no en el rescate. El último comando compara las dos instantáneas, no necesariamente el parche que Git aplicará al integrar. Un listado vacío en la segunda dirección sugiere que tu estado actual está contenido en el rescatado; la comprobación más directa para ese caso es `git merge-base --is-ancestor HEAD rescate/informe`. Si ambos lados aportan commits, no des por hecho que todos pertenecen al mismo cambio.

Si la rama actual es ancestro y quieres todos los cambios, un avance rápido con `git merge --ff-only rescate/informe` puede ser suficiente: conserva los identificadores de los commits recuperados y rechaza la operación si necesita crear un merge por divergencia. Si la rama activa también contiene trabajo nuevo y solo necesitas un commit, prepara una rama de integración desde la base correcta y usa `git cherry-pick HASH` tras revisar sus dependencias. En ese caso estás aplicando un parche y Git puede crear otro identificador. Que el comando termine no garantiza que la funcionalidad esté completa; ejecuta las pruebas que correspondan al cambio y compara los archivos con el objetivo original.

También es válido dejar el rescate en su propia rama. Si el cambio ya se había publicado, busca antes su referencia en el remoto, en una rama de revisión o en una copia de un compañero. No uses una actualización forzada del remoto como método de rescate: puede reemplazar trabajo compartido que no estaba en tu copia. Si lo que quieres es deshacer un commit público, normalmente eso es un caso distinto para `git revert`, que deja constancia del cambio inverso sin reemplazar la historia publicada. Recuperar un objeto local no autoriza por sí mismo a cambiar una rama compartida.

## Qué hacer si el reflog no basta

El reset puede haber afectado un archivo que nunca estuvo en un commit. No confundas ese caso con la recuperación anterior. El reflog no preserva versiones de archivos que solo existían en el editor. Si el archivo se había preparado con `git add`, puede existir un objeto blob mientras no se haya podado, pero eso no garantiza que puedas reconstruir la ruta, el estado original del índice ni las ediciones posteriores. Revisa el historial local del editor y las copias de respaldo. No hagas una limpieza para «volver a empezar» antes de buscar.

`ORIG_HEAD` puede ayudar a identificar la punta anterior guardada por un reset, pero otras operaciones pueden sobrescribirla. Usa `git show ORIG_HEAD` como pista si existe y vuelve a confirmar contenido. Si la referencia fue borrada y no aparece en los reflogs disponibles, consulta también otras ramas y copias que puedan conservarla. En última instancia, `git fsck --no-reflogs --unreachable` permite buscar objetos que aún existen sin ser alcanzables por las referencias ordinarias. Esa salida puede ser grande y no indica cuál de los commits es tuyo. Inspecciona los candidatos antes de ponerles nombre. No ejecutes acciones de poda mientras estas pistas puedan importar.

La configuración puede expirar entradas del reflog; los valores predeterminados documentados distinguen 90 días para entradas en general y 30 días para entradas que no son alcanzables desde la punta actual. Estos valores se pueden cambiar y no son una garantía de recuperación de objetos durante ese plazo. Crear la rama pronto reduce la dependencia de la retención. El orden útil es: mirar sin modificar, comprobar el contenido, crear una referencia y solo entonces decidir qué incorporar.

## Fuentes

- [Git: git-reflog](https://git-scm.com/docs/git-reflog)
- [Git: git-reset](https://git-scm.com/docs/git-reset)
- [Git: git-branch](https://git-scm.com/docs/git-branch)
- [Git: git-merge](https://git-scm.com/docs/git-merge)
- [Git: git-cherry-pick](https://git-scm.com/docs/git-cherry-pick)
- [Pro Git: Mantenimiento y recuperación de datos](https://git-scm.com/book/es/v2/Los-entresijos-internos-de-Git-Mantenimiento-y-recuperaci%C3%B3n-de-datos)
