Estás a mitad de un cambio de catálogo, tienes archivos modificados y llega una corrección urgente. **`git worktree` abre otra rama en un directorio distinto del mismo repositorio**, con sus propios archivos y su propio índice. Puedes hacer la corrección sin esconder el borrador en un stash, sin guardar un commit a medias y sin clonar todo de nuevo. Lo que comparte son los objetos y las referencias del repositorio, no los cambios sin confirmar.

Probamos ese flujo con Git 2.56.1: el segundo directorio empezó con el archivo de la rama estable, la corrección quedó confirmada en su propia rama y el borrador original no se movió. También verificamos que Git rechazó retirar el directorio cuando aún tenía una modificación sin confirmar. El ejemplo no contacta un remoto ni publica cambios. En un repositorio real, la revisión y el despliegue siguen su proceso normal.

## Confirma desde qué commit debe salir la corrección

La decisión más costosa no es el nombre del directorio, sino la base. Si creas la rama nueva desde tu `HEAD` actual, puedes arrastrar commits de la funcionalidad aunque no arrastres los archivos sin confirmar. Si la corrección va para `main`, y en tu proyecto el remoto de referencia se llama `origin`, actualiza primero las referencias y parte explícitamente de `origin/main`. Si producción sigue otra rama, usa aquella que corresponda. No tomes un tag como base sin saber si es la versión que debe recibir el cambio.

~~~bash
git status --short --branch
git fetch origin
git log -1 --oneline origin/main
git worktree add -b fix/entrega ../entrega-urgente origin/main
git -C ../entrega-urgente status --short --branch
git worktree list
~~~

La primera salida debería seguir mostrando tus cambios de la funcionalidad. La segunda debe indicar el nombre de la rama urgente y un árbol limpio justo después de crearla. Si el directorio de destino ya contiene algo, no lo reutilices a ciegas. Elige un nombre distinto o identifica primero qué trabajo hay allí. Usar un directorio hermano evita que las búsquedas del editor o las herramientas del repositorio principal recorran accidentalmente la copia adicional.

`git -C` es útil cuando quieres seguir leyendo o probando desde tu directorio habitual. Para un trabajo largo, abre el directorio nuevo en otra ventana y comprueba que su terminal también se inició allí. Si vas a ejecutar scripts desde un IDE, no basta con que el editor muestre un archivo del worktree: una terminal reutilizada puede conservar el directorio de la rama anterior.

## Reproduce el aislamiento localmente

Usa un directorio temporal si todavía no quieres probarlo en tu repositorio. El ejemplo distingue un cambio **no confirmado** de un commit real de corrección. Esa distinción es la evidencia de que dos árboles de trabajo no pisan el contenido del otro.

~~~bash
root=$(mktemp -d)
git init -b main "$root/taller"
cd "$root/taller"
git config user.name "Equipo de prueba"
git config user.email "prueba@example.invalid"
printf 'estable\n' > entrega.txt
git add entrega.txt
git commit -m base

git switch -c feature/catalogo
printf 'borrador\n' > entrega.txt

git worktree add -b fix/entrega ../entrega-urgente main
test "$(cat ../entrega-urgente/entrega.txt)" = estable
test "$(cat entrega.txt)" = borrador

printf 'corregido\n' > ../entrega-urgente/entrega.txt
git -C ../entrega-urgente diff
git -C ../entrega-urgente commit -am correccion

test "$(git show fix/entrega:entrega.txt)" = corregido
test "$(cat entrega.txt)" = borrador
git worktree remove ../entrega-urgente
git worktree list
~~~

La corrección sigue existiendo en `fix/entrega` después de retirar el directorio. Remover el worktree no borra la rama. Puedes comprobarlo con `git log -1 fix/entrega`, o abrirla nuevamente en otro directorio si necesitas una segunda revisión. En la prueba también intentamos remover el worktree **antes** del commit: Git lo rechazó por contener cambios. No conviertas `--force` en el flujo normal. Revisa `git status`, conserva lo que necesites y no borres la evidencia de un cambio no confirmado.

Hay dos variantes útiles. Si la rama de revisión ya existe y no está abierta en otro worktree, usa `git worktree add ../revision fix/entrega` sin `-b`. Si solo vas a probar un commit y no quieres crear una rama, usa `git worktree add --detach ../revision <sha>`. En detached HEAD, crea una rama antes de conservar un commit que quieras volver a encontrar fácilmente. La elección depende de si el directorio es un banco de pruebas o contiene trabajo que va a perdurar.

