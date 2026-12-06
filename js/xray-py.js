// Bridge to the Python library xray.toolbox, run in the browser with Pyodide (WebAssembly CPython).
// The package sources are served from python/src/xray/toolbox and mirrored into Pyodide's virtual
// file system on first use; data tables (anomalous scattering factors) are fetched only when needed.
(function (global) {
  "use strict";

  const PYODIDE_VERSION = "0.29.5";
  const PYODIDE_URL = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`;
  const PKG_ROOT = "/home/pyodide/xray/toolbox/";

  let ready = null;      // Promise<{py, web}>
  const written = new Set();

  function mkdirs(py, path) {
    const parts = path.split("/").filter(Boolean);
    let cur = "";
    for (const p of parts) {
      cur += "/" + p;
      try { py.FS.mkdir(cur); } catch (e) { /* exists */ }
    }
  }

  async function fetchInto(py, base, rel) {
    if (written.has(rel)) return;
    const resp = await fetch(base + rel);
    if (!resp.ok) throw new Error(`Could not fetch ${base + rel} (${resp.status})`);
    const text = await resp.text();
    const dest = PKG_ROOT + rel;
    mkdirs(py, dest.slice(0, dest.lastIndexOf("/")));
    py.FS.writeFile(dest, text);
    written.add(rel);
  }

  function init(onStatus) {
    if (ready) return ready;
    const say = onStatus || function () {};
    ready = (async () => {
      if (location.protocol === "file:") {
        throw new Error("The XRD simulator needs the site to be served over http(s) (e.g. python3 -m http.server); browsers block fetching its Python files from file://.");
      }
      say("Loading Python (Pyodide " + PYODIDE_VERSION + ", about 10 MB the first time)…");
      await XU.loadScript(PYODIDE_URL + "pyodide.js");
      const py = await global.loadPyodide({ indexURL: PYODIDE_URL });
      say("Loading NumPy…");
      await py.loadPackage("numpy");
      say("Loading xray.toolbox…");
      const manifest = await (await fetch("python/manifest.json")).json();
      await Promise.all(manifest.files.map((rel) => fetchInto(py, manifest.base, rel)));
      py.runPython("import sys\nif '/home/pyodide' not in sys.path: sys.path.insert(0, '/home/pyodide')");
      const web = py.pyimport("xray.toolbox.web");
      py._xrayBase = manifest.base;
      return { py, web, base: manifest.base };
    })();
    ready.catch(() => { ready = null; });
    return ready;
  }

  async function call(name, ...args) {
    const { web } = await init();
    return web[name](...args);
  }

  // Ensure the data files a CIF needs are present, then simulate.  Returns the parsed result object.
  async function simulateXRD(cifText, params) {
    const { py, web, base } = await init();
    const files = JSON.parse(web.required_files(cifText));
    await Promise.all(files.map((rel) => fetchInto(py, base, rel)));
    return JSON.parse(web.simulate_xrd(cifText, JSON.stringify(params)));
  }

  global.XrayPy = { init, call, simulateXRD };
})(window);
