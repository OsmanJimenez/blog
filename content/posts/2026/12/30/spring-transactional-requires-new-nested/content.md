Cambiar `@Transactional` de `REQUIRED` a `REQUIRES_NEW` para evitar una `UnexpectedRollbackException` puede resolver un síntoma y, al mismo tiempo, introducir un defecto más grave: confirmar una parte de una operación cuyo resultado final era fallido. La propagación determina qué relación existe entre las transacciones de dos métodos, no solamente cómo se comportan cuando ocurre una excepción.

La diferencia fundamental es que `REQUIRED` comparte la transacción física existente, `NESTED` permite volver a un punto intermedio de esa transacción cuando el gestor admite esa capacidad y `REQUIRES_NEW` crea otra transacción que se confirma o revierte por separado. Elegir requiere entender qué escritura merece sobrevivir si la operación principal falla.

Para comprobarlo se ejecutaron nueve escenarios con Spring Framework 6.2.8, HikariCP 6.3.0, H2 2.3.232 y OpenJDK 21.0.13.1. El laboratorio utiliza dos beans realmente interceptados por Spring, un gestor JDBC y consultas a la base de datos después de finalizar cada caso. También reproduce el agotamiento de conexiones con un pool de capacidad uno. Los resultados pertenecen a esa configuración, no a una aplicación JPA, a PostgreSQL ni a un entorno de producción.

## Una decisión de negocio expresada en tres escrituras

Supongamos un importador de catálogo que registra tres marcas para representar las etapas de una operación: la marca 1 indica que comenzó, la marca 2 representa un elemento procesado por otro servicio y la marca 3 indica que terminó el procesamiento principal. Los identificadores son sintéticos.

El servicio principal está marcado con `@Transactional`. Escribe 1, llama a un segundo bean, captura deliberadamente una excepción de dominio si ocurre, escribe 3 y termina. El segundo bean escribe 2 y puede lanzar una excepción no comprobada. La configuración predeterminada de rollback de Spring sigue activa.

Comprobaremos las filas persistidas tanto si falla el interno como si falla el externo después del éxito interno.

| Propagación del método interno | Sin transacción previa | Con transacción externa activa |
| --- | --- | --- |
| `REQUIRED` | Inicia una | Participa en la transacción existente |
| `NESTED` | Se comporta como REQUIRED | Crea un ámbito anidado, típicamente mediante savepoint JDBC |
| `REQUIRES_NEW` | Inicia una | Suspende el contexto externo e inicia otra transacción física |

Cuando los dos métodos comparten transacción, pueden existir dos ámbitos lógicos gestionados por Spring, pero una sola transacción física de la base de datos. Esa distinción explica por qué capturar una excepción en Java no equivale a devolver a la base de datos su estado anterior ni elimina una marca de rollback.

Aquí se presupone que la llamada pasa por el mecanismo transaccional de Spring. En el modo predeterminado de proxies, una llamada directa a otro método de la misma instancia puede ignorar su anotación; se explica cómo comprobarlo en la guía de [autoinvocación y proxies de Spring](/posts/spring-transactional-autoinvocacion-proxy/). El laboratorio usa beans diferentes para no mezclar ese problema con la semántica de propagación.

## REQUIRED: la transacción externa no puede recuperar un rollback compartido

Con `REQUIRED`, si ambos métodos participan en la misma transacción, la escritura 2 pertenece a la misma unidad de trabajo que la 1 y la 3. Cuando el método interno falla y su interceptor solicita rollback, el gestor de transacciones marca la transacción compartida para revertirse según su política predeterminada.

Aunque el servicio principal capture el fallo y escriba la marca 3, al intentar confirmar encontrará que el resultado físico solo puede revertirse. En el caso reproducido, el llamador recibe `UnexpectedRollbackException` y la consulta posterior devuelve una tabla vacía.

La excepción informa de que el commit esperado no sucedió. Para diagnosticarla, localiza qué método participante disparó originalmente el rollback.

`REQUIRED` es una buena elección si el requisito es que ambas etapas formen una unidad indivisible. Cuando se registra una cabecera junto con sus detalles, por ejemplo, conservar solo la cabecera porque el detalle falló podría dejar un resultado que ninguna aplicación sabe interpretar. En ese contexto, el error de commit protege una invariancia del negocio.

