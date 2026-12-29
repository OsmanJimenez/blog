Una aplicación distribuida directamente como APK llega a su versión 1.1. El archivo se descarga correctamente, el gestor de instalación se abre y Android rechaza la actualización. En el teléfono hay proyectos y preferencias guardados. ¿Conviene desinstalar primero la versión anterior? No debería ser la primera medida: quitar una instalación puede provocar la pérdida de sus datos privados y ocultar el defecto que tendrá cualquier otro usuario al actualizar.

Una actualización se decide por los metadatos y la firma que Android reconoce, no por el nombre del APK, su logotipo o la versión que aparece en una tarjeta de una tienda. En un canal que mantiene una clave de firma estable y distribuye APK completos, es posible descartar varios problemas antes de iniciar la instalación.

En esta guía separamos el diagnóstico de identidad, versión y certificado de la prueba de instalación real. Los comandos se basan en Android SDK y Android Debug Bridge. Añadimos una pequeña política de publicación probada con ocho casos sintéticos en Python 3.12.16. Esa prueba verifica decisiones sobre metadatos, no firmas criptográficas ni el instalador de un dispositivo: ambas comprobaciones se deben ejecutar por separado.

## Tres propiedades diferentes

Una tienda o un repositorio de descargas puede etiquetar un archivo como `lector-1.1.apk`. Dentro del archivo, el sistema encuentra información diferente:

| Campo | Función | Riesgo si se modifica involuntariamente |
| --- | --- | --- |
| `applicationId` | Identidad de la aplicación instalada | Se reconoce como otra aplicación |
| `versionCode` | Número entero usado para ordenar versiones | La versión puede resultar anterior o indistinguible para la política de actualización |
| Certificado de firma | Relaciona el APK con la identidad de firma reconocida | Una firma incompatible puede impedir sustituir la app existente |
| `versionName` | Etiqueta legible, por ejemplo 1.1.0 | La UI puede anunciar una versión que no concuerda con el número real |

El identificador de aplicación no es necesariamente el namespace de Kotlin o Java. El sistema utiliza el identificador final incorporado al APK. Si un flavor añade `.debug` o se altera el identificador, una compilación con la misma interfaz visual puede ser otra aplicación para Android.

Por su parte, el número entero no debe confundirse con la etiqueta semántica. Una compilación de versión «2.0» con `versionCode = 7` puede ser anterior a la instalada que tiene `versionCode = 71`. La política de un distribuidor normalmente debe exigir que el número del nuevo lanzamiento sea estrictamente mayor. Android aplica restricciones ante downgrades, mientras que las reglas de promoción comercial de un canal pueden ser aún más estrictas.

La identidad de firma cambia de manera diferente al número de versión. El sistema no puede confiar en una copia arbitraria de un paquete simplemente porque declara un identificador ya usado. Esto es una protección importante contra reemplazos no autorizados.

En términos prácticos, para una app con firma estable: comprueba los tres campos sobre **los artefactos finales**. No te limites a mirar un archivo Gradle del repositorio, porque flavors, tareas de build o distribución pueden alterar la salida.

## Paso 1: recordar el APK que ya se distribuyó

La referencia de comparación debe provenir del canal correcto, no de cualquier build viejo. Si el usuario instaló una versión de una tienda, y la referencia local procede de un APK debug, se podrían comparar dos líneas de publicación distintas.

Idealmente, cada release anterior conserva un APK verificable, un manifiesto con su número de versión y el SHA-256 de los bytes descargables, y evidencia de su certificado público. Para diagnosticar una instalación propia en un teléfono de pruebas, Android Debug Bridge permite consultar la ruta del paquete:

```bash
adb devices
adb shell pm path com.example.reader
```

El resultado contiene una o varias rutas prefijadas por `package:`. En una instalación distribuida mediante splits, pueden aparecer el APK base y otros APK de configuración. El propósito aquí es inspeccionar la identidad y firma de referencia, no reconstruir a mano el paquete instalable ni recuperar información privada de otras aplicaciones.

Si trabajas con un dispositivo autorizado y el sistema permite leer el APK base, puedes copiar ese archivo a tu entorno de pruebas. Usa exactamente la ruta que devuelva el dispositivo, sin el prefijo `package:`:

```bash
adb pull /data/app/RUTA_REAL/base.apk anterior.apk
```

No recomendamos solicitar acceso privilegiado para esta inspección. Si el dispositivo no permite copiar el APK, obtén el release original del canal de distribución o usa la información de firma publicada para ese canal. No uses un archivo de procedencia desconocida como referencia de confianza.

En aplicaciones que requieren múltiples APK, la actualización real debe proporcionar un conjunto de splits válido mediante los mecanismos de instalación apropiados. Inspeccionar el APK base no garantiza que un archivo individual pueda reemplazar todo ese conjunto.

