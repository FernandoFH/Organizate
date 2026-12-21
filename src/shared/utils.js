/**
 * Shared utility helpers for Organizate.
 */

export function uid(prefix = "id") {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function getTodayKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getLastNDaysKeys(days = 7) {
  const keys = [];
  const now = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const dt = new Date(now);
    dt.setDate(now.getDate() - i);
    keys.push(getTodayKey(dt));
  }
  return keys;
}

export function formatTimer(totalSeconds) {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hours > 0) {
    return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function formatDuration(totalSeconds) {
  const safe = Math.max(0, Math.floor(totalSeconds));
  if (safe < 60) return `${safe}s`;
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  if (hours === 0) return `${minutes}m`;
  return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
}

export function normalizeUrl(raw) {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export function extractDomain(rawUrl) {
  if (!rawUrl) return "";
  try {
    const url = new URL(normalizeUrl(rawUrl));
    return url.hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return String(rawUrl)
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/^www\./, "")
      .split("/")[0]
      .split("?")[0];
  }
}

export function isTrackableUrl(url) {
  if (!url) return false;
  return /^https?:\/\//i.test(url);
}

export function formatFriendlyDate(date = new Date()) {
  const formatted = new Intl.DateTimeFormat("es-ES", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(date);
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

export function getGreeting(date = new Date()) {
  const hour = date.getHours();
  if (hour < 12) return "Buenos días";
  if (hour < 19) return "Buenas tardes";
  return "Buenas noches";
}

export function getFaviconUrl(pageUrl) {
  try {
    if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.id) {
      const url = new URL(chrome.runtime.getURL("/_favicon/"));
      url.searchParams.set("pageUrl", pageUrl);
      url.searchParams.set("size", "32");
      return url.toString();
    }
  } catch {
    // Fallback below
  }
  const domain = extractDomain(pageUrl);
  return domain ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=32` : "";
}

export function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function getDomainInitial(urlOrDomain) {
  const domain = extractDomain(urlOrDomain);
  return (domain[0] || "W").toUpperCase();
}

// Curated brand accent palette (exact & parent domain lookup, O(1), zero external requests)
const SITE_BRANDS = new Map([
  // Video & Audio
  ["youtube.com", { letter: "Y", accent: "#e11d2a" }],
  ["youtu.be", { letter: "Y", accent: "#e11d2a" }],
  ["music.youtube.com", { letter: "Y", accent: "#e11d2a" }],
  ["netflix.com", { letter: "N", accent: "#e50914" }],
  ["spotify.com", { letter: "S", accent: "#1db954" }],
  ["twitch.tv", { letter: "T", accent: "#9146ff" }],
  ["vimeo.com", { letter: "V", accent: "#0ea5e9" }],
  ["soundcloud.com", { letter: "S", accent: "#f97316" }],
  ["disneyplus.com", { letter: "D", accent: "#1d4ed8" }],
  ["primevideo.com", { letter: "P", accent: "#0284c7" }],
  ["max.com", { letter: "M", accent: "#2563eb" }],
  ["crunchyroll.com", { letter: "C", accent: "#f97316" }],

  // AI & LLMs
  ["chatgpt.com", { letter: "C", accent: "#10a37f" }],
  ["openai.com", { letter: "O", accent: "#10a37f" }],
  ["claude.ai", { letter: "C", accent: "#d97757" }],
  ["anthropic.com", { letter: "A", accent: "#d97757" }],
  ["gemini.google.com", { letter: "G", accent: "#6366f1" }],
  ["aistudio.google.com", { letter: "A", accent: "#2563eb" }],
  ["notebooklm.google.com", { letter: "N", accent: "#4f46e5" }],
  ["perplexity.ai", { letter: "P", accent: "#14b8a6" }],
  ["huggingface.co", { letter: "H", accent: "#d99b00" }],
  ["cursor.com", { letter: "C", accent: "#6366f1" }],
  ["mistral.ai", { letter: "M", accent: "#f97316" }],
  ["groq.com", { letter: "G", accent: "#f97316" }],
  ["deepseek.com", { letter: "D", accent: "#3b82f6" }],
  ["midjourney.com", { letter: "M", accent: "#6366f1" }],
  ["elevenlabs.io", { letter: "E", accent: "var(--ink-primary)" }],
  ["lovable.dev", { letter: "L", accent: "#ec4899" }],
  ["v0.dev", { letter: "V", accent: "var(--ink-primary)" }],
  ["bolt.new", { letter: "B", accent: "#2563eb" }],
  ["replit.com", { letter: "R", accent: "#f97316" }],
  ["kaggle.com", { letter: "K", accent: "#0ea5e9" }],
  ["arxiv.org", { letter: "A", accent: "#b91c1c" }],

  // Dev & Cloud
  ["github.com", { letter: "G", accent: "var(--ink-primary)" }],
  ["gitlab.com", { letter: "G", accent: "#fc6d26" }],
  ["bitbucket.org", { letter: "B", accent: "#2563eb" }],
  ["stackoverflow.com", { letter: "S", accent: "#f48024" }],
  ["npmjs.com", { letter: "N", accent: "#cb3837" }],
  ["pypi.org", { letter: "P", accent: "#3776ab" }],
  ["vercel.com", { letter: "V", accent: "var(--ink-primary)" }],
  ["netlify.com", { letter: "N", accent: "#00ad9f" }],
  ["cloudflare.com", { letter: "C", accent: "#f38020" }],
  ["supabase.com", { letter: "S", accent: "#16a34a" }],
  ["firebase.google.com", { letter: "F", accent: "#ea580c" }],
  ["aws.amazon.com", { letter: "A", accent: "#e07b00" }],
  ["cloud.google.com", { letter: "G", accent: "#2563eb" }],
  ["azure.microsoft.com", { letter: "A", accent: "#0078d4" }],
  ["docker.com", { letter: "D", accent: "#0db7ed" }],
  ["kubernetes.io", { letter: "K", accent: "#326ce5" }],
  ["developer.mozilla.org", { letter: "M", accent: "#2563eb" }],
  ["developer.chrome.com", { letter: "C", accent: "#2563eb" }],
  ["react.dev", { letter: "R", accent: "#0ea5e9" }],
  ["nextjs.org", { letter: "N", accent: "var(--ink-primary)" }],
  ["vuejs.org", { letter: "V", accent: "#16a34a" }],
  ["tailwindcss.com", { letter: "T", accent: "#06b6d4" }],
  ["typescriptlang.org", { letter: "T", accent: "#2563eb" }],
  ["nodejs.org", { letter: "N", accent: "#16a34a" }],
  ["python.org", { letter: "P", accent: "#3776ab" }],
  ["rust-lang.org", { letter: "R", accent: "#c2410c" }],
  ["go.dev", { letter: "G", accent: "#00add8" }],
  ["stripe.com", { letter: "S", accent: "#635bff" }],
  ["postman.com", { letter: "P", accent: "#ff6c37" }],
  ["news.ycombinator.com", { letter: "Y", accent: "#ff6600" }],
  ["dev.to", { letter: "D", accent: "var(--ink-primary)" }],
  ["mongodb.com", { letter: "M", accent: "#16a34a" }],
  ["digitalocean.com", { letter: "D", accent: "#0080ff" }],
  ["railway.app", { letter: "R", accent: "#8b5cf6" }],

  // Design
  ["figma.com", { letter: "F", accent: "#a259ff" }],
  ["dribbble.com", { letter: "D", accent: "#ea4c89" }],
  ["behance.net", { letter: "B", accent: "#1769ff" }],
  ["canva.com", { letter: "C", accent: "#00a8b5" }],
  ["framer.com", { letter: "F", accent: "#0099ff" }],
  ["webflow.com", { letter: "W", accent: "#2563eb" }],
  ["adobe.com", { letter: "A", accent: "#e11d2a" }],
  ["pinterest.com", { letter: "P", accent: "#e60023" }],
  ["unsplash.com", { letter: "U", accent: "var(--ink-primary)" }],
  ["pexels.com", { letter: "P", accent: "#05a081" }],

  // Google Workspace & Productivity
  ["mail.google.com", { letter: "G", accent: "#dc2626" }],
  ["docs.google.com", { letter: "D", accent: "#2563eb" }],
  ["sheets.google.com", { letter: "S", accent: "#16a34a" }],
  ["slides.google.com", { letter: "S", accent: "#d97706" }],
  ["drive.google.com", { letter: "D", accent: "#16a34a" }],
  ["calendar.google.com", { letter: "C", accent: "#2563eb" }],
  ["meet.google.com", { letter: "M", accent: "#16a34a" }],
  ["maps.google.com", { letter: "M", accent: "#16a34a" }],
  ["google.com", { letter: "G", accent: "#2563eb" }],
  ["notion.so", { letter: "N", accent: "var(--ink-primary)" }],
  ["notion.site", { letter: "N", accent: "var(--ink-primary)" }],
  ["linear.app", { letter: "L", accent: "#5e6ad2" }],
  ["slack.com", { letter: "S", accent: "#9b2c8b" }],
  ["trello.com", { letter: "T", accent: "#0284c7" }],
  ["atlassian.net", { letter: "A", accent: "#0052cc" }],
  ["asana.com", { letter: "A", accent: "#f06a6a" }],
  ["clickup.com", { letter: "C", accent: "#7b68ee" }],
  ["monday.com", { letter: "M", accent: "#e11d48" }],
  ["airtable.com", { letter: "A", accent: "#0ea5e9" }],
  ["miro.com", { letter: "M", accent: "#d99b00" }],
  ["loom.com", { letter: "L", accent: "#625df5" }],
  ["zoom.us", { letter: "Z", accent: "#2d8cff" }],
  ["obsidian.md", { letter: "O", accent: "#7c3aed" }],
  ["dropbox.com", { letter: "D", accent: "#0061ff" }],

  // Social & Community
  ["x.com", { letter: "X", accent: "var(--ink-primary)" }],
  ["twitter.com", { letter: "X", accent: "var(--ink-primary)" }],
  ["linkedin.com", { letter: "L", accent: "#0a66c2" }],
  ["reddit.com", { letter: "R", accent: "#ff4500" }],
  ["instagram.com", { letter: "I", accent: "#d62976" }],
  ["facebook.com", { letter: "F", accent: "#1877f2" }],
  ["threads.net", { letter: "T", accent: "var(--ink-primary)" }],
  ["bsky.app", { letter: "B", accent: "#0284c7" }],
  ["discord.com", { letter: "D", accent: "#5865f2" }],
  ["whatsapp.com", { letter: "W", accent: "#16a34a" }],
  ["telegram.org", { letter: "T", accent: "#0ea5e9" }],
  ["t.me", { letter: "T", accent: "#0ea5e9" }],
  ["tiktok.com", { letter: "T", accent: "#e11d48" }],

  // Reading, Learning & Business
  ["medium.com", { letter: "M", accent: "var(--ink-primary)" }],
  ["substack.com", { letter: "S", accent: "#ff6719" }],
  ["wikipedia.org", { letter: "W", accent: "#64748b" }],
  ["producthunt.com", { letter: "P", accent: "#da552f" }],
  ["platzi.com", { letter: "P", accent: "#16a34a" }],
  ["udemy.com", { letter: "U", accent: "#a435f0" }],
  ["coursera.org", { letter: "C", accent: "#0056d2" }],
  ["duolingo.com", { letter: "D", accent: "#22c55e" }],
  ["shopify.com", { letter: "S", accent: "#16a34a" }],
  ["hubspot.com", { letter: "H", accent: "#ff7a59" }],

  // Finance, Shopping & Travel
  ["mercadolibre.com", { letter: "M", accent: "#d99b00" }],
  ["mercadolibre.com.ar", { letter: "M", accent: "#d99b00" }],
  ["mercadolibre.com.mx", { letter: "M", accent: "#d99b00" }],
  ["mercadolibre.cl", { letter: "M", accent: "#d99b00" }],
  ["mercadolibre.com.co", { letter: "M", accent: "#d99b00" }],
  ["mercadopago.com", { letter: "M", accent: "#009ee3" }],
  ["mercadopago.com.ar", { letter: "M", accent: "#009ee3" }],
  ["amazon.com", { letter: "A", accent: "#e07b00" }],
  ["amazon.es", { letter: "A", accent: "#e07b00" }],
  ["paypal.com", { letter: "P", accent: "#00457c" }],
  ["wise.com", { letter: "W", accent: "#16a34a" }],
  ["binance.com", { letter: "B", accent: "#d99b00" }],
  ["tradingview.com", { letter: "T", accent: "#2962ff" }],
  ["airbnb.com", { letter: "A", accent: "#ff385c" }],
  ["booking.com", { letter: "B", accent: "#0057b8" }],
]);

const FALLBACK_ACCENTS = [
  "#2563eb", // cobalt
  "#16a34a", // emerald
  "#d97706", // amber
  "#7c3aed", // violet
  "#dc2626", // crimson
  "#0891b2", // teal
  "#db2777", // rose
  "#4f46e5", // indigo
];

/**
 * Returns { letter, accent } for a site badge with O(1) curated brand lookup
 * and a deterministic warm editorial color fallback for unknown domains.
 */
export function getSiteBadge(urlOrDomain) {
  const domain = extractDomain(urlOrDomain);
  if (!domain) return { letter: "W", accent: "" };

  // Exact domain or subdomain match (e.g. docs.google.com, music.youtube.com)
  const exact = SITE_BRANDS.get(domain);
  if (exact) return exact;

  // Walk parent suffixes (e.g. es.wikipedia.org -> wikipedia.org)
  let dot = domain.indexOf(".");
  while (dot !== -1) {
    const parent = domain.slice(dot + 1);
    const matched = SITE_BRANDS.get(parent);
    if (matched) return matched;
    dot = domain.indexOf(".", dot + 1);
  }

  // Deterministic hash fallback so every unknown domain keeps a consistent color
  let hash = 2166136261;
  for (let i = 0; i < domain.length; i++) {
    hash ^= domain.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const accent = FALLBACK_ACCENTS[(hash >>> 0) % FALLBACK_ACCENTS.length];
  return { letter: (domain[0] || "W").toUpperCase(), accent };
}

export function formatDueDate(dateStr) {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const todayStr = getTodayKey();
  if (dateStr === todayStr) return { label: "Hoy", status: "today" };

  const [y, m, d] = dateStr.split("-").map(Number);
  const due = new Date(y, m - 1, d);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.round((due - today) / 86400000);

  if (diffDays === 1) return { label: "Mañana", status: "soon" };
  if (diffDays === -1) return { label: "Ayer", status: "overdue" };

  const short = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short" }).format(due);
  if (diffDays < 0) return { label: `Vencida · ${short}`, status: "overdue" };
  if (diffDays <= 3) return { label: short, status: "soon" };
  return { label: short, status: "upcoming" };
}

/**
 * Parse a multiline list of URLs supporting:
 * - Raw URLs (https://example.com or example.com/path)
 * - OneTab format: https://example.com | Page Title
 * - Markdown links: [Page Title](https://example.com)
 */
export function parseUrlList(rawText) {
  const lines = String(rawText || "").split(/\r?\n/);
  const items = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#") || line.startsWith("//")) continue;

    // Markdown link: [Title](https://...)
    const mdMatch = line.match(/^[-*•]?\s*\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/i);
    if (mdMatch) {
      const title = mdMatch[1].trim();
      const url = mdMatch[2].trim();
      items.push({ url, title: title || extractDomain(url) || url });
      continue;
    }

    // OneTab style: https://url | Title
    const pipeIdx = line.indexOf("|");
    if (pipeIdx > 0) {
      const left = line.slice(0, pipeIdx).trim();
      const right = line.slice(pipeIdx + 1).trim();
      const candidate = normalizeUrl(left);
      if (isValidWebUrl(candidate)) {
        items.push({ url: candidate, title: right || extractDomain(candidate) || candidate });
        continue;
      }
    }

    // Extract first URL or domain token on the line
    const cleaned = line.replace(/^[-*•\d.)\s]+/, "").trim();
    const firstToken = cleaned.split(/\s+/)[0];
    if (!firstToken) continue;

    const restTitle = cleaned.slice(firstToken.length).replace(/^[\s\-–—:]+/, "").trim();
    const candidate = normalizeUrl(firstToken);
    if (isValidWebUrl(candidate)) {
      items.push({ url: candidate, title: restTitle || extractDomain(candidate) || candidate });
    }
  }

  return items;
}

export function isValidWebUrl(raw) {
  try {
    const u = new URL(raw);
    return (u.protocol === "http:" || u.protocol === "https:") && u.hostname.includes(".");
  } catch {
    return false;
  }
}
