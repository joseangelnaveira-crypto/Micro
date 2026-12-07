# Academia de Microbiología — contexto del proyecto

Aplicación de examen tipo test para preparación OPE de Microbiología, con banco de preguntas
compartido y progreso privado por usuario. Nace como evolución de un archivo HTML offline
(`banco-preguntas.html`, no forma parte de este repo, se conserva aparte como respaldo).

## Stack

- Next.js 16 (App Router, Server Actions, Turbopack)
- Supabase (Postgres + Auth + RLS) — base de datos y login
- Tailwind CSS v4 + shadcn/ui (Radix UI primitives) — migración completada, ver abajo
- Desplegado en Vercel, código en GitHub (subido manualmente vía la web de GitHub, no git CLI)

## Qué hace la app

- Registro con Google o email/contraseña. Toda cuenta nueva queda `pending` hasta que el
  administrador la aprueba manualmente desde `/admin`.
- Banco de preguntas compartido (actualmente 4837 preguntas del Murray 9ª Ed., Lote 1),
  solo el admin puede importarlas/gestionarlas (`/admin/questions`).
- Motor de examen: generar examen (filtro fuente/tema/nº preguntas), corrección al instante,
  marcar preguntas, cronómetro, resultados con nota de corte, repaso de falladas/marcadas,
  repaso inteligente (prioriza lo que más falla), progreso guardado en localStorage si sales
  a medias.
- Ciclo de no-repetición: las preguntas se ordenan por `question_stats.last_seen_at` (nulls
  primero = nunca vistas). **Importante**: esa marca de tiempo SOLO se actualiza cuando el
  examen se completa de verdad (aparece en el historial) y era un examen "normal" (no un
  repaso/repetición) — ver `finishExam()` en `src/app/dashboard/actions.ts`, parámetro
  `affectsCycle`.
- Estadísticas de estudio con gráfica de evolución (SVG hecho a mano, sin librería de gráficos).
- Panel de administrador: aprobar/rechazar usuarios, ver progreso de todos (solo el admin, los
  usuarios no se ven entre sí), gestionar banco de preguntas.
- Modo offline (PWA instalable): banco de preguntas y estadísticas cacheados en IndexedDB,
  se pueden hacer/terminar exámenes sin conexión y los resultados se sincronizan solos al
  recuperarla. Ver sección propia más abajo.

## Decisiones de arquitectura importantes (no deshacer sin motivo)

- **Nunca usar `.select()` sin paginar en tablas grandes**: Supabase/PostgREST limita a 1000
  filas por consulta por defecto. Para conteos usamos la función de Postgres
  `question_bank_breakdown()` (agrupa dentro de la BD). Para listas de IDs completas usamos
  el helper `fetchAllIds()` en `src/lib/fetch-all.ts`, que pagina en bloques de 1000.
- El ciclo de no-repetición y las estadísticas de acierto son cosas separadas aunque viven en
  la misma tabla `question_stats` — no volver a fusionarlas sin querer (ya pasó una vez).
- Migraciones de Supabase en `supabase/migrations/`, numeradas. Cada una hay que pegarla a
  mano en el SQL Editor de Supabase (no hay CI/CD conectado a la base de datos).

## Migración a Tailwind + shadcn/ui (COMPLETADA)

Toda la app usa ya los componentes de `src/components/ui/` (Button, Card, Input, Textarea,
Label, Select, Dialog, Badge, Separator, Table — todos escritos a mano, no por la CLI de
shadcn porque el entorno donde se crearon no tenía acceso a `ui.shadcn.com`):

- `src/app/login/page.tsx`, `src/app/signup/page.tsx`, `src/app/pending/page.tsx`,
  `src/components/SignOutButton.tsx`.
- `src/app/dashboard/DashboardApp.tsx` — pantalla de inicio, examen, resultados; el modal de
  confirmación propio se sustituyó por el `Dialog` de shadcn; la gráfica de tendencia (SVG
  hecho a mano) se mantiene tal cual, con sus propias clases en `globals.css` (`.trend-*`).
- `src/app/admin/layout.tsx`, `src/app/admin/page.tsx` (+ `ApprovalList.tsx`),
  `src/app/admin/users/page.tsx` (tabla con el componente `Table`),
  `src/app/admin/questions/page.tsx` (+ `QuestionsAdmin.tsx`).

