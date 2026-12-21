import { getState, sendRuntimeMessage, subscribeState, updateState } from "../shared/storage.js";
import { icon } from "../shared/icons.js";
import { ambientAudio, SOUNDSCAPES } from "../shared/ambient-audio.js";
import {
  applyOrganizationPlan,
  buildOrganizationPlan,
  canonicalizeUrl,
  deduplicateGroups,
  findDuplicateTabs,
  parseCustomVerticalTerms,
} from "../shared/tab-organizer.js";
import {
  escapeHtml,
  extractDomain,
  formatDueDate,
  formatDuration,
  formatFriendlyDate,
  formatTimer,
  getDomainInitial,
  getGreeting,
  getLastNDaysKeys,
  getSiteBadge,
  getTodayKey,
  isValidWebUrl,
  normalizeUrl,
  parseUrlList,
  uid,
} from "../shared/utils.js";

const VIEWS = ["today", "tabs", "tasks", "time", "shield", "project"];

const PRIORITY_META = {
  high: { label: "Alta", badgeClass: "badge-clay", rank: 0, next: "low" },
  medium: { label: "Media", badgeClass: "badge-ochre", rank: 1, next: "high" },
  low: { label: "Baja", badgeClass: "badge-neutral", rank: 2, next: "medium" },
};

let currentState = null;
let activeView = "today";
let activeProjectId = null;
let todayTaskTab = "pending";
let taskFilter = "all";
let projectTaskFilter = "all";
let projectTaskSort = "manual";
let timeRange = "today";
let tabSearchQuery = "";
let toastTimer = null;
let prevPomoSnapshot = null;
let pendingImportFileData = null;
let editingGroupId = null;
let confirmReplaceTimer = null;
let awaitingReplaceConfirm = false;
let organizerOpen = false;
let organizerScope = "inbox";
let organizerGranularity = "broad";
let organizerCustomOpen = false;
let organizerDedupe = true;
let organizerDeselectedKeys = new Set();
let organizerBusy = false;
const TABS_PAGE_SIZE = 50;
const groupVisibleLimits = new Map();
let cachedDupRef = null;
let cachedDupCount = 0;
let pendingRenderState = null;
let pendingRenderRaf = null;
let tabSearchTimer = null;

const COLLAPSED_GROUPS_KEY = "organizate_collapsed_groups";

function loadCollapsedGroups() {
  try {
    const parsed = JSON.parse(localStorage.getItem(COLLAPSED_GROUPS_KEY));
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

function saveCollapsedGroups() {
  try {
    localStorage.setItem(COLLAPSED_GROUPS_KEY, JSON.stringify([...collapsedGroups]));
  } catch {
    /* ignore quota / private mode */
  }
}

let collapsedGroups = loadCollapsedGroups();

/* -------------------------------------------------------------------------- */
/*  Helpers                                                                   */
/* -------------------------------------------------------------------------- */

function renderSiteBadge(urlOrDomain, className = "fav-badge-letter") {
  const { letter, accent } = getSiteBadge(urlOrDomain);
  if (!accent) {
    return `<span class="${className}">${escapeHtml(letter)}</span>`;
  }
  return `<span class="${className} has-brand" style="--site-accent:${accent}">${escapeHtml(letter)}</span>`;
}

function isFocusMode(mode) {
  return mode === "focus" || mode === "freeFocus";
}

function getModeMinutes(p, mode = p.mode) {
  if (mode === "shortBreak") return p.shortBreakMinutes || 5;
  if (mode === "longBreak") return p.longBreakMinutes || 15;
  if (mode === "freeFocus") return p.freeFocusMinutes || 120;
  return p.focusMinutes || 25;
}

function showToast(msg, { onUndo = null, undoLabel = "Deshacer", duration = null } = {}) {
  const toast = document.getElementById("toast");
  clearTimeout(toastTimer);
  toast.innerHTML = "";

  const textSpan = document.createElement("span");
  textSpan.textContent = msg;
  toast.appendChild(textSpan);

  if (typeof onUndo === "function") {
    const undoBtn = document.createElement("button");
    undoBtn.type = "button";
    undoBtn.className = "toast-action";
    undoBtn.textContent = undoLabel;
    undoBtn.addEventListener("click", async () => {
      clearTimeout(toastTimer);
      toast.classList.remove("visible");
      await onUndo();
    });
    toast.appendChild(undoBtn);
  }

  toast.classList.add("visible");
  const ms = duration ?? (onUndo ? 5000 : 2200);
  toastTimer = setTimeout(() => toast.classList.remove("visible"), ms);
}

function collapseResultToast(res) {
  if (!res || res.collapsedCount === 0) {
    showToast("No hay pestañas web abiertas para colapsar");
    return;
  }
  if (res.savedCount === 0 && res.duplicateCount > 0) {
    showToast(`Ya estaban guardadas (${res.duplicateCount} duplicadas)`);
  } else if (res.duplicateCount > 0) {
    showToast(`${res.savedCount} guardadas · ${res.duplicateCount} duplicadas omitidas`);
  } else {
    showToast(`${res.savedCount} pestañas guardadas`);
  }
}

function mountStaticIcons() {
  document.querySelectorAll("[data-icon]").forEach((node) => {
    node.innerHTML = icon(node.dataset.icon);
  });
}

function bindThemeSwitch() {
  const segments = document.querySelectorAll(".theme-seg");
  if (!segments.length) return;

  const syncPressed = (active) => {
    segments.forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.themeChoice === active));
    });
  };

  syncPressed(window.OrgTheme ? window.OrgTheme.get() : "system");

  segments.forEach((btn) => {
    btn.addEventListener("click", () => {
      const applied = window.OrgTheme ? window.OrgTheme.set(btn.dataset.themeChoice) : btn.dataset.themeChoice;
      syncPressed(applied);
    });
  });
}

function toggleCollapsibleCard(card, forceOpen = null) {
  if (!card) return false;
  const shouldOpen = forceOpen !== null ? Boolean(forceOpen) : card.classList.contains("is-collapsed");
  card.classList.toggle("is-collapsed", !shouldOpen);
  const btn = card.querySelector(".js-collapsible-toggle");
  if (btn) btn.setAttribute("aria-expanded", String(shouldOpen));
  return shouldOpen;
}

function bindTabPicker() {
  const card = document.getElementById("card-select-tabs");
  const listEl = document.getElementById("open-tabs-list");
  const groupSelect = document.getElementById("select-tabs-group");
  const toggleBtn = document.getElementById("btn-toggle-select-tabs");
  if (!card || !listEl || !groupSelect || !toggleBtn) return;

  const renderList = (openTabs) => {
    if (!openTabs.length) {
      listEl.innerHTML = `<li class="empty-state">No hay pestañas web abiertas para guardar.</li>`;
      return;
    }
    listEl.innerHTML = openTabs
      .map(
        (t) => `
        <li class="list-row tab-pick-row">
          <input type="checkbox" class="tab-pick" data-tab-id="${t.id}" ${t.alreadySaved ? "" : "checked"} />
          ${renderSiteBadge(t.domain || t.url)}
          <div class="list-row-main">
            <span class="list-row-title">${escapeHtml(t.title)}</span>
            <span class="list-row-sub font-mono">${escapeHtml(t.domain)}${t.alreadySaved ? " · ya guardada" : ""}</span>
          </div>
        </li>
      `
      )
      .join("");
  };

  const populateGroups = () => {
    const groups = currentState?.groups || [];
    const prev = groupSelect.value;
    groupSelect.innerHTML =
      `<option value="__auto__">Auto-agrupar por dominio</option>` +
      groups.map((g) => `<option value="${escapeHtml(g.id)}">${escapeHtml(g.name)}</option>`).join("");
    if (prev === "__auto__" || groups.some((g) => g.id === prev)) {
      groupSelect.value = prev;
    }
  };

  const loadOpenTabs = async () => {
    populateGroups();
    listEl.innerHTML = `<li class="empty-state">Cargando pestañas abiertas…</li>`;
    const res = await sendRuntimeMessage({ type: "LIST_OPEN_TABS" });
    if (!res?.ok) {
      listEl.innerHTML = `<li class="empty-state">Disponible al cargar la extensión en Chrome.</li>`;
      return;
    }
    renderList(res.tabs || []);
  };

  toggleBtn.addEventListener("click", () => {
    const opened = toggleCollapsibleCard(card);
    if (opened) loadOpenTabs();
  });

  document.getElementById("btn-refresh-open-tabs")?.addEventListener("click", loadOpenTabs);

  document.getElementById("btn-select-all-tabs")?.addEventListener("click", () => {
    listEl.querySelectorAll(".tab-pick").forEach((cb) => (cb.checked = true));
  });

  document.getElementById("btn-select-none-tabs")?.addEventListener("click", () => {
    listEl.querySelectorAll(".tab-pick").forEach((cb) => (cb.checked = false));
  });

  document.getElementById("btn-save-selected-tabs")?.addEventListener("click", async () => {
    const ids = [...listEl.querySelectorAll(".tab-pick:checked")]
      .map((cb) => Number(cb.dataset.tabId))
      .filter((n) => Number.isFinite(n));
    if (!ids.length) {
      showToast("Selecciona al menos una pestaña");
      return;
    }
    const choice = groupSelect.value;
    const payload =
      choice === "__auto__"
        ? { type: "COLLAPSE_SELECTED", tabIds: ids, autoGroup: true }
        : { type: "COLLAPSE_SELECTED", tabIds: ids, targetGroupId: choice, autoGroup: false };
    const res = await sendRuntimeMessage(payload);
    toggleCollapsibleCard(card, false);
    if (res?.ok) {
      collapseResultToast(res);
      setView("tabs");
    } else {
      showToast("Disponible al cargar la extensión en Chrome");
    }
  });
}

function computeRemainingSeconds(pomodoro) {
  if (pomodoro.status === "running" && pomodoro.endTime) {
    return Math.max(0, Math.round((pomodoro.endTime - Date.now()) / 1000));
  }
  return pomodoro.remainingSeconds;
}

function setView(viewName, projectId = null) {
  const next = VIEWS.includes(viewName) ? viewName : "today";
  activeView = next;
  if (next === "project") {
    activeProjectId = projectId || activeProjectId;
  }

  VIEWS.forEach((name) => {
    const sec = document.getElementById(`view-${name}`);
    if (sec) sec.hidden = name !== next;
  });

  document.querySelectorAll(".sidebar-nav .nav-item").forEach((btn) => {
    if (btn.dataset.view === next) {
      btn.setAttribute("aria-current", "page");
    } else {
      btn.removeAttribute("aria-current");
    }
  });

  document.querySelectorAll(".project-nav-item").forEach((btn) => {
    if (next === "project" && btn.dataset.projectId === activeProjectId) {
      btn.setAttribute("aria-current", "page");
    } else {
      btn.removeAttribute("aria-current");
    }
  });

  const targetHash = next === "project" && activeProjectId ? `#project/${activeProjectId}` : `#${next}`;
  if (window.location.hash !== targetHash) {
    history.replaceState(null, "", targetHash);
  }

  if (currentState) {
    renderActiveView(currentState);
  }

  if (next === "time") {
    sendRuntimeMessage({ type: "FLUSH_TIME" }).then(() => {
      if (currentState && activeView === "time") renderTimeView(currentState);
    });
  }
}

function openProject(projectId) {
  if (!projectId) return;
  const editForm = document.getElementById("form-edit-project");
  if (editForm) editForm.hidden = true;
  setView("project", projectId);
}

function getPriorityMeta(priority) {
  return PRIORITY_META[priority] || PRIORITY_META.medium;
}

function renderTaskMetaControls(task) {
  const pMeta = getPriorityMeta(task.priority);
  const dueInfo = formatDueDate(task.dueDate);
  const dueClass = !dueInfo
    ? "is-empty"
    : !task.completed && dueInfo.status === "overdue"
    ? "is-overdue"
    : !task.completed && dueInfo.status === "today"
    ? "is-today"
    : "";
  const dueLabel = dueInfo ? dueInfo.label : "Fecha";

  return `
    <div class="task-meta-group">
      <button class="badge ${pMeta.badgeClass} priority-pill js-cycle-priority" type="button" title="Cambiar prioridad (${pMeta.label})">${pMeta.label}</button>
      <span class="due-pill-wrap" title="${task.dueDate ? `Fecha límite: ${escapeHtml(task.dueDate)}` : "Añadir fecha límite"}">
        <span class="due-pill font-mono ${dueClass}">${icon("calendar")}<span>${escapeHtml(dueLabel)}</span></span>
        <input class="due-date-overlay js-task-due-input" type="date" value="${escapeHtml(task.dueDate || "")}" aria-label="Fecha límite" />
      </span>
    </div>
  `;
}

function renderTaskRow(task, state, { showProject = false, showGoal = false, compact = false, draggable = true } = {}) {
  const project = showProject && task.projectId ? state.projects.find((p) => p.id === task.projectId) : null;
  const linkedGoal = showGoal && task.goalId ? state.goals.find((g) => g.id === task.goalId) : null;

  const subParts = [];
  if (project) {
    subParts.push(
      `<button class="task-project-tag js-jump-project" data-project-id="${escapeHtml(project.id)}" type="button"><span class="project-dot dot-${escapeHtml(project.color || "sage")}"></span><span>${escapeHtml(project.name)}</span></button>`
    );
  }
  if (linkedGoal) {
    subParts.push(`<span class="list-row-sub">Meta: ${escapeHtml(linkedGoal.title)}</span>`);
  }

  const subHtml = subParts.length ? `<div class="task-sub-line">${subParts.join("")}</div>` : "";
  const metaHtml = compact ? renderCompactTaskMeta(task) : renderTaskMetaControls(task);
  const dragAttr = draggable ? 'draggable="true"' : "";
  const handleHtml = draggable
    ? `<span class="drag-handle" aria-hidden="true" title="Arrastra para priorizar">${icon("grip")}</span>`
    : "";

  return `
    <li class="list-row" data-task-id="${escapeHtml(task.id)}" ${dragAttr}>
      ${handleHtml}
      <button class="check-btn js-toggle-task" role="checkbox" aria-checked="${task.completed}" type="button" aria-label="Completar tarea">
        ${task.completed ? icon("check") : ""}
      </button>
      <div class="list-row-main">
        <span class="list-row-title ${task.completed ? "done" : ""}">${escapeHtml(task.title)}</span>
        ${subHtml}
      </div>
      ${metaHtml}
      <button class="btn btn-icon btn-danger-ghost js-delete-task" type="button" aria-label="Eliminar tarea">${icon(compact ? "close" : "trash")}</button>
    </li>
  `;
}

function renderCompactTaskMeta(task) {
  const parts = [];
  if (task.priority === "high") {
    parts.push(`<span class="badge badge-clay">Alta</span>`);
  }
  const dueInfo = formatDueDate(task.dueDate);
  if (dueInfo) {
    const cls =
      !task.completed && dueInfo.status === "overdue"
        ? "is-overdue"
        : !task.completed && dueInfo.status === "today"
        ? "is-today"
        : "";
    parts.push(`<span class="due-pill font-mono ${cls}">${escapeHtml(dueInfo.label)}</span>`);
  }
  return parts.length ? `<div class="task-meta-group">${parts.join("")}</div>` : "";
}

const WORLD_CLOCKS = [
  {
    id: "cdmx",
    label: "Ciudad de México",
    timeZone: "America/Mexico_City",
    aliases: ["America/Mexico_City", "Mexico/General"],
  },
  {
    id: "nyc",
    label: "Nueva York",
    timeZone: "America/New_York",
    aliases: ["America/New_York", "US/Eastern"],
  },
  {
    id: "ba",
    label: "Buenos Aires",
    timeZone: "America/Argentina/Buenos_Aires",
    aliases: ["America/Argentina/Buenos_Aires", "America/Buenos_Aires"],
  },
  {
    id: "syd",
    label: "Sydney, Australia",
    timeZone: "Australia/Sydney",
    aliases: ["Australia/Sydney", "Australia/NSW"],
  },
].map((clock) => ({
  ...clock,
  partsFormatter: new Intl.DateTimeFormat("en-US", {
    timeZone: clock.timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }),
  tooltipFormatter: new Intl.DateTimeFormat("es-ES", {
    timeZone: clock.timeZone,
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZoneName: "short",
  }),
}));

const CLOCK_SUN_SVG = icon("sun");
const CLOCK_MOON_SVG = icon("moon");
let lastClockMinuteKey = "";

