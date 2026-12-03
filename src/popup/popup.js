import { getState, sendRuntimeMessage, subscribeState, updateState } from "../shared/storage.js";
import { icon } from "../shared/icons.js";
import {
  escapeHtml,
  extractDomain,
  formatTimer,
  getDomainInitial,
  getTodayKey,
  isTrackableUrl,
  uid,
} from "../shared/utils.js";

const el = {
  btnOpenDashboard: document.getElementById("btn-open-dashboard"),
  iconOpenDash: document.getElementById("icon-open-dash"),
  modeTabs: document.querySelectorAll(".mode-tab"),
  pomoSessions: document.getElementById("pomo-sessions"),
  pomoDisplay: document.getElementById("pomo-display"),
  btnPomoToggle: document.getElementById("btn-pomo-toggle"),
  iconPomoToggle: document.getElementById("icon-pomo-toggle"),
  labelPomoToggle: document.getElementById("label-pomo-toggle"),
  btnPomoReset: document.getElementById("btn-pomo-reset"),
  btnCollapseTabs: document.getElementById("btn-collapse-tabs"),
  iconCollapse: document.getElementById("icon-collapse"),
  openTabsBadge: document.getElementById("open-tabs-badge"),
  iconShield: document.getElementById("icon-shield"),
  switchBlocker: document.getElementById("switch-blocker"),
  blockerStatusText: document.getElementById("blocker-status-text"),
  btnViewTasks: document.getElementById("btn-view-tasks"),
  btnToggleGoal: document.getElementById("btn-toggle-goal"),
  inputDailyGoal: document.getElementById("input-daily-goal"),
  popupTaskList: document.getElementById("popup-task-list"),
  formQuickTask: document.getElementById("form-quick-task"),
  inputQuickTask: document.getElementById("input-quick-task"),
  btnAddTaskIcon: document.getElementById("btn-add-task-icon"),
  btnSaveCurrentFav: document.getElementById("btn-save-current-fav"),
  popupFavList: document.getElementById("popup-fav-list"),
  toast: document.getElementById("toast"),
};

let currentState = null;
let tickInterval = null;
let toastTimeout = null;

function showToast(message) {
  el.toast.textContent = message;
  el.toast.classList.add("visible");
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => el.toast.classList.remove("visible"), 2000);
}

