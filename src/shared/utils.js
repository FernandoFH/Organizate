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
