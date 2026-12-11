Un teléfono Android antiguo que ya no sirve como dispositivo principal sigue integrando una pantalla táctil de alta densidad, conectividad Wi-Fi y Bluetooth, cámaras, micrófono, altavoces y un procesador ARM de bajo consumo que gasta menos de 3 vatios en operación continua. En lugar de dejarlo olvidado en un cajón, puedes convertirlo en un **panel domótico de pared, una cámara IP local, un reproductor multimedia dedicado, un microservidor Linux con Termux, un mando inalámbrico para el ordenador, una consola retro o un banco real de pruebas web y PWA**.

La clave para que el proyecto funcione sin frustraciones no consiste en instalarle diez cosas a la vez, sino en **asignarle una única función dedicada**, limpiar el sistema al máximo y aplicar dos reglas obligatorias de seguridad: proteger la batería frente a la carga continua 24/7 y aislar el equipo si su versión de Android dejó de recibir parches de seguridad.

## Preparación base antes de reciclar cualquier teléfono

Independientemente del proyecto que elijas, dedica diez minutos a preparar el hardware para que sea estable y no desperdicie memoria RAM en tareas heredadas:

1. **Restablecimiento de fábrica y perfil mínimo**: borra tus cuentas personales, aplicaciones bancarias, correos y fotografías. Un teléfono reciclado que permanece encendido en casa no debe guardar acceso a tus credenciales principales.
2. **Eliminación de bloatware y servicios innecesarios**: retira o deshabilita las apps preinstaladas del fabricante y de la operadora siguiendo nuestra guía para [eliminar aplicaciones preinstaladas de Android sin root](/posts/eliminar-bloatware-android-sin-root/). En teléfonos con 2 o 3 GB de RAM, esta limpieza marca la diferencia entre una interfaz fluida y bloqueos constantes.
3. **Instala solo software ligero y verificado**: si prefieres no iniciar sesión con tu cuenta de Google, utiliza [F-Droid, Droid-ify u Obtainium](/posts/mejores-alternativas-google-play-store-android/) para instalar únicamente la herramienta de tu proyecto.

## Mapa rápido: qué proyecto encaja con tu teléfono

| Proyecto | Android mínimo recomendado | RAM sugerida | Software principal | Conexión continua requerida |
| :--- | :--- | :--- | :--- | :--- |
| **Panel de domótica** | Android 8+ | 2 GB | Home Assistant Companion / Fully Kiosk Browser | Sí (Wi-Fi + carga controlada) |
| **Cámara IP en red local** | Android 7+ | 2 GB | IP Webcam / AlfredCamera | Sí (Wi-Fi + carga controlada) |
| **Estación multimedia / audio** | Android 8+ | 2 GB | Jellyfin / Kodi / Symfonium | Solo al reproducir |
| **Servidor Linux ligero** | Android 7+ | 3 GB | Termux (desde GitHub/F-Droid) | Sí (Wi-Fi + carga controlada) |
| **Mando remoto y trackpad PC** | Android 7+ | 2 GB | KDE Connect / Unified Remote | Solo en uso |
| **Consola portátil retro** | Android 8+ | 2–4 GB | RetroArch / PPSSPP / DuckStation | No (funciona offline) |
| **Banco de pruebas web y PWA** | Android 9+ | 3 GB | Chrome + ADB Remote Debugging | Por USB o Wi-Fi |

## 1. Panel de control domótico para Home Assistant

Uno de los usos más rentables para un teléfono o tableta antigua es fijarlo en un soporte de escritorio o en la pared como consola fija para controlar luces, enchufes inteligentes, clima y sensores de tu hogar.

