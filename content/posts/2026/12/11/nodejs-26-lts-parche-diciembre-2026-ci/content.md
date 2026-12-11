El 9 de diciembre de 2026, Node.js publicó actualizaciones de seguridad para tres líneas LTS: **26.15.0, 24.24.0 y 22.24.0**. No tienes que cambiar de versión mayor para recibir las correcciones si ya estás en una de esas ramas. Si hoy ejecutas 24.x, la decisión inmediata es llevar producción a una 24.x corregida; la decisión de adoptar 26.x merece su propia prueba. Separarlas acorta el tiempo hasta el parche y facilita saber qué cambió si falla el despliegue.

## Qué cambió en diciembre y qué había cambiado en octubre

Node.js 26 pasó a **LTS activa** el 28 de octubre con [26.13.0](https://nodejs.org/en/blog/release/v26.13.0). El anuncio aclara que, respecto de 26.12.1, esa publicación cambió metadatos de la fase de soporte, no añadió nuevos cambios de ejecución. El 9 de diciembre fue un evento distinto: las notas de [26.15.0](https://nodejs.org/en/blog/release/v26.15.0/), [24.24.0](https://nodejs.org/en/blog/release/v24.24.0) y [22.24.0](https://nodejs.org/en/blog/release/v22.24.0) documentan publicaciones de seguridad. Aunque el número con correcciones termina en `.0`, no fue un salto de versión mayor: 24.x sigue siendo 24.x.

| Si ejecutas | Publicación del 9 de diciembre | Fase al 11 de diciembre | Fin previsto del soporte |
| --- | --- | --- | --- |
| 26.x | 26.15.0 | LTS activa | 30 de abril de 2029 |
| 24.x | 24.24.0 | LTS de mantenimiento | 30 de abril de 2028 |
| 22.x | 22.24.0 | LTS de mantenimiento | 30 de abril de 2027 |

El [grupo de lanzamientos de Node.js](https://github.com/nodejs/Release#release-schedule) distingue LTS activa, que admite cambios evaluados por el equipo, de mantenimiento, centrado en correcciones críticas y de seguridad. **Current** es la etapa pública anterior a LTS. **Alpha** es todavía anterior a Current y, en el nuevo calendario, aplica a partir de Node.js 27. En diciembre de 2026, 27.x está en Alpha: es útil para una biblioteca que quiera detectar incompatibilidades con anticipación en CI, no para sustituir Node.js 26 LTS en producción.

## Qué rama elegir sin mezclar dos cambios

- **Proyecto nuevo:** conviene elegir 26 LTS si el proveedor, el framework y las dependencias críticas lo soportan. Si el entorno administrado solo ofrece 24.x, conviene elegir una versión de 24.x corregida en vez de construir una solución provisional solo para usar 26.
- **Servicio existente en 24.x:** actualiza dentro de la misma rama y abre otra tarea para empezar a probar 26.x. Una vez hecho el primer despliegue, esa segunda tarea puede comparar ambas líneas sobre el mismo cambio de código.
- **Servicio existente en 22.x:** aplica las correcciones en 22.x y pon fecha a la migración. Abril de 2027 está lo bastante cerca para medir qué dependencias bloquean 26.x. Si el destino admite 26, no es obligatorio pasar por 24; si no, 24 corregido puede servir de transición.
- **Servicio sin soporte:** comprueba el calendario antes de buscar un parche para tu rama. Por ejemplo, 20.x terminó su soporte en abril de 2026 y no está en el anuncio del 9 de diciembre. Actualizar al último 20.x disponible no equivale a recibir las correcciones de diciembre.

Un ejemplo concreto del salto mayor es Linux: la nota de 26.13.0 advierte que, desde Node.js 25, los binarios oficiales enlazan con `libatomic`, que algunas distribuciones necesitan instalar por separado. Si el servidor arranca en el equipo de desarrollo pero no en una imagen mínima o una máquina antigua, verifica primero el binario y las bibliotecas del entorno de destino. No cambies al mismo tiempo la rama de Node, el sistema base y el empaquetado si puedes probarlos por separado.

## Qué ejecutar en CI antes de mover producción

Repite el mismo conjunto de pruebas en la línea corregida que vas a desplegar y, si estás evaluando el salto, en la candidata 26.x. Mantén el mismo código, el mismo archivo de bloqueo y el mismo tipo de entorno en ambas corridas. Cambia el entorno de producción y su verificación en pasos controlados, no solo el archivo que selecciona Node para desarrollo.

1. **Registra Node y el gestor de paquetes antes de instalar.** En un proyecto npm, ejecuta `node --version`, `npm --version` y luego `npm ci`. Si el repositorio usa otro gestor, conserva su instalación con bloqueo estricto. No regeneres el archivo de bloqueo en este cambio solo para hacer pasar una prueba.
2. **Separa compilación, pruebas y arranque.** Un frontend estático necesita verificar que el bundle se genera y funciona; un servidor SSR o una API también necesita arrancar con el proceso real que se desplegará. Verifica rutas clave, apagado y una conexión normal a cada servicio externo indispensable.
3. **Ejercita dependencias nativas.** Si usas drivers, módulos de imágenes o binarios específicos de plataforma, comprueba que se instalen y se carguen en la arquitectura y distribución de producción. Si el módulo opera un archivo de prueba o una conexión local, inclúyela: importar un paquete sin usarlo no prueba todo el camino.
4. **Prueba la imagen final.** Con Docker multietapa, el Node que instala o compila puede no ser el que ejecuta el artefacto. Haz la prueba de arranque después de construir la imagen definitiva y registra la versión desde esa imagen, no desde el agente de CI.

La regla que evita un falso positivo: si las pruebas pasan sin que puedas mostrar qué versión de Node las ejecutó, aún no tienes evidencia de que el parche quedó desplegado.

## Cómo dejar evidencia en la imagen

Una etiqueta como `node:lts` comunica intención, pero su contenido puede cambiar. Una etiqueta con versión exacta ayuda a leer un Dockerfile, aunque también puede cambiar en el registro. Si necesitas reconstrucciones auditables, fija la imagen base por **digest**, conserva la variante de sistema que ya probaste y renueva ese digest con un cambio revisable. Fijar el digest sin programar revisiones te deja igualmente anclado a una base vieja. La [guía de Docker](https://docs.docker.com/build/building/best-practices/#pin-base-image-versions) explica ese intercambio.

En el registro del despliegue guarda cuatro valores: commit de la aplicación, versión de Node obtenida dentro de la imagen, digest de la base y digest de la imagen publicada. Si hay varios destinos, añade la plataforma de la prueba, por ejemplo `linux/amd64` o `linux/arm64`. Promueve a producción el mismo artefacto aprobado en CI, en lugar de reconstruirlo con la misma etiqueta y dar por hecho que salió idéntico.

Para un servicio en 24.x, este orden separa el parche de la migración: actualizar dentro de 24, ejecutar una instalación limpia, arrancar la imagen final, desplegar primero en un subconjunto y observar los mismos indicadores que en la versión anterior. Después, probar 26 en paralelo. Para un retroceso, identifica de antemano el último artefacto corregido que pueda recuperar el servicio; si la única opción vuelve a una versión sin el parche, registra esa excepción y prepara un despliegue corregido. La pregunta que vale al final no es «¿ya usamos LTS?», sino «¿qué binario está atendiendo tráfico y con qué evidencia lo podemos demostrar?».
