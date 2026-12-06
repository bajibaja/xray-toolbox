// Shared constants, unit conversions, chemical-formula parsing, interpolation,
// and lazy-loading helpers used by all widgets.
(function (global) {
  "use strict";

  const CONST = {
    hc_keV_A: 12.398419843320026, // keV * Angstrom (CODATA hc)
    re_A: 2.8179403227e-5,        // classical electron radius, Angstrom
    NA: 6.02214076e23,            // Avogadro's number, 1/mol
  };

  // ---------------- energy / wavelength ----------------

  function energyKeVToWavelengthA(eKeV) {
    return CONST.hc_keV_A / eKeV;
  }
  function wavelengthAToEnergyKeV(lambdaA) {
    return CONST.hc_keV_A / lambdaA;
  }

  const ENERGY_UNITS = { eV: 1e-3, keV: 1 }; // factor to keV
  const LENGTH_UNITS = { pm: 1e-2, A: 1, nm: 10 }; // factor to Angstrom

  function toKeV(value, unit) { return value * (ENERGY_UNITS[unit] ?? 1); }
  function fromKeV(valueKeV, unit) { return valueKeV / (ENERGY_UNITS[unit] ?? 1); }
  function toAngstrom(value, unit) { return value * (LENGTH_UNITS[unit] ?? 1); }
  function fromAngstrom(valueA, unit) { return valueA / (LENGTH_UNITS[unit] ?? 1); }

  // Wires up a linked energy-field/unit + wavelength-field/unit pair so either
  // side can be edited and the other stays in sync. Used by every widget that
  // asks for an energy or wavelength, so both are always available together.
  function bindEnergyWavelength(opts) {
    const { energyInput, energyUnitSel, wavelengthInput, wavelengthUnitSel, onChange } = opts;
    let stateKeV = opts.initialKeV;

    function syncEnergyField() { energyInput.value = formatSig(fromKeV(stateKeV, energyUnitSel.value), 6); }
    function syncWavelengthField() {
      const lambdaA = energyKeVToWavelengthA(stateKeV);
      wavelengthInput.value = formatSig(fromAngstrom(lambdaA, wavelengthUnitSel.value), 6);
    }
    function fire() { if (onChange) onChange(stateKeV); }

    energyInput.addEventListener("input", () => {
      const v = parseFloat(energyInput.value);
      if (isNaN(v) || v <= 0) return;
      stateKeV = toKeV(v, energyUnitSel.value);
      syncWavelengthField();
      fire();
    });
    wavelengthInput.addEventListener("input", () => {
      const v = parseFloat(wavelengthInput.value);
      if (isNaN(v) || v <= 0) return;
      const lambdaA = toAngstrom(v, wavelengthUnitSel.value);
      stateKeV = wavelengthAToEnergyKeV(lambdaA);
      syncEnergyField();
      fire();
    });
    energyUnitSel.addEventListener("change", syncEnergyField);
    wavelengthUnitSel.addEventListener("change", syncWavelengthField);

    syncEnergyField();
    syncWavelengthField();
    fire();

    return {
      getKeV: () => stateKeV,
      setKeV: (k) => { stateKeV = k; syncEnergyField(); syncWavelengthField(); fire(); },
    };
  }

  // ---------------- Siegbahn -> Greek-letter display ----------------

  const GREEK_MAP = { a: "α", b: "β", g: "γ", z: "ζ", n: "η" };
  function formatSiegbahn(sym) {
    return (sym || "").replace(/[a-z]/g, (c) => GREEK_MAP[c] || c);
  }

  // ---------------- typeset labels: indices as subscripts ----------------
  // Siegbahn line  "Ka1" -> K with subscript "α1";   edge "L3" -> L with subscript "3";   IUPAC "K-L3" -> K–L3.

  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  function splitLine(sym) {            // "Ka1" -> ["K", "α1"];  "Ll" -> ["L", "l"]
    const m = /^([A-Z])(.*)$/.exec(sym || "");
    return m ? [m[1], formatSiegbahn(m[2])] : [sym || "", ""];
  }
  function splitEdge(level) {          // "L3" -> ["L", "3"]
    const m = /^([A-Z])(.*)$/.exec(level || "");
    return m ? [m[1], m[2]] : [level || "", ""];
  }
  const subHTML = (main, idx) => (idx ? `${esc(main)}<sub>${esc(idx)}</sub>` : esc(main));
  const lineHTML = (sym) => subHTML(...splitLine(sym));
  const edgeHTML = (lvl) => subHTML(...splitEdge(lvl));
  const iupacHTML = (iupac) => String(iupac || "").split("-").map(edgeHTML).join("\u2013");
  // SVG: the subscript tspan must be the last piece of its <text> element.
  const SUB_ATTR = 'dy="0.32em" font-size="72%"';
  const subSVG = (main, idx) => (idx ? `${esc(main)}<tspan ${SUB_ATTR}>${esc(idx)}</tspan>` : esc(main));
  const lineSVG = (sym) => subSVG(...splitLine(sym));
  const edgeSVG = (lvl) => subSVG(...splitEdge(lvl));


  // ---------------- tables: centre numeric columns, align values on the decimal point ----------------
  // Mark numbers in cells with numSpan(text); then call alignTable(table) once the rows are in the DOM.
  const numSpan = (t) => `<span class="nv">${esc(t)}</span>`;
  function alignTable(table) {
    if (!table) return;
    const groups = {};
    const items = [];
    table.querySelectorAll("tbody td").forEach((td) => {
      let k = 0;
      td.querySelectorAll(".nv").forEach((sp) => {
        const m = /^([-+\u2212]?)(\d+)(?:\.(\d+))?$/.exec(sp.textContent.trim());
        if (!m) return;
        const key = td.cellIndex + ":" + k++;
        const g = groups[key] || (groups[key] = { mi: 0, mf: 0 });
        g.mi = Math.max(g.mi, (m[1] + m[2]).length);
        g.mf = Math.max(g.mf, (m[3] || "").length);
        items.push({ sp, td, key, m });
      });
    });
    const cols = new Set();
    items.forEach(({ sp, td, key, m }) => {
      const g = groups[key];
      cols.add(td.cellIndex);
      td.classList.add("ctr");
      const frac = g.mf
        ? (m[3] !== undefined ? `<span class="dp">.</span><span class="df">${m[3]}</span>` : '<span class="dp" style="visibility:hidden">.</span><span class="df"></span>')
        : "";
      sp.outerHTML = `<span class="dec" style="--i:${g.mi}ch;--f:${g.mf}ch"><span class="di">${m[1]}${m[2]}</span>${frac}</span>`;
    });
    table.querySelectorAll("thead th").forEach((th, i) => { if (cols.has(i)) th.classList.add("ctr"); });
  }

  // ---------------- Hermann-Mauguin space-group symbols ----------------
  // Letters italic, a bar over rotoinversion digits ("-3" -> 3 with an overbar), screw axes with subscripts (21, 41, 63 ...).
  function spaceGroupTokens(sg) {
    let str = String(sg || "").trim();
    const spaced = /\s/.test(str);
    // drop trailing remarks like " (origin 2)" or "(...)"
    str = str.replace(/\(.*$/, "").trim();
    const out = [];
    for (let i = 0; i < str.length; i++) {
      const c = str[i];
      if (c === " " ) { continue; }
      if (c === "-" && /[0-9]/.test(str[i + 1] || "")) { out.push({ t: "bar", v: str[i + 1] }); i++; continue; }
      if (/[0-9]/.test(c)) {
        const nx = str[i + 1];
        if (spaced && "2346".includes(c) && nx && /[1-5]/.test(nx) && +nx < +c) { out.push({ t: "screw", v: c, sub: nx }); i++; }
        else out.push({ t: "num", v: c });
        continue;
      }
      out.push({ t: /[A-Za-z]/.test(c) ? "letter" : "sym", v: c });
    }
    return out;
  }
  function spaceGroupHTML(sg) {
    return spaceGroupTokens(sg).map((k) => {
      if (k.t === "letter") return `<i>${esc(k.v)}</i>`;
      if (k.t === "bar") return `<span class="ov">${esc(k.v)}</span>`;
      if (k.t === "screw") return `${esc(k.v)}<sub>${esc(k.sub)}</sub>`;
      return esc(k.v);
    }).join("");
  }
  function spaceGroupPlain(sg) {      // for <option> text: combining overline and subscript digits
    const subs = "\u2080\u2081\u2082\u2083\u2084\u2085";
    return spaceGroupTokens(sg).map((k) => {
      if (k.t === "bar") return k.v + "\u0305";
      if (k.t === "screw") return k.v + subs[+k.sub];
      return k.v;
    }).join("");
  }

  // ---------------- periodic-table element categories ----------------

  const CATEGORY_META = {
    alkali: { label: "Alkali metal", color: "#e0605a" },
    "alkaline-earth": { label: "Alkaline earth metal", color: "#e8a23a" },
    transition: { label: "Transition metal", color: "#4a8fd0" },
    "post-transition": { label: "Post-transition metal", color: "#4aa57a" },
    metalloid: { label: "Metalloid", color: "#b8a420" },
    nonmetal: { label: "Reactive nonmetal", color: "#5cb3cc" },
    halogen: { label: "Halogen", color: "#28a89a" },
    "noble-gas": { label: "Noble gas", color: "#8a82d8" },
    lanthanide: { label: "Lanthanide", color: "#b878d8" },
    actinide: { label: "Actinide", color: "#d870a8" },
    unknown: { label: "Other", color: "#8a8a8a" },
  };

  const ALKALI = [3, 11, 19, 37, 55, 87];
  const ALKALINE_EARTH = [4, 12, 20, 38, 56, 88];
  const NOBLE_GAS = [2, 10, 18, 36, 54, 86, 118];
  const HALOGEN = [9, 17, 35, 53, 85, 117];
  const METALLOID = [5, 14, 32, 33, 51, 52, 85];
  const POST_TRANSITION = [13, 31, 49, 50, 81, 82, 83, 84, 113, 114, 115, 116];
  const REACTIVE_NONMETAL = [1, 6, 7, 8, 15, 16, 34];
  const TRANSITION_RANGES = [[21, 30], [39, 48], [72, 80], [104, 112]];

  function elementCategory(Z) {
    if (ALKALI.includes(Z)) return "alkali";
    if (ALKALINE_EARTH.includes(Z)) return "alkaline-earth";
    if (Z >= 57 && Z <= 71) return "lanthanide";
    if (Z >= 89 && Z <= 103) return "actinide";
    if (NOBLE_GAS.includes(Z)) return "noble-gas";
    if (HALOGEN.includes(Z)) return "halogen";
    if (METALLOID.includes(Z)) return "metalloid";
    if (POST_TRANSITION.includes(Z)) return "post-transition";
    if (REACTIVE_NONMETAL.includes(Z)) return "nonmetal";
    for (const [a, b] of TRANSITION_RANGES) if (Z >= a && Z <= b) return "transition";
    return "unknown";
  }

  // ---------------- number formatting ----------------

  function formatSig(x, sig) {
    sig = sig || 5;
    if (x === null || x === undefined || !isFinite(x)) return "—";
    if (x === 0) return "0";
    const abs = Math.abs(x);
    if (abs !== 0 && (abs < 1e-4 || abs >= 1e6)) {
      return x.toExponential(sig - 1).replace(/e\+?(-?)(\d+)/, "e$1$2");
    }
    const digits = Math.max(0, sig - Math.floor(Math.log10(abs)) - 1);
    return x.toFixed(Math.min(digits, 10)).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
  }

  // ---------------- chemical formula parser ----------------

  // Supports element symbols, decimal stoichiometry, and nested parentheses,
  // e.g. "Fe2O3", "Ca(OH)2", "Al0.5Ga0.5As". Returns {Sym: count, ...}.
  function parseFormula(str) {
    str = (str || "").trim();
    if (!str) throw new Error("Empty formula");
    let i = 0;

    function parseNumber() {
      const start = i;
      while (i < str.length && /[0-9.]/.test(str[i])) i++;
      if (i === start) return 1;
      const n = parseFloat(str.slice(start, i));
      if (isNaN(n)) throw new Error("Invalid number in formula");
      return n;
    }

    function parseGroup(topLevel) {
      const counts = {};
      while (i < str.length && str[i] !== ")") {
        const c = str[i];
        if (c === "(") {
          i++;
          const inner = parseGroup(false);
          if (str[i] !== ")") throw new Error("Unbalanced parentheses");
          i++;
          const mult = parseNumber();
          for (const el in inner) counts[el] = (counts[el] || 0) + inner[el] * mult;
        } else if (/[A-Z]/.test(c)) {
          let el = c;
          i++;
          if (i < str.length && /[a-z]/.test(str[i])) { el += str[i]; i++; }
          if (!global.XRAYDB.elements[el]) throw new Error(`Unknown element "${el}"`);
          const num = parseNumber();
          counts[el] = (counts[el] || 0) + num;
        } else if (/\s/.test(c)) {
          i++;
        } else {
          throw new Error(`Unexpected character "${c}" in formula`);
        }
      }
      return counts;
    }

    const result = parseGroup(true);
    if (i < str.length) throw new Error("Unbalanced parentheses");
    if (Object.keys(result).length === 0) throw new Error("No elements found");
    return result;
  }

  function formulaMolarMass(counts) {
    let m = 0;
    for (const el in counts) m += counts[el] * global.XRAYDB.elements[el].molarMass;
    return m;
  }

  // ---------------- interpolation over Chantler grid ----------------

  function findBracket(xs, x) {
    if (x <= xs[0]) return [0, 0];
    const n = xs.length - 1;
    if (x >= xs[n]) return [n, n];
    let lo = 0, hi = n;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (xs[mid] <= x) lo = mid; else hi = mid;
    }
    return [lo, hi];
  }

  function interpLinear(x, xs, ys) {
    const [lo, hi] = findBracket(xs, x);
    if (lo === hi) return ys[lo];
    const t = (x - xs[lo]) / (xs[hi] - xs[lo]);
    return ys[lo] + t * (ys[hi] - ys[lo]);
  }

  function interpLogLog(x, xs, ys) {
    const [lo, hi] = findBracket(xs, x);
    if (lo === hi) return ys[lo];
    if (ys[lo] <= 0 || ys[hi] <= 0) return interpLinear(x, xs, ys);
    const lx = Math.log(x), lx0 = Math.log(xs[lo]), lx1 = Math.log(xs[hi]);
    const ly0 = Math.log(ys[lo]), ly1 = Math.log(ys[hi]);
    const t = lx1 === lx0 ? 0 : (lx - lx0) / (lx1 - lx0);
    return Math.exp(ly0 + t * (ly1 - ly0));
  }

  // ---------------- lazy script loading ----------------

  const _loaded = new Map();
  function loadScript(src) {
    if (_loaded.has(src)) return _loaded.get(src);
    const p = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error(`Failed to load ${src}`));
      document.head.appendChild(s);
    });
    _loaded.set(src, p);
    return p;
  }

  function getChantlerData(symbol) {
    if (global.XRAYDB.chantler && global.XRAYDB.chantler[symbol]) {
      return Promise.resolve(global.XRAYDB.chantler[symbol]);
    }
    return loadScript(`data/chantler/${symbol}.js`).then(() => {
      const d = global.XRAYDB.chantler && global.XRAYDB.chantler[symbol];
      if (!d) throw new Error(`No attenuation/scattering data for element "${symbol}"`);
      return d;
    });
  }

  // Given a formula {Sym: count} and an energy in eV, resolve per-element
  // Chantler data (loading scripts as needed) and return interpolated
  // {f1, f2, muTotal} per element, keyed by symbol.
  function getChantlerForFormula(counts, energyEV) {
    const symbols = Object.keys(counts);
    return Promise.all(symbols.map((sym) => getChantlerData(sym))).then((datasets) => {
      const out = {};
      symbols.forEach((sym, idx) => {
        const d = datasets[idx];
        out[sym] = {
          f1: interpLinear(energyEV, d.energy, d.f1),
          f2: interpLogLog(energyEV, d.energy, d.f2),
          muTotal: interpLogLog(energyEV, d.energy, d.muTotal),
        };
      });
      return out;
    });
  }

  // ---------------- KaTeX rendering ----------------

  function renderMath(root) {
    if (!global.renderMathInElement) return;
    global.renderMathInElement(root || document.body, {
      delimiters: [
        { left: "\\[", right: "\\]", display: true },
        { left: "\\(", right: "\\)", display: false },
      ],
      throwOnError: false,
    });
  }

  global.XU = {
    CONST,
    energyKeVToWavelengthA,
    wavelengthAToEnergyKeV,
    toKeV, fromKeV, toAngstrom, fromAngstrom,
    bindEnergyWavelength,
    formatSiegbahn,
    lineHTML, edgeHTML, iupacHTML, lineSVG, edgeSVG, spaceGroupHTML, spaceGroupPlain, escapeHTML: esc, numSpan, alignTable,
    CATEGORY_META,
    elementCategory,
    formatSig,
    parseFormula,
    formulaMolarMass,
    interpLinear,
    interpLogLog,
    findBracket,
    loadScript,
    getChantlerData,
    getChantlerForFormula,
    renderMath,
  };
})(window);
