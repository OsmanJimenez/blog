Una aplicación puede iniciar correctamente y estar mal configurada. Pensemos en un servicio que genera informes: el número de intentos de conexión debe quedar entre uno y cinco, el destino debe existir como ajuste obligatorio y la espera debe poder expresarse con una unidad de tiempo. Si alguien despliega el servicio con nueve intentos o elimina el destino, una excepción quizá aparezca solo cuando llegue la primera solicitud. Ese retraso convierte un error de configuración, que debería detectarse en segundos, en una incidencia de ejecución.

Para estos grupos de parámetros, **`@ConfigurationProperties` con `@Validated` permite que Spring Boot convierta los valores a tipos Java y compruebe restricciones al crear el bean de configuración**. En un contexto normal de inicialización anticipada, un valor fuera de rango evita completar el arranque. `@Value` sigue siendo útil para inyectar un valor aislado, pero convertir una cadena a entero no implica que ese entero tenga sentido.

La diferencia se puede observar sin arrancar un servidor HTTP. En un laboratorio con Spring Boot 3.4.6, Spring Framework 6.2.7, Hibernate Validator 8.0.2.Final y OpenJDK 21.0.13.1, probamos siete escenarios mediante contextos reales de Spring. El bean tipado rechazó configuraciones inválidas y el ejemplo con `@Value` aceptó nueve intentos. No medimos velocidad de arranque ni desplegamos en Kubernetes.

## Separar presencia, conversión y validez

Supongamos que tenemos esta configuración:

```yaml title="application.yml"
report:
  endpoint: demo
  timeout: 500ms
  retry:
    attempts: 2
```

Ante cualquier cambio, queremos distinguir tres preguntas que se suelen mezclar:

- ¿Hay un valor para la propiedad o existe una alternativa explícita?
- ¿Puede convertirse al tipo que utiliza Java?
- Una vez convertido, ¿respeta las reglas que espera el componente?

Una cadena como `9` satisface la segunda pregunta para un `int`. No satisface la tercera cuando el máximo permitido es cinco. Una cadena como `banana` ni siquiera representa una duración: falla antes de que podamos contrastar reglas de negocio. Y una cadena formada solo por un espacio puede existir, pero no identificar correctamente el destino.

La decisión de permitir valores por defecto también forma parte de ese contrato. Podemos establecer dos segundos de espera y tres intentos si son elecciones seguras para el servicio, pero no deberíamos inventar un destino cuando no se proporciona. Un valor obligatorio expresa que el operador debe tomar una decisión explícita antes de poner la aplicación en marcha.

No todos los problemas de configuración se resuelven poniendo más anotaciones. El formato y la unidad pueden verificarse durante la conversión. La semántica de una propiedad corresponde a sus restricciones. Y que un destino exista como cadena no garantiza que un servidor externo esté conectado, responda o acepte las credenciales. Ese último problema exige otras comprobaciones.

## El límite de una inyección con @Value

Un componente pequeño puede recibir una sola propiedad por constructor:

```java
class Parser {
  private final int attempts;

  Parser(@Value("${report.retry.attempts:3}") int attempts) {
    this.attempts = attempts;
  }
}
```

El ejemplo usa un valor alternativo ante la ausencia de la clave. Si el componente se construye por Spring, el contenedor resuelve la expresión y convierte la cadena en un entero. No hace falta que la clase lea directamente variables de entorno ni que sepa cómo interpretarlas.

Esa simplicidad es valiosa. Cuando hay pocas propiedades independientes, introducir una clase adicional para cada una sería ceremonia innecesaria. También es posible comprobar los argumentos en un constructor y lanzar una excepción si son inválidos. Por tanto, sería incorrecto decir que es imposible validar valores procedentes de `@Value`; simplemente no existe en el ejemplo la validación automática de restricciones agrupadas de las propiedades de Boot.

El patrón empieza a ser costoso cuando veinte componentes usan expresiones que comparten prefijo pero no definición. Si modificamos una clave, debemos encontrar todos los consumidores. Si dos consumidores usan distintos valores por defecto para la misma propiedad, el comportamiento puede variar dentro del mismo proceso. Además, un grupo de valores jerárquicos resulta menos natural de administrar como expresiones individuales.

