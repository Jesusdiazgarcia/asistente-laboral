# Asistente Laboral

Aplicación personal para buscar, evaluar y gestionar ofertas de empleo en Chile. Recolecta ofertas públicas de varios portales, calcula tu compatibilidad con cada una, te ayuda a preparar postulaciones (respuestas y CV en PDF) y organiza tu seguimiento en un tablero Kanban.

- **Backend:** Node.js + Express + TypeScript + SQLite (`sqlite3`) + Playwright.
- **Frontend:** React 19 + TypeScript + Vite + Tailwind CSS + React Router.
- **IA opcional:** Google Gemini o cualquier API compatible con OpenAI. Si no hay IA disponible, la aplicación funciona igual con el motor local de compatibilidad y respuestas locales.
- **Datos 100% locales:** la base SQLite, tu CV, los CV generados y los respaldos quedan en tu equipo. La app no postula ni envía mensajes por ti.

> Rama de desarrollo de esta entrega: `feature/mejoras-integrales`.

---

## 1. Ejecución rápida

Requisitos: Node.js 20 o superior (probado con Node 22), npm y, solo si usarás los bots con navegador, los navegadores de Playwright.

```bash
# 1) Backend
cd backend
npm install
npx playwright install chromium   # solo si usarás bots con navegador
cp .env.example .env              # opcional: completa claves de IA si las tienes
npm run build
npm start                         # http://127.0.0.1:3000

# 2) Frontend (en otra terminal)
cd frontend
npm install
npm run dev                       # http://localhost:5173
```

Para desarrollo del backend con recarga automática: `cd backend && npm run dev`.
Para producción del frontend: `cd frontend && npm run build` y servir `frontend/dist` (por ejemplo con `npm run preview`).

Al iniciar, el backend:

1. Crea un respaldo automático de la base antes de migrar (`backups/`).
2. Aplica migraciones aditivas (no borra datos ni columnas).
3. Completa campos faltantes y recalcula la compatibilidad de las ofertas existentes.
4. Inicia el programador de bots y el mantenimiento (revisión de vencimientos, respaldos y reintentos de IA).

La primera vez que abras la aplicación con tu base actual, los bots y el calendario pueden ejecutar tareas según la configuración guardada en `bot_config`.

---

## 2. Variables de entorno

Copia `backend/.env.example` como `backend/.env`. **Nunca subas `.env` a Git** (ya está en `.gitignore`).

| Variable | Descripción | Valor por defecto |
| --- | --- | --- |
| `PORT` | Puerto del backend | `3000` |
| `FRONTEND_ORIGIN` | Origen permitido para CORS | `http://localhost:5173` |
| `DATABASE_PATH` | Ruta alternativa del archivo SQLite | `database.sqlite` en la raíz |
| `AI_PROVIDER` | `gemini` u `openai` (API compatible con OpenAI) | `gemini` si hay `GEMINI_API_KEY`; si no, `openai` si hay `AI_API_KEY` |
| `GEMINI_API_KEY` | Clave de Google AI Studio (opcional) | — |
| `GEMINI_MODELS` | Modelos de Gemini separados por coma | modelos por defecto del backend |
| `GEMINI_DAILY_MODEL_LIMIT` | Límite local de llamadas diarias por modelo | `20` |
| `GEMINI_FILTER_MAX_CALLS_PER_DAY` | Límite diario del filtro IA de ofertas | `8` |
| `AI_BASE_URL` | URL base del proveedor compatible con OpenAI | según proveedor |
| `AI_MODEL` | Modelo a usar | según proveedor |
| `AI_API_KEY` | Clave del proveedor compatible con OpenAI | — |

El frontend usa `http://localhost:3000/api` por defecto. Se puede cambiar con `VITE_API_URL` en `frontend/.env` (ver `frontend/.env.example`).

Las claves se leen solo en el backend. La interfaz nunca las muestra ni las solicita.

---

## 3. Funciones principales

### Prioridad y revisión de ofertas

