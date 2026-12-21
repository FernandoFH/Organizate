/**
 * Minimalist uniform-stroke SVG icons (1.75px stroke, crisp geometry, zero emojis).
 */

const BASE = 'viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';

export const ICONS = {
  clock: `<svg class="icon" ${BASE}><circle cx="10" cy="10" r="7.5"/><path d="M10 6v4l2.75 1.75"/></svg>`,
  play: `<svg class="icon" ${BASE}><path d="M6.5 4.75L15.25 10 6.5 15.25V4.75z" fill="currentColor" stroke="none"/></svg>`,
  pause: `<svg class="icon" ${BASE}><rect x="5.5" y="4.5" width="3" height="11" rx="0.75" fill="currentColor" stroke="none"/><rect x="11.5" y="4.5" width="3" height="11" rx="0.75" fill="currentColor" stroke="none"/></svg>`,
  reset: `<svg class="icon" ${BASE}><path d="M4.25 10a5.75 5.75 0 1 0 1.4-3.75"/><path d="M4.25 4.25v2.75H7"/></svg>`,
  collapse: `<svg class="icon" ${BASE}><rect x="3" y="4" width="14" height="4" rx="1.5"/><path d="M5 11.5h10"/><path d="M7 15h6"/></svg>`,
  layers: `<svg class="icon" ${BASE}><path d="M10 3.5L3 7l7 3.5L17 7l-7-3.5z"/><path d="M3 10.5L10 14l7-3.5"/><path d="M3 14l7 3.5 7-3.5"/></svg>`,
  check: `<svg class="icon icon-sm" ${BASE}><path d="M4.5 10.5l3.5 3.5 7.5-8"/></svg>`,
  checkSquare: `<svg class="icon" ${BASE}><rect x="3.5" y="3.5" width="13" height="13" rx="2.5"/><path d="M6.75 10.25l2.25 2.25 4.5-5"/></svg>`,
  target: `<svg class="icon" ${BASE}><circle cx="10" cy="10" r="7.25"/><circle cx="10" cy="10" r="3.75"/><circle cx="10" cy="10" r="1" fill="currentColor" stroke="none"/></svg>`,
  chart: `<svg class="icon" ${BASE}><path d="M4 15.5h12"/><path d="M6.5 15.5V9.5"/><path d="M10 15.5V5.5"/><path d="M13.5 15.5V11.5"/></svg>`,
  shield: `<svg class="icon" ${BASE}><path d="M10 3L4.25 5.5v4.25c0 3.7 2.45 6.45 5.75 7.5 3.3-1.05 5.75-3.8 5.75-7.5V5.5L10 3z"/></svg>`,
  bookmark: `<svg class="icon" ${BASE}><path d="M5.5 3.75h9a1 1 0 0 1 1 1v11.5L10 13l-5.5 3.25V4.75a1 1 0 0 1 1-1z"/></svg>`,
  plus: `<svg class="icon" ${BASE}><path d="M10 4.5v11M4.5 10h11"/></svg>`,
  trash: `<svg class="icon" ${BASE}><path d="M4.5 6h11"/><path d="M8 6V4.5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1V6"/><path d="M6 6l.75 9.5a1 1 0 0 0 1 .92h4.5a1 1 0 0 0 1-.92L14 6"/></svg>`,
  external: `<svg class="icon icon-sm" ${BASE}><path d="M11.5 4.5h4v4"/><path d="M9.5 10.5l6-6"/><path d="M14.5 11.5v3a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1h3"/></svg>`,
  arrowRight: `<svg class="icon icon-sm" ${BASE}><path d="M4.5 10h11"/><path d="M11 5.5L15.5 10 11 14.5"/></svg>`,
  sun: `<svg class="icon" ${BASE}><circle cx="10" cy="10" r="3.25"/><path d="M10 3v1.5M10 15.5V17M3 10h1.5M15.5 10H17M5.05 5.05l1.06 1.06M13.89 13.89l1.06 1.06M14.95 5.05l-1.06 1.06M6.11 13.89l-1.06 1.06"/></svg>`,
  moon: `<svg class="icon" ${BASE}><path d="M15.75 11.75A6.25 6.25 0 0 1 8.25 4.25a6.25 6.25 0 1 0 7.5 7.5z"/></svg>`,
  folder: `<svg class="icon" ${BASE}><path d="M3.5 6a1.5 1.5 0 0 1 1.5-1.5h3.25l1.5 1.75H15A1.5 1.5 0 0 1 16.5 7.75v6.75A1.5 1.5 0 0 1 15 16H5a1.5 1.5 0 0 1-1.5-1.5V6z"/></svg>`,
  search: `<svg class="icon" ${BASE}><circle cx="9" cy="9" r="5.25"/><path d="M13 13l3.25 3.25"/></svg>`,
  close: `<svg class="icon icon-sm" ${BASE}><path d="M5.5 5.5l9 9M14.5 5.5l-9 9"/></svg>`,
  chevron: `<svg class="icon icon-sm" ${BASE}><path d="M5.5 8l4.5 4.5L14.5 8"/></svg>`,
  sliders: `<svg class="icon" ${BASE}><path d="M4 6h12M4 10h12M4 14h12"/><circle cx="7.5" cy="6" r="1.5" fill="var(--bg-surface)"/><circle cx="13" cy="10" r="1.5" fill="var(--bg-surface)"/><circle cx="9" cy="14" r="1.5" fill="var(--bg-surface)"/></svg>`,
  volume: `<svg class="icon" ${BASE}><path d="M4 8.25h2.75L10.5 5v10l-3.75-3.25H4a.75.75 0 0 1-.75-.75V9a.75.75 0 0 1 .75-.75z"/><path d="M13.25 7.5a3.5 3.5 0 0 1 0 5"/><path d="M15.25 5.5a6.25 6.25 0 0 1 0 9"/></svg>`,
  volumeOff: `<svg class="icon" ${BASE}><path d="M4 8.25h2.75L10.5 5v10l-3.75-3.25H4a.75.75 0 0 1-.75-.75V9a.75.75 0 0 1 .75-.75z"/><path d="M13.5 8l3.5 4M17 8l-3.5 4"/></svg>`,
  rain: `<svg class="icon" ${BASE}><path d="M5.5 11.5h9a2.75 2.75 0 0 0 .4-5.47A4 4 0 0 0 7.1 5.5a3 3 0 0 0-1.6 6z"/><path d="M7 14l-.75 2.25M10.25 14l-.75 2.25M13.5 14l-.75 2.25"/></svg>`,
  waves: `<svg class="icon" ${BASE}><path d="M3 8.25c1.5-1.25 3-1.25 4.5 0s3 1.25 4.5 0 3-1.25 5 0"/><path d="M3 12.25c1.5-1.25 3-1.25 4.5 0s3 1.25 4.5 0 3-1.25 5 0"/></svg>`,
  book: `<svg class="icon" ${BASE}><path d="M3.75 5.25A2.25 2.25 0 0 1 6 3h4v13H6a2.25 2.25 0 0 0-2.25 2.25V5.25z"/><path d="M16.25 5.25A2.25 2.25 0 0 0 14 3h-4v13h4a2.25 2.25 0 0 1 2.25 2.25V5.25z"/></svg>`,
  waveform: `<svg class="icon" ${BASE}><path d="M3.5 10v0M6.5 7v6M10 4.5v11M13.5 7v6M16.5 10v0"/></svg>`,
  transfer: `<svg class="icon" ${BASE}><path d="M6.5 4.5v11M4 7l2.5-2.5L9 7"/><path d="M13.5 15.5v-11M11 13l2.5 2.5L16 13"/></svg>`,
  download: `<svg class="icon" ${BASE}><path d="M10 4v8.5M6.75 9.5L10 12.75l3.25-3.25"/><path d="M4.25 14.5v1a1 1 0 0 0 1 1h9.5a1 1 0 0 0 1-1v-1"/></svg>`,
  upload: `<svg class="icon" ${BASE}><path d="M10 12.75V4.25M6.75 7.25L10 4l3.25 3.25"/><path d="M4.25 14.5v1a1 1 0 0 0 1 1h9.5a1 1 0 0 0 1-1v-1"/></svg>`,
  copy: `<svg class="icon icon-sm" ${BASE}><rect x="7" y="7" width="9" height="9" rx="1.5"/><path d="M13 7V5.5A1.5 1.5 0 0 0 11.5 4h-6A1.5 1.5 0 0 0 4 5.5v6A1.5 1.5 0 0 0 5.5 13H7"/></svg>`,
  calendar: `<svg class="icon icon-sm" ${BASE}><rect x="3.5" y="4.5" width="13" height="12" rx="1.75"/><path d="M3.5 8.5h13M7 3v3M13 3v3"/></svg>`,
  edit: `<svg class="icon icon-sm" ${BASE}><path d="M13.25 4.25l2.5 2.5-8.5 8.5H4.75v-2.5l8.5-8.5z"/></svg>`,
  sparkles: `<svg class="icon icon-sm" ${BASE}><path d="M10 3.25l1.35 3.4 3.4 1.35-3.4 1.35L10 12.75l-1.35-3.4-3.4-1.35 3.4-1.35L10 3.25z"/><path d="M15.25 12.5l.65 1.6 1.6.65-1.6.65-.65 1.6-.65-1.6-1.6-.65 1.6-.65.65-1.6z"/></svg>`,
  dedupe: `<svg class="icon icon-sm" ${BASE}><rect x="3.75" y="5.5" width="8.5" height="10.5" rx="1.5"/><path d="M7.5 5.5V4.5A1.5 1.5 0 0 1 9 3h5.75a1.5 1.5 0 0 1 1.5 1.5v7.5a1.5 1.5 0 0 1-1.5 1.5h-2.5"/><path d="M6.25 10.75l1.5 1.5 2.75-3"/></svg>`,
  grip: `<svg class="icon icon-sm" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><circle cx="7.5" cy="5.5" r="1.25"/><circle cx="12.5" cy="5.5" r="1.25"/><circle cx="7.5" cy="10" r="1.25"/><circle cx="12.5" cy="10" r="1.25"/><circle cx="7.5" cy="14.5" r="1.25"/><circle cx="12.5" cy="14.5" r="1.25"/></svg>`,
};

export function icon(name) {
  return ICONS[name] || "";
}
