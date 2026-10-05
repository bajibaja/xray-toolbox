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
      return `${XU.formatSig(keV, 5)} keV<br><span style="color:var(--text-faint);font-size:11px">${XU.formatSig(A, 4)} Å</span>`;
    }

    function renderTable(stateKeV) {
      const sources = (window.XRAYDB && window.XRAYDB.sources) || [];
      tableBody.innerHTML = sources
        .map((s) => {
          const near = Math.abs(s.Ka1 / 1000 - stateKeV) / stateKeV < 0.01;
          return `<tr style="${near ? "background:rgba(79,216,232,0.1)" : ""}">
            <td>${s.name} (${s.element})</td>
            <td>${cell(s.Ka1)}</td>
            <td>${cell(s.Ka2)}</td>
            <td>${cell(s.Kb1)}</td>
          </tr>`;
        })
        .join("");
    }

    function renderAxis(stateKeV) {
      const sources = (window.XRAYDB && window.XRAYDB.sources) || [];
      const W = 640, H = 190, padL = 20, padR = 20;
      const min = 1, max = 100;
      const x = (e) => padL + (Math.log10(e) - Math.log10(min)) / (Math.log10(max) - Math.log10(min)) * (W - padL - padR);
      const axisY = 100;

      let gridlines = "";
      [1, 2, 5, 10, 20, 50, 100].forEach((v) => {
        const px = x(v);
        gridlines += `<line x1="${px}" y1="30" x2="${px}" y2="${axisY + 60}" stroke="var(--border-soft)" stroke-width="1"/>`;
        gridlines += `<text x="${px}" y="${axisY + 76}" fill="var(--text-dim)" font-size="12" font-family="var(--mono)" text-anchor="middle">${v}</text>`;
      });

      let ticks = "";
      sources.forEach((s, idx) => {
        const eKeV = s.Ka1 / 1000;
        if (eKeV < min || eKeV > max) return;
        const px = x(eKeV);
        const up = idx % 2 === 0;
        const y1 = axisY, y2 = up ? axisY - 28 : axisY + 28;
        const ty = up ? axisY - 34 : axisY + 42;
        ticks += `<line x1="${px}" y1="${y1}" x2="${px}" y2="${y2}" stroke="var(--accent-dim)" stroke-width="1.5"/>`;
        ticks += `<circle cx="${px}" cy="${y2}" r="2.5" fill="var(--accent-dim)"/>`;
        ticks += `<text x="${px}" y="${ty}" fill="var(--text)" font-size="13" font-weight="600" font-family="var(--mono)" text-anchor="middle">${s.element}</text>`;
      });

      let marker = "";
      if (stateKeV >= min && stateKeV <= max) {
        const px = x(stateKeV);
        marker = `<line x1="${px}" y1="20" x2="${px}" y2="${axisY + 20}" stroke="var(--amber)" stroke-width="3"/>
          <circle cx="${px}" cy="${axisY}" r="7" fill="var(--amber)" stroke="var(--bg-panel)" stroke-width="2"/>
          <circle cx="${px}" cy="${axisY}" r="12" fill="none" stroke="var(--amber)" stroke-width="1.5" opacity="0.5"/>`;
      }

      axisEl.innerHTML = `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;background:var(--bg-raised);border:1px solid var(--border-soft);border-radius:8px">
        <line x1="${padL}" y1="${axisY}" x2="${W - padR}" y2="${axisY}" stroke="var(--text-dim)" stroke-width="2"/>
        ${gridlines}
        ${ticks}
        ${marker}
        <text x="${padL}" y="18" fill="var(--text-dim)" font-size="12" font-family="var(--mono)">1–100 keV, log scale</text>
      </svg>
      <div class="note">Amber marker: current value. Cyan ticks: common tube-anode Kα1 lines.</div>`;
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
