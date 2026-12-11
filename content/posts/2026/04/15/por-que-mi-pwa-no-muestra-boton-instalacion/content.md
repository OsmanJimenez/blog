Si tu aplicación web tiene un archivo `manifest.webmanifest`, funciona sobre HTTPS y aun así **no aparece el icono de instalación ni se dispara `beforeinstallprompt`**, casi siempre la causa está en uno de estos seis bloqueos concretos:

1. **Estás probando en Safari (iOS/macOS) o Firefox:** ninguno de los dos soporta el evento `beforeinstallprompt`; la instalación en iOS es estrictamente manual desde el menú *Compartir → Añadir a pantalla de inicio*.
2. **La PWA ya está instalada en el dispositivo** (o el usuario cerró el banner recientemente y el navegador aplicó enfriamiento temporal).
3. **El manifest tiene un error de sintaxis, MIME incorrecto o le falta un campo obligatorio** (`name`/`short_name`, `start_url` del mismo origen, `display` válido o un icono `"any"` de al menos `192×192` px).
4. **Los iconos referenciados devuelven 404, tienen tamaño real distinto al declarado o usan solo `purpose: "maskable"` sin un icono `"any"`.**
5. **Contexto no seguro:** certificados autofirmados con advertencia, contenido mixto o acceso por IP local distinta a `localhost`/`127.0.0.1`.
6. **El listener de `beforeinstallprompt` se registró demasiado tarde** (después de que el navegador ya emitió el evento durante la carga inicial).

## Instalación manual frente a `beforeinstallprompt`

Conviene separar dos mecanismos que suelen confundirse:

- **Instalación manual desde el navegador:** disponible en Chrome, Edge, Safari iOS/macOS y navegadores móviles cuando el sitio cumple los criterios básicos (o incluso como acceso directo en navegadores que permiten instalar cualquier sitio).
- **Prompt programático (`beforeinstallprompt`):** API no estándar soportada principalmente en navegadores basados en Chromium (Chrome, Edge, Brave, Samsung Internet). Permite interceptar el diálogo nativo y mostrar un botón propio dentro de tu interfaz.

## El requisito obsoleto del Service Worker

Muchos artículos antiguos todavía repiten que Chrome exige un Service Worker con un manejador `fetch` para permitir la instalación. **Ese requisito fue eliminado por Chrome** (desde Chrome 108 en Android y Chrome 112 en escritorio) porque incentivaba a los desarrolladores a registrar manejadores `fetch` vacíos (*no-op*) que degradaban el rendimiento.

Hoy un Service Worker **no es obligatorio para que Chrome considere instalable una PWA**, aunque sigue siendo indispensable si deseas funcionamiento offline real, caché controlada o notificaciones push.

## Criterios actuales por navegador y sistema operativo

| Navegador / Plataforma | Soporta `beforeinstallprompt` | Cómo instala el usuario | Requisito clave |
|---|---|---|---|
| **Chrome / Edge (Escritorio y Android)** | Sí | Icono en barra de direcciones, menú o botón propio | HTTPS + Manifest válido + heurística de interacción |
| **Safari (iOS / iPadOS)** | No | Botón *Compartir → Añadir a pantalla de inicio* | HTTPS + Manifest / meta etiquetas Apple + icono |
| **Safari (macOS Sonoma+)** | No | *Archivo → Añadir al Dock* | Funciona incluso sin manifest completo |
| **Firefox (Android)** | No | Menú del navegador → *Instalar* | HTTPS + Manifest válido |
| **Firefox (Escritorio)** | No | No ofrece instalación nativa de PWAs estándar | — |

## Árbol rápido de diagnóstico

