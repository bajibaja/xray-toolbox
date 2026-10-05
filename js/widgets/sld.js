// Widget 6: X-ray scattering length density (SLD) calculator
(function () {
  "use strict";

  function nearestEdgeNote(counts, energyEV) {
    const edgesData = window.XRAYDB.edges || {};
    let best = null;
    for (const sym in counts) {
      const edges = edgesData[sym];
      if (!edges) continue;
      edges.forEach((e) => {
        const dPct = Math.abs(e.energy - energyEV) / energyEV * 100;
        if (dPct < 5 && (!best || dPct < best.dPct)) best = { sym, level: e.level, energy: e.energy, dPct };
      });
    }
    if (!best) return "";
    return `Within ${best.dPct.toFixed(1)}% of the ${best.sym} ${best.level} edge (${XU.formatSig(best.energy, 6)} eV) — expect strong energy dependence here; consider resonant/anomalous contrast.`;
  }

  document.addEventListener("DOMContentLoaded", () => {
    const formulaInput = document.getElementById("sld-formula");
    if (!formulaInput) return;
    const densityInput = document.getElementById("sld-density");
    const energyInput = document.getElementById("sld-energy");
    const energyUnitSel = document.getElementById("sld-energy-unit");
    const wavelengthInput = document.getElementById("sld-wavelength");
    const wavelengthUnitSel = document.getElementById("sld-wavelength-unit");
    const formulaNote = document.getElementById("sld-formula-note");
    const edgeNote = document.getElementById("sld-edge-note");
    const outReal = document.getElementById("sld-out-real");
    const outImag = document.getElementById("sld-out-imag");

    let reqId = 0;

    async function recompute(eKeV) {
      const myId = ++reqId;
      let counts;
      try {
        counts = XU.parseFormula(formulaInput.value);
        formulaNote.textContent = "";
      } catch (e) {
        formulaNote.textContent = "Error: " + e.message;
        outReal.textContent = outImag.textContent = "—";
        edgeNote.textContent = "";
        return;
      }

      const density = parseFloat(densityInput.value);
      if (isNaN(density) || density <= 0 || !(eKeV > 0)) {
        outReal.textContent = outImag.textContent = "—";
        edgeNote.textContent = "";
        return;
      }
      const energyEV = eKeV * 1000;

      let perElement;
      try {
        perElement = await XU.getChantlerForFormula(counts, energyEV);
      } catch (e) {
        if (myId !== reqId) return;
        formulaNote.textContent = "Error: " + e.message;
        outReal.textContent = outImag.textContent = "—";
        edgeNote.textContent = "";
        return;
      }
      if (myId !== reqId) return;

      const M = XU.formulaMolarMass(counts);
      const atomsPerA3 = (XU.CONST.NA * density) / M * 1e-24;

      let sumReal = 0, sumImag = 0;
      for (const el in counts) {
        const n = counts[el];
        const Z = window.XRAYDB.elements[el].Z;
        sumReal += n * (Z + perElement[el].f1);
        sumImag += n * perElement[el].f2;
      }
      const sldReal = XU.CONST.re_A * atomsPerA3 * sumReal;
      const sldImag = XU.CONST.re_A * atomsPerA3 * sumImag;

      outReal.textContent = XU.formatSig(sldReal * 1e6, 5);
      outImag.textContent = XU.formatSig(sldImag * 1e6, 5);
      edgeNote.textContent = nearestEdgeNote(counts, energyEV);
    }

    const ew = XU.bindEnergyWavelength({
      energyInput, energyUnitSel, wavelengthInput, wavelengthUnitSel,
      initialKeV: 8.04778,
      onChange: recompute,
    });

    [formulaInput, densityInput].forEach((el) => el.addEventListener("input", () => recompute(ew.getKeV())));
  });
})();