function updateLiveClock(force = false) {
  const now = new Date();
  const minuteKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}-${now.getHours()}-${now.getMinutes()}`;
  if (!force && minuteKey === lastClockMinuteKey) return;
  lastClockMinuteKey = minuteKey;

  const dateEl = document.getElementById("today-date");
  const greetEl = document.getElementById("today-greeting");

  if (dateEl) dateEl.textContent = formatFriendlyDate(now);
  if (greetEl) greetEl.textContent = getGreeting(now);

  const clocksWrap = document.getElementById("world-clocks");
  if (!clocksWrap) return;

  const localTz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  const localMid = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());

  for (const clock of WORLD_CLOCKS) {
    const cell = clocksWrap.querySelector(`[data-clock-id="${clock.id}"]`);
    if (!cell) continue;

    const parts = {};
    for (const part of clock.partsFormatter.formatToParts(now)) {
      if (part.type !== "literal") parts[part.type] = part.value;
    }

    const hh = parts.hour === "24" ? "00" : parts.hour || "00";
    const mm = parts.minute || "00";
    const hourNum = Number(hh);
    const isDay = hourNum >= 6 && hourNum < 19;
    const isLocal = clock.aliases.includes(localTz);

    const targetMid = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day));
    const diffDays = Math.round((targetMid - localMid) / 86400000);

    cell.classList.toggle("is-local", isLocal);

    const timeEl = cell.querySelector("[data-clock-time]");
    if (timeEl) {
      timeEl.textContent = `${hh}:${mm}`;
      timeEl.setAttribute("datetime", `${parts.year}-${parts.month}-${parts.day}T${hh}:${mm}`);
    }

    const shiftEl = cell.querySelector("[data-clock-shift]");
    if (shiftEl) {
      if (diffDays !== 0) {
        shiftEl.textContent = diffDays > 0 ? `+${diffDays}d` : `${diffDays}d`;
        shiftEl.hidden = false;
      } else {
        shiftEl.hidden = true;
      }
    }

    const periodEl = cell.querySelector("[data-clock-period]");
    if (periodEl) {
      const nextPeriod = isDay ? "day" : "night";
      if (periodEl.dataset.period !== nextPeriod) {
        periodEl.dataset.period = nextPeriod;
        periodEl.innerHTML = isDay ? CLOCK_SUN_SVG : CLOCK_MOON_SVG;
      }
      periodEl.classList.toggle("is-day", isDay);
    }

    const dateDesc = clock.tooltipFormatter.format(now);
    const dateCap = dateDesc.charAt(0).toUpperCase() + dateDesc.slice(1);
    cell.title = isLocal ? `${clock.label} (Hora local) · ${dateCap}` : `${clock.label} · ${dateCap}`;
  }
}

/* -------------------------------------------------------------------------- */
/*  Renderers                                                                 */
/* -------------------------------------------------------------------------- */

function getActiveSoundsSummary(soundSettings) {
  const activeIds = soundSettings?.activeSounds || [];
  const activeLabels = SOUNDSCAPES.filter((s) => activeIds.includes(s.id)).map((s) => s.label);
  if (activeLabels.length === 0) return "Silencio";
  if (activeLabels.length === 1) return activeLabels[0];
  return `${activeLabels[0]} +${activeLabels.length - 1}`;
}

function renderSoundUI(state) {
  const ss = state?.soundSettings || { volume: 0.45, activeSounds: ["rain"], syncWithPomodoro: false, chimeOnComplete: true };
  const activeSet = new Set(ss.activeSounds || []);
  const playing = ambientAudio.isPlaying;
  const pct = Math.round((ss.volume ?? 0.45) * 100);

  // Sync audio engine state
  ambientAudio.setVolume(ss.volume ?? 0.45);
  ambientAudio.setActiveSounds(ss.activeSounds || []);

  // Sound grid pills
  const grid = document.getElementById("sound-grid");
  if (grid) {
    grid.innerHTML = SOUNDSCAPES.map(
      (s) => `
      <button class="sound-pill js-toggle-sound" data-sound-id="${escapeHtml(s.id)}" aria-pressed="${activeSet.has(s.id)}" type="button" title="${escapeHtml(s.hint)}">
        ${icon(s.icon)}
        <span>${escapeHtml(s.label)}</span>
      </button>
    `
    ).join("");
  }

  // Status chip & quick button
  const chip = document.getElementById("sound-status-chip");
  if (chip) {
    chip.textContent = playing ? `${getActiveSoundsSummary(ss)} · ${pct}%` : "Silencio";
    chip.classList.toggle("is-playing", playing);
  }

  const quickIcon = document.getElementById("sound-quick-icon");
  const quickLabel = document.getElementById("sound-quick-label");
  if (quickIcon) quickIcon.innerHTML = icon(playing ? "pause" : "play");
  if (quickLabel) quickLabel.textContent = playing ? "Pausar" : "Escuchar";

  const volRange = document.getElementById("sound-volume-range");
  const volVal = document.getElementById("sound-volume-value");
  if (volRange && document.activeElement !== volRange) volRange.value = String(pct);
  if (volVal) volVal.textContent = `${pct}%`;

  const syncSw = document.getElementById("switch-sound-sync");
  if (syncSw) syncSw.setAttribute("aria-checked", String(Boolean(ss.syncWithPomodoro)));

  const chimeSw = document.getElementById("switch-pomo-chime");
  if (chimeSw) chimeSw.setAttribute("aria-checked", String(ss.chimeOnComplete !== false));

  // Sidebar live sound pill
  const sidePill = document.getElementById("sidebar-sound-pill");
  const sideLabel = document.getElementById("sidebar-sound-label");
  if (sidePill && sideLabel) {
    sidePill.hidden = !playing;
    if (playing) {
      sideLabel.textContent = getActiveSoundsSummary(ss);
    }
  }
}

function renderSidebar(state) {
  const savedTabsTotal = state.groups.reduce((acc, g) => acc + (g.tabs?.length || 0), 0);
  const pendingTasksTotal = state.tasks.filter((t) => !t.completed).length;

  document.getElementById("nav-tabs-count").textContent = String(savedTabsTotal);
  document.getElementById("nav-tasks-count").textContent = String(pendingTasksTotal);

  // Projects list in sidebar
  const projList = document.getElementById("sidebar-projects-list");
  if (projList) {
    const projects = state.projects || [];
    if (projects.length === 0) {
      projList.innerHTML = `<li><button class="project-empty-btn js-open-new-project" type="button">${icon("plus")}<span>Nuevo proyecto</span></button></li>`;
    } else {
      projList.innerHTML = projects
        .map((proj) => {
          const count = state.tasks.filter((t) => t.projectId === proj.id && !t.completed).length;
          const isCurrent = activeView === "project" && activeProjectId === proj.id;
          return `
            <li>
              <button class="nav-item project-nav-item" data-project-id="${escapeHtml(proj.id)}" ${
                isCurrent ? 'aria-current="page"' : ""
              } type="button">
                <span class="project-dot dot-${escapeHtml(proj.color || "sage")}"></span>
                <span class="project-nav-name">${escapeHtml(proj.name)}</span>
                <span class="nav-count font-mono">${count}</span>
              </button>
            </li>
          `;
        })
        .join("");
    }
  }

  const pill = document.getElementById("sidebar-pomo-pill");
  const pillBadge = document.getElementById("sidebar-pomo-badge");
  const pillTime = document.getElementById("sidebar-pomo-time");
  if (state.pomodoro.status === "running") {
    pill.hidden = false;
    if (pillBadge) {
      pillBadge.textContent =
        state.pomodoro.mode === "freeFocus"
          ? "Foco libre"
          : state.pomodoro.mode === "focus"
          ? "Enfoque"
          : "Pausa";
    }
    pillTime.textContent = formatTimer(computeRemainingSeconds(state.pomodoro));
  } else {
    pill.hidden = true;
  }
}

function renderTodayView(state) {
  // Pomodoro / Free Focus clock
  const { pomodoro } = state;
  const isFree = pomodoro.mode === "freeFocus";
  document.querySelectorAll("#view-today .mode-tab").forEach((btn) => {
    btn.setAttribute("aria-selected", String(btn.dataset.mode === pomodoro.mode));
  });
  document.getElementById("dash-pomo-sessions").textContent = `${pomodoro.completedSessionsToday} bloques`;
  const formattedClock = formatTimer(computeRemainingSeconds(pomodoro));
  const clockEl = document.getElementById("dash-pomo-display");
  clockEl.textContent = formattedClock;
  clockEl.classList.toggle("is-long", formattedClock.length > 5);

  const freeStrip = document.getElementById("free-focus-strip");
  if (freeStrip) {
    freeStrip.hidden = !isFree || pomodoro.status === "running";
    const curFree = pomodoro.freeFocusMinutes || 120;
    freeStrip.querySelectorAll(".js-free-preset").forEach((btn) => {
      btn.classList.toggle("is-active", Number(btn.dataset.minutes) === curFree);
    });
  }

  const running = pomodoro.status === "running";
  document.getElementById("dash-pomo-icon").innerHTML = icon(running ? "pause" : "play");
  document.getElementById("dash-pomo-label").textContent = running
    ? "Pausar"
    : isFree
    ? "Iniciar foco libre"
    : pomodoro.mode === "focus"
    ? "Iniciar enfoque"
    : "Iniciar pausa";

  const quickBlocker = document.getElementById("dash-quick-blocker");
  quickBlocker.setAttribute("aria-checked", String(state.blockerSettings.enabled));

  // Sync inline clock editor panes & inputs when not focused
  const panePomo = document.getElementById("inline-edit-pomodoro");
  const paneFree = document.getElementById("inline-edit-free");
  if (panePomo) panePomo.hidden = isFree;
  if (paneFree) paneFree.hidden = !isFree;

  const inFocus = document.getElementById("inline-pomo-focus");
  const inShort = document.getElementById("inline-pomo-short");
  const inLong = document.getElementById("inline-pomo-long");
  if (inFocus && document.activeElement !== inFocus) inFocus.value = String(pomodoro.focusMinutes || 25);
  if (inShort && document.activeElement !== inShort) inShort.value = String(pomodoro.shortBreakMinutes || 5);
  if (inLong && document.activeElement !== inLong) inLong.value = String(pomodoro.longBreakMinutes || 15);

  const freeTotal = pomodoro.freeFocusMinutes || 120;
  const inFreeH = document.getElementById("inline-free-hours");
  const inFreeM = document.getElementById("inline-free-mins");
  if (inFreeH && document.activeElement !== inFreeH) inFreeH.value = String(Math.floor(freeTotal / 60));
  if (inFreeM && document.activeElement !== inFreeM) inFreeM.value = String(freeTotal % 60);

  // Tasks on Home (respects manual drag-and-drop priority order, with Pendientes / Cumplidas tabs)
  const pendingTasks = state.tasks.filter((t) => !t.completed);
  const doneTasks = state.tasks.filter((t) => t.completed);

  const pendingCountEl = document.getElementById("today-pending-count");
  const doneCountEl = document.getElementById("today-done-count");
  if (pendingCountEl) pendingCountEl.textContent = String(pendingTasks.length);
  if (doneCountEl) doneCountEl.textContent = String(doneTasks.length);

  const taskList = document.getElementById("today-task-list");
  const shown = todayTaskTab === "done" ? doneTasks : pendingTasks;

  if (shown.length === 0) {
    taskList.innerHTML =
      todayTaskTab === "done"
        ? `<li class="empty-state"><strong>Aún sin tareas cumplidas</strong>Cuando marques una tarea aparecerá aquí.</li>`
        : `<li class="empty-state"><strong>Todo al día</strong>Añade una nueva tarea y arrástrala para priorizar.</li>`;
  } else {
    taskList.innerHTML = shown
      .map((task) =>
        renderTaskRow(task, state, {
          showProject: true,
          showGoal: false,
          compact: true,
          draggable: todayTaskTab === "pending",
        })
      )
      .join("");
  }

  // Favorites
  const favGrid = document.getElementById("today-fav-grid");
  if (state.favorites.length === 0) {
    favGrid.innerHTML = `<div class="surface empty-state">Aún no tienes sitios favoritos.</div>`;
  } else {
    favGrid.innerHTML = state.favorites
      .slice(0, 8)
      .map(
        (fav) => `
        <a class="fav-card" href="${escapeHtml(fav.url)}" target="_blank" rel="noopener noreferrer">
          ${renderSiteBadge(fav.url)}
          <div class="fav-card-info">
            <div class="fav-card-title">${escapeHtml(fav.title)}</div>
            <div class="fav-card-domain font-mono">${escapeHtml(extractDomain(fav.url))}</div>
          </div>
        </a>
      `
      )
      .join("");
  }
}

function renderTabsView(state) {
  updateDedupeToolbarButton(state);
  if (organizerOpen) {
    renderOrganizerPreview(state);
  }
  const container = document.getElementById("groups-container");
  const query = tabSearchQuery.trim().toLowerCase();
  const closeSvg = icon("close");
  const chevronSvg = icon("chevron");
  const editSvg = icon("edit");
  const trashSvg = icon("trash");

  const groupOptionsHtml = state.groups
    .map((g) => `<option value="${escapeHtml(g.id)}">${escapeHtml(g.name)}</option>`)
    .join("");

  container.innerHTML = state.groups
    .map((group) => {
      const escapedGroupId = escapeHtml(group.id);
      const isCollapsed = collapsedGroups.has(group.id) && editingGroupId !== group.id;
      const isEditing = editingGroupId === group.id;
      const rawTabs = group.tabs || [];

      const filteredTabs = query
        ? rawTabs.filter(
            (t) =>
              (t.title || "").toLowerCase().includes(query) ||
              (t.url || "").toLowerCase().includes(query)
          )
        : rawTabs;

      const domainsLabel =
        group.domains && group.domains.length > 0
          ? `<span class="group-domains-hint font-mono">${escapeHtml(group.domains.slice(0, 3).join(" · "))}</span>`
          : "";

      let tabsHtml = "";
      if (!isCollapsed) {
        if (filteredTabs.length === 0) {
          tabsHtml = `<div class="empty-state">${
            query ? "Sin coincidencias en este grupo." : "Sin pestañas guardadas en este grupo."
          }</div>`;
        } else {
          const limit = groupVisibleLimits.get(group.id) || TABS_PAGE_SIZE;
          const visibleTabs = filteredTabs.length > limit ? filteredTabs.slice(0, limit) : filteredTabs;
          const remaining = filteredTabs.length - visibleTabs.length;
          const selectedGroupOptions = groupOptionsHtml.replace(
            `value="${escapedGroupId}"`,
            `value="${escapedGroupId}" selected`
          );

          const rowsHtml = visibleTabs
            .map((tab) => {
              const domain = extractDomain(tab.url);
              return `
                <li class="list-row" data-group-id="${escapedGroupId}" data-tab-id="${escapeHtml(tab.id)}">
                  ${renderSiteBadge(domain || tab.url)}
                  <div class="list-row-main">
                    <a class="list-row-title js-open-saved-tab" href="${escapeHtml(tab.url)}" target="_blank" rel="noopener noreferrer" title="Abrir en nueva pestaña y quitar de la lista">${escapeHtml(tab.title)}</a>
                    <span class="list-row-sub font-mono">${escapeHtml(domain)}</span>
                  </div>
                  <div class="tab-row-actions">
                    <select class="move-select js-move-tab" aria-label="Mover a otro grupo">${selectedGroupOptions}</select>
                    <button class="btn btn-icon btn-danger-ghost js-remove-tab" type="button" aria-label="Eliminar pestaña">${closeSvg}</button>
                  </div>
                </li>
              `;
            })
            .join("");

          const moreBar =
            remaining > 0
              ? `
                <div class="group-more-bar">
                  <span class="setting-sub font-mono">Mostrando ${visibleTabs.length} de ${filteredTabs.length}</span>
                  <div class="group-more-actions">
                    <button class="btn btn-secondary btn-sm js-show-more-tabs" data-group-id="${escapedGroupId}" type="button">Mostrar ${Math.min(100, remaining)} más</button>
                    <button class="btn btn-ghost btn-sm js-show-all-tabs" data-group-id="${escapedGroupId}" type="button">Mostrar todas</button>
                  </div>
                </div>
              `
              : "";

          tabsHtml = `<ul class="clean-list">${rowsHtml}</ul>${moreBar}`;
        }
      }

      const editFormHtml = isEditing
        ? `
          <form class="group-edit-form js-group-edit-form" data-group-id="${escapedGroupId}">
            <div class="group-edit-grid">
              <div>
                <label class="field-label">Nombre</label>
                <input class="input js-edit-grp-name" type="text" value="${escapeHtml(group.name)}" required maxlength="40" />
              </div>
              <div>
                <label class="field-label">Dominios automáticos</label>
                <input class="input js-edit-grp-domains" type="text" value="${escapeHtml((group.domains || []).join(", "))}" placeholder="Ej. figma.com, linear.app" ${
                  group.id === "grp_inbox" ? "disabled" : ""
                } />
              </div>
              <div>
                <label class="field-label">Etiqueta</label>
                <select class="input js-edit-grp-color">${[
                  ["slate", "Azul pizarra"],
                  ["sage", "Verde salvia"],
                  ["ochre", "Ocre cálido"],
                  ["lavender", "Lavanda"],
                  ["clay", "Arcilla"],
                ]
                  .map(
                    ([val, label]) =>
                      `<option value="${val}" ${(group.color || "slate") === val ? "selected" : ""}>${label}</option>`
                  )
                  .join("")}</select>
              </div>
            </div>
            <div class="create-actions">
              <button class="btn btn-ghost btn-sm js-cancel-edit-group" type="button">Cancelar</button>
              <button class="btn btn-primary btn-sm" type="submit">Guardar</button>
            </div>
          </form>
        `
        : "";

      return `
        <article class="surface group-block${isCollapsed ? " is-collapsed" : ""}" data-group-id="${escapedGroupId}">
          <div class="group-head">
            <div class="group-head-left">
              <button class="group-toggle js-group-toggle" type="button" aria-expanded="${!isCollapsed}" aria-label="Expandir o contraer grupo">${chevronSvg}</button>
              <div class="group-title-wrap">
                <h2 class="group-name">${escapeHtml(group.name)}</h2>
                <span class="badge badge-${escapeHtml(group.color || "slate")} font-mono">${filteredTabs.length}</span>
                ${domainsLabel}
              </div>
            </div>
            <div class="group-actions">
              <button class="btn btn-secondary btn-sm js-restore-group" type="button" title="Abrir todas las pestañas y vaciar el grupo" ${
                rawTabs.length === 0 ? "disabled" : ""
              }>Abrir todo</button>
              <button class="btn btn-icon btn-ghost js-edit-group" type="button" title="Editar grupo" aria-label="Editar grupo">${editSvg}</button>
              ${
                group.id !== "grp_inbox"
                  ? `<button class="btn btn-icon btn-danger-ghost js-delete-group" type="button" aria-label="Eliminar grupo">${trashSvg}</button>`
                  : ""
              }
            </div>
          </div>
          <div class="group-body">
            ${editFormHtml}
            ${tabsHtml}
          </div>
        </article>
      `;
    })
    .join("");
}

function renderTasksView(state) {
  // Goals
  const goalsEl = document.getElementById("goals-list");
  if (state.goals.length === 0) {
    goalsEl.innerHTML = `<div class="surface empty-state">Crea una meta medible para guiar tu semana.</div>`;
  } else {
    goalsEl.innerHTML = state.goals
      .map((goal) => {
        const target = Math.max(1, Number(goal.targetCount) || 1);
        const current = Math.min(target, Math.max(0, Number(goal.currentCount) || 0));
        const pct = Math.round((current / target) * 100);
        return `
          <article class="surface goal-card" data-goal-id="${escapeHtml(goal.id)}">
            <div class="goal-card-top">
              <span class="goal-card-title ${goal.completed ? "done" : ""}">${escapeHtml(goal.title)}</span>
              <button class="btn btn-icon btn-danger-ghost js-delete-goal" type="button" aria-label="Eliminar meta">${icon("close")}</button>
            </div>
            <div class="progress-track">
              <div class="progress-fill" style="width:${pct}%"></div>
            </div>
            <div class="goal-card-bottom">
              <span class="badge ${goal.completed ? "badge-sage" : "badge-neutral"} font-mono">${current} / ${target}</span>
              <div class="goal-step-btns">
                <button class="btn btn-secondary btn-sm js-goal-dec" type="button" aria-label="Restar progreso">-1</button>
                <button class="btn btn-secondary btn-sm js-goal-inc" type="button" aria-label="Sumar progreso">+1</button>
              </div>
            </div>
          </article>
        `;
      })
      .join("");
  }

  // Sync Goal & Project selectors for new tasks
  const goalSelect = document.getElementById("select-task-goal");
  const prevVal = goalSelect.value;
  goalSelect.innerHTML =
    `<option value="">Sin meta</option>` +
    state.goals.map((g) => `<option value="${escapeHtml(g.id)}">${escapeHtml(g.title)}</option>`).join("");
  if (state.goals.some((g) => g.id === prevVal)) {
    goalSelect.value = prevVal;
  }

  const projectSelect = document.getElementById("select-task-project");
  if (projectSelect) {
    const prevProj = projectSelect.value;
    projectSelect.innerHTML =
      `<option value="">Sin proyecto</option>` +
      (state.projects || []).map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`).join("");
    if ((state.projects || []).some((p) => p.id === prevProj)) {
      projectSelect.value = prevProj;
    }
  }

  // Tasks list
  const filteredTasks = state.tasks.filter((t) => {
    if (taskFilter === "pending") return !t.completed;
    if (taskFilter === "done") return t.completed;
    return true;
  });

  const fullList = document.getElementById("full-task-list");
  if (filteredTasks.length === 0) {
    fullList.innerHTML = `<li class="empty-state">No hay tareas en esta vista.</li>`;
  } else {
    fullList.innerHTML = filteredTasks
      .map((task) => renderTaskRow(task, state, { showProject: true, showGoal: true, compact: false }))
      .join("");
  }
}

