Encontrar cuándo se rompió una función no requiere recorrer cien diffs. Requiere un commit que conserve el comportamiento anterior, otro donde se pueda reproducir el fallo y una prueba que sepa distinguirlos. Con esos tres datos, `git bisect run` elige revisiones intermedias, ejecuta la prueba y va acotando el historial. El trabajo más delicado no es ejecutar Git: es evitar que un fallo del entorno se convierta en una acusación falsa contra un commit.

El caso de esta guía es un exportador de cuotas ficticio. Un dato de cero se imprimía como `0`; después de un cambio empezó a salir en blanco. El síntoma no depende de una captura, una llamada remota ni una interpretación visual. La salida esperada cabe en dos caracteres, incluido el salto de línea. Esa precisión es el motivo por el que conviene automatizar la búsqueda en vez de ir arrancando manualmente cada versión.

## Primero define qué significa bueno

Busca un caso mínimo en el que la diferencia cambie una decisión del usuario. Si la aplicación permite exportar tanto una cuota explícita de cero como una cuota desconocida, esas son dos entradas distintas y deberían poder distinguirse en el CSV. En este ejemplo, el contrato que evaluamos es más estrecho: exportar la cifra cero debe producir la línea `0`. Que el fichero se genere o que la pantalla no muestre errores no alcanza para demostrarlo.

Antes de iniciar la bisección, corre la misma prueba en los dos extremos. Para el lado bueno, elige un commit o etiqueta que realmente puedas ejecutar, no una versión que alguien recuerde como estable. Para el lado malo, conserva el SHA en el que reprodujiste el fallo. Si la prueba se salta en uno de los extremos, corrige el arnés o mueve el límite: el algoritmo no puede deducir por ti una frontera que todavía no está definida.

No sustituyas el síntoma por una coincidencia textual en el historial. Buscar con `git log -S` puede ayudar cuando ya sabes qué expresión cambió, pero el comportamiento puede depender de un valor por defecto en otro archivo o de una actualización de dependencias. La bisección trabaja con una propiedad del programa. La búsqueda textual trabaja con una característica de los cambios. Ambas sirven, pero para preguntas distintas.

## Trabaja fuera del checkout que estás editando

Un directorio de trabajo independiente evita que el experimento altere cambios no guardados. Desde la raíz del repositorio, guarda los dos identificadores exactos y crea un checkout auxiliar. Elige una ruta nueva; no reutilices un directorio de otra persona ni añadas el arnés al historial que vas a examinar.

```sh
GOOD='sha-bueno'
BAD='sha-malo'
git worktree add --detach ../rama-diagnostico "$BAD"
cd ../rama-diagnostico
git bisect start "$BAD" "$GOOD"
git bisect run sh /ruta/absoluta/probar-exportador.sh
git bisect log
git bisect reset
```

En el comando real, sustituye los marcadores por hashes o referencias verificadas. Guarda `git bisect log` fuera del worktree antes de hacer el reset si lo quieres adjuntar a la investigación. Cuando ya no necesites nada de ese checkout auxiliar, vuelve al original y usa `git worktree remove ../rama-diagnostico`. Si Git señala archivos no rastreados nuevos, examínalos antes de borrar el directorio. Ese es un buen momento para conservar los resultados del experimento, no para forzar una limpieza.

La ventaja del worktree no es que sea otra copia totalmente independiente. Comparte objetos y referencias con tu repositorio, así que no lo uses para reescribir ramas en paralelo. La separación útil aquí es el directorio, el índice y la revisión activa de la prueba. Si el proyecto instala dependencias por revisión, no asumas que una carpeta compartida de dependencias respeta el lockfile de cada checkout.

## Tres respuestas de la prueba, no dos

Git interpreta `0` como bueno; los valores del 1 al 127, salvo 125, marcan malo; `125` pide saltar la revisión. Un estado fuera del rango esperado interrumpe la bisección. Esto importa porque muchos ejecutores de pruebas terminan con códigos no nulos tanto por un incumplimiento real como por una dependencia ausente. Dejar que el código salga sin traducir sería mezclar dos tipos de evidencia.

Este arnés asume un archivo `export.cjs` y un Node disponible. Un fallo de ejecución se clasifica como inconcluso. Solo marcamos malo cuando el programa terminó y la salida se apartó del contrato. En un caso real, un fallo de arranque puede ser precisamente lo que intentas localizar; entonces cambia el criterio, no la documentación de Git.

```sh title="probar-exportador.sh"
#!/bin/sh
set -u
command -v node >/dev/null 2>&1 || exit 128
test -f export.cjs || exit 125

tmp=$(mktemp -d) || exit 128
trap 'rm -r "$tmp"' 0
printf '0\n' >"$tmp/esperado"
if ! node export.cjs 0 >"$tmp/real"; then
  exit 125
fi
cmp -s "$tmp/esperado" "$tmp/real"
case "$?" in
  0) exit 0 ;;
  1) exit 1 ;;
  *) exit 128 ;;
esac
```

La comparación de archivos distingue bytes que se pierden al capturar la salida con sustitución de comandos, como los saltos de línea finales. Si lo importante fueran valores JSON y no el formato, normalizaría el JSON o compararía campos específicos. Tampoco usaría una comparación total de un CSV si la prueba solo busca un valor: otros cambios legítimos de cabecera podrían adelantar artificialmente la primera revisión mala.

El `125` no significa que la revisión esté libre del defecto. Solo evita que el experimento emita un veredicto para ella. Si un commit saltado queda pegado a la frontera real, Git puede devolver varias revisiones candidatas en vez de una. Un arreglo útil es agregar al arnés una forma reproducible de ejecutar esa familia de commits históricos: por ejemplo, seleccionar un runtime compatible con el lockfile de cada revisión y guardar qué versión de ejecutor usaste. Lo que no ayuda es forzar que un caso imposible de ejecutar quede como bueno.

