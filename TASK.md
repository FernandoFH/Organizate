# TASK — Roadmap hacia Producción (Chrome Web Store)

Lista completa de tareas técnicas, de diseño, legales y operativas para llevar **Organizate** desde el MVP actual hasta su publicación oficial en la Chrome Web Store.

---

## Base ya completada en la reorganización

- [x] Arquitectura modular Manifest V3 (`src/background`, `src/popup`, `src/dashboard`, `src/blocked`, `src/shared`, `assets/icons`).
- [x] Sistema de diseño moderno y minimalista documentado en `DESIGN.md` y tokenizado en `src/shared/tokens.css`.
- [x] Íconos vectoriales y PNG con transparencia real en `16px`, `32px`, `48px` y `128px`.
- [x] Funcionalidades núcleo implementadas:
  - Colapsar pestañas abiertas y organizarlas por grupos de interés.
  - Temporizador Pomodoro persistente con `chrome.alarms`, badge en la barra y notificaciones.
  - Bloqueador de sitios con `chrome.declarativeNetRequest` y pantalla de pausa (`src/blocked/`).
  - Registro automático de tiempo por grupo y dominio (almacenamiento 100% local).
  - Prioridad del día, metas medibles, lista de tareas y favoritos rápidos.
- [x] Script de empaquetado limpio (`scripts/package.py`) para generar el `.zip` de la tienda.

---

## ⏳ Pendientes a decidir (próxima sesión)

- [ ] **Default del bloqueador (`onlyDuringFocus`)**: hoy el escudo solo bloquea durante un Pomodoro activo (`blockerSettings.onlyDuringFocus: true` en `createDefaultState`, `src/shared/storage.js`). Decisión pendiente: cambiarlo a `false` para que **bloquee apenas se activa el escudo**, sin depender de un Pomodoro en curso. Es un cambio de 1 línea. (El usuario puede lograr el mismo efecto manualmente apagando "Solo durante Pomodoro" en ajustes.)
- [ ] **Suite de tests unitarios liviana**: armar tests con el **runner nativo de Node (`node:test`, cero dependencias)** para `src/shared/utils.js` (dominios, URLs, timers, fechas) y opcionalmente el dedupe / transiciones Pomodoro. Encaja con la filosofía sin build del proyecto. ⚠️ Requiere destrabar antes `node`/`nvm` en el entorno local (el hook roto de `_load_nvm`). Detalle completo en Fase 5.

---

## Fase 1 — Validación Local y QA Funcional (Prioridad Alta)

- [ ] **Cargar la extensión en Chrome** (`chrome://extensions` → activar *Modo de desarrollador* → *Cargar descomprimida* → seleccionar la carpeta raíz `Organizate`).
- [ ] **Probar el colapso de pestañas**: abrir 5+ sitios distintos, ejecutar *Colapsar pestañas* desde el popup, desde el tablero y con el atajo `Alt+Shift+C`; verificar que se agrupan según dominios y no cierra pestañas fijadas (*pinned*).
- [ ] **Probar el temporizador Pomodoro**: iniciar un ciclo, cerrar el popup, esperar a que el Service Worker entre en reposo y confirmar que la alarma finaliza correctamente, dispara la notificación y suma el bloque completado.
- [ ] **Probar el bloqueador de sitios**: activar el escudo, intentar entrar a `x.com` o `instagram.com`, validar la redirección a `src/blocked/blocked.html` y verificar el modo *Solo durante Pomodoro*.
- [ ] **Probar el seguimiento de tiempo**: navegar entre 3–4 pestañas durante algunos minutos, cambiar de ventana y comprobar que los tiempos aparecen en la vista *Tiempo* agrupados por categoría.
- [ ] **Probar en pantallas pequeñas y zoom 125%**: validar que el popup (`380px`) y el tablero responden sin desbordes ni scroll horizontal.

---

