// Colour themes + light/dark mode. Loaded in <head> so there's no flash of the wrong colours.
(function () {
  const base = {
    light: { ink: "#2A2026", muted: "#7C6F76" },
    dark: { ink: "#F3EAEE", muted: "#A99BA2" }
  };
  const THEMES = {
    plum:     { name: "Plum",     light: { bg: "#FBF6EF", card: "#FFFFFF", line: "#EDE4DA", accent: "#8A3B62", "accent-soft": "#F5E6EE", gold: "#B8862F", "gold-soft": "#F8EEDC" },
                                  dark:  { bg: "#1B1418", card: "#261D22", line: "#3A2E35", accent: "#E59ABF", "accent-soft": "#3B2431", gold: "#E1B865", "gold-soft": "#3A2F1E" } },
    ocean:    { name: "Ocean",    light: { bg: "#F4F8FB", card: "#FFFFFF", line: "#E0E8EF", accent: "#2F6690", "accent-soft": "#E2EEF7", gold: "#B47F25", "gold-soft": "#F6EEDD" },
                                  dark:  { bg: "#111A21", card: "#19242D", line: "#2A3844", accent: "#8CC4EA", "accent-soft": "#1D3142", gold: "#E1B865", "gold-soft": "#2F2A1E" } },
    sage:     { name: "Sage",     light: { bg: "#F6F8F3", card: "#FFFFFF", line: "#E1E8DC", accent: "#4F7A5A", "accent-soft": "#E5F0E7", gold: "#AD7B2A", "gold-soft": "#F5EDDA" },
                                  dark:  { bg: "#131915", card: "#1B241E", line: "#2C3A30", accent: "#9FD0AC", "accent-soft": "#213428", gold: "#E1B865", "gold-soft": "#302B1D" } },
    sunset:   { name: "Sunset",   light: { bg: "#FCF6F1", card: "#FFFFFF", line: "#F0E2D8", accent: "#B5542E", "accent-soft": "#F9E6DC", gold: "#B8862F", "gold-soft": "#F8EEDC" },
                                  dark:  { bg: "#1C1512", card: "#261D19", line: "#3B2D26", accent: "#F2A27E", "accent-soft": "#3C261C", gold: "#E1B865", "gold-soft": "#3A2F1E" } },
    lavender: { name: "Lavender", light: { bg: "#F8F6FC", card: "#FFFFFF", line: "#E6E1F1", accent: "#6A4FA3", "accent-soft": "#EDE8F8", gold: "#B8862F", "gold-soft": "#F6EEDC" },
                                  dark:  { bg: "#17141F", card: "#201C2B", line: "#352E46", accent: "#C1ADEF", "accent-soft": "#2D2542", gold: "#E1B865", "gold-soft": "#332C1E" } }
  };
  const mq = matchMedia("(prefers-color-scheme: dark)");
  function apply() {
    let s = {};
    try { s = JSON.parse(localStorage.getItem(((self.EDITION || {}).prefix || "dw.") + "settings") || "{}"); } catch (e) {}
    const theme = THEMES[s.theme] || THEMES.plum;
    const mode = s.mode === "light" || s.mode === "dark" ? s.mode : (mq.matches ? "dark" : "light");
    const vars = Object.assign({}, base[mode], theme[mode]);
    const root = document.documentElement;
    for (const k in vars) root.style.setProperty("--" + k, vars[k]);
    root.style.colorScheme = mode;
    root.dataset.mode = mode;
    document.querySelectorAll('meta[name="theme-color"]').forEach(m => { m.removeAttribute("media"); m.setAttribute("content", vars.bg); });
  }
  mq.addEventListener ? mq.addEventListener("change", apply) : mq.addListener(apply);
  window.THEMES = THEMES;
  window.applyTheme = apply;
  apply();
})();
