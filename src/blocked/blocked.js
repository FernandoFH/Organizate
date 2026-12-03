import { getState, sendRuntimeMessage } from "../shared/storage.js";
import { formatTimer } from "../shared/utils.js";

const params = new URLSearchParams(window.location.search);
const site = params.get("site") || "sitio bloqueado";

const domainEl = document.getElementById("blocked-domain");
const goalBox = document.getElementById("goal-box");
const goalText = document.getElementById("goal-text");
const pomoBox = document.getElementById("pomo-box");
const pomoRemaining = document.getElementById("pomo-remaining");
const btnBack = document.getElementById("btn-back-dashboard");
const btnClose = document.getElementById("btn-close-tab");

domainEl.textContent = site;

btnBack.addEventListener("click", async () => {
  const res = await sendRuntimeMessage({ type: "OPEN_DASHBOARD", hash: "today" });
  if (!res) {
    window.location.href = "../dashboard/dashboard.html";
  }
});

btnClose.addEventListener("click", () => {
  window.close();
});

async function init() {
  const state = await getState();
  if (state.dailyGoal?.text) {
    goalText.textContent = state.dailyGoal.text;
    goalBox.hidden = false;
  }

  if (state.pomodoro?.status === "running" && state.pomodoro.endTime) {
    pomoBox.hidden = false;
    const updateClock = () => {
      const remaining = Math.max(0, Math.round((state.pomodoro.endTime - Date.now()) / 1000));
      pomoRemaining.textContent = formatTimer(remaining);
    };
    updateClock();
    setInterval(updateClock, 1000);
  }
}

init();
