# DESIGN — Sistema Visual de Organizate

Especificación del sistema de diseño de **Organizate**, construida bajo principios de **minimalismo utilitario cálido** (referencias: herramientas editoriales y de producto de alta precisión como Linear, Notion y Raycast).

## 1. Escena y Principio Rector

> *"Una persona abre su navegador a las 9:30 AM con luz natural para despejar el ruido de decenas de pestañas, elegir una sola prioridad del día e iniciar un bloque de 25 minutos de trabajo profundo sin distracciones."*

La interfaz existe para **servir a la atención y desaparecer durante la tarea**. Ningún elemento decorativo compite con las metas del usuario.

## 2. Estrategia de Color (Monocromo Cálido + Pasteles Semánticos)

Estrategia **Restrained**: neutrales ligeramente cálidos como lienzo y un único color de acción principal (carbón), reservando los tonos pastel desaturados exclusivamente para semántica (categorías de grupos, estado de enfoque y alertas).

| Token | Valor | Uso |
|---|---|---|
| `--bg-canvas` | `#F7F6F3` | Fondo principal (hueso cálido, sin brillo agresivo) |
| `--bg-surface` | `#FFFFFF` | Paneles, tarjetas planas e inputs |
| `--bg-subtle` | `#F1EFE9` | Barra lateral y contenedores secundarios |
| `--border-subtle` | `#EAE8E2` | Divisores y bordes de `1px` |
| `--ink-primary` | `#191918` | Texto principal y botón CTA primario |
| `--ink-secondary` | `#686661` | Metadatos, subtítulos y navegación inactiva |
| `--ink-tertiary` | `#96948E` | Etiquetas de sección y placeholders |
| `--sage-bg` / `--sage-ink` | `#EBF2EA` / `#2C5B31` | Estado activo, enfoque y completado |
| `--clay-bg` / `--clay-ink` | `#FBECEB` / `#992F2B` | Sitio bloqueado y acciones destructivas |
| `--slate-bg` / `--slate-ink` | `#E7F1FA` / `#1E5B88` | Pestañas y categoría informativa |
| `--ochre-bg` / `--ochre-ink` | `#FAF1DA` / `#885B00` | En espera / aprendizaje / pausas |
| `--lavender-bg` / `--lavender-ink` | `#F1ECF8` / `#593C8A` | Categoría de lectura e investigación |

## 3. Tipografía

Sin dependencias de fuentes externas (cumple CSP estricto de Manifest V3 y carga instantánea en cada nueva pestaña):

- **UI Sans (`--font-sans`)**: `-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", system-ui, sans-serif`
- **Editorial Serif (`--font-serif`)**: `"New York", "Iowan Old Style", Georgia, serif` — reservada únicamente para el saludo de *Hoy* y el titular de pausa en *Sitio bloqueado*. Nunca en etiquetas, botones o tablas.
- **Monospace (`--font-mono`)**: `"SF Mono", ui-monospace, "JetBrains Mono", Menlo, monospace` con `font-variant-numeric: tabular-nums` para relojes, temporizador Pomodoro, contadores, atajos `<kbd>` y dominios.

## 4. Componentes, Movimiento y Restricciones

- **Superficies planas**: bordes `1px solid var(--border-subtle)`, radios sobrios (`5px`–`10px`), sin sombras pesadas ni *glassmorphism*.
- **Sin tarjetas anidadas**: un bloque de contenido usa divisores de `1px` en lugar de cajas dentro de cajas.
- **Iconografía uniforme**: SVGs en línea (`src/shared/icons.js`) con trazo consistente de `1.75px`. **Cero emojis** en toda la interfaz.
- **Movimiento funcional**: transiciones rápidas (`140ms`–`200ms`) con `cubic-bezier(0.16, 1, 0.3, 1)` solo en `transform`, `opacity`, `background-color` y `border-color`.
