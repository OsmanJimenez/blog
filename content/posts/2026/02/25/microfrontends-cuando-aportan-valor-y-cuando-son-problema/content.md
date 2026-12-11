Pocos patrones arquitectónicos en el ecosistema web generan tanta distancia entre la promesa teórica y el resultado real como los **microfrontends**. En conferencias y diagramas de alto nivel prometen autonomía total, despliegues independientes y migraciones tecnológicas sin dolor. En la práctica, muchos equipos pequeños terminan heredando una aplicación distribuida difícil de depurar, más lenta para el usuario final y bloqueada por coordinaciones manuales cada vez que cambia una librería compartida.

Evaluar microfrontends no es una decisión sobre herramientas de *bundling* como Module Federation o Single-SPA. Es ante todo una **decisión organizacional con consecuencias técnicas permanentes**.

## El problema que realmente justifican los microfrontends

Un microfrontend no existe para "ordenar código" ni para mejorar el rendimiento de carga —de hecho, suele empeorar el rendimiento inicial si no se gestiona con extremo rigor—. Su razón de ser principal es **desacoplar la cadencia de despliegue y operación de múltiples equipos autónomos que trabajan sobre un mismo producto web**.

Tiene sentido evaluar su adopción cuando concurren factores como:

1. **Escala organizacional real:** varios equipos independientes (frecuentemente más de tres o cuatro *squads* estables) bloqueándose mutuamente en un mismo pipeline de integración y despliegue.
2. **Ciclos de negocio con ritmos distintos:** por ejemplo, un módulo de *checkout* o facturación regulada que requiere despliegues controlados conviviendo con un catálogo comercial que cambia varias veces al día.
3. **Migraciones graduales de sistemas heredados:** reemplazar progresivamente un frontend *legacy* de gran tamaño por una arquitectura moderna sin congelar el desarrollo del negocio durante un año.

Si un único equipo de cuatro o seis personas mantiene todo el producto, dividir el frontend en cinco repositorios desplegables por separado rara vez aumenta la velocidad: simplemente sustituye conflictos de Git por conflictos en tiempo de ejecución.

## Monolito modular vs. microfrontends

Antes de distribuir el despliegue conviene comparar la alternativa más subestimada de la ingeniería frontend: el **monolito modular** (un único artefacto desplegable con fronteras estrictas entre dominios, validación de dependencias mediante lint y compilación rápida).

| Criterio | Monolito modular | Microfrontends |
|---|---|---|
| **Despliegue independiente por dominio** | No (pipeline unificado, aunque puede ser muy rápido) | Sí, cada equipo despliega su artefacto |
| **Consistencia visual y Design System** | Alta y verificada en compilación | Compleja; riesgo de versiones divergentes en producción |
| **Tamaño del bundle y rendimiento** | Óptimo (tree-shaking y chunking globales) | Mayor sobrecarga (runtimes, contratos remotos, duplicación de dependencias) |
| **Seguridad de tipos entre módulos** | Estricta en tiempo de compilación con TypeScript | Contratos en runtime; requiere pruebas de contrato |
| **Complejidad de CI/CD y observabilidad** | Baja a moderada | Alta (versionado, rollbacks coordinados, trazabilidad distribuida) |
| **Aislamiento de fallos en runtime** | Requiere límites de error explícitos | Requiere *error boundaries*, timeouts y fallbacks por remoto |
| **Ideal para** | 1 a 3 equipos o dominios muy acoplados | Múltiples equipos autónomos con fronteras de negocio claras |

## Límites funcionales: el punto donde casi todo se decide

La regla de oro para particionar un frontend es la misma que en arquitectura de sistemas distribuidos: **corta por subdominios de negocio verticales, nunca por capas técnicas ni por fragmentos diminutos de pantalla**.

Un corte razonable separa rutas completas o capacidades de negocio autocontenidas (por ejemplo: *Facturación*, *Analítica*, *Gestión de catálogo*). Un corte problemático intenta convertir el encabezado, la barra lateral, cada tarjeta y el botón de notificaciones en microfrontends independientes desplegados por separado: eso produce acoplamiento distribuido, saltos de layout (CLS) y cascadas de red.

