Si agregaste `*.log` a `.gitignore` y Git todavía muestra cambios en `debug.log`, primero comprueba si el archivo ya está en el índice: `git ls-files --error-unmatch -- debug.log`. Si lo está, una regla puede coincidir perfectamente sin retirarlo del seguimiento. La pregunta «¿qué patrón coincide?» y la pregunta «¿Git sigue esta ruta?» tienen respuestas independientes.

El caso opuesto también confunde: una excepción con `!` puede aparecer en `git check-ignore -v` y significar que el archivo **no** se ignora. Para resolver ambas ambigüedades, separa estado, regla y cambio. En un repositorio temporal con Git 2.56.1 comprobamos un log seguido, un log nuevo, una excepción dentro de un directorio excluido y la retirada de una sola ruta del índice sin borrar su copia local. No se utilizó un remoto ni se cambió el historial.

## Diagnóstico: índice primero, patrón después

Haz estas consultas antes de modificar nada, desde la raíz del repositorio y sustituyendo el nombre por la ruta exacta:

```bash
git status --short --ignored --untracked-files=all -- debug.log
git ls-files --error-unmatch -- debug.log
git check-ignore -v -- debug.log
git check-ignore -v --no-index -- debug.log
```

La primera muestra lo que está pasando en el árbol de trabajo; ` M` significa que se modificó una ruta seguida sin preparar esa modificación. `??` señala una ruta sin seguimiento que no se excluye y `!!` una ruta ignorada. El prefijo de dos columnas importa: en el laboratorio, al final aparece `D ` porque la retirada ya está en el índice. No intentes deducir el estado solo de si el nombre sale en una lista.

La segunda consulta pregunta por el índice y es útil aun cuando el archivo no tenga cambios y no aparezca en `status`. Si `ls-files` imprime la ruta, hay una entrada. Una ruta presente solo en el disco no produce una coincidencia. El separador `--` indica el fin de las opciones, y no cambia el estado. Si el nombre contiene espacios, pásalo entre comillas para que el shell no lo divida. Trabaja con un archivo comprobado antes de aplicar el diagnóstico a una carpeta o a todo el repositorio.

Por defecto, `check-ignore` no presenta las rutas seguidas. Si omites `--no-index` y no ves nada, eso es compatible con que la regla sea correcta y la ruta ya esté seguida. Con `--no-index` puedes preguntar qué regla se aplicaría sin consultar ese estado. La opción **no modifica** el índice. Cuando `-v` muestra `.gitignore:1:*.log`, tienes el archivo de origen, la línea y el patrón que debes investigar. En un proyecto real también puede señalar una regla global o una exclusión que no vive en el repositorio. Corrige el archivo apropiado, no el primer `.gitignore` que encuentres.

## Reproduce la diferencia sin tocar el proyecto

El siguiente ejemplo crea una carpeta temporal nueva, deja fuera la configuración global y del sistema y usa datos inventados. Ejecútalo como un script de Bash, no lo pegues por partes en un repositorio existente. Las opciones de identidad afectan solo al commit de prueba. No hay llamadas a un servidor.

```bash
set -euo pipefail
source_root=$(mktemp -d)
trap 'rm -rf -- "$source_root"' EXIT
cd "$source_root"
export HOME="$source_root" XDG_CONFIG_HOME="$source_root/xdg"
export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null
git -c init.defaultBranch=main init -q
git --version
mkdir -p generated
printf 'before\n' > debug.log
git add -- debug.log
git -c user.name=Fixture -c user.email=fixture@example.invalid commit -qm baseline
printf '*.log\ngenerated/\n!generated/keep.txt\n' > .gitignore
printf 'after\n' >> debug.log
printf 'temp\n' > scratch.log
printf 'keep\n' > generated/keep.txt
printf 'build\n' > generated/runtime.txt
expect() {
  local exp=$1 out rc=0
  shift
  out=$("$@" 2>&1) || rc=$?
  printf 'exit=%s %s\n' "$rc" "$out"
  test "$rc" = "$exp"
}
expect 0 git ls-files --error-unmatch -- debug.log
expect 1 git check-ignore -v -- debug.log
expect 0 git check-ignore -v --no-index -- debug.log
expect 0 git check-ignore -v -- scratch.log
expect 0 git check-ignore -v -- generated/keep.txt
git status --short --ignored --untracked-files=all
printf '*.log\ngenerated/*\n!generated/keep.txt\n' > .gitignore
expect 0 git check-ignore -v -- generated/keep.txt
git status --short --ignored --untracked-files=all
git rm -n --cached -- debug.log
git rm --cached -- debug.log
test -f debug.log
expect 1 git check-ignore -q -- generated/keep.txt
expect 0 git check-ignore -v -- debug.log
git diff --cached --name-status
git status --short --ignored --untracked-files=all
```

