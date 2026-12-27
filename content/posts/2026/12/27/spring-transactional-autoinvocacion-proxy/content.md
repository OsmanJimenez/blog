Un servicio Spring puede estar correctamente registrado como bean, contener un método público anotado con `@Transactional` y, aun así, conservar una escritura que debería haberse revertido. La diferencia puede estar en una sola línea: quién invoca el método.

Si la llamada pasa por el proxy transaccional de Spring, el interceptor tiene la oportunidad de aplicar la configuración de la anotación. Si un método de la instancia llama a otro de esa misma instancia con `this`, la segunda llamada normalmente no pasa por ese proxy. No se crea una nueva frontera transaccional a partir de la anotación interna.

La solución no siempre consiste en añadir `@Transactional` a más métodos. Primero hay que decidir si la transacción pertenece a toda la operación, a una colaboración entre servicios o a un fragmento que debe controlarse explícitamente.

El laboratorio reproducido en esta guía utiliza **Spring Framework 6.2.7, OpenJDK 21.0.13.1, JDBC y H2 2.3.232** en memoria. Ejecutó ocho casos y pasó 28 comprobaciones: incluye la presencia de proxies CGLIB, transacciones activas durante la escritura, excepciones y filas confirmadas después de cada llamada. No inició Spring Boot, un servidor HTTP ni una base externa; tampoco prueba JPA, WebFlux o AspectJ.

## Una misma anotación, dos rutas de entrada

Imagina un flujo de importación que registra un evento y luego rechaza la operación al detectar un dato inválido. El objetivo es que la escritura se revierta si el trabajo falla.

```java
public class ImportService {

    public void importFile() {
        this.saveEvent();
    }

    @Transactional
    public void saveEvent() {
        // INSERT de un evento
        throw new IllegalStateException("Datos inválidos");
    }
}
```

Spring puede crear un proxy alrededor del servicio: una referencia intermediaria que intercepta invocaciones y aplica la infraestructura transaccional antes de delegarlas a la instancia de negocio. La entrada pública a `saveEvent()` desde otro componente de Spring puede iniciar una transacción, escribir y revertir cuando la excepción sale del método.

En cambio, entrar por `importFile()` no activa por sí mismo una transacción, porque ese método no tiene una configuración transaccional aplicable. Cuando el objeto destino llama a `this.saveEvent()`, el trayecto entre ambos métodos es una invocación interna del objeto, no una segunda invocación de su proxy.

Eliminar la palabra `this` no cambia esa semántica: llamar simplemente a `saveEvent()` sigue siendo una llamada interna. Tampoco resuelve el problema que el método sea público.