Las dos anotaciones tampoco son intercambiables en todos los detalles. La documentación oficial explica que `@Value` admite ciertas formas de resolución relajada si se usa el nombre canónico, pero su capacidad no equivale a la del enlazador de propiedades estructuradas. Permite expresiones SpEL; `@ConfigurationProperties` no las evalúa. No conviene migrar expresiones que dependen de evaluación sin decidir primero cómo representar ese cálculo.

## El contrato tipado

El ejemplo del laboratorio utiliza un record inmutable. Agrupa la configuración que consumirá el generador de informes y hace explícitos los valores alternativos.

```java
@ConfigurationProperties("report")
@Validated
public record Settings(
    @NotBlank String endpoint,
    @DefaultValue("2s") Duration timeout,
    @NotNull @Valid @DefaultValue Retry retry) {

  public record Retry(
      @Min(1) @Max(5) @DefaultValue("3") int attempts) {}
}
```

El prefijo permite buscar propiedades relativas a `report`. El nombre de la propiedad `retry.attempts` se deriva de los componentes del record. Spring Boot convierte las unidades de duración mediante su infraestructura de enlace, por lo que el consumidor no necesita utilizar `Long.parseLong` ni multiplicar manualmente segundos por mil.

`@Validated` hace que Spring Boot aplique validación al bean durante el enlace de configuración. La anotación `@NotBlank` rechaza un destino nulo, vacío o formado únicamente por espacios. Las anotaciones `@Min` y `@Max` definen límites inclusivos para el entero.

El caso anidado es especialmente importante: `@Valid` indica que también deben revisarse las restricciones del objeto hijo. `@DefaultValue` sin un valor textual en la propiedad `retry` hace que Boot cree el objeto incluso cuando todo el bloque está ausente. Con ello, el valor del componente `attempts` procede de su propio valor por defecto. `@NotNull` declara que no queremos un hijo nulo. No es un sustituto de `@Valid`: presencia y validez del hijo son problemas distintos.

En este contrato el destino es una etiqueta sintética, no una URL utilizada para abrir una conexión. Si el servicio real requiere un URI HTTPS, elegir el tipo `URI` y validar esquema y host sería mejor que considerar cualquier texto no vacío como suficiente. Ninguna de las restricciones de prueba supone que el destino sea realmente accesible.

## Registro y dependencias

Para que el bean exista es necesario registrarlo. Una opción que no depende del escaneo ambiguo de paquetes es usar `@EnableConfigurationProperties(Settings.class)` en una clase de configuración. Si tenemos muchos tipos relacionados y están en paquetes conocidos, `@ConfigurationPropertiesScan` evita mantener una lista manual. Para estos records con enlace por constructor no debemos añadir `@Component` como alternativa improvisada.

La siguiente declaración de dependencias corresponde a un proyecto Maven que ya usa el parent o BOM de Spring Boot 3.4.6. La dependencia principal del servicio puede estar incluida en otro starter, como el de web; no necesitamos introducir un servidor solo para enlazar propiedades.

```xml
<dependencies>
  <dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter</artifactId>
  </dependency>
  <dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-validation</artifactId>
  </dependency>
</dependencies>
```

El starter de validación incorpora una implementación de Bean Validation. Agregar únicamente los imports de Jakarta no es garantía de validación en tiempo de ejecución. También se puede añadir el procesador de metadatos de configuración como herramienta de compilación para mejorar el autocompletado del IDE. Ese procesador no ejecuta la validación del arranque.

El objeto enlazado puede inyectarse luego por constructor. El componente recibe una dependencia tipada, no una conexión directa al contenedor. Cuando escribamos un test de su lógica de generación, podremos construir una instancia de `Settings` con datos de prueba. Ese test aislado no sustituye al test de enlace: construir un record manualmente no activa por sí mismo Bean Validation.

## Un experimento que no inicia un servidor

El siguiente programa contiene dos configuraciones de Spring independientes. La primera registra el record y utiliza la infraestructura de Boot para enlazar y validar. La segunda registra un bean que solo recibe el entero mediante `@Value`; el configurador de placeholders permite resolver sus expresiones en el contexto mínimo.