El ayudante `expect` imprime la salida y verifica el código de cada consulta. En la ejecución, antes de retirar el log, `ls-files` encontró `debug.log`, `check-ignore -v` no informó de él y `check-ignore -v --no-index` encontró `*.log` en la primera línea. `scratch.log`, que nunca se añadió, coincidió directamente con esa misma regla. Así se comprueba la diferencia usando la misma regla y la misma extensión, sin introducir dos configuraciones distintas que puedan contaminar la comparación.

| Ruta o operación | Qué se observó |
| --- | --- |
| `debug.log` inicial | Modificado y seguido; la regla se ve solo con `--no-index` |
| `scratch.log` | Ignorado sin necesitar `--no-index` |
| `generated/keep.txt` con `generated/` | Ignorado; la consulta apunta a la regla del directorio |
| `generated/keep.txt` con `generated/*` y excepción | Sin seguimiento, pero no ignorado; la consulta detallada muestra la excepción |
| `debug.log` después de `rm --cached` | Sigue en disco; borrado preparado en el índice, copia local ignorada |

No se cronometraron los comandos. La prueba documenta semántica, no el rendimiento de una exclusión sobre miles de archivos. Para que la salida sea reproducible, usa los mismos nombres del ejemplo y no introduzcas un `.gitignore` anidado en la carpeta temporal.

## Una excepción no reabre un directorio que Git descartó

Compara estas dos configuraciones. En la primera, el patrón de la carpeta impide que la excepción a un archivo dentro de ella surta efecto:

```gitignore
generated/
!generated/keep.txt
```

Git puede dejar de recorrer un directorio excluido. El patrón posterior no obliga a entrar solo para salvar ese archivo. Si la intención es ignorar los hijos y permitir una excepción concreta, no excluyas el propio directorio:

```gitignore
generated/*
!generated/keep.txt
```

En el laboratorio, `generated/runtime.txt` siguió ignorado y `generated/keep.txt` pasó a mostrarse como `??`. Eso no lo agregó automáticamente. Si un proyecto necesita versionar el archivo de excepción, todavía hay que revisar su contenido y añadirlo explícitamente. En una jerarquía más profunda, comprueba los ancestros: permitir un descendiente no ayuda si un directorio intermedio sigue excluido. Revisar desde la raíz hacia la hoja suele aclarar el patrón que resta por cambiar.

Hay un detalle que importa para las pruebas. En la ejecución, `git check-ignore -v -- generated/keep.txt` emitió `.gitignore:3:!generated/keep.txt` y salió con código 0: en modo detallado informó la coincidencia con un patrón negativo. En el mismo estado, con una sola ruta, `git check-ignore -q -- generated/keep.txt` salió con código 1, y `status` confirmó que no era ignorado. Por eso una aserción que solo comprueba «`-v` imprimió algo» puede dar el resultado contrario al deseado. Usa `-v` para explicar una regla y `-q` con una única ruta no seguida para una pregunta de sí o no; decídelo aparte de si el archivo está en el índice.

## Si el equipo decide dejar de seguir el archivo

Una vez confirmado el caso, revisa qué función cumple la ruta. Un log generado puede no necesitar versionado. Una plantilla de configuración que todos requieren sí puede necesitarlo, aunque su nombre se parezca al de una copia local. Para ese caso deja la plantilla bajo seguimiento, da un nombre diferente al archivo local e ignora solo este último. Mantienes un arranque reproducible sin esconder cambios deliberados en el archivo que el proyecto distribuye.

Si la decisión es quitar del índice una ruta generada, prueba primero `git rm -n --cached -- ruta`. La simulación permite verificar la ruta sin aplicar el cambio. Luego `git rm --cached -- ruta` retira la entrada pero conserva la copia del directorio de trabajo en el equipo que ejecuta el comando. Revisa `git diff --cached --name-status`, confirma que la copia local sigue ahí y comprueba la regla de exclusión. Si Git se niega porque el contenido preparado no coincide con el del disco ni con el del commit, detente y revisa esos cambios: forzar la retirada no resuelve una discrepancia que todavía no entiendes.

