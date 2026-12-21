/**
 * Organizate — Manifest V3 Background Service Worker
 * Handles:
 *  - Pomodoro timer lifecycle (chrome.alarms + action badge + notifications)
 *  - Dynamic website blocking (chrome.declarativeNetRequest)
 *  - Tab collapsing & group restoration (OneTab / Gibbon Tabs style)
 *  - Active-tab time tracking per domain & interest group
 */

import { getState, setState, STORAGE_KEY } from "../shared/storage.js";
import { extractDomain, getTodayKey, isTrackableUrl, uid } from "../shared/utils.js";
import { canonicalizeUrl } from "../shared/tab-organizer.js";

const ALARM_POMODORO_END = "organizate_pomodoro_end";
const ALARM_POMODORO_BADGE = "organizate_pomodoro_badge";
const ALARM_TIME_FLUSH = "organizate_time_flush";
const SESSION_TRACKER_KEY = "organizate_active_session";
const MAX_SINGLE_FLUSH_SECONDS = 300; // Cap at 5 min to avoid counting sleep/suspend time

/* -------------------------------------------------------------------------- */
/*  Lifecycle & Initialization                                                */
/* -------------------------------------------------------------------------- */

chrome.runtime.onInstalled.addListener(async () => {
  await getState();
  await ensureAlarms();
  await syncAllRuntimeState();
  await startTrackingCurrentTab();
});

chrome.runtime.onStartup.addListener(async () => {
  await ensureAlarms();
  await syncAllRuntimeState();
  await startTrackingCurrentTab();
});

async function ensureAlarms() {
  const existing = await chrome.alarms.get(ALARM_TIME_FLUSH);
  if (!existing) {
    chrome.alarms.create(ALARM_TIME_FLUSH, { periodInMinutes: 1 });
  }
}

async function syncAllRuntimeState() {
  const state = await getState();
  await syncPomodoroRuntime(state);
  await syncBlockerRules(state);
}

/* -------------------------------------------------------------------------- */
/*  Pomodoro Engine                                                           */
/* -------------------------------------------------------------------------- */

function getModeDurationSeconds(pomodoro, mode = pomodoro.mode) {
  if (mode === "shortBreak") return (pomodoro.shortBreakMinutes || 5) * 60;
  if (mode === "longBreak") return (pomodoro.longBreakMinutes || 15) * 60;
  if (mode === "freeFocus") return (pomodoro.freeFocusMinutes || 120) * 60;
  return (pomodoro.focusMinutes || 25) * 60;
}

function isFocusMode(mode) {
  return mode === "focus" || mode === "freeFocus";
}

function formatBadgeRemaining(remainingMs) {
  const mins = Math.ceil(remainingMs / 60000);
  if (mins < 1) return "<1m";
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (remMins === 0) return `${hrs}h`;
  return `${hrs}h${remMins >= 30 ? "+" : ""}`;
}

async function syncPomodoroRuntime(state) {
  const { pomodoro } = state;

  if (pomodoro.status === "running" && pomodoro.endTime) {
    const remainingMs = pomodoro.endTime - Date.now();
    if (remainingMs <= 0) {
      await completePomodoroSession();
      return;
    }

    chrome.alarms.create(ALARM_POMODORO_END, { when: pomodoro.endTime });
    chrome.alarms.create(ALARM_POMODORO_BADGE, { periodInMinutes: 0.5 });

    const label = formatBadgeRemaining(remainingMs);
    chrome.action.setBadgeText({ text: label });
    chrome.action.setBadgeBackgroundColor({
      color: isFocusMode(pomodoro.mode) ? "#191918" : "#2C5B31",
    });
  } else {
    await chrome.alarms.clear(ALARM_POMODORO_END);
    await chrome.alarms.clear(ALARM_POMODORO_BADGE);
    chrome.action.setBadgeText({ text: "" });
  }
}

async function startPomodoro() {
  const state = await getState();
  const p = state.pomodoro;
  if (p.status === "running") return state;

  const remaining = p.remainingSeconds > 0 ? p.remainingSeconds : getModeDurationSeconds(p);
  p.status = "running";
  p.remainingSeconds = remaining;
  p.endTime = Date.now() + remaining * 1000;

  await setState(state);
  await syncAllRuntimeState();
  return state;
}

