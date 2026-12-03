/* ---------------------------------------------------------
   Offline use + installing the site as an app.

   - Registers the service worker (sw.js), after the page has finished loading.
   - When a new version has been downloaded it asks, with a "Refresh" button: the
     page never changes by itself while someone is reading.
   - Says so when you go offline or come back.
   - Captures the browser's "install" offer so Settings can show an Install button
     (iPhone and iPad have no such offer; Settings explains Share > Add to Home Screen).
--------------------------------------------------------- */
(function () {
  "use strict";

  const $ = id => document.getElementById(id);
  const supported = "serviceWorker" in navigator;
  const secure = location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1";
  const standalone = () => (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || window.navigator.standalone === true;
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  let reg = null, deferred = null, waiting = null, state = "unsupported", updateRequested = false, checkMsg = "", usage = "";
  let newVersion = false, lastVersionCheck = 0;

  /* ---------- A small notice at the bottom of the screen ---------- */

  let toastEl = null, toastTimer = null;
  function notice(text, actions, ms) {
    if (!toastEl) {
      toastEl = document.createElement("div");
      toastEl.className = "pwa-toast";
      toastEl.setAttribute("role", "status");
      toastEl.setAttribute("aria-live", "polite");
      document.body.appendChild(toastEl);
    }
    clearTimeout(toastTimer);
    toastEl.innerHTML = '<span class="pwa-toast-text"></span>';
    toastEl.firstChild.textContent = text;
    (actions || []).forEach(a => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pwa-toast-btn" + (a.primary ? " primary" : "");
      b.textContent = a.label;
      b.addEventListener("click", () => { hideNotice(); a.run(); });
      toastEl.appendChild(b);
    });
    toastEl.classList.add("show");
    if (ms) toastTimer = setTimeout(hideNotice, ms);
  }
  function hideNotice() { if (toastEl) toastEl.classList.remove("show"); }

  /* ---------- Registering + updating ---------- */

  function setState(s) { state = s; refreshUi(); }

  function offerUpdate(worker) {
    if (worker) waiting = worker;
    else newVersion = true;
    refreshUi();
    notice("A new version of CS Notes is ready.", [
      { label: "Refresh", primary: true, run: applyUpdate },
      { label: "Later", run: () => {} },
    ]);
  }

  function applyUpdate() {
    if (!waiting) { location.reload(); return; }          // a newer index.html is already on the server: reloading brings it in
    updateRequested = true;
    waiting.postMessage("SKIP_WAITING");
  }

  async function init() {
    if (!supported) return setState("unsupported");
    if (!secure) return setState("insecure");
    try { reg = await navigator.serviceWorker.register("sw.js"); }
    catch (e) { return setState("error"); }
    setState(navigator.serviceWorker.controller || reg.active ? "ready" : "installing");
    if (reg.waiting && navigator.serviceWorker.controller) offerUpdate(reg.waiting);
    reg.addEventListener("updatefound", () => {
      const nw = reg.installing;
      if (!nw) return;
      nw.addEventListener("statechange", () => {
        if (nw.state === "installed") { if (navigator.serviceWorker.controller) offerUpdate(nw); else setState("ready"); }
        if (nw.state === "activated") setState("ready");
      });
    });
    navigator.serviceWorker.ready.then(() => setState("ready"));
    navigator.serviceWorker.addEventListener("controllerchange", () => { if (updateRequested) location.reload(); });
    estimateUsage();
  }

  // The version the open page was built with, and the version the server has now (from the ?v= tag on app.js)
  const runningVersion = () => { const s = document.querySelector('script[src*="app.js"]'); const m = s && /[?&]v=([\w.-]+)/.exec(s.getAttribute("src")); return m ? m[1] : ""; };
  async function serverVersion() {
    const res = await fetch("index.html", { cache: "no-store" });
    if (!res.ok) throw new Error("http " + res.status);
    const m = /app\.js\?v=([\w.-]+)/.exec(await res.text());
    return m ? m[1] : "";
  }

  async function checkVersion(quiet) {
    lastVersionCheck = Date.now();
    try {
      const latest = await serverVersion();
      if (latest && runningVersion() && latest !== runningVersion()) { offerUpdate(null); return true; }
    } catch (e) { if (!quiet) throw e; }
    return false;
  }

  async function checkForUpdates() {
    checkMsg = "Checking…";
    refreshUi();
    try {
      if (reg) { try { await reg.update(); } catch (e) { /* the version check below says whether it matters */ } }
      const found = await checkVersion(false);
      if (reg && reg.waiting && navigator.serviceWorker.controller) { checkMsg = ""; offerUpdate(reg.waiting); return; }
      checkMsg = found ? "" : "You're on the latest version.";
    } catch (e) {
      checkMsg = navigator.onLine ? "Couldn't check just now." : "You're offline, so there's nothing to check.";
    }
    refreshUi();
  }

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && navigator.onLine && Date.now() - lastVersionCheck > 30 * 60 * 1000) checkVersion(true);
  });

  async function clearOfflineCopy() {
    if (!confirm("Remove the offline copy of the site from this device? Your notes and settings are not touched. The site will be saved again next time you're online.")) return;
    try { const regs = await navigator.serviceWorker.getRegistrations(); await Promise.all(regs.map(r => r.unregister())); } catch (e) {}
    try { const names = await caches.keys(); await Promise.all(names.map(n => caches.delete(n))); } catch (e) {}
    location.reload();
  }

  async function estimateUsage() {
    try {
      if (navigator.storage && navigator.storage.estimate) {
        const e = await navigator.storage.estimate();
        if (e && e.usage != null) { usage = e.usage > 1048576 ? (e.usage / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(e.usage / 1024)) + " KB"; refreshUi(); }
      }
    } catch (err) {}
  }

  /* ---------- Offline notice ---------- */

  function onNetwork() {
    document.body.classList.toggle("is-offline", !navigator.onLine);
    if (!navigator.onLine) notice("You're offline. Everything you've opened before is still here.", [], 4500);
    else notice("Back online.", [], 2000);
  }
  window.addEventListener("offline", onNetwork);
  window.addEventListener("online", onNetwork);
  if (!navigator.onLine) document.body.classList.add("is-offline");

  /* ---------- Installing ---------- */

  window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); deferred = e; refreshUi(); });
  window.addEventListener("appinstalled", () => { deferred = null; refreshUi(); notice("Installed. Look for CS Notes on your home screen or desktop.", [], 5000); });

  async function install() {
    if (!deferred) return;
    const d = deferred;
    deferred = null;
    try { d.prompt(); await d.userChoice; } catch (e) {}
    refreshUi();
  }

  /* ---------- Settings section ---------- */

  const STATUS = {
    unsupported: ["warn", "This browser can't save the site for offline use."],
    insecure: ["warn", "Offline use needs a secure (https) address."],
    error: ["warn", "Offline setup didn't finish. It will try again next time you open the site."],
    installing: ["", "Saving the site for offline use\u2026"],
    ready: ["ok", "Ready for offline use. Pages you have opened work without internet."],
  };

  function html() {
    const s = STATUS[state] || STATUS.unsupported;
    let out = '<div class="st-status ' + s[0] + '"><span class="st-dot"></span><span>' + s[1] + "</span></div>";
    if (waiting || newVersion) out += '<div class="st-status warn"><span class="st-dot"></span><span>A new version is ready.</span></div><div class="st-actions"><button type="button" class="fb-btn fb-btn-primary" id="pwaApply">Refresh to update</button></div>';
    if (standalone()) out += '<div class="st-status ok"><span class="st-dot"></span><span>You are using CS Notes as an app.</span></div>';
    else if (deferred) out += '<p>Install CS Notes for a home-screen icon, full-screen reading and offline use.</p><div class="st-actions"><button type="button" class="fb-btn fb-btn-primary" id="pwaInstall">Install app</button></div>';
    else if (isIOS) out += "<p><b>Add to your home screen:</b> tap the Share button in Safari, then <b>Add to Home Screen</b>.</p>";
    else if (supported && secure) out += "<p>To install: open your browser's menu and choose <b>Install app</b> or <b>Add to Home screen</b>.</p>";
    if (reg) out += '<div class="st-actions"><button type="button" class="fb-btn" id="pwaCheck">Check for updates</button><button type="button" class="fb-btn fb-btn-danger" id="pwaClear">Remove offline copy</button></div>';
    if (checkMsg) out += '<p class="st-note" role="status">' + escapeHtml(checkMsg) + "</p>";
    if (usage) out += '<p class="st-note">Storage used on this device: about ' + escapeHtml(usage) + " (the site, fonts and your saved notes).</p>";
    return out;
  }

  function wire(root) {
    const on = (id, fn) => { const b = root.querySelector("#" + id); if (b) b.addEventListener("click", fn); };
    on("pwaApply", applyUpdate);
    on("pwaInstall", install);
    on("pwaCheck", checkForUpdates);
    on("pwaClear", clearOfflineCopy);
  }

  function refreshUi() { if (window.CSNSettings && window.CSNSettings.isOpen()) window.CSNSettings.refresh(); }

  if (window.CSNSettings) window.CSNSettings.addSection({ id: "offline", title: "Offline use & install", order: 40, html: html, wire: wire });

  window.CSNPwa = { state: () => state, canInstall: () => !!deferred, install: install, update: checkForUpdates, hasUpdate: () => !!(waiting || newVersion), runningVersion: runningVersion };

  if (document.readyState === "complete") init(); else window.addEventListener("load", init);
  window.addEventListener("load", () => setTimeout(() => { if (navigator.onLine) checkVersion(true); }, 4000));
})();