- En **Ofertas**, el buscador agrupa cargos relacionados con un diccionario local y conserva otros términos como la comuna. El cargo deseado influye en la afinidad, nunca acredita una habilidad.
- **Prioridad de postulación** suma la compatibilidad, el ajuste aprendido, hasta 8 puntos por antigüedad y entre −5 y 5 por sueldo. Cuando falta el sueldo o la pretensión, ese ajuste es cero. Se descuentan 30 puntos por alertas de posible cobro o petición de datos sensibles, 20 por un conflicto de experiencia o 4 por requisitos pendientes de confirmar. La prioridad se expresa en puntos y puede superar 100.
- Las alertas se basan en frases de la oferta. Pueden pasar por alto condiciones o interpretar mal una frase. No clasifican una empresa como fraudulenta ni descartan automáticamente. Las descripciones de menos de 100 caracteres se marcan como preliminares. Al encontrar una descripción más completa, el bot actualiza la ficha sin alterar las postulaciones.
- El detalle señala posibles republicaciones del mismo portal con igual empresa, cargo y ubicación entre 3 y 90 días antes. **Comparar** reúne hasta tres ofertas. La pestaña **Entrevista** ofrece cuatro preguntas y sugerencias locales. Al abandonar la pestaña se borran las respuestas.
- Al abrir el panel principal se preparan localmente hasta tres CV en PDF para ofertas de los últimos 30 días con al menos 85 % de compatibilidad, descripción suficiente y sin alertas o requisitos pendientes. Se reutilizan mientras no cambien los datos pertinentes. Nunca se envían automáticamente.
- **Estadísticas** incluye resultados por portal, empresas frecuentes, brechas de habilidades y medianas por familia con un mínimo de cinco sueldos. Se muestra una franja sugerida en hora de Santiago cuando hay al menos 15 publicaciones con hora en tres días. Es una referencia del historial local.
- Una denegación HTTP 403, un límite 429 o una verificación manual detienen la búsqueda de ese portal. La disponibilidad de una publicación antigua no se deduce de un enlace anterior incompleto.

### Ofertas y compatibilidad
- **Compatibilidad 0–100 explicable** con el motor local ponderado: habilidades (30), experiencia (20), cargo (15), formación (10), ubicación (10), modalidad (5), sueldo (5) y preferencias (5). Cada criterio muestra su puntaje, peso y motivo; los criterios sin datos no se inventan ni penalizan.
- **Estados de compatibilidad:** Excelente, Alta, Media, Baja y Muy baja, con color, emoji, recomendación y nivel de confianza.
- **Requisitos y habilidades:** coincidencias y faltantes, requisitos excluyentes/deseables detectados, tecnologías y palabras clave.
- **Aviso claro:** la compatibilidad es una orientación, no una garantía ni una decisión automática.
- **Filtro IA fiable (opcional):** la IA puede refinar la evaluación en segundo plano. Si falla, se agota la cuota o responde algo inválido, la oferta **nunca se aprueba ni se descarta por error**: conserva la evaluación local y pasa a `Pendiente de reintento` o `Error temporal`, con reintentos automáticos (5, 15 y 45 minutos). Hay caché por oferta/perfil y un límite diario de llamadas.
- **Duplicados:** agrupa la misma oferta publicada en varios portales (`canonical_job_id`, `is_duplicate`) conservando todos los registros y enlaces. Las coincidencias dudosas se dejan separadas.
- **Filtros avanzados combinables:** texto (sin distinguir tildes ni mayúsculas), cargo, empresa, portal, región, comuna, modalidad, sueldo mínimo/máximo, contrato, jornada, experiencia máxima, formación, fechas, compatibilidad mínima, estado, IA, disponibilidad, favoritas, sin revisar, con sueldo, incluir vencidas y descartadas. Orden por relevancia, compatibilidad, fecha, publicación o sueldo; paginación; filtros guardados; los filtros activos se recuerdan en el navegador.
- **Búsqueda y orden en el servidor** para mantener la interfaz rápida.

