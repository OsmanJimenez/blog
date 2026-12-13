Para saber si una app Android funciona con páginas de memoria de 16 KiB, revisa las bibliotecas que llegaron al artefacto final, no el lenguaje con que se escribió la pantalla. Una app con UI en Kotlin, Flutter, React Native o una WebView puede incluir binarios nativos a través de un SDK. Si hay archivos `.so`, verifica dos alineaciones por separado y ejecuta los flujos que cargan esas bibliotecas en un dispositivo o emulador con página real de 16 KiB.

La [guía de Android Developers](https://developer.android.com/guide/practices/page-sizes?hl=es-419) indica que Android 15 admite equipos configurados con páginas de 16 KB. Para Google Play, la documentación consultada el 13 de diciembre de 2026 dice que las apps que apuntan a Android 15 o superior deben ser compatibles en dispositivos de 64 bits y señala que, a partir del 1 de febrero de 2027, no podrán publicar actualizaciones incompatibles. Comprueba el aviso de tu aplicación en Play Console para tomar decisiones de lanzamiento. El requisito de publicación, la configuración del dispositivo y la compatibilidad de un APK son comprobaciones distintas.

## Paso 1: inventario del paquete que se va a distribuir

Abre la versión release en APK Analyzer o lista las entradas del paquete. En un APK, las bibliotecas nativas suelen verse bajo `lib/<abi>/`; un bundle puede incluirlas por módulo bajo rutas como `base/lib/<abi>/`. No limites la revisión al módulo principal si un módulo dinámico agrega un visor o un motor de audio. Una aplicación que no incluye código nativo se encuentra en otro caso, pero primero comprueba qué empaquetó realmente la compilación.

```sh
unzip -Z1 app-release.apk | grep -E '(^|/)lib/[^/]+/[^/]+\.so$'
unzip -Z1 app-release.aab | grep -E '(^|/)lib/[^/]+/[^/]+\.so$'
```

En una pipeline, distingue una lista vacía de un artefacto inexistente o un ZIP que no se pudo leer. Un `grep` sin coincidencias devuelve un estado distinto de cero; no uses el mismo mensaje para ambos fallos. Guarda el nombre del archivo y la ABI, junto al hash del artefacto. Si el informe dice solo «`libcodec.so` no compatible», puedes actualizar una copia arm64 mientras la copia x86-64 de un módulo sigue proviniendo de otra versión.

En Gradle, usa el grafo de dependencias de la variante real cuando el archivo procede de un AAR transitivo. El propietario práctico del problema es quien aporta el binario final: puede ser tu equipo, un proveedor del SDK o un plugin con su propia capa nativa. Actualizar el NDK local sin cambiar ese AAR no recompila la biblioteca que llegó preconstruida. Si el proveedor no ha publicado binarios compatibles, quitar o sustituir esa dependencia es una decisión de producto, no un cambio en la bandera del linker.

## Paso 2: averigua si falla el ELF o el contenedor

La alineación **ELF** pertenece a los segmentos cargables de la biblioteca. La alineación **ZIP** corresponde a la posición de los bytes de la biblioteca sin comprimir dentro del APK. Una puede pasar y la otra fallar. Una herramienta de empaquetado no vuelve a enlazar el código de un archivo nativo, y recompilar ese archivo tampoco arregla por sí solo su posición en el paquete de distribución.

```sh
llvm-objdump -p libejemplo.so | grep -A 1 LOAD
# Alternativa para inspeccionarlo con GNU binutils:
readelf -lW libejemplo.so | grep LOAD

# Usa zipalign de Android SDK Build Tools 35.0.0 o posterior compatible.
zipalign -v -c -P 16 4 app-release.apk

# Examina qué solicita el bundle al generar APKs.
bundletool dump config --bundle=app-release.aab | grep alignment
```

Observa la alineación de **todos** los segmentos `LOAD` pertinentes; en la salida de `llvm-objdump`, un `2**14` representa 16 KiB. Con `readelf`, la última columna muestra el valor en hexadecimal: `0x1000` es 4 KiB; `0x4000`, 16 KiB. La alineación de secciones individuales no sustituye la revisión de encabezados de programa. Consulta la guía oficial para el criterio de comprobación de las arquitecturas que distribuyes.

En el APK, `zipalign -c` comprueba en vez de reescribir. Si llegaste a un paso personalizado que sí altera el APK, [zipalign](https://developer.android.com/tools/zipalign?hl=es) debe aplicarse antes de firmar con `apksigner`. Reordenar bytes de un paquete firmado puede invalidar la firma. Si Gradle lo produce listo para distribución, diagnostica primero el pipeline: corregir una copia local del APK no cambia lo que se genera desde tu AAB.

`PAGE_ALIGNMENT_16K` indica lo que el bundle pide al generar APKs, no certifica cada ELF. Tampoco equivale a haber instalado los splits del dispositivo. Si distribuyes el AAB, inspecciona también los APKs resultantes para una configuración representativa mediante [bundletool](https://developer.android.com/tools/bundletool?hl=es) o el canal interno de Play. Puede haber diferencias entre el APK que instalaste a mano y lo que obtiene un usuario desde la tienda.

## Qué cambio corresponde a cada hallazgo

| Hallazgo | Cambio que vale la pena probar |
| --- | --- |
| Algún segmento ELF queda en 4 KiB. | Reconstruye con un NDK compatible o actualiza la dependencia que aporta el binario. |
| Los ELF pasan, pero el ZIP falla. | Revisa AGP y el empaquetado; verifica los APKs realmente generados de nuevo. |
| La configuración del AAB pide 4 KiB. | Corrige el paso de generación del bundle y vuelve a inspeccionar las salidas. |
| Paquete y ELF pasan, pero un flujo nativo falla. | Busca supuestos de tamaño fijo y verifica la primera llamada a la biblioteca que falla. |

La guía oficial recomienda AGP 8.5.1 o posterior para el empaquetado de bibliotecas nativas sin comprimir y NDK r28 o posterior para construir con 16 KiB por defecto, con los matices sobre dependencias precompiladas. Si usas un NDK antiguo, sigue las instrucciones para esa versión en vez de copiar una opción de linker aislada de otro proyecto. Aun con herramientas nuevas, busca dónde se confundió tamaño de página con tamaño de bloque de archivo. Un literal de 4096 usado para limitar una lectura no necesariamente es un defecto; usado para calcular un múltiplo destinado a `mmap` sí merece inspección. Obtén el tamaño en ejecución cuando la operación dependa de la plataforma.

Comprimir las bibliotecas tiene implicaciones de instalación y tamaño en disco y puede servir como alternativa de empaquetado en las circunstancias documentadas. No corrige la alineación ELF ni reemplaza medir la ruta de distribución. Preferiría actualizar la cadena de compilación, salvo que una restricción concreta lo impida y puedas demostrar qué cubre la alternativa.

## Lo que puedes demostrar sin un teléfono, y lo que no

En un laboratorio compacto se pueden crear dos objetos compartidos con el mismo archivo ensamblado y distintos parámetros de enlace. El resultado compara la salida de `readelf`; no ejecuta Android ni afirma compatibilidad de una app. En una máquina GNU x86-64 desechable:

```sh
printf '.text\n.global demo\ndemo:\n  ret\n' | as --64 -o fixture.o
ld -shared -z max-page-size=4096 -o lib4.so fixture.o
ld -shared -z max-page-size=16384 -o lib16.so fixture.o
readelf -lW lib4.so | grep LOAD
readelf -lW lib16.so | grep LOAD
```

Con GNU binutils 2.44 en Linux x86-64, se ejecutaron esas cinco líneas. Cada uno de los cuatro segmentos `LOAD` de `lib4.so` mostró `0x1000`, y cada uno de los cuatro de `lib16.so` mostró `0x4000`. Los dos salieron del mismo objeto. Es evidencia del campo de alineación y de cómo leerlo; el laboratorio no validó `zipalign`, Play, un AAB ni un emulador.

Si aseguras esta comprobación en la entrega, evita que el informe confunda tres casos: el análisis del binario, la presencia del binario en cada variante y el éxito en tiempo de ejecución. Un soporte claro suele mostrar primero una fila con el paquete inspeccionado y su procedencia, luego filas derivadas por ABI y dependencia. Así puedes distinguir «el plugin no se incluyó en esta configuración», «el plugin se incluyó y no es compatible» y «esta prueba todavía no se ejecutó». Convertir los tres casos en un semáforo verde diluye la evidencia.

Mantén también la relación entre el artefacto que valida el equipo de compilación y el que prueba el equipo de release. Registrar un SHA-256, la versión de AGP y el resultado de la variante basta para encontrar rápidamente una compilación distinta. Revisa la arquitectura del dispositivo de pruebas: instalar un binario x86-64 y sacar conclusiones sobre la copia arm64 deja fuera uno de los caminos que debe validar el informe, aunque ambas bibliotecas compartan nombre.

La prueba real de dispositivo empieza con `adb shell getconf PAGE_SIZE`. Espera `16384`; el nombre de la imagen no es evidencia si ejecutaste otra. Instala el paquete adecuado por el canal de prueba y abre las funciones que cargan código nativo: importar un archivo, abrir el visor o iniciar una llamada, según el producto. No te quedes con la pantalla de inicio. Registra dispositivo, ABI, variante y resultados. Repite además en un entorno de 4 KiB para comprobar que la migración no rompe plataformas previas. Si Android ejecutó la app en modo de compatibilidad, no interpretes el arranque como garantía de funcionamiento normal.

En CI distinguiría dos barreras: inspección estática del release y prueba corta en 16 KiB de sus flujos nativos. La primera ofrece un error específico y barato; la segunda atrapa supuestos que una lectura de ELF no puede detectar. Si hay un módulo que se descarga bajo demanda, verifica que la instalación de prueba lo incluya y ejercita su primera carga. Una prueba que reutiliza un módulo ya descargado podría no recorrer la misma ruta de una instalación nueva. Conserva un caso con instalación limpia en el dispositivo de pruebas.

Para priorizar por impacto, empezaría por la ABI que entrega el canal público y por las dependencias que se cargan al iniciar. A continuación probaría las de carga diferida: una biblioteca que solo se inicializa al abrir una cámara o exportar un archivo puede ocultar un problema durante las pruebas de arranque. Deja constancia de lo que queda por validar en lugar de probar una pantalla de bienvenida y declarar el paquete compatible. Esa lista reduce el riesgo de publicar solo un cambio aparente en la configuración Gradle.

Para archivos de distribución reproducibles, conserva por separado los resultados de inspección de un AAB y del APK entregado a cada entorno. En el primero compruebas la intención de empaquetado de la generación; en el segundo, la ubicación de los recursos que el sistema cargará. Si un proveedor anuncia que su SDK ya es compatible, valida que la resolución de dependencias realmente tomó esa versión en la variante release. Una dependencia transitiva o una copia de una biblioteca en tu propio módulo puede mantener la versión anterior. Adjunta el nombre exacto de las bibliotecas que dejaste de distribuir y de las que reemplazaste: esa diferencia es útil cuando el aviso de la consola cambia sin dejar claro qué componente lo originó.

Para los enlaces verificados existe otra comprobación: la [guía de Android App Links](/posts/android-app-links-abren-navegador/) explica por qué una app instalada no basta si la firma o la ruta no corresponden. En ambos casos examinar la salida distribuida evita diagnosticar la compilación equivocada. Entrega un reporte con biblioteca o split, ABI, comprobación fallida, responsable del binario y evidencia de reparación. «Compiló» no responde qué hizo el empaquetado, y «se abre» no responde si funcionan las rutas que cargan el código nativo.