Tampoco conviene desactivar globalmente la marca de rollback para participantes fallidos solo porque se ha encontrado una propiedad configurable en `AbstractPlatformTransactionManager`. Dependiendo del recurso, una excepción puede dejar la sesión o la propia transacción no apta para continuar. Si el servicio necesita recuperación parcial, hay que diseñar el límite transaccional con esa intención.

## NESTED: recuperación parcial, sin confirmación independiente

En una transacción JDBC administrada por `DataSourceTransactionManager`, `NESTED` crea un punto de restauración o savepoint dentro de la transacción activa. Si falla el método interno, el gestor puede descartar las operaciones posteriores a ese punto sin revertir las escrituras que el método externo efectuó antes.

En el ejemplo, escribir 1 ocurre antes del savepoint. Escribir 2 ocurre después. Al fallar el método interno, Spring realiza rollback a ese punto y el método principal, que decide explícitamente recuperarse del fallo, escribe 3 y confirma. La consulta muestra 1 y 3.

Lo que ocurre cuando falla el método externo demuestra por qué `NESTED` no es una transacción independiente. Aunque el método interno haya salido correctamente, su marca 2 todavía forma parte de la unidad física externa. El rollback del método principal revierte también esa marca. En el experimento, la consulta posterior no encuentra ninguna fila.

Un importador JDBC puede aprovecharlo para abandonar un grupo opcional de filas si falla una validación y continuar procesando el resto. La condición es que guardar ese resultado parcial sea válido.

El savepoint no deshace cambios realizados en un servicio HTTP, en un archivo ni en otro sistema que no participe de la transacción. Tampoco proporciona aislamiento físico separado para el método interno. Su semántica concreta depende del gestor de transacciones y del soporte del driver y del motor de base de datos.

## REQUIRES_NEW: una segunda transacción que puede sobrevivir

Una llamada con `REQUIRES_NEW` necesita una nueva unidad transaccional aunque ya exista una. En la configuración JDBC habitual el contexto externo se suspende, conservando sus recursos hasta que se reanude, y el gestor utiliza otra conexión para el ámbito interno. Este puede tener sus propios parámetros de aislamiento y timeout, según lo que permita el gestor.

Cuando falla el interno y el externo se recupera, el resultado de este laboratorio es el mismo que con `NESTED`: permanecen las marcas 1 y 3. Eso no demuestra que ambos comportamientos sean equivalentes. Hay una segunda prueba indispensable: dejar que el interno confirme y, posteriormente, provocar el fallo del externo. Ahora la marca 2 sobrevive pese a que las otras desaparecen.

Una transacción independiente puede ser adecuada para registrar un intento, incluyendo intentos fallidos, cuando ese registro tiene significado propio. No debe emplearse para guardar un dato que representa el éxito de la operación externa antes de conocer ese éxito. Si la marca interna dice que se completó una importación y luego la externa se revierte, la información persistida se contradice.

También hay problemas cuando la nueva transacción depende de escrituras todavía no confirmadas por la externa. Una clave foránea que apunta a una fila recién insertada por la transacción suspendida puede fallar o quedar esperando, según el motor, el aislamiento y los bloqueos. Un método interno también puede esperar una fila que su llamador tiene bloqueada hasta el commit. El llamador está esperando que termine el interno, así que liberar la conexión normal no basta para resolver ese ciclo.

Dos transacciones físicas en la misma base de datos no ven necesariamente las mismas escrituras. Diseña la independiente como operación autónoma, sin depender de identificadores todavía sin confirmar.

## El pool de conexiones no se suspende junto con la transacción

Cuando un gestor JDBC suspende la transacción externa, la conexión asociada a ella sigue reservada. Si la interna necesita otra conexión del mismo pool y no hay una disponible, puede quedar esperando. En HikariCP, el intento de obtener una conexión está limitado por `connectionTimeout`.

El laboratorio configura deliberadamente una capacidad máxima de una conexión. Tanto `REQUIRED` como `NESTED` completan la operación utilizando la conexión existente, con las tres marcas persistidas. Pero `REQUIRES_NEW` falla al iniciar el nuevo ámbito: se observa `CannotCreateTransactionException`. Como la excepción no era el fallo de dominio que el servicio externo estaba diseñado para recuperar, la transacción externa se revierte también.

