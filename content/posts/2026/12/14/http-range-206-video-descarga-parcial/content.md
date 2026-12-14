Si un vídeo carga pero al avanzar a la mitad vuelve a descargar el archivo completo, verifica **qué responde el servidor a un `GET` con `Range`**, no solo lo que anuncia en `Accept-Ranges`. Para un rango que el servidor decide atender, la respuesta esperada es `206 Partial Content`, con `Content-Range` y exactamente los bytes solicitados. Una descarga completa con `200` no comprueba soporte de rango. Puede ser un comportamiento permitido, pero no resuelve por sí mismo la lectura parcial que el reproductor o el cliente esperaba.

Probamos el protocolo con un servidor Node 24.24.0 y una representación sintética de 16 bytes: `200` completo, `206` acotado, final recortado al tamaño de la representación, `416` cuando el inicio quedaba fuera, e `If-Range` con un validador igual o distinto. No se reprodujo un MP4 para ese laboratorio; el punto comprobado es que cabecera, estado y cuerpo se correspondían. Más abajo separo esa comprobación de la prueba con un reproductor real.

## Lee el rango como posiciones, no como cantidades

Para `Range: bytes=4-7`, el primer y el último byte son inclusivos y las posiciones empiezan en cero. El cliente pide cuatro bytes, no siete ni tres. Si la representación completa mide 16 bytes, el servidor puede responder así:

~~~text
HTTP/1.1 206 Partial Content
Accept-Ranges: bytes
Content-Range: bytes 4-7/16
Content-Length: 4
ETag: "demo-v1"

4567
~~~

`Content-Length` se refiere al cuerpo parcial, y el denominador del rango a la representación completa. El laboratorio usó `0123456789abcdef` porque puedes inspeccionar qué letras y números llegaron sin un decodificador. Si pides `bytes=14-30`, el final de la representación sigue siendo el byte 15; el fixture respondió `bytes 14-15/16` con `ef`. Cuando pedimos `bytes=16-17`, no hay ni un byte de ese rango: el servidor de prueba devolvió `416` y `Content-Range: bytes */16`.

No implementes un parser derivado de esos tres ejemplos para producción. Un servidor real puede ver rangos sin final, rangos de sufijo y varias partes, además de validadores y condiciones de caché. Un servidor estático o almacenamiento de objetos con implementación comprobada suele ser la alternativa más fácil de mantener. Lo que sí puedes conservar de la demo es la prueba pequeña que falla si tu infraestructura devuelve uno de más o si confunde el tamaño total con el parcial.

## Prueba el cuerpo y las cabeceras por separado

En tu entorno de pruebas, sirve un archivo de contenido conocido. No necesitas cambiar cómo se sirve el MP4 de producción para averiguar dónde se pierde un rango. Usa una URL cuya ruta y comportamiento estén permitidos para la comprobación, y evita imprimir credenciales de URLs firmadas.

~~~bash
url='https://tu-entorno-de-prueba.example/bytes'
curl -sS -D rango.headers -o rango.bin \
  -H 'Range: bytes=4-7' "$url"
sed -n '1,16p' rango.headers
wc -c < rango.bin
od -An -tx1 rango.bin
~~~

Con el fixture la representación esperada es cuatro bytes, hexadecimales `34 35 36 37`. Haz otra petición sin `Range` para confirmar qué recurso se está comparando. No uses solo `HEAD`: puede anunciar la capacidad o el tamaño, pero el contrato que necesitas verificar se observa en el cuerpo de un GET. Tampoco des por probado el rango porque el DevTools muestre un cuerpo corto que el usuario canceló; conserva la respuesta de una transferencia terminada.

Compara los resultados en el origen y desde el dominio público, si ambos están disponibles y autorizados. Un proxy o un CDN puede aplicar caché o transformar la representación. Analiza `Content-Encoding`, `ETag`, el comportamiento de redirecciones y el tipo de contenido. Los desplazamientos pertenecen a la representación tal como se sirve, y convertir al vuelo una versión comprimida puede hacer que las dos rutas no sean el mismo objeto desde la perspectiva del cliente. Si se trabaja solo con bytes discretos y sin transformación, compara el segmento con el correspondiente del archivo completo.

## Protege las reanudaciones contra cambios de representación

