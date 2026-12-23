Un método de servicio tiene la anotación `@Transactional`, inserta una fila y luego lanza una excepción. El controlador recibe el error, devuelve una respuesta que indica que la operación falló y, sin embargo, al consultar la base de datos aparece la fila. Antes de atribuir el problema al motor SQL o al controlador JDBC, hay que observar qué clase de excepción abandonó el método.

En la configuración habitual de Spring, sin reglas adicionales, una excepción de tipo `RuntimeException` o `Error` provoca la reversión de la transacción; una excepción comprobada (*checked exception*) no necesariamente. Esta diferencia no es una propiedad de SQL ni significa que Java considere menos importante un error de negocio. Es una política del interceptor transaccional.

El laboratorio de este artículo separa seis casos: excepción no comprobada, excepción comprobada, regla explícita `rollbackFor`, excepción capturada internamente, marca programática de rollback y regla `noRollbackFor`. Usa un contexto real de Spring Framework, JDBC y una base H2 en memoria. Se observa la fila después de la llamada al servicio, no solo el mensaje de error. No se prueba una aplicación Spring Boot completa, un servidor HTTP, JPA ni una base de datos de producción.

## El problema no empieza en el controlador

Pensemos en un servicio que registra una reserva y debe validar una condición antes de completar el proceso. Si la comprobación falla después del primer INSERT, hay dos decisiones diferentes: cómo comunicar el rechazo y qué hacer con el estado persistido.

Si se utiliza una excepción comprobada personalizada, el compilador de Java obliga normalmente a manejarla o declararla. Esa exigencia estática no determina qué hace el gestor transaccional. La anotación de Spring define una política que puede coincidir o no con la intención del desarrollador.

Esto importa porque un controlador puede traducir cualquier excepción de negocio a un mismo código de respuesta. Tanto un rechazo que conserva la fila como uno que la revierte pueden aparecer como un error idéntico ante el cliente. El resultado HTTP deja de ser suficiente para inferir si la transacción terminó mediante commit o rollback.

Cuando una aplicación informa que no pudo crear una reserva, el cliente podría permitir que se intente nuevamente. Si la primera fila se confirmó, el segundo intento puede generar un registro extra o violar una restricción única. Esa consecuencia no se corrige cambiando un código HTTP. La política de atomicidad del caso de uso debe corresponder con aquello que la interfaz promete al usuario.

## Diferenciar la regla de excepción y los límites de la transacción

La [documentación de Spring sobre rollback](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/rolling-back.html) describe cómo el interceptor decide revertir cuando una excepción sale del método interceptado. Para aplicar esta política deben cumplirse las condiciones para que la llamada pase por ese interceptor.

No basta con escribir la anotación en cualquier clase. En el modo habitual basado en proxies, el servicio debe obtenerse del contexto de Spring y la invocación debe recorrer el proxy. Una llamada desde un método a otro de la misma instancia no atraviesa por sí misma el proxy del segundo método. La anotación tampoco crea una transacción si el objeto se instancia directamente con `new` fuera del mecanismo correspondiente.

Otro límite es el recurso transaccional: el gestor seleccionado debe controlar el recurso usado por la operación. En nuestro ejemplo, el gestor JDBC y `JdbcTemplate` reciben el mismo `DataSource`. Para una aplicación con varias fuentes de datos, el hecho de ver una transacción activa no demuestra automáticamente que todas las conexiones de la operación estén inscritas en ella.

Por eso un diagnóstico eficaz empieza por dos preguntas, en este orden: ¿existía realmente una transacción para la escritura? y, si existía, ¿qué decidió el interceptor cuando terminó el método?

## Montar un experimento aislado

Utilizamos Spring Framework 6.2.7, H2 2.3.232 y OpenJDK 21.0.13.1. Las versiones se fijan para reproducibilidad, no porque sean las últimas publicadas. El ejemplo carga el contexto desde código Java, sin iniciar un servidor ni conectarse a ninguna base de datos externa.

