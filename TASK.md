# TASK — Roadmap hacia Producción (Chrome Web Store)

Lista actualizada de todo lo completado en **Organizate v1.0** y el checklist exacto de lo que se necesita para **hacer pública la extensión en la Chrome Web Store**.

---

## Estado actual: Features v1.0 cerradas

- [x] Arquitectura modular Manifest V3 (`src/background`, `src/popup`, `src/dashboard`, `src/blocked`, `src/shared`, `assets/icons`).
- [x] Sistema de diseño minimalista cálido (`DESIGN.md`, `tokens.css`, `components.css`) con modo claro/oscuro automático y manual (`theme-init.js`).
- [x] Íconos vectoriales y PNG con transparencia real en `16px`, `32px`, `48px` y `128px`.
- [x] **Hoy**: 4 relojes mundiales en orden cronológico (CDMX, Nueva York, Buenos Aires, Sydney) con día/noche y desfase, Pomodoro editable inline + modo **Foco libre** (1h/2h/3h/4h o personalizado hasta 12h en formato `HH:MM:SS`), tareas con **Drag & Drop** para priorizar, pestañas *Pendientes / Cumplidas*, sonido ambiente y favoritos rápidos.
- [x] **Proyectos (barra lateral)**: lista de proyectos con color y contador, creación rápida inline, vista por proyecto con barra de progreso, prioridad cíclica (`Alta`/`Media`/`Baja`), fecha límite (*deadline*) con detección de vencidas y ordenamiento manual/prioridad/fecha.
- [x] **Pestañas y grupos**: colapso con deduplicación global, organizador local por intereses verticales (con verticales personalizadas), grupos colapsables tipo acordeón, edición inline de grupos (nombre, dominios, color), paneles inferiores colapsables (*Archivar pestañas específicas*, *Nuevo grupo*) e **Importar / Exportar** al final (lista de URLs tipo OneTab/Markdown y respaldo JSON con confirmación en dos pasos).
- [x] **Sonido ambiente de enfoque (100% local)**: sintetizador Web Audio offline (`src/shared/ambient-audio.js`) con 5 paisajes combinables (*Estática*, *Lluvia*, *Mar*, *Biblioteca*, *Marrón*), volumen, campana suave al terminar y sincronización opcional con Pomodoro/Foco libre.
- [x] **Bloqueador de sitios y Tiempo**: redirección con `declarativeNetRequest` a pantalla de pausa (`src/blocked/`), `onlyDuringFocus: true` por defecto (compatible con Pomodoro y Foco libre), y seguimiento local de tiempo por grupo y dominio.
- [x] **Seguridad UX**: botón *Deshacer (Undo)* de 5s en el toast al borrar tareas, pestañas, grupos o proyectos; popup sincronizado con *Hoy* y *Foco libre*.
- [x] Script de empaquetado limpio (`scripts/package.py`) para generar el `.zip` de la tienda.

---

## 🚀 Checklist obligatorio para hacerla pública (Chrome Web Store)

Todo lo que exige Google para aprobar y publicar la extensión v1.0:

### 1. Validación final en Chrome (QA previo al empaquetado)
- [ ] **Probar instalación limpia en Chrome** (`chrome://extensions` → *Modo de desarrollador* → *Cargar descomprimida*).
- [ ] **Probar flujos núcleo**:
  - Colapsar ventana actual (`Alt+Shift+C`), archivar pestañas específicas, editar grupo e importar/exportar JSON y URLs.
  - Temporizador Pomodoro y **Foco libre** (confirmar que al dormir el Service Worker la alarma y la notificación se disparan bien).
  - Bloqueador de sitios (`x.com`, `instagram.com`) con *Solo durante Pomodoro* encendido y apagado.
  - Drag & Drop de tareas en *Hoy*, *Metas y tareas* y *Proyectos*, + botón *Deshacer* al borrar.
  - Sonido ambiente (*Lluvia*, *Mar*, *Biblioteca*, *Estática*, *Marrón*) y campana de fin de sesión.
- [ ] **Revisar consola del Service Worker y del Tablero** en `chrome://extensions` para confirmar **0 errores** en runtime.
- [ ] **Probar en pantalla chica y zoom 125%** (popup de `380px` y tablero sin scroll horizontal).

### 2. Privacidad, Políticas y Permisos (clave para pasar revisión)
- [x] **Crear Política de Privacidad (`docs/privacy.html`)**: declara explícitamente almacenamiento 100% local (`chrome.storage.local`, `chrome.storage.session` y `localStorage`), cero servidores externos, cero analítica y uso de cada permiso.
- [ ] **Activar URL pública HTTPS para la política** (activar GitHub Pages en `Settings → Pages → Branch: main / Folder: /docs` → `https://fernandofh.github.io/Organizate/privacy.html`, o alojarla en `fernandoh.com`).
- [x] **Auditoría de cumplimiento (CSP & Seguridad)**:
  - Verificado: sin `eval`, sin scripts externos, sin `console.log` con URLs del usuario, sin llamadas de red externas (`getFaviconUrl` y permiso `favicon` eliminados).
  - `manifest.json` declara únicamente los 5 permisos en uso real (`storage`, `tabs`, `alarms`, `declarativeNetRequest`, `notifications`) + `<all_urls>`.
