import { getState, sendRuntimeMessage, subscribeState, updateState } from "../shared/storage.js";
import { icon } from "../shared/icons.js";
import {
  escapeHtml,
  extractDomain,
  formatDuration,
  formatFriendlyDate,
  formatTimer,
  getDomainInitial,
  getGreeting,
  getLastNDaysKeys,
  getTodayKey,
  normalizeUrl,
  uid,
} from "../shared/utils.js";

const VIEWS = ["today", "tabs", "tasks", "time", "shield"];

let currentState = null;
let activeView = "today";
let taskFilter = "all";
let timeRange = "today";
let tabSearchQuery = "";
let toastTimer = null;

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

function showToast(msg) {
  const toast = document.getElementById("toast");
  toast.textContent = msg;
  toast.classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("visible"), 2200);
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

function bindTabPicker() {
  const panel = document.getElementById("select-tabs-panel");
  const listEl = document.getElementById("open-tabs-list");
  const groupSelect = document.getElementById("select-tabs-group");
  const toggleBtn = document.getElementById("btn-toggle-select-tabs");
  const newGroupForm = document.getElementById("form-new-group");
  if (!panel || !listEl || !groupSelect || !toggleBtn) return;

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
          <span class="fav-badge-letter">${escapeHtml(getDomainInitial(t.domain || t.url))}</span>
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
    groupSelect.innerHTML =
      `<option value="__auto__">Auto-agrupar por dominio</option>` +
      groups.map((g) => `<option value="${escapeHtml(g.id)}">${escapeHtml(g.name)}</option>`).join("");
  };

  const openPanel = async () => {
    if (newGroupForm) newGroupForm.hidden = true;
    populateGroups();
    listEl.innerHTML = `<li class="empty-state">Cargando pestañas abiertas…</li>`;
    panel.hidden = false;
    const res = await sendRuntimeMessage({ type: "LIST_OPEN_TABS" });
    if (!res?.ok) {
      listEl.innerHTML = `<li class="empty-state">Disponible al cargar la extensión en Chrome.</li>`;
      return;
    }
    renderList(res.tabs || []);
  };

  toggleBtn.addEventListener("click", () => {
    if (panel.hidden) openPanel();
    else panel.hidden = true;
  });

  document.getElementById("btn-cancel-select-tabs").addEventListener("click", () => {
    panel.hidden = true;
  });

  document.getElementById("btn-select-all-tabs").addEventListener("click", () => {
    listEl.querySelectorAll(".tab-pick").forEach((cb) => (cb.checked = true));
  });

  document.getElementById("btn-select-none-tabs").addEventListener("click", () => {
    listEl.querySelectorAll(".tab-pick").forEach((cb) => (cb.checked = false));
  });

  document.getElementById("btn-save-selected-tabs").addEventListener("click", async () => {
    const ids = [...listEl.querySelectorAll(".tab-pick:checked")]
      .map((cb) => Number(cb.dataset.tabId))
      .filter((n) => Number.isFinite(n));
    if (!ids.length) {
      showToast("Marcá al menos una pestaña");
      return;
    }
    const choice = groupSelect.value;
    const payload =
      choice === "__auto__"
        ? { type: "COLLAPSE_SELECTED", tabIds: ids, autoGroup: true }
        : { type: "COLLAPSE_SELECTED", tabIds: ids, targetGroupId: choice, autoGroup: false };
    const res = await sendRuntimeMessage(payload);
    panel.hidden = true;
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

function setView(viewName) {
  const next = VIEWS.includes(viewName) ? viewName : "today";
  activeView = next;

  VIEWS.forEach((name) => {
    const sec = document.getElementById(`view-${name}`);
    if (sec) sec.hidden = name !== next;
  });

  document.querySelectorAll(".nav-item").forEach((btn) => {
    if (btn.dataset.view === next) {
      btn.setAttribute("aria-current", "page");
    } else {
      btn.removeAttribute("aria-current");
    }
  });

  if (window.location.hash !== `#${next}`) {
    history.replaceState(null, "", `#${next}`);
  }

  if (next === "time") {
    sendRuntimeMessage({ type: "FLUSH_TIME" }).then(() => {
      if (currentState) renderTimeView(currentState);
    });
  }
}

function updateLiveClock() {
  const now = new Date();
  const dateEl = document.getElementById("today-date");
  const greetEl = document.getElementById("today-greeting");
  const clockEl = document.getElementById("live-clock");

  if (dateEl) dateEl.textContent = formatFriendlyDate(now);
  if (greetEl) greetEl.textContent = getGreeting(now);
  if (clockEl) {
    const hh = String(now.getHours()).padStart(2, "0");
    const mm = String(now.getMinutes()).padStart(2, "0");
    clockEl.textContent = `${hh}:${mm}`;
  }
}

/* -------------------------------------------------------------------------- */
/*  Renderers                                                                 */
/* -------------------------------------------------------------------------- */

function renderSidebar(state) {
  const savedTabsTotal = state.groups.reduce((acc, g) => acc + (g.tabs?.length || 0), 0);
  const pendingTasksTotal = state.tasks.filter((t) => !t.completed).length;

  document.getElementById("nav-tabs-count").textContent = String(savedTabsTotal);
  document.getElementById("nav-tasks-count").textContent = String(pendingTasksTotal);

  const pill = document.getElementById("sidebar-pomo-pill");
  const pillTime = document.getElementById("sidebar-pomo-time");
  if (state.pomodoro.status === "running") {
    pill.hidden = false;
    pillTime.textContent = formatTimer(computeRemainingSeconds(state.pomodoro));
  } else {
    pill.hidden = true;
  }
}

function renderTodayView(state) {
  // Daily Goal
  const goalInput = document.getElementById("dash-daily-goal");
  const goalBtn = document.getElementById("dash-toggle-goal");
  if (document.activeElement !== goalInput) {
    goalInput.value = state.dailyGoal.text || "";
  }
  goalInput.classList.toggle("done", Boolean(state.dailyGoal.completed && state.dailyGoal.text));
  goalBtn.setAttribute("aria-checked", String(Boolean(state.dailyGoal.completed)));
  goalBtn.innerHTML = state.dailyGoal.completed ? icon("check") : "";

  // Pomodoro
  const { pomodoro } = state;
  document.querySelectorAll("#view-today .mode-tab").forEach((btn) => {
    btn.setAttribute("aria-selected", String(btn.dataset.mode === pomodoro.mode));
  });
  document.getElementById("dash-pomo-sessions").textContent = `${pomodoro.completedSessionsToday} bloques`;
  document.getElementById("dash-pomo-display").textContent = formatTimer(computeRemainingSeconds(pomodoro));

  const running = pomodoro.status === "running";
  document.getElementById("dash-pomo-icon").innerHTML = icon(running ? "pause" : "play");
  document.getElementById("dash-pomo-label").textContent = running ? "Pausar" : "Iniciar enfoque";

  const quickBlocker = document.getElementById("dash-quick-blocker");
  quickBlocker.setAttribute("aria-checked", String(state.blockerSettings.enabled));

  // Pending Tasks (max 5 on Home)
  const taskList = document.getElementById("today-task-list");
  const pending = state.tasks.filter((t) => !t.completed).slice(0, 5);
  if (pending.length === 0) {
    taskList.innerHTML = `<li class="empty-state"><strong>Todo al día</strong>Añade una nueva tarea para comenzar.</li>`;
  } else {
    taskList.innerHTML = pending
      .map(
        (task) => `
        <li class="list-row" data-task-id="${escapeHtml(task.id)}">
          <button class="check-btn js-toggle-task" role="checkbox" aria-checked="false" type="button" aria-label="Completar tarea"></button>
          <div class="list-row-main">
            <span class="list-row-title">${escapeHtml(task.title)}</span>
          </div>
          <button class="btn btn-icon btn-danger-ghost js-delete-task" type="button" aria-label="Eliminar tarea">${icon("close")}</button>
        </li>
      `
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
          <span class="fav-badge-letter">${escapeHtml(getDomainInitial(fav.url))}</span>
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
  const container = document.getElementById("groups-container");
  const query = tabSearchQuery.trim().toLowerCase();

  const groupOptionsHtml = state.groups
    .map((g) => `<option value="${escapeHtml(g.id)}">${escapeHtml(g.name)}</option>`)
    .join("");

  container.innerHTML = state.groups
    .map((group) => {
      const filteredTabs = (group.tabs || []).filter((t) => {
        if (!query) return true;
        return (
          (t.title || "").toLowerCase().includes(query) ||
          (t.url || "").toLowerCase().includes(query)
        );
      });

      const domainsLabel =
        group.domains && group.domains.length > 0
          ? `<span class="group-domains-hint font-mono">${escapeHtml(group.domains.slice(0, 3).join(" · "))}</span>`
          : "";

      const tabsHtml =
        filteredTabs.length === 0
          ? `<div class="empty-state">${
              query ? "Sin coincidencias en este grupo." : "Sin pestañas guardadas en este grupo."
            }</div>`
          : `<ul class="clean-list">${filteredTabs
              .map(
                (tab) => `
                <li class="list-row" data-group-id="${escapeHtml(group.id)}" data-tab-id="${escapeHtml(tab.id)}">
                  <span class="fav-badge-letter">${escapeHtml(getDomainInitial(tab.url))}</span>
                  <div class="list-row-main">
                    <a class="list-row-title" href="${escapeHtml(tab.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(tab.title)}</a>
                    <span class="list-row-sub font-mono">${escapeHtml(extractDomain(tab.url))}</span>
                  </div>
                  <div class="tab-row-actions">
                    <select class="move-select js-move-tab" aria-label="Mover a otro grupo">
                      ${groupOptionsHtml.replace(
                        `value="${escapeHtml(group.id)}"`,
                        `value="${escapeHtml(group.id)}" selected`
                      )}
                    </select>
                    <button class="btn btn-icon btn-danger-ghost js-remove-tab" type="button" aria-label="Eliminar pestaña">${icon("close")}</button>
                  </div>
                </li>
              `
              )
              .join("")}</ul>`;

      const isCollapsed = collapsedGroups.has(group.id);

      return `
        <article class="surface group-block${isCollapsed ? " is-collapsed" : ""}" data-group-id="${escapeHtml(group.id)}">
          <div class="group-head">
            <div class="group-head-left">
              <button class="group-toggle js-group-toggle" type="button" aria-expanded="${!isCollapsed}" aria-label="Expandir o contraer grupo">${icon("chevron")}</button>
              <div class="group-title-wrap">
                <h2 class="group-name">${escapeHtml(group.name)}</h2>
                <span class="badge badge-${escapeHtml(group.color || "slate")} font-mono">${filteredTabs.length}</span>
                ${domainsLabel}
              </div>
            </div>
            <div class="group-actions">
              <button class="btn btn-secondary btn-sm js-restore-group" type="button" ${
                group.tabs.length === 0 ? "disabled" : ""
              }>Abrir todo</button>
              ${
                group.id !== "grp_inbox"
                  ? `<button class="btn btn-icon btn-danger-ghost js-delete-group" type="button" aria-label="Eliminar grupo">${icon("trash")}</button>`
                  : ""
              }
            </div>
          </div>
          <div class="group-body">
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

  // Sync Goal selector for new tasks
  const goalSelect = document.getElementById("select-task-goal");
  const prevVal = goalSelect.value;
  goalSelect.innerHTML =
    `<option value="">Sin meta vinculada</option>` +
    state.goals.map((g) => `<option value="${escapeHtml(g.id)}">${escapeHtml(g.title)}</option>`).join("");
  if (state.goals.some((g) => g.id === prevVal)) {
    goalSelect.value = prevVal;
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
      .map((task) => {
        const linkedGoal = state.goals.find((g) => g.id === task.goalId);
        return `
          <li class="list-row" data-task-id="${escapeHtml(task.id)}">
            <button class="check-btn js-toggle-task" role="checkbox" aria-checked="${task.completed}" type="button" aria-label="Completar tarea">
              ${task.completed ? icon("check") : ""}
            </button>
            <div class="list-row-main">
              <span class="list-row-title ${task.completed ? "done" : ""}">${escapeHtml(task.title)}</span>
              ${linkedGoal ? `<span class="list-row-sub">Meta: ${escapeHtml(linkedGoal.title)}</span>` : ""}
            </div>
            <button class="btn btn-icon btn-danger-ghost js-delete-task" type="button" aria-label="Eliminar tarea">${icon("trash")}</button>
          </li>
        `;
      })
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
          <span class="fav-badge-letter">${escapeHtml(getDomainInitial(domain))}</span>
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
}

function renderShieldView(state) {
  const { blockerSettings, blockedSites, favorites } = state;
  document.getElementById("shield-master-switch").setAttribute("aria-checked", String(blockerSettings.enabled));
  document.getElementById("shield-focus-only-switch").setAttribute("aria-checked", String(blockerSettings.onlyDuringFocus));

  const badge = document.getElementById("shield-status-badge");
  if (!blockerSettings.enabled) {
    badge.className = "badge badge-neutral";
    badge.textContent = "Inactivo";
  } else if (blockerSettings.onlyDuringFocus && !(state.pomodoro.status === "running" && state.pomodoro.mode === "focus")) {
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
          <span class="fav-badge-letter">${escapeHtml(getDomainInitial(fav.url))}</span>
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

function renderAll(state) {
  currentState = state;
  renderSidebar(state);
  renderTodayView(state);
  renderTabsView(state);
  renderTasksView(state);
  renderTimeView(state);
  renderShieldView(state);
}

/* -------------------------------------------------------------------------- */
/*  Event Binding                                                             */
/* -------------------------------------------------------------------------- */

function bindEvents() {
  // Navigation
  document.querySelectorAll(".nav-item").forEach((btn) => {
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

  // Daily goal
  let goalDebounce = null;
  document.getElementById("dash-daily-goal").addEventListener("input", (e) => {
    clearTimeout(goalDebounce);
    goalDebounce = setTimeout(async () => {
      const text = e.target.value.trim();
      const next = await updateState((s) => {
        s.dailyGoal = { date: getTodayKey(), text, completed: text ? s.dailyGoal.completed : false };
        return s;
      });
      renderAll(next);
    }, 240);
  });

  document.getElementById("dash-toggle-goal").addEventListener("click", async () => {
    if (!currentState?.dailyGoal?.text) return;
    const next = await updateState((s) => {
      s.dailyGoal.completed = !s.dailyGoal.completed;
      return s;
    });
    renderAll(next);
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
          const mins =
            mode === "shortBreak"
              ? s.pomodoro.shortBreakMinutes
              : mode === "longBreak"
              ? s.pomodoro.longBreakMinutes
              : s.pomodoro.focusMinutes;
          s.pomodoro.remainingSeconds = mins * 60;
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
        const mins =
          s.pomodoro.mode === "shortBreak"
            ? s.pomodoro.shortBreakMinutes
            : s.pomodoro.mode === "longBreak"
            ? s.pomodoro.longBreakMinutes
            : s.pomodoro.focusMinutes;
        s.pomodoro.status = "idle";
        s.pomodoro.endTime = null;
        s.pomodoro.remainingSeconds = mins * 60;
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
      s.tasks.unshift({ id: uid("task"), title, completed: false, goalId: null, createdAt: Date.now() });
      return s;
    });
    input.value = "";
    renderAll(next);
  });

  document.getElementById("form-full-task").addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = document.getElementById("input-full-task");
    const goalSelect = document.getElementById("select-task-goal");
    const title = input.value.trim();
    if (!title) return;
    const next = await updateState((s) => {
      s.tasks.unshift({
        id: uid("task"),
        title,
        completed: false,
        goalId: goalSelect.value || null,
        createdAt: Date.now(),
      });
      return s;
    });
    input.value = "";
    renderAll(next);
  });

  // Delegated task actions (both Today and Tasks view)
  document.addEventListener("click", async (e) => {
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

    const delBtn = e.target.closest(".js-delete-task");
    if (delBtn) {
      const id = delBtn.closest("[data-task-id]")?.dataset.taskId;
      if (!id) return;
      const next = await updateState((s) => {
        s.tasks = s.tasks.filter((item) => item.id !== id);
        return s;
      });
      renderAll(next);
    }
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
    renderTabsView(currentState);
  });

  const newGroupForm = document.getElementById("form-new-group");
  document.getElementById("btn-toggle-new-group").addEventListener("click", () => {
    newGroupForm.hidden = !newGroupForm.hidden;
    if (!newGroupForm.hidden) document.getElementById("input-group-name").focus();
  });

  document.getElementById("btn-cancel-group").addEventListener("click", () => {
    newGroupForm.hidden = true;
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
    newGroupForm.hidden = true;
    renderAll(next);
    showToast(`Grupo "${name}" creado`);
  });

  const groupsContainer = document.getElementById("groups-container");
  groupsContainer.addEventListener("click", async (e) => {
    const toggleBtn = e.target.closest(".js-group-toggle");
    if (toggleBtn) {
      const article = toggleBtn.closest("[data-group-id]");
      const groupId = article?.dataset.groupId;
      if (!groupId) return;
      if (collapsedGroups.has(groupId)) {
        collapsedGroups.delete(groupId);
        article.classList.remove("is-collapsed");
        toggleBtn.setAttribute("aria-expanded", "true");
      } else {
        collapsedGroups.add(groupId);
        article.classList.add("is-collapsed");
        toggleBtn.setAttribute("aria-expanded", "false");
      }
      saveCollapsedGroups();
      return;
    }

    const restoreBtn = e.target.closest(".js-restore-group");
    if (restoreBtn) {
      const groupId = restoreBtn.closest("[data-group-id]")?.dataset.groupId;
      if (!groupId) return;
      const res = await sendRuntimeMessage({ type: "RESTORE_GROUP", groupId, remove: false });
      if (res?.ok) {
        showToast(`${res.restoredCount} pestañas abiertas`);
      } else {
        const grp = currentState.groups.find((g) => g.id === groupId);
        grp?.tabs.forEach((t) => window.open(t.url, "_blank"));
      }
      return;
    }

    const delGroupBtn = e.target.closest(".js-delete-group");
    if (delGroupBtn) {
      const groupId = delGroupBtn.closest("[data-group-id]")?.dataset.groupId;
      if (!groupId || groupId === "grp_inbox") return;
      const next = await updateState((s) => {
        s.groups = s.groups.filter((g) => g.id !== groupId);
        return s;
      });
      renderAll(next);
      showToast("Grupo eliminado");
      return;
    }

    const delTabBtn = e.target.closest(".js-remove-tab");
    if (delTabBtn) {
      const row = delTabBtn.closest("[data-tab-id]");
      const { groupId, tabId } = row.dataset;
      const next = await updateState((s) => {
        const g = s.groups.find((grp) => grp.id === groupId);
        if (g) g.tabs = g.tabs.filter((t) => t.id !== tabId);
        return s;
      });
      renderAll(next);
    }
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
/*  Boot                                                                      */
/* -------------------------------------------------------------------------- */

async function init() {
  mountStaticIcons();
  updateLiveClock();
  bindEvents();
  bindThemeSwitch();
  bindTabPicker();

  const initialHash = window.location.hash.replace(/^#/, "");
  setView(VIEWS.includes(initialHash) ? initialHash : "today");

  const state = await getState();
  renderAll(state);

  subscribeState((updated) => renderAll(updated));

  setInterval(() => {
    updateLiveClock();
    if (currentState?.pomodoro?.status === "running") {
      const formatted = formatTimer(computeRemainingSeconds(currentState.pomodoro));
      document.getElementById("dash-pomo-display").textContent = formatted;
      document.getElementById("sidebar-pomo-time").textContent = formatted;
    }
  }, 500);
}

init();