`globals.css` ya no tiene el sistema de clases CSS antiguo (`.card`, `.option`, `button`
genérico, etc.) — solo quedan las variables de paleta/shadcn, el fondo decorativo del `body`
y las clases `.trend-*` de la gráfica de evolución. Si se añade una pantalla nueva, usar
directamente los componentes de `src/components/ui/` + utilidades de Tailwind, manteniendo la
paleta actual (variables de shadcn en `globals.css`: `--primary`, `--secondary`,
`--destructive`, `--success`, `--warning`, etc. — no inventar colores nuevos). Iconos con
`lucide-react` (ya instalado) o los propios de `src/components/Icons.tsx`.

**Cuidado con reglas CSS sin `@layer`**: cualquier regla de `globals.css` que no esté dentro
de un `@layer` (p. ej. si en el futuro se añade una regla suelta sobre una etiqueta como
`button` o `input`) tiene prioridad sobre TODAS las utilidades de Tailwind sin importar su
especificidad, por las reglas de cascade layers de CSS. Ya pasó una vez (una regla `button{...}`
sin capa pisaba las variantes `ghost`/`secondary`/etc. de todos los `Button` de shadcn — se
diagnosticó y arregló en esta migración). Evitar selectores de etiqueta sueltos fuera de
`@layer`; si hace falta uno para algo no migrado, excluir los componentes shadcn con
`:not([data-slot])` (todos los primitivos de `src/components/ui/` llevan `data-slot`).

## Modo offline / PWA instalable (COMPLETADO)

PWA completa (no solo caché de datos): se puede cerrar la pestaña/navegador sin conexión y
volver a abrir la app igual. Piezas clave:

- **Sin `next-pwa`/`@serwist`**: el build de producción de este proyecto usa Turbopack
  (`next build` muestra "▲ Next.js ... (Turbopack)"), y esas librerías asumen hooks de
  compilación webpack para generar el manifest de precache. En su lugar, `public/sw.js` es un
  service worker escrito a mano con caché "sobre la marcha" (runtime caching): cache-first
  para `/_next/static/*` (nombres con hash, inmutables), network-first-con-fallback-a-caché
  para peticiones de documento (`/dashboard`, clave porque esa página hace una consulta a
  Supabase obligatoria y es la única forma de que abra en frío sin conexión), y bypass total
  para cualquier request que no sea GET (las Server Actions son POST a la misma URL) o de
  otro origin (Supabase). Subir a mano `STATIC_CACHE`/`DOC_CACHE` en `public/sw.js` cuando
  haga falta invalidar una versión antigua.
- `public/manifest.json` con `start_url: "/dashboard"` (evita el round trip extra de `/`).
- Iconos de `public/icons/*.png`: la fuente de verdad del diseño es `scripts/pwa-icon.svg`
  (placa de Petri con colonias y una "M" en cursiva serif sobre fondo de marca `#241E3D`,
  coherente con la tipografía del título de la app). Los tres PNG (192, 512, apple-touch
  180) se rasterizan desde ese SVG con cualquier conversor (por ejemplo `pymupdf` en
  Python: `page.get_pixmap(matrix=Matrix(s, s), alpha=False)` con `s = tamaño/512`).
  No hay script en repo -- ninguna librería de imagen es dependencia del proyecto.
- `src/lib/offline/db.ts` (IndexedDB vía el paquete `idb`): cachea `questions`,
  `question_stats` del usuario, una cola `pending_attempts` y un `kv` con `cachedUserId` para
  no mezclar datos entre cuentas en un dispositivo compartido.
- `src/lib/exam-utils.ts` centraliza `shuffle()`, `scoreAttempt()` y `applyAttemptToStats()`
  para que el motor de examen online (`src/app/dashboard/actions.ts`) y el offline
  (`src/lib/offline/exam-engine.ts`) nunca diverjan (mismo tipo de bug que ya pasó una vez con
  `question_stats`, ver arriba).
- `src/lib/offline/sync.ts`: al recuperar conexión sincroniza la cola llamando al `finishExam`
  real; un intento duplicado (mismo `client_uuid`, violación de unicidad `23505`) se trata
  como ya sincronizado en vez de error — por eso existe `exam_attempts.client_uuid unique`.
- Alcance a propósito: "Estadísticas de estudio" e "Historial" muestran el último dato
  conocido del servidor offline (no se recalculan desde la caché); `/admin/*` no tiene
  soporte offline. Sin aviso de "hay una versión nueva, ¿recargar?" para el SW todavía.

