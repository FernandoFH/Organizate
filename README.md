# Organizate

Extensión minimalista de Chrome (Manifest V3) diseñada para ayudarte a **enfocarte, despejar el navegador y cumplir tus metas diarias**.

## Funcionalidades

- **Vista Hoy con enfoque y relojes mundiales**: 4 relojes en orden cronológico (Ciudad de México, Nueva York, Buenos Aires y Sydney) con indicador día/noche y desfase de día, tareas con Drag & Drop (*Pendientes / Cumplidas*) y favoritos rápidos.
- **Pomodoro + Foco libre**: bloques editables inline (Pomodoro tradicional o sesiones continuas de 1h a 12h), respaldados por `chrome.alarms`, badge en el ícono de Chrome y notificaciones.
- **Sonido ambiente 100% offline**: sintetizador Web Audio con `AudioWorklet` (Estática, Lluvia, Mar, Biblioteca, Marrón), capas combinables, campana al terminar y sincronización opcional con Pomodoro.
- **Pestañas, grupos y organizador por verticales**: colapsa pestañas en un clic con deduplicación global, organiza URLs localmente por intereses verticales (con verticales personalizadas), archiva pestañas específicas e importa/exporta en formato OneTab, Markdown o JSON.
- **Proyectos, metas y tareas**: proyectos en barra lateral con barra de progreso, prioridad cíclica, fechas límite (*deadlines*), ordenamiento y botón *Deshacer (Undo)* al borrar.
- **Tiempo y bloqueador de distracciones**: métricas locales por grupo y dominio (hoy y 7 días), bloqueo de sitios con `declarativeNetRequest` (siempre o solo al enfocar) y pantalla serena de pausa.
- **Modo claro/oscuro y privacidad total**: tema automático o manual, badges de marca 100% locales sin llamadas externas y [política de privacidad](./docs/privacy.html).

## Arquitectura del proyecto

```text
Organizate/
├── manifest.json                 # Configuración Chrome Extension Manifest V3
├── README.md                     # Documentación principal
├── TASK.md                       # Checklist completo para llevar la extensión a producción
├── DESIGN.md                     # Sistema de diseño minimalista
├── Changelog.md                  # Historial de cambios
├── docs/
│   └── privacy.html              # Política de privacidad (lista para GitHub Pages)
├── assets/
│   └── icons/                    # Íconos vectoriales y PNG (16, 32, 48, 128px)
├── scripts/
│   ├── generate-icons.py         # Generador de PNGs anti-aliased desde geometría base
│   └── package.py                # Empaquetado .zip limpio para Chrome Web Store
└── src/
    ├── background/
    │   └── service-worker.js     # Pomodoro (alarms), bloqueador (DNR), colapso de pestañas y tracking
    ├── shared/
    │   ├── tokens.css            # Tokens de color, tipografía y espaciado (light/dark)
    │   ├── components.css        # Primitivas de UI reutilizables
    │   ├── theme-init.js         # Bootstrap de tema sin parpadeo (FOUC)
    │   ├── icons.js              # Iconografía SVG uniforme
    │   ├── storage.js            # Capa de persistencia (chrome.storage.local + fallback)
    │   ├── tab-organizer.js      # Canonicalización, deduplicación y clasificador vertical local
    │   ├── ambient-audio.js      # Motor de sonido ambiente Web Audio (offline)
    │   ├── ambient-noise-worklet.js # Procesador AudioWorklet de ruido estéreo continuo
    │   └── utils.js              # Utilidades de fechas, dominios, badges y formato
    ├── popup/                    # Popup rápido en la barra de Chrome (380px)
    ├── dashboard/                # Tablero completo y Nueva Pestaña de enfoque
    └── blocked/                  # Pantalla de pausa para sitios bloqueados
```

## Cómo probar en local (Chrome)

1. Abre `chrome://extensions` en Google Chrome.
2. Activa el **Modo de desarrollador** (esquina superior derecha).
3. Haz clic en **Cargar descomprimida** (*Load unpacked*).
4. Selecciona la carpeta raíz de este repositorio (`Organizate`).
5. Abre una nueva pestaña para ver el tablero o haz clic en el ícono de **Organizate** en la barra de herramientas.

### Atajos de teclado incluidos

- `Alt + Shift + C`: Colapsar pestañas abiertas de la ventana actual.
- `Alt + Shift + P`: Iniciar o pausar el temporizador Pomodoro.
- `Alt + Shift + O`: Abrir el tablero de Organizate.

## Empaquetar para Chrome Web Store

```bash
python3 scripts/package.py
```

Genera un paquete limpio en `dist/` listo para subir a Chrome Web Store Developer Dashboard. Consulta [TASK.md](./TASK.md) para el checklist completo de lanzamiento a producción.

## Referencias e inspiración

- [OneTab](https://www.one-tab.com/) — [Chrome Web Store](https://chromewebstore.google.com/detail/onetab/chphlpgkkbolifaimnlloiipkdnihall)
- [Momentum](https://momentumdash.com/) — [Chrome Web Store](https://chromewebstore.google.com/detail/laookkfknpbbblfpciffpaejjkokdgca)
- [Gibbon Tabs](https://github.com/macadev/Gibbon-Tabs) — [Chrome Web Store](https://chromewebstore.google.com/detail/gibbon-tabs/bmkakdcikgcicahfkmcehpbhidhccfld)
