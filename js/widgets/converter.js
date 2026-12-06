// Widget 1: Energy <-> Wavelength converter
(function () {
  "use strict";

  document.addEventListener("DOMContentLoaded", () => {
    const energyInput = document.getElementById("conv-energy");
    const energyUnitSel = document.getElementById("conv-energy-unit");
    const wavelengthInput = document.getElementById("conv-wavelength");
    const wavelengthUnitSel = document.getElementById("conv-wavelength-unit");
    const rangeNote = document.getElementById("conv-range-note");
    const axisEl = document.getElementById("conv-source-axis");
    const tableBody = document.querySelector("#conv-source-table tbody");
    if (!energyInput) return; // widget not on this page

    function classify(eKeV) {
      if (eKeV < 0.1) return "below the conventional X-ray range (VUV/soft UV).";
      if (eKeV < 2) return "soft X-ray range.";
      if (eKeV < 5) return "tender X-ray range.";
      if (eKeV <= 100) return "hard X-ray range — typical of lab diffractometers and synchrotron beamlines.";
      return "above the conventional X-ray range (gamma-ray territory).";
    }

    function cell(eV) {
      if (!eV) return "—";
      const keV = eV / 1000;
      const A = XU.energyKeVToWavelengthA(keV);
      return `${XU.numSpan(XU.formatSig(keV, 5))} keV<br><span style="color:var(--text-faint);font-size:14px">${XU.numSpan(XU.formatSig(A, 4))} Å</span>`;
    }

    function renderTable(stateKeV) {
      const sources = (window.XRAYDB && window.XRAYDB.sources) || [];
      tableBody.innerHTML = sources
        .map((s) => {
          const near = Math.abs(s.Ka1 / 1000 - stateKeV) / stateKeV < 0.01;
          return `<tr style="${near ? "background:rgba(29,79,145,0.10)" : ""}">
            <td>${s.name} (${s.element})</td>
            <td>${cell(s.Ka1)}</td>
            <td>${cell(s.Ka2)}</td>
            <td>${cell(s.Kb1)}</td>
          </tr>`;
        })
        .join("");
      XU.alignTable(tableBody.closest("table"));
    }

    function renderAxis(stateKeV) {
      const sources = (window.XRAYDB && window.XRAYDB.sources) || [];
      const W = 900, H = 285, padL = 24, padR = 24;
      const min = 1, max = 100;
      const x = (e) => padL + (Math.log10(e) - Math.log10(min)) / (Math.log10(max) - Math.log10(min)) * (W - padL - padR);
      const axisY = 125;
      const LEVELS = [-34, 34, -70, 70];
      const F = "font-family=\"var(--serif)\"";

      let gridlines = "";
      [1, 2, 3, 5, 10, 20, 30, 50, 100].forEach((v) => {
        const px = x(v);
        const lam = XU.energyKeVToWavelengthA(v);
        gridlines += `<line x1="${px}" y1="46" x2="${px}" y2="${axisY + 100}" stroke="var(--border-soft)" stroke-width="1"/>`;
        gridlines += `<text x="${px}" y="${axisY + 124}" fill="var(--text)" font-size="17" ${F} text-anchor="middle">${v}</text>`;
        gridlines += `<text x="${px}" y="${axisY + 146}" fill="var(--text-faint)" font-size="15" ${F} text-anchor="middle">${XU.formatSig(lam, 3)} Å</text>`;
      });

      let ticks = "";
      sources.slice().sort((a, b) => a.Ka1 - b.Ka1).forEach((s, idx) => {
        const eKeV = s.Ka1 / 1000;
        if (eKeV < min || eKeV > max) return;
        const px = x(eKeV);
        const off = LEVELS[idx % 4], up = off < 0;
        const y2 = axisY + off;
        const ty = up ? y2 - 8 : y2 + 20;
        ticks += `<line x1="${px}" y1="${axisY}" x2="${px}" y2="${y2}" stroke="var(--accent)" stroke-width="2"/>`;
        ticks += `<circle cx="${px}" cy="${y2}" r="3.5" fill="var(--accent)"/>`;
        ticks += `<text x="${px}" y="${ty}" fill="var(--text)" font-size="19" font-weight="700" ${F} text-anchor="middle">${s.element}</text>`;
      });

      let marker = "";
      if (stateKeV >= min && stateKeV <= max) {
        const px = x(stateKeV);
        marker = `<line x1="${px}" y1="26" x2="${px}" y2="${axisY + 28}" stroke="var(--amber)" stroke-width="3"/>
          <circle cx="${px}" cy="${axisY}" r="7" fill="var(--amber)" stroke="#fff" stroke-width="2"/>
          <text x="${px + 8}" y="34" fill="var(--amber)" font-size="16" ${F}>${XU.formatSig(stateKeV, 4)} keV</text>`;
      }

      axisEl.innerHTML = `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;background:#fff;border:0.75px solid var(--border-soft)">
        <line x1="${padL}" y1="${axisY}" x2="${W - padR}" y2="${axisY}" stroke="var(--text)" stroke-width="2"/>
        ${gridlines}
        ${ticks}
        ${marker}
        <text x="${padL}" y="22" fill="var(--text-dim)" font-size="16" font-style="italic" ${F}>photon energy (keV), log scale; wavelength below</text>
      </svg>
      <div class="note">Red marker: the current value. Blue ticks: K\u03b11 lines of common tube anodes.</div>`;
    }

    function updateDerived(stateKeV) {
      rangeNote.textContent = `${XU.formatSig(stateKeV, 5)} keV ≈ ${XU.formatSig(XU.energyKeVToWavelengthA(stateKeV), 5)} Å — ${classify(stateKeV)}`;
      renderTable(stateKeV);
      renderAxis(stateKeV);
    }

    XU.bindEnergyWavelength({
      energyInput, energyUnitSel, wavelengthInput, wavelengthUnitSel,
      initialKeV: 8.04778, // Cu Ka1
      onChange: updateDerived,
    });
  });
})();