Esto prepara un **borrado para el siguiente commit**. No prometas a otros colaboradores que conservarán su copia al actualizar una rama que ya contiene ese borrado; si el archivo deja de existir en el árbol del commit, el equipo necesita una ruta clara para regenerarlo o copiar una plantilla. Tampoco limpia commits anteriores. Si el archivo contenía datos que no debieron publicarse, dejar de seguirlo no revierte una exposición previa: trata eso por separado y no añadas ejemplos reales a la discusión. En el laboratorio, solo se retiró un log sintético sin remoto.

Evita convertir la corrección en un reinicio del índice completo. Una operación sobre todo el árbol puede preparar cambios ajenos, perder la selección de trozos preparados o ocultar archivos que deberían seguir versionados. Para un solo archivo, el alcance debe aparecer en el resultado: una retirada concreta y, si así se decidió, una modificación de la regla de exclusión. Si estás trabajando en un cambio más amplio, el [laboratorio de git rerere](/posts/git-rerere-reutilizar-conflictos/) separa también copia de trabajo e índice, aunque allí la decisión es reutilizar una resolución de conflicto sin prepararla.

## Regla compartida o preferencia local

Si todas las personas y la automatización generan la misma ruta que no debe commitearse, una regla compartida en `.gitignore` deja la decisión al lado del código. Si solo tu entorno genera un archivo que otros no producen, `.git/info/exclude` permite una regla de ese clon sin modificar el repositorio. Una preferencia común a todos tus clones puede caber en el archivo global de exclusiones; a cambio, otros equipos no la recibirán. Estas opciones afectan a archivos **no seguidos**, no constituyen un método alternativo para ignorar modificaciones de un archivo versionado.

Antes de compartir el cambio, prueba tres rutas: una que debe seguir excluida, otra que debe estar visible por una excepción y, si corresponde, una plantilla que aún debe aparecer en el índice. Mira qué regla gana y confirma el estado real con `status`. Si solo compruebas que el nombre del log dejó de salir en el estado normal, resulta fácil pasar por alto que también desapareció una entrada necesaria o que el borrado quedó preparado sin querer. El diagnóstico termina cuando sabes qué patrón aplica y qué entrada cambió, no cuando simplemente ves menos líneas.

## Cuando el editor y la terminal parecen contradecirse

Si el editor aún muestra una ruta y la consola no, antes de atribuirlo a la caché comprueba que ambos estén en el mismo repositorio. `git rev-parse --show-toplevel` muestra la raíz que está usando la terminal. En una carpeta abierta con varios proyectos, cada repositorio puede tener su propio índice y reglas. Repite la consulta desde esa raíz y anota la ruta que reportó `check-ignore -v`. Si señala un archivo fuera del proyecto, una explicación plausible es la configuración local de exclusiones; no cambies la regla compartida hasta verificarlo.

También distingue la coincidencia exacta de que una ruta esté oculta en una vista resumida. Un estado que agrupa directorios sin seguimiento puede mostrar solo el nombre de una carpeta. `--untracked-files=all` pide enumerar las rutas para este diagnóstico; úsalo con una ruta concreta si el árbol es grande. Añadir `--ignored` ayuda a ver los archivos que normalmente quedan fuera de la salida. No es necesario guardar esas opciones globalmente para solucionar un caso aislado.

Cuando el patrón es correcto pero la ruta no debe retirarse, el resultado del diagnóstico puede ser no cambiar nada. Si los cambios locales en una plantilla molestan, una plantilla inmutable y una copia local explícita resuelven el problema de diseño sin ocultarlo en Git. Propón ese ajuste como una decisión del proyecto y prueba que un clon nuevo puede arrancar con instrucciones claras antes de reemplazar el archivo compartido.

## Fuentes y referencias

- [Git: sintaxis y precedencia de gitignore](https://git-scm.com/docs/gitignore)
- [Git: git check-ignore y --no-index](https://git-scm.com/docs/git-check-ignore)
- [Git: consulta del índice con git ls-files](https://git-scm.com/docs/git-ls-files)
- [Git: git rm --cached y simulación](https://git-scm.com/docs/git-rm)