function renderProjectView(state) {
  const projects = state.projects || [];
  const project = projects.find((p) => p.id === activeProjectId);
  if (!project) {
    if (activeView === "project") {
      if (projects.length > 0) {
        activeProjectId = projects[0].id;
        renderProjectView(state);
      } else {
        setView("today");
      }
    }
    return;
  }

  const dotEl = document.getElementById("project-view-dot");
  if (dotEl) dotEl.className = `project-dot project-dot-lg dot-${project.color || "sage"}`;
  document.getElementById("project-view-title").textContent = project.name;
  const descEl = document.getElementById("project-view-desc");
  descEl.textContent = project.description || "Organiza tareas, fechas límite y prioridades de este proyecto.";

  const projectTasks = state.tasks.filter((t) => t.projectId === project.id);
  const doneCount = projectTasks.filter((t) => t.completed).length;
  const totalCount = projectTasks.length;
  const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  const todayKey = getTodayKey();
  const overdueCount = projectTasks.filter((t) => !t.completed && t.dueDate && t.dueDate < todayKey).length;

  document.getElementById("project-progress-label").textContent = `${doneCount} de ${totalCount} completadas (${pct}%)`;
  document.getElementById("project-progress-fill").style.width = `${pct}%`;

  const overdueEl = document.getElementById("project-overdue-label");
  if (overdueCount > 0) {
    overdueEl.hidden = false;
    overdueEl.textContent = overdueCount === 1 ? "1 tarea vencida" : `${overdueCount} tareas vencidas`;
  } else {
    overdueEl.hidden = true;
  }

  const filtered = projectTasks.filter((t) => {
    if (projectTaskFilter === "pending") return !t.completed;
    if (projectTaskFilter === "done") return t.completed;
    return true;
  });

  const sorted =
    projectTaskSort === "manual"
      ? [...filtered].sort((a, b) => Number(a.completed) - Number(b.completed))
      : [...filtered].sort((a, b) => {
          if (projectTaskSort !== "recent" && a.completed !== b.completed) {
            return Number(a.completed) - Number(b.completed);
          }
          if (projectTaskSort === "priority") {
            const pa = getPriorityMeta(a.priority).rank;
            const pb = getPriorityMeta(b.priority).rank;
            if (pa !== pb) return pa - pb;
            if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate);
            if (a.dueDate) return -1;
            if (b.dueDate) return 1;
            return (b.createdAt || 0) - (a.createdAt || 0);
          }
          if (projectTaskSort === "due") {
            if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate);
            if (a.dueDate) return -1;
            if (b.dueDate) return 1;
            return getPriorityMeta(a.priority).rank - getPriorityMeta(b.priority).rank;
          }
          return (b.createdAt || 0) - (a.createdAt || 0);
        });

  const listEl = document.getElementById("project-task-list");
  if (sorted.length === 0) {
    listEl.innerHTML = `<li class="empty-state"><strong>Sin tareas aquí todavía</strong>Añade una tarea con prioridad y fecha límite arriba.</li>`;
  } else {
    listEl.innerHTML = sorted
      .map((task) => renderTaskRow(task, state, { showProject: false, showGoal: true, compact: false }))
      .join("");
  }
}

function renderTimeView(state) {
  const keys = timeRange === "week" ? getLastNDaysKeys(7) : [getTodayKey()];
  const domainTotals = {};
  const groupTotals = {};

  for (const key of keys) {
    const bucket = state.timeTracking?.[key];
    if (!bucket) continue;
    for (const [domain, secs] of Object.entries(bucket.byDomain || {})) {
      domainTotals[domain] = (domainTotals[domain] || 0) + secs;
    }
    for (const [grpId, secs] of Object.entries(bucket.byGroup || {})) {
      groupTotals[grpId] = (groupTotals[grpId] || 0) + secs;
    }
  }

  const totalSeconds = Object.values(domainTotals).reduce((a, b) => a + b, 0);
  document.getElementById("time-total-value").textContent = formatDuration(totalSeconds);
  document.getElementById("time-pomo-value").textContent = String(state.pomodoro.completedSessionsToday);

  const groupEntries = Object.entries(groupTotals)
    .map(([grpId, secs]) => {
      const grp = state.groups.find((g) => g.id === grpId);
      return {
        id: grpId,
        name: grp ? grp.name : "Sin clasificar",
        color: grp ? grp.color : "neutral",
        seconds: secs,
      };
    })
    .sort((a, b) => b.seconds - a.seconds);

  document.getElementById("time-top-group").textContent = groupEntries[0] ? groupEntries[0].name : "—";

  const barsEl = document.getElementById("time-groups-bars");
  if (groupEntries.length === 0) {
    barsEl.innerHTML = `<div class="empty-state"><strong>Aún sin registros</strong>El tiempo se mide automáticamente mientras navegas con la extensión activa.</div>`;
  } else {
    const maxSecs = Math.max(1, groupEntries[0].seconds);
    barsEl.innerHTML = groupEntries
      .map((entry) => {
        const widthPct = Math.max(4, Math.round((entry.seconds / maxSecs) * 100));
        const sharePct = totalSeconds > 0 ? Math.round((entry.seconds / totalSeconds) * 100) : 0;
        return `
          <div class="bar-row">
            <div class="bar-meta">
              <span>${escapeHtml(entry.name)}</span>
              <span class="font-mono" style="color:var(--ink-secondary);font-size:12px;">${formatDuration(entry.seconds)} · ${sharePct}%</span>
            </div>
            <div class="bar-track">
              <div class="bar-fill bar-fill-${escapeHtml(entry.color)}" style="width:${widthPct}%"></div>
            </div>
          </div>
        `;
      })
      .join("");
  }

  const domainsEl = document.getElementById("time-domains-list");
  const topDomains = Object.entries(domainTotals)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);

  if (topDomains.length === 0) {
    domainsEl.innerHTML = `<li class="empty-state">Todavía no hay dominios registrados en este periodo.</li>`;
  } else {
    domainsEl.innerHTML = topDomains
      .map(
        ([domain, secs]) => `
        <li class="list-row">
          ${renderSiteBadge(domain)}
          <div class="list-row-main">
            <span class="list-row-title font-mono">${escapeHtml(domain)}</span>
          </div>
          <span class="font-mono" style="font-size:12px;color:var(--ink-secondary);">${formatDuration(secs)}</span>
          <button class="btn btn-ghost btn-sm js-quick-block-domain" data-domain="${escapeHtml(domain)}" type="button">Bloquear</button>
        </li>
      `
      )
      .join("");
  }

  // Sync Pomodoro & Free Focus duration inputs in Tiempo view
  const tFocus = document.getElementById("time-pomo-focus");
  const tShort = document.getElementById("time-pomo-short");
  const tLong = document.getElementById("time-pomo-long");
  if (tFocus && document.activeElement !== tFocus) tFocus.value = String(state.pomodoro.focusMinutes || 25);
  if (tShort && document.activeElement !== tShort) tShort.value = String(state.pomodoro.shortBreakMinutes || 5);
  if (tLong && document.activeElement !== tLong) tLong.value = String(state.pomodoro.longBreakMinutes || 15);

  const freeTotal = state.pomodoro.freeFocusMinutes || 120;
  const tFreeH = document.getElementById("time-free-hours");
  const tFreeM = document.getElementById("time-free-mins");
  if (tFreeH && document.activeElement !== tFreeH) tFreeH.value = String(Math.floor(freeTotal / 60));
  if (tFreeM && document.activeElement !== tFreeM) tFreeM.value = String(freeTotal % 60);
}

function renderShieldView(state) {
  const { blockerSettings, blockedSites, favorites } = state;
  document.getElementById("shield-master-switch").setAttribute("aria-checked", String(blockerSettings.enabled));
  document.getElementById("shield-focus-only-switch").setAttribute("aria-checked", String(blockerSettings.onlyDuringFocus));

  const badge = document.getElementById("shield-status-badge");
  if (!blockerSettings.enabled) {
    badge.className = "badge badge-neutral";
    badge.textContent = "Inactivo";
  } else if (blockerSettings.onlyDuringFocus && !(state.pomodoro.status === "running" && isFocusMode(state.pomodoro.mode))) {
    badge.className = "badge badge-ochre";
    badge.textContent = "En espera";
  } else {
    badge.className = "badge badge-sage";
    badge.textContent = "Protegiendo";
  }

  const blockedList = document.getElementById("blocked-sites-list");
  if (blockedSites.length === 0) {
    blockedList.innerHTML = `<li class="empty-state">Añade sitios que interrumpan tu concentración.</li>`;
  } else {
    blockedList.innerHTML = blockedSites
      .map(
        (site) => `
        <li class="list-row" data-site-id="${escapeHtml(site.id)}">
          <div class="list-row-main">
            <span class="list-row-title font-mono">${escapeHtml(site.domain)}</span>
          </div>
          <button class="switch js-toggle-blocked" role="switch" aria-checked="${site.enabled}" type="button" aria-label="Activar bloqueo para ${escapeHtml(site.domain)}"></button>
          <button class="btn btn-icon btn-danger-ghost js-delete-blocked" type="button" aria-label="Eliminar sitio">${icon("close")}</button>
        </li>
      `
      )
      .join("");
  }

  document.getElementById("fav-count-badge").textContent = String(favorites.length);
  const favList = document.getElementById("favorites-manage-list");
  if (favorites.length === 0) {
    favList.innerHTML = `<li class="empty-state">Guarda tus enlaces más usados para abrirlos en un clic.</li>`;
  } else {
    favList.innerHTML = favorites
      .map(
        (fav) => `
        <li class="list-row" data-fav-id="${escapeHtml(fav.id)}">
          ${renderSiteBadge(fav.url)}
          <div class="list-row-main">
            <a class="list-row-title" href="${escapeHtml(fav.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(fav.title)}</a>
            <span class="list-row-sub font-mono">${escapeHtml(extractDomain(fav.url))}</span>
          </div>
          <button class="btn btn-icon btn-danger-ghost js-delete-fav" type="button" aria-label="Eliminar favorito">${icon("trash")}</button>
        </li>
      `
      )
      .join("");
  }
}

function handlePomodoroAudioTransitions(nextState) {
  const nextP = nextState.pomodoro;
  const ss = nextState.soundSettings || {};
  if (prevPomoSnapshot) {
    // Detect natural Pomodoro completion (running -> idle & sessions incremented or mode changed)
    const completed =
      prevPomoSnapshot.status === "running" &&
      nextP.status === "idle" &&
      (nextP.completedSessionsToday > prevPomoSnapshot.completedSessionsToday || nextP.mode !== prevPomoSnapshot.mode);

    if (completed && ss.chimeOnComplete !== false) {
      ambientAudio.playCompletionChime();
    }

    if (ss.syncWithPomodoro) {
      const startedFocus =
        prevPomoSnapshot.status !== "running" && nextP.status === "running" && isFocusMode(nextP.mode);
      const stoppedFocus =
        prevPomoSnapshot.status === "running" && (nextP.status !== "running" || !isFocusMode(nextP.mode));

      if (startedFocus && !ambientAudio.isPlaying) {
        ambientAudio.play();
      } else if (stoppedFocus && ambientAudio.isPlaying) {
        ambientAudio.pause();
      }
    }
  }
  prevPomoSnapshot = {
    status: nextP.status,
    mode: nextP.mode,
    completedSessionsToday: nextP.completedSessionsToday,
  };
}