## Fase 2 — Pulido de Producto y Experiencia de Usuario

- [ ] **Configuración de Pomodoro editable en UI**: permitir al usuario cambiar la duración de enfoque / pausa corta / pausa larga (ej. 25/5/15 o 50/10/20) y activar/desactivar sonido al terminar.
- [ ] **Edición de grupos existentes**: permitir renombrar grupos, editar sus dominios automáticos y cambiar su etiqueta de color sin recrearlos.

### Mejoras al colapso y agrupación de pestañas (solicitadas por el usuario)

- [x] **Selección ligera de pestañas antes de colapsar** ✅ *implementado*: botón *Seleccionar pestañas* en la vista *Pestañas y grupos* que abre un panel con checklist de las pestañas abiertas (las ya guardadas aparecen desmarcadas) + selector de destino (*Auto-agrupar* o un grupo concreto) + *Marcar todas / Ninguna*. Mensajes `LIST_OPEN_TABS` y `COLLAPSE_SELECTED` en el service worker.
- [x] **Grupos colapsables tipo acordeón (chevron)** ✅ *implementado*: cada grupo en la vista *Pestañas y grupos* tiene una flechita para **expandir y contraer** su lista de pestañas. El estado contraído por grupo se recuerda en `localStorage` (`organizate_collapsed_groups`). Ícono `chevron` nuevo en `src/shared/icons.js`.
- [x] **Descartar pestañas duplicadas al colapsar** ✅ *implementado*: `collapseCurrentWindowTabs` ahora deduplica a nivel **global** — si la URL ya está guardada en cualquier grupo (o repetida dentro del mismo colapso), se omite. El resultado informa cuántas se guardaron y cuántas se omitieron por duplicadas (toast en tablero y popup).
- [ ] **Importar y exportar datos (JSON)**: botón de respaldo y restauración local para que el usuario nunca pierda sus grupos, favoritos o metas al cambiar de equipo.
- [ ] **Preferencia de Nueva Pestaña (New Tab)**: evaluar si mantener `chrome_url_overrides.newtab` por defecto o ofrecer una página de bienvenida (*onboarding*) en la primera instalación que explique cómo funciona.
- [ ] **Internacionalización (`_locales/`)**: extraer textos a `_locales/es/messages.json` y `_locales/en/messages.json` para ampliar el alcance en Chrome Web Store.
- [x] **Modo oscuro (Dark Mode)** ⭐ ✅ *implementado*: preferencia de tema (*Sistema / Claro / Oscuro*) con paleta oscura cálida en `src/shared/tokens.css` (tokens redefinidos bajo `prefers-color-scheme: dark` y override manual `data-theme`). Selector segmentado en el tablero (barra lateral) y en el popup; preferencia guardada en `localStorage` y aplicada sin parpadeo vía `src/shared/theme-init.js`. La pantalla de pausa también respeta el tema.
- [ ] **Sincronización opcional (`chrome.storage.sync`)**: evaluar sincronizar favoritos, sitios bloqueados y metas ligeras entre dispositivos manteniendo `timeTracking` en `storage.local` (límite de cuota).

---

## Fase 3 — Seguridad, Privacidad y Cumplimiento de Políticas

- [ ] **Publicar una Política de Privacidad pública** (por ejemplo vía GitHub Pages en `docs/privacy.html` o dominio propio):
  - Declarar explícitamente que **todos los datos permanecen en el navegador del usuario** (`chrome.storage.local`) y no se envían a servidores externos ni a terceros.
