# IPERC UNAJ — Sistema de gestión de peligros y riesgos

Software web para que la Universidad Nacional de Juliaca elabore **matrices IPERC** (identificación de peligros, evaluación de riesgos y controles) y gestione lo que sale de ellas: reportes de peligros e incidentes, inspecciones, plan de acción, indicadores y auditoría. Hecho para el Taller 03 de *Sistemas Integrados de Gestión*. Esta versión corre **en local** (tu computador).

## Cómo ejecutarlo

Necesitas [Node.js 20 o superior](https://nodejs.org). Desde esta carpeta:

```bash
npm install
npm start
```

Abre **http://localhost:3000**. La primera vez crea la base de datos en `data/` y carga usuarios y el flujo de ejemplo descrito abajo.

## Flujo de ejemplo por usuario (versión 3.5)

Al arrancar con una base nueva, el sistema trae **documentos y solicitudes de ejemplo** para que cada usuario recorra su parte del flujo. Todas las claves son `Unaj2026!`. En el *Panel* cada rol ve una tarjeta «Tu flujo…» con los pasos (se puede ocultar).

| Usuario | Rol | Qué encuentra de ejemplo |
|---|---|---|
| responsable@unaj.local | Responsable de SST / Calidad | Una matriz **en revisión** para aprobar o devolver, dos reportes nuevos (uno anónimo), una acción vencida y una matriz devuelta a su jefe. |
| jefe.planta@unaj.local | Jefe de planta | Su matriz **vigente** (Planta de tratamiento) con acciones asignadas, una vencida y otra en proceso. |
| jefe.textil@unaj.local | Jefe de laboratorio | Una matriz **devuelta con observaciones**: debe corregir la fila de riesgo alto sin controles y completar el equipo evaluador. |
| jefe.alimentarias@unaj.local | Jefe de laboratorio | Su matriz **enviada a revisión**, a la espera del Responsable de SST. |
| jefe.oficinas@unaj.local | Jefe de Servicios Generales | Una matriz en **borrador** (Oficinas y aulas) para completar y enviar a revisión. |
| comite@unaj.local | Comité de SST | La matriz vigente para consulta, con un comentario de ejemplo. |
| presidente@unaj.local | Autoridad | Panel e indicadores de solo consulta. |
| estudiante@unaj.local | Integrante de la comunidad | Dos reportes propios: uno nuevo y otro aceptado. |
| admin@unaj.local | Administrador | Usuarios, metodología, auditoría y ajustes. |

Cada usuario también recibe avisos de ejemplo en la campana. Para arrancar **sin** datos de ejemplo usa `SEED_DATOS=0`.

**Si ya tenías una base de una versión anterior:** al iniciar, si todo lo que hay en la base viene de la carga inicial de muestra (solo cuentas de muestra y matrices hechas por ellas), el sistema la reemplaza solo por este flujo de ejemplo y guarda antes una copia en `data/respaldo_antes_v3.5_<fecha>/`. Si ya creaste cuentas o matrices propias, no se toca nada. La versión en uso aparece al pie del menú lateral.

**Antes de usarlo con datos reales:** cambia las claves (menú «Mi cuenta») o arranca limpio con `SEED_DATOS=0` (ver más abajo). Los datos iniciales de muestra son ficticios.

## Qué incluye

**Fase 1 – Núcleo.** Sedes, áreas (con dependencias), procesos y actividades, con importación desde Excel/CSV · matriz IPERC por área (actividad, peligro, riesgo, consecuencia, controles por jerarquía, riesgo inicial y residual) con cuadrícula de riesgo táctil · catálogos editables (con propuestas que aprueba el Responsable SST) · flujo borrador → revisión → aprobada/vigente → vencida/archivada con versiones y copia congelada de la metodología · exportación a **PDF** y **Excel** · importación de filas desde Excel · roles y permisos · auditoría inalterable.

**Fase 2 – Reportes e inspecciones.** Reporte de peligro, casi accidente o incidente desde el celular (fotos reducidas automáticamente, opción anónima, código de seguimiento) · revisión por el Responsable SST (aceptar, vincular a un peligro de la matriz, crear el peligro, descartar) · un incidente grave marca la matriz vigente del área como «requiere revisión» · listas de verificación editables e inspecciones que generan acciones por cada hallazgo.

**Fase 3 – Plan de acción e indicadores.** Al aprobar una matriz se crea una acción por cada control propuesto · cierre con evidencia y reevaluación del riesgo · avisos de acciones por vencer o vencidas y de matrices por vencer · panel por sede/área con riesgo inicial vs. residual · indicadores mensuales y objetivos trimestrales · exportación de listados a Excel · copias de seguridad.

## Reglas de negocio que el sistema hace cumplir

- Quien elabora una matriz **no puede aprobarla**; solo el Responsable SST aprueba.
- No se envía a revisión sin participantes, sin evaluar cada fila, ni con filas copiadas o importadas sin revisar.
- Todo riesgo que la metodología marca como «exige control» (Alto en la matriz 5×5) exige al menos un control propuesto; si solo hay medidas administrativas o EPP, exige justificación escrita.
- El riesgo residual no puede ser mayor que el inicial sin justificación.
- Vigencia máxima de 12 meses. Una nueva versión no reemplaza a la vigente hasta que se aprueba.
- Una acción ligada a un riesgo no se cierra sin evidencia y sin reevaluación (o indicar que no cambia).
- Cada usuario ve solo lo que le corresponde (un jefe, sus áreas; el estudiante, las matrices vigentes si el ajuste lo permite).

## Integrantes de la UNAJ y permisos (versión 3.1)

Cada cuenta tiene un **rol** (qué puede hacer en el sistema) y un **cargo** (texto libre que sale en el equipo evaluador de la matriz). Una persona puede tener varios roles.

| Rol | Integrantes de la UNAJ | Qué puede hacer |
|---|---|---|
| Autoridad | Presidente y vicepresidencias de la Comisión Organizadora | Consulta todo (matrices, plan de acción, reportes, indicadores, inspecciones), comenta y exporta. No edita ni aprueba. |
| Responsable de SST / Calidad | Responsable de SST o de la Oficina de Calidad | Elabora, revisa y aprueba matrices; define metodología, áreas y catálogos; gestiona acciones e inspecciones. |
| Jefe de oficina o laboratorio | Jefes de oficina o de laboratorio | Elabora y edita las matrices de sus áreas, registra inspecciones y cierra las acciones asignadas. |
| Miembro del Comité de SST | Representantes del empleador y de los trabajadores | Consulta todo, comenta y revisa auditoría e indicadores. No edita. |
| Integrante de la comunidad universitaria | Cuenta básica | Reporta peligros e incidentes y sigue sus reportes. |
| Administrador del sistema | TI | Crea cuentas, asigna roles y hace respaldos. No forma parte del equipo evaluador. |

**Equipo evaluador (participantes de la matriz):** cada matriz registra a sus participantes como Autoridad, Responsable de SST, Comité de SST, Jefe de oficina o laboratorio, Empleado u Otro. Se pueden elegir de las cuentas registradas (se completan nombre, cargo y tipo) o escribir a mano. Para enviar a revisión se exige al menos un integrante.

**Pendiente de definir:** docentes, personal administrativo, estudiantes y personal de servicio no se modelaron como roles propios; hoy usan la cuenta básica o aparecen como «Empleado» en el equipo evaluador. La aprobación sigue siendo exclusiva del Responsable de SST.

## Estructura de la matriz

Hay un único formato de matriz por área y tarea. Se ve igual en pantalla y en PDF (A3 horizontal); el Excel trae los mismos datos como tabla.

**Columnas, en este orden:** ÁREA · Actividad · Tarea · Puesto de trabajo · Máquinas / equipos · **Peligros · Riesgos · Evaluación de riesgos** (P, S, clasificación y tipo de riesgo) · **Jerarquía de control** (Eliminación, Sustitución, Ingeniería, Administrativo, EPP) · **Reevaluación** (P, S, P × S y tipo de riesgo) · Acción de mejora · Responsable. En pantalla y en PDF las celdas de Área, Actividad y Tarea se combinan.

**Encabezado:** recuadro de registro (sistema de gestión de SST, Ley 29783, código, versión y fecha), línea «PROCESO», Responsable de SST (se configura en *Ajustes del sistema*), fecha de actualización, **equipo evaluador** y la leyenda numerada de la jerarquía (1 Eliminación … 5 EPP).

**Detalles de cada fila:** puesto de trabajo y máquinas o equipos por fila, tipo de riesgo con el nombre del nivel y su color, «No aplica» cuando una jerarquía no tiene control y listas numeradas cuando hay más de un control.

**Excel como tabla (3.5):** la hoja «Matriz IPERC» es una tabla de Excel real, con filtros, encabezado fijo y **sin celdas combinadas en los datos**: cada fila repite su Área, Actividad y Tarea, y las columnas tienen nombres únicos («P (evaluación)», «P (reevaluación)»…). Se puede ordenar, filtrar y usar en tablas dinámicas. El encabezado del documento, el equipo evaluador, las leyendas y las firmas van en la hoja «Registro»; además hay hojas «Participantes» y «Niveles».

**Editor de filas** en 4 pasos (Tarea → Peligro → Evaluación → Controles) con el resultado en vivo. En pantallas estrechas la matriz se ve como **tarjetas**.

**Importación desde Excel:** la plantilla (`plantilla_matriz_iperc_area.xlsx`) trae `actividad`, `tarea`, `puesto`, `maquinas`, `peligro`, `riesgo`, `probabilidad`, `severidad`, las cinco jerarquías, la reevaluación y `accion de mejora`.

**Diseño (3.5):** interfaz renovada y adaptable a celular, tableta y computadora (menú lateral que se oculta, tarjetas apiladas, tablas con desplazamiento).

**Actualizar desde una versión anterior:** al iniciar se agrega la columna *Máquinas / equipos*, se quita la etiqueta «(demo)» de los nombres de muestra y se eliminan las metodologías de suma de índices y G × P si ninguna matriz las usa. Si tu base ya tiene las matrices de muestra anteriores, se reemplaza sola como se explica arriba. La metodología activa no cambia sola. Las matrices ya aprobadas conservan su copia congelada.

## Metodología de riesgo

Hay dos bases de cálculo, editables desde *Metodología de riesgo* (etiquetas, colores, umbrales) sin tocar código:

1. **Matriz de riesgo 5×5** (probabilidad A–E, severidad 1–5, celdas numeradas 1–25; Alto = 1–8, Medio = 9–15 y 19, Bajo = el resto). Es la activa por defecto. La probabilidad A es la más alta y la E la más baja.
2. **Producto P × S** con umbrales configurables.

> Nota sobre el material del curso: el ejemplo de «nivel 18» no es coherente con R = P × S (18 no es producto de dos números del 1 al 5). Por eso la matriz 5×5 usa las celdas numeradas del material, que sí son consistentes.

## Configuración (archivo `.env`, opcional)

Copia `.env.example` a `.env`. Variables útiles: `PORT`, `HOST` (`0.0.0.0` para abrirlo a otros equipos de la red), `SEED_DATOS=0` (empezar sin los usuarios y matrices iniciales de muestra; crea solo el administrador con `ADMIN_EMAIL` y `ADMIN_PASSWORD`), `DATABASE_URL` (usar PostgreSQL real), `COOKIE_SECURE=1` (cuando uses HTTPS).

Para empezar limpio ahora: borra la carpeta `data/` y arranca con `SEED_DATOS=0`.

## Copias de seguridad

- Automática: una por día, en `data/respaldos/` (se conservan las más recientes).
- Manual: botón en *Ajustes del sistema* o `npm run respaldo`.
- Restaurar: **detén el servidor** y ejecuta `npm run restaurar -- NOMBRE_DE_LA_CARPETA`. Reemplaza todo el contenido actual. Las fotos y archivos adjuntos viven en `data/uploads/`: cópialos aparte si cambias de computador.

## Logo

Pon tu logo como `data/logo.png` (o `public/img/logo.png`) y aparecerá en los PDF.

## Pruebas

```bash
npm test
```

Ejecuta 27 pruebas (motor de riesgo, permisos por rol, flujo completo de aprobación, PDF/Excel, reportes anónimos, avisos, importaciones, auditoría y respaldo).

## Decisiones técnicas y límites

- **Base de datos:** usa PostgreSQL embebido (PGlite) para que funcione con solo `npm install`, sin instalar nada más. Es de un solo proceso: no abras dos servidores sobre la misma carpeta `data/`. Para varios usuarios simultáneos en producción conviene PostgreSQL real (`DATABASE_URL`); el esquema es el mismo.
- **Interfaz:** JavaScript puro, sin paso de compilación (no es Angular). Responsive: pensada para celular en reportes e inspecciones.
- **Avisos:** son notificaciones dentro del sistema (campana). No envía correos.
- **Reportes anónimos:** no se guarda quién los envía, ni en la auditoría. El horario del reporte podría permitir deducirlo en un grupo muy pequeño.
- **No incluye aún:** índices de accidentabilidad (requieren horas trabajadas), firma digital, ni pasar a producción (hosting, HTTPS, dominio). Los permisos de «administrador» no incluyen ver borradores de matrices (mínimo privilegio).
- Las listas de *forma de accidente* y la asignación de algunos peligros a categorías son propuestas editables desde *Catálogos*.
