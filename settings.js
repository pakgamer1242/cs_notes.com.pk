/* ---------------------------------------------------------
   Settings window.

   Each feature adds its own section with CSNSettings.addSection({ id, title, order, html(), wire(root) }):
   html() returns the section's markup (called again whenever the window is redrawn) and wire(root)
   attaches its buttons. Opened from the toolbar gear, the More sheet on phones, or any element
   with data-settings-open="<section id>".
--------------------------------------------------------- */
(function () {
  "use strict";

  const $ = id => document.getElementById(id);
  const esc = s => escapeHtml(String(s == null ? "" : s));
  const sections = [];
  let overlay = null, panel = null, lastFocus = null, isOpen = false, wantedId = "";

  function addSection(s) {
    const i = sections.findIndex(x => x.id === s.id);
    if (i >= 0) sections.splice(i, 1);
    sections.push(s);
    sections.sort((a, b) => (a.order || 50) - (b.order || 50));
    if (isOpen) render();
  }

  function ensure() {
    if (overlay) return;
    overlay = document.createElement("div");
    overlay.className = "study-overlay";
    overlay.id = "settingsOverlay";
    overlay.setAttribute("aria-hidden", "true");
    panel = document.createElement("div");
    panel.className = "study-panel settings-panel";
    panel.id = "settingsPanel";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-labelledby", "stTitle");
    overlay.appendChild(panel);
    document.body.appendChild(overlay);
    overlay.addEventListener("click", e => { if (e.target === overlay) close(); });
    panel.addEventListener("click", e => { if (e.target.closest("[data-st-close]")) close(); });
  }

  function render() {
    if (!isOpen) return;
    const scroll = panel.scrollTop;
    const active = document.activeElement && panel.contains(document.activeElement) ? document.activeElement : null;
    const restoreId = active && active.id ? active.id : "";
    panel.innerHTML =
      '<div class="study-header"><h2 class="study-title" id="stTitle" tabindex="-1">Settings</h2>' +
      '<button class="study-close-btn" type="button" data-st-close aria-label="Close">&times;</button></div>' +
      sections.map(s =>
        '<section class="st-sec" id="st-' + esc(s.id) + '" aria-labelledby="st-h-' + esc(s.id) + '">' +
        '<h3 class="st-h" id="st-h-' + esc(s.id) + '">' + esc(s.title) + '</h3><div class="st-body">' + s.html() + "</div></section>").join("");
    sections.forEach(s => { if (s.wire) s.wire(panel.querySelector("#st-" + s.id + " .st-body")); });
    panel.scrollTop = scroll;
    const back = restoreId && $(restoreId);
    if (back) back.focus();
    else if (!active) { const h = $("stTitle"); if (h) h.focus(); }
  }

  function open(sectionId) {
    ensure();
    lastFocus = document.activeElement;
    wantedId = sectionId || "";
    isOpen = true;
    overlay.classList.add("visible");
    overlay.setAttribute("aria-hidden", "false");
    document.removeEventListener("keydown", onKey);
    document.addEventListener("keydown", onKey);
    render();
    const target = wantedId && $("st-" + wantedId);
    if (target && target.scrollIntoView) target.scrollIntoView({ block: "start" });
  }

  function close() {
    if (!isOpen) return;
    isOpen = false;
    overlay.classList.remove("visible");
    overlay.setAttribute("aria-hidden", "true");
    document.removeEventListener("keydown", onKey);
    if (lastFocus && typeof lastFocus.focus === "function") lastFocus.focus();
    lastFocus = null;
  }

  function onKey(e) {
    if (e.key === "Escape") { close(); return; }
    if (e.key !== "Tab") return;
    const focusable = getFocusableElements(panel);
    if (!focusable.length) return;
    const first = focusable[0], last = focusable[focusable.length - 1], title = $("stTitle");
    const cur = document.activeElement, inside = panel.contains(cur);
    if (e.shiftKey && (cur === first || cur === title || !inside)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (cur === last || !inside)) { e.preventDefault(); first.focus(); }
  }

  document.addEventListener("click", e => {
    const b = e.target.closest("[data-settings-open]");
    if (b) { e.preventDefault(); open(b.dataset.settingsOpen); }
  });

  window.CSNSettings = { addSection: addSection, open: open, close: close, refresh: render, isOpen: () => isOpen };
})();