Cada caso abre su propio `AnnotationConfigApplicationContext`. Colocamos las propiedades de la prueba en un `MapPropertySource` de prioridad alta. Usar contextos separados impide que una configuración válida o inválida quede reutilizada por el siguiente escenario. Para reproducir el ejercicio no es necesario instalar un servicio de informes, disponer de red local ni compartir credenciales. El programa no contiene llamadas a esa clase de servicio.

El archivo completo puede compilarse con Java 21 y la ruta de clases de las dependencias anteriores. En la ejecución editorial las dependencias se resolvieron como JAR de Maven Central, usando Spring Boot 3.4.6 y las versiones que declara su BOM: Spring Framework 6.2.7, Hibernate Validator 8.0.2.Final, Jakarta Validation 3.0.2, ClassMate 1.7.0, JBoss Logging 3.6.1.Final, Expressly 5.0.0, Jakarta EL 5.0.1 y Micrometer 1.14.7.


```java title="Lab.java"
import java.util.Map;
import java.time.Duration;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.properties.*;
import org.springframework.boot.context.properties.bind.validation.BindValidationException;
import org.springframework.boot.context.properties.bind.DefaultValue;
import org.springframework.context.annotation.*;
import org.springframework.context.support.PropertySourcesPlaceholderConfigurer;
import org.springframework.core.env.MapPropertySource;
import org.springframework.validation.annotation.Validated;

public class Lab {
  @ConfigurationProperties("report")
  @Validated
  public record Settings(
      @NotBlank String endpoint,
      @DefaultValue("2s") Duration timeout,
      @NotNull @Valid @DefaultValue Retry retry) {

    public record Retry(@Min(1) @Max(5) @DefaultValue("3") int attempts) {}
  }

  @Configuration(proxyBeanMethods = false)
  @EnableConfigurationProperties(Settings.class)
  static class Typed {}

  @Configuration(proxyBeanMethods = false)
  static class Loose {
    @Bean
    static PropertySourcesPlaceholderConfigurer placeholders() {
      return new PropertySourcesPlaceholderConfigurer();
    }
    @Bean
    int attempts(@Value("${report.retry.attempts:3}") int n) {
      return n;
    }
  }

  static AnnotationConfigApplicationContext open(Class<?> config,
      Map<String, Object> props) {
    var ctx = new AnnotationConfigApplicationContext();
    ctx.getEnvironment().getPropertySources()
       .addFirst(new MapPropertySource("fixture", props));
    ctx.register(config);
    try {
      ctx.refresh();
      return ctx;
    } catch (RuntimeException ex) {
      ctx.close();
      throw ex;
    }
  }

  static void check(boolean value, String description) {
    if (!value) throw new AssertionError(description);
    System.out.println("OK " + description);
  }
  static void fails(Map<String, Object> props, Class<?> expected, String name) {
    try (var ignored = open(Typed.class, props)) {
      throw new AssertionError("Unexpected success: " + name);
    } catch (RuntimeException ex) {
      for (Throwable t = ex; t != null; t = t.getCause()) {
        if (expected.isInstance(t)) {
          System.out.println("OK " + name + ": " + t.getClass().getSimpleName());
          return;
        }
      }
      throw ex;
    }
  }

  public static void main(String[] args) {
    try (var ctx = open(Typed.class, Map.of("report.endpoint", "demo",
        "report.timeout", "500ms", "report.retry.attempts", "2"))) {
      var s = ctx.getBean(Settings.class);
      check(s.timeout().equals(Duration.ofMillis(500)) &&
          s.retry().attempts() == 2, "binding and conversion");
    }
    try (var ctx = open(Typed.class, Map.of("report.endpoint", "demo"))) {
      var s = ctx.getBean(Settings.class);
      check(s.timeout().equals(Duration.ofSeconds(2)) &&
          s.retry().attempts() == 3, "nested defaults");
    }
    fails(Map.of("report.endpoint", "demo", "report.retry.attempts", "9"),
        BindValidationException.class, "attempts out of range");
    fails(Map.of("report.retry.attempts", "3"), BindValidationException.class,
        "missing endpoint");
    fails(Map.of("report.endpoint", " "), BindValidationException.class,
        "blank endpoint");
    fails(Map.of("report.endpoint", "demo", "report.timeout", "banana"),
        org.springframework.boot.context.properties.bind.BindException.class,
        "malformed duration");
    try (var ctx = open(Loose.class, Map.of("report.retry.attempts", "9"))) {
      check(ctx.getBean("attempts", Integer.class) == 9, "Value accepts 9");
    }
  }
}
```

