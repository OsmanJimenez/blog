El ecosistema de emulación en Android ha madurado hasta cubrir con gran fidelidad desde sistemas de 8 y 16 bits hasta consolas portátiles y domésticas de sexta y séptima generación. Para la mayoría de usuarios en 2026, la configuración óptima combina **RetroArch** para sistemas clásicos hasta 32 bits junto con **emuladores independientes especializados** para hardware más exigente: **DuckStation** (PS1), **PPSSPP** (PSP), **melonDS** (Nintendo DS), **Dolphin** (GameCube y Wii), **NetherSX2** (PS2), **Azahar** (Nintendo 3DS) y **Vita3K** (PS Vita).

Esta guía técnica funciona como catálogo de referencia actualizado: detalla qué emulador elegir para cada consola, el estado real de los proyectos tras los cierres de AetherSX2 y Citra, los requisitos de hardware y GPU necesarios para jugar sin tirones, cómo configurar mandos Bluetooth o USB-C con mínima latencia y qué *frontends* convierten el teléfono en una consola portátil coherente.

:::note
Los emuladores son software legítimo de preservación y ejecución que no incluye juegos ni archivos propietarios del sistema (*BIOS* o *firmware*). Todos los enlaces de esta guía apuntan exclusivamente a los sitios web y repositorios oficiales de los desarrolladores; utiliza únicamente copias de seguridad volcadas de tus propios cartuchos, discos y consolas.
:::

## Matriz rápida: qué emulador elegir para cada consola

La elección entre un núcleo dentro de RetroArch o una aplicación independiente depende de la complejidad de la consola. A partir de PlayStation 1 y Nintendo DS, los emuladores dedicados suelen ofrecer mejores menús táctiles, actualizaciones más rápidas de renderizado Vulkan y menor sobrecarga de configuración.