function renderActiveView(state) {
  if (!state) return;
  if (activeView === "today") {
    renderTodayView(state);
  } else if (activeView === "tabs") {
    renderTabsView(state);
    refreshIoPanelOptions(state);
  } else if (activeView === "tasks") {
    renderTasksView(state);
  } else if (activeView === "time") {
    renderTimeView(state);
  } else if (activeView === "shield") {
    renderShieldView(state);
  } else if (activeView === "project") {
    renderProjectView(state);
  }
}

function renderAll(state) {
  if (pendingRenderRaf !== null) {
    cancelAnimationFrame(pendingRenderRaf);
    pendingRenderRaf = null;
  }
  pendingRenderState = null;
  handlePomodoroAudioTransitions(state);
  currentState = state;
  renderSidebar(state);
  renderSoundUI(state);
  renderActiveView(state);
}

function scheduleBackgroundRender(state) {
  handlePomodoroAudioTransitions(state);
  currentState = state;
  if (document.hidden) {
    pendingRenderState = state;
    return;
  }
  pendingRenderState = state;
  if (pendingRenderRaf !== null) return;
  pendingRenderRaf = requestAnimationFrame(() => {
    pendingRenderRaf = null;
    if (pendingRenderState) {
      const next = pendingRenderState;
      pendingRenderState = null;
      renderAll(next);
    }
  });
}

/* -------------------------------------------------------------------------- */
/*  Event Binding                                                             */
/* -------------------------------------------------------------------------- */

function bindEvents() {
  // Navigation
  document.querySelectorAll(".sidebar-nav .nav-item").forEach((btn) => {
    btn.addEventListener("click", () => setView(btn.dataset.view));
  });

  document.querySelectorAll("[data-goto]").forEach((btn) => {
    btn.addEventListener("click", () => setView(btn.dataset.goto));
  });

  // Collapse tabs buttons
  const handleCollapse = async () => {
    const res = await sendRuntimeMessage({ type: "COLLAPSE_TABS", options: { autoGroup: true } });
    if (res?.ok) {
      collapseResultToast(res);
      if (res.collapsedCount > 0) setView("tabs");
    } else {
      showToast("Disponible al cargar la extensión en Chrome");
    }
  };

  document.getElementById("btn-sidebar-collapse").addEventListener("click", handleCollapse);
  document.getElementById("btn-tabs-collapse").addEventListener("click", handleCollapse);

  // Today tasks tab toggle (Pendientes / Cumplidas)
  document.querySelectorAll(".js-today-task-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      todayTaskTab = btn.dataset.todayTaskTab;
      document.querySelectorAll(".js-today-task-tab").forEach((b) => {
        b.setAttribute("aria-pressed", String(b === btn));
      });
      if (currentState) renderTodayView(currentState);
    });
  });

  // Pomodoro controls
  document.querySelectorAll("#view-today .mode-tab").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const mode = btn.dataset.mode;
      const res = await sendRuntimeMessage({ type: "POMODORO_RESET", mode });
      if (res?.state) {
        renderAll(res.state);
      } else {
        const next = await updateState((s) => {
          s.pomodoro.mode = mode;
          s.pomodoro.status = "idle";
          s.pomodoro.endTime = null;
          s.pomodoro.remainingSeconds = getModeMinutes(s.pomodoro, mode) * 60;
          return s;
        });
        renderAll(next);
      }
    });
  });

  document.getElementById("dash-pomo-toggle").addEventListener("click", async () => {
    const running = currentState?.pomodoro?.status === "running";
    const res = await sendRuntimeMessage({ type: running ? "POMODORO_PAUSE" : "POMODORO_START" });
    if (res?.state) {
      renderAll(res.state);
    } else {
      const next = await updateState((s) => {
        if (running) {
          s.pomodoro.remainingSeconds = computeRemainingSeconds(s.pomodoro);
          s.pomodoro.status = "paused";
          s.pomodoro.endTime = null;
        } else {
          s.pomodoro.status = "running";
          s.pomodoro.endTime = Date.now() + s.pomodoro.remainingSeconds * 1000;
        }
        return s;
      });
      renderAll(next);
    }
  });

  document.getElementById("dash-pomo-reset").addEventListener("click", async () => {
    const res = await sendRuntimeMessage({ type: "POMODORO_RESET" });
    if (res?.state) {
      renderAll(res.state);
    } else {
      const next = await updateState((s) => {
        s.pomodoro.status = "idle";
        s.pomodoro.endTime = null;
        s.pomodoro.remainingSeconds = getModeMinutes(s.pomodoro) * 60;
        return s;
      });
      renderAll(next);
    }
  });

  document.getElementById("dash-quick-blocker").addEventListener("click", async () => {
    const next = await updateState((s) => {
      s.blockerSettings.enabled = !s.blockerSettings.enabled;
      return s;
    });
    renderAll(next);
    await sendRuntimeMessage({ type: "SYNC_BLOCKER" });
    showToast(next.blockerSettings.enabled ? "Bloqueador activado" : "Bloqueador desactivado");
  });

  // Add tasks (Today & Full Tasks view)
  document.getElementById("form-today-task").addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = document.getElementById("input-today-task");
    const title = input.value.trim();
    if (!title) return;
    const next = await updateState((s) => {
      s.tasks.unshift({
        id: uid("task"),
        title,
        completed: false,
        goalId: null,
        projectId: null,
        priority: "medium",
        dueDate: null,
        createdAt: Date.now(),
      });
      return s;
    });
    input.value = "";
    renderAll(next);
  });

  document.getElementById("form-full-task").addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = document.getElementById("input-full-task");
    const goalSelect = document.getElementById("select-task-goal");
    const projectSelect = document.getElementById("select-task-project");
    const prioritySelect = document.getElementById("select-task-priority");
    const dueInput = document.getElementById("input-task-due");
    const title = input.value.trim();
    if (!title) return;
    const next = await updateState((s) => {
      s.tasks.unshift({
        id: uid("task"),
        title,
        completed: false,
        goalId: goalSelect.value || null,
        projectId: projectSelect?.value || null,
        priority: prioritySelect?.value || "medium",
        dueDate: dueInput?.value || null,
        createdAt: Date.now(),
      });
      return s;
    });
    input.value = "";
    if (dueInput) dueInput.value = "";
    renderAll(next);
  });

  // Delegated task actions (Today, Tasks, and Project views)
  document.addEventListener("click", async (e) => {
    const jumpProj = e.target.closest(".js-jump-project");
    if (jumpProj) {
      openProject(jumpProj.dataset.projectId);
      return;
    }

    const toggleBtn = e.target.closest(".js-toggle-task");
    if (toggleBtn) {
      const id = toggleBtn.closest("[data-task-id]")?.dataset.taskId;
      if (!id) return;
      const next = await updateState((s) => {
        const t = s.tasks.find((item) => item.id === id);
        if (t) t.completed = !t.completed;
        return s;
      });
      renderAll(next);
      return;
    }

    const prioBtn = e.target.closest(".js-cycle-priority");
    if (prioBtn) {
      const id = prioBtn.closest("[data-task-id]")?.dataset.taskId;
      if (!id) return;
      const next = await updateState((s) => {
        const t = s.tasks.find((item) => item.id === id);
        if (t) {
          t.priority = getPriorityMeta(t.priority).next;
        }
        return s;
      });
      renderAll(next);
      return;
    }

    const delBtn = e.target.closest(".js-delete-task");
    if (delBtn) {
      const id = delBtn.closest("[data-task-id]")?.dataset.taskId;
      if (!id) return;
      let removedTask = null;
      let removedIndex = -1;
      const next = await updateState((s) => {
        removedIndex = s.tasks.findIndex((item) => item.id === id);
        if (removedIndex !== -1) {
          removedTask = structuredClone(s.tasks[removedIndex]);
          s.tasks.splice(removedIndex, 1);
        }
        return s;
      });
      renderAll(next);
      if (removedTask) {
        showToast("Tarea eliminada", {
          onUndo: async () => {
            const restored = await updateState((s) => {
              if (!s.tasks.some((item) => item.id === removedTask.id)) {
                const idx = Math.min(Math.max(0, removedIndex), s.tasks.length);
                s.tasks.splice(idx, 0, removedTask);
              }
              return s;
            });
            renderAll(restored);
          },
        });
      }
    }
  });

  document.addEventListener("click", (e) => {
    const dueInput = e.target.closest(".js-task-due-input");
    if (dueInput && typeof dueInput.showPicker === "function") {
      try {
        dueInput.showPicker();
      } catch {
        /* ignore if browser blocks */
      }
    }
  });

  document.addEventListener("change", async (e) => {
    const dueInput = e.target.closest(".js-task-due-input");
    if (!dueInput) return;
    const id = dueInput.closest("[data-task-id]")?.dataset.taskId;
    if (!id) return;
    const nextDate = dueInput.value || null;
    const next = await updateState((s) => {
      const t = s.tasks.find((item) => item.id === id);
      if (t) t.dueDate = nextDate;
      return s;
    });
    renderAll(next);
  });

  // Task filters
  document.querySelectorAll("[data-task-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      taskFilter = btn.dataset.taskFilter;
      document.querySelectorAll("[data-task-filter]").forEach((b) => {
        b.setAttribute("aria-pressed", String(b === btn));
      });
      renderTasksView(currentState);
    });
  });

  // Goals CRUD
  document.getElementById("form-new-goal").addEventListener("submit", async (e) => {
    e.preventDefault();
    const titleInput = document.getElementById("input-goal-title");
    const targetInput = document.getElementById("input-goal-target");
    const title = titleInput.value.trim();
    const targetCount = Math.max(1, parseInt(targetInput.value, 10) || 1);
    if (!title) return;

    const next = await updateState((s) => {
      s.goals.unshift({
        id: uid("goal"),
        title,
        targetCount,
        currentCount: 0,
        completed: false,
        createdAt: Date.now(),
      });
      return s;
    });
    titleInput.value = "";
    targetInput.value = "4";
    renderAll(next);
    showToast("Meta añadida");
  });

  document.getElementById("goals-list").addEventListener("click", async (e) => {
    const card = e.target.closest("[data-goal-id]");
    if (!card) return;
    const goalId = card.dataset.goalId;

    if (e.target.closest(".js-goal-inc")) {
      const next = await updateState((s) => {
        const g = s.goals.find((item) => item.id === goalId);
        if (g) {
          g.currentCount = Math.min(g.targetCount, (g.currentCount || 0) + 1);
          g.completed = g.currentCount >= g.targetCount;
        }
        return s;
      });
      renderAll(next);
    } else if (e.target.closest(".js-goal-dec")) {
      const next = await updateState((s) => {
        const g = s.goals.find((item) => item.id === goalId);
        if (g) {
          g.currentCount = Math.max(0, (g.currentCount || 0) - 1);
          g.completed = g.currentCount >= g.targetCount;
        }
        return s;
      });
      renderAll(next);
    } else if (e.target.closest(".js-delete-goal")) {
      const next = await updateState((s) => {
        s.goals = s.goals.filter((item) => item.id !== goalId);
        s.tasks.forEach((t) => {
          if (t.goalId === goalId) t.goalId = null;
        });
        return s;
      });
      renderAll(next);
    }
  });

  // Tabs & Groups
  document.getElementById("input-tab-search").addEventListener("input", (e) => {
    tabSearchQuery = e.target.value;
    clearTimeout(tabSearchTimer);
    tabSearchTimer = setTimeout(() => {
      if (currentState) renderTabsView(currentState);
    }, 120);
  });

  const newGroupCard = document.getElementById("card-new-group");
  const newGroupForm = document.getElementById("form-new-group");
  document.getElementById("btn-toggle-new-group").addEventListener("click", () => {
    const opened = toggleCollapsibleCard(newGroupCard);
    if (opened) document.getElementById("input-group-name").focus();
  });

  document.getElementById("btn-cancel-group").addEventListener("click", () => {
    newGroupForm.reset();
  });

  newGroupForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = document.getElementById("input-group-name").value.trim();
    const domainsRaw = document.getElementById("input-group-domains").value;
    const color = document.getElementById("select-group-color").value;
    if (!name) return;

    const domains = domainsRaw
      .split(",")
      .map((d) => extractDomain(d))
      .filter(Boolean);

    const next = await updateState((s) => {
      s.groups.push({
        id: uid("grp"),
        name,
        color,
        domains,
        tabs: [],
        createdAt: Date.now(),
      });
      return s;
    });

    newGroupForm.reset();
    toggleCollapsibleCard(newGroupCard, false);
    renderAll(next);
    showToast(`Grupo "${name}" creado`);
  });

  const groupsContainer = document.getElementById("groups-container");

  const removeSavedTab = async (groupId, tabId, toastMessage = "Pestaña eliminada") => {
    if (!groupId || !tabId) return;
    let removedTab = null;
    let removedIndex = -1;
    const next = await updateState((s) => {
      const g = s.groups.find((grp) => grp.id === groupId);
      if (g) {
        removedIndex = g.tabs.findIndex((t) => t.id === tabId);
        if (removedIndex !== -1) {
          removedTab = structuredClone(g.tabs[removedIndex]);
          g.tabs.splice(removedIndex, 1);
        }
      }
      return s;
    });
    renderAll(next);
    if (removedTab) {
      showToast(toastMessage, {
        onUndo: async () => {
          const restored = await updateState((s) => {
            const g = s.groups.find((grp) => grp.id === groupId);
            if (g && !g.tabs.some((t) => t.id === removedTab.id)) {
              const idx = Math.min(Math.max(0, removedIndex), g.tabs.length);
              g.tabs.splice(idx, 0, removedTab);
            }
            return s;
          });
          renderAll(restored);
        },
      });
    }
  };

  groupsContainer.addEventListener("auxclick", async (e) => {
    if (e.button !== 1) return;
    const tabLink = e.target.closest(".js-open-saved-tab");
    if (!tabLink) return;
    const row = tabLink.closest("[data-tab-id]");
    if (!row) return;
    const { groupId, tabId } = row.dataset;
    await removeSavedTab(groupId, tabId, "Pestaña abierta y quitada de la lista");
  });

  groupsContainer.addEventListener("click", async (e) => {
    const tabLink = e.target.closest(".js-open-saved-tab");
    if (tabLink && !e.defaultPrevented) {
      const row = tabLink.closest("[data-tab-id]");
      if (row) {
        const { groupId, tabId } = row.dataset;
        await removeSavedTab(groupId, tabId, "Pestaña abierta y quitada de la lista");
      }
      return;
    }

    const toggleBtn = e.target.closest(".js-group-toggle");
    if (toggleBtn) {
      const article = toggleBtn.closest("[data-group-id]");
      const groupId = article?.dataset.groupId;
      if (!groupId) return;
      if (collapsedGroups.has(groupId)) {
        collapsedGroups.delete(groupId);
      } else {
        collapsedGroups.add(groupId);
      }
      saveCollapsedGroups();
      if (currentState) renderTabsView(currentState);
      return;
    }

    const moreBtn = e.target.closest(".js-show-more-tabs");
    if (moreBtn) {
      const groupId = moreBtn.dataset.groupId;
      if (!groupId || !currentState) return;
      const cur = groupVisibleLimits.get(groupId) || TABS_PAGE_SIZE;
      groupVisibleLimits.set(groupId, cur + 100);
      renderTabsView(currentState);
      return;
    }

    const allBtn = e.target.closest(".js-show-all-tabs");
    if (allBtn) {
      const groupId = allBtn.dataset.groupId;
      if (!groupId || !currentState) return;
      const grp = (currentState.groups || []).find((g) => g.id === groupId);
      groupVisibleLimits.set(groupId, Math.max(TABS_PAGE_SIZE, (grp?.tabs?.length || 0) + 1));
      renderTabsView(currentState);
      return;
    }

    const restoreBtn = e.target.closest(".js-restore-group");
    if (restoreBtn) {
      const groupId = restoreBtn.closest("[data-group-id]")?.dataset.groupId;
      if (!groupId) return;
      restoreBtn.disabled = true;

      let restoredCount = 0;
      let removedTabs = [];

      const res = await sendRuntimeMessage({ type: "RESTORE_GROUP", groupId, remove: true });
      if (res?.ok) {
        restoredCount = res.restoredCount || 0;
        removedTabs = Array.isArray(res.removedTabs) ? res.removedTabs : [];
        renderAll(await getState());
      } else {
        const grp = currentState?.groups?.find((g) => g.id === groupId);
        if (grp && grp.tabs.length > 0) {
          removedTabs = structuredClone(grp.tabs);
          removedTabs.forEach((t) => window.open(t.url, "_blank", "noopener,noreferrer"));
          restoredCount = removedTabs.length;
          const next = await updateState((s) => {
            const g = s.groups.find((item) => item.id === groupId);
            if (g) g.tabs = [];
            return s;
          });
          renderAll(next);
        } else {
          restoreBtn.disabled = false;
        }
      }

      if (restoredCount > 0) {
        const msg =
          restoredCount === 1
            ? "1 pestaña abierta y quitada del grupo"
            : `${restoredCount} pestañas abiertas y quitadas del grupo`;
        showToast(msg, {
          onUndo: removedTabs.length
            ? async () => {
                const restored = await updateState((s) => {
                  const g = s.groups.find((grp) => grp.id === groupId);
                  if (g) {
                    const existingIds = new Set(g.tabs.map((t) => t.id));
                    const toRestore = removedTabs.filter((t) => !existingIds.has(t.id));
                    g.tabs = [...toRestore, ...g.tabs];
                  }
                  return s;
                });
                renderAll(restored);
              }
            : null,
        });
      }
      return;
    }

    const editGroupBtn = e.target.closest(".js-edit-group");
    if (editGroupBtn) {
      const groupId = editGroupBtn.closest("[data-group-id]")?.dataset.groupId;
      if (!groupId) return;
      editingGroupId = editingGroupId === groupId ? null : groupId;
      if (editingGroupId) {
        collapsedGroups.delete(groupId);
        saveCollapsedGroups();
      }
      renderTabsView(currentState);
      if (editingGroupId) {
        groupsContainer.querySelector(".js-edit-grp-name")?.focus();
      }
      return;
    }

    if (e.target.closest(".js-cancel-edit-group")) {
      editingGroupId = null;
      renderTabsView(currentState);
      return;
    }

    const delGroupBtn = e.target.closest(".js-delete-group");
    if (delGroupBtn) {
      const groupId = delGroupBtn.closest("[data-group-id]")?.dataset.groupId;
      if (!groupId || groupId === "grp_inbox") return;
      let removedGroup = null;
      let removedIndex = -1;
      const next = await updateState((s) => {
        removedIndex = s.groups.findIndex((g) => g.id === groupId);
        if (removedIndex !== -1) {
          removedGroup = structuredClone(s.groups[removedIndex]);
          s.groups.splice(removedIndex, 1);
        }
        return s;
      });
      if (editingGroupId === groupId) editingGroupId = null;
      renderAll(next);
      if (removedGroup) {
        showToast(`Grupo "${removedGroup.name}" eliminado`, {
          onUndo: async () => {
            const restored = await updateState((s) => {
              if (!s.groups.some((g) => g.id === removedGroup.id)) {
                const idx = Math.min(Math.max(0, removedIndex), s.groups.length);
                s.groups.splice(idx, 0, removedGroup);
              }
              return s;
            });
            renderAll(restored);
          },
        });
      }
      return;
    }

    const delTabBtn = e.target.closest(".js-remove-tab");
    if (delTabBtn) {
      const row = delTabBtn.closest("[data-tab-id]");
      if (row) {
        const { groupId, tabId } = row.dataset;
        await removeSavedTab(groupId, tabId, "Pestaña eliminada");
      }
    }
  });

  groupsContainer.addEventListener("submit", async (e) => {
    const form = e.target.closest(".js-group-edit-form");
    if (!form) return;
    e.preventDefault();
    const groupId = form.dataset.groupId;
    const name = form.querySelector(".js-edit-grp-name")?.value.trim();
    const domainsRaw = form.querySelector(".js-edit-grp-domains")?.value || "";
    const color = form.querySelector(".js-edit-grp-color")?.value || "slate";
    if (!groupId || !name) return;

    const domains = domainsRaw
      .split(",")
      .map((d) => extractDomain(d))
      .filter(Boolean);

    const next = await updateState((s) => {
      const grp = s.groups.find((g) => g.id === groupId);
      if (grp) {
        grp.name = name;
        grp.color = color;
        if (grp.id !== "grp_inbox") grp.domains = domains;
      }
      return s;
    });

    editingGroupId = null;
    renderAll(next);
    showToast(`Grupo "${name}" actualizado`);
  });

  groupsContainer.addEventListener("change", async (e) => {
    const moveSel = e.target.closest(".js-move-tab");
    if (!moveSel) return;
    const row = moveSel.closest("[data-tab-id]");
    const fromId = row.dataset.groupId;
    const tabId = row.dataset.tabId;
    const toId = moveSel.value;
    if (fromId === toId) return;

    const next = await updateState((s) => {
      const fromGroup = s.groups.find((g) => g.id === fromId);
      const toGroup = s.groups.find((g) => g.id === toId);
      if (!fromGroup || !toGroup) return s;
      const idx = fromGroup.tabs.findIndex((t) => t.id === tabId);
      if (idx === -1) return s;
      const [tab] = fromGroup.tabs.splice(idx, 1);
      toGroup.tabs.unshift(tab);
      return s;
    });
    renderAll(next);
    showToast("Pestaña movida");
  });

  // Time Range toggle + quick block
  document.querySelectorAll("[data-time-range]").forEach((btn) => {
    btn.addEventListener("click", () => {
      timeRange = btn.dataset.timeRange;
      document.querySelectorAll("[data-time-range]").forEach((b) => {
        b.setAttribute("aria-pressed", String(b === btn));
      });
      renderTimeView(currentState);
    });
  });

  document.getElementById("time-domains-list").addEventListener("click", async (e) => {
    const btn = e.target.closest(".js-quick-block-domain");
    if (!btn) return;
    const domain = btn.dataset.domain;
    const next = await updateState((s) => {
      if (!s.blockedSites.some((item) => item.domain === domain)) {
        s.blockedSites.unshift({ id: uid("blk"), domain, enabled: true, createdAt: Date.now() });
      }
      return s;
    });
    renderAll(next);
    await sendRuntimeMessage({ type: "SYNC_BLOCKER" });
    showToast(`${domain} añadido al bloqueador`);
  });

  // Blocker settings & sites
  document.getElementById("shield-master-switch").addEventListener("click", async () => {
    const next = await updateState((s) => {
      s.blockerSettings.enabled = !s.blockerSettings.enabled;
      return s;
    });
    renderAll(next);
    await sendRuntimeMessage({ type: "SYNC_BLOCKER" });
  });

  document.getElementById("shield-focus-only-switch").addEventListener("click", async () => {
    const next = await updateState((s) => {
      s.blockerSettings.onlyDuringFocus = !s.blockerSettings.onlyDuringFocus;
      return s;
    });
    renderAll(next);
    await sendRuntimeMessage({ type: "SYNC_BLOCKER" });
  });

  document.getElementById("form-add-blocked").addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = document.getElementById("input-blocked-domain");
    const domain = extractDomain(input.value);
    if (!domain) return;
    const next = await updateState((s) => {
      if (!s.blockedSites.some((site) => site.domain === domain)) {
        s.blockedSites.unshift({ id: uid("blk"), domain, enabled: true, createdAt: Date.now() });
      }
      return s;
    });
    input.value = "";
    renderAll(next);
    await sendRuntimeMessage({ type: "SYNC_BLOCKER" });
    showToast(`${domain} añadido`);
  });

  document.getElementById("blocked-sites-list").addEventListener("click", async (e) => {
    const row = e.target.closest("[data-site-id]");
    if (!row) return;
    const id = row.dataset.siteId;

    if (e.target.closest(".js-toggle-blocked")) {
      const next = await updateState((s) => {
        const site = s.blockedSites.find((item) => item.id === id);
        if (site) site.enabled = !site.enabled;
        return s;
      });
      renderAll(next);
      await sendRuntimeMessage({ type: "SYNC_BLOCKER" });
    } else if (e.target.closest(".js-delete-blocked")) {
      const next = await updateState((s) => {
        s.blockedSites = s.blockedSites.filter((item) => item.id !== id);
        return s;
      });
      renderAll(next);
      await sendRuntimeMessage({ type: "SYNC_BLOCKER" });
    }
  });

  // Favorites management
  document.getElementById("form-add-favorite").addEventListener("submit", async (e) => {
    e.preventDefault();
    const titleInput = document.getElementById("input-fav-title");
    const urlInput = document.getElementById("input-fav-url");
    const title = titleInput.value.trim();
    const url = normalizeUrl(urlInput.value);
    if (!title || !url) return;

    const next = await updateState((s) => {
      s.favorites.unshift({
        id: uid("fav"),
        title,
        url,
        groupId: "grp_inbox",
        createdAt: Date.now(),
      });
      return s;
    });
    titleInput.value = "";
    urlInput.value = "";
    renderAll(next);
    showToast("Favorito guardado");
  });

  document.getElementById("favorites-manage-list").addEventListener("click", async (e) => {
    const delBtn = e.target.closest(".js-delete-fav");
    if (!delBtn) return;
    const id = delBtn.closest("[data-fav-id]")?.dataset.favId;
    if (!id) return;
    const next = await updateState((s) => {
      s.favorites = s.favorites.filter((f) => f.id !== id);
      return s;
    });
    renderAll(next);
  });
}

