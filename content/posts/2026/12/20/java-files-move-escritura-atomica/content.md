Si otro proceso abre un catálogo por su nombre mientras Java lo está escribiendo, puede recibir un archivo válido para el sistema de archivos pero incompleto para tu aplicación. Para publicar una sola versión completa, escribiría en un temporal dentro del directorio de destino, cerraría la escritura y movería ese temporal con `Files.move(..., ATOMIC_MOVE)`. Si la operación no está disponible en el sistema donde corre el servicio, no degradaría silenciosamente a una copia en producción: eso elimina la garantía que motivó el cambio.

En el laboratorio de esta guía se ejecutó OpenJDK 21.0.13.1 sobre Linux. Una lectura colocada a mitad de una escritura directa recuperó solo el prefijo; la misma lectura, con un temporal, siguió recuperando la versión anterior. El reemplazo atómico de un destino existente funcionó en el sistema local. Un movimiento desde un proveedor ZIP al destino local fue rechazado con `AtomicMoveNotSupportedException` y conservó el destino. El ensayo no simula un corte eléctrico, dos escritores concurrentes ni un volumen remoto.

## Qué hace visible el archivo incompleto

Supón que un proceso genera `catalog.txt` y un lector independiente lo abre al recibir una petición. La primera línea identifica la versión y la segunda indica cuántos elementos contiene. El escritor puede llamar a `write` dos veces por motivos perfectamente razonables: serializa partes del reporte, genera filas incrementalmente o envía un encabezado antes del cuerpo. Si abre la ruta pública con las opciones predeterminadas de `Files.newOutputStream`, trunca el archivo existente y empieza a escribir sobre esa misma ruta. Entre esos dos pasos, un lector ya puede abrirla. El problema existe aunque los dos procesos funcionen bien y aunque el último byte acabe llegando.

Cerrar el flujo al final es crucial para terminar el trabajo, pero no convierte las escrituras previas sobre la ruta pública en una sola actualización. Tampoco necesitas cambiar el formato a JSON o incluir un checksum para resolver la visibilidad: esas medidas pueden detectar ciertos resultados incorrectos, pero dejan al lector frente al estado a medio publicar. Una comprobación de consistencia en un archivo privado, antes de hacerlo visible bajo el nombre acordado, resuelve un problema diferente y complementario.

La alternativa de usar un temporal establece un punto de publicación. Mientras se construye, el contrato del lector sigue siendo abrir `catalog.txt`, no buscar archivos con nombres parecidos en el directorio. Cuando termina el movimiento, una nueva apertura puede encontrar la versión nueva. No se promete que un lector que ya tenía abierto un descriptor cambie instantáneamente de versión. Tampoco se promete que quien mira el directorio ignore el temporal: si tu consumidor lista archivos con un comodín, excluye explícitamente el patrón de temporales o usa una ubicación que no se consuma y que siga en el mismo sistema de archivos.

## Demuestra el fallo sin depender de la velocidad

Una prueba con un hilo que escribe y otro que lee puede pasar por casualidad si la máquina publica demasiado rápido. Para aislar la causa, coloca deliberadamente una lectura entre dos escrituras, en el mismo proceso. El orden está asegurado y no requiere esperar un número arbitrario de milisegundos. Si la lectura devuelve el prefijo, sabes que la ruta pública admitió un estado que no debería existir en el contrato del lector. Esto no es un benchmark y no estima con qué frecuencia se produciría en producción. Es una demostración de que hay una ventana observable.

Guarda el siguiente programa como `AtomicPublish.java` y ejecútalo con `java AtomicPublish.java` en JDK 21. Trabaja en un directorio temporal que crea él mismo, sin usar rutas de la aplicación ni archivos existentes. Las condiciones fallidas producen un error en vez de dejar que la demostración siga imprimiendo resultados felices. La biblioteca estándar del JDK ofrece también el proveedor ZIP que se usa en el control final; si estás usando una imagen de runtime recortada sin ese proveedor, esa parte requiere un JDK que lo incluya.

