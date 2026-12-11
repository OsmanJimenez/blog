Para eliminar aplicaciones preinstaladas en Android sin desbloquear el bootloader ni obtener permisos root, el método estándar y seguro consiste en **desinstalar o deshabilitar el paquete únicamente para el perfil del usuario principal (`--user 0`) mediante ADB (Android Debug Bridge)**. Este procedimiento no modifica la partición de solo lectura `/system`, conserva intacta la verificación de integridad del dispositivo (Play Integrity, apps bancarias y actualizaciones OTA) y permite revertir cualquier cambio sin formatear el teléfono.

Existen tres vías operativas según el nivel de control que necesites: ejecutar comandos **ADB directamente desde la terminal**, utilizar **Universal Android Debloater Next Generation (UAD-NG)** desde un ordenador con listas curadas por la comunidad, o gestionar todo desde el propio teléfono con **Canta y Shizuku** sin cables. En este tutorial técnico se cubren los tres flujos paso a paso, junto con el criterio de seguridad para no romper servicios críticos del sistema y el protocolo exacto de restauración.

## Qué ocurre realmente al desinstalar una app de sistema sin root

En dispositivos Android modernos, las particiones del sistema (`/system`, `/product`, `/vendor`) están montadas en modo de solo lectura y protegidas por *Android Verified Boot*. Sin permisos de superusuario (`root`), ningún comando puede borrar físicamente el archivo APK original de esa partición.

Lo que sí permite el gestor de paquetes de Android (`pm` / `cmd package`) a través de la cuenta de depuración (`shell`, UID 2000) es **desvincular el paquete del usuario activo (`user 0`)**. El resultado práctico en el día a día es equivalente a una desinstalación completa:

- La aplicación desaparece del cajón de aplicaciones y del menú de ajustes.
- Sus servicios en segundo plano, receptores de eventos (*broadcast receivers*) y tareas programadas dejan de ejecutarse.
- Se liberan los datos de caché, actualizaciones acumuladas en `/data/app` y procesos residentes en memoria RAM.
- La telemetría, las notificaciones promocionales y las conexiones de red asociadas a ese paquete se detienen por completo.

:::note
Como el APK base permanece en la partición `/system`, **no recuperarás el espacio ocupado por la imagen original de fábrica**, aunque sí recuperarás el espacio de sus actualizaciones y caché en la partición de datos. La ventaja directa de este diseño es que un restablecimiento de fábrica o un comando `install-existing` devuelve el paquete de inmediato.
:::

## Preparación del dispositivo y requisitos previos

Antes de usar cualquiera de los tres métodos, conviene dejar preparado el entorno para trabajar sin contratiempos y con margen de recuperación.

