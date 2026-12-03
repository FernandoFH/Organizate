# Changelog

## 1.0.0 — Reorganización y MVP completo

- Reorganizada la estructura del proyecto a arquitectura modular Manifest V3 (`src/background`, `src/popup`, `src/dashboard`, `src/blocked`, `src/shared`, `assets/icons`).
- Implementado sistema de diseño minimalista cálido (`DESIGN.md`, `tokens.css`, `components.css`) y nuevos íconos PNG en 16, 32, 48 y 128px.
- Añadido Service Worker MV3 con motor Pomodoro (`chrome.alarms`), bloqueador dinámico (`declarativeNetRequest`), colapso/restauración de pestañas por grupos y registro local de tiempo.
- Creado tablero completo de enfoque (`src/dashboard/`) con 5 vistas: Hoy, Pestañas y grupos, Metas y tareas, Tiempo y Bloqueador/Favoritos.
- Añadido popup rápido de productividad (`src/popup/`) y página serena de sitio bloqueado (`src/blocked/`).
- Añadido `TASK.md` con el roadmap completo hacia producción en Chrome Web Store y script de empaquetado `scripts/package.py`.

## 0.1.0 — 21-May-2024

- Repositorio inicial, recursos base y definición de objetivos en `README.md`.
