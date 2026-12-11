Durante años, el reflejo automático al comenzar cualquier aplicación web fue aprovisionar una API REST, una base de datos relacional y un sistema de autenticación, incluso para utilidades que nunca necesitaban compartir datos entre usuarios. Esa decisión añade de entrada costos fijos de infraestructura, superficie de ataque, mantenimiento de servidores, migraciones y latencia de red.

Hoy el navegador moderno es un entorno de ejecución sorprendentemente capaz. Entender **qué clases de aplicaciones pueden vivir enteramente en el cliente y servirse desde una CDN estática** —y dónde trazan su límite real— permite construir productos rápidos, privados por diseño y con costo operativo cercano a cero.

## Qué ofrece hoy la plataforma web sin servidor propio

Una aplicación sin backend no significa una página estática limitada a mostrar texto. Combinando capacidades estándar del navegador es posible cubrir casi todo el ciclo de una herramienta de productividad:

- **Generación estática (SSG):** contenido editorial, catálogos, documentación e índices de búsqueda (como Pagefind) se compilan previamente en archivos HTML, CSS, JS y fragmentos binarios listos para distribuirse desde el borde.
- **Procesamiento local de archivos:** la *File API*, `Blob`, `ArrayBuffer` y *Streams API* permiten leer, transformar y exportar documentos CSV, JSON, Markdown, imágenes o PDFs directamente en la memoria del dispositivo sin subirlos a ningún servidor.
- **Persistencia estructurada en el navegador:** `localStorage` resuelve preferencias pequeñas y síncronas (tema visual, filtros), mientras que **IndexedDB** almacena grandes volúmenes de registros estructurados, índices y binarios de forma asíncrona y transaccional.
- **Cómputo fuera del hilo principal:** los **Web Workers** ejecutan tareas intensivas (parseo, compresión, indexación, cifrado) sin congelar la interfaz de usuario.
- **WebAssembly (Wasm):** permite ejecutar bibliotecas compiladas desde Rust, C o C++ (procesadores de imágenes, SQLite en el navegador, herramientas criptográficas o de audio) a velocidades cercanas al código nativo.

## Ventajas reales: privacidad, latencia y economía

Cuando el diseño del producto encaja con la ejecución local, los beneficios no son solo técnicos sino estratégicos:

1. **Privacidad verificable por arquitectura.** Si un conversor de archivos, un editor de presupuestos personales o un inspector de contratos JSON procesa todo en el dispositivo del usuario, los datos sensibles nunca abandonan el navegador. El riesgo de filtración en servidores propios desaparece.
2. **Latencia cero en interacciones cotidianas.** Leer desde IndexedDB o transformar un archivo en un Web Worker elimina los viajes de ida y vuelta por red, permitiendo experiencias instantáneas incluso con conexión inestable o en modo avión.
3. **Costo operativo predecible.** Un conjunto de activos estáticos distribuido mediante CDN (GitHub Pages, Cloudflare Pages o Cloudflare Workers Static Assets) soporta picos de tráfico sin escalar instancias ni pagar horas de cómputo ocioso.
4. **Menor complejidad operativa.** Sin servidores siempre encendidos desaparecen las alertas de caídas de base de datos, la rotación de pools de conexiones y buena parte del mantenimiento nocturno.

## Qué productos funcionan especialmente bien sin backend

- **Portales editoriales, blogs técnicos y documentación:** compilados estáticamente desde Git con búsqueda estática en cliente.
- **Herramientas de transformación local de archivos:** optimizadores de imágenes, editores de metadatos, formateadores JSON/YAML/SQL, utilidades PDF o conversores de formatos.
- **Aplicaciones de productividad personal *local-first*:** gestores de notas, calculadoras financieras, tableros Kanban personales o registros de hábitos con respaldo exportable en JSON.
- **Visualizadores y entornos de análisis rápido:** exploradores de CSV/Parquet pequeños, editores de diagramas o simuladores interactivos educativos.

