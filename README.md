# Organizate

Extensión minimalista de Chrome (Manifest V3) diseñada para ayudarte a **enfocarte, despejar el navegador y cumplir tus metas diarias**.

## Funcionalidades

- **Colapsar pestañas en un clic**: guarda todas tus pestañas abiertas (sin tocar pestañas fijadas) y ordénalas automáticamente en grupos según tus intereses.
- **Grupos de interés**: crea categorías personalizadas con reglas de dominio automático, busca entre tus pestañas guardadas, muévelas entre grupos y restaura grupos completos cuando los necesites.
- **Tablero de tiempo por grupo**: registra automáticamente el tiempo invertido por dominio y por grupo de interés (hoy y últimos 7 días), almacenado 100% en tu equipo.
- **Temporizador Pomodoro integrado**: ciclos de enfoque, pausa corta y pausa larga respaldados por `chrome.alarms`, con indicador en el ícono de la barra y notificaciones.
- **Metas y lista de tareas**: define tu prioridad principal del día, crea metas medibles con seguimiento de progreso y gestiona tus tareas pendientes.
- **Bloqueador de sitios de distracción**: bloquea dominios específicos siempre o únicamente durante tus bloques Pomodoro, redirigiendo a una pantalla serena que recuerda tu meta del día.
- **Favoritos rápidos**: guarda tus sitios esenciales desde el popup o el tablero para acceder a ellos al instante.

## Arquitectura del proyecto

```text
Organizate/
├── manifest.json                 # Configuración Chrome Extension Manifest V3
├── README.md                     # Documentación principal
├── TASK.md                       # Checklist completo para llevar la extensión a producción
├── DESIGN.md                     # Sistema de diseño minimalista
├── Changelog.md                  # Historial de cambios
├── assets/
│   └── icons/                    # Íconos vectoriales y PNG (16, 32, 48, 128px)
├── scripts/
│   ├── generate-icons.py         # Generador de PNGs anti-aliased desde geometría base
│   └── package.py                # Empaquetado .zip limpio para Chrome Web Store
└── src/
    ├── background/
    │   └── service-worker.js     # Pomodoro (alarms), bloqueador (DNR), colapso de pestañas y tracking
    ├── shared/
    │   ├── tokens.css            # Tokens de color, tipografía y espaciado
    │   ├── components.css        # Primitivas de UI reutilizables
    │   ├── icons.js              # Iconografía SVG uniforme
    │   ├── storage.js            # Capa de persistencia (chrome.storage.local + fallback)
    │   └── utils.js              # Utilidades de fechas, dominios y formato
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
