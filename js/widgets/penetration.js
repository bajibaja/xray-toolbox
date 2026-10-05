// Widget 5: Penetration depth / attenuation calculator
(function () {
  "use strict";

  const COMMON_DENSITIES = {
    SiO2: { density: 2.65, note: "quartz" },
    H2O: { density: 1.0, note: "water" },
    Al2O3: { density: 3.98, note: "sapphire/alumina" },
    C: { density: 3.51, note: "diamond" },
    Si3N4: { density: 3.44, note: "silicon nitride" },
    TiO2: { density: 4.23, note: "rutile" },
    CaCO3: { density: 2.71, note: "calcite" },
    NaCl: { density: 2.17, note: "halite" },
  };

  function countsEqual(a, b) {
    const ak = Object.keys(a), bk = Object.keys(b);
    if (ak.length !== bk.length) return false;
    return ak.every((k) => Math.abs((a[k] || 0) - (b[k] || 0)) < 1e-9);
  }

  function formatLength(cm) {
    if (!isFinite(cm) || cm <= 0) return "—";
    const um = cm * 1e4;
    if (um < 1) return XU.formatSig(um * 1000, 4) + " nm";
    if (um < 1000) return XU.formatSig(um, 4) + " µm";
    if (um < 1e6) return XU.formatSig(um / 1000, 4) + " mm";
    return XU.formatSig(cm, 4) + " cm";
  }

  function densityNote(counts) {
    const keys = Object.keys(counts);
    if (keys.length === 1 && window.XRAYDB.elements[keys[0]]) {
      const sym = keys[0];
      const d = window.XRAYDB.elements[sym].density;
      return d ? `Pure ${sym}: reference density ≈ ${d} g/cm³ (elemental, room temperature).` : "";
    }
    for (const formula in COMMON_DENSITIES) {
      if (countsEqual(counts, XU.parseFormula(formula))) {
        const c = COMMON_DENSITIES[formula];
        return `${formula} (${c.note}): typical density ≈ ${c.density} g/cm³.`;
      }
    }
    return "Enter the density for this material — it can't be derived from the formula alone.";
  }

  document.addEventListener("DOMContentLoaded", () => {
    const formulaInput = document.getElementById("pen-formula");
    if (!formulaInput) return;
    const densityInput = document.getElementById("pen-density");
    const energyInput = document.getElementById("pen-energy");
    const energyUnitSel = document.getElementById("pen-energy-unit");
    const wavelengthInput = document.getElementById("pen-wavelength");
    const wavelengthUnitSel = document.getElementById("pen-wavelength-unit");
    const formulaNote = document.getElementById("pen-formula-note");
    const outMuOverRho = document.getElementById("pen-out-muoverrho");
    const outMu = document.getElementById("pen-out-mu");
    const outAttenLen = document.getElementById("pen-out-1e");
    const thicknessInput = document.getElementById("pen-thickness");
    const outTransmission = document.getElementById("pen-out-transmission");
    const targetTInput = document.getElementById("pen-target-t");
    const outTargetThickness = document.getElementById("pen-out-target-thickness");

    let reqId = 0;
    let currentMu = null; // cm^-1, cached for the thickness sub-calcs

    function updateTransmission() {
      if (currentMu == null) { outTransmission.textContent = "—"; return; }
      const tUm = parseFloat(thicknessInput.value);
      if (isNaN(tUm) || tUm < 0) { outTransmission.textContent = "—"; return; }
      const T = Math.exp(-currentMu * tUm * 1e-4);
      outTransmission.textContent = XU.formatSig(T, 5);
    }

    function updateTargetThickness() {
      if (currentMu == null) { outTargetThickness.textContent = "—"; return; }
      const T = parseFloat(targetTInput.value);
      if (isNaN(T) || T <= 0 || T >= 1) { outTargetThickness.textContent = "—"; return; }
      const tCm = -Math.log(T) / currentMu;
      outTargetThickness.textContent = formatLength(tCm);
    }

    async function recompute(eKeV) {
      const myId = ++reqId;
      let counts;
      try {
        counts = XU.parseFormula(formulaInput.value);
      } catch (e) {
        formulaNote.textContent = "Error: " + e.message;
        currentMu = null;
        outMuOverRho.textContent = outMu.textContent = outAttenLen.textContent = "—";
        updateTransmission(); updateTargetThickness();
        return;
      }
      formulaNote.textContent = densityNote(counts);

      const density = parseFloat(densityInput.value);
      if (isNaN(density) || density <= 0 || !(eKeV > 0)) {
        currentMu = null;
        outMuOverRho.textContent = outMu.textContent = outAttenLen.textContent = "—";
        updateTransmission(); updateTargetThickness();
        return;
      }
      const energyEV = eKeV * 1000;

      let perElement;
      try {
        perElement = await XU.getChantlerForFormula(counts, energyEV);
      } catch (e) {
        if (myId !== reqId) return;
        formulaNote.textContent = "Error: " + e.message;
        currentMu = null;
        outMuOverRho.textContent = outMu.textContent = outAttenLen.textContent = "—";
        updateTransmission(); updateTargetThickness();
        return;
      }
      if (myId !== reqId) return; // a newer request superseded this one

      const M = XU.formulaMolarMass(counts);
      let muOverRho = 0;
      for (const el in counts) {
        const w = (counts[el] * window.XRAYDB.elements[el].molarMass) / M;
        muOverRho += w * perElement[el].muTotal;
      }
      const mu = density * muOverRho; // cm^-1
      currentMu = mu;

      outMuOverRho.textContent = XU.formatSig(muOverRho, 5);
      outMu.textContent = XU.formatSig(mu, 5);
      outAttenLen.textContent = formatLength(1 / mu);
      updateTransmission();
      updateTargetThickness();
    }

    const ew = XU.bindEnergyWavelength({
      energyInput, energyUnitSel, wavelengthInput, wavelengthUnitSel,
      initialKeV: 17.4,
      onChange: recompute,
    });

    [formulaInput, densityInput].forEach((el) => el.addEventListener("input", () => recompute(ew.getKeV())));
    thicknessInput.addEventListener("input", updateTransmission);
    targetTInput.addEventListener("input", updateTargetThickness);
  });
})();