/* -------------------------------------------------------------------------- */
/*  Feature 1: Editable Pomodoro Clock & Tiempo Config                        */
/* -------------------------------------------------------------------------- */

async function applyPomodoroDurations({ focusMinutes, shortBreakMinutes, longBreakMinutes, freeFocusMinutes }) {
  const clamp = (val, min, max, fallback) => {
    if (val === undefined || val === null || val === "") return fallback;
    const n = Math.round(Number(val));
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  };

  const config = {
    focusMinutes: clamp(focusMinutes, 1, 180, currentState?.pomodoro?.focusMinutes || 25),
    shortBreakMinutes: clamp(shortBreakMinutes, 1, 60, currentState?.pomodoro?.shortBreakMinutes || 5),
    longBreakMinutes: clamp(longBreakMinutes, 1, 90, currentState?.pomodoro?.longBreakMinutes || 15),
    freeFocusMinutes: clamp(freeFocusMinutes, 1, 720, currentState?.pomodoro?.freeFocusMinutes || 120),
  };

  const res = await sendRuntimeMessage({ type: "POMODORO_UPDATE_CONFIG", config });
  let next;
  if (res?.state) {
    next = res.state;
  } else {
    next = await updateState((s) => {
      s.pomodoro.focusMinutes = config.focusMinutes;
      s.pomodoro.shortBreakMinutes = config.shortBreakMinutes;
      s.pomodoro.longBreakMinutes = config.longBreakMinutes;
      s.pomodoro.freeFocusMinutes = config.freeFocusMinutes;
      if (s.pomodoro.status === "idle") {
        s.pomodoro.remainingSeconds = getModeMinutes(s.pomodoro) * 60;
      }
      return s;
    });
  }

  renderAll(next);
  if (freeFocusMinutes !== undefined && focusMinutes === undefined) {
    const h = Math.floor(config.freeFocusMinutes / 60);
    const m = config.freeFocusMinutes % 60;
    const label = h > 0 ? (m > 0 ? `${h}h ${m}m` : `${h}h`) : `${m}m`;
    showToast(`Foco libre configurado en ${label}`);
  } else {
    showToast(`Pomodoro actualizado (${config.focusMinutes}/${config.shortBreakMinutes}/${config.longBreakMinutes} min)`);
  }
}

function bindPomodoroConfig() {
  const inlineForm = document.getElementById("pomo-inline-config");
  const toggleBtn = document.getElementById("btn-toggle-pomo-edit");
  const clockBtn = document.getElementById("dash-pomo-display");
  const cancelBtn = document.getElementById("btn-cancel-pomo-edit");

  const toggleInlineEditor = () => {
    if (!inlineForm) return;
    inlineForm.hidden = !inlineForm.hidden;
    if (toggleBtn) toggleBtn.setAttribute("aria-expanded", String(!inlineForm.hidden));
    if (!inlineForm.hidden) {
      const isFree = currentState?.pomodoro?.mode === "freeFocus";
      document.getElementById(isFree ? "inline-free-hours" : "inline-pomo-focus")?.focus();
    }
  };

  toggleBtn?.addEventListener("click", toggleInlineEditor);
  clockBtn?.addEventListener("click", toggleInlineEditor);
  cancelBtn?.addEventListener("click", () => {
    if (inlineForm) inlineForm.hidden = true;
    if (toggleBtn) toggleBtn.setAttribute("aria-expanded", "false");
  });

  // Inline Pomodoro presets (Hoy)
  document.querySelectorAll(".js-pomo-preset").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const f = Number(btn.dataset.focus);
      const s = Number(btn.dataset.short);
      const l = Number(btn.dataset.long);
      document.getElementById("inline-pomo-focus").value = String(f);
      document.getElementById("inline-pomo-short").value = String(s);
      document.getElementById("inline-pomo-long").value = String(l);
      await applyPomodoroDurations({ focusMinutes: f, shortBreakMinutes: s, longBreakMinutes: l });
      if (inlineForm) inlineForm.hidden = true;
      if (toggleBtn) toggleBtn.setAttribute("aria-expanded", "false");
    });
  });

  // Quick Free Focus presets (Hoy strip & inline editor)
  document.querySelectorAll(".js-free-preset").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const totalMins = Math.max(1, Number(btn.dataset.minutes) || 120);
      await applyPomodoroDurations({ freeFocusMinutes: totalMins });
      if (inlineForm) inlineForm.hidden = true;
      if (toggleBtn) toggleBtn.setAttribute("aria-expanded", "false");
    });
  });

  inlineForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const isFree = currentState?.pomodoro?.mode === "freeFocus";
    if (isFree) {
      const hrs = Math.max(0, Math.min(12, parseInt(document.getElementById("inline-free-hours").value, 10) || 0));
      const mins = Math.max(0, Math.min(59, parseInt(document.getElementById("inline-free-mins").value, 10) || 0));
      const total = Math.max(1, hrs * 60 + mins);
      await applyPomodoroDurations({ freeFocusMinutes: total });
    } else {
      await applyPomodoroDurations({
        focusMinutes: document.getElementById("inline-pomo-focus").value,
        shortBreakMinutes: document.getElementById("inline-pomo-short").value,
        longBreakMinutes: document.getElementById("inline-pomo-long").value,
      });
    }
    inlineForm.hidden = true;
    if (toggleBtn) toggleBtn.setAttribute("aria-expanded", "false");
  });

  // Tiempo view Pomodoro presets & form
  document.querySelectorAll(".js-time-pomo-preset").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const f = Number(btn.dataset.focus);
      const s = Number(btn.dataset.short);
      const l = Number(btn.dataset.long);
      document.getElementById("time-pomo-focus").value = String(f);
      document.getElementById("time-pomo-short").value = String(s);
      document.getElementById("time-pomo-long").value = String(l);
      await applyPomodoroDurations({ focusMinutes: f, shortBreakMinutes: s, longBreakMinutes: l });
    });
  });

  document.getElementById("form-time-pomo-config")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    await applyPomodoroDurations({
      focusMinutes: document.getElementById("time-pomo-focus").value,
      shortBreakMinutes: document.getElementById("time-pomo-short").value,
      longBreakMinutes: document.getElementById("time-pomo-long").value,
    });
  });

  // Tiempo view Free Focus presets & form
  document.querySelectorAll(".js-time-free-preset").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const totalMins = Math.max(1, Number(btn.dataset.minutes) || 120);
      document.getElementById("time-free-hours").value = String(Math.floor(totalMins / 60));
      document.getElementById("time-free-mins").value = String(totalMins % 60);
      await applyPomodoroDurations({ freeFocusMinutes: totalMins });
    });
  });

  document.getElementById("form-time-free-config")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const hrs = Math.max(0, Math.min(12, parseInt(document.getElementById("time-free-hours").value, 10) || 0));
    const mins = Math.max(0, Math.min(59, parseInt(document.getElementById("time-free-mins").value, 10) || 0));
    const total = Math.max(1, hrs * 60 + mins);
    await applyPomodoroDurations({ freeFocusMinutes: total });
  });

  document.getElementById("switch-pomo-chime")?.addEventListener("click", async () => {
    const next = await updateState((s) => {
      s.soundSettings.chimeOnComplete = !(s.soundSettings.chimeOnComplete !== false);
      return s;
    });
    renderAll(next);
  });

  document.getElementById("btn-test-chime")?.addEventListener("click", () => {
    ambientAudio.playCompletionChime();
  });
}

