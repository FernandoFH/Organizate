/**
 * Organizate — Theme bootstrap (classic script, runs before first paint).
 * Must be loaded with a blocking <script> in <head> BEFORE the stylesheets
 * so the correct theme is applied without a flash of the wrong colors.
 *
 * Stored as a lightweight, device-local preference in localStorage:
 *   "system" (default) · "light" · "dark"
 *
 * Exposes window.OrgTheme = { get, set, apply, KEY }.
 */
(function () {
  var KEY = "organizate_theme";

  function get() {
    try {
      var value = localStorage.getItem(KEY);
      return value === "light" || value === "dark" ? value : "system";
    } catch (e) {
      return "system";
    }
  }

  function apply(theme) {
    var root = document.documentElement;
    if (theme === "light" || theme === "dark") {
      root.setAttribute("data-theme", theme);
    } else {
      root.removeAttribute("data-theme");
    }
  }

  function set(theme) {
    var normalized = theme === "light" || theme === "dark" ? theme : "system";
    try {
      localStorage.setItem(KEY, normalized);
    } catch (e) {
      /* ignore quota / private mode */
    }
    apply(normalized);
    return normalized;
  }

  apply(get());

  window.OrgTheme = { get: get, set: set, apply: apply, KEY: KEY };
})();