En un directorio nuevo, descarga los módulos que utiliza el ejemplo del repositorio Maven Central:

```bash
mkdir -p lib
for module in spring-core spring-jcl spring-beans spring-tx \
              spring-jdbc spring-context spring-aop spring-expression; do
  curl -fsSLo "lib/$module.jar" \
    "https://repo.maven.apache.org/maven2/org/springframework/$module/6.2.7/$module-6.2.7.jar"
done
curl -fsSLo lib/h2.jar \
  https://repo.maven.apache.org/maven2/com/h2database/h2/2.3.232/h2-2.3.232.jar
```

En un proyecto real puedes resolver esos artefactos con Maven o Gradle y usar las versiones administradas por tu proyecto. En el entorno aislado no se necesitó introducir un archivo de configuración ni instalar otra herramienta de construcción.

Guardar el siguiente programa como `TxDemo.java`. El método de comprobación recibe una acción, registra si salió una excepción y consulta cuántas filas quedaron para el identificador del caso. Cada identificador es independiente y no hay transacción abierta alrededor de la llamada de prueba.

```java title="TxDemo.java"
import java.sql.*;
import javax.sql.DataSource;
import org.h2.jdbcx.JdbcDataSource;
import org.springframework.context.annotation.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.transaction.annotation.*;
import org.springframework.transaction.interceptor.TransactionAspectSupport;

public class TxDemo {
  static class Rejected extends Exception {}
  @Configuration
  @EnableTransactionManagement
  static class Config {
    @Bean DataSource source() {
      JdbcDataSource ds = new JdbcDataSource();
      ds.setURL("jdbc:h2:mem:rollback;DB_CLOSE_DELAY=-1");
      return ds;
    }
    @Bean JdbcTemplate jdbc(DataSource ds) {
      return new JdbcTemplate(ds);
    }
    @Bean DataSourceTransactionManager transactionManager(DataSource ds) {
      return new DataSourceTransactionManager(ds);
    }
    @Bean Service service(JdbcTemplate jdbc) {
      return new Service(jdbc);
    }
  }
  public static class Service {
    final JdbcTemplate jdbc;
    Service(JdbcTemplate jdbc) { this.jdbc = jdbc; }
    void write(int id) {
      jdbc.update("insert into reservation(id) values (?)", id);
    }
    @Transactional
    public void unchecked() {
      write(1);
      throw new IllegalStateException("rejected");
    }
    @Transactional
    public void checked() throws Rejected {
      write(2);
      throw new Rejected();
    }
    @Transactional(rollbackFor = Rejected.class)
    public void explicit() throws Rejected {
      write(3);
      throw new Rejected();
    }
    @Transactional
    public void swallowed() {
      write(4);
      try { throw new IllegalStateException("rejected"); }
      catch (IllegalStateException e) { /* intentionally swallowed */ }
    }
    @Transactional
    public void marked() {
      write(5);
      TransactionAspectSupport.currentTransactionStatus()
          .setRollbackOnly();
    }
    @Transactional(noRollbackFor = IllegalStateException.class)
    public void kept() {
      write(6);
      throw new IllegalStateException("rejected");
    }
  }
  interface Action { void run() throws Exception; }
  static void check(JdbcTemplate jdbc, String name, int id,
      Action a, boolean throwsExpected, int expected) throws Exception {
    boolean caught = false;
    try { a.run(); }
    catch (Rejected | IllegalStateException e) { caught = true; }
    int rows = jdbc.queryForObject(
      "select count(*) from reservation where id=?", Integer.class, id);
    System.out.println(name + " raised=" + caught + " rows=" + rows);
    if (caught != throwsExpected || rows != expected)
      throw new AssertionError(name);
  }
  public static void main(String[] args) throws Exception {
    try (var ctx = new AnnotationConfigApplicationContext(Config.class)) {
      var jdbc = ctx.getBean(JdbcTemplate.class);
      jdbc.execute("create table reservation(id int primary key)");
      var svc = ctx.getBean(Service.class);
      check(jdbc,"unchecked",1,svc::unchecked,true,0);
      check(jdbc,"checked",2,svc::checked,true,1);
      check(jdbc,"explicit",3,svc::explicit,true,0);
      check(jdbc,"swallowed",4,svc::swallowed,false,1);
      check(jdbc,"marked",5,svc::marked,false,0);
      check(jdbc,"kept",6,svc::kept,true,1);
      System.out.println("Spring " + org.springframework.core.SpringVersion.getVersion());
      try (Connection c = ctx.getBean(DataSource.class).getConnection()) {
        System.out.println(c.getMetaData().getDatabaseProductVersion());
      }
    }
  }
}
```