async function pausePomodoro() {
  const state = await getState();
  const p = state.pomodoro;
  if (p.status !== "running") return state;

  const remaining = p.endTime ? Math.max(0, Math.round((p.endTime - Date.now()) / 1000)) : p.remainingSeconds;
  p.status = "paused";
  p.remainingSeconds = remaining;
  p.endTime = null;

  await setState(state);
  await syncAllRuntimeState();
  return state;
}

async function resetPomodoro(modeOverride = null) {
  const state = await getState();
  const p = state.pomodoro;
  if (modeOverride) {
    p.mode = modeOverride;
  }
  p.status = "idle";
  p.endTime = null;
  p.remainingSeconds = getModeDurationSeconds(p, p.mode);

  await setState(state);
  await syncAllRuntimeState();
  return state;
}

async function updatePomodoroConfig({
  focusMinutes,
  shortBreakMinutes,
  longBreakMinutes,
  freeFocusMinutes,
  applyNow = false,
} = {}) {
  const state = await getState();
  const p = state.pomodoro;

  const clamp = (val, min, max, fallback) => {
    if (val === undefined || val === null || val === "") return fallback;
    const n = Math.round(Number(val));
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  };

  p.focusMinutes = clamp(focusMinutes, 1, 180, p.focusMinutes || 25);
  p.shortBreakMinutes = clamp(shortBreakMinutes, 1, 60, p.shortBreakMinutes || 5);
  p.longBreakMinutes = clamp(longBreakMinutes, 1, 90, p.longBreakMinutes || 15);
  p.freeFocusMinutes = clamp(freeFocusMinutes, 1, 720, p.freeFocusMinutes || 120);

  if (p.status === "idle" || applyNow) {
    p.status = "idle";
    p.endTime = null;
    p.remainingSeconds = getModeDurationSeconds(p, p.mode);
  }

  await setState(state);
  await syncAllRuntimeState();
  return state;
}

async function completePomodoroSession() {
  const state = await getState();
  const p = state.pomodoro;
  const wasFreeFocus = p.mode === "freeFocus";
  const wasFocus = isFocusMode(p.mode);
  const today = getTodayKey();

  if (wasFocus) {
    if (p.lastSessionDate !== today) {
      p.completedSessionsToday = 0;
      p.lastSessionDate = today;
    }
    p.completedSessionsToday += 1;

    // Increment default focus blocks goal if tracked
    const focusGoal = state.goals.find((g) => g.id === "goal_focus_blocks");
    if (focusGoal && !focusGoal.completed) {
      focusGoal.currentCount = Math.min(focusGoal.targetCount, (focusGoal.currentCount || 0) + 1);
      if (focusGoal.currentCount >= focusGoal.targetCount) {
        focusGoal.completed = true;
      }
    }

    // Free focus stays in freeFocus (no forced Pomodoro break cycle)
    if (!wasFreeFocus) {
      p.mode = p.completedSessionsToday % 4 === 0 ? "longBreak" : "shortBreak";
    }
  } else {
    p.mode = "focus";
  }

  p.status = "idle";
  p.endTime = null;
  p.remainingSeconds = getModeDurationSeconds(p, p.mode);

  await setState(state);
  await syncAllRuntimeState();

  if (state.settings.showNotifications && chrome.notifications) {
    chrome.notifications.create({
      type: "basic",
      iconUrl: chrome.runtime.getURL("assets/icons/icon-128.png"),
      title: wasFreeFocus
        ? "Sesión de foco libre completada"
        : wasFocus
        ? "Sesión de enfoque completada"
        : "Descanso terminado",
      message: wasFreeFocus
        ? "Completaste tu bloque largo de trabajo profundo."
        : wasFocus
        ? "Buen trabajo. Toma una pausa breve antes del siguiente bloque."
        : "Es momento de volver a tus tareas.",
    });
  }
}

/* -------------------------------------------------------------------------- */
/*  Website Blocker (declarativeNetRequest)                                   */
/* -------------------------------------------------------------------------- */

function isBlockerEffectivelyActive(state) {
  const { blockerSettings, pomodoro } = state;
  if (!blockerSettings.enabled) return false;
  if (!blockerSettings.onlyDuringFocus) return true;
  return pomodoro.status === "running" && isFocusMode(pomodoro.mode);
}