La [guía oficial de @Transactional](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/annotations.html) y la [documentación de mecanismos de proxy](https://docs.spring.io/spring-framework/reference/core/aop/proxying.html) distinguen la configuración predeterminada basada en proxies de la instrumentación de clases que puede realizar AspectJ.

El efecto final también depende del contexto. Si no había una transacción externa, la llamada interna no inicia la que se declaró en el método. Si ya había una, la escritura puede participar en ella. Lo que falta es la aplicación de la configuración transaccional específica del método invocado internamente, no necesariamente toda actividad transaccional.

## Lo que comprueba el experimento

Para eliminar otras variables de la ecuación, todos los fallos del laboratorio usan la misma excepción no comprobada: una subclase de `RuntimeException`. El gestor JDBC y el componente de escritura comparten el mismo `DataSource`.

Fuera de una transacción, las conexiones que utiliza este ejemplo conservan el modo autocommit habitual. El INSERT se confirma por sí mismo antes de que el método lance la excepción. Dentro de una transacción controlada por Spring, `JdbcTemplate` accede a la conexión asociada a esa transacción. El gestor puede entonces coordinar la reversión de los cambios.

El [contrato de DataSourceTransactionManager](https://docs.spring.io/spring-framework/docs/6.2.x/javadoc-api/org/springframework/jdbc/datasource/DataSourceTransactionManager.html) explica la relación entre la fuente de datos, la conexión y el hilo. Es importante que ambos componentes del ejemplo compartan ese recurso: observar una transacción activa no implica que cualquier escritura de cualquier conexión participe en ella.

Consultamos `TransactionSynchronizationManager.isActualTransactionActive()` en el instante de cada INSERT. Esa señal de diagnóstico, descrita en la [API de TransactionSynchronizationManager](https://docs.spring.io/spring-framework/docs/6.2.x/javadoc-api/org/springframework/transaction/support/TransactionSynchronizationManager.html), es complementaria al resultado persistido. No sustituye la consulta de la tabla después de completar la operación.

Las filas tienen dos identificadores, el caso de prueba y la fase de escritura: `outer` para la operación externa e `inner` para la función auxiliar. Así podemos saber si la transacción conservó ambas, solo una o ninguna.

## Reproducir el contexto de Spring con una base local

Utiliza un directorio nuevo que no pertenezca a tu aplicación. En el laboratorio se fijaron estas versiones para mantener el ejemplo reproducible, sin presentarlas como las versiones más recientes. Descarga los nueve JAR oficiales desde Maven Central:

```bash
mkdir -p lib
for module in spring-core spring-jcl spring-beans spring-tx \
              spring-jdbc spring-context spring-aop spring-expression; do
  curl -fsSLo "lib/${module}.jar" \
    "https://repo.maven.apache.org/maven2/org/springframework/${module}/6.2.7/${module}-6.2.7.jar"
done
curl -fsSLo lib/h2.jar \
  https://repo.maven.apache.org/maven2/com/h2database/h2/2.3.232/h2-2.3.232.jar
```

En Maven o Gradle, usa las versiones administradas por tu plataforma. H2 mantiene abierta la base en el mismo proceso Java según la [documentación de bases en memoria](https://h2database.com/html/features.html).

Guarda el programa como `TxSelfDemo.java`. Define dos clases de negocio con métodos públicos, un gestor transaccional, una plantilla para transacciones programáticas y la sonda que mide el estado de cada escritura. La configuración exige proxies basados en clases para que la evidencia no dependa de la existencia de una interfaz.


```java title="TxSelfDemo.java"
import java.util.*;
import javax.sql.DataSource;
import org.h2.jdbcx.JdbcDataSource;
import org.springframework.aop.support.AopUtils;
import org.springframework.context.annotation.*;
import org.springframework.core.SpringVersion;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.*;
import org.springframework.transaction.support.*;

public class TxSelfDemo {
  static class Rejected extends RuntimeException {}
  static class Probe {
    private final JdbcTemplate jdbc;
    final Map<String, Boolean> tx = new LinkedHashMap<>();
    Probe(JdbcTemplate jdbc) { this.jdbc = jdbc; }
    void insert(String id, String phase) {
      tx.put(phase, TransactionSynchronizationManager.isActualTransactionActive());
      jdbc.update("INSERT INTO events(case_id,phase) VALUES (?, ?)", id, phase);
    }
  }

  public static class Writer {
    private final Probe probe;
    private final TransactionTemplate template;
    Writer(Probe probe, TransactionTemplate template) {
      this.probe = probe; this.template = template;
    }
    @Transactional
    public void required(String id, boolean fail) {
      probe.insert(id, "inner");
      if (fail) throw new Rejected();
    }
    public void selfRequired(String id) {
      this.required(id, true);
    }
    @Transactional
    public void outerRequired(String id) {
      probe.insert(id, "outer");
      this.required(id, true);
    }
    @Transactional(propagation=Propagation.REQUIRES_NEW)
    public void requiresNew(String id) {
      probe.insert(id, "inner");
      throw new Rejected();
    }
    @Transactional
    public void selfNew(String id) {
      probe.insert(id, "outer");
      try { this.requiresNew(id); } catch (Rejected expected) {}
    }
    public void programmatic(String id) {
      template.executeWithoutResult(status -> {
        probe.insert(id, "inner");
        throw new Rejected();
      });
    }
  }

  public static class Orchestrator {
    private final Writer writer;
    private final Probe probe;
    Orchestrator(Writer writer, Probe probe) {
      this.writer=writer; this.probe=probe;
    }
    public void externalRequired(String id) {
      writer.required(id, true);
    }
    @Transactional
    public void externalNew(String id) {
      probe.insert(id, "outer");
      try { writer.requiresNew(id); } catch (Rejected expected) {}
    }
  }

  @Configuration(proxyBeanMethods=false)
  @EnableTransactionManagement(proxyTargetClass=true)
  static class Config {
    @Bean DataSource dataSource() {
      JdbcDataSource ds = new JdbcDataSource();
      ds.setURL("jdbc:h2:mem:selfinvocation;DB_CLOSE_DELAY=-1");
      return ds;
    }
    @Bean JdbcTemplate jdbc(DataSource ds) { return new JdbcTemplate(ds); }
    @Bean PlatformTransactionManager txManager(DataSource ds) {
      return new DataSourceTransactionManager(ds);
    }
    @Bean TransactionTemplate template(PlatformTransactionManager tm) {
      return new TransactionTemplate(tm);
    }
    @Bean Probe probe(JdbcTemplate jdbc) { return new Probe(jdbc); }
    @Bean Writer writer(Probe probe, TransactionTemplate template) { return new Writer(probe, template); }
    @Bean Orchestrator orchestrator(Writer writer, Probe probe) { return new Orchestrator(writer, probe); }
  }

  static int assertions;
  static void eq(Object actual, Object expected, String label) {
    if (!Objects.equals(actual,expected)) throw new AssertionError(label + ": expected "+expected+", observed "+actual);
    assertions++;
  }
  static void check(String id, Runnable call, boolean expectedThrown,
                    List<String> expectedRows, Map<String,Boolean> expectedActive,
                    Probe probe, JdbcTemplate jdbc) {
    probe.tx.clear();
    boolean thrown=false;
    try { call.run(); } catch (Rejected e) { thrown=true; }
    List<String> rows=jdbc.queryForList("SELECT phase FROM events WHERE case_id=? ORDER BY phase", String.class, id);
    eq(thrown,expectedThrown,id+" exception");
    eq(rows,expectedRows,id+" persisted rows");
    eq(probe.tx,expectedActive,id+" tx flags");
    System.out.printf("%s -> thrown=%s, rows=%s, tx=%s%n",id,thrown,rows,probe.tx);
  }

  public static void main(String... args) {
    try (var context=new AnnotationConfigApplicationContext(Config.class)) {
      var jdbc=context.getBean(JdbcTemplate.class);
      var writer=context.getBean(Writer.class);
      var o=context.getBean(Orchestrator.class);
      var probe=context.getBean(Probe.class);
      var template=context.getBean(TransactionTemplate.class);
      jdbc.execute("CREATE TABLE events(case_id VARCHAR(40), phase VARCHAR(40), PRIMARY KEY(case_id,phase))");
      System.out.println("ENV Java="+System.getProperty("java.version")+" Spring="+SpringVersion.getVersion()+" H2="+jdbc.queryForObject("SELECT H2VERSION()",String.class));
      eq(AopUtils.isAopProxy(writer), true, "Writer proxied");
      eq(AopUtils.isCglibProxy(writer), true, "Writer CGLIB");
      eq(AopUtils.isAopProxy(o),true,"Orchestrator proxied");
      eq(TransactionSynchronizationManager.isActualTransactionActive(),false,"No test surrounding tx");
      check("externalRequired",()->o.externalRequired("externalRequired"),true,List.of(),Map.of("inner",true),probe,jdbc);
      check("selfRequired",()->writer.selfRequired("selfRequired"),true,List.of("inner"),Map.of("inner",false),probe,jdbc);
      check("outerRequired",()->writer.outerRequired("outerRequired"),true,List.of(),Map.of("inner",true,"outer",true),probe,jdbc);
      check("selfNew",()->writer.selfNew("selfNew"),false,List.of("inner","outer"),Map.of("inner",true,"outer",true),probe,jdbc);
      check("externalNew",()->o.externalNew("externalNew"),false,List.of("outer"),Map.of("inner",true,"outer",true),probe,jdbc);
      check("programmatic",()->writer.programmatic("programmatic"),true,List.of(),Map.of("inner",true),probe,jdbc);
      check("unmanaged",()->new Writer(probe,template).required("unmanaged",true),true,List.of("inner"),Map.of("inner",false),probe,jdbc);
      check("success",()->writer.required("success",false),false,List.of("inner"),Map.of("inner",true),probe,jdbc);
      System.out.println("ASSERTIONS_PASSED="+assertions);
    }
  }
}
```

Compila y ejecuta con JDK 21; los comandos siguientes usan el separador de classpath de Linux:

```bash
javac -cp 'lib/*' TxSelfDemo.java
java -cp '.:lib/*' TxSelfDemo
```

Cuando se realizó la prueba, el entorno tenía el módulo compilador de Java, pero no exponía el ejecutable `javac`. La compilación previa se hizo con el mismo compilador mediante su punto de entrada:

```bash
CP=$(printf '%s:' lib/*.jar)
java -m jdk.compiler/com.sun.tools.javac.Main -cp "$CP" TxSelfDemo.java
java -cp '.:lib/*' TxSelfDemo
```

Se descartó inicialmente la ejecución directa de archivos fuente con `java -cp 'lib/*' TxSelfDemo.java`: el cargador de clases del modo fuente no pudo resolver la subclase generada por CGLIB en este entorno. La compilación previa y el classpath ordinario corrigieron ese fallo. No sería válido interpretar un error de inicialización del contexto como una prueba de que la llamada interna ignora una transacción.

Cada caso consulta el almacenamiento desde fuera del método y verifica tres resultados: si llegó la excepción, cuáles filas se conservaron y qué valor tenía la sonda durante cada escritura. Cuatro comprobaciones adicionales confirman que los dos beans tienen proxy, que el escritor usa CGLIB y que no hay una transacción general alrededor del test.

## Resultados observados

Estos son los resultados de la ejecución que terminó correctamente. Los corchetes con valores de fase indican filas realmente consultadas desde el almacenamiento, no registros de intenciones en memoria.

```text
ENV Java=21.0.13.1 Spring=6.2.7 H2=2.3.232
externalRequired -> thrown=true, rows=[], tx={inner=true}
selfRequired -> thrown=true, rows=[inner], tx={inner=false}
outerRequired -> thrown=true, rows=[], tx={outer=true, inner=true}
selfNew -> thrown=false, rows=[inner, outer], tx={outer=true, inner=true}
externalNew -> thrown=false, rows=[outer], tx={outer=true, inner=true}
programmatic -> thrown=true, rows=[], tx={inner=true}
unmanaged -> thrown=true, rows=[inner], tx={inner=false}
success -> thrown=false, rows=[inner], tx={inner=true}
ASSERTIONS_PASSED=28
```

| Caso | Qué ocurrió al terminar | Explicación |
| --- | --- | --- |
| `externalRequired` | Ninguna fila | La llamada al escritor pasó por su proxy |
| `selfRequired` | Se conservó inner | No se creó la transacción del método interno |
| `outerRequired` | Ninguna fila | La frontera exterior sí estaba interceptada |
| `selfNew` | Se conservaron inner y outer | No se creó la nueva transacción declarada dentro |
| `externalNew` | Se conservó solo outer | El segundo bean recibió una transacción separada |
| `programmatic` | Ninguna fila | La plantilla gestionó el bloque |
| `unmanaged` | Se conservó inner | El escritor creado con new no pasó por el proxy |
| `success` | Se conservó inner | Hubo transacción y retorno normal |

Los dos primeros casos ejecutaron el mismo método y la misma excepción. Solo cambió la ruta de entrada, y con ella qué registros se conservaron.

El último caso confirma que una llamada interceptada sin motivo de rollback conserva su cambio.

## Primera solución: la transacción pertenece al caso de uso

Si la operación completa debe ser indivisible, aplica la frontera en el método que orquesta ese caso de uso y que recibe la invocación externa. Las funciones pequeñas que escriben datos pueden participar sin llevar una anotación independiente.

```java
@Transactional
public void importFile() {
    saveHeader();
    saveRows();
    validateConsistency();
}
```

Esta decisión es adecuada cuando el encabezado y sus filas deben confirmarse juntos. No necesitamos abrir varias transacciones para representar tres métodos Java: todos pueden ejecutar sus escrituras dentro de la misma transacción del caso de uso.

El método `outerRequired` del experimento demuestra este patrón en su forma mínima. Se escribió un evento externo, se invocó internamente la función anotada y su excepción atravesó la frontera exterior. Esa frontera revirtió las dos filas. La sonda devolvió verdadero para ambas fases.

Anotar el método exterior no activa las reglas de una anotación interna que nunca se intercepta. Cambiar `REQUIRED` por `REQUIRES_NEW` no abre una nueva unidad de trabajo por sí solo.

Evita convertir toda una capa en una transacción por defecto. Selecciona el límite por la coherencia que debe preservar, y procura que no permanezca abierto mientras espera una respuesta humana o realiza tareas costosas ajenas a los datos. El objetivo es delimitar la unidad de trabajo, no envolver cada función disponible.

## Segunda solución: cruzar la frontera de otro bean

Separar la operación en un colaborador permite que la entrada al segundo servicio se realice por su proxy. El ejemplo `externalRequired` usa un orquestador que recibe el escritor por inyección, no una instancia creada manualmente.

Este diseño es particularmente valioso si existen reglas de negocio que requieren una propagación diferente. Por ejemplo, la operación exterior puede querer registrar que se intentó importar un archivo, aunque falle una escritura realizada por otro paso. El código exterior captura un rechazo concreto y conserva su registro.

`REQUIRES_NEW` permite expresar que el trabajo interior tiene su propia transacción física, cuando esa anotación se intercepta. La configuración y los costos de esa propagación están descritos en [la documentación de propagación transaccional](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/tx-propagation.html).

En la prueba, `externalNew` dejó la fila outer y revirtió inner. El método interior salió con una excepción, su frontera independiente ejecutó la reversión y el orquestador capturó el rechazo para continuar.

La variante `selfNew` parecía equivalente en el código: conservaba exactamente la misma anotación interior. Sin embargo, dejó las dos filas. No había una frontera interior independiente y el método exterior había capturado el fallo antes de regresar normalmente. La configuración `REQUIRES_NEW` no intervino.

Observa otra sutileza importante: en ambos casos la sonda indicó transacción activa durante las dos escrituras. Un log de «transacción activa» por sí solo no distingue transacciones separadas de dos instrucciones que comparten la misma. Las filas conservadas revelan la diferencia.

En aplicaciones que utilizan conexiones de un pool, abrir una transacción independiente puede requerir una conexión adicional mientras la exterior está suspendida. Antes de elegir este patrón, comprueba que la separación representa una intención real de negocio y que la capacidad y las dependencias entre operaciones no introduzcan esperas circulares. El laboratorio no mide ni dimensiona un pool.

También existe una diferencia con `REQUIRED`: si un colaborador interceptado participa en la transacción exterior y la marca para revertir, capturar su excepción no garantiza que la transacción exterior pueda confirmar. Este escenario puede causar un `UnexpectedRollbackException`; está explicado en la documentación de propagación, pero no se ejecutó aquí.

## Tercera solución: delimitar un bloque con TransactionTemplate

A veces la frontera debe situarse dentro de un método que realiza otras tareas no transaccionales, y crear un bean adicional solo para envolver tres instrucciones puede perjudicar la claridad del diseño.

En ese escenario puedes gestionar expresamente la transacción mediante `TransactionTemplate`. Se construye con el gestor apropiado y recibe un bloque que ejecutará como unidad de trabajo:

```java
public void importFile() {
    // Preparación que no necesita la transacción.
    template.executeWithoutResult(status -> {
        saveHeader();
        saveRows();
        validateConsistency();
    });
    // Continuar después de que termine el bloque.
}
```

El método `programmatic` del experimento no estaba anotado. Aun así, dentro del callback había una transacción activa y la excepción no comprobada hizo que la escritura se revirtiera. La frontera no dependía de que un método interno fuese interceptado porque la plantilla gestionó el ciclo de vida.

La [guía oficial de transacciones programáticas](https://docs.spring.io/spring-framework/reference/data-access/transaction/programmatic.html) describe la configuración de propagación y aislamiento, el tratamiento de excepciones y la posibilidad de marcar el estado para rollback.

La plantilla utiliza los ajustes transaccionales que le hayas asignado. Con su configuración habitual de `REQUIRED`, se incorpora a una transacción compatible si ya existe; no interpretes cada callback como una transacción física independiente. En el experimento su llamada se hizo sin una transacción previa.

También tienes que decidir cómo comunica el callback los fallos: si capturas internamente una excepción y devuelves normalmente, puede que necesites marcar explícitamente el rollback en el estado suministrado. Consulta el artículo sobre [las reglas de rollback en @Transactional](/posts/spring-transactional-rollback-checked-exceptions/) para distinguir la frontera de la política que se aplica cuando ocurre un error.

## Lo que no conviene usar como primer arreglo

Cambiar de proxy JDK a proxy basado en clases no arregla por sí mismo una autoinvocación. El fenómeno se origina porque la llamada al objeto destino no vuelve a atravesar la infraestructura de interceptación. El laboratorio utiliza CGLIB y reproduce igualmente la pérdida de la frontera.

La visibilidad de los métodos merece otra revisión independiente. Los proxies JDK representan interfaces; los de clases tienen sus propias restricciones de sobreescritura. Un método privado o final no se vuelve interceptable por añadir una anotación. En el laboratorio los métodos son públicos y las clases proxyables, precisamente para no mezclar ambas causas.

Spring también documenta la posibilidad de inyectar una referencia al propio proxy o recurrir a `AopContext.currentProxy()`. Son opciones más acopladas a la infraestructura. No las probamos; preferimos que la separación arquitectónica se pueda leer directamente en el constructor y en las colaboraciones.

Otra alternativa es AspectJ, que puede interceptar llamadas internas mediante instrumentación del código. Requiere configurar una modalidad diferente de aplicación de aspectos y sus herramientas correspondientes. Sería una decisión explícita de arquitectura, no una consecuencia automática de instalar otra dependencia. No se activó en este laboratorio.

## Diagnóstico antes de cambiar el servicio

Para investigar un caso real, empieza por un test donde la escritura se produzca antes de un fallo controlado. Recorre el servicio como lo hace el consumidor habitual, obteniendo la dependencia del contexto de Spring.

Comprueba la existencia del proxy con `AopUtils.isAopProxy()`, la actividad transaccional en el punto de escritura y el resultado persistido fuera de la llamada. Estas comprobaciones aportan información distinta: que exista un proxy no prueba que una llamada concreta haya activado su interceptor.

Si el test tiene una transacción exterior automática, puede ocultar el error de invocación interna porque sus escrituras participan en esa transacción de prueba. Ejecuta también casos sin esa envoltura y verifica qué ocurre después de terminar el caso de uso.

| Necesidad de negocio | Diseño que merece considerarse |
| --- | --- |
| Confirmar juntas las escrituras de un proceso | Frontera exterior declarativa |
| Separar verdaderamente dos unidades de trabajo | Colaborador con su propia configuración |
| Delimitar unas instrucciones específicas del método | TransactionTemplate |
| Interceptar llamadas internas de manera general | Evaluar instrumentación AspectJ |

Repite estas pruebas con tu gestor real, repositorios y dependencias antes de actualizar un servicio en producción; aquí no se evaluaron gestores múltiples ni procesos asíncronos.

La anotación describe una intención, pero no determina por sí sola el recorrido de la invocación. Antes de discutir la excepción que debería causar rollback, identifica dónde se abrió la transacción que estás esperando que Spring revierta.