1. **Respalda tus datos críticos** (autenticadores 2FA, copias locales y chats) antes de tocar paquetes del sistema.
2. **Activa las Opciones para desarrolladores**: entra en *Ajustes > Acerca del teléfono* y pulsa siete veces consecutivas sobre *Número de compilación* (en dispositivos Xiaomi/HyperOS, pulsa sobre *Versión de OS*).
3. **Habilita la Depuración por USB**: en *Ajustes > Sistema > Opciones para desarrolladores*, activa *Depuración por USB*. En teléfonos Xiaomi/Redmi/POCO también es necesario activar *Depuración por USB (Ajustes de seguridad)* si deseas usar herramientas automatizadas con Shizuku.
4. **Instala Android Platform Tools en tu PC** (solo para los métodos 1 y 2): descarga las herramientas oficiales de [Android Developers](https://developer.android.com/tools/adb) o instálalas desde el gestor de paquetes de tu sistema operativo.

```powershell title="Instalación de ADB en Windows (winget)"
winget install --id Google.PlatformTools -e
```

```bash title="Instalación de ADB en Linux (Debian / Ubuntu) y macOS"
# Debian / Ubuntu
sudo apt update && sudo apt install android-tools-adb

# macOS (Homebrew)
brew install android-platform-tools
```

Conecta el teléfono al ordenador con un cable de datos confiable, ejecuta `adb devices` y acepta en la pantalla del teléfono la huella RSA del equipo. Si la terminal devuelve el identificador seguido de `device`, el canal ADB está listo.

## Método 1: Desinstalación manual precisa con comandos ADB

El uso directo de ADB es la opción más transparente cuando solo quieres retirar cinco o diez aplicaciones concretas (juegos promocionales de operadoras, duplicados de navegador, servicios de noticias o tiendas secundarias del fabricante) y deseas saber exactamente qué comando se está ejecutando.

### Identificar el nombre exacto del paquete

Android no identifica las aplicaciones por su nombre visible en pantalla, sino por su *applicationId* (por ejemplo, `com.facebook.appmanager`). Puedes listar los paquetes instalados filtrando por palabra clave:

```bash title="Listar paquetes instalados por usuario 0"
# Abrir sesión shell en el dispositivo
adb shell

# Listar todos los paquetes habilitados del usuario principal
pm list packages --user 0

# Filtrar por fabricante, operadora o nombre (ejemplo: facebook o miui)
pm list packages --user 0 | grep -i "facebook"
```

Si prefieres identificar el paquete desde la interfaz visual del teléfono, una alternativa rápida es abrir la información de la app o usar una utilidad open source como App Manager o LibChecker para leer el *package name* exacto.

### Diferencia entre desinstalar (`uninstall`) y deshabilitar (`disable-user`)

Aunque suelen usarse de forma intercambiable, conviene distinguir ambos comandos antes de ejecutarlos:

| Acción | Comando en `adb shell` | Efecto sobre el usuario 0 | Facilidad de reversión |
| :--- | :--- | :--- | :--- |
| **Deshabilitar** | `pm disable-user --user 0 <paquete>` | Detiene el paquete y lo oculta, pero sigue listado como deshabilitado en el perfil. | Inmediata con `pm enable` o desde Ajustes. |
| **Desinstalar para el usuario** | `pm uninstall -k --user 0 <paquete>` | Desvincula el paquete del perfil 0 conservando caché/datos (`-k`). | Reversible con `cmd package install-existing`. |
| **Desinstalar borrando datos** | `pm uninstall --user 0 <paquete>` | Desvincula el paquete y elimina sus datos en `/data`. | Reversible con `cmd package install-existing` (sin datos previos). |

Cuando tengas dudas sobre si un paquete secundario afecta a alguna función del fabricante (como el escáner de documentos, el tema visual o la conectividad con accesorios), empieza siempre por `pm disable-user --user 0`. Úsalo durante un par de días; si el teléfono funciona sin fallos, puedes dejarlo deshabilitado o pasar a `pm uninstall --user 0`.

```bash title="Ejemplo práctico de limpieza conservadora vía ADB"
adb shell pm disable-user --user 0 com.facebook.system
adb shell pm disable-user --user 0 com.facebook.appmanager
adb shell pm uninstall --user 0 com.facebook.services
```

:::tip
Puedes comprobar el resultado de cualquier operación sin adivinar: si la terminal responde `Success`, el paquete quedó desvinculado del usuario principal. Si devuelve `Failure [not installed for 0]`, significa que ya no estaba activo para tu perfil o que el nombre del paquete contiene un error tipográfico.
:::

## Método 2: Universal Android Debloater Next Generation (UAD-NG)

Cuando un dispositivo llega cargado con decenas de servicios del fabricante (Samsung One UI, Xiaomi HyperOS, Realme UI, Motorola u operadoras locales), inspeccionar cada paquete a mano resulta lento y propenso a errores. Para ese escenario, la herramienta de referencia es **Universal Android Debloater Next Generation (UAD-NG)**, un fork mantenido activamente por la comunidad *Universal-Debloater-Alliance*, escrito en Rust y multiplataforma (Windows, macOS y Linux).

El mayor valor de UAD-NG no es únicamente su interfaz gráfica sobre ADB, sino su **base de datos colaborativa de paquetes**, que explica qué hace cada servicio y lo clasifica en niveles de riesgo:

- **Recommended (Recomendado)**: aplicaciones comerciales, telemetría de terceros, socios publicitarios y utilidades prescindibles. Retirarlas no compromete la estabilidad del sistema.
- **Advanced (Avanzado)**: funciones secundarias del fabricante (sincronización en la nube propia, asistentes de voz, fondos dinámicos o bienestar digital). Son seguras si no utilizas esas características.
- **Expert (Experto)**: componentes con dependencias parciales sobre ajustes del sistema, cámara o conectividad. Solo deben tocarse tras leer su descripción completa.
- **Unsafe (Inseguro)**: servicios críticos cuya eliminación provoca cierres forzosos continuos o impide arrancar el sistema (*bootloop*).

### Flujo recomendado con UAD-NG

1. Descarga el binario oficial desde los lanzamientos del repositorio [Universal-Debloater-Alliance/universal-android-debloater-next-generation](https://github.com/Universal-Debloater-Alliance/universal-android-debloater-next-generation) en GitHub.
2. Verifica que `adb devices` reconozca tu teléfono antes de abrir UAD-NG.
3. En la interfaz de UAD-NG, selecciona el filtro **Recommended** y revisa la descripción de cada paquete antes de marcarlo. No selecciones bloques masivos a ciegas.
4. Pulsa **Uninstall selection**. La herramienta guarda un registro de cambios y te permite exportar tu selección en un archivo de respaldo para replicarla o revertirla después.

## Método 3: Eliminar bloatware sin PC usando Canta y Shizuku

Desde Android 11, el sistema incluye **Depuración inalámbrica (Wireless Debugging)**, lo que habilita un flujo completamente autónomo sin necesidad de conectar el teléfono a un ordenador. La combinación estándar de código abierto para esto es **Shizuku** junto con **Canta**.

- **Shizuku** actúa como puente seguro: inicia un proceso local con privilegios de depuración ADB y expone APIs del sistema a aplicaciones autorizadas por el usuario.
- **Canta** consume esos permisos de Shizuku y muestra las aplicaciones instaladas etiquetadas con la misma lista comunitaria de seguridad de Universal Android Debloater.

### Configuración paso a paso en el teléfono

1. Instala **Shizuku** (disponible en GitHub y tiendas alternativas) y **Canta** (disponible en GitHub y F-Droid). Si prefieres gestionar estas utilidades open source directamente desde sus repositorios oficiales, en nuestra guía sobre [cómo instalar y actualizar aplicaciones de GitHub automáticamente con Obtainium](/posts/instalar-actualizar-apk-github-automaticamente-android-obtainium/) explicamos cómo mantenerlas al día sin intermediarios.
2. En *Opciones para desarrolladores*, activa **Depuración inalámbrica** (requiere estar conectado a una red Wi-Fi).
3. Abre Shizuku, pulsa **Emparejamiento** y concede permiso de notificaciones.
4. En el menú *Depuración inalámbrica*, toca **Vincular dispositivo con código de vinculación** e introduce el código de seis dígitos en la notificación persistente de Shizuku.
5. Vuelve a Shizuku y pulsa **Iniciar**. Una vez aparezca el estado *Shizuku está en ejecución*, abre Canta y autoriza el acceso.
6. En Canta, filtra por la insignia **Recommended**, revisa cada elemento y pulsa el botón de desinstalación. La pestaña de papelera conserva el historial de paquetes retirados para reinstalarlos con un solo toque.

:::warning
Al reiniciar el teléfono, el servicio de Shizuku iniciado por depuración inalámbrica se detiene automáticamente por diseño de seguridad de Android. Esto **no** restaura el bloatware eliminado: los paquetes siguen desinstalados; únicamente tendrás que reactivar Shizuku si deseas volver a usar Canta para modificar o restaurar aplicaciones.
:::

## Qué paquetes nunca debes desinstalar

Aunque `pm uninstall --user 0` es reversible en teoría, eliminar componentes clave de la interfaz o de la autenticación puede dejarte sin pantalla de inicio, sin barra de navegación o atrapado en un bucle de reinicios que obligue a restablecer de fábrica. Evita tocar las siguientes categorías salvo que sepas exactamente cómo sustituirlas:

- **SystemUI y Launcher por defecto** (`com.android.systemui`, lanzador del fabricante si no tienes uno alternativo configurado como predeterminado): en muchos fabricantes como Xiaomi o Samsung, los gestos de navegación recientes dependen del lanzador de fábrica.
- **Servicios de seguridad y biometría**: paquetes relacionados con Knox, Find Device, gestión de certificados, keystore o verificación de pantalla de bloqueo.
- **WebView del sistema (`com.google.android.webview` o equivalente)**: cientos de aplicaciones (incluidos navegadores internos, bancos y clientes de correo) dependen de WebView para renderizar contenido.
- **Gestor de paquetes e instalador (`com.android.packageinstaller`)**: si lo eliminas, no podrás instalar archivos APK ni actualizar apps manualmente.
- **Servicios de telefonía, IMS y operador (`com.android.phone`, `com.android.ims`)**: retirarlos puede inhabilitar llamadas VoLTE, SMS o la detección de la tarjeta SIM.
- **Componentes de Google Play Services (`com.google.android.gms`)**: si tu objetivo es prescindir de Google Play Store, consulta antes nuestra comparativa de [alternativas a Google Play Store para Android](/posts/mejores-alternativas-google-play-store-android/); desinstalar `gms` en una ROM comercial suele romper notificaciones push y autenticación en decenas de aplicaciones cotidianas.

:::caution
Antes de retirar una tienda preinstalada o una galería de fábrica, asegúrate de tener instalada y probada su alternativa. Y si tras eliminar varios paquetes notas que un ajuste del sistema se cierra al abrirlo, detente de inmediato y restaura el último lote antes de reiniciar el dispositivo.
:::

## Cómo restaurar cualquier aplicación eliminada

Una de las mayores ventajas del método sin root es la reversibilidad. Si después de limpiar el sistema detectas que una app de cámara, un reloj inteligente o el selector de fondos dejó de funcionar correctamente, puedes recuperar el paquete original en segundos sin perder tus datos personales.

### Restauración desde ADB

```bash title="Restaurar un paquete previamente desinstalado o deshabilitado"
# Si usaste pm uninstall --user 0
adb shell cmd package install-existing com.nombre.del.paquete

# Si usaste pm disable-user --user 0
adb shell pm enable --user 0 com.nombre.del.paquete
```

Si no recuerdas el nombre exacto de los paquetes que retiraste, puedes consultar los paquetes que existen en el sistema pero no están activos para tu usuario comparando las listas `pm list packages -u` (incluye desinstalados) frente a `pm list packages --user 0`.

### Restauración desde UAD-NG o Canta

- En **UAD-NG**: cambia el filtro superior de *Enabled* a **Uninstalled**, marca los paquetes afectados y pulsa **Restore selection**.
- En **Canta**: abre la pestaña de aplicaciones desinstaladas (icono de papelera) y pulsa el botón de restauración junto al paquete correspondiente.

### Qué sucede tras una actualización del sistema (OTA)

Las actualizaciones mensuales de seguridad rara vez reinstalan paquetes retirados, pero una **actualización mayor de versión de Android o de la capa del fabricante** (por ejemplo, saltar a una nueva edición de One UI o HyperOS) suele volver a registrar algunos paquetes de fábrica en el usuario 0. Por eso resulta muy práctico guardar la lista de paquetes eliminados (mediante el archivo de respaldo de UAD-NG o un breve script de comandos ADB) para reaplicar únicamente tu configuración verificada cuando sea necesario.

Mantener un Android limpio sin root no consiste en borrar la mayor cantidad posible de paquetes, sino en retirar de forma selectiva el software comercial y la telemetría innecesaria preservando la estabilidad del sistema. Empieza por el nivel *Recommended*, prueba el dispositivo durante varios días y documenta siempre tus cambios.
