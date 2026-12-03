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
  folder: `<svg class="icon" ${BASE}><path d="M3.5 6a1.5 1.5 0 0 1 1.5-1.5h3.25l1.5 1.75H15A1.5 1.5 0 0 1 16.5 7.75v6.75A1.5 1.5 0 0 1 15 16H5a1.5 1.5 0 0 1-1.5-1.5V6z"/></svg>`,
  search: `<svg class="icon" ${BASE}><circle cx="9" cy="9" r="5.25"/><path d="M13 13l3.25 3.25"/></svg>`,
  close: `<svg class="icon icon-sm" ${BASE}><path d="M5.5 5.5l9 9M14.5 5.5l-9 9"/></svg>`,
  chevron: `<svg class="icon icon-sm" ${BASE}><path d="M5.5 8l4.5 4.5L14.5 8"/></svg>`,
};

export function icon(name) {
  return ICONS[name] || "";
}