### Bandeja de trabajo
- **Dashboard** con KPIs reales, ofertas por día, distribución de compatibilidad, últimas ofertas y actividad reciente.
- **Ofertas, Favoritos y Postulaciones** con tarjetas que muestran compatibilidad, requisitos, tecnologías y acciones rápidas.
- **Detalle de oferta** en panel lateral: descripción, compatibilidad con desglose, requisitos, seguimiento (estado, notas, fechas de postulación y entrevista), historial de estados y enlaces a otras publicaciones de la misma oferta.
- **Kanban de 9 columnas** (`Nueva oferta` → `Finalizada`, sin `Descartada`): arrastrar y soltar para cambiar de estado, o selector de estado en cada tarjeta para pantallas táctiles. Las ofertas descartadas se conservan aparte y se pueden recuperar.
- **Descartar ya no borra:** las ofertas descartadas se conservan y se restauran desde la tarjeta, el detalle o el filtro «Incluir descartadas».
- **Estadísticas** con rangos (hoy, 7, 30, 90 días, todo): KPIs, ofertas por día, postulaciones por semana, portal, modalidad, compatibilidad, ubicación, estado, tecnologías más pedidas, habilidades que faltan y sueldos publicados (mínimo, promedio, máximo, tramos y ofertas recientes).

### Asistente de postulación
- **Paquete de 8 respuestas** por oferta: presentación, carta de presentación, experiencia relevante, motivación, disponibilidad, pretensión salarial, conocimientos técnicos y preguntas frecuentes.
- Se generan al abrir la pestaña «Asistente», son **editables**, muestran contador de caracteres, límite configurable, avisos de recorte o de información insuficiente, y botones para **copiar, copiar todo y regenerar** (todo el paquete o una respuesta).
- **Tono** (profesional, cercano, directo) e indicaciones adicionales opcionales.
- **Historial de respuestas** por oferta. En el asistente puedes pegar hasta 20 preguntas, una por línea. Solo se reutilizan respuestas si coinciden la pregunta, la oferta, el perfil, el CV y las opciones de redacción.
- La IA nunca debe inventar experiencia, estudios ni habilidades: si falta información, la respuesta lo dice. El contenido de las ofertas se trata como dato no confiable (se neutralizan intentos de inyección de instrucciones).

### CV personalizado
- Genera un **PDF nuevo** optimizado para filtros ATS (texto seleccionable, una columna, secciones ordenadas por relevancia y palabras clave de la oferta) con `pdfkit`, de forma local y determinista.
- Muestra palabras clave incluidas y faltantes, resumen adaptado y orden de secciones.
- **Nunca sobrescribe tu CV original.** Los archivos se guardan en `uploads/cv-generated/` y se limpian a los 30 días.

### Bots de búsqueda
- **Disponibles:** Computrabajo, Indeed, Trabajando, Chiletrabajos (navegador con Playwright) y GetOnBoard (API JSON pública + datos estructurados).
- **Por bot:** ejecutar ahora, detener de forma segura, pausar/reanudar programación, palabras clave propias, frecuencia en horas (0 = solo manual), máximo de páginas (1–10), duración máxima y próximo inicio programado.
- **Panel de bots:** estado en tiempo real (SSE), última ejecución e historial por bot, historial general, registro de errores por oferta y actividad en vivo.
- Los bots pueden ejecutarse desde el programador según la frecuencia configurada (por defecto 4 h), con bloqueo para evitar ejecuciones simultáneas, una ronda de términos configurados y hasta tres búsquedas relacionadas en la segunda ronda y cierre garantizado del navegador.
- Solo leen ofertas públicas; no inician sesión, no pagan ni postulan.

### Notificaciones
- Campana con contador de no leídas, panel desplegable, prioridades y enlace a la oferta/sección.
- Avisos por: nuevas ofertas de alta compatibilidad, posibles vencimientos, recordatorios de seguimiento de postulaciones, errores/recuperación de IA, respaldos y fin de ejecución de bots.
- Avisos opcionales del navegador (solo prioridad alta si el permiso ya está concedido).
- Botón «Actualizar» en la campana y en Configuración para revisar vencimientos y novedades.

### Preferencias aprendidas
- Aprendizaje local a partir de eventos (guardar, descartar, postular, marcar favorita, etc.). Se muestra en Configuración y se puede **reiniciar**.
- El ajuste por preferencias es pequeño (−4 a +4 puntos de **orden**) y se informa por separado: **no modifica la compatibilidad**.

### Vencimientos y disponibilidad
- Revisión periódica (cada 6 horas) de ofertas activas para clasificarlas como `Activa`, `Posiblemente vencida`, `Vencida` o `No verificable`. Nunca elimina ofertas: solo informa y notifica.