## Qué no queda aislado por arte de Git

Git mantiene un índice y un HEAD para cada árbol de trabajo, pero ramas, objetos, remotos y buena parte de la configuración son compartidos. No confundas «seguir en otra rama» con «tener otro repositorio». Si un compañero o proceso actualiza una referencia compartida, ambos árboles la ven. Por eso tampoco debes invocar `git config` para cambiar datos globales pensando que solo afectarán esa carpeta. Si el caso requiere configuración específica por árbol, consulta la documentación de worktree config y qué comandos afectan al repositorio entero antes de activarla.

En el otro sentido, el sistema de archivos local **sí** está separado. El `node_modules`, los archivos ignorados, los certificados de desarrollo y el `.env` que no estén versionados no aparecen por arte de magia en el directorio nuevo. Instala dependencias desde el lockfile de la rama, usa el gestor de secretos o configuración local estándar del equipo y verifica el entorno que arranca el servicio. No copies a ciegas un archivo de producción. Tampoco supongas que dos servidores podrán escuchar en el mismo puerto o que sus pruebas no se conectarán a la misma base de datos. El worktree separa checkouts, no procesos, red, credenciales ni bases de datos.

Este límite importa si planeas delegar dos cambios simultáneos a asistentes. Puedes asignar un directorio y una rama a cada trabajo, pero sus pruebas deben tener puertos, servicios de prueba y rutas temporales propios. Si ambos editan archivos muy relacionados, los conflictos aparecerán al integrar los commits, no durante la escritura. Revisa cada diff contra su base antes de integrarlo y recién entonces decide si el aislamiento aceleró el trabajo. Para localizar cuál de varios commits introdujo un problema, consulta la [guía de git bisect run](/posts/git-bisect-run-regresion/): son tareas distintas.

## Revisa qué estás a punto de enviar

Antes de abrir una revisión desde el directorio nuevo, ejecuta allí `git status --short --branch` y `git diff origin/main...HEAD`. El primer comando detecta archivos todavía sueltos, y el segundo muestra los cambios de la rama desde su ancestro común con `origin/main`. Si esperabas una corrección de un archivo y aparecen varios commits de la funcionalidad, vuelve a revisar la base: el aislamiento de carpetas no corrige una genealogía equivocada. No publiques automáticamente para probar si la rama salió bien.

Si el remoto de referencia no es `origin`, adapta el comando, no el flujo. Si ya había una rama local que correspondía a un trabajo previo, abrirla en un worktree **no** la vuelve a sincronizar automáticamente con el remoto. Revisa sus commits y upstream primero. Dos nombres similares como `fix/entrega` y `fix/entrega-urgente` hacen fácil accionar sobre la equivocada; pon un nombre que identifique el trabajo y verifica la rama desde el propio directorio cuando ejecutes un comando que cambie el repositorio.

Las revisiones también dejan residuos útiles. Si el worktree limpio ya no se necesita, quita el directorio con `git worktree remove`; conserva la rama mientras la revisión siga abierta. Si un proceso externo movió o eliminó la carpeta, mira `git worktree list` y la documentación de `repair` o `prune` antes de actuar: son operaciones para arreglar metadatos, no para rescatar archivos nunca confirmados. En discos extraíbles o montajes que desaparecen temporalmente, considera bloquear el worktree con una razón visible; no purgues una entrada solo porque el directorio no responde en ese momento.

## Cuándo preferir stash o un clon

Para una interrupción de un minuto, sin servidores corriendo y con cambios simples, un stash puede ser suficiente. Tiene la desventaja de ocultar temporalmente lo que tenías a la vista, y debes decidir qué hacer con archivos nuevos, ignorados o ya preparados para commit. Para revisar una rama varias horas mientras otro proceso depende de la anterior, el worktree deja el estado a la vista y evita cambiar los archivos bajo el proceso. Un clon independiente tiene más sentido si también necesitas referencias o configuración separadas; cuesta más espacio y no convierte por sí solo la ejecución en un sandbox.

Antes de cerrar el incidente, vuelve a comprobar el nombre de la rama urgente, pasa sus pruebas y confirma que el directorio principal conserva su diff original. Retira el worktree solo cuando ya no se use y esté limpio. Si Git informa que la rama ya está activa en otro directorio, localízalo con `git worktree list --porcelain` en vez de forzar un segundo checkout. El resultado correcto no es solo «tengo dos carpetas»: es «puedo demostrar qué cambios pertenecen a cada rama y puedo regresar a mi borrador intacto».