| Consola / Sistema | Emulador recomendado | Tipo | Nivel de hardware mínimo sugerido | Fuente oficial principal |
| :--- | :--- | :--- | :--- | :--- |
| **NES, SNES, GB/GBC/GBA, Mega Drive, Arcade** | **RetroArch** (núcleos *mGBA*, *Snes9x*, *FBNeo*, *Genesis Plus GX*) | Multiconsola | Cualquier Android de gama de entrada | [retroarch.com](https://www.retroarch.com/) |
| **PlayStation 1 (PS1)** | **DuckStation** | Dedicado | Gama baja / media (64 bits) | [duckstation.org](https://www.duckstation.org/) |
| **Nintendo DS / DSi** | **melonDS** | Dedicado | Gama baja / media | [melonds.kuribo64.net](https://melonds.kuribo64.net/) |
| **PlayStation Portable (PSP)** | **PPSSPP** | Dedicado | Gama baja / media (mejor con Vulkan) | [ppsspp.org](https://www.ppsspp.org/) |
| **GameCube y Wii** | **Dolphin** | Dedicado | Gama media-alta (Snapdragon 7+/8 o equivalente) | [dolphin-emu.org](https://dolphin-emu.org/) |
| **PlayStation 2 (PS2)** | **NetherSX2** | Dedicado (parche comunitario) | Gama media-alta / alta | [GitHub NetherSX2-patch](https://github.com/Trixarian/NetherSX2-patch) |
| **Nintendo 3DS** | **Azahar** | Dedicado | Gama media-alta / alta (Vulkan recomendado) | [azahar-emu.org](https://azahar-emu.org/) |
| **PlayStation Vita** | **Vita3K** | Dedicado (experimental) | Gama alta (preferiblemente GPU Adreno) | [vita3k.org](https://vita3k.org/) |

## RetroArch: el estándar para 8, 16 y 32 bits

[RetroArch](https://www.retroarch.com/) no es un emulador único, sino una interfaz unificada basada en la API *libretro* que ejecuta "núcleos" (*cores*) especializados para decenas de consolas. Su ventaja decisiva es la consistencia: configuras una sola vez tu mando, los accesos rápidos de guardado instantáneo, los filtros CRT (*shaders*), la reducción de latencia (*Run-Ahead*) y la sincronización de logros con RetroAchievements, y esos ajustes aplican a toda tu biblioteca retro.

### Núcleos esenciales recomendados en Android

- **Game Boy / Game Boy Color**: *SameBoy* (máxima precisión) o *Gambatte* (muy ligero en dispositivos antiguos).
- **Game Boy Advance**: *mGBA*.
- **Super Nintendo (SNES)**: *Snes9x - Current*.
- **Mega Drive / Master System / Game Gear**: *Genesis Plus GX*.
- **Nintendo 64**: *Mupen64Plus-Next* (usando el renderizador GLideN64 o ParaLLEl-RDP según potencia).
- **Arcade (CPS1/2/3, Neo Geo)**: *FinalBurn Neo (FBNeo)*.

:::tip
Descarga siempre la versión **APK de 64 bits (`aarch64`) directamente desde el sitio oficial de RetroArch** (o gestiónala mediante Obtainium) en lugar de usar la edición desactualizada de Google Play Store. La versión oficial incluye acceso completo al actualizador de núcleos en línea y mantiene compatibilidad con los cambios recientes de almacenamiento en Android.
:::

## DuckStation: la referencia indiscutible para PlayStation 1

[DuckStation](https://www.duckstation.org/) domina la emulación de PlayStation original por su equilibrio entre fidelidad y mejoras visuales modernas. En teléfonos incluso modestos permite escalar la resolución interna a 3x o 4x sin caídas de fotogramas, pero su función más apreciada es **PGXP (*Parallel/Precision Geometry Transform Pipeline*)**, que corrige el característico temblor de polígonos y la distorsión de texturas propios del hardware de 1994 sin alterar la dirección artística original.

Para obtener el mejor resultado, selecciona el backend gráfico **Vulkan** cuando tu GPU lo soporte correctamente, habilita el caché de discos en formato comprimido **CHD** (que reduce drásticamente el tamaño frente a `.bin/.cue` sin pérdida de calidad) y aporta el archivo BIOS correspondiente a la región de tus copias.

## PPSSPP: rendimiento sobresaliente en PlayStation Portable

[PPSSPP](https://www.ppsspp.org/) es uno de los proyectos más optimizados de toda la historia de la emulación móvil. Escrito con una atención obsesiva al rendimiento, logra ejecutar prácticamente todo el catálogo de PSP a resolución nativa o multiplicada (hasta 4x–5x) en teléfonos de gama media y equipos reciclados de hace varios años.

Entre sus funciones clave destacan el filtrado anisotrópico, el reemplazo de texturas en alta definición, los estados de guardado rápidos y el soporte de multijugador ad-hoc emulado en red local. Su versión gratuita es completa y carece de limitaciones funcionales; *PPSSPP Gold* existe únicamente como vía de apoyo económico al desarrollo.

## melonDS: precisión moderna para Nintendo DS y DSi

Durante años el ecosistema de Nintendo DS en Android dependió de soluciones cerradas. Hoy, **[melonDS](https://melonds.kuribo64.net/)** se ha consolidado como la alternativa abierta de referencia gracias a su fidelidad de hardware, soporte de modo DSi, emulación de conectividad Wi-Fi local y, especialmente en teléfonos modernos con pantallas alargadas, su flexibilidad para diseñar **disposiciones personalizadas de doble pantalla** (una grande y una secundaria, lado a lado o adaptadas a dispositivos plegables).

Además, ofrece renderizado OpenGL/Software seleccionable para corregir efectos 2D complejos y permite asignar un botón físico del mando para intercambiar instantáneamente la pantalla principal y la secundaria en juegos que alternan el protagonismo entre ambos paneles.

## Dolphin: GameCube y Wii con madurez de escritorio

[Dolphin](https://dolphin-emu.org/) lleva a Android la misma base de código que su versión de PC, ofreciendo un nivel de compatibilidad y precisión excepcional para GameCube y Wii. Sin embargo, aquí el hardware comienza a marcar una diferencia clara: la emulación de procesadores PowerPC y los efectos de sombreado complejos requieren un SoC solvente.

Para evitar tirones al compilar *shaders* durante la partida, entra en *Ajustes gráficos > Compilación de shaders* y selecciona **Híbrido (Ubershaders)** o **Saltar dibujado** (*Skip Drawing*), siempre priorizando el motor **Vulkan**. En juegos de Wii, Dolphin permite mapear el puntero del Wii Remote al stick derecho o al giroscopio del teléfono, además de configurar perfiles de mando por juego individual.

## NetherSX2: el estado actual de PlayStation 2 tras AetherSX2

La emulación de PlayStation 2 en Android atravesó una etapa turbulenta cuando el desarrollador original de AetherSX2 abandonó el proyecto y publicó una última versión en Play Store con publicidad y restricciones en integraciones con *frontends*.

Actualmente, la solución mantenida por la comunidad es **NetherSX2**, distribuida a través del repositorio [Trixarian/NetherSX2-patch](https://github.com/Trixarian/NetherSX2-patch). En lugar de redistribuir binarios cerrados sin permiso, el proyecto proporciona un **parcheador abierto** que se aplica sobre el APK original de AetherSX2 para:

- Eliminar los anuncios introducidos en la última compilación comercial.
- Restaurar la compatibilidad con lanzadores externos como Daijishō y ES-DE.
- Actualizar la base de datos de correcciones específicas por juego (*GameDB*) y parches de pantalla panorámica (*widescreen*).

A nivel de rendimiento, PS2 exige buena capacidad de CPU mononúcleo y una GPU estable bajo Vulkan. En dispositivos con GPU Mali de gama media conviene reducir la resolución interna a 1.5x o 2x y desactivar el *Hardware Download Mode* en juegos exigentes si aparecen caídas de velocidad.

## Azahar: la continuación oficial de la emulación de Nintendo 3DS

Tras el cierre de Citra en 2024 surgieron varios forks temporales, entre ellos Lime3DS y el fork de PabloMK7. En lugar de fragmentar el desarrollo, ambos equipos unieron esfuerzos para crear **[Azahar](https://azahar-emu.org/)**, que en 2025/2026 se ha consolidado como el sucesor abierto principal para Nintendo 3DS en Android y escritorio.

Azahar aporta mejoras sostenidas en el renderizador **Vulkan**, reducción de microcortes por compilación de *shaders*, gestión más limpia de disposiciones de doble pantalla y soporte para paquetes de texturas personalizadas. Ten en cuenta un cambio importante frente al antiguo Citra: Azahar prioriza formatos estándar sin cifrar y exige que el usuario aporte los datos legítimos de su consola cuando un título requiere archivos de sistema específicos.

## Vita3K: emulación experimental de PlayStation Vita

[Vita3K](https://vita3k.org/) es el único emulador funcional de PlayStation Vita en Android y continúa en desarrollo activo. Aunque una parte notable del catálogo indie y varios títulos 3D ya son jugables con buen rendimiento, su compatibilidad sigue siendo más irregular que la de PPSSPP o Dolphin.

Para obtener resultados aceptables en Android es muy recomendable contar con un procesador **Snapdragon con GPU Adreno** capaz de cargar controladores personalizados **Turnip (Mesa)** desde los ajustes gráficos de Vita3K, ya que los drivers propietarios de fábrica suelen presentar artefactos visuales en títulos complejos.

## Requisitos de hardware: Snapdragon vs. MediaTek/Exynos y drivers Vulkan

Elegir un dispositivo Android para emulación no depende solo de la puntuación sintética del procesador, sino de la calidad de los **controladores gráficos Vulkan y OpenGL ES**:

- **Gama de entrada o teléfonos antiguos (2–4 GB RAM)**: ideales para RetroArch (8 y 16 bits), DuckStation, melonDS y gran parte del catálogo de PPSSPP. De hecho, convertir un móvil guardado en consola portátil dedicada es uno de los mejores proyectos que detallamos en nuestra guía sobre [cómo reutilizar un teléfono Android antiguo](/posts/como-reutilizar-telefono-android-antiguo/).
- **Gama media moderna (Snapdragon 6/7, Dimensity serie 7000/8000)**: ejecuta con soltura PSP a alta resolución, Dreamcast, GameCube en resolución 1x–2x y buena parte de PS2 y 3DS.
- **Gama alta con GPU Adreno (Snapdragon serie 8)**: la opción más compatible para GameCube/Wii a 2x–3x, PS2 exigente, 3DS y emulación experimental como Vita3K, gracias a la disponibilidad de drivers abiertos **Freedreno/Turnip** que corrigen errores que los controladores OEM ignoran.

:::warning
El estrangulamiento térmico (*thermal throttling*) suele ser el mayor enemigo de la emulación pesada en teléfonos delgados. Si un juego de PS2 o GameCube arranca a 60 FPS y cae a 35 FPS a los diez minutos, el cuello de botella no es la potencia pico del chip, sino la disipación de calor: baja una escala la resolución interna o activa un perfil térmico moderado.
:::

## Mandos físicos: Bluetooth frente a USB-C telescópicos

Los controles táctiles en pantalla resultan aceptables en RPGs por turnos, pero frustrantes en plataformas, acción o juegos con gatillos traseros. Existen dos formatos principales:

1. **Mandos telescópicos con conexión directa USB-C** (como las gamas Backbone, GameSir G8 o Razer Kishi): transforman el teléfono en una consola portátil ergonómica, eliminan la latencia inalámbrica de Bluetooth y no necesitan recargar batería propia porque se alimentan directamente del puerto USB-C (muchos incluyen carga *pass-through*).
2. **Mandos Bluetooth tradicionales** (Xbox Wireless, DualSense, 8BitDo): ofrecen mayor comodidad en sesiones largas sobre soporte de mesa y compatibilidad nativa en Android modernos, con la única precaución de configurar el mando en modo **XInput** (cuando el fabricante lo permita) para que todos los emuladores reconozcan los gatillos analógicos sin remapeos manuales.

## Frontends recomendados: Daijishō y ES-DE

Cuando instalas cinco o seis emuladores independientes, abrir cada app por separado rompe la experiencia de consola. Un *frontend* actúa como biblioteca centralizada: escanea tus carpetas por plataforma, descarga carátulas, sinopsis y capturas, y lanza automáticamente el emulador correcto al pulsar sobre un juego.

- **[Daijishō](https://github.com/TapiocaFox/Daijishou)**: gratuito, ligero y diseñado específicamente para Android. Destaca por su configuración rápida, su navegación cómoda tanto táctil como con mando y su excelente integración con RetroArch, DuckStation, PPSSPP, Dolphin, NetherSX2 y melonDS.
- **[ES-DE (EmulationStation Desktop Edition)](https://es-de.org/)**: orientado a quienes buscan una estética de consola pulida con temas visuales avanzados y scraping de vídeos de previsualización. Se distribuye en Android mediante canales oficiales (Patreon/descarga directa) y requiere respetar su estructura estricta de carpetas, a cambio de una presentación visual difícil de igualar.

## Cómo mantener tus emuladores actualizados sin fricción

Muchos de los mejores emuladores de Android publican sus compilaciones más recientes directamente en **GitHub Releases** antes de llegar a Google Play (o directamente no se publican en Play Store, como ocurre con las compilaciones completas de RetroArch, Azahar Vanilla o Vita3K). En lugar de revisar cada proyecto a mano, puedes registrar sus repositorios oficiales siguiendo nuestro tutorial para [instalar y actualizar aplicaciones de GitHub automáticamente con Obtainium](/posts/instalar-actualizar-apk-github-automaticamente-android-obtainium/), manteniendo tus copias de seguridad y partidas guardadas intactas mientras recibes cada mejora de rendimiento el mismo día de su lanzamiento.