```java title="AtomicPublish.java"
import java.io.IOException;
import java.io.OutputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.FileSystems;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;

import static java.nio.file.StandardCopyOption.ATOMIC_MOVE;

public class AtomicPublish {
    static final String OLD = "version=1\nitems=2\n";
    static final String PREFIX = "version=2\n";
    static final String SUFFIX = "items=3\n";
    static final String NEW = PREFIX + SUFFIX;

    static void write(OutputStream out, String text) throws IOException {
        out.write(text.getBytes(StandardCharsets.UTF_8));
    }

    static void expect(Path path, String text) throws IOException {
        String actual = Files.readString(path);
        if (!actual.equals(text)) throw new AssertionError(actual);
    }

    public static void main(String[] args) throws IOException {
        Path dir = Files.createTempDirectory("atomic-move-lab-");
        Path target = dir.resolve("catalog.txt");
        Path staged = Files.createTempFile(dir, ".catalog-", ".part");
        Path archive = dir.resolve("sample.zip");
        try {
            Files.writeString(target, OLD);
            try (var out = Files.newOutputStream(target)) {
                write(out, PREFIX);
                expect(target, PREFIX);
                System.out.println("directo: lector obtuvo solo el prefijo");
                write(out, SUFFIX);
            }
            expect(target, NEW);

            Files.writeString(target, OLD);
            try (var out = Files.newOutputStream(staged)) {
                write(out, PREFIX);
                expect(target, OLD);
                System.out.println("temporal incompleto: lector obtuvo v1");
            }
            Files.delete(staged);
            expect(target, OLD);
            System.out.println("publicación cancelada: v1 sigue disponible");

            try (var out = Files.newOutputStream(staged)) {
                write(out, PREFIX);
                write(out, SUFFIX);
            }
            expect(target, OLD);
            Files.move(staged, target, ATOMIC_MOVE);
            expect(target, NEW);
            System.out.println("movimiento local: lector obtuvo v2 completa");

            URI zipUri = URI.create("jar:" + archive.toUri());
            try (var zip = FileSystems.newFileSystem(zipUri, Map.of("create", "true"))) {
                Path remote = zip.getPath("/candidate.txt");
                Files.writeString(remote, "version=3\nitems=9\n");
                try {
                    Files.move(remote, target, ATOMIC_MOVE);
                    throw new AssertionError("se esperaba el rechazo entre proveedores");
                } catch (AtomicMoveNotSupportedException checked) {
                    expect(target, NEW);
                    System.out.println("otro proveedor: AtomicMoveNotSupportedException; v2 intacta");
                }
            }
        } finally {
            Files.deleteIfExists(staged);
            Files.deleteIfExists(target);
            Files.deleteIfExists(archive);
            Files.deleteIfExists(dir);
        }
    }
}
```

El primer caso abrió la ruta pública, escribió `version=2` y leyó exactamente esa línea, sin `items`. Después de la segunda escritura apareció la versión completa. En el caso temporal se observó algo distinto: una lectura idéntica del destino obtuvo la versión anterior mientras el archivo de trabajo tenía solo un prefijo. Borrar ese temporal reprodujo una cancelación antes del movimiento. El destino siguió disponible y pudo leerse sin reconstruirlo con una copia de respaldo. El caso de éxito comprobó la versión anterior inmediatamente antes del movimiento y la nueva completa después. No se usó una espera como sustituto de ninguna de esas comprobaciones.

El control final no crea artificialmente la excepción lanzándola desde nuestro código. Crea una entrada real en otro proveedor de Java y pide un movimiento atómico al destino habitual. El proveedor rechazó la operación, y la prueba leyó otra vez la versión buena. El nombre `remote` en el ejemplo representa otra implementación de sistema de archivos, no una red. El resultado no mide NFS ni predice el texto de un error en un disco que no admite la operación. Sí permite comprobar qué ocurre si el intento no se puede hacer de forma atómica y no hay una copia de respaldo automática.

## La opción que no equivale a «reemplaza siempre»

La especificación de `Files.move` dice que con `ATOMIC_MOVE` se ignoran las demás opciones. Si el destino ya existe, el comportamiento queda en manos de la implementación: puede reemplazarlo o fallar con una excepción de E/S. Es tentador combinar `ATOMIC_MOVE` y `REPLACE_EXISTING` y tratar esa lista como un contrato doble, pero no ofrece esa portabilidad. En el ensayo bastó `ATOMIC_MOVE` para reemplazar el nombre local. Antes de poner una aplicación en otro tipo de volumen, ejecuta una prueba pequeña que cree un destino existente y mida el resultado con el usuario, proveedor y montaje reales de la aplicación. Que el primer movimiento a un nombre nuevo haya funcionado no responde esa pregunta.

No elimines primero el destino para «ayudar» al movimiento. Abrirías un intervalo en el que el lector recibe un archivo inexistente, que es otra forma de incumplir el contrato. Tampoco suprimas cualquier `IOException` como si solo significara ausencia de soporte: espacio, permisos, destino ocupado o condiciones del dispositivo requieren diagnósticos diferentes. Registra la clase de excepción y el paso que falló, conserva el estado observable y evita informar éxito hasta que la publicación se complete. Si una operación no atómica falla, el contrato de Java no te permite asumir que el estado final de origen y destino quedó definido.

## Elige qué significa publicar en tu aplicación

