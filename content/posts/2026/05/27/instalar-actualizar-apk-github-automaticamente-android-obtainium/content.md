Para instalar y mantener actualizadas aplicaciones de Android directamente desde GitHub sin descargar archivos APK a mano cada semana, la herramienta de referencia es **[Obtainium](https://github.com/ImranR98/Obtainium)**. Esta aplicación de código abierto consulta los lanzamientos (*Releases*) de cada repositorio oficial, selecciona automáticamente el APK compatible con la arquitectura de tu procesador, verifica que la descarga sea coherente y gestiona las actualizaciones en segundo plano sin depender de Google Play ni de tiendas intermediarias.

Este flujo resulta especialmente útil cuando utilizas software libre activo —como clientes multimedia, herramientas de privacidad, utilidades de depuración o emuladores— cuyas versiones en Google Play van retrasadas o directamente no existen. Si todavía estás evaluando cómo encaja Obtainium frente a F-Droid, Accrescent o Aurora Store, puedes revisar primero nuestra comparativa de [alternativas a Google Play Store para Android](/posts/mejores-alternativas-google-play-store-android/).

## Paso 1: Instalar Obtainium desde su repositorio oficial

Como Obtainium se autoactualiza a través de su propio mecanismo, solo necesitas descargar el APK manualmente una única vez:

1. Abre la sección **Releases** del repositorio oficial `https://github.com/ImranR98/Obtainium`.
2. Descarga el archivo `app-arm64-v8a-release.apk` (para la gran mayoría de teléfonos Android de 64 bits fabricados en los últimos ocho años) o `app-release.apk` (versión universal si no estás seguro de la arquitectura).
3. Instala el archivo y concede a tu navegador o gestor de archivos el permiso temporal de *Instalar aplicaciones desconocidas*.
4. Al abrir Obtainium por primera vez, concédele el permiso de **Instalar aplicaciones desconocidas** para que pueda actualizar los paquetes que rastree, y desactiva las restricciones agresivas de batería si deseas comprobaciones periódicas fiables.
5. Añade el propio repositorio de Obtainium (`https://github.com/ImranR98/Obtainium`) dentro de la app para que también se mantenga actualizada sola.

:::tip
Antes de empezar a añadir decenas de repositorios, verifica en *Ajustes > Aplicaciones* que Obtainium tenga permiso de notificaciones. Así sabrás cuándo existe una nueva versión lista o si algún repositorio cambió el formato de sus archivos y requiere revisar el filtro.
:::

## Paso 2: Añadir tu primera aplicación desde GitHub Releases

El procedimiento base para registrar cualquier proyecto alojado en GitHub sigue siempre la misma lógica:

1. Pulsa la pestaña **Añadir app** en la barra inferior de Obtainium.
2. Pega la URL raíz del repositorio (por ejemplo, `https://github.com/TeamNewPipe/NewPipe` o `https://github.com/breezy-weather/breezy-weather`). No hace falta pegar el enlace a una versión concreta ni al archivo `.apk`.
3. Obtainium detectará automáticamente la fuente **GitHub** y desplegará las opciones específicas para ese repositorio.
4. Pulsa **Añadir**, revisa la vista previa de la última versión encontrada y toca **Instalar**.

Cuando el repositorio publica un único archivo `.apk` por versión, no necesitas configurar nada más. El verdadero reto aparece cuando un proyecto sube cuatro o cinco binarios distintos en cada lanzamiento.

## Paso 3: Filtrar correctamente por arquitectura ABI (`arm64-v8a`, `armeabi-v7a`, `universal`)

Muchos proyectos compilados con código nativo (C/C++, Rust o Flutter) publican varios APKs en cada *Release*: uno para procesadores ARM de 64 bits (`arm64-v8a`), otro para equipos antiguos de 32 bits (`armeabi-v7a`), versiones para emuladores x86 (`x86_64`) y, a veces, un paquete `universal` más pesado o una variante `foss` frente a `standard`.

Si no configuras un filtro, Obtainium te preguntará en cada actualización qué archivo quieres instalar, rompiendo la automatización. Para resolverlo dispones de dos mecanismos:

### 1. Filtro automático por CPU

Dentro de las opciones al añadir o editar una app en Obtainium, activa la casilla **Intentar filtrar APKs por arquitectura de CPU si es posible** (*Attempt to filter APKs by CPU architecture if possible*). Esta opción inspecciona los nombres de archivo y descarta las arquitecturas incompatibles con tu teléfono.

### 2. Filtro exacto con expresiones regulares (Regex)

Cuando el proyecto además separa variantes por sabor (*flavor*), como `foss`, `fdroid`, `play` o `standard`, el filtro automático de CPU no basta porque habrá dos APKs compatibles con `arm64-v8a`. En ese caso, utiliza el campo **Filtrar APKs por expresión regular** (*Filter APKs by Regular Expression*):

```regex title="Patrones regex frecuentes para GitHub Releases en Obtainium"
# Seleccionar únicamente compilaciones arm64-v8a
.*arm64[-_]?v8a.*\.apk$

# Seleccionar variante FOSS para arm64-v8a (ej. proyectos con sabor estándar y FOSS)
.*foss.*arm64[-_]?v8a.*\.apk$

# Seleccionar APK universal excluyendo compilaciones de depuración (debug)
^(?!.*debug).*universal.*\.apk$
```

Si quieres comprobar con certeza qué arquitectura soporta tu teléfono antes de escribir filtros, puedes consultarlo por ADB con un solo comando:

```bash title="Comprobar las arquitecturas ABI soportadas por el dispositivo"
adb shell getprop ro.product.cpu.abilist
```

Un teléfono moderno devolverá habitualmente `arm64-v8a,armeabi-v7a,armeabi`, lo que confirma que debes priorizar `arm64-v8a` por rendimiento y menor tamaño de descarga.

## Paso 4: Configurar actualizaciones en segundo plano y Shizuku

Por defecto, Obtainium comprueba periódicamente si hay nuevas versiones y lanza una notificación para que pulses *Actualizar*. Sin embargo, puedes reducir todavía más la intervención manual según tu versión de Android:

- **Android 12 o superior (sin permisos extra)**: activa las actualizaciones en segundo plano en *Ajustes > Intervalo de comprobación en segundo plano* y marca la opción de **Actualizaciones silenciosas / desatendidas** para las aplicaciones que hayan sido instaladas originalmente por Obtainium. Android permite que una app actualice sin confirmación interactiva aquellos paquetes de los que ella misma es instaladora propietaria.
- **Con Shizuku (mayor compatibilidad)**: si ya utilizas Shizuku —por ejemplo, tras seguir nuestra guía para [eliminar bloatware de Android sin root con Canta y Shizuku](/posts/eliminar-bloatware-android-sin-root/)—, puedes activar **Usar Shizuku para instalar** en los ajustes de Obtainium. De este modo, las actualizaciones se instalan en segundo plano sin depender de diálogos del sistema.

:::warning
Evita habilitar actualizaciones completamente silenciosas para aplicaciones en fase beta o *pre-release*. Deja desactivada la casilla **Incluir versiones preliminares (pre-releases)** salvo que necesites probar una corrección urgente; las *pre-releases* suelen introducir cambios que pueden afectar tus datos locales.
:::

## Paso 5: Evitar el límite de peticiones de la API de GitHub

GitHub impone un límite estricto de **60 peticiones por hora por dirección IP** a las consultas anónimas contra su API REST. Si gestionas más de 15 o 20 aplicaciones alojadas en GitHub con comprobaciones frecuentes (o compartes red Wi-Fi con otros usuarios), verás errores de tipo `403 Rate Limit Exceeded`.

La solución limpia consiste en crear un **Personal Access Token (PAT) clásico de solo lectura pública** en tu cuenta de GitHub (sin marcar ningún permiso/scope privado) y pegarlo en Obtainium dentro de *Ajustes > Específico de fuente > GitHub Personal Access Token*. Con un token sin permisos de escritura, tu cuota sube de 60 a **5.000 peticiones por hora** sin exponer tus repositorios privados.

## Ejemplos legítimos de aplicaciones open source para gestionar con Obtainium

Para poner en práctica esta configuración con proyectos verificados y mantenidos activamente, aquí tienes cinco repositorios reales junto con el criterio de filtrado habitual:

| Aplicación | Propósito | Repositorio oficial en GitHub | Recomendación de filtro |
| :--- | :--- | :--- | :--- |
| **Obtainium** | Gestor de actualizaciones directas | `github.com/ImranR98/Obtainium` | Filtro automático de CPU (`arm64-v8a`) |
| **NewPipe** | Cliente ligero y privado de YouTube | `github.com/TeamNewPipe/NewPipe` | Sin filtro adicional (APK único por versión) |
| **Seal** | Descargador multimedia basado en `yt-dlp` | `github.com/JunkFood02/Seal` | Filtro automático de CPU (`arm64-v8a`) |
| **Breezy Weather** | Aplicación meteorológica Material You | `github.com/breezy-weather/breezy-weather` | Regex `.*freenet.*arm64.*` o `.*standard.*arm64.*` |
| **Kiwix Android** | Consulta sin conexión de Wikipedia y libros | `github.com/kiwix/kiwix-android` | Filtro automático de CPU (`arm64-v8a`) |

## Buenas prácticas de seguridad y verificación de firmas

Aunque Obtainium elimina el riesgo de intermediarios, la responsabilidad de validar el origen recae en quien añade cada URL. Antes de instalar cualquier aplicación desde GitHub, aplica tres comprobaciones rápidas:

1. **Verifica la autenticidad del repositorio**: entra desde la web oficial del proyecto o comprueba el historial de commits, colaboradores y actividad reciente. Nunca pegues enlaces de forks desconocidos que prometan versiones modificadas.
2. **Respeta la continuidad de firmas**: Android rechazará automáticamente cualquier actualización cuya firma criptográfica no coincida con la versión instalada. Si Obtainium muestra un error de conflicto de firma (*App not installed as package conflicts with an existing package*), **no desinstales a ciegas**: comprueba primero si cambiaste de fuente (por ejemplo, de F-Droid oficial a GitHub) o si hubo un aviso oficial del desarrollador sobre rotación de claves.
3. **Exporta tu configuración periódicamente**: desde *Ajustes > Importar/Exportar*, guarda el archivo JSON con tu lista de repositorios y expresiones regulares. Si cambias de teléfono o restableces el sistema, restaurarás todo tu ecosistema de aplicaciones en menos de dos minutos.
