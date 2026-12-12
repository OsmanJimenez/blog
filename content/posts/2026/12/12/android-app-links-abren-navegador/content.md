Si `https://ejemplo.com/ruta/42` se queda en el navegador aunque tengas tu app instalada, no empieces cambiando el enrutador de la app. Primero separa **quién tiene permiso para abrir ese host** de **qué URLs acepta el filtro**. La asociación de Android verifica el dominio y la identidad de la app firmada; la ruta aún debe coincidir con el manifiesto y, donde aplique, con sus reglas dinámicas. La selección del usuario en el dispositivo también cuenta.

Un caso típico: el APK de desarrollo abre los enlaces del entorno de prueba, pero la versión instalada desde Google Play no abre la URL pública. Copiar el archivo JSON de staging tal cual no funcionará si usaste otro `applicationId` o si el certificado del APK que instaló Play no corresponde a la huella publicada. Y puede haber un problema diferente en la misma app: `/rutas/42` sí abre la app, pero `/ruta/42` no coincide con el filtro. El mensaje del usuario es el mismo; el arreglo no.

Los comandos de esta guía corresponden a un dispositivo de prueba propio o autorizado. El ejemplo usa datos ficticios y describe un recorrido de diagnóstico; **no se ejecutó un emulador ni se verificó una app pública**.

## Captura la identidad de lo que realmente instalaste

Anota: versión de Android, origen del APK, `applicationId` instalado, host exacto y URL completa. Luego compara la huella SHA-256 del **certificado de firma del APK distribuido**, no el hash del archivo APK. En una distribución con Play App Signing, la clave de carga que usa CI y la clave con la que Google Play firma lo que se instala pueden ser distintas. Para un APK firmado disponible localmente, puedes consultar sus certificados con la herramienta `apksigner` del SDK. Para el APK distribuido por Google Play, toma la huella de la **clave de firma de la app** de Play Console. Si rotaste una clave, comprueba con qué certificados se firman las versiones que sigues atendiendo y valida cada caso por separado.

Un tip de organización: compara un dispositivo con build de debug y otro con el APK de distribución sin mezclar resultados. Con product flavors, el sufijo del identificador puede cambiar aunque el ícono y el nombre comercial sean iguales. Para desarrollo, dedica un host a esa app de pruebas; no agregues su identidad a la asociación de producción solo para evitar mantener entornos separados.

## Comprueba primero la asociación HTTPS

Descarga la respuesta **sin seguir redirecciones**:

```bash
curl -sS -D cabeceras.txt -o assetlinks.json \
  https://ejemplo.com/.well-known/assetlinks.json
python -m json.tool assetlinks.json
```

En el host real espera un 200, un documento JSON con el tipo `application/json`, accesible sin login y sin redirigir. Si el hosting responde con el HTML de su SPA u ofrece un 301 hacia `www`, resuelve primero el alojamiento: que el enlace «termine funcionando en el navegador» no comprueba ese endpoint. Si hay varios nombres legítimos, verifica el archivo para cada host declarado y prueba cada uno por separado. No subas nada a un host que no administras.

```json
[
  {
    "relation": ["delegate_permission/common.handle_all_urls"],
    "target": {
      "namespace": "android_app",
      "package_name": "dev.ejemplo.rutas",
      "sha256_cert_fingerprints": ["REEMPLAZAR_POR_LA_HUELLA_SHA256_DEL_CERTIFICADO"]
    }
  }
]
```

El valor de muestra para la huella **no es válido**; reemplázalo por la huella real, con los pares hexadecimales separados por dos puntos. La relación no significa que la app deba capturar todas las rutas del sitio: el filtro del manifiesto delimita lo que el dispositivo considera y, en Android compatible, las reglas dinámicas pueden restringir/ajustar dentro de ese alcance, no ampliarlo más allá de lo estático. Si solo quieres `/ruta/…`, empieza con un alcance deliberado, no con declarar el sitio entero sin distinguir navegación web útil.

```xml
<intent-filter android:autoVerify="true">
  <action android:name="android.intent.action.VIEW" />
  <category android:name="android.intent.category.DEFAULT" />
  <category android:name="android.intent.category.BROWSABLE" />
  <data android:scheme="https"
        android:host="ejemplo.com"
        android:pathPrefix="/ruta/" />
</intent-filter>
```

Este fragmento va en la actividad apropiada del manifiesto, no reemplaza sus demás ajustes. Si combinas varios elementos `data` en el mismo filtro, Android combina sus atributos: podría aceptar pares de host y ruta que nunca quisiste mezclar. Si dos destinos tienen alcance diferente, usa filtros separados y comprueba cada URL esperada. Para el diagnóstico, inspecciona el **manifiesto fusionado del APK**, no solo el archivo fuente del módulo principal.

## Mira qué resolvió Android sin obligarlo a abrir tu app

En una versión reciente de Android y con el dispositivo conectado, consulta el estado verificado. La revérificación no siempre responde de inmediato; vuelve a consultar tras darle tiempo y con conectividad real.