Imagina que guardaste los primeros bytes de una descarga y que, antes de reanudarla, el servidor reemplazó el archivo sin cambiar su URL. Combinar la primera mitad antigua con una segunda mitad nueva crea un objeto inválido, aunque cada petición de rango sea correcta por separado. Con un validador fuerte, el cliente puede incluir `If-Range` y pedir «dame esta parte si sigue siendo la misma representación; si no, dame la completa».

~~~bash
curl -sS -D nuevo.headers -o nuevo.bin \
  -H 'Range: bytes=4-7' -H 'If-Range: "demo-v1"' "$url"
~~~

En el fixture, `"demo-v1"` devolvió el segmento y `"demo-v0"` devolvió `200` con el archivo completo. En una aplicación, ese `200` significa reemplazar lo que ibas a reanudar, no anexarlo al archivo parcial. No reutilices como If-Range un ETag débil marcado con `W/`. Valida cuándo un ETag cambia, particularmente si tu canal intermedio genera variantes del mismo recurso. La [guía sobre ETag y 304](/posts/http-etag-304-cache-revalidacion/) aborda una pregunta cercana pero diferente: si hay que transferir de nuevo una representación que el cliente ya tiene completa.

## Haz una matriz de diagnóstico por frontera

Un resultado común es que el origen devuelve 206 y el dominio público devuelve 200. Antes de cambiar la aplicación, verifica que el dominio apunta al mismo objeto y que la ruta no termina en una página HTML. Muchos sitios sirven el index de la aplicación cuando falta un archivo; el panel puede mostrar 200 para esa respuesta sin que el binario exista. Comprueba el MIME y unos pocos bytes iniciales, o prueba un archivo de contenido fácil de reconocer. Un MIME esperado en una plantilla no demuestra que haya llegado el cuerpo esperado.

Si el dominio público sí devuelve 206, pero la transferencia termina pronto o el cliente vuelve a pedir la misma región, compara `Content-Length` con el tamaño recibido, verifica el offset de los bytes y vuelve a probar con caché normal. Una respuesta construida a mano con longitud equivocada puede causar un error de lectura aunque sus encabezados parezcan razonables. Para consumos mediante JavaScript desde otro origen, separa además la política CORS de poder usar el recurso: una media incrustada y una aplicación que quiere leer sus encabezados no tienen necesariamente los mismos requisitos.

Para convertir esto en una comprobación de despliegue, usa un fixture que no cambie su contenido y un segundo fixture versionado si quieres mostrar la ruta de `If-Range`. El primero verifica que no se perdieron los rangos a través de capas intermedias; el segundo muestra que nunca anexarías una respuesta completa a bytes de otra versión. Limita la prueba a objetos pequeños. No hace falta descargar un vídeo de cientos de megas para saber si el protocolo honra el rango.

## Si los rangos pasan, comprueba el vídeo como vídeo

Un `206` correcto confirma transporte parcial; no confirma que el navegador pueda decodificar un códec ni que el archivo tenga la información necesaria donde el reproductor espera. Hay MP4 que necesitan leer metadatos hacia el final antes de comenzar; el orden del contenedor y la disponibilidad de puntos desde los que decodificar influyen en el arranque y la navegación temporal. `Range` recibe posiciones de bytes, no un segundo del vídeo. El reproductor convierte el segundo deseado usando el contenedor y sus índices.

La prueba siguiente requiere un archivo propio: reproducción inicial, salto fuera del búfer, volver a una zona ya almacenada y cambio de red o caché si eso forma parte de la experiencia. En el panel de red, conserva solicitudes que mandaron `Range`, anota qué devolvió cada una y mira si el vídeo terminó en el tiempo elegido. Si el navegador no hace otra petición porque el tramo ya está en el búfer, eso no invalida Range. Si una exportación no abre en otra app ni siquiera después de descargarla completa, el siguiente diagnóstico suele estar en el archivo o códec; el [artículo sobre MP4 al importar](/posts/video-mp4-se-traba-al-importar/) cubre esa diferencia.

Evitar la descarga completa ayuda solo si la aplicación puede usar el subconjunto. Para archivos pequeños de acceso frecuente, la entrega normal y una caché correcta pueden ser suficientes. Si el origen es un almacén de objetos, primero conserva sus rangos y validadores a través del CDN; si el caso real es vídeo adaptable con muchas calidades y audiencias, considera un formato segmentado en vez de inventar reglas de un endpoint para cada reproductor. Acepta el diagnóstico cuando puedas demostrar qué bytes salieron del servidor y si el reproductor pudo aprovecharlos. Son dos pruebas diferentes.
