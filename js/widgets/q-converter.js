// Widget 3: 2theta <-> q <-> d-spacing converter, plus Scherrer crystallite size
(function () {
  "use strict";

  document.addEventListener("DOMContentLoaded", () => {
    const energyInput = document.getElementById("q-energy");
    if (!energyInput) return;
    const energyUnitSel = document.getElementById("q-energy-unit");
    const wavelengthInput = document.getElementById("q-wavelength");
    const wavelengthUnitSel = document.getElementById("q-wavelength-unit");

    const modeToggle = document.getElementById("q-mode-toggle");
    const input2theta = document.getElementById("q-2theta");
    const inputQ = document.getElementById("q-qval");
    const inputD = document.getElementById("q-dval");
    const box2theta = document.getElementById("q-input-2theta");
    const boxQ = document.getElementById("q-input-q");
    const boxD = document.getElementById("q-input-d");

    const out2theta = document.getElementById("q-out-2theta");
    const outQ = document.getElementById("q-out-q");
    const outD = document.getElementById("q-out-d");
    const approxNote = document.getElementById("q-approx-note");

    const csModeToggle = document.getElementById("cs-mode-toggle");
    const csInput2theta = document.getElementById("cs-input-2theta");
    const csInputQ = document.getElementById("cs-input-q");
    const cs2thetaPos = document.getElementById("cs-2theta-pos");
    const cs2thetaFwhm = document.getElementById("cs-2theta-fwhm");
    const csQFwhm = document.getElementById("cs-q-fwhm");
    const csK = document.getElementById("cs-k");
    const csOutSize = document.getElementById("cs-out-size");

    let mode = "from2theta";
    let csMode = "2theta";

    function compute(lambdaA) {
      let twoThetaDeg, q, d;
      approxNote.textContent = "";

      if (mode === "from2theta") {
        twoThetaDeg = parseFloat(input2theta.value);
        if (isNaN(twoThetaDeg)) return;
        const theta = (twoThetaDeg / 2) * Math.PI / 180;
        q = (4 * Math.PI * Math.sin(theta)) / lambdaA;
        d = q > 0 ? (2 * Math.PI) / q : Infinity;
      } else if (mode === "fromq") {
        q = parseFloat(inputQ.value);
        if (isNaN(q) || q <= 0) return;
        const s = (q * lambdaA) / (4 * Math.PI);
        if (s > 1) { approxNote.textContent = "This q is not reachable at the current wavelength (sinθ > 1) — use a shorter wavelength."; out2theta.textContent = outQ.textContent = outD.textContent = "—"; return; }
        const theta = Math.asin(s);
        twoThetaDeg = (2 * theta * 180) / Math.PI;
        d = (2 * Math.PI) / q;
      } else if (mode === "fromd") {
        d = parseFloat(inputD.value);
        if (isNaN(d) || d <= 0) return;
        q = (2 * Math.PI) / d;
        const s = (q * lambdaA) / (4 * Math.PI);
        if (s > 1) { approxNote.textContent = "This d-spacing is not reachable at the current wavelength (sinθ > 1) — use a shorter wavelength."; out2theta.textContent = outQ.textContent = outD.textContent = "—"; return; }
        const theta = Math.asin(s);
        twoThetaDeg = (2 * theta * 180) / Math.PI;
      }

      out2theta.textContent = XU.formatSig(twoThetaDeg, 5);
      outQ.textContent = XU.formatSig(q, 5);
      outD.textContent = XU.formatSig(d, 5);
    }

    function formatLengthA(A) {
      if (!isFinite(A) || A <= 0) return "—";
      if (A < 10) return XU.formatSig(A, 4) + " Å";
      if (A < 10000) return XU.formatSig(A / 10, 4) + " nm";
      return XU.formatSig(A / 1e7, 4) + " mm";
    }

    function computeScherrer(lambdaA) {
      const K = parseFloat(csK.value);
      if (isNaN(K) || K <= 0 || !lambdaA) { csOutSize.textContent = "—"; return; }

      let D;
      if (csMode === "2theta") {
        const posDeg = parseFloat(cs2thetaPos.value);
        const fwhmDeg = parseFloat(cs2thetaFwhm.value);
        if (isNaN(posDeg) || isNaN(fwhmDeg) || fwhmDeg <= 0) { csOutSize.textContent = "—"; return; }
        const theta = (posDeg / 2) * Math.PI / 180;
        const beta = fwhmDeg * Math.PI / 180;
        D = (K * lambdaA) / (beta * Math.cos(theta));
      } else {
        const dq = parseFloat(csQFwhm.value);
        if (isNaN(dq) || dq <= 0) { csOutSize.textContent = "—"; return; }
        D = (2 * Math.PI * K) / dq;
      }
      csOutSize.textContent = formatLengthA(D);
    }

    const ew = XU.bindEnergyWavelength({
      energyInput, energyUnitSel, wavelengthInput, wavelengthUnitSel,
      initialKeV: 17.4, // Mo Ka1-ish default
      onChange: (keV) => {
        const lambdaA = XU.energyKeVToWavelengthA(keV);
        compute(lambdaA);
        computeScherrer(lambdaA);
      },
    });

    modeToggle.querySelectorAll("button").forEach((btn) => {
      btn.addEventListener("click", () => {
        modeToggle.querySelectorAll("button").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        mode = btn.dataset.mode;
        box2theta.style.display = mode === "from2theta" ? "" : "none";
        boxQ.style.display = mode === "fromq" ? "" : "none";
        boxD.style.display = mode === "fromd" ? "" : "none";
        compute(XU.energyKeVToWavelengthA(ew.getKeV()));
      });
    });
    [input2theta, inputQ, inputD].forEach((el) =>
      el.addEventListener("input", () => compute(XU.energyKeVToWavelengthA(ew.getKeV())))
    );

    csModeToggle.querySelectorAll("button").forEach((btn) => {
      btn.addEventListener("click", () => {
        csModeToggle.querySelectorAll("button").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        csMode = btn.dataset.mode;
        csInput2theta.style.display = csMode === "2theta" ? "" : "none";
        csInputQ.style.display = csMode === "q" ? "" : "none";
        computeScherrer(XU.energyKeVToWavelengthA(ew.getKeV()));
      });
    });
    [cs2thetaPos, cs2thetaFwhm, csQFwhm, csK].forEach((el) =>
      el.addEventListener("input", () => computeScherrer(XU.energyKeVToWavelengthA(ew.getKeV())))
    );
  });
})();