Compila y ejecuta con un JDK 21 completo:

```bash
javac -cp 'lib/*' TxDemo.java
java -cp '.:lib/*' TxDemo
```

En la ejecución registrada aquí, el entorno exponía el módulo compilador pero no el ejecutable `javac`. Para compilar se utilizó su punto de entrada con las rutas de los JAR expandidas explícitamente:

```bash
CP=$(printf '%s:' lib/*.jar)
java -m jdk.compiler/com.sun.tools.javac.Main -cp "$CP" TxDemo.java
java -cp '.:lib/*' TxDemo
```

La modalidad de ejecución directa de archivos fuente (`java TxDemo.java`) no funcionó en este caso: el proxy CGLIB no pudo resolver el tipo de la excepción personalizada desde su cargador de clases. La compilación previa y el classpath normal resolvieron esa diferencia. El comando de ejecución usa el separador de rutas de Linux. En Windows debe adaptarse a la sintaxis de la plataforma. La URL H2 mantiene abierta la base en memoria durante la ejecución, de manera que las consultas posteriores ven el estado confirmado por el servicio.

## Resultado: la fila cuenta una historia distinta del error

Esta fue la salida de las seis aserciones ejecutadas con las versiones indicadas:

```text
unchecked raised=true rows=0
checked raised=true rows=1
explicit raised=true rows=0
swallowed raised=false rows=1
marked raised=false rows=0
kept raised=true rows=1
Spring 6.2.7
2.3.232 (2024-08-11)
```

El proceso terminó correctamente y cada caso verificó tanto la presencia de la excepción como el número de filas esperado. No se trata de una inferencia a partir de las anotaciones: las consultas de recuento se ejecutaron sobre H2 después de que terminara la llamada al proxy.

| Método probado | Error visible para el llamador | Filas conservadas | Explicación |
| --- | --- | --- | --- |
| `unchecked` | Sí | 0 | Política predeterminada para `RuntimeException` |
| `checked` | Sí | 1 | Política predeterminada para excepción comprobada |
| `explicit` | Sí | 0 | Regla por tipo `rollbackFor` |
| `swallowed` | No | 1 | El interceptor no ve la excepción capturada |
| `marked` | No | 0 | Se marcó la transacción para rollback |
| `kept` | Sí | 1 | Regla explícita que excluye la excepción de rollback |

El caso `checked` es particularmente útil: el método y el interceptor ejecutan acciones coherentes con la configuración, aunque el resultado pueda contradecir la expectativa del equipo. La excepción llega al llamador, pero la fila permanece.

Por el contrario, `marked` demuestra que se puede obtener un retorno normal sin que exista commit. Esta posibilidad es relevante si la arquitectura utiliza un objeto de resultado con un indicador de rechazo, en lugar de excepciones, para comunicar los fallos de negocio. No debe suponerse que un método que devuelve un valor ha confirmado sus modificaciones.

## Escoger una regla que exprese la intención de negocio

Si un rechazo debe cancelar todas las escrituras de la reserva, una regla precisa en el método que orquesta la operación permite conservar la excepción comprobada sin alterar su significado para otros consumidores:

```java
@Transactional(rollbackFor = Rejected.class)
public void reserve() throws Rejected {
    // Escribir y validar dentro de esta unidad de trabajo.
}
```