- [ ] **Preparar la justificación exacta de permisos para la revisión de Google**:
  - `storage`: guardar grupos de pestañas, tareas, metas, favoritos y métricas locales.
  - `tabs`: leer y cerrar pestañas al colapsarlas, restaurar grupos y medir tiempo en la pestaña activa.
  - `alarms`: ejecutar el temporizador Pomodoro y el guardado periódico de tiempo sin procesos activos permanentes.
  - `declarativeNetRequest`: redirigir dominios bloqueados elegidos por el usuario hacia la pantalla de pausa.
  - `notifications`: avisar al finalizar un bloque Pomodoro o descanso.
  - `favicon`: mostrar íconos locales de sitios guardados sin llamadas a terceros.
  - `host_permissions` (`<all_urls>`): requerido por `declarativeNetRequest` para redirigir a `src/blocked/blocked.html`.
- [ ] **Evaluar optimización de permisos**: si Google solicita reducir `host_permissions`, migrar a `optional_host_permissions` solicitando acceso al activar el bloqueador, o usar reglas de acción `block` cuando no haya permiso de redirección.
- [ ] **Auditoría de seguridad**: confirmar que no existan `eval`, scripts remotos, `innerHTML` sin `escapeHtml`, ni fugas de URLs privadas en logs.

---

## Fase 4 — Assets de Marca y Ficha de Chrome Web Store

- [ ] **Capturas de pantalla de la tienda** (mínimo 3, idealmente 5, en `1280×800` PNG sin transparencias):
  1. Vista *Hoy* (Prioridad diaria + Pomodoro + Favoritos).
  2. Vista *Pestañas y grupos* con varios grupos organizados.
  3. Vista *Metas y tareas* mostrando progreso real.
  4. Vista *Tiempo por grupo* con datos realistas de un día laboral.
  5. Popup rápido + pantalla minimalista de *Sitio en pausa*.
- [ ] **Imágenes promocionales**:
  - Small promo tile: `440×280` PNG.
  - Marquee promo tile (opcional): `1400×560` PNG.
- [ ] **Copy de la ficha de Chrome Web Store** (título, resumen de 132 caracteres, descripción estructurada con casos de uso claros y sin relleno).
- [ ] **Definir correo de soporte y URL de repositorio / landing** para el perfil de desarrollador.

---

## Fase 5 — Testing, Automatización y Empaquetado

- [ ] **Pruebas unitarias** (Vitest / Node test runner) para `src/shared/utils.js`, normalización de dominios, cálculo de tiempo y transiciones del estado Pomodoro.
- [ ] **Pruebas end-to-end (Playwright con Chromium)**: cargar la extensión desempaquetada y validar flujos críticos (crear meta, añadir tarea, bloquear sitio, colapsar pestañas).
- [ ] **Generar build limpio de producción**:
  ```bash
  python3 scripts/package.py
  ```
  Verificar que el `.zip` generado en `dist/` **NO** contenga `.git`, `TASK.md`, `DESIGN.md`, `scripts/`, `README.md` ni archivos temporales.
- [ ] **Configurar GitHub Actions (CI)**: validar JSON del `manifest.json`, sintaxis JS, tests y generar el artefacto `.zip` automáticamente al crear un tag `v*.*.*`.

---

## Fase 6 — Publicación y Post-lanzamiento

- [ ] **Registrar cuenta de Chrome Web Store Developer** (pago único de USD $5 en `chrome.google.com/webstore/devconsole`).
- [ ] **Subir versión `1.0.0` como *No listada (Unlisted)*** primero y probar instalación real desde la tienda con 3–5 usuarios beta.
- [ ] **Completar cuestionario de prácticas de privacidad** en el Developer Dashboard (confirmar que no se recolectan ni venden datos).
- [ ] **Enviar a revisión pública** (suele tomar entre 24 horas y 5 días hábiles; las extensiones con `<all_urls>` pasan revisión manual más detallada).
- [ ] **Monitoreo post-lanzamiento**:
  - Revisar comentarios y reportes de bugs en la tienda.
  - Mantener `Changelog.md` actualizado en cada versión (`1.0.1`, `1.1.0`, etc.).
  - Priorizar mejoras v1.1 según uso real (ej. sincronización, estadísticas semanales exportables, notas rápidas por grupo).
