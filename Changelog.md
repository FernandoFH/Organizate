# Changelog

## 1.0.0 — Reorganización y MVP completo

- Reorganizada la estructura del proyecto a arquitectura modular Manifest V3 (`src/background`, `src/popup`, `src/dashboard`, `src/blocked`, `src/shared`, `assets/icons`).
- Implementado sistema de diseño minimalista cálido (`DESIGN.md`, `tokens.css`, `components.css`) con modo claro/oscuro automático y manual (`theme-init.js`) e íconos PNG en 16, 32, 48 y 128px.
- Añadido Service Worker MV3 con motor Pomodoro y **Foco libre** (`chrome.alarms`), bloqueador dinámico (`declarativeNetRequest`), colapso/restauración de pestañas con deduplicación global y registro local de tiempo.
- Creado tablero completo de enfoque (`src/dashboard/`) con vistas de **Hoy** (4 relojes mundiales en orden cronológico, Pomodoro/Foco libre editable, tareas con Drag & Drop, sonido ambiente y favoritos), **Pestañas y grupos** (acordeones, organizador local por intereses verticales, verticales personalizadas, paginación e importar/exportar URLs/JSON), **Proyectos** en barra lateral, **Metas y tareas**, **Tiempo** y **Bloqueador/Favoritos**.
- Añadido sintetizador de sonido ambiente 100% offline con `AudioWorklet` (`src/shared/ambient-audio.js`, `ambient-noise-worklet.js`) y badges de marca locales sin llamadas externas.
- Añadido popup rápido de productividad (`src/popup/`), página serena de sitio bloqueado (`src/blocked/`), política de privacidad lista para publicar (`docs/privacy.html`) y empaquetado limpio (`scripts/package.py`).
- Retirado permiso innecesario `favicon` de `manifest.json` para minimizar permisos en la revisión de Chrome Web Store.

## 0.1.0 — 21-May-2024

- Repositorio inicial, recursos base y definición de objetivos en `README.md`.