La referencia a la clase es preferible a una coincidencia por nombre. El [contrato de la anotación](https://docs.spring.io/spring-framework/docs/6.2.x/javadoc-api/org/springframework/transaction/annotation/Transactional.html) admite ambas representaciones; las reglas por cadenas pueden coincidir con nombres de excepciones que contienen el patrón y provocar resultados inesperados al introducir otras clases con nombres parecidos. La regla tipada expresa la relación de herencia de forma directa.

Una alternativa consiste en diseñar `Rejected` como subclase de `RuntimeException`. Eso permite obtener rollback con la configuración habitual y reduce la necesidad de repetir anotaciones. No es universalmente mejor: cambia el contrato de manejo de la excepción para todos los consumidores. Si hay una API interna que declara explícitamente cuáles rechazos deben tratarse, cambiar la jerarquía solo por conveniencia transaccional puede ocultar esa intención del compilador.

A partir de Spring Framework 6.2 se dispone también de una política global para efectuar rollback con cualquier excepción. La [guía de configuración declarativa](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/annotations.html) describe la opción `rollbackOn = ALL_EXCEPTIONS` de `@EnableTransactionManagement`. Es una alternativa razonable para sistemas nuevos que prefieren una política general de todo o nada. No activaría esta opción en una aplicación existente sin inventariar las operaciones que deliberadamente conservan resultados cuando registran ciertos rechazos. El laboratorio anterior no activa ni prueba este ajuste global.

En ocasiones una regla `noRollbackFor` representa una decisión legítima, por ejemplo, confirmar un registro que no debe perderse si una validación concreta posterior termina con una excepción. Sin embargo, hay que evaluar cuidadosamente ese límite: si el registro es una auditoría que debe persistir aunque la reserva se revierta, una transacción independiente puede expresar mejor la necesidad que una excepción excluida de rollback en toda la operación.

## Qué ocurre cuando se atrapa la excepción

Si una excepción se captura dentro del mismo método anotado y no sale de él, el interceptor normalmente ve una terminación satisfactoria. El caso `swallowed` ejecuta una escritura y captura un error que no proviene de la base de datos. A continuación termina normalmente, por eso la fila permanece.

El ejemplo no demuestra que una captura garantice el commit para todos los motores y todas las capas. Una excepción originada por una operación SQL puede dejar una transacción en estado inválido según el motor. También puede existir una llamada a otro método transaccional que haya marcado la transacción para rollback antes de que el método exterior capture la excepción. En ambos casos, una terminación normal en el servicio exterior no necesariamente permite hacer commit.

Si se necesita traducir un error a un resultado de negocio sin propagar la excepción, hay otra opción:

```java
catch (Rejected e) {
    TransactionAspectSupport.currentTransactionStatus()
        .setRollbackOnly();
    return false;
}
```

Este fragmento supone una transacción activa dentro de una llamada interceptada, y un método cuyo retorno es booleano. Es una propuesta de diseño, no un séptimo experimento; el laboratorio comprobó el mismo mecanismo de marca, aunque sin ese bloque de captura. La contrapartida es que el servicio se acopla a la infraestructura transaccional. Si el código puede ejecutarse fuera de ese contexto, conviene revisar la ubicación de la marca o escoger una política declarativa.

## Propagación: confirmar una operación incluye las llamadas que participan

Una segunda trampa aparece cuando dos servicios anotados usan `Propagation.REQUIRED`. En una llamada desde un servicio a otro, ambos pueden compartir la misma transacción física. Si el servicio interno lanza una excepción que causa rollback y el servicio exterior la captura, el intento de confirmación exterior puede terminar con `UnexpectedRollbackException`. La [guía de propagación](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/tx-propagation.html) explica por qué el llamador necesita saber que la confirmación que esperaba no ocurrió.

Este escenario no se ha ejecutado aquí: nuestro laboratorio usa llamadas independientes al mismo proxy y demuestra exclusivamente la decisión de rollback de cada llamada. La distinción ayuda a no sobreextrapolar su salida. En una aplicación con propagación anidada, el diagnóstico debe considerar quién abrió la transacción, quién participó en ella y cuándo se marcó el rollback.

Una opción es `REQUIRES_NEW`, que abre un ámbito físico independiente. Podría ser apropiada para una auditoría cuyo ciclo de vida no coincide con el de la reserva. Pero convertir indiscriminadamente los servicios internos en transacciones nuevas puede confirmar cambios que debían revertirse juntos y aumenta la presión sobre las conexiones disponibles. El diseño del límite gana más importancia que el tipo de excepción.

Considera también lo que una transacción JDBC no controla. Si el servicio ya envió un correo o hizo un pago por medio de una API remota, revertir una fila de la base de datos no retira ese efecto externo. Para separar escrituras atómicas de trabajo externo puede ser necesario persistir una intención de envío y procesarla posteriormente. La [guía de idempotencia de POST en Spring](/posts/idempotencia-http-post-spring-postgresql/) complementa ese recorrido: impedir que el reintento cree una segunda reserva es un requisito distinto de revertir una ejecución fallida.

## Cómo comprobar qué sucede en una aplicación real

Evitaría comenzar con un test unitario que solo invoque directamente el método del servicio y compruebe que la excepción se lanzó. Esa prueba puede ser valiosa para la regla de negocio, pero no demuestra que el interceptor transaccional exista ni que el gestor actúe sobre la conexión.

Una prueba de integración debería ejecutar el caso de uso por medio de un bean del contexto. Después debe consultar, desde otro ámbito de transacción, los efectos que se pretendían revertir. Si el propio test está anotado con una transacción que se revierte automáticamente al finalizar, las observaciones que se hacen dentro de la prueba pueden reflejar cambios todavía no confirmados. Un test que confunde su propio límite con el del servicio puede pasar y dejar un problema real sin detectar. Revisa también que el gestor de transacciones utilizado por la prueba sea el mismo que selecciona el servicio en producción.

En este tipo de operación elegiría varias aserciones: resultado entregado al llamador, existencia o ausencia del registro principal, número de registros secundarios e invariantes de consistencia del estado. Si existe un mecanismo de publicación de eventos, verificaría también si el registro que habilita su publicación quedó confirmado. Estas comprobaciones deben ajustarse al contrato concreto, no al supuesto de que todas las excepciones deben resultar en el mismo efecto.

Además, añadiría al menos un caso de éxito que confirme ambos registros que forman parte del trabajo. Sin ese control, una configuración defectuosa que nunca guarda nada podría hacer pasar una batería de pruebas orientadas exclusivamente a fallos.

Para investigar el problema en un entorno de desarrollo sin datos privados puedes habilitar temporalmente el nivel DEBUG sobre los paquetes de transacciones y el gestor JDBC. Los registros permiten encontrar la apertura del ámbito, si participa otro método y si se solicita commit o rollback. No es necesario habilitar trazas con parámetros sensibles ni trasladar esos registros a producción. El estado de la base sigue siendo la comprobación decisiva.

Finalmente, si la prueba utiliza H2 por comodidad pero producción emplea PostgreSQL, MySQL u otro motor, ejecuta también los casos principales en un entorno del mismo tipo. El ejemplo anterior demuestra la política declarativa del interceptor en combinación con JDBC y H2, no las particularidades de restricciones diferidas, bloqueo, concurrencia ni fallos de commit de todos los motores.

## Criterio de revisión antes de aprobar un cambio

Al revisar un servicio transaccional, no preguntaría simplemente si tiene `@Transactional`. Comprobaría quién invoca al servicio, qué gestor participa en las escrituras, qué ocurre con cada excepción que cruza el límite y qué efectos se conservan ante una respuesta de rechazo.

Una excepción comprobada puede ser una forma excelente de modelar una condición de negocio; no obliga a aceptar un commit parcial. `rollbackFor` permite ajustar el comportamiento de modo explícito. El diseño correcto es aquel en el que una prueba independiente observa exactamente las filas que el contrato del caso de uso promete conservar, incluso si el mensaje de error que ve el cliente es el mismo.
