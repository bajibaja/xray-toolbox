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

KaTeX (MIT license, https://katex.org/) is vendored in `vendor/katex/` for offline
LaTeX rendering.

This site was built with [Claude](https://claude.com) (Anthropic).