Imagina ocho peticiones simultáneas, cada una reteniendo una conexión y necesitando otra para el ámbito interno. Si el pool admite ocho conexiones, las ocho podrían quedarse esperando.

La documentación de Spring advierte que, al usar esta propagación, la capacidad debe superar la cantidad de hilos concurrentes que pueden mantener conexiones externas, al menos en una conexión. Con ocho transacciones externas que necesitan una sola capa interna, nueve conexiones podrían permitir progreso cuando alguna interna termina y libera su recurso. Para permitir que las ocho internas trabajen simultáneamente sin esperar por capacidad, el cálculo ilustrativo sería dieciséis conexiones, suponiendo que no haya otros consumidores.

Estas cantidades no son recomendaciones universales. Hay que considerar cuántas conexiones puede admitir la base de datos, la concurrencia real, otras tareas del proceso, la profundidad de anidamiento y el tiempo de retención. Un segundo `REQUIRES_NEW` dentro del primero puede requerir todavía más conexiones. La medición debe distinguir espera por adquisición de conexión y espera por bloqueos SQL, porque aumentar el pool no corrige necesariamente esta última.

## El significado depende del transaction manager

`DataSourceTransactionManager` vincula una conexión JDBC al contexto transaccional y permite por defecto transacciones anidadas mediante savepoints si el driver los proporciona. `JdbcTransactionManager`, su variante con traducción de excepciones de commit y rollback, mantiene la base JDBC de este modelo.

Con `JpaTransactionManager` hay una salvedad importante: su opción de transacciones anidadas está desactivada por defecto. La documentación explica que, aunque se habilite un savepoint JDBC, ese savepoint se aplica a la conexión, no restaura automáticamente el contexto de persistencia de JPA ni las entidades que mantiene en memoria. Después de una reversión parcial pueden quedar objetos administrados cuyo estado ya no coincide con las filas de la base de datos.

Por ello, activar `nestedTransactionAllowed` no es una solución general a los problemas de rollback parcial en una aplicación que opera mediante repositorios JPA. La elección exige una prueba con el gestor, proveedor y driver reales; cuando se necesita combinar etapas relacionadas, rediseñar la frontera principal puede ser más simple que intentar sincronizar manualmente la base de datos y el contexto de entidades.

En JTA la posibilidad de suspender transacciones depende de la infraestructura disponible, y las transacciones anidadas no son una capacidad portable para todos los proveedores. Tampoco debe extrapolarse automáticamente la prueba JDBC a un gestor reactivo R2DBC. El hecho de usar la misma enumeración de propagación no garantiza que todos los recursos soporten exactamente las mismas operaciones.

## Laboratorio reproducible: resultados después del commit real

Guarda el siguiente programa en un directorio vacío como `Laboratorio.java`. El entorno editorial ejecutó el programa con las versiones indicadas y compilador Eclipse ECJ 3.42.0 (nivel Java 21). Las pruebas comparan las clases de excepción observadas y las filas finales; fallan con `AssertionError` si difieren.