- [x] **Justificaciones preparadas para el formulario de revisión de Google**:
  - **Propósito único (*Single Purpose*)**: *"Espacio local de productividad en Nueva Pestaña para enfocar la atención: gestiona pestañas en grupos, temporizador de enfoque, tareas por proyecto y bloqueo de distracciones."*
  - `storage`: guardar grupos de pestañas, proyectos, tareas, metas, favoritos, ajustes de sonido y métricas locales.
  - `tabs`: leer y cerrar pestañas al colapsarlas/archivarlas, restaurar grupos y medir tiempo local en la pestaña activa.
  - `alarms`: ejecutar el temporizador Pomodoro / Foco libre y el guardado periódico de tiempo sin procesos permanentes.
  - `declarativeNetRequest`: redirigir dominios bloqueados configurados por el usuario hacia la pantalla local de pausa (`src/blocked/blocked.html`).
  - `notifications`: avisar al finalizar un bloque de enfoque, foco libre o descanso.
  - `host_permissions` (`<all_urls>`): requerido por `declarativeNetRequest` para redirigir cualquier dominio que el usuario agregue a su lista de bloqueo hacia `src/blocked/blocked.html`.
  - *(Plan B si Google pide acotar `<all_urls>`)*: migrar a `optional_host_permissions` solicitando acceso al encender el bloqueador, o usar acción `block` si no se otorga redirección.

### 3. Assets y Ficha de la Chrome Web Store
- [ ] **Ícono de tienda**: `128×128` PNG (ya existe en `assets/icons/icon-128.png`; verificar que se vea nítido sobre fondo claro y oscuro).
- [ ] **Capturas de pantalla obligatorias** (mínimo 1, ideal 5 en **`1280×800` PNG o JPEG, sin transparencia / 24-bit**):
  1. Vista *Hoy* (Pomodoro / Foco libre + Sonido ambiente + Tareas con Drag & Drop + Favoritos).
  2. Vista *Proyectos* (barra lateral con proyectos + tareas con prioridad y deadline).
  3. Vista *Pestañas y grupos* (grupos colapsables organizados + importar/exportar).
  4. Vista *Tiempo* (métricas por grupo + configuración Pomodoro y Foco libre).
  5. Popup rápido + pantalla minimalista de *Sitio en pausa* (modo claro y/o oscuro).
- [ ] **Small Promo Tile** (recomendado para aparecer destacada): **`440×280` PNG** sin transparencia.
- [ ] **Marquee Promo Tile** (opcional): `1400×560` PNG.
- [ ] **Textos de la ficha**:
  - **Nombre**: `Organizate` (o `Organizate — Enfoque, Pestañas y Tareas`).
  - **Resumen corto** (máx. 132 caracteres, coincide con `manifest.json` `"description"`).
  - **Descripción detallada**: clara, con beneficios concretos (100% local y privado, sin cuentas, sin suscripciones).
  - **Categoría**: *Productividad* (*Workflow & Planning*).
  - **Idioma principal**: Español.
- [ ] **Datos del desarrollador**:
  - Correo electrónico de soporte verificado.
  - URL de soporte / repositorio / landing (y URL pública de la Política de Privacidad).

### 4. Empaquetado limpio (.zip)
- [x] Actualizar `Changelog.md` y confirmar versión `1.0.0` en `manifest.json`.
- [x] Generar el paquete limpio de producción:
  ```bash
  python3 scripts/package.py
  ```
- [x] Verificar el contenido del `.zip` en `dist/organizate-v1.0.0.zip`:
  - Incluye únicamente `manifest.json`, `assets/icons/*.png` y `src/`.
  - Excluye `.git`, `docs/`, `TASK.md`, `DESIGN.md`, `README.md`, `scripts/`, `.DS_Store` y `.svg`.
- [ ] Probar instalando el `.zip` descomprimido en un perfil limpio de Chrome para confirmar que no falta ningún archivo.

### 5. Registro y Publicación en Chrome Web Store Developer Dashboard
- [ ] **Crear cuenta de desarrollador** en `https://chrome.google.com/webstore/devconsole` (pago único de **USD $5** + verificación en 2 pasos en la cuenta de Google).
- [ ] **Verificar correo de contacto** en la pestaña *Cuenta* del Developer Dashboard.
- [ ] **Subir `dist/organizate-v1.0.0.zip`** como nuevo elemento.
- [ ] **Completar la pestaña *Prácticas de privacidad***:
  - Indicar propósito único, justificar cada permiso (copiar bloque de la sección 2), pegar la URL de la Política de Privacidad y marcar las certificaciones de que no se recopilan ni venden datos.
- [ ] **Primer despliegue recomendado (*No listado / Unlisted*)**: publicar primero como *No listado* y probar instalación real desde la tienda en 2–3 navegadores antes de pasar a *Público*.
- [ ] **Enviar a revisión pública**: suele demorar entre **24 horas y 5 días hábiles** (las extensiones con `<all_urls>` y `newtab` override suelen pasar revisión manual).

---

## Backlog opcional (Post-lanzamiento v1.1+)

Mejoras que **NO bloquean** la publicación v1.0, pero aportan valor después de lanzar:

- [ ] **Suite de tests unitarios liviana** (`node:test`, cero dependencias) para `src/shared/utils.js` (URLs, timers `HH:MM:SS`, deadlines, parser OneTab/Markdown) y lógica de deduplicación.
- [ ] **Pruebas end-to-end (Playwright con Chromium)** sobre los flujos críticos.
- [ ] **GitHub Actions (CI)** para validar `manifest.json`, `node --check`, tests y generar el `.zip` al etiquetar `v*.*.*`.
- [ ] **Internacionalización (`_locales/`)**: soporte Español + Inglés (`es` / `en`) para ampliar alcance en la tienda.
- [ ] **Onboarding ligero en primera instalación**: breve bienvenida explicando el override de Nueva Pestaña y atajos (`Alt+Shift+C`, `Alt+Shift+P`).
- [ ] **Sincronización opcional (`chrome.storage.sync`)**: evaluar sincronizar favoritos, bloqueados y proyectos ligeros entre equipos.
- [ ] **Estadísticas exportables y notas rápidas por grupo** según uso real tras el lanzamiento.