- **[Home Assistant Companion](https://www.home-assistant.io/integrations/mobile_app/)**: ideal si buscas una puesta en marcha gratuita e inmediata; además de mostrar tus paneles (*dashboards*), expone el nivel de batería, el estado de carga y sensores del propio teléfono hacia Home Assistant.
- **[Fully Kiosk Browser](https://www.fully-kiosk.com/)**: la opción más sólida para uso en modo quiosco. Permite bloquear la interfaz en pantalla completa, evitar que el sistema apague la aplicación y **despertar la pantalla automáticamente usando la cámara frontal** cuando detecta que alguien se acerca, reduciendo el desgaste del panel OLED/LCD.

## 2. Cámara de vigilancia IP en red local

Si necesitas vigilar una entrada, una impresora 3D en funcionamiento o a tus mascotas mientras trabajas en otra habitación, el sensor óptico de un smartphone de hace cinco años supera con facilidad la nitidez de muchas cámaras económicas de vigilancia.

- **IP Webcam (enfoque 100 % local y privado)**: convierte el teléfono en un servidor de vídeo MJPEG/RTSP accesible únicamente desde tu red doméstica. Puedes integrar el flujo directamente en **Home Assistant**, **Frigate** o abrirlo en VLC desde cualquier equipo de la red sin subir vídeo a servidores de terceros.
- **AlfredCamera (enfoque rápido en la nube)**: si no administras servidor local ni VPN doméstica y solo necesitas ver la cámara desde fuera de casa en dos minutos, ofrece detección de movimiento y audio bidireccional en su plan gratuito (con funciones avanzadas de pago).

:::tip
Para evitar sobrecalentamiento al transmitir vídeo de forma prolongada, baja la resolución de salida a **720p** y limita la tasa a **10–15 fotogramas por segundo**. Para vigilancia o monitoreo de impresoras 3D es más que suficiente y reduce drásticamente la temperatura del sensor y el tráfico Wi-Fi.
:::

## 3. Reproductor multimedia y estación de música dedicada

Un teléfono antiguo conectado por cable de 3,5 mm (jack de audio) o Bluetooth a unos altavoces activos se convierte en una excelente estación de música o podcasts que no interrumpe tu teléfono principal con notificaciones ni agota su batería.

- **[Jellyfin](https://jellyfin.org/)**: si mantienes una biblioteca propia de música, audiolibros o películas en un NAS o PC local, la app oficial de Jellyfin (o clientes especializados de audio como **Symfonium**) ofrece reproducción fluida sin suscripciones.
- **Kodi**: excelente si tu teléfono soporta salida de vídeo por USB-C a HDMI o si lo utilizas como reproductor independiente con archivos almacenados en una tarjeta microSD de gran capacidad.

## 4. Microservidor local ligero con Termux (sin root)

**[Termux](https://github.com/termux/termux-app)** proporciona un entorno de terminal Linux completo en espacio de usuario de Android, sin necesidad de rootear el dispositivo. Con un consumo eléctrico mínimo, un smartphone antiguo con 3 o 4 GB de RAM puede ejecutar servicios locales sorprendentemente útiles:

- Acceso remoto por **OpenSSH** para lanzar tareas programadas o respaldos ligeros.
- Scripts en **Python** o **Node.js** para monitorizar páginas, enviar alertas por webhook o recolectar métricas de red local.
- Un servidor de archivos estáticos o documentación interna en la red doméstica (por ejemplo, con `caddy` o `python -m http.server`).

```bash title="Configuración mínima de servidor SSH y entorno Python en Termux"
# Instalar desde GitHub o F-Droid (NO usar la versión obsoleta de Play Store)
pkg update && pkg upgrade -y
pkg install openssh python termux-services -y

# Definir contraseña para acceso SSH y arrancar el demonio en el puerto 8022
passwd
sshd

# Evitar que Android suspenda la CPU mientras el servidor está activo
termux-wake-lock
```

:::warning
Instala **Termux exclusivamente desde F-Droid o desde los lanzamientos oficiales de GitHub** (`github.com/termux/termux-app`). La versión histórica que permaneció durante años en Google Play Store quedó obsoleta y sus repositorios de paquetes dejaron de funcionar.
:::

## 5. Control remoto, trackpad inalámbrico y panel de accesos para tu PC

Si conectas tu ordenador a un televisor del salón o haces presentaciones con frecuencia, el teléfono reciclado puede vivir sobre la mesa como mando multimedia y teclado auxiliar.

**[KDE Connect](https://kdeconnect.kde.org/)** (100 % open source y multiplataforma para Linux, Windows y macOS) permite usar la pantalla táctil como ratón/trackpad preciso, controlar el volumen y la reproducción de vídeos, pasar diapositivas, compartir el portapapeles al instante y lanzar comandos personalizados en el ordenador con un solo toque. Como alternativa orientada específicamente a controles preconfigurados por aplicación (VLC, Spotify, PowerPoint, apagado del sistema), **Unified Remote** sigue siendo una opción gratuita muy práctica.

## 6. Consola portátil dedicada para emulación retro

La emulación de consolas clásicas de 8, 16 y 32 bits (Game Boy Advance, SNES, Mega Drive, PlayStation 1 e incluso PSP) exige muy pocos recursos y funciona completamente sin conexión a internet. Al dedicar un teléfono antiguo exclusivamente a jugar —emparejado con un mando Bluetooth o un mando telescópico USB-C—, evitas ocupar gigabytes de almacenamiento en tu teléfono diario y juegas sin interrupciones.

Puedes consultar la lista de núcleos, emuladores oficiales y *frontends* compatibles en nuestra guía de [los mejores emuladores de consolas para Android](/posts/mejores-emuladores-consolas-android/).

## 7. Dispositivo físico para pruebas web, PWA y depuración ADB

Si desarrollas sitios web o aplicaciones progresivas, el modo responsivo del navegador de escritorio nunca reproduce con exactitud las limitaciones de memoria, el rendimiento de JavaScript en CPUs modestas ni el comportamiento real de instalación en Android. Un teléfono antiguo es un banco de pruebas valiosísimo:

- Conecta el equipo por USB y abre `chrome://inspect/#devices` en Chrome de escritorio siguiendo la documentación oficial de [Chrome DevTools Remote Debugging](https://developer.chrome.com/docs/devtools/remote-debugging/).
- Comprueba el comportamiento real de caché, almacenamiento local y Service Workers en aplicaciones como las que analizamos en [cómo construir aplicaciones web útiles sin backend ni base de datos](/posts/aplicaciones-web-utiles-sin-backend-ni-base-de-datos/).
- Diagnostica fallos reales de manifiesto o eventos de instalación en hardware móvil real apoyándote en nuestra guía sobre [por qué una PWA no muestra el botón de instalación](/posts/por-que-mi-pwa-no-muestra-boton-instalacion/).

## Precauciones críticas de batería y seguridad en equipos antiguos

Reutilizar hardware viejo en funcionamiento continuo implica dos riesgos reales que conviene prevenir desde el primer día:

### 1. Riesgo de hinchazón de batería en carga continua 24/7

Mantener una batería de iones de litio al 100 % de carga conectada a la corriente durante meses acelera su degradación química y puede provocar que **la batería se hinche**, deformando la pantalla y creando un riesgo térmico.

- **Solución recomendada sin root**: conecta el cargador del teléfono a un **enchufe inteligente** gestionado desde Home Assistant (o una rutina temporizada). Configura una automatización sencilla que corte la corriente cuando el nivel de batería reporte **80 %** y vuelva a encender el enchufe cuando baje al **30 %**.
- **Inspección visual periódica**: revisa cada pocas semanas que la tapa trasera y la pantalla permanezcan completamente planas y sin calentamiento anómalo.

:::caution
Si un teléfono antiguo ya presenta la batería hinchada, la pantalla ligeramente despegada o se calienta en exceso en reposo, **no lo utilices enchufado de forma desatendida**. Llévalo a un punto limpio de reciclaje electrónico o reemplaza la batería antes de darle un nuevo uso.
:::

### 2. Aislamiento de red si Android ya no recibe parches

Muchos teléfonos con cuatro o cinco años de antigüedad permanecen congelados en Android 9, 10 u 11 sin actualizaciones de seguridad. Para reducir su superficie de ataque:

- No almacenes cuentas personales, contraseñas ni sesiones activas de servicios sensibles en ese dispositivo.
- Si el teléfono actúa como cámara IP o panel domótico, ubícalo en una **red Wi-Fi de invitados o VLAN IoT** sin salida innecesaria a internet (comunicándose únicamente con tu servidor local).
- Mantén actualizado al menos el navegador (o WebView) y las aplicaciones activas del proyecto; si el uso no requiere red (como consola retro o reproductor offline), déjalo directamente en **modo avión**.