El comando de compilación habitual, si los JAR se encuentran en una carpeta local llamada `jars`, es este:

```bash
javac -parameters -cp 'jars/*' Lab.java
java -cp '.:jars/*' Lab
```

En el entorno de laboratorio no estaba disponible el ejecutable `javac` como comando, aunque el módulo compilador sí estaba presente. Utilizamos `java -m jdk.compiler/com.sun.tools.javac.Main` con el classpath expandido de los JAR y el mismo argumento `-parameters`. La ejecución terminó con código cero. No dependió de un `Boolean` declarado en un archivo ni de valores de configuración simulados a mano: se creó un contenedor real y se comprobó su comportamiento.

## Qué pasó en cada escenario

Estas fueron las siete comprobaciones de la ejecución, excluyendo los avisos que el contenedor imprime cuando cancela la inicialización.

| Entrada | Resultado observado |
| --- | --- |
| Destino, `500ms`, dos intentos | Arranque correcto; duración de 500 ms e intentos igual a dos |
| Solo destino | Arranque correcto; espera de dos segundos y tres intentos |
| Nueve intentos | `BindValidationException` en la cadena de causas |
| Destino ausente | `BindValidationException` |
| Destino compuesto por un espacio | `BindValidationException` |
| Duración `banana` | `BindException` |
| Nueve intentos mediante `@Value` | El bean entero fue creado con el valor nueve |

El resultado esperado del experimento es comprobar que la creación se detiene, no coincidir con una cadena completa de texto de un log. El contexto puede envolver la excepción original en otros tipos de excepción. Recorrer las causas conserva una comprobación más precisa que buscar palabras como «error» o «bind» en la salida. El último caso realiza una comprobación positiva de que el entero nueve está presente en el bean; no se limita a observar que no hubo excepción.

El error de una duración inválida es distinto al de exceso de intentos. En el primer caso no se logró convertir la entrada a tipo Java; en el segundo, la conversión produjo un entero y la validación identificó una restricción incumplida. Esa diferencia indica qué reparar al diagnosticar una aplicación.

## Migrar sin cambiar silenciosamente los valores efectivos

Supongamos que tenemos cinco beans que utilizan estas propiedades como expresiones individuales. Antes de sustituirlas, conviene inventariar las claves y los valores alternativos actuales; los nuevos nombres deben preservar, cuando sea posible, el contrato ya utilizado por los archivos de configuración y los despliegues.

Un equipo puede comenzar por extraer un pequeño grupo, por ejemplo el relativo a reintentos. Debe mantener los mismos valores efectivos para las configuraciones válidas y añadir restricciones únicamente después de comprobar que las configuraciones reales las satisfacen. No tiene sentido endurecer un límite sin revisar servidores que antes usaban valores superiores, salvo que rechazar esos valores sea una decisión intencional.

Un cambio particularmente delicado aparece cuando un valor antes se interpretaba como segundos sin unidad. Si se migra directamente a `Duration`, la unidad por defecto de un número simple es milisegundos, salvo configuración alternativa. Es mejor usar unidades explícitas en las fuentes de configuración e incluir una prueba que verifique el valor convertido. En caso de necesitar compatibilidad con números existentes, `@DurationUnit` permite expresar la unidad predeterminada de forma explícita.

Las variables de entorno también merecen un caso de prueba. La convención documentada de Boot para formarlas desde nombres canónicos es sustituir puntos por guiones bajos, quitar guiones y convertir a mayúsculas. Así, `report.retry.attempts` corresponde a `REPORT_RETRY_ATTEMPTS`. No todos los tipos de fuentes de propiedades siguen estas reglas de la misma forma; debemos revisar la precedencia y probar con el mecanismo de configuración realmente empleado.