### Interfaz
- Rediseño completo en español, responsive (escritorio, tablet y móvil), **modo claro/oscuro** persistente, barra lateral plegable, drawer móvil, tarjetas, skeletons, estados vacíos, avisos emergentes y animaciones suaves (respetan `prefers-reduced-motion`).
- Gráficos propios basados en CSS/HTML, sin librerías extra.
- Actualización en tiempo real por SSE (`/api/events`) con polling de respaldo.

---

## 4. Portales omitidos

| Portal | Motivo |
| --- | --- |
| **Laborum** | El sitio bloquea el acceso automatizado (HTTP 403) y usa controles anti-bot. Se omitió para respetar sus condiciones de uso. |
| **Bolsa Nacional de Empleo (BNE)** | Su búsqueda funciona como aplicación dinámica sin API pública documentada accesible de forma directa. Se omitió para no publicar un bot incompleto. |

Ambos aparecen documentados en la vista Configuración.

---

## 5. Base de datos, migraciones y respaldos

- Archivo principal: `database.sqlite` en la raíz (fuera de Git). Se puede cambiar con `DATABASE_PATH`.
- Las migraciones son **aditivas y compatibles**: agregan tablas, columnas con valor por defecto e índices; no eliminan información.
- Antes de migrar se crea un respaldo con `VACUUM INTO` en `backups/` (`database-migration-AAAA...sqlite`). También hay respaldos automáticos y manuales; se conservan los últimos 12 de cada tipo.
- Tablas nuevas principales: `bot_runs` (historial de ejecuciones), `notifications`, `application_answers`, `job_status_history` (historial de estados), `saved_filters`, `preference_events`, `ai_stats`, `ai_errors`, `app_settings` y columnas enriquecidas en `job_offers`.
- `uploads/cv-generated/` es la salida de CV personalizados (ignorada por Git, limpieza a 30 días). Los CV originales del usuario no se modifican.

---

## 6. Pruebas

```bash
cd backend
npm test
```

El script compila con `tsc` y ejecuta 28 pruebas con bases temporales, un perfil ficticio y un proveedor de IA simulado. No necesita la base personal ni credenciales. Incluye una instalación limpia, una migración y un historial de 5001 ofertas para verificar la paginación.

1. Inicialización/migración con respaldo previo.
2. Salud, CORS local y cabeceras.
3. Perfil (lectura/guardado y fusión de campos).
4. Compatibilidad local y sueldo nulo.
5. Fallo de IA (HTTP 500 y JSON inválido): nunca aprueba ni descarta.
6. Recuperación/reintento de IA y estado de la oferta.
7. Caché de IA.
8. Detección y agrupación de duplicados (sin perder registros).
9. Kanban, estados, historial, restaurar descartadas y filtros guardados.
10. Estadísticas, notificaciones y preferencias.
11. Vencimientos (clasificación de disponibilidad).
12. Asistente local y generación/validación/descarga de CV PDF (incluye ruta traversal).

También se comprueban las respuestas sin respaldo en el perfil, las actualizaciones manuales durante el análisis, la recuperación tras un cierre inesperado, los errores de los bots y el aislamiento de respuestas por empresa.

Frontend: `cd frontend && npm run build` (verifica TypeScript y genera el bundle de producción).

---

## 7. Seguridad y privacidad

- El backend escucha en `127.0.0.1`; CORS restringido a orígenes locales configurables.
- Cabeceras de seguridad, límite de tasa de solicitudes y manejo de errores sin filtrar trazas.
- Validación de entradas, límite de 10 MB para CV, comprobación de firma `%PDF-` al subir PDF, y descarga de CV generados con validación de nombre (sin path traversal).
- Claves de API solo en `backend/.env`; los errores y registros se redactan para no exponer secretos.
- `.gitignore` excluye `.env`, bases SQLite, `uploads/`, `backups/`, PDFs, `dist/`, `node_modules/` y logs. Solo se versionan `.env.example`.
- El contenido extraído de portales se envuelve como dato no confiable y se le aplican defensas contra inyección de instrucciones antes de llegar a la IA.

---

## 8. Limitaciones conocidas

