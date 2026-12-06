# xray-toolbox (`xray.toolbox`)

Small X-ray scattering helpers: energy/wavelength/2θ/q/d conversions and Scherrer size, a CIF reader,
Waasmaier–Kirfel + Chantler scattering factors, and a powder-diffraction simulator
(pseudo-Voigt, Thompson–Cox–Hastings widths). It is the engine behind the X-ray Toolbox website.

```bash
pip install -e .          # numpy is the only dependency
pytest
```

```python
from xray.toolbox import simulate, sources, structures
res = simulate(structures.load("NaCl"), sources.SOURCES["Cu-Ka"], size_nm=40)
```

Data: f0 / f′ / f″ tables regenerated from XrayDB (CC0) with `tools/build_data.py`; built-in CIFs written by
`tools/make_cifs.py` (CsPbBr3 from Stoumpos et al., Cryst. Growth Des. 13, 2722 (2013)).
`manifest.json` lists the files the website mirrors into Pyodide (`python tools/make_manifest.py`).

Built with [Claude](https://claude.com).
