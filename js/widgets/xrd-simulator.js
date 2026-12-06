// Powder XRD simulator tab.  All numerics happen in the Python library xray.toolbox (via Pyodide, js/xray-py.js);
// this file only handles inputs, the plot (q bottom axis, 2θ top axis, snapping hkl cursor) and the table.
(function () {
  "use strict";

  const NS = "http://www.w3.org/2000/svg";
  const W = 900, H = 450;
  const M = { l: 64, r: 22, t: 54, b: 60 };

  function el(name, attrs, text) {
    const e = document.createElementNS(NS, name);
    for (const k in attrs || {}) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    return e;
  }

  function fmtHkl(hkl) {
    return "(" + hkl.map((v) => (v < 0 ? "−" + (-v) : String(v))).join(" ") + ")";
  }

  function niceTicks(lo, hi, target) {
    const span = hi - lo;
    const raw = span / target;
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const f = raw / mag;
    const step = (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * mag;
    const out = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Math.round(v / step) * step);
    return out;
  }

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
    const titleEl = $("xrd-title"), tbody = root.querySelector("#xrd-table tbody");

    let catalog = null, sourcesById = {};
    let result = null, groups = [];
    let applyingPreset = false;
    let runId = 0, timer = null;
    let started = false;

    function setStatus(msg, isErr) {
      statusEl.textContent = msg;
      statusEl.classList.toggle("err", !!isErr);
    }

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
        two_theta_min: Math.max(ttOf(qmin), 0.3), two_theta_max: Math.min(ttOf(qmax), 175),
        b_extra: parseFloat(bIn.value) || 0, polarization: pol, anomalous: anomBox.checked,
        n_points: 12000,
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
      let text = cifText.value;
      if (!text.trim()) return;
      try {
        setStatus("Simulating…");
        const res = await XrayPy.simulateXRD(text, params());
        if (mine !== runId) return;
        if (!res.ok) { setStatus(res.error, true); return; }
        result = res;
        setStatus(res.reflections.length + " reflections, λ = " + XU.formatSig(res.wavelength, 6) + " Å" +
          (res.wavelengths.length > 1 ? " (Kα1 + Kα2)" : "") + ", " + res.polarization + " polarisation.");
        structInfo.textContent = (res.pattern_name || "structure") + " · " + res.formula + " · " +
          (res.space_group || "space group n/a") + " · V = " + XU.formatSig(res.volume, 5) + " Å³";
        const info = catalog && catalog.structures.find((s) => s.id === structSel.value);
        if (info) structInfo.textContent += ". " + info.note;
        titleEl.textContent = "Pattern — " + (res.pattern_name || "");
        buildGroups();
        draw();
        fillTable();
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
        if (g && Math.abs(g.q - r.q) < 0.0025) { g.members.push(r); if (r.I > g.maxI) { g.maxI = r.I; } }
        else groups.push({ q: r.q, members: [r], maxI: r.I });
      }
      groups.forEach((g) => {
        g.members.sort((a, b) => b.I - a.I);
        g.two_theta = g.members[0].two_theta;
      });
    }

    // ---- plot ---------------------------------------------------------------------------------
    let svg, xOfQ, yOf, qOfX, cursorG, curState = null;

    function profileAt(q) {
      const qs = result.q, ys = result.intensity;
      let lo = 0, hi = qs.length - 1;
      if (q <= qs[0]) return ys[0];
      if (q >= qs[hi]) return ys[hi];
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (qs[m] <= q) lo = m; else hi = m; }
      const t = (q - qs[lo]) / (qs[hi] - qs[lo]);
      return ys[lo] * (1 - t) + ys[hi] * t;
    }

    function draw() {
      const qs = result.q, ys = result.intensity;
      const qLo = qs[0], qHi = qs[qs.length - 1];
      const lam = result.wavelength;
      const pw = W - M.l - M.r, ph = H - M.t - M.b;
      xOfQ = (q) => M.l + ((q - qLo) / (qHi - qLo)) * pw;
      qOfX = (x) => qLo + ((x - M.l) / pw) * (qHi - qLo);
      yOf = (v) => M.t + ph - (v / 124) * ph;

      svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Simulated powder diffraction pattern" });
      svg.appendChild(el("rect", { x: M.l, y: M.t, width: pw, height: ph, fill: "#fff", stroke: "#1b1b1b", "stroke-width": 1 }));

      // y grid + axis
      for (const v of [0, 20, 40, 60, 80, 100]) {
        const y = yOf(v);
        svg.appendChild(el("line", { x1: M.l, x2: M.l + pw, y1: y, y2: y, stroke: "#e6e1d2", "stroke-width": 0.75 }));
        svg.appendChild(el("line", { x1: M.l - 5, x2: M.l, y1: y, y2: y, stroke: "#1b1b1b" }));
        svg.appendChild(el("text", { x: M.l - 9, y: y + 5, "text-anchor": "end", "font-size": 15, fill: "#1b1b1b" }, String(v)));
      }
      const yl = el("text", { x: 18, y: M.t + ph / 2, "text-anchor": "middle", "font-size": 17, fill: "#1b1b1b", transform: `rotate(-90 18 ${M.t + ph / 2})` });
      yl.textContent = "Intensity (arb. units)";
      svg.appendChild(yl);

      // bottom axis: q
      for (const q of niceTicks(qLo, qHi, 8)) {
        const x = xOfQ(q);
        svg.appendChild(el("line", { x1: x, x2: x, y1: M.t, y2: M.t + ph, stroke: "#eee9da", "stroke-width": 0.75 }));
        svg.appendChild(el("line", { x1: x, x2: x, y1: M.t + ph, y2: M.t + ph + 5, stroke: "#1b1b1b" }));
        svg.appendChild(el("text", { x, y: M.t + ph + 22, "text-anchor": "middle", "font-size": 15, fill: "#1b1b1b" }, String(+q.toFixed(3))));
      }
      const xl = el("text", { x: M.l + pw / 2, y: H - 14, "text-anchor": "middle", "font-size": 17, fill: "#1b1b1b" });
      const qi = el("tspan", { "font-style": "italic" }, "q"); xl.appendChild(qi);
      xl.appendChild(document.createTextNode(" (Å⁻¹)"));
      svg.appendChild(xl);

      // top axis: 2theta at the matching q
      const ttLo = 2 * Math.asin((qLo * lam) / (4 * Math.PI)) * 180 / Math.PI;
      const ttHi = 2 * Math.asin((qHi * lam) / (4 * Math.PI)) * 180 / Math.PI;
      for (const tt of niceTicks(ttLo, ttHi, 9)) {
        const q = (4 * Math.PI * Math.sin((tt * Math.PI) / 360)) / lam;
        const x = xOfQ(q);
        if (x < M.l - 0.5 || x > M.l + pw + 0.5) continue;
        svg.appendChild(el("line", { x1: x, x2: x, y1: M.t - 5, y2: M.t, stroke: "#1b1b1b" }));
        svg.appendChild(el("text", { x, y: M.t - 10, "text-anchor": "middle", "font-size": 15, fill: "#1b1b1b" }, String(+tt.toFixed(2))));
      }
      const tl = el("text", { x: M.l + pw / 2, y: 18, "text-anchor": "middle", "font-size": 17, fill: "#1b1b1b" });
      tl.appendChild(document.createTextNode("2θ (°), λ = " + XU.formatSig(lam, 6) + " Å"));
      svg.appendChild(tl);

      // clip + profile
      const clipId = "xrd-clip";
      const defs = el("defs");
      const cp = el("clipPath", { id: clipId });
      cp.appendChild(el("rect", { x: M.l, y: M.t - 2, width: pw, height: ph + 2 }));
      defs.appendChild(cp); svg.appendChild(defs);
      let d = "";
      for (let i = 0; i < qs.length; i++) d += (i ? "L" : "M") + xOfQ(qs[i]).toFixed(1) + " " + yOf(ys[i]).toFixed(1);
      svg.appendChild(el("path", { d, fill: "none", stroke: "#1d4f91", "stroke-width": 1.4, "stroke-linejoin": "round", "clip-path": `url(#${clipId})` }));

      // reflection ticks along the bottom
      for (const g of groups) {
        const x = xOfQ(g.q);
        if (x < M.l || x > M.l + pw) continue;
        svg.appendChild(el("line", { x1: x, x2: x, y1: M.t + ph - 1, y2: M.t + ph - 7, stroke: "#b3401a", "stroke-width": 0.8, opacity: 0.85 }));
      }

      // hkl labels for the strongest peaks (greedy, no overlap)
      const placed = [];
      const byI = groups.slice().sort((a, b) => b.maxI - a.maxI);
      for (const g of byI) {
        if (g.maxI < 3 || placed.length >= 24) break;
        const x = xOfQ(g.q);
        if (x < M.l + 8 || x > M.l + pw - 8) continue;
        if (placed.some((px) => Math.abs(px - x) < 15)) continue;
        placed.push(x);
        const y = Math.max(yOf(Math.min(profileAt(g.q), 105)) - 7, M.t + 4);
        const label = g.members.slice(0, 2).map((m) => fmtHkl(m.hkl)).join("/");
        svg.appendChild(el("text", { x: x + 4, y, "font-size": 14, fill: "#3d3d3d", transform: `rotate(-90 ${x + 4} ${y})`, "text-anchor": "start" }, label));
      }

      // cursor group
      cursorG = el("g", { "pointer-events": "none", style: "display:none" });
      cursorG.appendChild(el("line", { id: "xrd-cur-line", y1: M.t, y2: M.t + ph, stroke: "#b3401a", "stroke-width": 1, "stroke-dasharray": "4 3" }));
      cursorG.appendChild(el("circle", { id: "xrd-cur-dot", r: 4.5, fill: "#fff", stroke: "#b3401a", "stroke-width": 2 }));
      const box = el("g", { id: "xrd-cur-box" });
      box.appendChild(el("rect", { id: "xrd-cur-bg", width: 168, height: 84, fill: "#fffdf5", stroke: "#1b1b1b", "stroke-width": 0.75 }));
      for (let i = 0; i < 4; i++) box.appendChild(el("text", { class: "xrd-cur-t", "font-size": 15, fill: "#1b1b1b", x: 8, y: 20 + i * 19 }, ""));
      cursorG.appendChild(box);
      svg.appendChild(cursorG);

      svg.addEventListener("mousemove", onMove);
      svg.addEventListener("mouseleave", () => { cursorG.style.display = "none"; curState = null; });
      plotHost.innerHTML = "";
      plotHost.appendChild(svg);
    }

    function nearestGroup(q, tolPx) {
      const pw = W - M.l - M.r, qSpan = result.q[result.q.length - 1] - result.q[0];
      const tolQ = (tolPx / pw) * qSpan;
      let best = null, bd = Infinity;
      for (const g of groups) {
        const dq = Math.abs(g.q - q);
        if (dq < bd) { bd = dq; best = g; }
      }
      return best && bd <= tolQ ? best : null;
    }

    function onMove(ev) {
      const r = svg.getBoundingClientRect();
      const x = ((ev.clientX - r.left) / r.width) * W;
      const pw = W - M.l - M.r;
      if (x < M.l || x > M.l + pw) { cursorG.style.display = "none"; return; }
      const q = qOfX(x);
      const g = nearestGroup(q, 14 * (W / r.width));
      showCursor(g ? g.q : q, g);
    }

    function showCursor(q, g) {
      if (!result) return;
      const lam = result.wavelength;
      const tt = 2 * Math.asin(Math.min((q * lam) / (4 * Math.PI), 1)) * 180 / Math.PI;
      let y = profileAt(q);
      if (g) {                                   // snapped: tolerate the discrete grid (look +-1 sample), not neighbouring peaks
        const qs = result.q, ys = result.intensity;
        const i = Math.min(Math.max(qs.findIndex((v) => v >= q), 1), qs.length - 2);
        y = Math.max(y, ys[i - 1], ys[i], ys[i + 1]);
      }
      const x = xOfQ(q), py = yOf(y);
      cursorG.style.display = "";
      const line = cursorG.querySelector("#xrd-cur-line");
      line.setAttribute("x1", x); line.setAttribute("x2", x);
      const dot = cursorG.querySelector("#xrd-cur-dot");
      dot.setAttribute("cx", x); dot.setAttribute("cy", py);
      dot.setAttribute("fill", g ? "#b3401a" : "#fff");
      const bg = cursorG.querySelector("#xrd-cur-bg");
      const bw = 168, bh = 84;
      let bx = x + 12; if (bx + bw > W - M.r) bx = x - 12 - bw;
      let by = Math.min(Math.max(py - bh / 2, M.t + 4), M.t + (H - M.t - M.b) - bh - 14);
      cursorG.querySelector("#xrd-cur-box").setAttribute("transform", `translate(${bx} ${by})`);
      const lines = [
        "q = " + q.toFixed(4) + " Å⁻¹",
        "2θ = " + tt.toFixed(3) + "°",
        "I = " + y.toFixed(1),
        g ? g.members.slice(0, 3).map((m) => fmtHkl(m.hkl)).join(" ") + (g.members.length > 3 ? " …" : "") : "",
      ];
      cursorG.querySelectorAll(".xrd-cur-t").forEach((t, i) => { t.textContent = lines[i]; t.setAttribute("font-weight", i === 3 ? "700" : "400"); });
      bg.setAttribute("height", g ? bh : bh - 19);
      if (g) {
        const m = g.members[0];
        readout.textContent = g.members.map((mm) => fmtHkl(mm.hkl)).join(" ") + "   d = " + mm_d(m) + " Å,  q = " + q.toFixed(4) +
          " Å⁻¹,  2θ = " + tt.toFixed(3) + "°,  I(plot) = " + y.toFixed(1) + ",  I_rel = " + m.I.toFixed(2) + ",  |F| = " + m.F.toFixed(2) + ",  m = " + m.m;
      } else {
        readout.textContent = "q = " + q.toFixed(4) + " Å⁻¹,  2θ = " + tt.toFixed(3) + "°,  I = " + y.toFixed(1);
      }
      curState = { q, g };
    }
    function mm_d(m) { return m.d.toFixed(4); }

    // ---- table ---------------------------------------------------------------------------------
    function fillTable() {
      tbody.innerHTML = "";
      const frag = document.createDocumentFragment();
      for (const r of result.reflections) {
        if (r.I < 0.01) continue;
        const tr = document.createElement("tr");
        tr.style.cursor = "pointer";
        tr.innerHTML = `<td>${fmtHkl(r.hkl).slice(1, -1)}</td><td class="num">${r.m}</td><td class="num">${r.d.toFixed(4)}</td>` +
          `<td class="num">${r.two_theta.toFixed(3)}</td><td class="num">${r.q.toFixed(4)}</td>` +
          `<td class="num">${r.I.toFixed(2)}</td><td class="num">${r.F.toFixed(2)}</td>`;
        tr.addEventListener("click", () => {
          const g = groups.find((gg) => gg.members.includes(r));
          showCursor(r.q, g || null);
          plotHost.scrollIntoView({ block: "nearest", behavior: "smooth" });
        });
        frag.appendChild(tr);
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
      const lines = ["h,k,l,multiplicity,d_A,two_theta_deg,q_invA,I_rel,F"];
      for (const r of result.reflections) lines.push([...r.hkl, r.m, r.d, r.two_theta, r.q, r.I, r.F].join(","));
      download("xrd_reflections.csv", lines.join("\n") + "\n");
    });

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
          o.value = s.id; o.textContent = s.name + " — " + s.space_group; structSel.appendChild(o);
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
      const id = structSel.value;
      if (id === "custom") return;
      const info = catalog.structures.find((s) => s.id === id);
      await loadBuiltin(id);
      if (info) structInfo.textContent = info.note;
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
