// Widget 2: Periodic table of X-ray absorption edges & emission lines
(function () {
  "use strict";

  // Standard periodic-table layout: main body rows 1-7 (18 columns), plus
  // lanthanides (row 9) and actinides (row 10) as a separate footnote block,
  // with a placeholder cell at (6,3) / (7,3) pointing down to each.
  function position(Z) {
    if (Z === 1) return { row: 1, col: 1 };
    if (Z === 2) return { row: 1, col: 18 };
    if (Z >= 3 && Z <= 10) return { row: 2, col: Z <= 4 ? Z - 2 : Z + 8 };
    if (Z >= 11 && Z <= 18) return { row: 3, col: Z <= 12 ? Z - 10 : Z };
    if (Z >= 19 && Z <= 36) return { row: 4, col: Z - 18 };
    if (Z >= 37 && Z <= 54) return { row: 5, col: Z - 36 };
    if (Z === 55) return { row: 6, col: 1 };
    if (Z === 56) return { row: 6, col: 2 };
    if (Z >= 57 && Z <= 71) return { row: 9, col: Z - 54 };
    if (Z >= 72 && Z <= 86) return { row: 6, col: Z - 68 };
    if (Z === 87) return { row: 7, col: 1 };
    if (Z === 88) return { row: 7, col: 2 };
    if (Z >= 89 && Z <= 103) return { row: 10, col: Z - 86 };
    if (Z >= 104 && Z <= 118) return { row: 7, col: Z - 100 };
    return null;
  }

  function fmtEnergy(eV, unit) {
    if (eV == null) return "—";
    // the column header carries the unit; the number itself is aligned on its decimal point by XU.alignTable
    if (unit === "A") return XU.numSpan(XU.formatSig(XU.energyKeVToWavelengthA(eV / 1000), 5));
    return XU.numSpan(XU.formatSig(eV, 6));
  }

  // ---------------- interactive mu(E) plot with edge markers ----------------

  function renderElementPlot(container, symbol, edges) {
    container.innerHTML = '<div class="note">Loading attenuation data…</div>';
    XU.getChantlerData(symbol).then((data) => {
      const edgeEnergies = (edges || []).map((e) => e.energy);
      const maxEdge = edgeEnergies.length ? Math.max(...edgeEnergies) : 2000;
      const minEdge = edgeEnergies.length ? Math.min(...edgeEnergies) : 200;
      const dataMin = data.energy[0], dataMax = data.energy[data.energy.length - 1];
      const lo = Math.max(dataMin, Math.min(200, minEdge * 0.4));
      const hi = Math.min(dataMax, Math.max(40000, maxEdge * 1.6));

      const pts = [];
      for (let i = 0; i < data.energy.length; i++) {
        if (data.energy[i] >= lo && data.energy[i] <= hi) pts.push([data.energy[i], data.muTotal[i]]);
      }
      if (pts.length < 2) { container.innerHTML = '<div class="note">Not enough data to plot.</div>'; return; }

      const muVals = pts.map((p) => p[1]);
      const muMin = Math.min(...muVals) * 0.85, muMax = Math.max(...muVals) * 1.15;

      const W = 700, H = 300, padL = 60, padR = 20, padT = 16, padB = 34;
      const logLo = Math.log10(lo), logHi = Math.log10(hi);
      const logMuMin = Math.log10(muMin), logMuMax = Math.log10(muMax);
      const xScale = (e) => padL + (Math.log10(e) - logLo) / (logHi - logLo) * (W - padL - padR);
      const yScale = (mu) => padT + (1 - (Math.log10(mu) - logMuMin) / (logMuMax - logMuMin)) * (H - padT - padB);

      const linePts = pts.map(([e, mu]) => `${xScale(e).toFixed(1)},${yScale(mu).toFixed(1)}`).join(" ");

      // x-axis ticks at nice decades / half-decades within range
      const ticks = [];
      for (let p = Math.floor(logLo); p <= Math.ceil(logHi); p++) {
        [1, 3].forEach((m) => { const v = m * Math.pow(10, p); if (v >= lo && v <= hi) ticks.push(v); });
      }
      const xTicksSvg = ticks.map((v) => {
        const px = xScale(v);
        const label = v >= 1000 ? XU.formatSig(v / 1000, 3) + "k" : XU.formatSig(v, 3);
        return `<line x1="${px}" y1="${padT}" x2="${px}" y2="${H - padB}" stroke="var(--border-soft)" stroke-width="1"/>
                <text x="${px}" y="${H - padB + 16}" fill="var(--text-dim)" font-size="11" font-family="var(--mono)" text-anchor="middle">${label}</text>`;
      }).join("");

      let edgeMarkers = "";
      (edges || []).forEach((e, idx) => {
        if (e.energy < lo || e.energy > hi) return;
        const px = xScale(e.energy);
        const up = idx % 2 === 0;
        const ty = up ? padT + 12 : H - padB - 8;
        edgeMarkers += `<line x1="${px}" y1="${padT}" x2="${px}" y2="${H - padB}" stroke="var(--amber)" stroke-width="1.2" stroke-dasharray="3 3" opacity="0.8"/>
          <text x="${px}" y="${ty}" fill="var(--amber)" font-size="11" font-weight="600" font-family="var(--mono)" text-anchor="middle">${XU.edgeSVG(e.level)}</text>`;
      });

      const uid = "p" + Math.random().toString(36).slice(2, 8);
      container.innerHTML = `<div class="xplot">
        <svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" id="${uid}">
          <text x="${padL}" y="12" fill="var(--text-dim)" font-size="11" font-family="var(--mono)">μ/ρ, cm²/g (log)</text>
          <text x="${W - padR}" y="${H - 6}" fill="var(--text-dim)" font-size="11" font-family="var(--mono)" text-anchor="end">Energy, eV (log)</text>
          ${xTicksSvg}
          ${edgeMarkers}
          <polyline points="${linePts}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round"/>
          <line id="${uid}-cursor" x1="0" y1="${padT}" x2="0" y2="${H - padB}" stroke="var(--text)" stroke-width="1" opacity="0"/>
          <circle id="${uid}-dot" cx="0" cy="0" r="4" fill="var(--text)" opacity="0"/>
          <rect id="${uid}-overlay" x="${padL}" y="${padT}" width="${W - padL - padR}" height="${H - padT - padB}" fill="transparent"/>
        </svg>
        <div class="xplot-readout" id="${uid}-readout" style="padding:6px 4px 2px;color:var(--text-dim)">Hover the plot to read off μ/ρ at any energy.</div>
      </div>`;

      const svg = document.getElementById(uid);
      const overlay = document.getElementById(uid + "-overlay");
      const cursor = document.getElementById(uid + "-cursor");
      const dot = document.getElementById(uid + "-dot");
      const readout = document.getElementById(uid + "-readout");

      function onMove(clientX, clientY) {
        const rect = svg.getBoundingClientRect();
        const scale = W / rect.width;
        const svgX = (clientX - rect.left) * scale;
        if (svgX < padL || svgX > W - padR) { cursor.setAttribute("opacity", 0); dot.setAttribute("opacity", 0); return; }
        const logE = logLo + (svgX - padL) / (W - padL - padR) * (logHi - logLo);
        const E = Math.pow(10, logE);
        const mu = XU.interpLogLog(E, data.energy, data.muTotal);
        const y = yScale(mu);
        cursor.setAttribute("x1", svgX); cursor.setAttribute("x2", svgX); cursor.setAttribute("opacity", 1);
        dot.setAttribute("cx", svgX); dot.setAttribute("cy", y); dot.setAttribute("opacity", 1);
        const eLabel = E >= 1000 ? XU.formatSig(E / 1000, 5) + " keV" : XU.formatSig(E, 5) + " eV";
        readout.innerHTML = `<strong style="color:var(--accent)">E = ${eLabel}</strong> &nbsp; μ/ρ = ${XU.formatSig(mu, 5)} cm²/g`;
      }
      svg.addEventListener("mousemove", (ev) => onMove(ev.clientX, ev.clientY));
      svg.addEventListener("mouseleave", () => {
        cursor.setAttribute("opacity", 0);
        dot.setAttribute("opacity", 0);
        readout.textContent = "Hover the plot to read off μ/ρ at any energy.";
      });
    }).catch(() => {
      container.innerHTML = `<div class="note warn">No attenuation data available for ${symbol}.</div>`;
    });
  }

  // ---------------- schematic shell/transition diagram ----------------

  function renderLevelDiagram(container, edges, lines) {
    const shellsPresent = new Set((edges || []).map((e) => e.level[0]));
    const order = ["K", "L", "M", "N", "O", "P"];
    const drawOrder = order.filter((s) => shellsPresent.has(s)); // top-to-bottom, K last (bottom)
    if (drawOrder.length < 2 || !lines || !lines.length) {
      container.innerHTML = '<div class="note">Not enough shell data for a transition diagram.</div>';
      return;
    }
    const W = 700, rowGap = 60, padTop = 26, padBottom = 20, padL = 56, padR = 40;
    const H = padTop + (drawOrder.length - 1) * rowGap + padBottom;
    const rowY = {};
    drawOrder.forEach((s, i) => { rowY[s] = padTop + i * rowGap; });

    let rows = "";
    drawOrder.forEach((s) => {
      rows += `<line x1="${padL}" y1="${rowY[s]}" x2="${W - padR}" y2="${rowY[s]}" stroke="var(--border)" stroke-width="1.5"/>`;
      rows += `<text x="${padL - 14}" y="${rowY[s] + 5}" fill="var(--text)" font-size="14" font-weight="700" font-family="var(--mono)" text-anchor="end">${s}</text>`;
    });

    const top = lines.slice().sort((a, b) => b.intensity - a.intensity).slice(0, 8)
      .filter((l) => l.iupac && l.iupac.includes("-"));

    let arrows = "";
    const innerW = W - padL - padR - 60;
    top.forEach((l, i) => {
      const [holeShell, sourceShell] = l.iupac.split("-").map((s) => s[0]);
      if (!(holeShell in rowY) || !(sourceShell in rowY) || holeShell === sourceShell) return;
      const x = padL + 36 + (top.length > 1 ? (i * innerW) / (top.length - 1) : innerW / 2);
      const y1 = rowY[sourceShell], y2 = rowY[holeShell];
      const label = XU.lineSVG(l.siegbahn);
      arrows += `<line x1="${x}" y1="${y1 + 5}" x2="${x}" y2="${y2 - 5}" stroke="var(--accent)" stroke-width="1.6" marker-end="url(#pt-arrowhead)" opacity="0.85"/>`;
      arrows += `<text x="${x + 8}" y="${(y1 + y2) / 2}" fill="var(--accent)" font-size="11.5" font-family="var(--mono)" text-anchor="start">${label}</text>`;
    });

    container.innerHTML = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <marker id="pt-arrowhead" viewBox="0 0 8 8" refX="4" refY="7" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M0,0 L8,0 L4,8 Z" fill="var(--accent)"/>
        </marker>
      </defs>
      ${rows}
      ${arrows}
    </svg>
    <div class="note">Deepest shell (highest binding energy) at the bottom. Arrows show the top emission lines by intensity: an electron falls from the upper shell to fill a vacancy in the lower one, emitting a photon of the labeled line.</div>`;
  }

  document.addEventListener("DOMContentLoaded", () => {
    const grid = document.getElementById("ptable-grid");
    if (!grid) return;
    const detailCard = document.getElementById("pt-detail");
    const detailTitle = document.getElementById("pt-detail-title");
    const edgesBody = document.querySelector("#pt-edges-table tbody");
    const linesBody = document.querySelector("#pt-lines-table tbody");
    const edgesHeader = document.getElementById("pt-edges-energy-header");
    const linesHeader = document.getElementById("pt-lines-energy-header");
    const plotContainer = document.getElementById("pt-plot");
    const diagramContainer = document.getElementById("pt-diagram");
    const thresholdInput = document.getElementById("pt-threshold");
    const thresholdLevel = document.getElementById("pt-threshold-level");
    const thresholdMode = document.getElementById("pt-threshold-mode");
    const unitToggle = document.getElementById("pt-unit-toggle");
    const categoryLegend = document.getElementById("pt-legend-category");

    const elements = window.XRAYDB.elements;
    const edgesData = window.XRAYDB.edges || {};
    const linesData = window.XRAYDB.lines || {};

    const bySymbol = elements;
    const cells = [];
    let ptUnit = "eV";
    let selectedSymbol = null;

    const placeholders = [
      { row: 6, col: 3, label: "57–71" },
      { row: 7, col: 3, label: "89–103" },
    ];

    function buildLegend() {
      categoryLegend.innerHTML = Object.entries(XU.CATEGORY_META)
        .filter(([key]) => key !== "unknown")
        .map(([, meta]) => `<span><span class="swatch" style="background:${meta.color}"></span>${meta.label}</span>`)
        .join("");
    }

    function buildGrid() {
      grid.innerHTML = "";
      for (const sym in bySymbol) {
        const el = bySymbol[sym];
        const pos = position(el.Z);
        if (!pos) continue;
        const hasData = !!(edgesData[sym] || linesData[sym]);
        const cat = XU.elementCategory(el.Z);
        const color = XU.CATEGORY_META[cat].color;
        const div = document.createElement("div");
        div.className = "pcell" + (hasData ? "" : " nodata") + (pos.row >= 9 ? " foot" : "");
        div.style.gridRow = pos.row;
        div.style.gridColumn = pos.col;
        div.style.setProperty("--cat-color", color);
        div.dataset.symbol = sym;
        div.title = `${el.name} — ${XU.CATEGORY_META[cat].label}`;
        div.innerHTML = `<span class="z">${el.Z}</span><span class="sym">${sym}</span>`;
        if (hasData) div.addEventListener("click", () => showDetail(sym));
        grid.appendChild(div);
        cells.push({ sym, el, div, hasData });
      }
      placeholders.forEach((p) => {
        const div = document.createElement("div");
        div.className = "pcell nodata";
        div.style.gridRow = p.row;
        div.style.gridColumn = p.col;
        div.style.fontSize = "9px";
        div.innerHTML = `<span class="sym" style="font-size:9px">${p.label}</span>`;
        grid.appendChild(div);
      });
    }

    // ---- edge / line tables: click a header to sort ----------------------------------------
    const levelRank = (lv) => "KLMNOP".indexOf(lv[0]) * 100 + (parseInt(lv.slice(1), 10) || 0);
    const sortEdges = { key: "energy", dir: -1 };
    const sortLines = { key: "intensity", dir: -1 };

    function edgeColumns() {
      const unitLabel = ptUnit === "A" ? "Wavelength (Å)" : "Energy (eV)";
      return [
        { key: "level", label: "Edge", get: (e) => levelRank(e.level) },
        { key: "energy", label: unitLabel, get: (e) => (ptUnit === "A" ? XU.energyKeVToWavelengthA(e.energy / 1000) : e.energy) },
        { key: "fy", label: "Fluor. yield", get: (e) => e.fluorescenceYield },
        { key: "jump", label: "Jump ratio", get: (e) => e.jumpRatio },
      ];
    }
    function lineColumns() {
      const unitLabel = ptUnit === "A" ? "Wavelength (Å)" : "Energy (eV)";
      return [
        { key: "line", label: "Line", get: (l) => l.siegbahn },
        { key: "iupac", label: "Transition", get: (l) => l.iupac },
        { key: "energy", label: unitLabel, get: (l) => (ptUnit === "A" ? XU.energyKeVToWavelengthA(l.energy / 1000) : l.energy) },
        { key: "intensity", label: "Rel. intensity", get: (l) => l.intensity },
      ];
    }

    function sortRows(rows, cols, state) {
      const col = cols.find((c) => c.key === state.key) || cols[0];
      const val = (r) => col.get(r);
      return rows.slice().sort((x, y) => {
        const a = val(x), b = val(y);
        if (a == null && b == null) return 0;
        if (a == null) return 1;                       // missing values always last
        if (b == null) return -1;
        const c = typeof a === "string" ? a.localeCompare(b) : a - b;
        return state.dir * c;
      });
    }

    function renderHeader(table, cols, state, rerender) {
      const tr = document.createElement("tr");
      cols.forEach((c) => {
        const th = document.createElement("th");
        th.style.cursor = "pointer";
        th.style.userSelect = "none";
        th.title = "Click to sort";
        const arrow = state.key === c.key ? (state.dir > 0 ? " \u25b2" : " \u25bc") : "";
        th.innerHTML = c.label + '<span style="font-size:.7em;color:var(--amber)">' + arrow + "</span>";
        th.addEventListener("click", () => {
          if (state.key === c.key) state.dir = -state.dir;
          else { state.key = c.key; state.dir = c.key === "level" || c.key === "line" || c.key === "iupac" ? 1 : (c.key === "energy" && ptUnit === "A" ? 1 : -1); }
          rerender();
        });
        tr.appendChild(th);
      });
      const thead = table.querySelector("thead");
      thead.innerHTML = "";
      thead.appendChild(tr);
    }

    function renderTables(sym) {
      const edgeCols = edgeColumns(), lineCols = lineColumns();
      const edgesTable = edgesBody.closest("table"), linesTable = linesBody.closest("table");
      renderHeader(edgesTable, edgeCols, sortEdges, () => renderTables(sym));
      renderHeader(linesTable, lineCols, sortLines, () => renderTables(sym));

      const edges = sortRows(edgesData[sym] || [], edgeCols, sortEdges);
      edgesBody.innerHTML = edges
        .map((e) => `<tr><td>${XU.edgeHTML(e.level)}</td><td>${fmtEnergy(e.energy, ptUnit)}</td><td>${e.fluorescenceYield != null ? XU.numSpan(Number(e.fluorescenceYield).toFixed(6)) : "\u2014"}</td><td>${e.jumpRatio != null ? XU.numSpan(Number(e.jumpRatio).toFixed(3)) : "\u2014"}</td></tr>`)
        .join("") || `<tr><td colspan="4">No edge data</td></tr>`;

      const lines = sortRows(linesData[sym] || [], lineCols, sortLines);
      linesBody.innerHTML = lines
        .map((l) => `<tr><td>${XU.lineHTML(l.siegbahn)}</td><td>${XU.iupacHTML(l.iupac)}</td><td>${fmtEnergy(l.energy, ptUnit)}</td><td>${XU.numSpan(Number(l.intensity).toFixed(6))}</td></tr>`)
        .join("") || `<tr><td colspan="4">No line data</td></tr>`;
      XU.alignTable(edgesTable);
      XU.alignTable(linesTable);
    }

    function showDetail(sym) {
      selectedSymbol = sym;
      cells.forEach((c) => c.div.classList.toggle("selected", c.sym === sym));
      const el = bySymbol[sym];
      detailCard.style.display = "";
      detailTitle.textContent = `${el.name} (${sym}), Z = ${el.Z}`;

      renderTables(sym);
      renderElementPlot(plotContainer, sym, edgesData[sym]);
      renderLevelDiagram(diagramContainer, edgesData[sym], linesData[sym]);

      detailCard.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }

    function applyHighlight() {
      const val = parseFloat(thresholdInput.value);
      const level = thresholdLevel.value;
      cells.forEach((c) => c.div.classList.remove("highlight"));
      if (isNaN(val) || val <= 0) return;
      const thresholdEV = val * 1000;
      cells.forEach((c) => {
        const edges = edgesData[c.sym];
        if (!edges) return;
        const above = thresholdMode.value === "above";
        const match = edges.some((e) => (level === "any" || e.level === level) && (above ? e.energy >= thresholdEV : e.energy <= thresholdEV));
        if (match) c.div.classList.add("highlight");
      });
    }

    thresholdInput.addEventListener("input", applyHighlight);
    thresholdLevel.addEventListener("change", applyHighlight);
    thresholdMode.addEventListener("change", applyHighlight);

    unitToggle.querySelectorAll("button").forEach((btn) => {
      btn.addEventListener("click", () => {
        unitToggle.querySelectorAll("button").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        ptUnit = btn.dataset.unit;
        if (selectedSymbol) renderTables(selectedSymbol);
      });
    });

    buildLegend();
    buildGrid();
  });
})();