async function syncBlockerRules(state) {
  if (!chrome.declarativeNetRequest) return;

  const existingRules = await chrome.declarativeNetRequest.getDynamicRules();
  const removeRuleIds = existingRules.map((r) => r.id);

  const active = isBlockerEffectivelyActive(state);
  const addRules = [];

  if (active) {
    const enabledDomains = (state.blockedSites || [])
      .filter((site) => site.enabled && site.domain)
      .map((site) => extractDomain(site.domain))
      .filter(Boolean);

    const uniqueDomains = [...new Set(enabledDomains)];
    uniqueDomains.forEach((domain, index) => {
      addRules.push({
        id: index + 1,
        priority: 1,
        action: {
          type: "redirect",
          redirect: {
            extensionPath: `/src/blocked/blocked.html?site=${encodeURIComponent(domain)}`,
          },
        },
        condition: {
          urlFilter: `||${domain}^`,
          resourceTypes: ["main_frame"],
        },
      });
    });
  }

  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds,
    addRules,
  });
}

/* -------------------------------------------------------------------------- */
/*  Tab Collapsing & Restoration                                              */
/* -------------------------------------------------------------------------- */

function findMatchingGroupId(groups, domain) {
  if (!domain) return null;
  for (const group of groups) {
    if (group.id === "grp_inbox") continue;
    const match = (group.domains || []).some(
      (d) => domain === d || domain.endsWith(`.${d}`)
    );
    if (match) return group.id;
  }
  return null;
}

async function collapseCurrentWindowTabs({ targetGroupId = null, autoGroup = true, tabIds = null } = {}) {
  const state = await getState();
  const dashboardUrl = chrome.runtime.getURL("src/dashboard/dashboard.html");
  const tabs = await chrome.tabs.query({ currentWindow: true });

  // When an explicit (non-empty) tabIds list is given, only collapse those tabs.
  const selectedIds = Array.isArray(tabIds) && tabIds.length ? new Set(tabIds) : null;

  const eligibleTabs = tabs.filter((tab) => {
    if (tab.pinned) return false;
    if (!tab.url || !isTrackableUrl(tab.url)) return false;
    if (tab.url.startsWith(dashboardUrl)) return false;
    if (selectedIds && !selectedIds.has(tab.id)) return false;
    return true;
  });

  if (eligibleTabs.length === 0) {
    return { collapsedCount: 0, savedCount: 0, duplicateCount: 0 };
  }

  let inbox = state.groups.find((g) => g.id === "grp_inbox");
  if (!inbox) {
    inbox = {
      id: "grp_inbox",
      name: "Pestañas guardadas",
      color: "slate",
      domains: [],
      tabs: [],
      createdAt: Date.now(),
    };
    state.groups.unshift(inbox);
  }

  // Global canonical dedupe: collect every normalized URL already saved in ANY group.
  const existingUrls = new Set();
  for (const g of state.groups) {
    for (const t of g.tabs || []) {
      const key = canonicalizeUrl(t.url);
      if (key) existingUrls.add(key);
    }
  }

  const now = Date.now();
  let savedCount = 0;
  let duplicateCount = 0;

  for (const tab of eligibleTabs) {
    // Skip URLs already saved anywhere (also dedupes repeats within this batch).
    const canonical = canonicalizeUrl(tab.url);
    if (canonical && existingUrls.has(canonical)) {
      duplicateCount += 1;
      continue;
    }

    const domain = extractDomain(tab.url);
    let destinationGroup = null;

    if (targetGroupId) {
      destinationGroup = state.groups.find((g) => g.id === targetGroupId);
    } else if (autoGroup) {
      const matchedId = findMatchingGroupId(state.groups, domain);
      if (matchedId) {
        destinationGroup = state.groups.find((g) => g.id === matchedId);
      }
    }

    if (!destinationGroup) {
      destinationGroup = inbox;
    }

    destinationGroup.tabs.unshift({
      id: uid("tab"),
      title: tab.title || domain || tab.url,
      url: tab.url,
      savedAt: now,
    });
    if (canonical) existingUrls.add(canonical);
    savedCount += 1;
  }

  await setState(state);

  // Open or focus Organizate dashboard first so the window doesn't close when removing tabs
  if (state.settings.openDashboardOnCollapse || state.settings.closeTabsOnCollapse) {
    const existingDash = tabs.find((t) => t.url && t.url.startsWith(dashboardUrl));
    if (existingDash) {
      await chrome.tabs.update(existingDash.id, { active: true });
    } else {
      await chrome.tabs.create({ url: `${dashboardUrl}#tabs`, active: true });
    }
  }

  if (state.settings.closeTabsOnCollapse) {
    const tabIdsToClose = eligibleTabs.map((t) => t.id).filter(Boolean);
    if (tabIdsToClose.length > 0) {
      await chrome.tabs.remove(tabIdsToClose);
    }
  }

  return { collapsedCount: eligibleTabs.length, savedCount, duplicateCount };
}

