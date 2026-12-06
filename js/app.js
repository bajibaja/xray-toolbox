// Tab routing (hash-based) + one-time KaTeX render pass.
(function () {
  "use strict";

  document.addEventListener("DOMContentLoaded", () => {
    const tabButtons = Array.from(document.querySelectorAll("nav.tabs button[data-tab]"));
    const panels = Array.from(document.querySelectorAll("section.tab-panel"));

    function showTab(name, updateHash) {
      if (!document.getElementById("tab-" + name)) return;
      tabButtons.forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
      panels.forEach((p) => p.classList.toggle("active", p.id === "tab-" + name));
      if (updateHash !== false) history.replaceState(null, "", "#" + name);
      window.scrollTo({ top: 0, behavior: "instant" in window ? "instant" : "auto" });
      document.dispatchEvent(new CustomEvent("tabshown", { detail: { id: name } }));
    }

    tabButtons.forEach((b) => b.addEventListener("click", () => showTab(b.dataset.tab)));
    document.querySelectorAll("[data-goto]").forEach((el) =>
      el.addEventListener("click", () => showTab(el.dataset.goto))
    );
    window.addEventListener("hashchange", () => {
      const t = location.hash.slice(1);
      if (t) showTab(t, false);
    });

    const initial = location.hash.slice(1);
    document.addEventListener("tabshown", (ev) => {
      if (ev.detail.id !== "crystal-viewer") return;
      const f = document.getElementById("crystal-viewer-frame");
      if (f && !f.src) f.src = f.dataset.src;
    });

    XU.renderMath(document.body);
    if (initial) showTab(initial, false);
  });
})();