El laboratorio usó un mapa de prioridad alta, de modo que no comprobó el orden completo de archivos YAML, variables de entorno, perfiles o argumentos de línea de comandos. Esas verificaciones son tareas adicionales para un despliegue real.

## Cuando un error no aparece al crear el bean

Si un valor fuera de rango no impide el arranque, comprueba estas condiciones antes de culpar al enlazador:

1. ¿El tipo con `@ConfigurationProperties` está realmente registrado y creado en ese contexto?
2. ¿Tiene `@Validated` y está presente una implementación compatible de Bean Validation?
3. ¿La propiedad es anidada y falta `@Valid` o el hijo no existe?
4. ¿El valor realmente sobreescribe el esperado o hay otra fuente con mayor prioridad?
5. ¿El contexto usa creación perezosa de beans y todavía no ha construido la configuración?

En algunos sistemas es útil rechazar incluso propiedades desconocidas dentro del prefijo mediante `ignoreUnknownFields=false`. Esta decisión encuentra ciertos errores de digitación que, con la tolerancia habitual, pueden quedar ocultos al utilizar un valor por defecto. Sin embargo, puede dificultar una transición coordinada cuando diferentes versiones del servicio comparten la misma configuración. Debe planificarse y probarse como un endurecimiento del contrato, no habilitarse indiscriminadamente.

No es recomendable imprimir una configuración completa mediante el `toString()` del record para diagnosticar el problema. En aplicaciones que incluyen secretos, esa representación puede exponer valores sensibles. Registra el nombre de la propiedad, la naturaleza de la restricción incumplida y la procedencia del dato cuando sea segura, sin incluir credenciales. El hecho de convertir un secreto a un tipo Java no lo protege automáticamente.

Si las reglas incluyen relaciones entre dos propiedades, por ejemplo que una espera total no pueda ser inferior a la espera entre intentos, la validación individual ya no expresa el contrato. Se puede introducir una restricción de clase propia de Jakarta Bean Validation o un validador apropiado. No forma parte del laboratorio anterior; conviene agregar casos positivos y negativos para documentar esa relación.

En cuanto a la comprobación de dependencias externas, la validación de configuración no debe convertirse en un proceso de red impredecible. Un destino válido sintáctica y semánticamente puede no responder. Una sonda de disponibilidad, una estrategia de reconexión o una comprobación operacional permite distinguir un error de ajuste de una interrupción temporal. También conviene separar este objetivo de la política de reintentos del consumidor, sobre todo cuando repetir una operación puede duplicar efectos. Para ese problema independiente, consulta la guía de [idempotencia HTTP POST con Spring y PostgreSQL](/posts/idempotencia-http-post-spring-postgresql/).

## Cómo elegir entre ambas alternativas

Un `@Value` aislado, fácil de localizar y con un valor alternativo deliberado, es razonable para un interruptor o un texto sencillo. Si varias clases comparten una política, hay estructuras anidadas, tipos especiales o límites necesarios para operar, el coste de definir un contrato es pequeño frente al de depurar configuraciones inconsistentes.

La regla práctica no consiste en cambiar toda expresión por un record. Consiste en poner la validación en el límite donde el dato externo entra al sistema. Mantener los parámetros relacionados en un bean explícito permite revisar qué puede faltar, qué tipos se aceptan y qué valores deben rechazar el arranque. Para verificar ese comportamiento no basta con que un archivo parezca correcto: ejecuta al menos un caso de configuración válida y otro inválido contra el contexto real que crea el bean.

## Referencias para profundizar

- [Spring Boot 3.4: configuración externalizada](https://docs.spring.io/spring-boot/3.4/reference/features/external-config.html).
- [Spring Boot 3.4: contrato de ConfigurationProperties](https://docs.spring.io/spring-boot/3.4/api/java/org/springframework/boot/context/properties/ConfigurationProperties.html).
- [Spring Framework: inyección basada en Value](https://docs.spring.io/spring-framework/reference/core/beans/annotation-config/value-annotations.html).
- [Hibernate Validator 8: documentación de referencia](https://docs.hibernate.org/validator/8.0/reference/en-US/html_single/).