```java title="Laboratorio.java"
import java.util.List;
import com.zaxxer.hikari.HikariConfig;
import com.zaxxer.hikari.HikariDataSource;
import org.springframework.context.annotation.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.transaction.*;
import org.springframework.transaction.annotation.*;

public class Laboratorio {
    static int capacidad = 2;
    static final class Fallo extends RuntimeException {
        private static final long serialVersionUID = 1L;
    }

    @Configuration
    @EnableTransactionManagement
    public static class Config {
        @Bean(destroyMethod = "close")
        HikariDataSource dataSource() {
            HikariConfig c = new HikariConfig();
            c.setJdbcUrl("jdbc:h2:mem:demo;DB_CLOSE_DELAY=-1");
            c.setUsername("sa");
            c.setMaximumPoolSize(capacidad);
            c.setMinimumIdle(0);
            c.setConnectionTimeout(300);
            return new HikariDataSource(c);
        }

        @Bean PlatformTransactionManager transactionManager(HikariDataSource ds) {
            return new DataSourceTransactionManager(ds);
        }

        @Bean JdbcTemplate jdbc(HikariDataSource ds) {
            return new JdbcTemplate(ds);
        }

        @Bean Interno interno(JdbcTemplate j) { return new Interno(j); }
        @Bean Externo externo(JdbcTemplate j, Interno i) { return new Externo(j, i); }
    }

    public static class Interno {
        final JdbcTemplate j;
        Interno(JdbcTemplate j) { this.j = j; }

        void escribir(boolean falla) {
            j.update("insert into marcas values (2)");
            if (falla) throw new Fallo();
        }

        @Transactional(propagation = Propagation.REQUIRED)
        public void required(boolean falla) { escribir(falla); }

        @Transactional(propagation = Propagation.NESTED)
        public void nested(boolean falla) { escribir(falla); }

        @Transactional(propagation = Propagation.REQUIRES_NEW)
        public void nueva(boolean falla) { escribir(falla); }
    }

    public static class Externo {
        final JdbcTemplate j;
        final Interno i;
        Externo(JdbcTemplate j, Interno i) { this.j = j; this.i = i; }

        @Transactional
        public void ejecutar(Propagation p, boolean internaFalla, boolean externaFalla) {
            j.update("insert into marcas values (1)");
            try {
                switch (p) {
                    case REQUIRED -> i.required(internaFalla);
                    case NESTED -> i.nested(internaFalla);
                    case REQUIRES_NEW -> i.nueva(internaFalla);
                    default -> throw new IllegalArgumentException();
                }
            } catch (Fallo e) {
                // Recuperación deliberada de este fallo de dominio.
            }
            j.update("insert into marcas values (3)");
            if (externaFalla) throw new Fallo();
        }
    }

    static void caso(AnnotationConfigApplicationContext ctx, Propagation p,
                     boolean a, boolean b,
                     Class<? extends RuntimeException> error,
                     List<Integer> esperado) {
        var j = ctx.getBean(JdbcTemplate.class);
        j.execute("delete from marcas");
        Class<?> observada = null;
        try { ctx.getBean(Externo.class).ejecutar(p, a, b); }
        catch (RuntimeException e) { observada = e.getClass(); }

        var filas = j.queryForList("select id from marcas order by id", Integer.class);
        if (observada != error || !filas.equals(esperado)) {
            throw new AssertionError(p + ": " + observada + " / " + filas);
        }
        System.out.println(capacidad + " | " + p + " | " + a + " | " + b
            + " | " + (observada == null ? "-" : observada.getSimpleName())
            + " | " + filas);
    }

    public static void main(String[] args) {
        try (var ctx = new AnnotationConfigApplicationContext(Config.class)) {
            ctx.getBean(JdbcTemplate.class).execute("create table marcas(id int primary key)");
            caso(ctx, Propagation.REQUIRED, true, false, UnexpectedRollbackException.class, List.of());
            caso(ctx, Propagation.NESTED, true, false, null, List.of(1, 3));
            caso(ctx, Propagation.REQUIRES_NEW, true, false, null, List.of(1, 3));
            caso(ctx, Propagation.REQUIRED, false, true, Fallo.class, List.of());
            caso(ctx, Propagation.NESTED, false, true, Fallo.class, List.of());
            caso(ctx, Propagation.REQUIRES_NEW, false, true, Fallo.class, List.of(2));
        }
        capacidad = 1;
        try (var ctx = new AnnotationConfigApplicationContext(Config.class)) {
            caso(ctx, Propagation.REQUIRED, false, false, null, List.of(1, 2, 3));
            caso(ctx, Propagation.NESTED, false, false, null, List.of(1, 2, 3));
            caso(ctx, Propagation.REQUIRES_NEW, false, false,
                CannotCreateTransactionException.class, List.of());
        }
    }
}
```

Para reproducirlo con Bash y Java 21, puedes descargar las mismas versiones de las dependencias desde Maven Central y ejecutar el compilador sin instalar Maven. Si ya utilizas un JDK 21, también puedes sustituir la compilación ECJ por `javac -cp "$CP" Laboratorio.java`.