## Paso 2: comprobar el identificador y la versión reales

`apkanalyzer` forma parte de las herramientas de línea de comandos del SDK. Su salida permite leer metadatos directamente del archivo empaquetado:

```bash
apkanalyzer apk summary anterior.apk
apkanalyzer apk summary candidato.apk
```

En un ejemplo inventado, la salida podría ser:

```text
com.example.reader 71 1.0.8
com.example.reader 72 1.1.0
```

Los dos identifican la misma aplicación y el número del segundo aumenta. El ejemplo no prueba que la firma coincida, que el paquete sea instalable, ni que una migración de almacenamiento pueda completarse.

Para procesos automatizados, es más sencillo consultar los campos individualmente y comparar sus valores:

```bash
apkanalyzer manifest application-id candidato.apk
apkanalyzer manifest version-code candidato.apk
apkanalyzer manifest version-name candidato.apk
apkanalyzer manifest min-sdk candidato.apk
```

La última línea ayuda a detectar otro problema: una versión nueva que eleva el nivel mínimo de Android puede quedar fuera de los dispositivos antiguos. Tampoco conviene tratar todos los rechazos como un problema de firma. La documentación de [versionado](https://developer.android.com/studio/publish/versioning) distingue las restricciones de versión de la compatibilidad con la plataforma.

Si el identificador es diferente, revisa el flavor, la propiedad `applicationIdSuffix` y el tipo de build. Cambiar solamente el nombre del archivo o su icono no corrige esa discrepancia. Y, si cambiar la identidad fue una decisión deliberada, no sería una actualización directa: cualquier migración entre instalaciones debe diseñarse y verificarse de manera explícita.

## Paso 3: verificar las firmas y comparar certificados

La utilidad oficial `apksigner` pertenece a las Android SDK Build Tools. Para comprobar que un fichero tiene una firma que puede validarse, y obtener información de sus certificados, ejecuta:

```bash
apksigner verify --verbose --print-certs anterior.apk
apksigner verify --verbose --print-certs candidato.apk
```

Primero confirma que ambos comandos terminan correctamente. Después compara la huella SHA-256 de cada certificado de firma, no la huella SHA-256 del APK como archivo. La salida habitual identifica los firmantes y sus huellas. Para un canal estable de un único firmante, esperamos la misma huella pública de certificado entre versiones.

Conviene distinguir dos verificaciones:

- El hash del **archivo APK** cambia normalmente entre compilaciones. Sirve para comprobar si el contenido descargado coincide con el artefacto publicado.
- El hash del **certificado de firma** identifica el certificado público utilizado. En una línea de firma estable debe mantenerse.

Un hash del archivo descargable completamente nuevo no demuestra que se cambió la clave. Y un certificado que aparece en un listado no basta si `apksigner verify` devuelve un fallo: necesitamos comprobar la integridad y la firma sobre los bytes reales.

No modifiques el ZIP después de firmar. El flujo de alineación y firma tiene un orden determinado; la [referencia de apksigner](https://developer.android.com/tools/apksigner) advierte que cambiar el APK ya firmado puede invalidar su firma.

### ¿Y cuando existe rotación de clave?

La igualdad estricta de todas las huellas es una política adecuada para un canal de un único certificado sin rotación programada, pero no modela todos los escenarios admitidos por Android. Existen mecanismos de rotación y linaje, con condiciones relacionadas con las versiones de Android, los esquemas de firma y los certificados anteriores.

En ese caso hay que diseñar un procedimiento específico, documentar los certificados autorizados y probar la actualización desde las versiones realmente distribuidas en los niveles de Android admitidos. No se debería simplemente cambiar la comparación para aceptar cualquier huella distinta, ni registrar apresuradamente la nueva clave como confiable porque una actualización la contiene.

### Clave de subida y clave de firma

Con Play App Signing, la clave de subida acredita el artefacto enviado a Google Play; Google utiliza la clave de firma de la aplicación para los APK que distribuye. Es perfectamente posible que esas dos claves tengan certificados distintos. Comparar la clave de subida con el certificado del APK instalado puede dar un diagnóstico erróneo.

Si un proyecto pretende distribuirse desde Google Play y desde un catálogo propio, decide desde el inicio qué compatibilidad de actualización se quiere entre canales y quién controla cada clave. Comprueba el certificado de la versión realmente instalada, no solo el certificado de subida. Para situaciones con rotación gestionada, consulta la documentación oficial de [firma de apps](https://developer.android.com/studio/publish/app-signing).

El hecho de disponer del certificado público no concede acceso a la clave privada. Esta última debe conservarse en un mecanismo apropiado de firma con permisos restringidos y copias recuperables. Nunca debe incorporarse al repositorio público, a un manifiesto descargable ni a una salida de logs.

## Una puerta de publicación que no recompila para resolver fallos

Para un catálogo de APK completos con clave estable y sin rotación, puede automatizarse una puerta de aceptación antes de cambiar el JSON de versiones o anunciar una descarga. Esta función evalúa metadatos ya obtenidos y verificados por las herramientas del SDK.

```python title="politica_release.py"
from dataclasses import dataclass, replace
import re

@dataclass(frozen=True)
class ApkMetadata:
    application_id: str
    version_code: int
    cert_sha256: tuple[str, ...]
    verified: bool

def release_errors(previous, candidate):
    errors = []
    if not previous.verified or not candidate.verified:
        errors.append("firma sin verificar")

    if candidate.application_id != previous.application_id:
        errors.append("applicationId distinto")

    if not (0 < previous.version_code <
            candidate.version_code <= 2100000000):
        errors.append("versionCode no creciente")

    def single_cert(item):
        return (len(item.cert_sha256) == 1 and
                re.fullmatch(r"[0-9a-f]{64}", item.cert_sha256[0])
                is not None)

    if (not single_cert(previous) or
            not single_cert(candidate) or
            previous.cert_sha256 != candidate.cert_sha256):
        errors.append("certificado distinto o política no aplicable")

    return errors
```

El límite superior elegido corresponde al máximo documentado para un `versionCode` de publicación en Google Play; se incluye porque el ejemplo prepara una línea que podría llegar a ese canal. No es una implementación de todas las reglas de versión de Android, ni pretende admitir linajes de rotación. Los certificados deben haberse normalizado a hexadecimal minúsculo después de leerlos de una fuente confiable. La bandera `verified` debe provenir del éxito real de la herramienta, nunca del JSON publicado por un tercero.

Se ejecutó una prueba aislada con certificados representados por cadenas sintéticas:

```python
old = ApkMetadata("com.example.reader", 71, ("a" * 64,), True)
new = replace(old, version_code=72)

assert not release_errors(old, new)
assert release_errors(old, replace(new, version_code=71))
assert release_errors(old, replace(new, version_code=70))
assert release_errors(old, replace(new, application_id="com.example.reader.debug"))
assert release_errors(old, replace(new, cert_sha256=("b" * 64,)))
assert release_errors(old, replace(new, verified=False))
assert release_errors(old, replace(new, cert_sha256=()))
assert release_errors(old, replace(new, cert_sha256=("a" * 64, "b" * 64)))
```

Los ocho casos pasaron con Python 3.12.16; también se comprobó que cada rechazo devolviera el motivo esperado. No se utilizaron APK ni llaves privadas en ese laboratorio, por lo que no sustituye el paso de `apksigner` ni una actualización instrumentada en Android.

Después de pasar la verificación, genera una identidad del artefacto de release, por ejemplo mediante `sha256sum candidato.apk`. Publica los bytes y comprueba que el archivo descargado coincide con ese digest; el catálogo solo debería anunciar la versión después de que esté realmente disponible. El hash debe proceder de una referencia de distribución confiable, no de una página que un atacante puede sustituir al mismo tiempo que el archivo.

## El paso que no puede faltar: una actualización sobre la versión anterior

En un emulador o teléfono dedicado a pruebas, instala la versión aprobada, crea un documento sintético que pueda reconocerse después y prueba la actualización del APK completo validado. Con ADB, una solicitud de reinstalación conservando datos de la app se expresa mediante:

```bash
adb install -r candidato.apk
```

Este comando debe usarse en el dispositivo de pruebas autorizado. No es un mecanismo para eludir la verificación de firma ni obliga a Android a instalar un APK incompatible. Observa la respuesta del instalador y conserva la evidencia de la versión final. Si el paquete requiere splits, emplea la instalación apropiada del conjunto completo.

Abre la aplicación, localiza el documento y verifica las migraciones al nuevo formato. Repite con preferencias, permisos y distintos niveles de API cuando corresponda. Aunque la instalación termine sin error, una migración de datos defectuosa puede impedir abrir proyectos o borrar contenido desde el código de la nueva versión. La prueba de preservación es independiente de validar la firma.

En caso de fallo, conserva la versión anterior mientras diagnosticas. Una desinstalación puede eliminar información que aún necesitas recuperar. Si el cambio de identificador fue intencional, prueba una migración o exportación diseñada para ese caso. Si el problema es una clave incompatible, entiende la política de firma antes de intentar cualquier otra publicación.

El [tutorial para actualizar APK mediante Obtainium](/posts/instalar-actualizar-apk-github-automaticamente-android-obtainium/) aborda la distribución y detección de versiones. La regla de esta guía se aplica antes: no se debe confundir una descarga exitosa con una actualización segura. Verifica los metadatos y la firma de los artefactos, exige una ruta de versión coherente y comprueba el estado de los documentos después de instalar. El usuario merece actualizar sin convertir la desinstalación en un requisito de cada lanzamiento.

