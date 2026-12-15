El 8 de diciembre de 2026, CPython publicó dos versiones estables de mantenimiento: **3.15.3** y **3.14.11**. Si tu servicio ya usa 3.15, compara 3.15.2 con 3.15.3; si está en 3.14, compara 3.14.10 con 3.14.11. No cambies de rama para adoptar el parche. La primera comprobación útil no es que el archivo de configuración tenga el número nuevo: es que el ejecutable del runner efectivamente corra ese parche y que puedas reconstruir sus dependencias desde cero.

Las fichas oficiales contabilizan unos 423 cambios desde 3.15.2 y 362 desde 3.14.10, entre arreglos, compilación y documentación. Esos números describen el tamaño de cada tanda de mantenimiento; no indican riesgo, urgencia ni velocidad. Las observaciones de este artículo salen de las fichas y los historiales oficiales. **El procedimiento de CI es una propuesta de validación**: no se ejecutaron ambas versiones, ni se midió rendimiento, ni se verificó el inventario de un proveedor concreto.

## Dos cambios que vale la pena buscar en tus pruebas

El historial de ambas ramas registra que el pip que viene con **ensurepip** subió a **26.3.1**. Esto no implica que todos los entornos existentes se actualicen automáticamente. Un entorno nuevo que use el pip incluido puede arrancar con esa versión; uno restaurado de caché, provisionado por una imagen modificada o que instale otro pip explícitamente puede mostrar un valor distinto. Registra el pip efectivo en CI: la versión del intérprete por sí sola no permite reconstruir cómo se resolvieron o instalaron dependencias.

También aparece en ambos historiales la corrección **gh-158406**: se corrige una condición en la que el bucle se detenía justo cuando terminaba el objeto esperado por `run_until_complete()`, y la carrera podía llegar a manifestarse como un error de `asyncio.run()`. Esto no convierte `loop.stop()` en un mecanismo general para cancelar tareas ni garantiza que cualquier cierre con tareas pendientes sea correcto. Quienes mantengan workers, servidores o pruebas que cierran el bucle deben ensayar **su** secuencia de cierre; un test que solo arranque el proceso no alcanza esa ruta. Para distinguir el cierre de los grupos del comportamiento de las tareas hermanas, se puede usar como apoyo la [guía de TaskGroup y gather](/posts/python-asyncio-taskgroup-vs-gather/).

## Qué no estrenó el parche

Las páginas de descarga también enumeran funciones de toda la **serie**. Los imports perezosos explícitos y el modo UTF-8 por defecto son novedades de 3.15 frente a 3.14, no de 3.15.3 frente a 3.15.2. Si estás en 3.14, no necesitas aceptar esas novedades para aplicar 3.14.11. Y si tu aplicación quiere evaluarlas, abre una migración aparte: así no confundes, por ejemplo, un fallo de un archivo legado con una regresión de mantenimiento.

Hay una distinción parecida con las variantes del intérprete. No cambies a un binario sin GIL, a otro perfil experimental ni a una imagen distinta a la vez que el parche si esperas atribuir el efecto a una sola variable. Poder instalar una edición del intérprete no demuestra que todas tus extensiones la soporten. En una librería publicada, revisa plataforma, arquitectura y variante declarada; en una aplicación interna, prueba primero la que ya despliegas.

## Cómo probar el cambio sin perder la comparación

1. **Obtén una línea base.** Recupera el último trabajo verde del mismo commit con el parche anterior, o vuelve a correrlo. Anota el tipo de runner y, para un despliegue en contenedor, el digest que ejecutaba. Si el runner cambió de sistema operativo al mismo tiempo, no lo trates como una comparación controlada.
2. **Separa la resolución de la instalación.** Toma el mismo archivo de dependencias fijadas en ambos carriles. Haz una instalación limpia del candidato antes de volver a habilitar caché. Si hay binarios distribuidos como wheels, verifica qué archivo se usó realmente. Un resultado verde que compiló en el runner podría fallar al desplegar en una imagen sin compilador o con otra biblioteca del sistema.
3. **Imprime las versiones que importan.** Usa el intérprete del entorno recién creado para obtener las versiones. El ejemplo no requiere descargar ni actualizar pip de la red; su salida sirve para confirmar qué tienes. Si el trabajo instala luego un pip fijado por política, repite la impresión después.
   
   ~~~sh
   python -m venv .venv-patch-check
   . .venv-patch-check/bin/activate
   python -VV
   python -m pip --version
   python -c 'import sys, ssl; print(sys.executable); print(ssl.OPENSSL_VERSION)'
   ~~~

   El fragmento muestra comandos para un runner POSIX. En Windows se puede invocar directamente a `.venv-patch-check\Scripts\python.exe`, sin activar el entorno. Si el runtime que distribuye tu sistema operativo no trae `venv` o pip, revisa el mecanismo de esa distribución; no cambies de origen del runtime a mitad de la comparación para ocultar el faltante.
4. **Ejecuta tus pruebas con datos sintéticos.** Además del conjunto normal, deja terminar un trabajo largo, cancela otro en espera y detén el worker en el orden que tu servicio usa. Comprueba el resultado de la tarea, el vaciado de recursos que te importe y los registros al salir. Verifica también el trabajo que construye el artefacto desplegable. Un test de instalación no inspecciona el cierre, y un test de cierre con dependencias precargadas no inspecciona la instalación.
5. **Promueve un artefacto identificado.** Si todo pasa, despliega la imagen probada, no otra reconstruida después con la misma etiqueta flotante. En el primer entorno compara arranque, errores nuevos y salida limpia. Conserva temporalmente el artefacto anterior para volver si aparece una diferencia que no puedas explicar, siempre que el rollback siga siendo compatible con el estado externo.

En un proyecto con una sola rama de producción, dos ejecuciones controladas suelen bastar para aislar el efecto inicial. Una librería que declara 3.14 y 3.15 tiene una razón distinta para ampliar la matriz: necesita probar ambos contratos y, si distribuye extensiones, los destinos para los que produce artefactos. No agregues una dimensión como Python sin GIL solo por salir verde: hazlo si la anuncias o si quieres evaluar explícitamente esa variante, en un trabajo separado.

## Decide a partir del entorno que de verdad opera

Si ya estás en **3.14.10**, el cambio más pequeño es 3.14.11. Si estás en **3.15.2**, prueba 3.15.3. Si un proveedor administrado aún no ofrece ese parche, el lanzamiento oficial no te dice cuándo lo distribuirá: confirma su lista de runtimes y prueba sobre una imagen admitida. Si tu compilación desbloqueó dependencias al cambiar de versión, separa esa actualización y repite antes de imputar la diferencia a CPython.

La comprobación que más información aporta es una instalación limpia seguida por la ruta de cierre habitual del proceso. Si falló solo la instalación, mira el pip efectivo y las wheels antes de revisar el código asíncrono; si instala bien pero falla al cerrar, conserva la secuencia y compárala con el parche anterior. Ese desglose permite aprobar o frenar el cambio con evidencia, incluso cuando el anuncio por sí solo parece un mantenimiento menor.
