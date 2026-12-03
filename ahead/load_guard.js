/* AHEAD load guard (served at /ahead-guard.js, added to every page by server.LoadGuard).
 *
 * Streamlit loads each widget's code (text inputs, buttons, ...) as a separate file the first time it is needed.
 * If the server is unreachable for those few seconds - Render's free plan waking up or restarting - the browser
 * can't fetch them and Streamlit shows "TypeError: Failed to fetch dynamically imported module" in place of the
 * widget, and the page stays broken until someone reloads it.
 *
 * This script notices that error, shows a small "Reconnecting" note, waits until the server answers its health
 * check again and then reloads the page once. At most 3 reloads in 2 minutes, so it can never loop.
 */
(function () {
  "use strict";
  if (window.__aheadLoadGuard) return;
  window.__aheadLoadGuard = true;

  var KEY = "ahead-load-guard";
  var MAX_RELOADS = 3;
  var WINDOW_MS = 120000;
  var GIVE_UP_MS = 180000;
  var NEEDLES = ["dynamically imported module", "Importing a module script failed", "Failed to fetch dynamically"];
  var recovering = false;
  var observer = null;

  function looksBroken(text) {
    if (!text) return false;
    for (var i = 0; i < NEEDLES.length; i++) {
      if (text.indexOf(NEEDLES[i]) !== -1) return true;
    }
    return false;
  }

  function recentReloads() {
    try {
      var now = Date.now();
      return JSON.parse(sessionStorage.getItem(KEY) || "[]").filter(function (t) { return now - t < WINDOW_MS; });
    } catch (e) {
      return [];
    }
  }

  function note(text) {
    var box = document.getElementById("ahead-load-guard");
    if (!box) {
      box = document.createElement("div");
      box.id = "ahead-load-guard";
      box.setAttribute("role", "status");
      box.style.cssText = "position:fixed;left:50%;top:16px;transform:translateX(-50%);z-index:2147483647;" +
        "background:#0b3b5c;color:#fff;font:600 14px/1.4 system-ui,-apple-system,'Segoe UI',sans-serif;" +
        "padding:10px 18px;border-radius:10px;box-shadow:0 6px 24px rgba(0,0,0,.18);max-width:90vw;text-align:center";
      (document.body || document.documentElement).appendChild(box);
    }
    box.textContent = text;
  }

  function reloadWhenServerAnswers(started, attempt) {
    if (Date.now() - started > GIVE_UP_MS) {
      note("AHEAD is taking longer than usual to start. Please refresh the page in a moment.");
      return;
    }
    var retry = function () {
      setTimeout(function () { reloadWhenServerAnswers(started, attempt + 1); }, Math.min(1500 * (attempt + 1), 6000));
    };
    fetch("/_stcore/health", { cache: "no-store", credentials: "same-origin" })
      .then(function (response) { if (response.ok) { location.reload(); } else { retry(); } })
      .catch(retry);
  }

  function recover() {
    if (recovering) return;
    recovering = true;
    if (observer) observer.disconnect();
    var reloads = recentReloads();
    if (reloads.length >= MAX_RELOADS) {
      note("AHEAD couldn't finish loading. Please check your connection and refresh the page.");
      return;
    }
    reloads.push(Date.now());
    try { sessionStorage.setItem(KEY, JSON.stringify(reloads)); } catch (e) { /* private mode: still fine */ }
    note("Reconnecting to AHEAD…");
    reloadWhenServerAnswers(Date.now(), 0);
  }

  // Vite (Streamlit's bundler) announces failed chunk loads with this event.
  window.addEventListener("vite:preloadError", function (event) {
    if (event && event.preventDefault) event.preventDefault();
    recover();
  });

  window.addEventListener("unhandledrejection", function (event) {
    var reason = event && event.reason;
    if (looksBroken(String((reason && (reason.message || reason)) || ""))) recover();
  });

  // Streamlit catches the error itself and draws it in the page, so also watch what the page shows.
  var pending = false;
  // Only Streamlit's error boxes are read (cheap), never the whole page.
  var ERROR_BOXES = '[data-testid="stAlertContainer"], [data-testid^="stAlertContent"], [data-testid="stException"]';
  function check() {
    pending = false;
    if (recovering) return;
    var boxes = document.querySelectorAll(ERROR_BOXES);
    for (var i = 0; i < boxes.length; i++) {
      if (looksBroken(boxes[i].textContent)) { recover(); return; }
    }
  }
  function start() {
    observer = new MutationObserver(function () {
      if (!pending && !recovering) {
        pending = true;
        setTimeout(check, 400);
      }
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
    check();
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
  // Once the page has loaded properly, forget earlier reloads.
  setTimeout(function () {
    if (!recovering) { try { sessionStorage.removeItem(KEY); } catch (e) { /* ignore */ } }
  }, WINDOW_MS);
})();
