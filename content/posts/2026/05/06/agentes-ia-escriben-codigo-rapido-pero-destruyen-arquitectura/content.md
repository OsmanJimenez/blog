La conversación pública alrededor de los agentes de programación suele girar en torno a la velocidad: cuántas líneas generan por minuto, cuántas pantallas prototipan en una tarde o cuántos tickets pueden resolver sin intervención humana. Esa métrica oculta una asimetría incómoda que cualquier equipo de ingeniería descubre tras unas semanas de uso intensivo: **escribir código nunca fue la parte más cara del software; mantener coherente un sistema que evoluciona durante años sí lo es**.

Un agente autónomo optimiza de forma natural para cerrar el objetivo inmediato del *prompt*. Si nadie impone restricciones explícitas de diseño, el camino más corto hacia una compilación en verde casi siempre erosiona silenciosamente las fronteras del sistema.

## Generar código no es diseñar software

Diseñar software implica decidir **qué no debe depender de qué**, dónde trazar límites que resistan cambios futuros y qué complejidad conviene rechazar hoy para no pagarla multiplicada en seis meses. Un modelo de lenguaje, en cambio, opera sobre contexto local y patrones probables. Cuando se le pide una funcionalidad nueva sin un mapa claro del repositorio, tiende a comportarse como un contratista brillante pero apurado que resuelve el requisito exacto en el menor número de pasos visibles.

Esa dinámica produce cinco patrones de degradación recurrentes en repositorios asistidos por agentes.

### 1. Archivos monolíticos por acumulación incremental
Cuando un agente recibe la instrucción de "agregar soporte para X", suele abrir el archivo principal que ya funciona y añadir otro bloque `if`, otro manejador y dos funciones auxiliares. Cada cambio individual parece razonable; tras quince iteraciones, un componente de cien líneas se convirtió en un archivo de mil doscientas líneas que mezcla estado, red, formateo y reglas de negocio.

### 2. Reutilización por copia en lugar de composición
Antes que leer todo el módulo de componentes existentes para descubrir si ya existe un diálogo, un formateador de fechas o un cliente HTTP configurado, el agente frecuentemente crea una versión paralela ligeramente distinta (`CustomModalV2`, `formatDateHelper`). El resultado es una divergencia silenciosa: corregir un fallo en un sitio deja tres copias rotas en otras rutas.

### 3. El extremo opuesto: abstracciones prematuras de libro de texto
Paradójicamente, cuando se le pide "arquitectura limpia" sin límites concretos, el agente suele producir el vicio contrario: interfaces con una sola implementación, fábricas abstractas que envuelven un constructor trivial y tres capas de *mappers* que copian las mismas propiedades sin aportar aislamiento real.

### 4. Dependencias innecesarias e implementaciones "terminadas" a medias
Frente a un obstáculo técnico, un agente puede instalar un paquete npm nuevo para resolver una función de diez líneas, o declarar una tarea completada dejando *placeholders*, datos simulados o manejadores que capturan errores en silencio (`catch {}`). Visualmente la interfaz compila y responde; funcionalmente el sistema es frágil.

### 5. Pruebas superficiales que certifican la ilusión de calidad
Cuando un agente escribe pruebas después de implementar una función defectuosa, existe una tentación estructural de *mockear* cada dependencia hasta que la prueba únicamente verifica que los *mocks* fueron invocados en el orden esperado. La cobertura sube, el CI pasa en verde y el defecto real llega intacto a producción.

```typescript title="Ejemplo conceptual: prueba que valida el mock en lugar del comportamiento"
// Antipatrón frecuente en generación automática:
vi.spyOn(service, "calculateDiscount").mockReturnValue(15);
expect(service.calculateDiscount(order)).toBe(15); // No prueba ninguna regla real
```

## Por qué el contexto arquitectónico cambia el resultado

El problema no reside en usar agentes de IA —como aceleradores de exploración, refactorización mecánica, pruebas de borde y documentación son extraordinariamente valiosos—, sino en **soltarlos sobre un repositorio sin arquitectura verificable**.

La diferencia entre un repositorio que se degrada y uno que escala con agentes radica en tres mecanismos concretos:

1. **Instrucciones permanentes y explícitas (`AGENTS.md`):** documentar con precisión las capas del proyecto, qué carpetas puede tocar cada tipo de tarea, qué patrones están prohibidos y qué comandos deben ejecutarse antes de concluir. Aun sabiendo que un archivo Markdown es una guía operativa y no una barrera de seguridad, reduce drásticamente la ambigüedad en cada sesión.
2. **Controles automáticos objetivos en CI:** TypeScript estricto (`noExplicitAny`, `noUncheckedIndexedAccess`), validadores de esquemas, reglas de ESLint que bloqueen imports entre capas prohibidas, pruebas unitarias sobre reglas puras de dominio y pruebas E2E sobre el producto compilado real. Lo que no se valida automáticamente tarde o temprano se viola.
3. **Trabajo incremental en lotes pequeños y revisables:** pedir a un agente "construye todo el módulo completo" en un único diff de cuatro mil líneas anula la capacidad de revisión humana. Dividir el trabajo en contratos primero, lógica pura después e interfaz al final permite auditar decisiones antes de que se propaguen.

:::note
La velocidad de generación solo se convierte en velocidad de producto cuando el tiempo ahorrado escribiendo código no se pierde después depurando acoplamientos invisibles.
:::

## La responsabilidad sigue siendo del ingeniero

Ningún agente responde por una brecha de seguridad, una regresión silenciosa en facturación o un sistema imposible de mantener un año después. Delegar la escritura de código no equivale a delegar el criterio técnico.

El rol del ingeniero en un entorno asistido por IA se vuelve más arquitectónico, no menos: definir contratos claros, revisar límites de dependencias, cuestionar cada abstracción y cada paquete nuevo, exigir verificación real sobre el sistema compilado y decir "no" a la complejidad que no resuelve un problema actual.

Los agentes de IA amplifican lo que ya existe en un proyecto. Sobre una arquitectura disciplinada, con pruebas reales y contratos explícitos, multiplican la capacidad de entrega. Sobre un repositorio sin fronteras claras, aceleran con la misma eficiencia el camino hacia un sistema inmanejable.