## Dependencias compartidas y el mito de la libertad tecnológica

Una de las promesas más repetidas es poder mezclar React, Angular, Vue y Svelte en la misma pantalla sin fricción. En la realidad del navegador, cargar dos o tres frameworks simultáneamente multiplica el JavaScript descargado, penaliza métricas como INP y LCP, complica el manejo del foco de accesibilidad y duplica el esfuerzo del sistema de diseño.

Incluso cuando todos los equipos usan el mismo framework, la gestión de dependencias compartidas (*singletons* como el router, el cliente de autenticación o la librería UI) introduce un dilema constante:

- **Si compartes demasiadas dependencias con versiones estrictas**, pierdes la independencia de despliegue porque actualizar el framework exige coordinar a todos los equipos.
- **Si no compartes dependencias**, el usuario termina descargando múltiples copias de bibliotecas pesadas.

:::warning
La independencia de despliegue es incompatible con compartir estado global complejo o librerías con cambios frecuentes sin versionado semántico estricto.
:::

## Comunicación entre aplicaciones y manejo de fallos

Cuando dos microfrontends necesitan intercambiar información, el acoplamiento debe mantenerse mínimo y explícito:

- **La URL como fuente principal de estado compartido:** parámetros de ruta y *query strings* funcionan sin dependencias compartidas y preservan navegación e historial.
- **Eventos desacoplados o contratos mínimos:** `CustomEvent` tipados o un bus pequeño para notificaciones puntuales (por ejemplo, `session:expired` o `cart:updated`), nunca para sincronizar árboles enteros de estado.
- **Autenticación y contexto en el *shell*:** el contenedor principal resuelve sesión y navegación global; los remotos reciben un contrato de solo lectura o un proveedor de tokens.

En observabilidad, cada microfrontend debe poder fallar sin derribar la aplicación completa. Si un remoto no responde o lanza una excepción de inicialización, el *shell* necesita un estado degradado limpio y telemetría que identifique exactamente qué versión de qué remoto falló.

## Escenarios hipotéticos de decisión

### Escenario A: Startup SaaS con 8 desarrolladores frontend y 6 módulos
El problema real es un tiempo de compilación lento y PRs que se pisan entre sí. **Recomendación:** monolito modular con fronteras por dominio, reglas de ESLint que prohíban imports cruzados indebidos y mejoras de CI. Los microfrontends añadirían meses de infraestructura sin resolver un problema organizacional inexistente.

### Escenario B: Plataforma financiera con 5 equipos autónomos y un módulo heredado en migración
Dos equipos mantienen módulos críticos en un framework antiguo mientras tres equipos nuevos construyen capacidades nuevas con ciclos de entrega semanales. **Recomendación:** microfrontends particionados por ruta (composición a nivel de página o *shell* ligero) con un Design System basado en tokens CSS compartidos. Aquí el costo de integración se paga con autonomía real y mitigación de riesgo.

### Escenario C: Portal de contenido o comercio electrónico enfocado en SEO y velocidad
El tráfico orgánico y la conversión dependen directamente de HTML rápido y Core Web Vitals óptimos. **Recomendación:** priorizar composición en el servidor o generación estática antes que composición pesada en cliente mediante JavaScript federado.

## Señales inequívocas de una implementación incorrecta

1. **Despliegues en tren obligatorios:** para publicar un cambio en el microfrontend A hay que desplegar simultáneamente el *shell* y el microfrontend B. Es un **monolito distribuido**, lo peor de ambos mundos.
2. **Base de datos de estado global compartida en el navegador:** todos los remotos leen y mutan el mismo *store* gigante.
3. **Inconsistencia visual evidente:** botones, fuentes, modales y espaciados cambian de aspecto al pasar de una pestaña a otra.
4. **Imposibilidad de levantar un flujo en local:** un desarrollador necesita clonar y arrancar seis repositorios para probar una pantalla.

Los microfrontends son una herramienta valiosa para escalar organizaciones de ingeniería grandes, no una insignia de madurez técnica. Antes de adoptarlos, agota el potencial de un monolito modular bien disciplinado: en la mayoría de los productos entrega mayor velocidad real con una fracción del costo operativo.
