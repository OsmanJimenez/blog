Si `uv sync` devuelve `UnknownIssuer` en CI pero funciona en tu portátil, compara primero qué autoridades certificadoras conoce cada entorno. Desde **uv 0.13.17**, publicado el **16 de diciembre de 2026**, puedes elegir explícitamente entre los certificados raíz incluidos en uv, los del sistema operativo o ambos. Si tu organización instala su CA aprobada en la imagen de CI, empieza probando `uv sync --tls-ca-store system`; no desactives la verificación para salir del paso.

El cambio no convierte cualquier certificado en confiable. Probamos uv 0.13.17 en Linux contra un servidor HTTPS local: la CA de laboratorio no estaba en ninguno de los almacenes y ambas selecciones probadas dieron `UnknownIssuer`. Al proporcionar el PEM de esa CA, la solicitud superó TLS y llegó a un HTTP 404 intencional. Con el mismo PEM, pero usando una dirección IP que no figuraba en el certificado, uv volvió a rechazar la conexión. La prueba no instaló paquetes ni comprobó un proxy corporativo real.

## Qué cambia respecto a la configuración anterior

[Las notas de uv 0.13.17](https://github.com/astral-sh/uv/releases/tag/0.13.17) anuncian el selector `--tls-ca-store`. El valor predeterminado sigue siendo el conjunto de raíces de Mozilla incluido en uv. Antes se podía pasar al almacén del sistema con `--system-certs`; el selector nuevo permite expresar también la unión de los dos. Como control de versión, uv 0.13.15 rechazó `--tls-ca-store` como opción desconocida. Eso importa si tu equipo ya actualizó el portátil pero el contenedor de CI sigue usando un binario anterior.

| Selección | Cuándo elegirla | Qué no resuelve |
| --- | --- | --- |
| `bundled` | Quieres la política por defecto de uv y no necesitas una CA interna. | No confía en una raíz propia solo porque esté instalada en la máquina. |
| `system` | Tu organización gestiona el conjunto de raíces en la imagen o el sistema. | No instala una CA que falte en el contenedor. |
| `system,bundled` | Tienes autorización para confiar tanto en las raíces del sistema como en las incluidas. | No es una medida más estricta: puede recuperar raíces retiradas del almacén del sistema. |

La última fila es importante si tu imagen base no solo **añade** una CA, sino que también **retira** alguna. La unión no trata al almacén del sistema como una lista de exclusión. Si una raíz retirada sigue en el conjunto incluido, volverá a contar. Cuando el objetivo sea respetar únicamente la política administrada por tu organización, el candidato a evaluar es `system`, no ambos.

## Cómo declararlo sin pelear con las variables de CI

Para una sola ejecución:

```bash
uv sync --tls-ca-store system
```

Como variable de la etapa de CI:

```bash
export UV_TLS_CA_STORE=system
uv sync
```

En `uv.toml`, para un entorno que sí necesita y autoriza ambos conjuntos:

```toml
tls-ca-store = ["system", "bundled"]
```

La [guía de certificados de la versión 0.13.17](https://github.com/astral-sh/uv/blob/0.13.17/docs/concepts/authentication/certificates.md) detalla la precedencia: opciones del comando, variables y archivos. La configuración ganadora **reemplaza** la lista; no se combina con la anterior. Si CI exporta `UV_TLS_CA_STORE=system,bundled` y un paso ejecuta `uv sync --tls-ca-store bundled`, para ese paso queda solo `bundled`. Y no añadas el selector nuevo encima de `--system-certs` en el mismo comando. Migra la opción en lugar de mantener dos indicaciones que dicen cómo elegir raíces.

Hay otra fuente que conviene revisar antes de concluir que cambiar el modo no funciona. Un `SSL_CERT_FILE` o `SSL_CERT_DIR` no vacío proporciona certificados personalizados y sustituye los almacenes elegidos, no agrega un PEM a la lista predeterminada. Si el archivo ya no existe dentro de un contenedor o no aporta certificados válidos, uv no vuelve automáticamente a las raíces por defecto. Para una ejecución de `uv pip`, la documentación también ofrece `--cert` como forma de indicar un PEM. Antes de poner cualquiera de estas opciones en una plantilla compartida, verifica su ámbito: el arreglo de un solo índice puede romper otras conexiones si el nuevo conjunto deja fuera las raíces que necesitan.

## Laboratorio: distingue confianza, nombre y HTTP

Crea en un directorio temporal un servidor HTTPS local cuyo certificado de hoja tenga `subjectAltName=DNS:localhost` y esté firmado por una CA de prueba que no hayas añadido al sistema. El servidor debe escuchar en `127.0.0.1:8443` y devolver 404 a la ruta del paquete inexistente. Puedes montarlo con OpenSSL y el servidor HTTPS de Python: crea una raíz de laboratorio con `basicConstraints=critical,CA:TRUE`; firma una hoja con `extendedKeyUsage=serverAuth`, y carga esa hoja y su clave con `SSLContext.load_cert_chain`. No se requiere una cuenta ni tocar el almacén global.

Con uv 0.13.17 y un entorno virtual vacío disponible, reproduce las diferencias. Estos comandos suponen que la raíz pública se guardó como `ca.pem`; no apuntes al archivo de clave privada.

```bash
export UV_HTTP_RETRIES=0
export NO_PROXY=localhost,127.0.0.1
req='demo @ https://localhost:8443/demo-1.0-py3-none-any.whl'

env -u SSL_CERT_DIR -u SSL_CERT_FILE \
  uv pip install --dry-run --tls-ca-store bundled "$req"

env -u SSL_CERT_DIR -u SSL_CERT_FILE \
  uv pip install --dry-run --tls-ca-store system,bundled "$req"

env -u SSL_CERT_DIR SSL_CERT_FILE="$PWD/ca.pem" \
  uv pip install --dry-run --tls-ca-store bundled "$req"

env -u SSL_CERT_DIR SSL_CERT_FILE="$PWD/ca.pem" \
  uv pip install --dry-run --tls-ca-store bundled \
  'demo @ https://127.0.0.1:8443/demo-1.0-py3-none-any.whl'
```

| Prueba en Linux | Resultado observado |
| --- | --- |
| `bundled`, sin la CA de laboratorio | TLS: `UnknownIssuer`. |
| `system,bundled`, sin la CA de laboratorio | TLS: `UnknownIssuer`. |
| PEM por `SSL_CERT_FILE`, destino `localhost` | TLS aceptado; el servidor registró HEAD y GET con 404. |
| El mismo PEM, destino `127.0.0.1` | TLS rechazado: el certificado solo era válido para `localhost`. |

Aquí un 404 es evidencia de que se llegó a la capa HTTP, no de que la dependencia exista ni de que el entorno esté listo para producción. La prueba tampoco demuestra que cambiar a `system` arregle todas las máquinas: no añadimos la raíz a ese almacén ni evaluamos Windows o macOS. Según Astral, la ruta de verificación de sistema no se implementa igual en todas las plataformas. Si tu CI usa una distribución distinta o un contenedor mínimo, comprueba dentro de esa misma imagen.

## Una migración pequeña que puedes revertir

Empieza registrando `uv --version`, la URL del índice sin credenciales y el tipo de error exacto. Un error de emisor, un nombre que no coincide y un HTTP 401 tienen correcciones distintas. No compartas un volcado indiscriminado del entorno: los índices privados suelen configurarse junto a variables que contienen credenciales.

Luego prueba el ajuste en un solo paso con una caché aislada, usando el índice autorizado y un paquete de prueba conocido. Una ejecución que solo reutiliza el caché no confirma que TLS funcione. Si tu proceso usa más de un índice, prueba cada destino relevante antes de copiar el cambio a todas las etapas. En particular, valida que un nombre alternativo o alias del servidor esté realmente incluido en su certificado en lugar de intentar arreglarlo agregando raíces.

Si la máquina ya tiene el conjunto correcto y quieres usar su política, fija `system` en el lugar más cercano a ese paso. Si necesitas un conjunto especial controlado por el equipo, haz explícito de dónde viene su PEM, quién actualiza sus raíces y con qué índices debe funcionar. La diferencia no es de sintaxis: es quién decide en qué emisores confía cada ejecución de uv.

## Fuentes

- [Astral: notas de uv 0.13.17](https://github.com/astral-sh/uv/releases/tag/0.13.17)
- [Astral: guía de certificados TLS de uv 0.13.17](https://github.com/astral-sh/uv/blob/0.13.17/docs/concepts/authentication/certificates.md)
- [Astral: referencia de configuración de uv](https://docs.astral.sh/uv/reference/settings/#tls-ca-store)