```bash
mkdir -p lib

bajar() {
    grupo=${1//.//}
    artefacto=$2
    version=$3
    base=https://repo.maven.apache.org/maven2
    archivo=$artefacto-$version.jar
    curl -fLsS -o "lib/$archivo" \
        "$base/$grupo/$artefacto/$version/$archivo" || return 1
}

set -e
for m in core jcl beans expression aop context tx jdbc; do
    bajar org.springframework "spring-$m" 6.2.8
done
bajar com.h2database h2 2.3.232
bajar org.eclipse.jdt ecj 3.42.0
bajar com.zaxxer HikariCP 6.3.0
bajar org.slf4j slf4j-api 2.0.17
bajar org.slf4j slf4j-simple 2.0.17
bajar io.micrometer micrometer-observation 1.14.8
bajar io.micrometer micrometer-commons 1.14.8

CP=$(printf '%s:' lib/*.jar)
java -jar lib/ecj-3.42.0.jar -21 -cp "$CP" Laboratorio.java
java -cp ".:$CP" Laboratorio
```

El resultado observado, omitiendo los mensajes informativos del pool, fue el siguiente:

| Pool | Propagación | Falla interna | Falla externa | Excepción final | Filas |
| ---: | --- | --- | --- | --- | --- |
| 2 | REQUIRED | Sí | No | UnexpectedRollbackException | Ninguna |
| 2 | NESTED | Sí | No | Ninguna | 1, 3 |
| 2 | REQUIRES_NEW | Sí | No | Ninguna | 1, 3 |
| 2 | REQUIRED | No | Sí | Fallo | Ninguna |
| 2 | NESTED | No | Sí | Fallo | Ninguna |
| 2 | REQUIRES_NEW | No | Sí | Fallo | 2 |
| 1 | REQUIRED | No | No | Ninguna | 1, 2, 3 |
| 1 | NESTED | No | No | Ninguna | 1, 2, 3 |
| 1 | REQUIRES_NEW | No | No | CannotCreateTransactionException | Ninguna |

En el último caso el fallo ocurre al iniciar la nueva transacción, antes de escribir. Cada grupo cierra su contexto Spring. H2 conserva su base en memoria durante el proceso; se vacía la tabla antes de cada escenario.

Se evita una transacción implícita de prueba, que podría cambiar la propagación observada o revertir los resultados antes de verificarlos. Aquí la consulta se efectúa desde fuera del método externo, después de que el interceptor haya intentado terminar el ámbito físico.

## Cómo elegir una alternativa y verificarla

Si todos los cambios deben confirmarse juntos, mantén `REQUIRED`. Si una parte del trabajo puede descartarse, comprueba si el gestor utilizado ofrece savepoints con las garantías necesarias. Si un registro debe tener vida propia, justifica explícitamente por qué tiene significado incluso después del rollback del principal y evalúa el costo de `REQUIRES_NEW`.

También se puede terminar una transacción principal y comenzar otra desde un orquestador que no mantenga una transacción activa. Esto evita retener dos conexiones para un flujo secuencial, aunque cambia la semántica: si falla la segunda fase, no se revierte la primera automáticamente. El diseño necesita recuperación, compensación o reintentos idempotentes cuando esa separación sea aceptable.

Para publicar un evento únicamente cuando se confirme la escritura principal, otra alternativa es persistir una entrada de outbox dentro de la misma transacción que la operación. Un proceso separado publica luego los eventos confirmados. Esto preserva la atomicidad de los cambios locales y agrega trabajo operativo para entregar, reintentar y deduplicar mensajes; no equivale a una entrega exactamente una vez.

Si el límite deseado no coincide con los métodos de los beans, `TransactionTemplate` permite definir explícitamente el tramo que participa en una transacción y su propagación. Resulta útil para procesar lotes con unidades independientes, pero no elimina las limitaciones del gestor o del pool: solo hace visible en el código la decisión sobre dónde empieza y termina cada ámbito.

Antes de llevar una modificación a producción, revisa también las [reglas de rollback de excepciones comprobadas](/posts/spring-transactional-rollback-checked-exceptions/) y replica las seis combinaciones principales con el motor y gestor utilizados realmente. Mide conexiones activas, solicitudes pendientes y duración de transacciones bajo concurrencia, además de consultar los datos finales desde fuera de cada ámbito. No aceptes como prueba que una llamada haya retornado normalmente si no se ha comprobado qué escrituras se confirmaron.

Elegir propagación es elegir qué puede persistir cuando otras partes de la operación fallan. El estado final de la base de datos, y no la ausencia de una excepción, debe ser el criterio de que esa decisión es correcta.