## Monta un historial pequeño antes de probar el grande

En un repositorio de práctica, crea un único archivo `export.cjs` con este comportamiento:

```js
const cuota = Number(process.argv[2]);
console.log(cuota);
```

Haz un commit y guarda su hash como bueno. Agrega dos revisiones que solo modifiquen un README ficticio. Después cambia la salida a `console.log(cuota || '');` y guarda el hash de ese commit como la regresión esperada, no como el límite malo. Agrega otras dos revisiones inocuas y usa la última como límite malo. Guarda el arnés fuera de ese historial y realiza la búsqueda. El límite malo deliberadamente no es la introducción del defecto.

En el repositorio desechable del laboratorio, Git 2.56.1 y Node 24.24.0 localizaron la revisión que introdujo `cuota || ''` después de ejecutar tres revisiones candidatas. Comparamos el SHA devuelto con el SHA que guardamos al introducir el fallo: coincidieron. Ese conteo corresponde exclusivamente al historial lineal de seis commits del ejemplo. El criterio no hace llamadas de red ni requiere dependencias del proyecto. El verdadero cambio es pequeño, pero su firma observable es representativa: `||` convierte un cero válido en una caída al valor alternativo. En un sistema real, la corrección podría ser elegir por ausencia con `??` en vez de por falsedad; confirmar eso exige revisar el contrato sobre `null`, `undefined` y los demás valores, no cambiar operadores de forma mecánica.

## Qué hacer cuando el historial no es tan limpio

Si una prueba pasa por caché, te arriesgas a estar midiendo el checkout anterior. Usa un directorio temporal para los resultados y un lockfile congelado cuando exista; evita peticiones a servicios cambiantes. Verifica en el propio proceso el SHA que se está probando y registra la versión del runtime. Si necesitas navegador, prefiere una comprobación de resultado o estado visible a una pausa con tiempo fijo. La guía de [comparación reproducible de agentes con Playwright](/posts/comparar-agentes-codigo-bug-frontend-playwright/) desarrolla ese criterio de observar una conducta, no solo un diff.

Otro riesgo es buscar una frontera que aparece, desaparece y vuelve. Si hubo una regresión, una reparación y una nueva regresión, los dos extremos no te dicen cuántas transiciones hay entre ellos. Acota primero con etiquetas, resultados de CI o despliegues conocidos; una vez identificado el intervalo relevante ejecuta una bisección separada. No digas «este fue el primer commit malo en toda la historia» cuando solo conoces el primer resultado dentro del trayecto investigado.

En un historial con merges, el recorrido completo y la opción `--first-parent` responden preguntas distintas. Para saber qué cambio introdujo el defecto dentro de una rama integrada, puede interesarte explorar ambos padres. Si lo urgente es cuándo entró en la línea principal de despliegue, `git bisect start --first-parent` reduce la búsqueda a esa línea y un merge puede ser el resultado correcto. Conserva el comando con la evidencia para que otra persona no intente reproducir una pregunta diferente.

Si el caso falla de forma intermitente, mide primero esa intermitencia en ambos extremos. Repetir automáticamente hasta que falle puede castigar más a las revisiones lentas o con peor red y sesgar el resultado. Elimina las causas controlables e introduce un resultado inconcluso explícito si no puedes clasificar de manera estable; si la mayoría de revisiones se vuelve incierta, recuperar una prueba verificable es mejor inversión que obtener un único SHA por insistencia.

En una investigación de equipo, deja un artefacto pequeño además del hash: reproduce el síntoma, pasa el arnés corregido, identifica los límites y anota la política de casos omitidos. Distingue el script del software bajo prueba: cuando la suite del repositorio no tenía aún el caso, ejecutar «las pruebas que vivían en ese commit» produce decisiones incomparables. Mantener el arnés fuera del historial permite correr el mismo contrato en cada revisión. Cuando cambió la interfaz de línea de comandos dentro del rango, puedes adaptar entradas en una capa de compatibilidad, pero verifica que ambas ramas del adaptador representan la misma propiedad de negocio.

Si investigas una regresión visual, archiva un recorte pertinente con idénticos viewport, fuentes y origen de datos en ambos extremos. Si lo único que falla es el ángulo de una captura o los datos de prueba, no hagas que un comparador de píxeles responda una pregunta que puede responder mejor una aserción semántica. El mejor arnés es el que falla por el motivo mínimo que observó el usuario y se ejecuta con suficiente rapidez para repetirlo.

## La comprobación que cierra el diagnóstico

Toma el SHA candidato y examina un diff limitado a la conducta: qué condición cambió, qué salida produce ahora y en qué entradas se distingue del padre. Repite el arnés sobre candidato y padre inmediato cuando sea un commit normal. Si es un merge, comprueba los padres pertinentes al recorrido elegido y no asumas que el primer padre contiene toda la explicación. Luego incorpora a la suite una prueba por valor válido y otra por ausencia; así la reparación no sacrifica la semántica que motivó el exportador.

La salida útil de esta investigación no es «Git encontró a quién culpar». Es una revisión concreta, una prueba que otra persona puede ejecutar y un contrato que explica por qué el cambio importa. Si algún commit fue saltado, entrega también ese límite. El [manual de git bisect](https://git-scm.com/docs/git-bisect) documenta esos códigos y cómo guardar y volver a ejecutar el registro; el [manual de worktree](https://git-scm.com/docs/git-worktree) detalla cómo gestionar el checkout de diagnóstico sin usar el de desarrollo.