- **Laborum y BNE no están integrados** (ver sección 4).
- Los scrapers dependen de la estructura HTML de cada portal; si un portal cambia su sitio, su bot puede requerir ajustes. Un fallo en un portal no detiene a los demás y queda registrado en el historial.
- Los bots con Playwright necesitan los navegadores instalados (`npx playwright install chromium`).
- La IA es opcional y está sujeta a la disponibilidad y cuota del proveedor. Si el modelo configurado no existe, la clave es inválida o se agota la cuota, la app lo informa y sigue funcionando con evaluación y respuestas locales (nunca descarta ofertas por un error de IA).
- Las preguntas del asistente son orientativas: la aplicación **no envía postulaciones ni correos**; tú revisas, copias y envías.
- La compatibilidad es una estimación basada en la información disponible del perfil, CV y oferta; puede tener errores u omisiones.
- No hay autenticación de usuarios: está diseñada como aplicación personal en tu equipo local.
- Las notificaciones del navegador requieren tu permiso explícito y que la pestaña/ventana esté abierta al generarse.
- La dependencia `node-cron` permanece instalada por compatibilidad, pero la programación actual usa la frecuencia configurable por bot (`frequency_hours`).
- Los PDF, la caché y las bases de prueba se crean en un directorio temporal que la suite elimina al terminar.

---

## 9. Estructura del proyecto

```text
.
├── backend/
│   ├── src/
│   │   ├── ai/            # runtime/proveedor IA, estadísticas y asistente de ofertas
│   │   ├── bot/           # bots, parser de ofertas, filtro IA, almacenamiento, runner y estado
│   │   ├── cv/            # generador de CV personalizado en PDF (pdfkit)
│   │   ├── routes/        # jobs, bots, ai, system/http
│   │   ├── utils/         # texto, seguridad (redacción, anti-inyección)
│   │   ├── app.ts         # aplicación Express (CORS, cabeceras, rate limit, rutas)
│   │   ├── assistant.ts   # paquete de respuestas, FAQ, historial
│   │   ├── candidate.ts   # contexto del candidato (perfil + CV)
│   │   ├── compatibility.ts# motor local ponderado y validación de refinamiento IA
│   │   ├── db.ts          # SQLite, migraciones, respaldos
│   │   ├── dedupe.ts      # normalización y agrupación de duplicados
│   │   ├── expiry.ts      # vencimientos
│   │   ├── notifications.ts
│   │   ├── preferences.ts # aprendizaje de preferencias (ajuste de orden)
│   │   ├── scheduler.ts   # programador de bots y mantenimiento
│   │   ├── stats.ts       # estadísticas del dashboard
│   │   └── index.ts       # arranque del servidor (127.0.0.1)
│   ├── tests/integration.test.mjs
│   ├── .env.example
│   └── package.json
├── frontend/
│   ├── src/
│   │   ├── components/    # Layout, tarjetas, filtros, modal, asistente, CV, gráficos, iconos
│   │   ├── context/       # SSE, salud/IA, avisos emergentes
│   │   ├── hooks/         # consultas de ofertas, bots, perfil, notificaciones, tema
│   │   ├── pages/         # Dashboard, Ofertas, Favoritos, Postulaciones, Kanban, Estadísticas, Bots, Perfil, Configuración
│   │   ├── services/api.ts
│   │   ├── types/ y utils/
│   │   ├── App.tsx y main.tsx
│   │   └── index.css      # Tailwind + variables de tema claro/oscuro
│   ├── .env.example
│   └── package.json
├── docs/capturas/         # capturas de la interfaz
├── backups/               # respaldos locales (ignorado por Git)
├── uploads/               # CVs subidos (ignorado por Git)
├── database.sqlite        # base local (ignorada por Git)
├── .gitignore
└── README.md
```

---

## 10. API principal (resumen)