async function listOpenTabs() {
  const dashboardUrl = chrome.runtime.getURL("src/dashboard/dashboard.html");
  const tabs = await chrome.tabs.query({ currentWindow: true });
  const state = await getState();

  const existingUrls = new Set();
  for (const g of state.groups) {
    for (const t of g.tabs || []) existingUrls.add(t.url);
  }

  return tabs
    .filter(
      (tab) =>
        !tab.pinned &&
        tab.url &&
        isTrackableUrl(tab.url) &&
        !tab.url.startsWith(dashboardUrl)
    )
    .map((tab) => ({
      id: tab.id,
      title: tab.title || extractDomain(tab.url) || tab.url,
      url: tab.url,
      domain: extractDomain(tab.url),
      alreadySaved: existingUrls.has(tab.url),
    }));
}

async function restoreGroupTabs(groupId, removeAfterRestore = false) {
  const state = await getState();
  const group = state.groups.find((g) => g.id === groupId);
  if (!group || group.tabs.length === 0) return { restoredCount: 0, removedTabs: [] };

  const tabsToRestore = structuredClone(group.tabs);
  const openedIds = new Set();
  const openedTabs = [];

  for (const item of tabsToRestore) {
    try {
      await chrome.tabs.create({ url: item.url, active: false });
      openedIds.add(item.id);
      openedTabs.push(item);
    } catch {
      // Skip unopenable URLs without aborting remaining tabs
    }
  }

  if (removeAfterRestore && openedIds.size > 0) {
    const latestState = await getState();
    const latestGroup = latestState.groups.find((g) => g.id === groupId);
    if (latestGroup) {
      latestGroup.tabs = (latestGroup.tabs || []).filter((t) => !openedIds.has(t.id));
      await setState(latestState);
    }
  }

  return {
    restoredCount: openedTabs.length,
    removedTabs: removeAfterRestore ? openedTabs : [],
  };
}

async function openDashboardTab(hash = "") {
  const baseUrl = chrome.runtime.getURL("src/dashboard/dashboard.html");
  const targetUrl = hash ? `${baseUrl}#${hash}` : baseUrl;
  const tabs = await chrome.tabs.query({ currentWindow: true });
  const existing = tabs.find((t) => t.url && t.url.startsWith(baseUrl));
  if (existing) {
    await chrome.tabs.update(existing.id, { active: true, url: targetUrl });
  } else {
    await chrome.tabs.create({ url: targetUrl, active: true });
  }
}

/* -------------------------------------------------------------------------- */
/*  Active-Tab Time Tracking                                                  */
/* -------------------------------------------------------------------------- */

async function getActiveSession() {
  if (!chrome.storage.session) return null;
  const data = await chrome.storage.session.get(SESSION_TRACKER_KEY);
  return data[SESSION_TRACKER_KEY] || null;
}

async function setActiveSession(session) {
  if (!chrome.storage.session) return;
  if (!session) {
    await chrome.storage.session.remove(SESSION_TRACKER_KEY);
  } else {
    await chrome.storage.session.set({ [SESSION_TRACKER_KEY]: session });
  }
}

async function flushActiveSession() {
  const session = await getActiveSession();
  if (!session || !session.domain || !session.startedAt) return;

  const now = Date.now();
  const elapsed = Math.floor((now - session.startedAt) / 1000);
  if (elapsed < 2) return;

  const boundedSeconds = Math.min(elapsed, MAX_SINGLE_FLUSH_SECONDS);
  const state = await getState();
  const today = getTodayKey();

  if (!state.timeTracking[today]) {
    state.timeTracking[today] = { byDomain: {}, byGroup: {} };
  }

  const dayBucket = state.timeTracking[today];
  dayBucket.byDomain[session.domain] = (dayBucket.byDomain[session.domain] || 0) + boundedSeconds;

  const groupId = findMatchingGroupId(state.groups, session.domain) || "uncategorized";
  dayBucket.byGroup[groupId] = (dayBucket.byGroup[groupId] || 0) + boundedSeconds;

  // Retain only last 30 days of tracking data
  const keys = Object.keys(state.timeTracking).sort();
  if (keys.length > 30) {
    for (const oldKey of keys.slice(0, keys.length - 30)) {
      delete state.timeTracking[oldKey];
    }
  }

  await setState(state);
  await setActiveSession({ domain: session.domain, startedAt: now });
}

