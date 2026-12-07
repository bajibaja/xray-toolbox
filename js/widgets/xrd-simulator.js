// Powder XRD simulator tab.  All numerics happen in the Python library xray.toolbox (via Pyodide, js/xray-py.js);
// this file only handles inputs, the plot (q bottom axis, 2θ top axis, zoom, snapping hkl cursor) and the table.
(function () {
  "use strict";

  const NS = "http://www.w3.org/2000/svg";
  const W = 900, H = 450;
  const M = { l: 64, r: 22, t: 54, b: 60 };
  const PW = W - M.l - M.r, PH = H - M.t - M.b;
  const Y_FULL = 124;                   // default top of the y axis (strongest peak = 100)

  function el(name, attrs, text) {
    const e = document.createElementNS(NS, name);
    for (const k in attrs || {}) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    return e;
  }

  function hklCell(hkl) {               // "h k l" with true minus signs
    return hkl.map((v) => (v < 0 ? "−" + (-v) : String(v))).join(" ");
  }
  function fmtHkl(hkl) { return "(" + hklCell(hkl) + ")"; }

  function niceTicks(lo, hi, target) {
    const span = hi - lo;
    const raw = span / target;
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const f = raw / mag;
    const step = (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * mag;
    const out = [];
    for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + 1e-9; v += step) out.push(Math.round(v / step) * step);
    return out;
  }

  function lowerBound(arr, v) {
    let lo = 0, hi = arr.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] < v) lo = m + 1; else hi = m; }
    return lo;
  }

  // table columns, in the default order: hkl, I_rel, q, 2θ, d, m, F
  const COLUMNS = {
    hkl: { label: "h k l", get: (r) => r.hkl, text: (r) => hklCell(r.hkl), cmp: (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2] },
    I: { label: "I<sub>rel</sub>", get: (r) => r.I, text: (r) => r.I.toFixed(2) },
    q: { label: "<i>q</i> (Å<sup>−1</sup>)", get: (r) => r.q, text: (r) => r.q.toFixed(4) },
    tt: { label: "2θ (°)", get: (r) => r.two_theta, text: (r) => r.two_theta.toFixed(3) },
    d: { label: "<i>d</i> (Å)", get: (r) => r.d, text: (r) => r.d.toFixed(4) },
    m: { label: "m", get: (r) => r.m, text: (r) => String(r.m) },
    F: { label: "|<i>F</i>|", get: (r) => r.F, text: (r) => r.F.toFixed(2) },
  };

  document.addEventListener("DOMContentLoaded", () => {
    const root = document.getElementById("tab-xrd");
    if (!root) return;
    const $ = (id) => document.getElementById(id);
    const structSel = $("xrd-structure"), fileInput = $("xrd-file"), cifText = $("xrd-cif-text");
    const cifApply = $("xrd-cif-apply"), structInfo = $("xrd-structure-info");
    const sourceSel = $("xrd-source"), ka2Row = $("xrd-ka2-row"), ka2Box = $("xrd-ka2");
    const sizeIn = $("xrd-size"), kIn = $("xrd-k"), instIn = $("xrd-inst");
    const qminIn = $("xrd-qmin"), qmaxIn = $("xrd-qmax"), bIn = $("xrd-b"), polSel = $("xrd-pol"), anomBox = $("xrd-anom");
    const runBtn = $("xrd-run"), statusEl = $("xrd-status"), plotHost = $("xrd-plot"), readout = $("xrd-readout");
    const titleEl = $("xrd-title"), table = $("xrd-table"), thead = table.querySelector("thead"), tbody = table.querySelector("tbody");

    let catalog = null, sourcesById = {};
    let result = null, groups = [];
    let applyingPreset = false;
    let runId = 0, timer = null;
    let started = false;
    let view = null;                       // {qlo, qhi, ylo, yhi|null}   (null = full pattern)
    let colOrder = ["hkl", "I", "q", "tt", "d", "m", "F"];
    let sortState = { key: "q", dir: 1 };
    let cursorQ = null;                    // last cursor position, re-applied after redraws

    const esc = XU.escapeHTML;
    function setStatus(msg, isErr) { statusEl.textContent = msg; statusEl.classList.toggle("err", !!isErr); }
    function setStatusHTML(html) { statusEl.innerHTML = html; statusEl.classList.remove("err"); }

    // ---- energy / wavelength: both always available ------------------------------------
    const ew = XU.bindEnergyWavelength({
      energyInput: $("xrd-energy"), energyUnitSel: $("xrd-energy-unit"),
      wavelengthInput: $("xrd-wavelength"), wavelengthUnitSel: $("xrd-wavelength-unit"),
      initialKeV: 12.398419843 / 1.540562,
      onChange: () => {
        if (!applyingPreset) { sourceSel.value = "custom"; ka2Row.style.display = "none"; }
        schedule();
      },
    });

    function currentSource() { return sourceSel.value !== "custom" ? sourcesById[sourceSel.value] : null; }

    // lattice expansion: one value (isotropic) or one per cell edge (anisotropic), in percent
    const expMode = $("xrd-exp-mode"), expIso = $("xrd-exp-iso");
    const expAxes = ["xrd-exp-a", "xrd-exp-b", "xrd-exp-c"].map($);
    let expansionMode = "iso";
    function expansion() {
      const num = (i) => parseFloat(i.value) || 0;
      return expansionMode === "iso" ? [num(expIso), num(expIso), num(expIso)] : expAxes.map(num);
    }
    expMode.querySelectorAll("button").forEach((btn) => btn.addEventListener("click", () => {
      const next = btn.dataset.mode;
      if (next === expansionMode) return;
      if (next === "aniso") expAxes.forEach((i) => { i.value = expIso.value; });   // start from the isotropic value
      expansionMode = next;
      expMode.querySelectorAll("button").forEach((b) => b.classList.toggle("active", b === btn));
      $("xrd-exp-iso-row").style.display = next === "iso" ? "" : "none";
      $("xrd-exp-aniso-row").style.display = next === "aniso" ? "" : "none";
      schedule();
    }));
    [expIso, ...expAxes].forEach((i) => i.addEventListener("input", schedule));

    function params() {
      const lam = XU.energyKeVToWavelengthA(ew.getKeV());
      const src = currentSource();
      const qmin = Math.max(parseFloat(qminIn.value) || 0.3, 0.05);
      const qmax = Math.max(parseFloat(qmaxIn.value) || 6, qmin + 0.2);
      const ttOf = (q) => {
        const s = (q * lam) / (4 * Math.PI);
        return s >= 1 ? 175 : 2 * Math.asin(s) * 180 / Math.PI;
      };
      let pol = polSel.value;
      if (pol === "auto") pol = src ? (src.kind === "lab" ? "unpolarized" : "synchrotron") : "unpolarized";
      const p = {
        size_nm: parseFloat(sizeIn.value) || 0, K: parseFloat(kIn.value) || 0.9,
        instrument_fwhm: Math.max(parseFloat(instIn.value) || 0.001, 0.0005),
        two_theta_min: Math.max(ttOf(qmin), 0.05), two_theta_max: Math.min(ttOf(qmax), 175),
        b_extra: parseFloat(bIn.value) || 0, polarization: pol, anomalous: anomBox.checked,
        n_points: 12000, expansion: expansion(),
      };
      if (src && src.kind === "lab" && ka2Box.checked) p.source = src.id;
      else p.wavelength = lam;
      return p;
    }

    // ---- running the simulation --------------------------------------------------------------
    function schedule() {
      if (!started) return;
      clearTimeout(timer);
      timer = setTimeout(run, 220);
    }

    async function run() {
      if (!started) return;
      const mine = ++runId;
      const text = cifText.value;
      if (!text.trim()) return;
      try {
        setStatus("Simulating…");
        const res = await XrayPy.simulateXRD(text, params());
        if (mine !== runId) return;
        if (!res.ok) { setStatus(res.error, true); return; }
        result = res;
        const doublet = res.wavelengths.length > 1 ? " (K<sub>α1</sub> + K<sub>α2</sub>)" : "";
        setStatusHTML(res.reflections.length + " reflections, λ = " + XU.formatSig(res.wavelength, 6) + " Å" + doublet + ", " + esc(res.polarization) + " polarisation.");
        const info = catalog && catalog.structures.find((s) => s.id === structSel.value);
        structInfo.innerHTML = esc(res.pattern_name || "structure") + " · " + esc(res.formula) + " · " +
          (res.space_group ? XU.spaceGroupHTML(res.space_group) : "space group n/a") +
          " · <i>a</i> = " + res.cell[0].toFixed(4) + ", <i>b</i> = " + res.cell[1].toFixed(4) + ", <i>c</i> = " + res.cell[2].toFixed(4) + " Å" +
          " · <i>V</i> = " + XU.formatSig(res.volume, 5) + " Å<sup>3</sup>" +
          (res.expansion.some((v) => v) ? " <strong>(expanded " + res.expansion.map((v) => (v > 0 ? "+" : "") + v).join(" / ") + " %)</strong>" : "") +
          (info ? ". " + esc(info.note) : "");
        titleEl.textContent = "Pattern — " + (res.pattern_name || "");
        buildGroups();
        view = null;
        draw();
        buildTable();
      } catch (e) {
        if (mine === runId) setStatus(String(e.message || e), true);
      }
    }

    function buildGroups() {
      // merge reflections at (almost) the same position so the cursor can show all of their hkl
      const rs = result.reflections.slice().sort((a, b) => a.q - b.q);
      groups = [];
      for (const r of rs) {
        const g = groups[groups.length - 1];
        if (g && Math.abs(g.q - r.q) < 0.0025) { g.members.push(r); if (r.I > g.maxI) g.maxI = r.I; }
        else groups.push({ q: r.q, members: [r], maxI: r.I });
      }
      groups.forEach((g) => { g.members.sort((a, b) => b.I - a.I); });
    }

    // ---- view / zoom -------------------------------------------------------------------------
    function fullRange() { return [result.q[0], result.q[result.q.length - 1]]; }

    function resetView() {
      view = null;
      if (result) { draw(); reapplyCursor(); }
    }

    function viewBounds() {
      const [fl, fh] = fullRange();
      if (!view) return { qlo: fl, qhi: fh, ylo: 0, yhi: Y_FULL };
      let yhi = view.yhi;
      if (yhi == null) {                                  // auto-fit y to what is visible
        let mx = 0;
        const qs = result.q, ys = result.intensity;
        for (let i = lowerBound(qs, view.qlo); i < qs.length && qs[i] <= view.qhi; i++) if (ys[i] > mx) mx = ys[i];
        yhi = Math.max(mx * 1.24, 2);
      }
      return { qlo: view.qlo, qhi: view.qhi, ylo: view.ylo || 0, yhi };
    }

    function zoomX(factor, centerQ) {
      const b = viewBounds();
      const [fl, fh] = fullRange();
      const c = centerQ == null ? (b.qlo + b.qhi) / 2 : centerQ;
      let lo = c - (c - b.qlo) * factor, hi = c + (b.qhi - c) * factor;
      if (hi - lo >= fh - fl) { resetView(); return; }
      if (hi - lo < 0.02) return;                        // do not zoom past 0.02 1/A
      if (lo < fl) { hi += fl - lo; lo = fl; }
      if (hi > fh) { lo -= hi - fh; hi = fh; }
      view = { qlo: lo, qhi: hi, ylo: 0, yhi: null };
      draw(); reapplyCursor();
    }

    // ---- plot ---------------------------------------------------------------------------------
    let svg, xOfQ, yOf, qOfX, cursorG, bounds, dragRect = null, dragStart = null, panStart = null;

    function profileAt(q) {
      const qs = result.q, ys = result.intensity;
      const hi = qs.length - 1;
      if (q <= qs[0]) return ys[0];
      if (q >= qs[hi]) return ys[hi];
      const j = lowerBound(qs, q);
      const t = (q - qs[j - 1]) / (qs[j] - qs[j - 1]);
      return ys[j - 1] * (1 - t) + ys[j] * t;
    }

    function draw() {
      bounds = viewBounds();
      const { qlo, qhi, ylo, yhi } = bounds;
      const qs = result.q, ys = result.intensity;
      const lam = result.wavelength;
      xOfQ = (q) => M.l + ((q - qlo) / (qhi - qlo)) * PW;
      qOfX = (x) => qlo + ((x - M.l) / PW) * (qhi - qlo);
      yOf = (v) => M.t + PH - ((v - ylo) / (yhi - ylo)) * PH;

      svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Simulated powder diffraction pattern" });
      svg.appendChild(el("rect", { x: M.l, y: M.t, width: PW, height: PH, fill: "#fff", stroke: "#1b1b1b", "stroke-width": 1 }));

      // y grid + axis
      for (const v of niceTicks(ylo, yhi === Y_FULL ? 100 : yhi, 6)) {
        const y = yOf(v);
        svg.appendChild(el("line", { x1: M.l, x2: M.l + PW, y1: y, y2: y, stroke: "#e6e1d2", "stroke-width": 0.75 }));
        svg.appendChild(el("line", { x1: M.l - 5, x2: M.l, y1: y, y2: y, stroke: "#1b1b1b" }));
        svg.appendChild(el("text", { x: M.l - 9, y: y + 5, "text-anchor": "end", "font-size": 15, fill: "#1b1b1b" }, String(+v.toPrecision(3))));
      }
      const yl = el("text", { x: 18, y: M.t + PH / 2, "text-anchor": "middle", "font-size": 17, fill: "#1b1b1b", transform: `rotate(-90 18 ${M.t + PH / 2})` });
      yl.textContent = "Intensity (arb. units)";
      svg.appendChild(yl);

      // bottom axis: q
      for (const q of niceTicks(qlo, qhi, 8)) {
        const x = xOfQ(q);
        svg.appendChild(el("line", { x1: x, x2: x, y1: M.t, y2: M.t + PH, stroke: "#eee9da", "stroke-width": 0.75 }));
        svg.appendChild(el("line", { x1: x, x2: x, y1: M.t + PH, y2: M.t + PH + 5, stroke: "#1b1b1b" }));
        svg.appendChild(el("text", { x, y: M.t + PH + 22, "text-anchor": "middle", "font-size": 15, fill: "#1b1b1b" }, String(+q.toFixed(4))));
      }
      const xl = el("text", { x: M.l + PW / 2, y: H - 14, "text-anchor": "middle", "font-size": 17, fill: "#1b1b1b" });
      xl.appendChild(el("tspan", { "font-style": "italic" }, "q"));
      xl.appendChild(document.createTextNode(" (Å⁻¹)"));
      svg.appendChild(xl);

      // top axis: 2theta at the matching q
      const ttOfQ = (q) => 2 * Math.asin(Math.min((q * lam) / (4 * Math.PI), 1)) * 180 / Math.PI;
      for (const tt of niceTicks(ttOfQ(qlo), ttOfQ(qhi), 9)) {
        const q = (4 * Math.PI * Math.sin((tt * Math.PI) / 360)) / lam;
        const x = xOfQ(q);
        if (x < M.l - 0.5 || x > M.l + PW + 0.5) continue;
        svg.appendChild(el("line", { x1: x, x2: x, y1: M.t - 5, y2: M.t, stroke: "#1b1b1b" }));
        svg.appendChild(el("text", { x, y: M.t - 10, "text-anchor": "middle", "font-size": 15, fill: "#1b1b1b" }, String(+tt.toFixed(3))));
      }
      const tl = el("text", { x: M.l + PW / 2, y: 18, "text-anchor": "middle", "font-size": 17, fill: "#1b1b1b" });
      tl.appendChild(document.createTextNode("2θ (°), λ = " + XU.formatSig(lam, 6) + " Å"));
      svg.appendChild(tl);

      // clip + profile (only the visible part of the data)
      const defs = el("defs");
      const cp = el("clipPath", { id: "xrd-clip" });
      cp.appendChild(el("rect", { x: M.l, y: M.t, width: PW, height: PH }));
      defs.appendChild(cp); svg.appendChild(defs);
      const i0 = Math.max(lowerBound(qs, qlo) - 1, 0);
      let d = "";
      for (let i = i0, n = 0; i < qs.length; i++, n++) {
        d += (n ? "L" : "M") + xOfQ(qs[i]).toFixed(1) + " " + yOf(ys[i]).toFixed(1);
        if (qs[i] > qhi) break;
      }
      svg.appendChild(el("path", { d, fill: "none", stroke: "#1d4f91", "stroke-width": 1.4, "stroke-linejoin": "round", "clip-path": "url(#xrd-clip)" }));

      // reflection ticks along the bottom
      for (const g of groups) {
        if (g.q < qlo || g.q > qhi) continue;
        const x = xOfQ(g.q);
        svg.appendChild(el("line", { x1: x, x2: x, y1: M.t + PH - 1, y2: M.t + PH - 7, stroke: "#b3401a", "stroke-width": 0.8, opacity: 0.85 }));
      }

      // hkl labels for the strongest visible peaks (greedy, no overlap)
      const placed = [];
      const vis = groups.filter((g) => g.q >= qlo && g.q <= qhi).sort((a, b) => b.maxI - a.maxI);
      const zoomed = !!view;
      for (const g of vis) {
        if (placed.length >= (zoomed ? 40 : 24)) break;
        if (!zoomed && g.maxI < 3) break;
        const x = xOfQ(g.q);
        if (x < M.l + 8 || x > M.l + PW - 8) continue;
        if (placed.some((px) => Math.abs(px - x) < 15)) continue;
        const yPeak = yOf(Math.min(Math.max(profileAt(g.q), 0), yhi));
        if (yPeak < M.t + 40) continue;                   // no room for the label
        placed.push(x);
        const label = g.members.slice(0, 2).map((m) => fmtHkl(m.hkl)).join("/");
        const y = yPeak - 7;
        svg.appendChild(el("text", { x: x + 4, y, "font-size": 14, fill: "#3d3d3d", transform: `rotate(-90 ${x + 4} ${y})`, "text-anchor": "start", "clip-path": "url(#xrd-clip)" }, label));
      }

      // selection rectangle (while dragging)
      dragRect = el("rect", { fill: "rgba(29,79,145,0.12)", stroke: "#1d4f91", "stroke-dasharray": "4 3", style: "display:none", "pointer-events": "none" });
      svg.appendChild(dragRect);

      // cursor group: line + dot, and an info box with a FIXED position (top right of the plot)
      cursorG = el("g", { "pointer-events": "none", style: "display:none" });
      cursorG.appendChild(el("line", { id: "xrd-cur-line", y1: M.t, y2: M.t + PH, stroke: "#b3401a", "stroke-width": 1, "stroke-dasharray": "4 3" }));
      cursorG.appendChild(el("circle", { id: "xrd-cur-dot", r: 4.5, fill: "#fff", stroke: "#b3401a", "stroke-width": 2 }));
      const bw = 178, bh = 88, bx = M.l + PW - bw - 8, by = M.t + 8;
      const box = el("g", { id: "xrd-cur-box", transform: `translate(${bx} ${by})` });
      box.appendChild(el("rect", { width: bw, height: bh, fill: "#fffdf5", "fill-opacity": 0.94, stroke: "#1b1b1b", "stroke-width": 0.75 }));
      for (let i = 0; i < 4; i++) box.appendChild(el("text", { class: "xrd-cur-t", "font-size": 15, fill: "#1b1b1b", x: 9, y: 21 + i * 20 }, ""));
      cursorG.appendChild(box);
      svg.appendChild(cursorG);

      svg.addEventListener("mousemove", onMove);
      svg.addEventListener("mouseleave", () => { if (!dragStart && !panStart) { cursorG.style.display = "none"; cursorQ = null; } });
      svg.addEventListener("mousedown", onDown);
      svg.addEventListener("dblclick", () => resetView());
      svg.addEventListener("wheel", (ev) => {
        ev.preventDefault();
        const pt = toSvg(ev);
        if (pt.x < M.l || pt.x > M.l + PW) return;
        zoomX(ev.deltaY < 0 ? 0.8 : 1.25, qOfX(pt.x));
      }, { passive: false });
      plotHost.innerHTML = "";
      plotHost.appendChild(svg);
    }

    function toSvg(ev) {
      const r = svg.getBoundingClientRect();
      return { x: ((ev.clientX - r.left) / r.width) * W, y: ((ev.clientY - r.top) / r.height) * H };
    }

    function nearestGroup(q, tolPx) {
      const tolQ = (tolPx / PW) * (bounds.qhi - bounds.qlo);
      let best = null, bd = Infinity;
      for (const g of groups) {
        const dq = Math.abs(g.q - q);
        if (dq < bd) { bd = dq; best = g; }
      }
      return best && bd <= tolQ ? best : null;
    }

    function onMove(ev) {
      const pt = toSvg(ev);
      if (dragStart) {                                       // drawing the zoom box
        const x0 = Math.max(Math.min(dragStart.x, pt.x), M.l), x1 = Math.min(Math.max(dragStart.x, pt.x), M.l + PW);
        const y0 = Math.max(Math.min(dragStart.y, pt.y), M.t), y1 = Math.min(Math.max(dragStart.y, pt.y), M.t + PH);
        dragRect.setAttribute("x", x0); dragRect.setAttribute("y", y0);
        dragRect.setAttribute("width", Math.max(x1 - x0, 0)); dragRect.setAttribute("height", Math.max(y1 - y0, 0));
        dragRect.style.display = "";
        return;
      }
      if (panStart) {
        const span = panStart.b.qhi - panStart.b.qlo;
        const dq = ((pt.x - panStart.x) / PW) * span;
        const [fl, fh] = fullRange();
        let lo = panStart.b.qlo - dq, hi = panStart.b.qhi - dq;
        if (lo < fl) { hi += fl - lo; lo = fl; }
        if (hi > fh) { lo -= hi - fh; hi = fh; }
        view = { qlo: lo, qhi: hi, ylo: panStart.b.ylo, yhi: panStart.yhi };
        draw();
        return;
      }
      if (pt.x < M.l || pt.x > M.l + PW) { cursorG.style.display = "none"; return; }
      const q = qOfX(pt.x);
      const g = nearestGroup(q, 14);
      showCursor(g ? g.q : q, g);
    }

    function onDown(ev) {
      if (ev.button !== 0) return;
      const pt = toSvg(ev);
      if (pt.x < M.l || pt.x > M.l + PW || pt.y < M.t || pt.y > M.t + PH) return;
      ev.preventDefault();
      if (ev.shiftKey) {
        panStart = { x: pt.x, b: bounds, yhi: view ? view.yhi : null };
      } else {
        dragStart = pt;
      }
      cursorG.style.display = "none";
      const up = (e2) => {
        window.removeEventListener("mouseup", up);
        if (dragStart) {
          const p2 = toSvg(e2);
          const x0 = Math.min(dragStart.x, p2.x), x1 = Math.max(dragStart.x, p2.x);
          const y0 = Math.min(dragStart.y, p2.y), y1 = Math.max(dragStart.y, p2.y);
          const b = bounds;
          dragStart = null;
          if (x1 - x0 > 8 && y1 - y0 > 8) {
            const qlo = Math.max(qOfX(Math.max(x0, M.l)), b.qlo), qhi = Math.min(qOfX(Math.min(x1, M.l + PW)), b.qhi);
            const yAt = (py) => b.ylo + ((M.t + PH - py) / PH) * (b.yhi - b.ylo);
            if (qhi - qlo > 0.02) {
              view = { qlo, qhi, ylo: Math.max(yAt(Math.min(y1, M.t + PH)), 0), yhi: yAt(Math.max(y0, M.t)) };
              if (view.ylo < 0.03 * view.yhi) view.ylo = 0;
            }
          }
          draw();
        }
        panStart = null;
      };
      window.addEventListener("mouseup", up);
    }

    function showCursor(q, g) {
      if (!result) return;
      const lam = result.wavelength;
      const tt = 2 * Math.asin(Math.min((q * lam) / (4 * Math.PI), 1)) * 180 / Math.PI;
      let y = profileAt(q);
      if (g) {                                   // snapped: tolerate the discrete grid (+-1 sample), not neighbouring peaks
        const qs = result.q, ys = result.intensity;
        const i = Math.min(Math.max(lowerBound(qs, q), 1), qs.length - 2);
        y = Math.max(y, ys[i - 1], ys[i], ys[i + 1]);
      }
      cursorQ = { q, snapped: !!g };
      const x = xOfQ(q), py = Math.min(Math.max(yOf(y), M.t), M.t + PH);
      cursorG.style.display = "";
      const line = cursorG.querySelector("#xrd-cur-line");
      line.setAttribute("x1", x); line.setAttribute("x2", x);
      const dot = cursorG.querySelector("#xrd-cur-dot");
      dot.setAttribute("cx", x); dot.setAttribute("cy", py);
      dot.setAttribute("fill", g ? "#b3401a" : "#fff");
      const lines = [
        "q = " + q.toFixed(4) + " Å⁻¹",
        "2θ = " + tt.toFixed(3) + "°",
        "I = " + y.toFixed(1),
        g ? g.members.slice(0, 3).map((m) => fmtHkl(m.hkl)).join(" ") + (g.members.length > 3 ? " …" : "") : "",
      ];
      cursorG.querySelectorAll(".xrd-cur-t").forEach((t, i) => { t.textContent = lines[i]; t.setAttribute("font-weight", i === 3 ? "700" : "400"); });
      if (g) {
        const m = g.members[0];
        readout.innerHTML = g.members.map((mm) => fmtHkl(mm.hkl)).join(" ") + " &nbsp; <i>d</i> = " + m.d.toFixed(4) + " Å, &nbsp;<i>q</i> = " + q.toFixed(4) +
          " Å<sup>−1</sup>, &nbsp;2θ = " + tt.toFixed(3) + "°, &nbsp;<i>I</i><sub>plot</sub> = " + y.toFixed(1) + ", &nbsp;<i>I</i><sub>rel</sub> = " + m.I.toFixed(2) + ", &nbsp;|<i>F</i>| = " + m.F.toFixed(2) + ", &nbsp;<i>m</i> = " + m.m;
      } else {
        readout.innerHTML = "<i>q</i> = " + q.toFixed(4) + " Å<sup>−1</sup>, &nbsp;2θ = " + tt.toFixed(3) + "°, &nbsp;<i>I</i> = " + y.toFixed(1);
      }
    }

    function reapplyCursor() {
      if (cursorQ && cursorQ.q >= bounds.qlo && cursorQ.q <= bounds.qhi) {
        showCursor(cursorQ.q, cursorQ.snapped ? nearestGroup(cursorQ.q, 1) : null);
      } else cursorQ = null;
    }

    // ---- table: sortable and re-orderable columns -----------------------------------------------
    function buildTable() {
      thead.innerHTML = "";
      const tr = document.createElement("tr");
      colOrder.forEach((key) => {
        const c = COLUMNS[key];
        const th = document.createElement("th");
        th.className = "ctr";
        th.draggable = true;
        th.style.cursor = "pointer";
        th.style.userSelect = "none";
        th.title = "Click to sort, drag to move";
        const arrow = sortState.key === key ? (sortState.dir > 0 ? " ▲" : " ▼") : "";
        th.innerHTML = c.label + '<span style="font-size:.7em;color:var(--amber)">' + arrow + "</span>";
        th.addEventListener("click", () => {
          sortState = { key, dir: sortState.key === key ? -sortState.dir : (key === "I" || key === "F" || key === "m" ? -1 : 1) };
          buildTable();
        });
        th.addEventListener("dragstart", (ev) => { ev.dataTransfer.setData("text/plain", key); ev.dataTransfer.effectAllowed = "move"; });
        th.addEventListener("dragover", (ev) => { ev.preventDefault(); th.style.background = "rgba(29,79,145,0.12)"; });
        th.addEventListener("dragleave", () => { th.style.background = ""; });
        th.addEventListener("drop", (ev) => {
          ev.preventDefault();
          th.style.background = "";
          const from = ev.dataTransfer.getData("text/plain");
          if (!from || from === key) return;
          const movingRight = colOrder.indexOf(from) < colOrder.indexOf(key);
          const next = colOrder.filter((k) => k !== from);
          next.splice(next.indexOf(key) + (movingRight ? 1 : 0), 0, from);
          colOrder = next;
          buildTable();
        });
        tr.appendChild(th);
      });
      thead.appendChild(tr);

      const col = COLUMNS[sortState.key];
      const cmp = col.cmp || ((a, b) => a - b);
      const rows = result.reflections.filter((r) => r.I >= 0.01)
        .sort((a, b) => sortState.dir * cmp(col.get(a), col.get(b)) || a.q - b.q);
      // numeric columns: centre the column and align every value on its decimal point
      const dec = {};
      colOrder.forEach((k) => {
        if (k === "hkl") return;
        let mi = 0, mf = 0;
        rows.forEach((r) => { const [a, b = ""] = COLUMNS[k].text(r).split("."); mi = Math.max(mi, a.length); mf = Math.max(mf, b.length); });
        dec[k] = { mi, mf };
      });
      const cell = (k, r) => {
        const t = COLUMNS[k].text(r);
        if (k === "hkl") return `<td class="ctr">${t}</td>`;
        const [a, b] = t.split(".");
        const { mi, mf } = dec[k];
        return `<td class="ctr"><span class="dec" style="--i:${mi}ch;--f:${mf}ch"><span class="di">${a}</span>` +
          (mf ? `<span class="dp">.</span><span class="df">${b || ""}</span>` : "") + "</span></td>";
      };
      tbody.innerHTML = "";
      const frag = document.createDocumentFragment();
      for (const r of rows) {
        const trow = document.createElement("tr");
        trow.style.cursor = "pointer";
        trow.innerHTML = colOrder.map((k) => cell(k, r)).join("");
        trow.addEventListener("click", () => {
          const g = groups.find((gg) => gg.members.includes(r));
          if (r.q < bounds.qlo || r.q > bounds.qhi) resetView();
          showCursor(r.q, g || null);
          plotHost.scrollIntoView({ block: "nearest", behavior: "smooth" });
        });
        frag.appendChild(trow);
      }
      tbody.appendChild(frag);
    }

    // ---- downloads ----------------------------------------------------------------------------
    function download(name, text) {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
      a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }
    $("xrd-dl-xy").addEventListener("click", () => {
      if (!result) return;
      const lines = ["# 2theta(deg) q(1/A) intensity  -- xray.toolbox, wavelength " + result.wavelength + " A"];
      for (let i = 0; i < result.q.length; i++) lines.push(result.two_theta[i] + " " + result.q[i] + " " + result.intensity[i]);
      download("xrd_pattern.xy", lines.join("\n") + "\n");
    });
    $("xrd-dl-csv").addEventListener("click", () => {
      if (!result) return;
      const lines = ["h,k,l,I_rel,q_invA,two_theta_deg,d_A,multiplicity,F"];
      for (const r of result.reflections) lines.push([...r.hkl, r.I, r.q, r.two_theta, r.d, r.m, r.F].join(","));
      download("xrd_reflections.csv", lines.join("\n") + "\n");
    });
    $("xrd-zoom-in").addEventListener("click", () => result && zoomX(0.6));
    $("xrd-zoom-out").addEventListener("click", () => result && zoomX(1.6));
    $("xrd-zoom-reset").addEventListener("click", () => result && resetView());

    // ---- structures and sources ---------------------------------------------------------------
    async function loadBuiltin(id) {
      cifText.value = await XrayPy.call("builtin_cif", id);
      schedule();
    }

    function onSourceChange() {
      const src = currentSource();
      if (!src) { ka2Row.style.display = "none"; schedule(); return; }
      ka2Row.style.display = src.kind === "lab" ? "" : "none";
      applyingPreset = true;
      ew.setKeV(src.energy_keV);
      applyingPreset = false;
      schedule();
    }

    async function start() {
      if (started) return;
      started = true;
      try {
        await XrayPy.init(setStatus);
        catalog = JSON.parse(await XrayPy.call("catalog"));
        catalog.sources.forEach((s) => { sourcesById[s.id] = s; });
        sourceSel.innerHTML = "";
        for (const s of catalog.sources) {
          const o = document.createElement("option");
          o.value = s.id; o.textContent = s.label; sourceSel.appendChild(o);
        }
        const custom = document.createElement("option");
        custom.value = "custom"; custom.textContent = "Custom (enter energy or wavelength)";
        sourceSel.appendChild(custom);
        structSel.innerHTML = "";
        for (const s of catalog.structures) {
          const o = document.createElement("option");
          o.value = s.id; o.textContent = s.name + " — " + XU.spaceGroupPlain(s.space_group); structSel.appendChild(o);
        }
        structSel.value = "NaCl";
        sourceSel.value = "Cu-Ka";
        onSourceChange();
        await loadBuiltin("NaCl");
        await run();
      } catch (e) {
        started = false;
        setStatus(String(e.message || e), true);
      }
    }

    document.addEventListener("tabshown", (ev) => { if (ev.detail.id === "xrd") start(); });
    if (location.hash === "#xrd") start();

    structSel.addEventListener("change", async () => {
      if (structSel.value === "custom") return;
      await loadBuiltin(structSel.value);
    });
    fileInput.addEventListener("change", () => {
      const f = fileInput.files[0];
      if (!f) return;
      const rd = new FileReader();
      rd.onload = () => {
        cifText.value = String(rd.result);
        let o = structSel.querySelector('option[value="custom"]');
        if (!o) { o = document.createElement("option"); o.value = "custom"; structSel.appendChild(o); }
        o.textContent = "Loaded file: " + f.name;
        structSel.value = "custom";
        schedule();
      };
      rd.readAsText(f);
    });
    cifApply.addEventListener("click", () => run());
    sourceSel.addEventListener("change", onSourceChange);
    [sizeIn, kIn, instIn, qminIn, qmaxIn, bIn].forEach((i) => i.addEventListener("input", schedule));
    [polSel, anomBox, ka2Box].forEach((i) => i.addEventListener("change", schedule));
    runBtn.addEventListener("click", () => { if (!started) start(); else run(); });
  });
})();
