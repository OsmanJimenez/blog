Si una aplicación solo admite una suscripción activa por cuenta, puedes probar la regla con un repositorio simulado. Pero ese test no te dice si el esquema realmente impide guardar dos suscripciones activas ni si permite conservar el historial. Con Spring Boot, Testcontainers y `@ServiceConnection` puedes comprobar ambas cosas contra PostgreSQL sin instalar el motor en el equipo ni reservar un puerto fijo.

El punto no es reemplazar todas las pruebas por contenedores. Es verificar, con el mismo motor que usas al desplegar, las garantías que dependen de ese motor.

## El caso: una suscripción activa y un historial completo

Imagina una tabla en la que cerrar una suscripción significa guardar su fecha de finalización. Mientras `ended_at` sea `NULL`, la suscripción sigue activa:

- Una cuenta puede tener varias suscripciones cerradas.
- Una cuenta puede tener una única suscripción activa.
- Dos cuentas distintas pueden tener una suscripción activa cada una.
- Cuando cierres la suscripción activa, la cuenta debe poder crear otra.

Un `UNIQUE (account_id)` resolvería el segundo punto y rompería el primero. Un índice sobre `(account_id, ended_at)` tampoco expresa la regla: con el tratamiento habitual de `NULL` en PostgreSQL, una restricción única sobre esas dos columnas no bloquea dos filas activas con idéntica cuenta. En su lugar, utiliza un [índice único parcial de PostgreSQL](https://www.postgresql.org/docs/16/indexes-partial.html): solo las filas activas participan en la unicidad.

Con mocks puedes probar cómo responde el servicio cuando el repositorio rechaza la operación; no puedes comprobar que se produzca ese rechazo. H2 sigue siendo útil para otras pruebas, pero su [gramática de CREATE INDEX](https://h2database.com/html/commands.html#create_index) no incluye la cláusula `WHERE` de esta migración. Si escribes otro esquema solo para H2, tu prueba ya no verifica el mismo contrato SQL.

## Dependencias: Java 21, Spring Boot 3.5.16 y PostgreSQL 16.16

El ejemplo fija Spring Boot **3.5.16**, Java **21** y la imagen oficial **`postgres:16.16-bookworm`**. El [catálogo de dependencias de Boot 3.5.16](https://docs.spring.io/spring-boot/3.5/appendix/dependency-versions/coordinates.html) administra Testcontainers **1.21.4**. Usa aquí las coordenadas de Testcontainers **1.x**, no las de los ejemplos para 2.x. Es una combinación concreta para el laboratorio, no una sugerencia de cambiar de rama tu aplicación por esta prueba.

En el `pom.xml` de un proyecto Maven con una clase `@SpringBootApplication` en el paquete `example.subscriptions`, usa este padre y estas dependencias:

```xml title="pom.xml · fragmento"
<parent>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-parent</artifactId>
  <version>3.5.16</version>
  <relativePath/>
</parent>

<properties>
  <java.version>21</java.version>
</properties>

<dependencies>
  <dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-jdbc</artifactId>
  </dependency>
  <dependency>
    <groupId>org.postgresql</groupId>
    <artifactId>postgresql</artifactId>
    <scope>runtime</scope>
  </dependency>
  <dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-test</artifactId>
    <scope>test</scope>
  </dependency>
  <dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-testcontainers</artifactId>
    <scope>test</scope>
  </dependency>
  <dependency>
    <groupId>org.testcontainers</groupId>
    <artifactId>postgresql</artifactId>
    <scope>test</scope>
  </dependency>
</dependencies>
```

Para este laboratorio, `schema.sql` está en los recursos del test. En un proyecto con Flyway o Liquibase, la versión útil de esta prueba debe ejecutar las migraciones que desplegarás; no mantengas otro esquema paralelo. De lo contrario, una migración omitida podría pasar desapercibida aunque todos los tests estén en verde.

```sql title="src/test/resources/schema.sql"
CREATE TABLE subscriptions (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id VARCHAR(80) NOT NULL,
  ended_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX subscriptions_one_active_per_account
  ON subscriptions (account_id)
  WHERE ended_at IS NULL;
```

## Configuración: dejar el contenedor en manos de Spring

Declara un bean de tipo `PostgreSQLContainer<?>` en una configuración de prueba. Spring Boot inicia el contenedor como parte del contexto y lo detiene cuando lo cierra. [`@ServiceConnection`](https://docs.spring.io/spring-boot/3.5/reference/testing/testcontainers.html) permite descubrir los detalles JDBC que devuelve el contenedor, incluido el puerto asignado. No hace falta escribir `spring.datasource.url` ni publicar el puerto del contenedor en el 5432 de tu equipo.

Importa esa configuración explícitamente. No se necesita la extensión JUnit de Testcontainers ni `@Container` en esta variante: aquí Spring Boot administra el ciclo de vida. Para un servicio sin integración de conexión compatible, `@DynamicPropertySource` es otra opción, pero no conviene configurar dos mecanismos distintos para el mismo datasource.

```java title="src/test/java/example/subscriptions/SubscriptionRulesTest.java"
package example.subscriptions;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.testcontainers.containers.PostgreSQLContainer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest(properties = "spring.sql.init.mode=always")
@Import(SubscriptionRulesTest.Containers.class)
class SubscriptionRulesTest {

    @TestConfiguration(proxyBeanMethods = false)
    static class Containers {
        @Bean
        @ServiceConnection
        PostgreSQLContainer<?> postgres() {
            return new PostgreSQLContainer<>("postgres:16.16-bookworm");
        }
    }

    @Autowired
    JdbcTemplate jdbc;

    @Test
    void rejectsSecondActiveSubscriptionForSameAccount() {
        jdbc.update("INSERT INTO subscriptions (account_id) VALUES (?)", "demo-a");

        assertThatThrownBy(() ->
            jdbc.update("INSERT INTO subscriptions (account_id) VALUES (?)", "demo-a")
        ).isInstanceOf(DuplicateKeyException.class);
    }

    @Test
    void preservesHistoryAndAllowsDifferentAccounts() {
        jdbc.update("INSERT INTO subscriptions (account_id) VALUES (?)", "demo-b");
        jdbc.update("""
            UPDATE subscriptions SET ended_at = CURRENT_TIMESTAMP
            WHERE account_id = ? AND ended_at IS NULL
            """, "demo-b");
        jdbc.update("""
            INSERT INTO subscriptions (account_id, ended_at)
            VALUES (?, CURRENT_TIMESTAMP)
            """, "demo-b");
        jdbc.update("INSERT INTO subscriptions (account_id) VALUES (?)", "demo-b");
        jdbc.update("INSERT INTO subscriptions (account_id) VALUES (?)", "demo-c");

        assertThat(jdbc.queryForObject("""
            SELECT count(*) FROM subscriptions WHERE account_id = ?
            """, Long.class, "demo-b")).isEqualTo(3L);

        assertThat(jdbc.queryForObject("""
            SELECT count(*) FROM subscriptions
            WHERE ended_at IS NULL AND account_id IN (?, ?)
            """, Long.class, "demo-b", "demo-c")).isEqualTo(2L);
    }
}
```

Aquí `spring.sql.init.mode=always` activa la inicialización SQL de Boot para una base no embebida. Solo va en esta prueba con `schema.sql`. Si usas Flyway o Liquibase en el proyecto real, elimina esa propiedad de la prueba y aplica tus migraciones habituales.

Los métodos del ejemplo no comparten datos entre sí: cada uno usa sus propias cuentas. No se anota la clase con `@Transactional`. Una violación de unicidad deja la transacción explícita en estado fallido hasta el rollback; el ejemplo usa operaciones JDBC fuera de esa transacción para que el caso del duplicado no confunda la aserción con un fallo por transacción abortada. A mayor escala, elige un mecanismo de aislamiento explícito: volver a sembrar datos por caso, usar esquemas separados o hacer rollback cuando la prueba no necesite observar un commit real.

## Cómo ejecutarlo y saber si la prueba aporta algo

Desde un proyecto con Maven Wrapper y un entorno capaz de ejecutar contenedores:

```bash
./mvnw -version
docker info
./mvnw -Dtest=SubscriptionRulesTest test
```

El resultado esperado es que se inicie PostgreSQL, se ejecute el esquema y pasen los dos métodos. Es un ejemplo sintético con expectativas derivadas de la documentación, no un reporte de ejecución. La primera vez, el entorno puede necesitar descargar la imagen y las dependencias.

Haz una comprobación adicional en una copia local: quita temporalmente la sentencia que crea el índice, vuelve a ejecutar la prueba y restáurala. Sin el índice, la prueba que espera el rechazo debe fallar, mientras que el caso de historial sigue siendo válido. Si cambias el índice parcial por un índice único sin `WHERE`, el historial ya no funcionará. Ese contraste es lo valioso: los dos casos juntos detectan tanto un esquema demasiado permisivo como uno demasiado restrictivo.

Para un servicio real, añade una prueba en otro nivel si la garantía que te interesa es la respuesta de la API. Esta clase comprueba el contrato SQL y la traducción de la excepción en JDBC; no afirma que tu endpoint transforme correctamente el conflicto en una respuesta HTTP ni que tu flujo de reintentos sea idempotente.

## Qué revisar cuando funciona localmente pero no en CI

- **No encuentra un entorno de contenedores:** comprueba `docker info` desde el mismo usuario y entorno que ejecuta Maven. Instalar la herramienta de línea de comandos no basta si el ejecutor no puede llegar a un daemon compatible. Revisa los [requisitos oficiales del runtime](https://java.testcontainers.org/supported_docker_environment/).
- **Falla antes de arrancar PostgreSQL:** separa la descarga de la imagen de la conexión JDBC. Verifica el nombre de la imagen, el acceso al registro y las políticas del ejecutor. Cambiar la URL del datasource no desbloquea una descarga.
- **La tabla no existe:** confirma que Boot encontró `src/test/resources/schema.sql` y que activaste la inicialización solo para el laboratorio. En una aplicación real, revisa si el mecanismo de migraciones se ejecutó y en qué esquema dejó la tabla.
- **Los fallos dependen del orden:** comprueba si los casos reutilizan las mismas cuentas o un contenedor de larga duración sin limpiar la base. Reutilizar el contexto ahorra arranques, pero no reinicia las filas de cada prueba.
- **La versión de producción es distinta:** pon en CI la misma versión mayor de PostgreSQL y las mismas extensiones relevantes. Para una migración entre versiones mayores, considera probar ambas; para repetir exactamente la imagen, fija un digest además de revisar cómo se actualiza.

Conviene empezar con pocas pruebas de este tipo: una restricción importante, una consulta que dependa del dialecto y una migración que quieras asegurar que arranca desde cero. Deja los mocks para las decisiones del servicio y las pruebas contra PostgreSQL para lo que solo PostgreSQL puede garantizar.

Si el flujo también depende de mensajes entre servicios, separa esas pruebas de las del contrato SQL. La comparación de [Kafka y REST en Spring Boot](/posts/kafka-vs-rest-spring-boot-cuando-usar/) explica qué garantías cambian al introducir eventos.