```bash
adb shell pm verify-app-links --re-verify dev.ejemplo.rutas
adb shell pm get-app-links dev.ejemplo.rutas
adb shell am start -a android.intent.action.VIEW \
  -c android.intent.category.BROWSABLE \
  -d 'https://ejemplo.com/ruta/42'
```

No añadas un componente explícito ni restrinjas el inicio al paquete: eso elude la elección que quieres observar. Luego prueba una URL que **debe seguir en web**, por ejemplo `https://ejemplo.com/ayuda`. Android 17 y posteriores documentan `am start --debug-link` para inspeccionar filtros y candidatos; usa primero el flujo común y agrega ese diagnóstico solo si tu dispositivo ofrece la opción. No borres datos del dispositivo para «refrescar» la asociación. Si necesitas empezar sin preferencias heredadas, usa un emulador o perfil de prueba desechable y registra sus ajustes.

Interpreta el punto donde se separan los resultados:

| Observación | Qué revisar a continuación |
| --- | --- |
| El dominio no está verificado | Respuesta HTTPS exacta, huella y nombre de paquete de la variante instalada |
| Dominio verificado, pero ninguna URL entra | Preferencias de «Abrir enlaces compatibles», filtro fusionado, prueba fuera del navegador |
| Una ruta compatible entra y otra no | Prefijo, host, reglas dinámicas y caso de prueba negativo |
| Abre la app y muestra la pantalla equivocada | Resolución interna tras el intent, no assetlinks |
| Un tap en determinada app no abre la app, pero ADB sí | Prueba el origen real del clic; un navegador embebido puede tratar el enlace de otro modo |

Si el analizador de rutas de una app Angular/Ionic recibe una URL válida y sigue mostrando la portada, verifica arranque en frío y app ya abierta por separado. En frío la navegación puede llegar antes de que exista el router; en caliente un manejador duplicado puede intentar consumirla dos veces. Este bug aparece **después** de que Android eligió la aplicación: no se corrige agregando huellas al JSON. Mantén enlaces web como fallback y valida a qué ruta permitida se traduce cada intent, sin hacer que abrir un enlace dé por probada la autenticación del lector.

## Acepta tanto lo que abre como lo que no debería abrir

Arma una matriz corta: versión de tienda y APK de desarrollo; host público y de pruebas; URL positiva y negativa; arranque frío y app abierta. Compara al menos un gesto fuera del navegador con el origen de clic que más reportan tus usuarios. Un resultado positivo aislado puede ocultar que la app es demasiado agresiva y secuestra la ayuda o que solo funciona por una preferencia seleccionada manualmente en el móvil de quien desarrolla. Escribe cuándo esperas que permanezca en web y convierte ese recorrido en otro criterio de aceptación.

## Dos síntomas que muchas veces terminan en el ticket equivocado

**La misma ficha funciona desde un mensaje, no desde la barra de direcciones.** Pegar una URL en la barra no es lo mismo que activar un enlace desde otra app. Prueba un toque desde tu superficie real: notas o mensajes propios, un navegador embebido controlado y la app que más reporta el problema, sin publicar enlaces de prueba a terceros. ADB sirve como control del resolvedor, pero no reproduce las políticas de la superficie que emite el clic. Si tu sitio ofrece una ventana intermedia o redirecciona a otro host, prueba el enlace que realmente se abre y su destino; un enlace final correcto no prueba que la primera URL haya activado App Links.

**El equipo ve verificado el host, pero los usuarios de tienda nunca fueron migrados a la nueva ruta.** Puedes tener todo correcto en una build de desarrollo con filtro reciente y tener distribuida una versión que solo admite un prefijo anterior. Consulta el manifiesto de la versión que reporta el fallo, no el de la rama actual. Para una ruta pública que deba funcionar con app antigua, mantén un fallback web útil. Si las reglas dependen de la versión de Android, confirma en qué dispositivos pueden actualizarse dinámicamente y qué cubre el filtro estático del resto. Evita describir una sola prueba de Android moderno como garantía para todo el parque.

### Qué pones en un reporte que sí se puede resolver

Adjunta el host exacto y una URL de prueba sin credenciales ni parámetros personales, versión de Android y versión de aplicación, origen del APK, estado del dominio y qué abrió cada caso positivo/negativo. Si el problema es intermitente, registra si existía una preferencia elegida previamente para ese dominio. No pegues aquí tokens extraídos de intents o respuestas. Con ese reporte, el dueño del hosting puede comprobar la respuesta JSON, el equipo Android puede cotejar identificadores y firmas, y frontend puede investigar la ruta una vez confirmada la entrega del intent. En ausencia de esa separación, cambiar cualquiera de los tres sitios puede ocultar el fallo en tu emulador y dejarlo vivo en el dispositivo que lo reportó.

Referencias: [solución de problemas oficial de App Links](https://developer.android.com/training/app-links/troubleshoot?hl=es-419), [asociaciones de sitio y reglas dinámicas](https://developer.android.com/training/app-links/configure-assetlinks) y [verificación de App Links](https://developer.android.com/training/app-links/verify-applinks).
