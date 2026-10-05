// Widget 4: PDF reciprocal-space <-> real-space calculator
(function () {
  "use strict";

  document.addEventListener("DOMContentLoaded", () => {
    const energyInput = document.getElementById("pdf-energy");
    if (!energyInput) return;
    const energyUnitSel = document.getElementById("pdf-energy-unit");
    const wavelengthInput = document.getElementById("pdf-wavelength");
    const wavelengthUnitSel = document.getElementById("pdf-wavelength-unit");
    const twoThetaMaxInput = document.getElementById("pdf-2theta-max");
    const rmaxInput = document.getElementById("pdf-rmax");
    const outQmax = document.getElementById("pdf-out-qmax");
    const outDr = document.getElementById("pdf-out-dr");
    const outNyquist = document.getElementById("pdf-out-nyquist");
    const outNpts = document.getElementById("pdf-out-npts");

    const targetDrInput = document.getElementById("pdf-target-dr");
    const targetEnergyInput = document.getElementById("pdf-target-energy");
    const targetEnergyUnitSel = document.getElementById("pdf-target-energy-unit");
    const targetWavelengthInput = document.getElementById("pdf-target-wavelength");
    const targetWavelengthUnitSel = document.getElementById("pdf-target-wavelength-unit");
    const outQmaxReq = document.getElementById("pdf-out-qmax-req");
    const out2thetaReq = document.getElementById("pdf-out-2theta-req");
    const reqNote = document.getElementById("pdf-req-note");

    function computeForward(eKeV) {
      const twoThetaMaxDeg = parseFloat(twoThetaMaxInput.value);
      const rmax = parseFloat(rmaxInput.value);
      if (isNaN(twoThetaMaxDeg) || eKeV <= 0) return;
      const lambdaA = XU.energyKeVToWavelengthA(eKeV);
      const thetaMax = (twoThetaMaxDeg / 2) * Math.PI / 180;
      const qmax = (4 * Math.PI * Math.sin(thetaMax)) / lambdaA;
      const dr = Math.PI / qmax;

      outQmax.textContent = XU.formatSig(qmax, 5);
      outDr.textContent = XU.formatSig(dr, 4) + " Å";
      outNyquist.textContent = XU.formatSig(dr, 4) + " Å";
      outNpts.textContent = !isNaN(rmax) && rmax > 0 ? XU.formatSig((2 / Math.PI) * qmax * rmax, 4) : "—";
    }

    function computeReverse(targetEKeV) {
      const targetDr = parseFloat(targetDrInput.value);
      if (isNaN(targetDr) || targetDr <= 0) return;
      const qmaxReq = Math.PI / targetDr;
      outQmaxReq.textContent = XU.formatSig(qmaxReq, 5);
      const lambdaA = XU.energyKeVToWavelengthA(targetEKeV);
      const s = (qmaxReq * lambdaA) / (4 * Math.PI);
      if (s > 1) {
        out2thetaReq.textContent = "—";
        reqNote.textContent = `Not reachable at ${XU.formatSig(targetEKeV, 4)} keV — this Qmax needs sinθ > 1. Use a higher energy (shorter wavelength) or accept coarser resolution.`;
        return;
      }
      const thetaMax = Math.asin(s);
      out2thetaReq.textContent = XU.formatSig((2 * thetaMax * 180) / Math.PI, 5);
      reqNote.textContent = `At ${XU.formatSig(targetEKeV, 4)} keV (λ = ${XU.formatSig(lambdaA, 4)} Å), reaching Qmax = ${XU.formatSig(qmaxReq, 5)} Å⁻¹ requires a maximum 2θ of about ${XU.formatSig((2 * thetaMax * 180) / Math.PI, 4)}°.`;
    }

    const forwardEW = XU.bindEnergyWavelength({
      energyInput, energyUnitSel, wavelengthInput, wavelengthUnitSel,
      initialKeV: 66.4,
      onChange: computeForward,
    });
    const reverseEW = XU.bindEnergyWavelength({
      energyInput: targetEnergyInput, energyUnitSel: targetEnergyUnitSel,
      wavelengthInput: targetWavelengthInput, wavelengthUnitSel: targetWavelengthUnitSel,
      initialKeV: 66.4,
      onChange: computeReverse,
    });

    [twoThetaMaxInput, rmaxInput].forEach((el) => el.addEventListener("input", () => computeForward(forwardEW.getKeV())));
    targetDrInput.addEventListener("input", () => computeReverse(reverseEW.getKeV()));
  });
})();