/* -------------------------------------------------------------------------- */
/*  Feature 2: Sidebar Projects & Project Workspace                           */
/* -------------------------------------------------------------------------- */

function bindColorSwatchGroup(container, onSelect) {
  if (!container) return;
  container.addEventListener("click", (e) => {
    const swatch = e.target.closest(".color-swatch");
    if (!swatch) return;
    container.querySelectorAll(".color-swatch").forEach((btn) => {
      btn.setAttribute("aria-checked", String(btn === swatch));
    });
    if (onSelect) onSelect(swatch.dataset.color);
  });
}

function getSelectedSwatchColor(container, fallback = "sage") {
  return container?.querySelector('.color-swatch[aria-checked="true"]')?.dataset.color || fallback;
}

function setSelectedSwatchColor(container, color) {
  if (!container) return;
  container.querySelectorAll(".color-swatch").forEach((btn) => {
    btn.setAttribute("aria-checked", String(btn.dataset.color === color));
  });
}

function bindProjects() {
  const newForm = document.getElementById("form-sidebar-new-project");
  const newNameInput = document.getElementById("input-sidebar-project-name");
  const newSwatches = newForm?.querySelector(".color-swatches");
  const listEl = document.getElementById("sidebar-projects-list");

  const openNewProjectForm = () => {
    if (!newForm) return;
    newForm.hidden = false;
    newNameInput?.focus();
  };

  document.getElementById("btn-sidebar-add-project")?.addEventListener("click", () => {
    if (!newForm) return;
    newForm.hidden = !newForm.hidden;
    if (!newForm.hidden) newNameInput?.focus();
  });

  document.getElementById("btn-cancel-sidebar-project")?.addEventListener("click", () => {
    if (newForm) {
      newForm.hidden = true;
      newForm.reset();
    }
  });

  bindColorSwatchGroup(newSwatches);

  newForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = newNameInput.value.trim();
    if (!name) return;
    const color = getSelectedSwatchColor(newSwatches, "sage");
    const newId = uid("proj");

    const next = await updateState((s) => {
      if (!Array.isArray(s.projects)) s.projects = [];
      s.projects.push({
        id: newId,
        name,
        color,
        description: "",
        createdAt: Date.now(),
      });
      return s;
    });

    newForm.reset();
    newForm.hidden = true;
    activeProjectId = newId;
    renderAll(next);
    openProject(newId);
    showToast(`Proyecto "${name}" creado`);
  });

  // Click project in sidebar
  listEl?.addEventListener("click", (e) => {
    if (e.target.closest(".js-open-new-project")) {
      openNewProjectForm();
      return;
    }
    const itemBtn = e.target.closest(".project-nav-item");
    if (itemBtn) {
      openProject(itemBtn.dataset.projectId);
    }
  });

  // Add task inside active project
  document.getElementById("form-project-task")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!activeProjectId) return;
    const titleInput = document.getElementById("input-project-task-title");
    const prioritySel = document.getElementById("select-project-task-priority");
    const dueInput = document.getElementById("input-project-task-due");
    const title = titleInput.value.trim();
    if (!title) return;

    const next = await updateState((s) => {
      s.tasks.unshift({
        id: uid("task"),
        title,
        completed: false,
        goalId: null,
        projectId: activeProjectId,
        priority: prioritySel.value || "medium",
        dueDate: dueInput.value || null,
        createdAt: Date.now(),
      });
      return s;
    });

    titleInput.value = "";
    dueInput.value = "";
    prioritySel.value = "medium";
    renderAll(next);
  });

  // Project task filters & sort
  document.querySelectorAll(".js-project-filter").forEach((btn) => {
    btn.addEventListener("click", () => {
      projectTaskFilter = btn.dataset.projectFilter;
      document.querySelectorAll(".js-project-filter").forEach((b) => {
        b.setAttribute("aria-pressed", String(b === btn));
      });
      if (currentState) renderProjectView(currentState);
    });
  });

  document.getElementById("select-project-sort")?.addEventListener("change", (e) => {
    projectTaskSort = e.target.value;
    if (currentState) renderProjectView(currentState);
  });

  // Edit project
  const editForm = document.getElementById("form-edit-project");
  const editSwatches = document.getElementById("edit-project-swatches");
  bindColorSwatchGroup(editSwatches);

  document.getElementById("btn-edit-project")?.addEventListener("click", () => {
    const project = currentState?.projects?.find((p) => p.id === activeProjectId);
    if (!project || !editForm) return;
    if (!editForm.hidden) {
      editForm.hidden = true;
      return;
    }
    document.getElementById("input-edit-project-name").value = project.name || "";
    document.getElementById("input-edit-project-desc").value = project.description || "";
    setSelectedSwatchColor(editSwatches, project.color || "sage");
    editForm.hidden = false;
    document.getElementById("input-edit-project-name").focus();
  });

  document.getElementById("btn-cancel-edit-project")?.addEventListener("click", () => {
    if (editForm) editForm.hidden = true;
  });

  editForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!activeProjectId) return;
    const name = document.getElementById("input-edit-project-name").value.trim();
    const description = document.getElementById("input-edit-project-desc").value.trim();
    const color = getSelectedSwatchColor(editSwatches, "sage");
    if (!name) return;

    const next = await updateState((s) => {
      const p = (s.projects || []).find((item) => item.id === activeProjectId);
      if (p) {
        p.name = name;
        p.description = description;
        p.color = color;
      }
      return s;
    });

    editForm.hidden = true;
    renderAll(next);
    showToast("Proyecto actualizado");
  });

  // Delete project (keeps tasks unlinked in Metas y tareas + Undo toast)
  document.getElementById("btn-delete-project")?.addEventListener("click", async () => {
    if (!activeProjectId) return;
    const deletedId = activeProjectId;
    let removedProject = null;
    let removedIndex = -1;
    const affectedTaskIds = [];

    const next = await updateState((s) => {
      removedIndex = (s.projects || []).findIndex((p) => p.id === deletedId);
      if (removedIndex !== -1) {
        removedProject = structuredClone(s.projects[removedIndex]);
        s.projects.splice(removedIndex, 1);
      }
      s.tasks.forEach((t) => {
        if (t.projectId === deletedId) {
          affectedTaskIds.push(t.id);
          t.projectId = null;
        }
      });
      return s;
    });
    activeProjectId = next.projects[0]?.id || null;
    renderAll(next);
    if (activeProjectId) {
      openProject(activeProjectId);
    } else {
      setView("today");
    }
    if (removedProject) {
      showToast(`Proyecto "${removedProject.name}" eliminado`, {
        onUndo: async () => {
          const restored = await updateState((s) => {
            if (!Array.isArray(s.projects)) s.projects = [];
            if (!s.projects.some((p) => p.id === removedProject.id)) {
              const idx = Math.min(Math.max(0, removedIndex), s.projects.length);
              s.projects.splice(idx, 0, removedProject);
            }
            const idSet = new Set(affectedTaskIds);
            s.tasks.forEach((t) => {
              if (idSet.has(t.id)) t.projectId = removedProject.id;
            });
            return s;
          });
          renderAll(restored);
          openProject(removedProject.id);
        },
      });
    }
  });
}

/* -------------------------------------------------------------------------- */
/*  Feature 3: Import & Export Tabs / URL Lists                               */
/* -------------------------------------------------------------------------- */

function findMatchingGroupLocal(groups, domain) {
  if (!domain) return null;
  for (const group of groups) {
    if (group.id === "grp_inbox") continue;
    const match = (group.domains || []).some((d) => domain === d || domain.endsWith(`.${d}`));
    if (match) return group;
  }
  return null;
}

function buildExportOutput(state, scope, format) {
  const groups =
    scope === "__all__" ? state.groups || [] : (state.groups || []).filter((g) => g.id === scope);
  const allTabs = groups.flatMap((g) => g.tabs || []);

  if (format === "json") {
    const payload = {
      source: "Organizate",
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      groups: groups.map((g) => ({
        id: g.id,
        name: g.name,
        color: g.color || "slate",
        domains: g.domains || [],
        tabs: (g.tabs || []).map((t) => ({
          title: t.title,
          url: t.url,
          savedAt: t.savedAt || Date.now(),
        })),
      })),
    };
    return {
      text: JSON.stringify(payload, null, 2),
      ext: "json",
      mime: "application/json",
      count: allTabs.length,
      groupCount: groups.length,
    };
  }

  const lines = [];
  for (const g of groups) {
    for (const t of g.tabs || []) {
      if (format === "urls") {
        lines.push(t.url);
      } else {
        lines.push(`${t.url} | ${t.title || extractDomain(t.url) || t.url}`);
      }
    }
  }
  return {
    text: lines.join("\n"),
    ext: "txt",
    mime: "text/plain",
    count: allTabs.length,
    groupCount: groups.length,
  };
}

function refreshIoPanelOptions(state) {
  const card = document.getElementById("card-tabs-io");
  if (card && card.classList.contains("is-collapsed")) return;

  const importGroupSel = document.getElementById("select-import-group");
  const exportScopeSel = document.getElementById("select-export-scope");
  if (!importGroupSel || !exportScopeSel) return;

  const groups = state.groups || [];
  const prevImport = importGroupSel.value;
  importGroupSel.innerHTML =
    `<option value="__auto__">Auto-agrupar por dominio</option>` +
    groups.map((g) => `<option value="${escapeHtml(g.id)}">${escapeHtml(g.name)}</option>`).join("") +
    `<option value="__new__">+ Crear nuevo grupo...</option>`;
  if (["__auto__", "__new__"].includes(prevImport) || groups.some((g) => g.id === prevImport)) {
    importGroupSel.value = prevImport;
  }

  const prevExport = exportScopeSel.value;
  exportScopeSel.innerHTML =
    `<option value="__all__">Todos los grupos (${groups.length})</option>` +
    groups
      .map((g) => `<option value="${escapeHtml(g.id)}">${escapeHtml(g.name)} (${(g.tabs || []).length})</option>`)
      .join("");
  if (prevExport === "__all__" || groups.some((g) => g.id === prevExport)) {
    exportScopeSel.value = prevExport;
  }

  const exportPane = document.getElementById("io-pane-export");
  if (exportPane && !exportPane.hidden) {
    updateExportPreview();
  }
}

function updateExportPreview() {
  if (!currentState) return;
  const scope = document.getElementById("select-export-scope")?.value || "__all__";
  const format = document.getElementById("select-export-format")?.value || "onetab";
  const preview = document.getElementById("output-export-preview");
  const summary = document.getElementById("export-summary-label");
  if (!preview || !summary) return;

  const out = buildExportOutput(currentState, scope, format);
  preview.value = out.text;
  summary.textContent = `${out.count} pestañas · ${out.groupCount} ${out.groupCount === 1 ? "grupo" : "grupos"}`;
}