Un servicio que genera informes puede seguir un orden explícito: crea un temporal con nombre único, escribe y cierra los recursos, vuelve a abrir el temporal si necesitas verificar su estructura, y ejecuta el movimiento como último paso. Emplea el directorio del destino para reducir el riesgo de separar el temporal en otro montaje por accidente. Usa un nombre de temporal que no coincida con el patrón de lectura, por ejemplo un sufijo `.part`. En un fallo antes de la publicación, elimina solo el temporal que posee ese intento. En un incidente de limpieza, registra el temporal pendiente sin eliminar otros archivos recientes de ese directorio: podrían pertenecer a trabajos todavía en ejecución.

En un método reutilizable, define además qué ocurre con los permisos, propietario y otros atributos que el lector necesita. Cambiar la entrada de directorio hacia un temporal no es lo mismo que retocar los bytes del archivo anterior manteniendo todos sus atributos. Si el archivo debe ser accesible para otro usuario del sistema, comprueba cómo se creó el temporal y qué modo tiene después del movimiento. Evita usar un nombre temporal predecible que otro proceso pueda reutilizar. Para archivos grandes, se puede escribir por fragmentos sin reservar toda la versión nueva en memoria; el artículo sobre [contrapresión y cancelación con Node stream pipeline](https://blog.osmanjimenez.dev/posts/node-stream-pipeline-backpressure-cancelar/) cubre esa otra frontera en un runtime distinto. Acá lo importante es mantener invisible el fragmento hasta publicar.

Otra decisión es si los resultados incompletos son en verdad un error. Un log que se sigue en tiempo real tiene un contrato incremental, y una aplicación que acepta eventos parciales no debería convertir cada evento en un reemplazo del archivo entero. En cambio, si cada lector debe ver una edición completa, escribir y mover un temporal es más sencillo que pedir a todos los lectores que compartan un bloqueo. Los bloqueos son una alternativa si necesitas coordinación entre escritores que compiten por el mismo nombre, pero todos los actores relevantes deben cooperar y responder correctamente ante fallos. El movimiento atómico por sí solo no decide qué versión debería ganar: un escritor atrasado todavía puede reemplazar una versión más reciente.

Finalmente separa visibilidad de durabilidad. El ensayo observa archivos antes y después de una operación, no comprueba qué sobrevive a una pérdida de alimentación. `FileChannel.force` permite solicitar persistencia del contenido y, según el parámetro, de ciertos metadatos del archivo. Eso no demuestra por sí solo la persistencia del cambio de nombre en el directorio ni una garantía equivalente en almacenamiento remoto. Si el caso exige recuperación verificada tras fallos de energía, diseña y prueba el procedimiento específico del almacenamiento, o usa una base de datos con el modo de durabilidad apropiado. No deduzcas esa propiedad de ver `ATOMIC_MOVE` en una prueba unitaria.

## Qué conviene probar antes de desplegar

Conserva tres controles mínimos: el lector puede distinguir un archivo parcial de uno completo, una falla previa a la publicación no elimina la edición anterior, y una publicación completa se puede reabrir por el nombre que usa el consumidor. En el entorno de despliegue agrega verificaciones para destino ya existente, permisos, montaje utilizado, temporales no consumibles y registros claros cuando se rechaza un movimiento. Si tienes varios escritores, prueba también que uno atrasado no pueda marcar como vigente una edición más vieja. Para un conjunto de varios archivos, publicar cada uno de forma atómica no produce una transacción para el conjunto; conviene considerar directorios de versiones inmutables y un único indicador de la versión vigente, o escoger almacenamiento transaccional.

La mejora que puedes exigir desde el primer cambio es verificable: ningún lector que abra solo el nombre público debería recibir el prefijo que aún está construyendo el escritor. Mantener ese requisito explícito evita dos falsas victorias: que el archivo se termine escribiendo en promedio, o que el programa oculte una excepción volviendo a publicar con una operación más débil.

## Fuentes y referencias

- [OpenJDK 21: contrato de Files.move y Files.newOutputStream](https://github.com/openjdk/jdk21u/blob/125d88950606beb4fedae0721a422ec5a352c1e4/src/java.base/share/classes/java/nio/file/Files.java)
- [OpenJDK 21: AtomicMoveNotSupportedException](https://github.com/openjdk/jdk21u/blob/125d88950606beb4fedae0721a422ec5a352c1e4/src/java.base/share/classes/java/nio/file/AtomicMoveNotSupportedException.java)
- [OpenJDK 21: contrato de FileChannel.force](https://github.com/openjdk/jdk21u/blob/125d88950606beb4fedae0721a422ec5a352c1e4/src/java.base/share/classes/java/nio/channels/FileChannel.java)
- [OpenJDK 21: proveedor ZIP de NIO](https://github.com/openjdk/jdk21u/blob/125d88950606beb4fedae0721a422ec5a352c1e4/src/jdk.zipfs/share/classes/jdk/nio/zipfs/ZipFileSystemProvider.java)