- `GET /api/health` · estado del backend, proveedor IA y cuota.
- `GET/POST /api/profile` · `POST /api/upload-cv` · `GET /api/profile/status` · `GET /api/profile/cv-status`.
- `GET /api/jobs` (filtros y paginación) · `GET /api/jobs/:id` · `PATCH /api/jobs/:id` · `POST /api/jobs/:id/restore`.
- `GET /api/kanban` · `GET/POST/DELETE /api/filters/saved`.
- `GET /api/bots` · `GET /api/bots/logs` · `POST /api/bot/:platform` · `POST /api/bots/start-all` · `POST /api/bots/stop-all` · `POST /api/bots/:platform/stop|pause` · `PUT /api/bots/:platform/config`.
- `POST /api/ai/answers` · `POST /api/ai/offer-questions` · `POST /api/jobs/:id/assistant` · `GET /api/jobs/:id/assistant/history` · `POST /api/jobs/:id/cv` · `GET /api/cv/generated/:file` · `GET /api/ai/stats` · `POST /api/ai/retry-pending`.
- `GET /api/preferences` · `POST /api/preferences/reset`.
- `GET /api/notifications` · `GET /api/notifications/unread-count` · `POST /api/notifications/:id/read` · `POST /api/notifications/read-all` · `POST /api/notifications/generate`.
- `GET /api/stats?range=today|7d|30d|90d|all` · `GET /api/activity` · `GET /api/settings` · `POST /api/backup` · `POST /api/jobs/check-expiry` · `GET /api/events` (SSE).

---

## 11. Capturas

| Vista | Captura |
| --- | --- |
| Dashboard con datos reales | ![Dashboard](docs/capturas/01-dashboard.png) |
| Asistente de postulación (paquete de respuestas con respaldo local) | ![Asistente](docs/capturas/05-asistente.png) |

Las capturas se tomaron durante la verificación con una copia temporal de la base. En la captura del asistente se observa el aviso real del proveedor configurado (modelo no disponible) y cómo la aplicación generó las respuestas localmente sin fallar. No se incluyó la captura de la pestaña de CV personalizado para no exponer datos de contacto personales que aparecen en el resumen del CV.

---

## 12. Solución de problemas

- **«No se pudo conectar con el backend»:** inicia el backend (`cd backend && npm start`) y verifica `http://127.0.0.1:3000/api/health`. Revisa que el puerto coincida con `VITE_API_URL` si lo cambiaste.
- **Un bot con Playwright falla al abrir el navegador:** ejecuta `cd backend && npx playwright install chromium`.
- **La IA no está disponible:** revisa en Configuración el proveedor, modelo y motivo. Corrige `backend/.env` (`GEMINI_API_KEY` o `AI_API_KEY`/`AI_BASE_URL`/`AI_MODEL`) y reinicia el backend. Mientras tanto la app sigue operando en modo local.
- **No aparecen ofertas recientes en Estadísticas:** los rangos cortos solo cuentan ofertas ingresadas en ese período; usa «Todo» para ver el historial completo.
- **Quieres recuperar una oferta descartada:** actívala en «Incluir descartadas» dentro de Filtros avanzados y pulsa «Restaurar», o cámbiale el estado desde su detalle.
- **Respaldos:** se guardan en `backups/`; puedes crear uno manual desde Configuración. Para restaurar, detén el backend, reemplaza `database.sqlite` por el archivo de respaldo y vuelve a iniciar.

## Indeed y Computrabajo en Chile

Los bots leen resultados públicos y detienen la consulta ante un bloqueo. Un HTTP 403 no indica que no haya vacantes.

También se pueden importar resultados de una fuente autorizada desde la carpeta `backend`. Tras `npm run build`, el comando `npm run import:portals` lee por entrada estándar una lista JSON de hasta 200 ofertas y solo valida. Con `npm run import:portals -- --save` guarda las filas válidas y calcula compatibilidad local. Las conexiones del chat no se transfieren al programa ni a las búsquedas programadas.

Cada fila necesita `url`, `title` y `active` con valor booleano verdadero confirmado por la fuente. El importador no comprueba la vigencia en línea. Admite `company`, `location`, `description`, `salary_text`, `published_at` y `expires_at` (fechas ISO). No incluir credenciales ni datos del postulante. Solo se aceptan enlaces de vacante reconocidos. Si el aviso ya existe se conserva su estado de postulación.

La prueba `node tests/portal-smoke.cjs` usa Chromium con HTML simulado y sin conexiones a los portales. Las pruebas de almacenamiento forman parte de `npm test`.