```text
¿El botón personalizado no aparece?
├── ¿Estás en Safari o Firefox?
│   └── SÍ → `beforeinstallprompt` nunca se disparará. Muestra guía manual contextual.
└── NO (Chromium) → Abre DevTools → Application → Manifest
    ├── ¿Aparecen errores o advertencias en "Installability"?
    │   └── SÍ → Corrige el campo exacto (icono 192/512, start_url, display, HTTPS).
    └── NO → ¿La app ya está instalada o en modo standalone?
        ├── SÍ → Chrome suprime el evento. Compruébalo en chrome://apps.
        └── NO → ¿Registraste el listener antes del render tardío / hidratación?
            ├── NO → Mueve el listener al arranque temprano del documento.
            └── SÍ → Verifica heurística de interacción (interacción real del usuario, no modo incógnito).
```

:::note
En **modo incógnito** o perfiles invitados de Chrome, el navegador suele deshabilitar la instalación de PWAs y no emitirá `beforeinstallprompt`. Prueba siempre en una ventana normal.
:::

## Manifest mínimo válido y verificado

```json title="public/manifest.webmanifest"
{
  "id": "/",
  "name": "Mi Aplicación Web",
  "short_name": "MiApp",
  "start_url": "/?source=pwa",
  "scope": "/",
  "display": "standalone",
  "background_color": "#101217",
  "theme_color": "#2F50E5",
  "icons": [
    {
      "src": "/icons/icon-192.png",
      "sizes": "192x192",
      "type": "image/png",
      "purpose": "any"
    },
    {
      "src": "/icons/icon-512.png",
      "sizes": "512x512",
      "type": "image/png",
      "purpose": "any"
    },
    {
      "src": "/icons/icon-maskable-512.png",
      "sizes": "512x512",
      "type": "image/png",
      "purpose": "maskable"
    }
  ]
}
```

Asegúrate de enlazarlo en `<head>` con `<link rel="manifest" href="/manifest.webmanifest">` y servirlo con `Content-Type: application/manifest+json`. Si el sitio requiere cookies de sesión para descargar el manifest, agrega `crossorigin="use-credentials"`.

## Capturar `beforeinstallprompt` sin perder el evento

El error más frecuente en SPAs es registrar el listener dentro de un componente que se monta tarde. Captúralo a nivel global y expón el estado a tu botón de UI:

```typescript title="src/lib/pwa-install.ts"
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;

export function initInstallListener(onAvailable: () => void): void {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    onAvailable();
  });

  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
  });
}

export async function triggerInstall(): Promise<"accepted" | "dismissed" | "unavailable"> {
  if (!deferredPrompt) return "unavailable";
  await deferredPrompt.prompt();
  const { outcome } = await deferredPrompt.userChoice;
  deferredPrompt = null;
  return outcome;
}
```

## Alternativa limpia cuando el navegador no soporta el prompt

Nunca muestres un botón "Instalar" roto que no hace nada al pulsarlo. Si `beforeinstallprompt` no se ha disparado:

1. Comprueba si ya se está ejecutando instalada con `window.matchMedia("(display-mode: standalone)").matches`. Si es `true`, oculta cualquier invitación de instalación.
2. En iOS Safari, detecta de forma discreta si el usuario abre un menú de ayuda de instalación y muestra los dos pasos nativos (*Compartir → Añadir a pantalla de inicio*), sin banners intrusivos que tapen la pantalla.

## Errores frecuentes al depurar

- **Declarar `"purpose": "any maskable"` en un mismo icono:** aunque es técnicamente válido, suele provocar recortes feos en Android; es mejor separar un icono `"any"` y otro `"maskable"` con margen de seguridad.
- **Usar solo SVG como icono:** Chrome requiere al menos un icono rasterizado (PNG o WebP) de `192×192` o superior para garantizar compatibilidad en todos los lanzadores del sistema operativo.
- **`start_url` con redirección a otro dominio:** la `start_url` debe pertenecer al mismo origen que el documento que referencia el manifest.

La herramienta más confiable sigue siendo **Chrome DevTools → Application → Manifest**: si existe un bloqueo técnico, Chrome indica la causa exacta en tiempo real sin necesidad de adivinar.
