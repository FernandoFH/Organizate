/**
 * Structured persistence layer using chrome.storage.local
 * with a clean localStorage fallback for local browser previews.
 */

import { getTodayKey, uid } from "./utils.js";

export const STORAGE_KEY = "organizate_state_v1";

export const GROUP_COLORS = ["slate", "sage", "ochre", "lavender", "clay"];

export function createDefaultState() {
  const today = getTodayKey();
  return {
    schemaVersion: 1,
    dailyGoal: {
      date: today,
      text: "",
      completed: false,
    },
    goals: [
      {
        id: "goal_focus_blocks",
        title: "Completar 4 bloques Pomodoro de trabajo profundo",
        targetCount: 4,
        currentCount: 0,
        completed: false,
        createdAt: Date.now(),
      },
    ],
    tasks: [
      {
        id: uid("task"),
        title: "Definir la prioridad principal del día",
        completed: false,
        goalId: "goal_focus_blocks",
        projectId: "proj_general",
        priority: "high",
        dueDate: today,
        createdAt: Date.now(),
      },
      {
        id: uid("task"),
        title: "Cerrar pestañas abiertas y agruparlas por proyecto",
        completed: false,
        goalId: null,
        projectId: "proj_general",
        priority: "medium",
        dueDate: null,
        createdAt: Date.now(),
      },
    ],
    projects: [
      {
        id: "proj_general",
        name: "Personal",
        color: "sage",
        description: "Pendientes clave y rutinas personales.",
        createdAt: Date.now(),
      },
    ],
    groups: [
      {
        id: "grp_inbox",
        name: "Pestañas guardadas",
        color: "slate",
        domains: [],
        tabs: [],
        createdAt: Date.now(),
      },
      {
        id: "grp_work",
        name: "Trabajo",
        color: "sage",
        domains: ["github.com", "linear.app", "figma.com", "notion.so", "docs.google.com"],
        tabs: [],
        createdAt: Date.now(),
      },
      {
        id: "grp_learning",
        name: "Aprendizaje",
        color: "ochre",
        domains: ["developer.mozilla.org", "stackoverflow.com", "coursera.org"],
        tabs: [],
        createdAt: Date.now(),
      },
      {
        id: "grp_reading",
        name: "Lectura",
        color: "lavender",
        domains: ["medium.com", "substack.com", "wikipedia.org"],
        tabs: [],
        createdAt: Date.now(),
      },
    ],
    favorites: [
      { id: uid("fav"), title: "GitHub", url: "https://github.com", groupId: "grp_work", createdAt: Date.now() },
      { id: uid("fav"), title: "Google Calendar", url: "https://calendar.google.com", groupId: "grp_work", createdAt: Date.now() },
      { id: uid("fav"), title: "MDN Web Docs", url: "https://developer.mozilla.org", groupId: "grp_learning", createdAt: Date.now() },
    ],
    blockedSites: [
      { id: uid("blk"), domain: "x.com", enabled: true, createdAt: Date.now() },
      { id: uid("blk"), domain: "instagram.com", enabled: true, createdAt: Date.now() },
      { id: uid("blk"), domain: "tiktok.com", enabled: true, createdAt: Date.now() },
      { id: uid("blk"), domain: "reddit.com", enabled: false, createdAt: Date.now() },
    ],
    blockerSettings: {
      enabled: false,
      onlyDuringFocus: true,
    },
    pomodoro: {
      mode: "focus",
      status: "idle",
      focusMinutes: 25,
      shortBreakMinutes: 5,
      longBreakMinutes: 15,
      freeFocusMinutes: 120,
      remainingSeconds: 25 * 60,
      endTime: null,
      completedSessionsToday: 0,
      lastSessionDate: today,
    },
    timeTracking: {
      [today]: {
        byDomain: {},
        byGroup: {},
      },
    },
    settings: {
      closeTabsOnCollapse: true,
      openDashboardOnCollapse: true,
      showNotifications: true,
    },
    soundSettings: {
      volume: 0.45,
      activeSounds: ["rain"],
      syncWithPomodoro: false,
      chimeOnComplete: true,
    },
    customVerticals: [],
  };
}

function hasChromeStorage() {
  return typeof chrome !== "undefined" && Boolean(chrome.storage && chrome.storage.local);
}

function mergeWithDefaults(stored) {
  const defaults = createDefaultState();
  if (!stored || typeof stored !== "object") return defaults;

  const today = getTodayKey();
  const dailyGoal =
    stored.dailyGoal && stored.dailyGoal.date === today
      ? stored.dailyGoal
      : { date: today, text: "", completed: false };

  const pomodoro = { ...defaults.pomodoro, ...(stored.pomodoro || {}) };
  if (pomodoro.lastSessionDate !== today) {
    pomodoro.completedSessionsToday = 0;
    pomodoro.lastSessionDate = today;
  }

  const tasks = Array.isArray(stored.tasks)
    ? stored.tasks.map((t) => ({
        projectId: null,
        priority: "medium",
        dueDate: null,
        ...t,
      }))
    : defaults.tasks;

  const projects = Array.isArray(stored.projects) ? stored.projects : [];
  const customVerticals = Array.isArray(stored.customVerticals) ? stored.customVerticals : [];

  return {
    ...defaults,
    ...stored,
    dailyGoal,
    tasks,
    projects,
    customVerticals,
    pomodoro,
    blockerSettings: { ...defaults.blockerSettings, ...(stored.blockerSettings || {}) },
    settings: { ...defaults.settings, ...(stored.settings || {}) },
    soundSettings: {
      ...defaults.soundSettings,
      ...(stored.soundSettings || {}),
      activeSounds: Array.isArray(stored.soundSettings?.activeSounds)
        ? stored.soundSettings.activeSounds
        : defaults.soundSettings.activeSounds,
    },
    timeTracking: stored.timeTracking || defaults.timeTracking,
  };
}

export async function getState() {
  if (hasChromeStorage()) {
    const result = await chrome.storage.local.get(STORAGE_KEY);
    const merged = mergeWithDefaults(result[STORAGE_KEY]);
    if (!result[STORAGE_KEY]) {
      await chrome.storage.local.set({ [STORAGE_KEY]: merged });
    }
    return merged;
  }

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return mergeWithDefaults(raw ? JSON.parse(raw) : null);
  } catch {
    return createDefaultState();
  }
}

export async function setState(nextState) {
  if (hasChromeStorage()) {
    await chrome.storage.local.set({ [STORAGE_KEY]: nextState });
    return nextState;
  }

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(nextState));
  } catch {
    // Ignore storage quota error in preview mode
  }
  return nextState;
}

export async function updateState(updater) {
  const current = await getState();
  const next = typeof updater === "function" ? updater(structuredClone(current)) : { ...current, ...updater };
  return setState(next);
}

export function subscribeState(callback) {
  if (hasChromeStorage() && chrome.storage.onChanged) {
    const listener = (changes, areaName) => {
      if (areaName === "local" && changes[STORAGE_KEY]) {
        callback(mergeWithDefaults(changes[STORAGE_KEY].newValue));
      }
    };
    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
  }
  return () => {};
}

export function sendRuntimeMessage(message) {
  if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.sendMessage) {
    return chrome.runtime.sendMessage(message).catch(() => null);
  }
  return Promise.resolve(null);
}
