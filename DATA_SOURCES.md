# Data sources

All reference data bundled in `data/` (elements, absorption edges, emission lines,
and the per-element `chantler/*.js` energy grids of f1/f2/μ) is extracted from
**XrayDB** (`xraydb.sqlite`), the database behind
[xraydb.xrayabsorption.org](https://xraydb.xrayabsorption.org/):

- Repository: https://github.com/xraypy/XrayDB
- License: Public Domain / CC0 1.0 (see the repository's `LICENSE` file)
- Original compilation of edges, yields and emission lines:
  W.T. Elam, B.D. Ravel, J.R. Sieber, *Radiation Physics and Chemistry* 63(2), 121–128 (2002),
  [doi:10.1016/S0969-806X(01)00227-4](https://doi.org/10.1016/S0969-806X(01)00227-4)
- Anomalous scattering factors (f1, f2) and mass attenuation coefficients:
  C.T. Chantler, *J. Phys. Chem. Ref. Data* 24, 71 (1995) (NIST).

Data was extracted once with a local Python script (reading the public `xraydb.sqlite`
via `sqlite3`) into static `data/*.js` files; nothing is fetched at runtime, and no
server-side component is required.

## XRD simulator (`python/`)

- Waasmaier–Kirfel f0 coefficients and Chantler f′/f″ tables are regenerated from the same
  `xraydb.sqlite` by `python/tools/build_data.py` (`_waasmaier.py`, `data/anomalous/*.json`).
- Built-in CIFs (`python/src/xray/toolbox/cifs/`): NaCl, CeO2, Au, LaB6, Si are textbook structures with
  literature lattice parameters (written by `python/tools/make_cifs.py`); CsPbBr3 (Pnma) is the 293 K
  single-crystal structure of Stoumpos et al., *Cryst. Growth Des.* 13, 2722 (2013), as redistributed by
  the Hybrid3 database (Duke). They are **not** Materials Project downloads (the MP API needs a personal key);
  any CIF from the Materials Project, COD or ICSD can be loaded in the tab.
- Characteristic wavelengths: Bearden, *Rev. Mod. Phys.* 39, 78 (1967).

## Fonts

Computer Modern Unicode (CMU Serif / CMU Typewriter), SIL OFL 1.1, from the npm package
`computer-modern`, vendored in `vendor/cmu/`. Equations use KaTeX's own Computer Modern fonts.

KaTeX (MIT license, https://katex.org/) is vendored in `vendor/katex/` for offline
LaTeX rendering.

This site was built with [Claude](https://claude.com) (Anthropic).