function mountStaticIcons() {
  el.iconOpenDash.innerHTML = icon("arrowRight");
  el.btnPomoReset.innerHTML = icon("reset");
  el.iconCollapse.innerHTML = icon("collapse");
  el.iconShield.innerHTML = icon("shield");
  el.btnAddTaskIcon.innerHTML = icon("plus");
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

function computeRemainingSeconds(pomodoro) {
  if (pomodoro.status === "running" && pomodoro.endTime) {
    return Math.max(0, Math.round((pomodoro.endTime - Date.now()) / 1000));
  }
  return pomodoro.remainingSeconds;
}

function renderPomodoro(state) {
  const { pomodoro } = state;
  el.modeTabs.forEach((btn) => {
    btn.setAttribute("aria-selected", String(btn.dataset.mode === pomodoro.mode));
  });

  el.pomoSessions.textContent = `${pomodoro.completedSessionsToday} hoy`;
  el.pomoDisplay.textContent = formatTimer(computeRemainingSeconds(pomodoro));

  const running = pomodoro.status === "running";
  el.iconPomoToggle.innerHTML = icon(running ? "pause" : "play");
  el.labelPomoToggle.textContent = running ? "Pausar" : "Iniciar";
}

function renderBlocker(state) {
  const { blockerSettings, blockedSites, pomodoro } = state;
  const enabledCount = blockedSites.filter((s) => s.enabled).length;
  el.switchBlocker.setAttribute("aria-checked", String(blockerSettings.enabled));

  if (!blockerSettings.enabled) {
    el.blockerStatusText.textContent = "Desactivado";
  } else if (blockerSettings.onlyDuringFocus && !(pomodoro.status === "running" && pomodoro.mode === "focus")) {
    el.blockerStatusText.textContent = `En espera (${enabledCount} sitios)`;
  } else {
    el.blockerStatusText.textContent = `Activo (${enabledCount} sitios)`;
  }
}

function renderGoalAndTasks(state) {
  const { dailyGoal, tasks } = state;
  if (document.activeElement !== el.inputDailyGoal) {
    el.inputDailyGoal.value = dailyGoal.text || "";
  }
  el.inputDailyGoal.classList.toggle("done", Boolean(dailyGoal.completed && dailyGoal.text));
  el.btnToggleGoal.setAttribute("aria-checked", String(Boolean(dailyGoal.completed)));
  el.btnToggleGoal.innerHTML = dailyGoal.completed ? icon("check") : "";

  const visibleTasks = [...tasks]
    .sort((a, b) => Number(a.completed) - Number(b.completed))
    .slice(0, 4);

  if (visibleTasks.length === 0) {
    el.popupTaskList.innerHTML = `<li class="empty-state" style="padding: 12px 4px;">Sin tareas pendientes.</li>`;
    return;
  }

  el.popupTaskList.innerHTML = visibleTasks
    .map(
      (task) => `
      <li class="task-item" data-id="${escapeHtml(task.id)}">
        <button class="check-btn js-toggle-task" role="checkbox" aria-checked="${task.completed}" type="button" aria-label="Completar tarea">
          ${task.completed ? icon("check") : ""}
        </button>
        <span class="task-title ${task.completed ? "done" : ""}">${escapeHtml(task.title)}</span>
        <button class="btn btn-icon btn-danger-ghost task-del js-del-task" type="button" aria-label="Eliminar tarea">
          ${icon("close")}
        </button>
      </li>
    `
    )
    .join("");
}

function renderFavorites(state) {
  const favorites = state.favorites.slice(0, 6);
  if (favorites.length === 0) {
    el.popupFavList.innerHTML = `<span style="font-size:12px;color:var(--ink-tertiary);">Guarda tus sitios frecuentes aquí.</span>`;
    return;
  }

  el.popupFavList.innerHTML = favorites
    .map(
      (fav) => `
      <a class="fav-chip" href="${escapeHtml(fav.url)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(fav.url)}">
        <span class="fav-initial">${escapeHtml(getDomainInitial(fav.url))}</span>
        <span class="fav-chip-label">${escapeHtml(fav.title)}</span>
      </a>
    `
    )
    .join("");
}

async function refreshOpenTabsCount() {
  if (typeof chrome === "undefined" || !chrome.tabs) {
    el.openTabsBadge.textContent = "—";
    return;
  }
  const tabs = await chrome.tabs.query({ currentWindow: true });
  const eligible = tabs.filter((t) => !t.pinned && isTrackableUrl(t.url));
  el.openTabsBadge.textContent = String(eligible.length);
}

function render(state) {
  currentState = state;
  renderPomodoro(state);
  renderBlocker(state);
  renderGoalAndTasks(state);
  renderFavorites(state);
}

function bindEvents() {
  el.btnOpenDashboard.addEventListener("click", async () => {
    const res = await sendRuntimeMessage({ type: "OPEN_DASHBOARD" });
    if (!res) {
      window.open("../dashboard/dashboard.html", "_blank");
    } else {
      window.close();
    }
  });

  el.btnViewTasks.addEventListener("click", async () => {
    const res = await sendRuntimeMessage({ type: "OPEN_DASHBOARD", hash: "tasks" });
    if (!res) {
      window.open("../dashboard/dashboard.html#tasks", "_blank");
    } else {
      window.close();
    }
  });

  el.modeTabs.forEach((btn) => {
    btn.addEventListener("click", async () => {
      const mode = btn.dataset.mode;
      const res = await sendRuntimeMessage({ type: "POMODORO_RESET", mode });
      if (res?.state) {
        render(res.state);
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
        render(next);
      }
    });
  });

  el.btnPomoToggle.addEventListener("click", async () => {
    const isRunning = currentState?.pomodoro?.status === "running";
    const type = isRunning ? "POMODORO_PAUSE" : "POMODORO_START";
    const res = await sendRuntimeMessage({ type });
    if (res?.state) {
      render(res.state);
    } else {
      const next = await updateState((s) => {
        if (isRunning) {
          s.pomodoro.remainingSeconds = computeRemainingSeconds(s.pomodoro);
          s.pomodoro.status = "paused";
          s.pomodoro.endTime = null;
        } else {
          s.pomodoro.status = "running";
          s.pomodoro.endTime = Date.now() + s.pomodoro.remainingSeconds * 1000;
        }
        return s;
      });
      render(next);
    }
  });

  el.btnPomoReset.addEventListener("click", async () => {
    const res = await sendRuntimeMessage({ type: "POMODORO_RESET" });
    if (res?.state) {
      render(res.state);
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
      render(next);
    }
  });

  el.btnCollapseTabs.addEventListener("click", async () => {
    const res = await sendRuntimeMessage({ type: "COLLAPSE_TABS", options: { autoGroup: true } });
    if (res?.ok) {
      if (res.collapsedCount === 0) {
        showToast("No hay pestañas web para colapsar");
      } else {
        if (res.savedCount === 0 && res.duplicateCount > 0) {
          showToast(`Ya estaban guardadas (${res.duplicateCount})`);
        } else if (res.duplicateCount > 0) {
          showToast(`${res.savedCount} guardadas · ${res.duplicateCount} duplicadas`);
        } else {
          showToast(`${res.savedCount} pestañas guardadas`);
        }
        setTimeout(() => window.close(), 450);
      }
    } else {
      showToast("Disponible al cargar en Chrome");
    }
  });

  el.switchBlocker.addEventListener("click", async () => {
    const next = await updateState((s) => {
      s.blockerSettings.enabled = !s.blockerSettings.enabled;
      return s;
    });
    render(next);
    await sendRuntimeMessage({ type: "SYNC_BLOCKER" });
    showToast(next.blockerSettings.enabled ? "Bloqueador activado" : "Bloqueador desactivado");
  });

  let goalDebounce = null;
  el.inputDailyGoal.addEventListener("input", () => {
    clearTimeout(goalDebounce);
    goalDebounce = setTimeout(async () => {
      const text = el.inputDailyGoal.value.trim();
      await updateState((s) => {
        s.dailyGoal = { date: getTodayKey(), text, completed: text ? s.dailyGoal.completed : false };
        return s;
      });
    }, 220);
  });

  el.btnToggleGoal.addEventListener("click", async () => {
    if (!el.inputDailyGoal.value.trim()) return;
    const next = await updateState((s) => {
      s.dailyGoal.completed = !s.dailyGoal.completed;
      return s;
    });
    render(next);
  });

  el.formQuickTask.addEventListener("submit", async (e) => {
    e.preventDefault();
    const title = el.inputQuickTask.value.trim();
    if (!title) return;
    const next = await updateState((s) => {
      s.tasks.unshift({ id: uid("task"), title, completed: false, goalId: null, createdAt: Date.now() });
      return s;
    });
    el.inputQuickTask.value = "";
    render(next);
  });

  el.popupTaskList.addEventListener("click", async (e) => {
    const item = e.target.closest(".task-item");
    if (!item) return;
    const id = item.dataset.id;

    if (e.target.closest(".js-toggle-task")) {
      const next = await updateState((s) => {
        const task = s.tasks.find((t) => t.id === id);
        if (task) task.completed = !task.completed;
        return s;
      });
      render(next);
    } else if (e.target.closest(".js-del-task")) {
      const next = await updateState((s) => {
        s.tasks = s.tasks.filter((t) => t.id !== id);
        return s;
      });
      render(next);
    }
  });

  el.btnSaveCurrentFav.addEventListener("click", async () => {
    if (typeof chrome === "undefined" || !chrome.tabs) {
      showToast("Disponible al cargar en Chrome");
      return;
    }
    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!activeTab || !isTrackableUrl(activeTab.url)) {
      showToast("Esta pestaña no se puede guardar");
      return;
    }

    const title = (activeTab.title || extractDomain(activeTab.url)).slice(0, 48);
    const next = await updateState((s) => {
      if (!s.favorites.some((f) => f.url === activeTab.url)) {
        s.favorites.unshift({
          id: uid("fav"),
          title,
          url: activeTab.url,
          groupId: "grp_inbox",
          createdAt: Date.now(),
        });
      }
      return s;
    });
    render(next);
    showToast("Guardado en favoritos");
  });
}

async function init() {
  mountStaticIcons();
  bindThemeSwitch();
  bindEvents();
  const state = await getState();
  render(state);
  refreshOpenTabsCount();

  subscribeState((updated) => render(updated));

  tickInterval = setInterval(() => {
    if (currentState?.pomodoro?.status === "running") {
      el.pomoDisplay.textContent = formatTimer(computeRemainingSeconds(currentState.pomodoro));
    }
  }, 500);
}

window.addEventListener("unload", () => clearInterval(tickInterval));
init();