function bindTabsImportExport() {
  const card = document.getElementById("card-tabs-io");
  const toggleBtn = document.getElementById("btn-toggle-io-tabs");
  if (!card || !toggleBtn) return;

  toggleBtn.addEventListener("click", () => {
    const opened = toggleCollapsibleCard(card);
    if (opened && currentState) {
      refreshIoPanelOptions(currentState);
    }
  });

  // Switch Import / Export tabs
  document.querySelectorAll(".js-io-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tab = btn.dataset.ioTab;
      document.querySelectorAll(".js-io-tab").forEach((b) => {
        b.setAttribute("aria-selected", String(b === btn));
      });
      document.getElementById("io-pane-import").hidden = tab !== "import";
      document.getElementById("io-pane-export").hidden = tab !== "export";
      if (tab === "export") updateExportPreview();
    });
  });

  // Switch Import mode (URLs vs File)
  document.querySelectorAll(".js-import-mode").forEach((btn) => {
    btn.addEventListener("click", () => {
      const mode = btn.dataset.importMode;
      document.querySelectorAll(".js-import-mode").forEach((b) => {
        b.setAttribute("aria-pressed", String(b === btn));
      });
      document.getElementById("import-mode-urls").hidden = mode !== "urls";
      document.getElementById("import-mode-file").hidden = mode !== "file";
    });
  });

  // Paste URLs live counter
  const urlsTextarea = document.getElementById("input-import-urls");
  const urlsCounter = document.getElementById("import-urls-counter");
  const importGroupSel = document.getElementById("select-import-group");
  const newGroupWrap = document.getElementById("import-new-group-wrap");
  const newGroupNameInput = document.getElementById("input-import-new-group");

  urlsTextarea?.addEventListener("input", () => {
    const parsed = parseUrlList(urlsTextarea.value);
    if (urlsCounter) {
      const existingKeys = new Set();
      for (const g of currentState?.groups || []) {
        for (const t of g.tabs || []) {
          const k = canonicalizeUrl(t.url);
          if (k) existingKeys.add(k);
        }
      }
      const seenBatch = new Set();
      let dupCount = 0;
      for (const item of parsed) {
        const k = canonicalizeUrl(item.url);
        if (k && (existingKeys.has(k) || seenBatch.has(k))) {
          dupCount += 1;
        } else if (k) {
          seenBatch.add(k);
        }
      }
      const base = `${parsed.length} ${parsed.length === 1 ? "URL detectada" : "URLs detectadas"}`;
      urlsCounter.textContent = dupCount > 0 ? `${base} · ${dupCount} repetidas` : base;
    }
  });

  importGroupSel?.addEventListener("change", () => {
    const isNew = importGroupSel.value === "__new__";
    if (newGroupWrap) newGroupWrap.hidden = !isNew;
    if (isNew) newGroupNameInput?.focus();
  });

  document.getElementById("btn-run-import-urls")?.addEventListener("click", async () => {
    const items = parseUrlList(urlsTextarea.value);
    if (items.length === 0) {
      showToast("No se detectaron URLs válidas");
      return;
    }

    const choice = importGroupSel.value;
    const customGroupName = newGroupNameInput?.value.trim() || "";
    if (choice === "__new__" && !customGroupName) {
      showToast("Escribe un nombre para el nuevo grupo");
      newGroupNameInput?.focus();
      return;
    }

    let added = 0;
    let duplicates = 0;

    const next = await updateState((s) => {
      const existingUrls = new Set();
      for (const g of s.groups) {
        for (const t of g.tabs || []) {
          const k = canonicalizeUrl(t.url);
          if (k) existingUrls.add(k);
        }
      }

      let targetGroup = null;
      if (choice === "__new__") {
        targetGroup = {
          id: uid("grp"),
          name: customGroupName,
          color: "slate",
          domains: [],
          tabs: [],
          createdAt: Date.now(),
        };
        s.groups.push(targetGroup);
      } else if (choice !== "__auto__") {
        targetGroup = s.groups.find((g) => g.id === choice) || null;
      }

      const inbox = s.groups.find((g) => g.id === "grp_inbox") || s.groups[0];
      const now = Date.now();

      for (const item of items) {
        const canonical = canonicalizeUrl(item.url);
        if (canonical && existingUrls.has(canonical)) {
          duplicates += 1;
          continue;
        }
        let dest = targetGroup;
        if (!dest) {
          const domain = extractDomain(item.url);
          dest = findMatchingGroupLocal(s.groups, domain) || inbox;
        }
        dest.tabs.unshift({
          id: uid("tab"),
          title: item.title || extractDomain(item.url) || item.url,
          url: item.url,
          savedAt: now,
        });
        if (canonical) existingUrls.add(canonical);
        added += 1;
      }
      return s;
    });

    urlsTextarea.value = "";
    if (urlsCounter) urlsCounter.textContent = "0 URLs detectadas";
    if (newGroupNameInput) newGroupNameInput.value = "";
    toggleCollapsibleCard(card, false);
    renderAll(next);

    if (added === 0 && duplicates > 0) {
      showToast(`Todas ya existían (${duplicates} duplicadas)`);
    } else if (duplicates > 0) {
      showToast(`${added} URLs importadas · ${duplicates} duplicadas omitidas`);
    } else {
      showToast(`${added} URLs importadas`);
    }
  });

  // File import (.json or .txt)
  const fileInput = document.getElementById("input-import-file");
  const fileSummary = document.getElementById("import-file-summary");
  const runFileBtn = document.getElementById("btn-run-import-file");
  const strategySel = document.getElementById("select-import-strategy");

  const resetReplaceConfirm = () => {
    awaitingReplaceConfirm = false;
    clearTimeout(confirmReplaceTimer);
    if (runFileBtn) {
      runFileBtn.classList.remove("btn-danger");
      runFileBtn.classList.add("btn-primary");
      runFileBtn.innerHTML = `${icon("upload")}<span>Importar archivo</span>`;
    }
  };

  strategySel?.addEventListener("change", resetReplaceConfirm);

  fileInput?.addEventListener("change", async () => {
    resetReplaceConfirm();
    const file = fileInput.files?.[0];
    pendingImportFileData = null;
    if (!file) {
      if (runFileBtn) runFileBtn.disabled = true;
      return;
    }

    try {
      const text = await file.text();
      if (file.name.toLowerCase().endsWith(".json") || text.trim().startsWith("{") || text.trim().startsWith("[")) {
        const parsed = JSON.parse(text);
        const groupsArr = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.groups) ? parsed.groups : null;
        if (!groupsArr) {
          throw new Error("Formato JSON no reconocido");
        }
        const tabCount = groupsArr.reduce((acc, g) => acc + (Array.isArray(g.tabs) ? g.tabs.length : 0), 0);
        pendingImportFileData = { kind: "json", groups: groupsArr };
        fileSummary.textContent = `Respaldo JSON válido: ${groupsArr.length} grupos · ${tabCount} pestañas.`;
        runFileBtn.disabled = false;
      } else {
        const urls = parseUrlList(text);
        if (urls.length === 0) {
          throw new Error("No se encontraron URLs válidas en el archivo");
        }
        pendingImportFileData = { kind: "urls", items: urls, filename: file.name };
        fileSummary.textContent = `Lista de texto detectada: ${urls.length} URLs válidas.`;
        runFileBtn.disabled = false;
      }
    } catch (err) {
      pendingImportFileData = null;
      fileSummary.textContent = `Error al leer archivo: ${err?.message || "formato inválido"}`;
      runFileBtn.disabled = true;
    }
  });

  runFileBtn?.addEventListener("click", async () => {
    if (!pendingImportFileData) return;
    const strategy = strategySel?.value || "merge";

    // Two-step inline confirmation before overwriting existing groups
    if (pendingImportFileData.kind === "json" && strategy === "replace" && !awaitingReplaceConfirm) {
      awaitingReplaceConfirm = true;
      runFileBtn.classList.remove("btn-primary");
      runFileBtn.classList.add("btn-danger");
      runFileBtn.innerHTML = `${icon("upload")}<span>¿Confirmar reemplazo?</span>`;
      clearTimeout(confirmReplaceTimer);
      confirmReplaceTimer = setTimeout(resetReplaceConfirm, 5000);
      return;
    }

    resetReplaceConfirm();
    let added = 0;
    let duplicates = 0;

    const next = await updateState((s) => {
      if (pendingImportFileData.kind === "urls") {
        const existingUrls = new Set();
        for (const g of s.groups) {
          for (const t of g.tabs || []) {
            const k = canonicalizeUrl(t.url);
            if (k) existingUrls.add(k);
          }
        }
        const inbox = s.groups.find((g) => g.id === "grp_inbox") || s.groups[0];
        const now = Date.now();
        for (const item of pendingImportFileData.items) {
          const canonical = canonicalizeUrl(item.url);
          if (canonical && existingUrls.has(canonical)) {
            duplicates += 1;
            continue;
          }
          const dest = findMatchingGroupLocal(s.groups, extractDomain(item.url)) || inbox;
          dest.tabs.unshift({
            id: uid("tab"),
            title: item.title,
            url: item.url,
            savedAt: now,
          });
          if (canonical) existingUrls.add(canonical);
          added += 1;
        }
        return s;
      }

      // JSON groups import
      const incoming = pendingImportFileData.groups;
      if (strategy === "replace") {
        const rebuilt = [];
        const seenUrls = new Set();
        for (const g of incoming) {
          const validTabs = [];
          for (const t of g.tabs || []) {
            const url = normalizeUrl(t.url);
            const canonical = canonicalizeUrl(url);
            if (!isValidWebUrl(url) || (canonical && seenUrls.has(canonical))) {
              if (isValidWebUrl(url)) duplicates += 1;
              continue;
            }
            if (canonical) seenUrls.add(canonical);
            validTabs.push({
              id: uid("tab"),
              title: String(t.title || extractDomain(url) || url),
              url,
              savedAt: t.savedAt || Date.now(),
            });
            added += 1;
          }
          rebuilt.push({
            id: g.id === "grp_inbox" ? "grp_inbox" : uid("grp"),
            name: String(g.name || "Grupo importado").slice(0, 40),
            color: ["slate", "sage", "ochre", "lavender", "clay"].includes(g.color) ? g.color : "slate",
            domains: Array.isArray(g.domains) ? g.domains.map((d) => extractDomain(d)).filter(Boolean) : [],
            tabs: validTabs,
            createdAt: Date.now(),
          });
        }
        if (!rebuilt.some((g) => g.id === "grp_inbox")) {
          rebuilt.unshift({
            id: "grp_inbox",
            name: "Pestañas guardadas",
            color: "slate",
            domains: [],
            tabs: [],
            createdAt: Date.now(),
          });
        }
        s.groups = rebuilt;
        return s;
      }

      // Merge without duplicates (canonical URL matching)
      const existingUrls = new Set();
      for (const g of s.groups) {
        for (const t of g.tabs || []) {
          const k = canonicalizeUrl(t.url);
          if (k) existingUrls.add(k);
        }
      }

      for (const g of incoming) {
        let dest =
          (g.id && s.groups.find((eg) => eg.id === g.id)) ||
          s.groups.find((eg) => eg.name.toLowerCase() === String(g.name || "").trim().toLowerCase());

        if (!dest) {
          dest = {
            id: uid("grp"),
            name: String(g.name || "Grupo importado").slice(0, 40),
            color: ["slate", "sage", "ochre", "lavender", "clay"].includes(g.color) ? g.color : "slate",
            domains: Array.isArray(g.domains) ? g.domains.map((d) => extractDomain(d)).filter(Boolean) : [],
            tabs: [],
            createdAt: Date.now(),
          };
          s.groups.push(dest);
        }

        for (const t of g.tabs || []) {
          const url = normalizeUrl(t.url);
          if (!isValidWebUrl(url)) continue;
          const canonical = canonicalizeUrl(url);
          if (canonical && existingUrls.has(canonical)) {
            duplicates += 1;
            continue;
          }
          dest.tabs.unshift({
            id: uid("tab"),
            title: String(t.title || extractDomain(url) || url),
            url,
            savedAt: t.savedAt || Date.now(),
          });
          if (canonical) existingUrls.add(canonical);
          added += 1;
        }
      }
      return s;
    });

    pendingImportFileData = null;
    fileInput.value = "";
    fileSummary.textContent = "Selecciona un respaldo .json de Organizate o un archivo .txt con una lista de URLs.";
    runFileBtn.disabled = true;
    toggleCollapsibleCard(card, false);
    renderAll(next);
    showToast(
      duplicates > 0 ? `${added} pestañas importadas · ${duplicates} duplicadas omitidas` : `${added} pestañas importadas`
    );
  });

  // Export controls
  document.getElementById("select-export-scope")?.addEventListener("change", updateExportPreview);
  document.getElementById("select-export-format")?.addEventListener("change", updateExportPreview);

  document.getElementById("btn-copy-export")?.addEventListener("click", async () => {
    const preview = document.getElementById("output-export-preview");
    if (!preview || !preview.value) {
      showToast("No hay pestañas para copiar");
      return;
    }
    try {
      await navigator.clipboard.writeText(preview.value);
      showToast("Copiado al portapapeles");
    } catch {
      preview.select();
      document.execCommand("copy");
      showToast("Copiado al portapapeles");
    }
  });

  document.getElementById("btn-download-export")?.addEventListener("click", () => {
    if (!currentState) return;
    const scope = document.getElementById("select-export-scope")?.value || "__all__";
    const format = document.getElementById("select-export-format")?.value || "onetab";
    const out = buildExportOutput(currentState, scope, format);
    if (!out.text) {
      showToast("No hay pestañas para exportar");
      return;
    }

    const blob = new Blob([out.text], { type: `${out.mime};charset=utf-8` });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `organizate-tabs-${getTodayKey()}.${out.ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(`Exportado (.${out.ext})`);
  });
}

/* -------------------------------------------------------------------------- */
/*  Feature 4: Focus Ambient Sound Module                                     */
/* -------------------------------------------------------------------------- */

function bindSoundModule() {
  const drawer = document.getElementById("sound-config-drawer");
  const expandBtn = document.getElementById("btn-toggle-sound-panel");
  const quickBtn = document.getElementById("btn-sound-quick-toggle");
  const soundGrid = document.getElementById("sound-grid");
  const volSlider = document.getElementById("sound-volume-range");
  const volLabel = document.getElementById("sound-volume-value");
  const syncSwitch = document.getElementById("switch-sound-sync");
  const sidebarPauseBtn = document.getElementById("btn-sidebar-sound-pause");

  expandBtn?.addEventListener("click", () => {
    if (!drawer) return;
    drawer.hidden = !drawer.hidden;
    expandBtn.setAttribute("aria-expanded", String(!drawer.hidden));
  });

  const handleTogglePlay = async () => {
    const active = currentState?.soundSettings?.activeSounds || [];
    if (!ambientAudio.isPlaying && active.length === 0) {
      const next = await updateState((s) => {
        s.soundSettings.activeSounds = ["rain"];
        return s;
      });
      ambientAudio.setActiveSounds(["rain"]);
      ambientAudio.play();
      renderAll(next);
      return;
    }
    ambientAudio.toggle();
    if (currentState) renderSoundUI(currentState);
  };

  quickBtn?.addEventListener("click", handleTogglePlay);
  sidebarPauseBtn?.addEventListener("click", () => {
    ambientAudio.pause();
    if (currentState) renderSoundUI(currentState);
  });

  soundGrid?.addEventListener("click", async (e) => {
    const pill = e.target.closest(".js-toggle-sound");
    if (!pill) return;
    const soundId = pill.dataset.soundId;
    if (!soundId) return;

    let turnedOn = false;
    let remainingCount = 0;

    const next = await updateState((s) => {
      const set = new Set(s.soundSettings.activeSounds || []);
      if (set.has(soundId)) {
        set.delete(soundId);
      } else {
        set.add(soundId);
        turnedOn = true;
      }
      s.soundSettings.activeSounds = [...set];
      remainingCount = s.soundSettings.activeSounds.length;
      return s;
    });

    ambientAudio.setActiveSounds(next.soundSettings.activeSounds);
    if (turnedOn && !ambientAudio.isPlaying) {
      ambientAudio.play();
    } else if (remainingCount === 0 && ambientAudio.isPlaying) {
      ambientAudio.pause();
    }
    renderAll(next);
  });

  let volDebounce = null;
  volSlider?.addEventListener("input", () => {
    const pct = Number(volSlider.value) || 0;
    const vol = pct / 100;
    if (volLabel) volLabel.textContent = `${pct}%`;
    ambientAudio.setVolume(vol);

    const chip = document.getElementById("sound-status-chip");
    if (chip && ambientAudio.isPlaying && currentState) {
      chip.textContent = `${getActiveSoundsSummary(currentState.soundSettings)} · ${pct}%`;
    }

    clearTimeout(volDebounce);
    volDebounce = setTimeout(async () => {
      await updateState((s) => {
        s.soundSettings.volume = vol;
        return s;
      });
    }, 180);
  });

  syncSwitch?.addEventListener("click", async () => {
    const next = await updateState((s) => {
      s.soundSettings.syncWithPomodoro = !s.soundSettings.syncWithPomodoro;
      return s;
    });
    renderAll(next);
    showToast(
      next.soundSettings.syncWithPomodoro
        ? "El sonido seguirá tus bloques de enfoque"
        : "Control manual de sonido activado"
    );
  });

  window.addEventListener("beforeunload", () => {
    ambientAudio.pause();
  });
}

/* -------------------------------------------------------------------------- */
/*  Drag & Drop Task Prioritization                                           */
/* -------------------------------------------------------------------------- */

function bindTaskDragAndDrop() {
  let draggedTaskId = null;
  let dropTargetId = null;
  let dropPosition = "before"; // "before" | "after"

  const clearIndicators = () => {
    document.querySelectorAll(".js-sortable-tasks .list-row").forEach((el) => {
      el.classList.remove("drop-before", "drop-after", "is-dragging");
    });
  };

  document.addEventListener("dragstart", (e) => {
    const row = e.target.closest(".js-sortable-tasks .list-row[draggable='true']");
    if (!row) return;
    draggedTaskId = row.dataset.taskId;
    if (!draggedTaskId) return;
    row.classList.add("is-dragging");
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", draggedTaskId);
    }
  });

  document.addEventListener("dragover", (e) => {
    if (!draggedTaskId) return;
    const row = e.target.closest(".js-sortable-tasks .list-row[data-task-id]");
    if (!row || row.dataset.taskId === draggedTaskId) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "move";

    const rect = row.getBoundingClientRect();
    const pos = e.clientY < rect.top + rect.height / 2 ? "before" : "after";

    if (dropTargetId !== row.dataset.taskId || dropPosition !== pos) {
      document.querySelectorAll(".js-sortable-tasks .drop-before, .js-sortable-tasks .drop-after").forEach((el) => {
        el.classList.remove("drop-before", "drop-after");
      });
      dropTargetId = row.dataset.taskId;
      dropPosition = pos;
      row.classList.add(pos === "before" ? "drop-before" : "drop-after");
    }
  });

  document.addEventListener("drop", async (e) => {
    if (!draggedTaskId) return;
    const list = e.target.closest(".js-sortable-tasks");
    const row = e.target.closest(".js-sortable-tasks .list-row[data-task-id]");
    if (!list || !row) {
      clearIndicators();
      draggedTaskId = null;
      return;
    }
    e.preventDefault();

    const sourceId = draggedTaskId;
    const targetId = row.dataset.taskId;
    const pos = dropPosition;
    clearIndicators();
    draggedTaskId = null;
    dropTargetId = null;

    if (!sourceId || !targetId || sourceId === targetId) return;

    // If reordered inside Project view, switch sort to manual so the new order stays visible
    if (list.dataset.listScope === "project" && projectTaskSort !== "manual") {
      projectTaskSort = "manual";
      const sortSel = document.getElementById("select-project-sort");
      if (sortSel) sortSel.value = "manual";
    }

    const next = await updateState((s) => {
      const fromIdx = s.tasks.findIndex((t) => t.id === sourceId);
      if (fromIdx === -1) return s;
      const [moved] = s.tasks.splice(fromIdx, 1);
      const targetIdx = s.tasks.findIndex((t) => t.id === targetId);
      if (targetIdx === -1) {
        s.tasks.unshift(moved);
      } else {
        const insertAt = pos === "after" ? targetIdx + 1 : targetIdx;
        s.tasks.splice(insertAt, 0, moved);
      }
      return s;
    });

    renderAll(next);
  });

  document.addEventListener("dragend", () => {
    clearIndicators();
    draggedTaskId = null;
    dropTargetId = null;
  });
}

/* -------------------------------------------------------------------------- */
/*  Smart Deduplication & Vertical Interest Organizer                         */
/* -------------------------------------------------------------------------- */

function getCachedDuplicateCount(groups) {
  if (groups === cachedDupRef) return cachedDupCount;
  cachedDupRef = groups;
  cachedDupCount = findDuplicateTabs(groups || []).totalDuplicates;
  return cachedDupCount;
}

function updateDedupeToolbarButton(state) {
  const labelEl = document.getElementById("dedupe-btn-label");
  const countEl = document.getElementById("dedupe-btn-count");
  if (!labelEl || !countEl) return;

  const totalDuplicates = getCachedDuplicateCount(state?.groups || []);
  if (totalDuplicates > 0) {
    labelEl.textContent = "Limpiar duplicados";
    countEl.textContent = String(totalDuplicates);
    countEl.hidden = false;
  } else {
    labelEl.textContent = "Validar duplicados";
    countEl.hidden = true;
  }
}

function renderCustomVerticalsDrawer(state) {
  const drawer = document.getElementById("organizer-custom-drawer");
  const listEl = document.getElementById("custom-verticals-list");
  const toggleBtn = document.getElementById("btn-toggle-custom-verticals");
  const countBadge = document.getElementById("custom-verticals-count");
  if (!drawer || !listEl) return;

  const customVerticals = state?.customVerticals || [];
  if (countBadge) {
    countBadge.textContent = String(customVerticals.length);
    countBadge.hidden = customVerticals.length === 0;
  }
  if (toggleBtn) {
    toggleBtn.setAttribute("aria-expanded", String(organizerCustomOpen));
  }
  drawer.hidden = !organizerCustomOpen;
  if (!organizerCustomOpen) return;

  const closeSvg = icon("close");
  listEl.innerHTML = customVerticals
    .map((cv) => {
      const termsLabel = (cv.terms || []).length ? cv.terms.join(", ") : cv.name;
      return `
        <div class="custom-vertical-row" data-cvert-id="${escapeHtml(cv.id)}">
          <span class="project-dot dot-${escapeHtml(cv.color || "ochre")}"></span>
          <div class="custom-vertical-main">
            <span class="custom-vertical-name">${escapeHtml(cv.name)}</span>
            <span class="custom-vertical-terms font-mono">${escapeHtml(termsLabel)}</span>
          </div>
          <button class="btn btn-icon btn-danger-ghost js-remove-cvert" type="button" aria-label="Eliminar vertical personalizada">${closeSvg}</button>
        </div>
      `;
    })
    .join("");
}

function renderOrganizerPreview(state) {
  const panel = document.getElementById("smart-organizer-panel");
  const listEl = document.getElementById("organizer-proposals-list");
  const summaryEl = document.getElementById("organizer-summary");
  const applyBtn = document.getElementById("btn-apply-organizer");
  const dedupeLabel = document.getElementById("organizer-dedupe-label");
  const dedupeChk = document.getElementById("chk-organizer-dedupe");
  if (!panel || !listEl || !summaryEl || !applyBtn) return;

  panel.hidden = !organizerOpen;
  if (!organizerOpen) return;

  // Sync scope, granularity pills, custom drawer & checkbox
  panel.querySelectorAll(".js-organizer-scope").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(btn.dataset.orgScope === organizerScope));
  });
  panel.querySelectorAll(".js-organizer-granularity").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(btn.dataset.orgGranularity === organizerGranularity));
  });
  if (dedupeChk) dedupeChk.checked = organizerDedupe;
  renderCustomVerticalsDrawer(state);

  const dupInfo = findDuplicateTabs(state?.groups || []);
  if (dedupeLabel) {
    dedupeLabel.textContent =
      dupInfo.totalDuplicates > 0
        ? `Eliminar ${dupInfo.totalDuplicates} ${dupInfo.totalDuplicates === 1 ? "URL repetida" : "URLs repetidas"} al aplicar`
        : "Eliminar duplicados al aplicar (0 detectadas)";
  }

  const plan = buildOrganizationPlan(state?.groups || [], {
    scope: organizerScope,
    dedupe: organizerDedupe,
    granularity: organizerGranularity,
    customVerticals: state?.customVerticals || [],
  });

  if (plan.proposals.length === 0) {
    listEl.innerHTML = `
      <div class="empty-state">
        <strong>${
          plan.totalScanned === 0
            ? "Sin pestañas en este alcance"
            : "Tus pestañas ya están bien organizadas"
        }</strong>
        ${
          plan.totalScanned === 0 && organizerScope === "inbox"
            ? "Prueba cambiando el alcance a «Todas las pestañas» para reorganizar todos tus grupos."
            : plan.removedDuplicates > 0
            ? `No hay cambios de grupo nuevos, pero puedes limpiar ${plan.removedDuplicates} URLs duplicadas.`
            : "No se detectaron nuevos grupos verticales con las URLs actuales."
        }
      </div>
    `;
    const canDedupeOnly = plan.removedDuplicates > 0;
    summaryEl.textContent = canDedupeOnly
      ? `${plan.removedDuplicates} duplicados listos para limpiar`
      : `${plan.totalScanned} pestañas analizadas · sin cambios`;
    applyBtn.disabled = !canDedupeOnly;
    applyBtn.textContent = canDedupeOnly ? `Limpiar ${plan.removedDuplicates} duplicados` : "Aplicar organización";
    return;
  }

  let selectedGroupsCount = 0;
  let selectedTabsCount = 0;

  listEl.innerHTML = plan.proposals
    .map((p) => {
      const checked = !organizerDeselectedKeys.has(p.planKey);
      if (checked) {
        selectedGroupsCount += 1;
        selectedTabsCount += p.movedCount || p.tabs.length;
      }
      const sampleDomains = p.domains.slice(0, 4).join(" · ");
      const extraDomains = p.domains.length > 4 ? ` +${p.domains.length - 4}` : "";
      const countLabel = p.isNew ? p.tabs.length : p.movedCount;
      const customTag = p.isCustom ? `<span class="organizer-tag">Personalizada</span>` : "";
      return `
        <label class="organizer-row">
          <input class="js-organizer-pick" type="checkbox" data-plan-key="${escapeHtml(p.planKey)}" ${
            checked ? "checked" : ""
          } />
          <span class="project-dot dot-${escapeHtml(p.color || "slate")}"></span>
          <div class="organizer-row-main">
            <div class="organizer-row-top">
              <span class="organizer-row-name">${escapeHtml(p.name)}</span>
              ${customTag}
              <span class="organizer-tag">${p.isNew ? "Nuevo grupo" : "Grupo existente"}</span>
              <span class="badge badge-${escapeHtml(p.color || "slate")} font-mono">${countLabel}</span>
            </div>
            <span class="organizer-domains font-mono">${escapeHtml(sampleDomains)}${escapeHtml(extraDomains)}</span>
          </div>
        </label>
      `;
    })
    .join("");

  const parts = [];
  parts.push(`${selectedTabsCount} ${selectedTabsCount === 1 ? "pestaña" : "pestañas"} → ${selectedGroupsCount} ${selectedGroupsCount === 1 ? "grupo" : "grupos"}`);
  if (plan.remainingCount > 0) {
    parts.push(`${plan.remainingCount} sin cambios`);
  }
  if (plan.removedDuplicates > 0) {
    parts.push(`${plan.removedDuplicates} duplicados`);
  }
  summaryEl.textContent = parts.join(" · ");

  const nothingSelected = selectedGroupsCount === 0 && plan.removedDuplicates === 0;
  applyBtn.disabled = nothingSelected;
  applyBtn.textContent =
    selectedGroupsCount > 0
      ? `Aplicar (${selectedGroupsCount} ${selectedGroupsCount === 1 ? "grupo" : "grupos"})`
      : `Limpiar ${plan.removedDuplicates} duplicados`;
}

function bindTabOrganizer() {
  const dedupeBtn = document.getElementById("btn-dedupe-tabs");
  const openBtn = document.getElementById("btn-open-organizer");
  const closeBtn = document.getElementById("btn-close-organizer");
  const cancelBtn = document.getElementById("btn-cancel-organizer");
  const applyBtn = document.getElementById("btn-apply-organizer");
  const panel = document.getElementById("smart-organizer-panel");
  const dedupeChk = document.getElementById("chk-organizer-dedupe");

  dedupeBtn?.addEventListener("click", async () => {
    if (!currentState || organizerBusy) return;
    organizerBusy = true;
    dedupeBtn.disabled = true;
    try {
      const totalTabs = (currentState.groups || []).reduce((acc, g) => acc + (g.tabs?.length || 0), 0);
      const dupCount = getCachedDuplicateCount(currentState.groups || []);
      if (dupCount === 0) {
        showToast(`Todo limpio: 0 URLs repetidas en ${totalTabs} pestañas`);
        return;
      }

      const prevGroups = structuredClone(currentState.groups);
      let removedCount = 0;
      const next = await updateState((s) => {
        const res = deduplicateGroups(s.groups);
        s.groups = res.groups;
        removedCount = res.removedCount;
        return s;
      });
      renderAll(next);
      showToast(`${removedCount} ${removedCount === 1 ? "URL repetida eliminada" : "URLs repetidas eliminadas"}`, {
        duration: 6000,
        onUndo: async () => {
          const restored = await updateState((s) => {
            s.groups = prevGroups;
            return s;
          });
          renderAll(restored);
          showToast("Duplicados restaurados");
        },
      });
    } finally {
      organizerBusy = false;
      dedupeBtn.disabled = false;
    }
  });

  const closeOrganizer = () => {
    organizerOpen = false;
    if (panel) panel.hidden = true;
  };

  openBtn?.addEventListener("click", () => {
    if (!currentState) return;
    if (organizerOpen) {
      closeOrganizer();
      return;
    }
    const inbox = (currentState.groups || []).find((g) => g.id === "grp_inbox");
    organizerScope = (inbox?.tabs?.length || 0) > 0 ? "inbox" : "all";
    organizerDedupe = true;
    organizerDeselectedKeys = new Set();
    organizerOpen = true;
    renderOrganizerPreview(currentState);
  });

  closeBtn?.addEventListener("click", closeOrganizer);
  cancelBtn?.addEventListener("click", closeOrganizer);

  panel?.addEventListener("click", async (e) => {
    const scopeBtn = e.target.closest(".js-organizer-scope");
    if (scopeBtn && currentState) {
      const nextScope = scopeBtn.dataset.orgScope === "all" ? "all" : "inbox";
      if (nextScope !== organizerScope) {
        organizerScope = nextScope;
        organizerDeselectedKeys = new Set();
        renderOrganizerPreview(currentState);
      }
      return;
    }

    const granBtn = e.target.closest(".js-organizer-granularity");
    if (granBtn && currentState) {
      const nextGran = granBtn.dataset.orgGranularity === "detailed" ? "detailed" : "broad";
      if (nextGran !== organizerGranularity) {
        organizerGranularity = nextGran;
        organizerDeselectedKeys = new Set();
        renderOrganizerPreview(currentState);
      }
      return;
    }

    if (e.target.closest("#btn-toggle-custom-verticals") && currentState) {
      organizerCustomOpen = !organizerCustomOpen;
      renderCustomVerticalsDrawer(currentState);
      if (organizerCustomOpen) {
        document.getElementById("input-cvert-name")?.focus();
      }
      return;
    }

    const removeCvertBtn = e.target.closest(".js-remove-cvert");
    if (removeCvertBtn && currentState) {
      const row = removeCvertBtn.closest("[data-cvert-id]");
      const cvertId = row?.dataset.cvertId;
      if (!cvertId) return;
      let removed = null;
      let removedIdx = -1;
      const next = await updateState((s) => {
        if (!Array.isArray(s.customVerticals)) s.customVerticals = [];
        removedIdx = s.customVerticals.findIndex((cv) => cv.id === cvertId);
        if (removedIdx !== -1) {
          removed = structuredClone(s.customVerticals[removedIdx]);
          s.customVerticals.splice(removedIdx, 1);
        }
        return s;
      });
      organizerDeselectedKeys = new Set();
      renderAll(next);
      if (removed) {
        showToast(`Vertical "${removed.name}" eliminada`, {
          onUndo: async () => {
            const restored = await updateState((s) => {
              if (!Array.isArray(s.customVerticals)) s.customVerticals = [];
              if (!s.customVerticals.some((cv) => cv.id === removed.id)) {
                const idx = Math.min(Math.max(0, removedIdx), s.customVerticals.length);
                s.customVerticals.splice(idx, 0, removed);
              }
              return s;
            });
            renderAll(restored);
          },
        });
      }
    }
  });

  document.getElementById("form-custom-vertical")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const nameInput = document.getElementById("input-cvert-name");
    const termsInput = document.getElementById("input-cvert-terms");
    const colorSel = document.getElementById("select-cvert-color");
    const name = nameInput?.value.trim() || "";
    if (!name) return;

    const terms = parseCustomVerticalTerms(termsInput?.value || "");
    const color = colorSel?.value || "ochre";

    const next = await updateState((s) => {
      if (!Array.isArray(s.customVerticals)) s.customVerticals = [];
      const existing = s.customVerticals.find((cv) => cv.name.toLowerCase() === name.toLowerCase());
      if (existing) {
        existing.name = name;
        existing.color = color;
        existing.terms = [...new Set([...(existing.terms || []), ...terms])];
      } else {
        s.customVerticals.push({
          id: uid("cvert"),
          name,
          color,
          terms,
          createdAt: Date.now(),
        });
      }
      return s;
    });

    if (nameInput) nameInput.value = "";
    if (termsInput) termsInput.value = "";
    organizerDeselectedKeys = new Set();
    renderAll(next);
    showToast(`Vertical "${name}" guardada`);
  });

  dedupeChk?.addEventListener("change", () => {
    organizerDedupe = Boolean(dedupeChk.checked);
    if (currentState) renderOrganizerPreview(currentState);
  });

  panel?.addEventListener("change", (e) => {
    const pick = e.target.closest(".js-organizer-pick");
    if (!pick || !currentState) return;
    const key = pick.dataset.planKey;
    if (!key) return;
    if (pick.checked) {
      organizerDeselectedKeys.delete(key);
    } else {
      organizerDeselectedKeys.add(key);
    }
    renderOrganizerPreview(currentState);
  });

  applyBtn?.addEventListener("click", async () => {
    if (!currentState || organizerBusy) return;
    organizerBusy = true;
    applyBtn.disabled = true;
    try {
      const plan = buildOrganizationPlan(currentState.groups || [], {
        scope: organizerScope,
        dedupe: organizerDedupe,
        granularity: organizerGranularity,
        customVerticals: currentState.customVerticals || [],
      });
      const selectedKeys = plan.proposals
        .filter((p) => !organizerDeselectedKeys.has(p.planKey))
        .map((p) => p.planKey);

      if (selectedKeys.length === 0 && plan.removedDuplicates === 0) {
        showToast("No hay cambios seleccionados para aplicar");
        return;
      }

      const prevGroups = structuredClone(currentState.groups);
      let summary = { movedTabs: 0, createdGroups: 0, removedDuplicates: 0 };

      const next = await updateState((s) => {
        const res = applyOrganizationPlan(s.groups, plan, selectedKeys);
        s.groups = res.groups;
        summary = res;
        return s;
      });

      closeOrganizer();
      renderAll(next);

      const msgParts = [];
      if (summary.movedTabs > 0) {
        msgParts.push(
          `${summary.movedTabs} ${summary.movedTabs === 1 ? "pestaña organizada" : "pestañas organizadas"}`
        );
      }
      if (summary.createdGroups > 0) {
        msgParts.push(
          `${summary.createdGroups} ${summary.createdGroups === 1 ? "grupo nuevo" : "grupos nuevos"}`
        );
      }
      if (summary.removedDuplicates > 0) {
        msgParts.push(
          `${summary.removedDuplicates} ${summary.removedDuplicates === 1 ? "duplicado eliminado" : "duplicados eliminados"}`
        );
      }

      showToast(msgParts.join(" · ") || "Organización aplicada", {
        duration: 6000,
        onUndo: async () => {
          const restored = await updateState((s) => {
            s.groups = prevGroups;
            return s;
          });
          renderAll(restored);
          showToast("Organización revertida");
        },
      });
    } finally {
      organizerBusy = false;
      applyBtn.disabled = false;
    }
  });
}

/* -------------------------------------------------------------------------- */
/*  Boot                                                                      */
/* -------------------------------------------------------------------------- */

async function init() {
  mountStaticIcons();
  updateLiveClock();
  bindEvents();
  bindThemeSwitch();
  bindTabPicker();
  bindPomodoroConfig();
  bindProjects();
  bindTabsImportExport();
  bindTabOrganizer();
  bindSoundModule();
  bindTaskDragAndDrop();

  const state = await getState();
  currentState = state;

  const initialHash = window.location.hash.replace(/^#/, "");
  if (initialHash.startsWith("project/")) {
    const pid = initialHash.slice("project/".length);
    if ((state.projects || []).some((p) => p.id === pid)) {
      activeProjectId = pid;
      setView("project", pid);
    } else {
      setView("today");
    }
  } else {
    setView(VIEWS.includes(initialHash) && initialHash !== "project" ? initialHash : "today");
  }

  renderAll(state);

  subscribeState((updated) => scheduleBackgroundRender(updated));

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      updateLiveClock(true);
      if (pendingRenderState) {
        const next = pendingRenderState;
        pendingRenderState = null;
        renderAll(next);
      }
    }
  });

  setInterval(() => {
    updateLiveClock();
    if (currentState?.pomodoro?.status === "running") {
      const formatted = formatTimer(computeRemainingSeconds(currentState.pomodoro));
      const clockEl = document.getElementById("dash-pomo-display");
      clockEl.textContent = formatted;
      clockEl.classList.toggle("is-long", formatted.length > 5);
      document.getElementById("sidebar-pomo-time").textContent = formatted;
    }
  }, 500);
}

init();