async function startTrackingTab(tab) {
  await flushActiveSession();
  if (!tab || !tab.url || !isTrackableUrl(tab.url)) {
    await setActiveSession(null);
    return;
  }
  const domain = extractDomain(tab.url);
  if (!domain) {
    await setActiveSession(null);
    return;
  }
  await setActiveSession({ domain, startedAt: Date.now() });
}

async function startTrackingCurrentTab() {
  try {
    const [activeTab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    await startTrackingTab(activeTab);
  } catch {
    await setActiveSession(null);
  }
}

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const tab = await chrome.tabs.get(tabId);
    await startTrackingTab(tab);
  } catch {
    await setActiveSession(null);
  }
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (tab.active && changeInfo.url) {
    await startTrackingTab(tab);
  }
});

chrome.windows.onFocusChanged.addListener(async (windowId) => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) {
    await flushActiveSession();
    await setActiveSession(null);
  } else {
    await startTrackingCurrentTab();
  }
});

/* -------------------------------------------------------------------------- */
/*  Alarms, Storage Changes, Commands & Message Bus                           */
/* -------------------------------------------------------------------------- */

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === ALARM_POMODORO_END) {
    await completePomodoroSession();
  } else if (alarm.name === ALARM_POMODORO_BADGE) {
    const state = await getState();
    await syncPomodoroRuntime(state);
  } else if (alarm.name === ALARM_TIME_FLUSH) {
    await flushActiveSession();
  }
});

chrome.storage.onChanged.addListener(async (changes, areaName) => {
  if (areaName === "local" && changes[STORAGE_KEY]) {
    const state = await getState();
    await syncBlockerRules(state);
    await syncPomodoroRuntime(state);
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command === "collapse-tabs") {
    await collapseCurrentWindowTabs();
  } else if (command === "toggle-pomodoro") {
    const state = await getState();
    if (state.pomodoro.status === "running") {
      await pausePomodoro();
    } else {
      await startPomodoro();
    }
  } else if (command === "open-dashboard") {
    await openDashboardTab();
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    switch (message?.type) {
      case "POMODORO_START":
        sendResponse({ ok: true, state: await startPomodoro() });
        break;
      case "POMODORO_PAUSE":
        sendResponse({ ok: true, state: await pausePomodoro() });
        break;
      case "POMODORO_RESET":
        sendResponse({ ok: true, state: await resetPomodoro(message.mode || null) });
        break;
      case "POMODORO_UPDATE_CONFIG":
        sendResponse({ ok: true, state: await updatePomodoroConfig(message.config || {}) });
        break;
      case "COLLAPSE_TABS":
        sendResponse({ ok: true, ...(await collapseCurrentWindowTabs(message.options || {})) });
        break;
      case "LIST_OPEN_TABS":
        sendResponse({ ok: true, tabs: await listOpenTabs() });
        break;
      case "COLLAPSE_SELECTED": {
        const ids = Array.isArray(message.tabIds) ? message.tabIds : [];
        if (ids.length === 0) {
          sendResponse({ ok: true, collapsedCount: 0, savedCount: 0, duplicateCount: 0 });
          break;
        }
        sendResponse({
          ok: true,
          ...(await collapseCurrentWindowTabs({
            tabIds: ids,
            targetGroupId: message.targetGroupId || null,
            autoGroup: message.autoGroup !== false,
          })),
        });
        break;
      }
      case "RESTORE_GROUP":
        sendResponse({ ok: true, ...(await restoreGroupTabs(message.groupId, Boolean(message.remove))) });
        break;
      case "OPEN_DASHBOARD":
        await openDashboardTab(message.hash || "");
        sendResponse({ ok: true });
        break;
      case "FLUSH_TIME":
        await flushActiveSession();
        sendResponse({ ok: true });
        break;
      case "SYNC_BLOCKER":
        await syncBlockerRules(await getState());
        sendResponse({ ok: true });
        break;
      default:
        sendResponse({ ok: false, error: "Unknown message type" });
    }
  })().catch((err) => {
    sendResponse({ ok: false, error: err?.message || "Unexpected error" });
  });
  return true; // Keep message channel open for async response
});