## Reportar errores en preguntas y recordatorios por inactividad (COMPLETADO)

- **Reportar error**: botón en la pantalla de examen (junto a "Marcar") que guarda
  `pregunta + motivo` en `question_reports` (tabla nueva, RLS: cualquier aprobado inserta
  las suyas, solo el admin las lee/gestiona). El admin las revisa en `/admin/questions`
  ("Errores reportados") y las marca resueltas — no toca el flujo de examen del usuario.
  Distinto de "Marcar", que es solo repaso personal y no llega al admin.
- **Recordatorios por inactividad**: notificaciones Web Push reales (no solo la UI).
  - `src/lib/push-client.ts` (cliente) + `src/app/dashboard/push-actions.ts` (guarda la
    suscripción en `push_subscriptions`). Botón de campana en la cabecera del dashboard.
  - `public/sw.js` ya escucha `push`/`notificationclick`.
  - `src/app/api/send-reminders/route.ts`: lo llama el cron de Vercel (`vercel.json`, una
    vez al día) protegido por `CRON_SECRET`. Avisa a usuarios aprobados con más de 3 días
    sin completar un examen y que tengan notificaciones activadas, sin repetir el aviso
    en menos de 3 días (cooldown vía `profiles.last_reminder_sent_at`).
  - Necesita variables de entorno propias en Vercel (no solo en `.env.local`):
    `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `CRON_SECRET`
    (generadas con `npx web-push generate-vapid-keys --json`).
  - `src/proxy.ts` excluye `/api/` del guard de autenticación -- si no, el cron (sin sesión
    de usuario) sería redirigido a `/login` en vez de llegar a la ruta.

## Auditoría de ediciones de preguntas y frase interpretativa de la gráfica (COMPLETADO)

- **Editar pregunta + historial**: cada reporte de error tiene ahora "Editar" y
  "Historial" en `/admin/questions`. Al guardar cambios, se inserta un snapshot JSON
  del estado ANTERIOR en `question_edits` (tabla nueva, RLS solo admin). El historial
  muestra fecha, admin que editó y el JSON del estado previo — no reconstruye la
  interfaz de edición vieja, solo el JSON, que es suficiente para saber qué se cambió.
- **Frase interpretativa**: sobre la gráfica de "Evolución de resultados", una frase
  calculada compara la media móvil actual con la nota de corte media y con la de
  hace ~6 exámenes ("supera por X puntos", "vas mejorando", "estás bajando",
  "estable"). Verde si por encima de la nota de corte, amarillo si por debajo.
  Reutiliza `movingAvg` y `avgPassMark` ya calculados, sin llamadas nuevas.

## Accesibilidad, botón instalar app e icono correcto/incorrecto (COMPLETADO)

- **Icono ✓/✕** en el círculo de la letra al responder (en vez de solo el color de fondo),
  con `aria-label` explícito. Cumple la regla "el color nunca debe ser el único canal".
- **Instalar app**: nuevo `src/components/InstallPWAButton.tsx`. En Chromium captura
  `beforeinstallprompt` y ofrece un botón "Instalar app" en la cabecera; en iOS Safari,
  que no expone ese evento, abre un diálogo con las instrucciones ilustradas de
  "Compartir → Añadir a pantalla de inicio". Se oculta solo si ya está instalada
  (`display-mode: standalone`).
- **Paleta ajustada para WCAG AA (4.5:1)**: `--graphite`, `--colony`, `--contam`,
  `--violet` en modo claro y `--graphite` en modo oscuro se oscurecieron para pasar el
  ratio de contraste como color de texto sobre `--surface` y `--agar` (antes varios
  fallaban entre 3.0-4.5). Los fondos con opacidad (`bg-success/10`, etc.) conservan
  el tono visual porque componen sobre blanco.

## Tiempo límite de examen y cuenta atrás de convocatoria (COMPLETADO)

- **Tiempo límite**: campo "Tiempo límite (min)" al generar examen. 0 = sin límite (mismo
  comportamiento de antes). Si es >0, el `startTimer` termina el examen automáticamente al
  llegar a 0 llamando a `finish()`. El límite se conserva en `savedProgress.timeLimitMinutes`
  para que sobreviva a un "salir y continuar". Durante el examen se muestra el tiempo
  RESTANTE (no el transcurrido) y pasa a rojo en el último minuto.
- **Fecha de convocatoria**: columna nueva `profiles.exam_date` (nullable). Widget en el
  dashboard con "Faltan X días", coloreado según urgencia (secundario/amarillo/rojo). El
  usuario puede añadirla, cambiarla o quitarla. La query en `dashboard/page.tsx` tolera
  que la columna no exista todavía (fallback silencioso), para no romper la app si la
  migración no está aplicada en Supabase.

## Cabecera, recuperación de contraseña y keep-alive (COMPLETADO)

- `src/components/DashboardHeader.tsx`: cabecera fija tipo web (Inicio/Estadísticas/Historial/
  Administración + racha, buscador, instalar, campana, tema, salir); en móvil, hamburguesa cuadrada
  con panel desplegable. Hook `src/lib/use-install-pwa.ts` (sustituye a `InstallPWAButton`).
- `/forgot-password` y `/reset-password` (Supabase recovery; `src/proxy.ts` los trata como públicos
  y `/reset-password` no se redirige aunque haya sesión temporal).
- `/api/keep-alive` (cron diario en `vercel.json`) evita que Supabase gratuito pause el proyecto.

## Lotes de exámenes OPE publicados (COMPLETADO, oct-2026)

Además del Murray 9ª (4837), el banco tiene lotes de exámenes OPE reales de FEA Microbiología y
Parasitología, **cada uno con su propio `source`** (no mezclar, se pueden borrar desde `/admin/questions`):
OPE SAS oct-2018 / ene-2019 (aplazada) / 2021 / 2023 / 2025, OPE Castilla y León 2021, OPE Valencia
CHGUV 2025, OPE Madrid 2024 (plantilla PROVISIONAL, no hay definitiva) y los mismos SAS con sufijo
"(casos clínicos)" (supuestos prácticos con el enunciado del caso incluido en la pregunta).

- Criterio: solo exámenes ≥2016, solo plantilla DEFINITIVA (salvo Madrid), anuladas fuera, sin
  legislación/estadística/gestión, sin preguntas dudosas o ambiguas (cada una se revisó a mano
  contrastando la clave oficial). Las explicaciones se añadieron después (ver «Explicaciones OPE»).
- Casos clínicos: el texto guarda `enunciado del caso\n\npregunta`; `src/components/QuestionText.tsx`
  muestra el caso en un bloque aparte. En los `.txt` de importación se escribe con ` ¶ ` y
  `parseQuestionsText` lo convierte.
- No hay preguntas con imagen en estos exámenes (los PDFs solo traen logos), por eso no se construyó
  importador de imágenes; las columnas `image_url`/`source_page` siguen disponibles.
- Pipeline reproducible en `scripts/ope/` (ver su README). Sin importar por falta de fuente fiable:
  Aragón 2024 (PDF escaneado y clave "válida" tras impugnaciones), CyL 2022 (solo 3 opciones),
  Madrid 2025 2.º llamamiento (sin plantilla), Defensa 2023 (sin plantilla).
- **Galicia (Sergas)** SÍ publica examen + plantilla definitiva: lotes "OPE Galicia oct-2017 / sep-2021 /
  mar-2024" (parte específica, versión castellana, PDFs escaneados transcritos a mano de la imagen y
  contrastados con la plantilla oficial; descartadas anuladas, normativa, epidemiología y dudosas).
  Truco: `extranet.sergas.es/OPEWB/OPE/ListadoAnexos.aspx?IdPaxina=60992&IdCategoria=<id>&Idioma=es`
  (sin `IdPaxina` da error). Pendiente: parte común (legislación, no interesa) y el resto de CCAA
  (Osakidetza, SESCAM, Murcia, ICS, Canarias, Navarra, La Rioja, Extremadura, Asturias, INGESA: no se
  encontró cuestionario público en las búsquedas; Baleares publica solo la "plantilla correctora").
- **Aragón** (aragon.es, página de cada OPE: cuadernillo + "respuestas válidas"): lotes "OPE Aragón ene-2024"
  y "OPE Aragón may-2025" (escaneados; OCR con Windows OCR es-ES vía PowerShell (`winocr.ps1`) conserva
  tildes pero no es fiable en maquetación, así que se transcribe mirando la imagen). Pendientes de transcribir:
  Aragón feb-2022 y mar-2018 (ya descargados/OCR en scratchpad; claves y anuladas conocidas: 2022 anuladas
  7, 46, 67; 2018 anuladas 13, 27, 33, 88, 103).

## Explicaciones OPE con página del Murray (COMPLETADO, nov-2026)

Las 1260 preguntas OPE tienen `explanation`; 231 llevan además `source_page` (página del Murray 9.ª ed.,
mostrada tras responder como «Murray, Microbiología Médica 9.ª ed. · pág. N»). La página solo se guarda si
una cita literal de ese texto existe en esa página del libro (OCR de las 1098 páginas, verificación ≥80 %
de palabras en orden); si el libro no lo recoge, la explicación va sin página. Datos en
`scripts/ope/explicaciones.jsonl` (`{id,page,expl}`); se suben con
`node --env-file=.env.local scripts/ope/apply-explanations.mjs scripts/ope/explicaciones.jsonl`.
Las preguntas con clave discutible lo indican en su explicación.
Pendiente: página para las preguntas del Murray (tienen explicación, no página).

## Pantallas de acceso y accesibilidad (COMPLETADO)

- `src/components/AuthBrand.tsx` (marca única: placa de Petri + serif cursiva) y `ui/password-input.tsx`
  (ojo mostrar/ocultar) se usan en login, registro, olvidé/restablecer contraseña y pendiente.
- Campos a 16 px en móvil (evita el zoom de iOS), `autoComplete`/`inputMode`, enlaces de 44 px,
  `role="alert"` en los errores y borde de controles (`--input`) con contraste >=3:1 en claro y oscuro.
- No poner `height:100%` en `html`/`body`: Radix bloquea el scroll con `body{overflow:hidden}` y la página
  saltaba arriba al abrir un desplegable/diálogo.
- **En desarrollo (`npm run dev`)** el service worker cachea `/_next/static` sin hash y se ven versiones
  antiguas: borrar en la consola `navigator.serviceWorker.getRegistrations()` + `caches.keys()` y recargar.

## Simulacro oficial, repetición espaciada, copias y aviso de versión (COMPLETADO, nov-2026)

- **Penalización por fallo** configurable al generar examen (`PENALTY_OPTIONS`, `scoreAttempt(...penalty)` en
  `src/lib/exam-utils.ts`; la nota guardada ya la incluye, sin columna nueva). Las blancas no penalizan.
- **Simulacro oficial**: botón que carga entero el examen elegido en «Fuente» en su orden original
  (`startOfficialExam`, orden por `questions.position`, que rellena `scripts/fill-positions.mjs` desde
  `scripts/ope/posiciones.json`; si falta cae a created_at/id). No gasta el ciclo. Solo online.
- **Repetición espaciada («Para hoy»)**: SM-2 simplificado (`nextSrsState`), columnas `interval_days/ease/due_at`
  en `question_stats`. `finishExam` las actualiza y, si la migración no está aplicada, lo omite sin romper.
  `getDueCount/startDueReview`. Independiente del ciclo de no-repetición y de las estadísticas de acierto.
- **Migración 10** (`00000000000010_...sql`): hay que pegarla a mano en Supabase; después ejecutar
  `node --env-file=.env.local scripts/fill-positions.mjs`.
- **Temas**: `scripts/reclassify-topics.mjs` (--apply) reclasificó 256 de las 380 de «General / otros».
- **Copias de seguridad**: `/api/export?what=questions|results` (JSON; botones en `/admin/questions`).
- **Aviso de versión nueva** del service worker (`RegisterServiceWorker.tsx` + mensaje `SKIP_WAITING` en `sw.js`).
- Tests: `npm test` (node:test vía tsx, `src/lib/*.test.ts`).
- Lotes del banco plegados en un desplegable en la tarjeta «Banco de preguntas».
- **Plan diario** (widget de convocatoria: preguntas nuevas/día = sin ver ÷ (días × 0,85) + repasos, botón «Empezar plan»),
  **«Practicar» por tema flojo** en Estadísticas y **notas personales por pregunta** (`QuestionNote`, tabla
  `question_notes`, migración 11; si no está aplicada muestra «no se pudo guardar»).
- `DashboardApp.tsx` ya no lleva los helpers ni `TrendChart`: están en `dashboard-parts.tsx`.
- `npm run check` = tsc + tests + build (pasarlo antes de subir; un hook mal colocado ya rompió «Generar examen» una vez:
  los hooks van ANTES de los `return` anticipados de DashboardApp).
- **Prueba e2e** (`npm run e2e`, Playwright con el Edge instalado, sin descargas): entra, genera un examen de 2 preguntas, las
  contesta y comprueba los resultados y que no haya errores de página. Necesita `E2E_EMAIL`/`E2E_PASSWORD` en `.env.local`.
  Cada ejecución añade un examen al historial de ese usuario de pruebas.
- **Páginas del Murray en las preguntas del Murray**: las explicaciones de ese lote no son texto del libro, así que no se
  pueden verificar con cita literal; solo se asignó página a las 122 donde los términos distintivos de la explicación
  aparecen casi todos en una única página (`scripts/ope/apply-pages.mjs`, `paginas-murray.jsonl`). El resto sin página.
- **Revisión visual (nov-2026)**: tarjeta «Hoy» con prioridad examen a medias > racha > plan diario > repaso espaciado > repaso
  inteligente; «Generar examen» con una acción principal, tres modos secundarios y «Ajustes del examen» plegado; en la pantalla
  de examen la cabecera no se corta en móvil, «Siguiente» queda fijo abajo y los atajos de teclado solo se ven en escritorio.
  `npm run e2e -- capturas` genera capturas móvil/escritorio en `e2e-capturas/` (ignoradas por git) para revisar el diseño.
- **Revisión del examen** (`ExamReview.tsx`, pantalla de resultados): filtros Falladas / En blanco / Marcadas / Todas con contadores,
  opciones coloreadas (correcta / tu respuesta), explicación, fuente y nota personal. Sustituye al antiguo «Repaso de falladas».
- **Estadísticas por tema** (`StudyInsights.tsx`, datos de `getStudyStats`): barra de dominio por tema (verde ≥75 %, amarillo ≥50 %,
  rojo <50 %), vistas/total y botón «Practicar»; «Banco visto» y previsión de preguntas vistas el día de la convocatoria según el
  ritmo de los últimos 14 días (primera aparición de cada pregunta en `exam_attempts`).
- **Modo «corrección al final»** (casilla en «Ajustes del examen»; el simulacro oficial lo usa siempre): `realModeRef`/`realAnswers`
  en DashboardApp; puedes saltar, volver y cambiar respuestas (paleta numerada, Anterior/Siguiente, ←/→), pulsar otra vez la letra
  deja la pregunta en blanco, y al terminar se calcula todo (`finish(override)`). El temporizador llama a `finishRef.current`
  (antes cerraba sobre estado viejo y, al acabar el tiempo, guardaba el examen vacío). Con límite de tiempo hay indicador de ritmo.
- **Revisar un examen del historial** (botón «Revisar», pantalla `review` con `ExamReview`) y `/api/export?what=results` incluye las notas.
- **Pulido visual y animaciones (nov-2026)**: arreglado el doble relleno superior de las tarjetas (`Card` ya lleva `py-6`: no poner `pt-6` en `CardContent`).
  Clases de animación en `globals.css` (todas se anulan con `prefers-reduced-motion`): `.anim-slide` (cambio de pregunta), `.anim-pop`, `.anim-icon-pop`,
  `.anim-shake` / `.anim-glow-ok` (respuesta incorrecta / correcta), `.anim-bar` (barras que crecen desde 0), `.anim-ring` (anillo SVG de la nota, usa `--ring-len`),
  `.anim-float` (manchas del hero), `.anim-dot` (pregunta actual), `.skeleton` (carga; `StatBlock value={null}` lo muestra). Las opciones del examen entran escalonadas.
- **Rediseño moderno (nov-2026)**: tipografía Plus Jakarta Sans (`--font-display`, también para el cuerpo; `.font-display` fuerza sin cursiva), paleta fría
  (fondo `#F5F4FC`, superficie blanca, violeta `#6A43F0`; mismas variables de siempre, solo cambian los valores), aurora animada en `body::before`,
  portada con degradado (`.hero-card`, `.hero-orb`) + anillo del ciclo, fichas «bento» (`.tile`, `.tile-icon`) para banco/ciclo/convocatoria y botón
  principal con degradado (`.btn-gradient`, variante `default` de `Button`). Los títulos `font-display italic` siguen en el código pero se ven sin cursiva.
- Barra de navegación inferior en móvil (`DashboardHeader.tsx`, resalta la sección visible), fichas de estadísticas con degradado y `getCycleProgress` sin filtros usa dos conteos en la BD (rápido); en `DashboardApp` se lanza primero porque las Server Actions se ejecutan de una en una. El logo de la cabecera es el de siempre (placa de Petri violeta, sin ficha).
- **Hábito (dic-2026)**: objetivo diario (anillo en la portada; meta 20/40/60/100/150 en `localStorage` `academia_daily_goal`, se cambia pulsando «Meta») y mapa de actividad de 20 semanas (`ActivityMap.tsx`) en Estadísticas, ambos a partir de `getActivity()` (suma `exam_attempts.total` por día local). **Sesión de refuerzo** (`startBoostSession`, 20 preguntas: mitad «toca repasar hoy» + más falladas; no gasta el ciclo, solo online); botón en «Generar examen» y en la paleta de comandos. Next actualizado a 16.5.0 (`npm audit fix`: el dev server de 16.4.4 se negaba a arrancar sin TTY por un aviso de seguridad, y rompía `npm run e2e`).
- **Examen inmersivo (dic-2026)**: barra flotante fija arriba con pregunta/tiempo/aciertos/progreso; en móvil la tarjeta pierde marco y fondo; deslizar a izquierda/derecha (siguiente/anterior; en modo normal solo tras responder), vibración corta al responder (`navigator.vibrate`), puntos de progreso ocultos si hay >40 preguntas y fundido (`anim-fade`) al cambiar de pantalla. Los estados de respuesta usan `color-mix(... var(--card))` en vez de `bg-success/10` para no quedar translúcidos sobre la aurora.
- **Examen en móvil sin scroll (dic-2026)**: pregunta + opciones caben en pantalla (cabecera compacta, sin puntos ni etiquetas de composición, tipografía algo menor). Al responder (modo normal, <640 px) se ve la correcta/incorrecta 2,5 s y entonces aparece la explicación y la página baja sola a ella (`explFor`, `isNarrow`, `explRef`); al pasar de pregunta vuelve arriba. En escritorio y en modo «corrección al final» no cambia nada.
- **Desplegables en móvil**: `ui/app-select.tsx` (`AppSelect`) usa el `<select>` nativo en táctil/<640 px (la lista del Radix Select de «Fuente» no se podía deslizar en el móvil del usuario; en Chromium emulado sí, así que era algo del navegador real) y el Select de Radix en escritorio. Se usa en Fuente/Tema/Penalización/Buscar; el admin sigue con el Select de Radix.
- **Fuentes del examen en desplegable**: en la pantalla de examen la etiqueta «fuente · tema» es un botón (si el examen mezcla varias fuentes) que despliega la composición («De dónde salen las preguntas»). La explicación tras responder baja sola si no se ve entera, también con puntero táctil (`(pointer: coarse)`), no solo con ancho <640 px.
- **Mis notas y resumen semanal (dic-2026)**: botón «Mis notas (N)» en «Generar examen» (y acción en la paleta) que repasa solo las preguntas con nota personal (`getNotesCount`/`startNotesReview` en `notes-actions.ts`, no gasta el ciclo, solo online; si la migración 11 no está aplicada devuelve 0). `WeeklySummary.tsx` (Estadísticas) compara los últimos 7 días con los 7 anteriores (preguntas, días activos, % acierto, nota media) a partir de `getActivity()`, que ahora también trae `correct` y `score`.
- **Recordatorio push con datos (dic-2026)**: `buildReminderBody` en `api/send-reminders/route.ts` indica cuántas preguntas toca repasar hoy (`question_stats.due_at`) y los días que faltan para la convocatoria; si las columnas no existen o no hay datos usa el texto genérico.
- **Estética y dinámica (dic-2026)**: (1) *Celebraciones*: `Confetti` usa los colores del acento; confeti + aviso (`Toaster.tsx`) al cruzar la meta diaria, al subir la racha (confeti en 7/14/30/60/100 días) y al desbloquear un logro; el anillo de la portada late (`.anim-goal`) con la meta cumplida. (2) *Contadores*: `AnimatedNumber` espera a estar visible (IntersectionObserver) y `AnimValue`/`StatBlock` animan también «25%»; lo usa `WeeklySummary`. (3) *`TrendChart` interactivo*: líneas que se dibujan (`.anim-draw`, `pathLength=1`), área bajo la media móvil y tooltip al pasar/tocar/flechas (fecha, nota, aciertos, corte). (4) *Logros* (`src/lib/achievements.ts` con test, `Achievements.tsx`): 15 medallas en Estadísticas; los desbloqueados se guardan en `localStorage` `academia_achievements_seen` (la primera vez solo se guarda la base, sin avisos). (5) *Portada*: saludo según la hora, «Dato del día» (`src/lib/microfacts.ts`, rota por día del año) y `PetriProgress` (colonias que brotan según el % del ciclo). (6) *Transiciones*: `withTransition` (`src/lib/view-transition.ts`, View Transitions API con `flushSync`) en cambio de pantalla (`setScreen` envuelve a `setScreenRaw`), tema oscuro y acento. (7) *Color de acento* (violeta/azul/verde/rosa): `src/lib/accent.ts`, `AccentPicker.tsx` (cabecera) y paletas en `body[data-accent]` de `globals.css` (variables `--hero-*`, `--btn-*`, `--aurora-rgb`, `--cta-ink`; no hardcodear el violeta en componentes nuevos, usar `var(--violet)`/`--btn-a`). Se guarda en `localStorage` `academia_accent`.
- **Seguridad y rendimiento (dic-2026)**: (1) `signOutAndClear()` (`src/lib/sign-out.ts`) al cerrar sesión borra IndexedDB, la caché
  de páginas del SW (`academia-docs-*`) y el examen a medias/logros vistos (conserva tema, acento y meta); si hay exámenes offline sin
  subir intenta sincronizarlos y, si no puede, pregunta. (2) `public/sw.js` (DOC_CACHE v2) no toca `/api/`, `/admin` ni `/auth/` y solo
  guarda respuestas 200 sin redirección. (3) Cabeceras de seguridad y CSP en `next.config.js` (sin dominios externos salvo Supabase; si
  se añade un script/imagen/fuente de otro dominio hay que añadirlo ahí). (4) `searchQuestions` mete el texto entre comillas en el
  `.or()` (antes una coma rompía la búsqueda). (5) `finishExam` valida el payload (≤400 preguntas, respuestas A-D o en blanco),
  recalcula los aciertos contra el banco y escribe `question_stats` en bloque (2-3 consultas en vez de 2 por pregunta). Las preguntas
  sin contestar al acabar el tiempo ahora cuentan como en blanco (antes como fallo). (6) **Migración 12**: `set_exam_date()` (antes la
  fecha de convocatoria solo se guardaba para el admin: el UPDATE de `profiles` es solo admin; NO abrir ese UPDATE, permitiría
  cambiarse `role`) y escritura de exámenes/estadísticas/notas/push solo para cuentas aprobadas. (7) `/api/keep-alive` exige
  `CRON_SECRET` si existe. (8) Portada: `getHomeSnapshot()` + `getProgressSnapshot()` sustituyen a ~8 Server Actions en fila.
  E2E contra producción: `npm run build`, `next start -p 3001` (config `academia-prod` de `.claude/launch.json`) y
  `E2E_BASE_URL=http://localhost:3001 npm run e2e -- examen.spec` (la prueba falla si la CSP bloquea algo).
- **Pulido visual (dic-2026)**: `Button` ya no añade `w-auto` (los botones de icono salían ovalados); `font-mono` es Plus Jakarta con
  cifras tabulares (ya no la letra de máquina del sistema); «Otros modos» en fichas con icono y el simulacro abre un selector de examen;
  secciones plegables con `SectionSummary` (icono, resumen, flecha); gráfica con «Últimos 20 / Todos»; «Añadir nota» plegado;
  `AnimatedNumber` empieza en 0; placa de Petri con raíz cuadrada (se ve progreso desde el principio).
- Sin hacer: seguir dividiendo `DashboardApp.tsx` (estado/flujo del
  examen); crear usuarios desde admin. Las dos preguntas con clave dudosa (49d84900, 3c4ae2b2) se borraron del banco (6096 preguntas).

## Cómo se prueba

- Local: `.env.local` con `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_ANON_KEY` (las
  claves públicas, nunca la `service_role` fuera de `scripts/seed-questions.ts`), luego
  `npm install && npm run dev`.
- El primer administrador se promociona a mano vía SQL en Supabase (ver `README.md`).

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
