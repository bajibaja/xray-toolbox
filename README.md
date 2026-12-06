# X-ray Toolbox

A static website of X-ray scattering / spectroscopy calculators (energy ↔ wavelength, absorption edges & lines,
2θ ↔ q ↔ d with Scherrer size, powder XRD simulator, PDF resolution, penetration depth, SLD),
plus the Python library `xray.toolbox` behind the simulator.

## Run the site

```bash
python3 -m http.server 8743      # then open http://localhost:8743
```

Most tabs also work from `file://`; the **XRD simulator** needs http(s) because it fetches its Python sources and
loads [Pyodide](https://pyodide.org/) (about 10 MB from the jsDelivr CDN, cached by the browser) on first use.

## The Python library

```bash
pip install -e python            # numpy is the only dependency
pytest python/tests
```

```python
from xray.toolbox import Crystal, simulate, sources, structures

crystal = structures.load("NaCl")                  # or Crystal.from_cif(open("my.cif").read())
res = simulate(crystal, sources.SOURCES["Cu-Ka"], size_nm=40)
for r in res["reflections"][:3]:
    print(r["hkl"], r["two_theta"], r["q"], r["I"], r["F"])
```

Modules: `units` (energy/λ/2θ/q/d, Scherrer), `sources` (Cu/Mo/Fe/Co/Cr/Ag Kα, synchrotron presets), `cif` (CIF reader
with symmetry operators), `crystal`, `formfactors` (Waasmaier–Kirfel f0 + Chantler f′/f″), `xrd` (reflections,
LP factor, Thompson–Cox–Hastings pseudo-Voigt), `web` (JSON entry points used by the page).
After adding or removing files in the package run `python python/tools/make_manifest.py`
(a test fails if `python/manifest.json` is stale).

Data provenance: see `DATA_SOURCES.md`.

Built with [Claude](https://claude.com).