:::tip
En cualquier aplicación basada en almacenamiento local, incorpora desde la primera versión **exportación e importación explícita de respaldos** (por ejemplo, JSON versionado). Los datos del navegador pueden perderse si el usuario limpia el perfil o cambia de equipo.
:::

## Limitaciones reales que no debes subestimar

Presentar la ausencia de backend como una solución universal sería un error grave. Existen restricciones fundamentales que el cliente **no puede resolver por sí mismo**:

### 1. Confianza y seguridad
Todo el código JavaScript y WebAssembly que se ejecuta en el navegador es inspeccionable y modificable por el usuario. Por tanto, sin backend **no puedes**:

- Guardar claves secretas de APIs de terceros (pagos, modelos de IA de pago, envío de correos).
- Hacer cumplir reglas de autorización entre distintos usuarios.
- Validar pagos, licencias o límites de uso de forma confiable.

### 2. Sincronización multidispositivo y colaboración
IndexedDB vive aislado dentro de un perfil de navegador en un dispositivo específico. Si el producto requiere que dos personas editen el mismo documento simultáneamente o que los datos estén siempre disponibles en móvil y escritorio sin pasos manuales, necesitarás al menos una capa remota de sincronización o almacenamiento.

### 3. Límites de memoria, cuota y evicción
Aunque los navegadores modernos asignan cuotas generosas en función del espacio libre en disco, el almacenamiento del navegador puede ser **evictado automáticamente** bajo presión de disco si el origen no cuenta con persistencia concedida (`navigator.storage.persist()`). Además, en dispositivos móviles de gama media, cargar archivos de varios cientos de megabytes en memoria puede provocar el cierre abrupto de la pestaña.

### 4. Indexación externa de datos dinámicos privados o generados por usuarios
Un sitio estático posiciona muy bien el contenido que existe en el momento de compilación, pero no puede generar páginas rastreables en tiempo real a partir de contenido subido por terceros sin un paso posterior de compilación o renderizado en servidor.

## Matriz de decisión: ¿tu producto necesita un backend?

| Pregunta clave | Sin backend (100 % cliente / SSG) | Híbrido ligero (SSG + funciones / SaaS) | Backend propio necesario |
|---|---|---|---|
| ¿Los datos son exclusivos del usuario en su dispositivo? | Sí, con exportación manual | Opcional si se agrega sincronización | No, son compartidos entre usuarios |
| ¿Se requieren secretos de API o pagos? | No | Sí, en endpoints serverless acotados | Sí, con lógica compleja de negocio |
| ¿Existe colaboración en tiempo real? | No | Mediante servicios gestionados | Sí, con control propio de estado |
| ¿El procesamiento excede la RAM móvil (ej. video 4K largo)? | No, archivos pequeños/medianos | Colas o trabajos puntuales | Sí, procesamiento distribuido |
| ¿El contenido cambia mediante commits o flujos programados? | Sí (SSG + CI/CD) | Sí, con webhooks puntuales | No, cambia miles de veces por minuto |
| ¿Necesitas control de acceso multiusuario (roles/organizaciones)? | No | Parcial con proveedor de identidad | Sí |

## Estrategia pragmática: empieza estático, escala solo ante evidencia

Una arquitectura limpia facilita comenzar sin backend sin cerrar la puerta a evolucionar después. Si aíslas el acceso a datos detrás de un repositorio bien definido:

```typescript title="src/application/storage-port.ts"
export interface WorkspaceStorage<T> {
  load(): Promise<T | null>;
  save(data: T): Promise<void>;
  exportSnapshot(): Promise<Blob>;
}
```

Hoy puedes respaldar `WorkspaceStorage` con IndexedDB en el navegador y desplegar la aplicación entera como archivos estáticos en una CDN. Si meses después la tracción real demuestra que los usuarios necesitan sincronización en la nube o trabajo colaborativo, incorporas un adaptador remoto sin reescribir la interfaz ni las reglas de negocio.

Evitar un backend innecesario no es una postura ideológica: es disciplina de ingeniería para invertir complejidad únicamente donde el producto realmente la exige.
