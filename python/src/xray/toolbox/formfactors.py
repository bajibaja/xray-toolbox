"""Atomic scattering factors for X-rays.

f(s, E) = f0(s) + f'(E) + i f''(E),     s = sin(theta) / lambda  [1/Angstrom]

* f0: Waasmaier & Kirfel (1995) 5-Gaussian + constant parametrisation (neutral atoms and ions).
* f', f'': Chantler (1995/2000) tables as distributed with XrayDB (CC0), used for anomalous dispersion.
"""
from __future__ import annotations

import json
import re
from functools import lru_cache
from pathlib import Path

import numpy as np

from ._waasmaier import WAASMAIER

DATA_DIR = Path(__file__).resolve().parent / "data" / "anomalous"


def waasmaier_key(symbol: str) -> str:
    """Map a CIF type symbol ('Na', 'Na+', 'Na1+', 'O2-', 'Fe3+') to a Waasmaier key; fall back to the neutral atom."""
    s = symbol.strip()
    m = re.match(r"^([A-Za-z]{1,2})(\d*)([+-])?$", s)
    if m:
        el = m.group(1).capitalize()
        if m.group(3):
            n = m.group(2) or "1"
            key = f"{el}{n}{m.group(3)}"
            if key in WAASMAIER:
                return key
        if el in WAASMAIER:
            return el
    m = re.match(r"^([A-Z][a-z]?)", s)
    if m and m.group(1) in WAASMAIER:
        return m.group(1)
    raise KeyError(f"no form factor for {symbol!r}")


def atomic_number(symbol: str) -> int:
    return WAASMAIER[waasmaier_key(symbol)][0]


def element_symbol(symbol: str) -> str:
    return WAASMAIER[waasmaier_key(symbol)][1]


def f0(symbol: str, s) -> np.ndarray:
    """Elastic form factor (electrons) at s = sin(theta)/lambda (1/Angstrom)."""
    _, _, c, a, b = WAASMAIER[waasmaier_key(symbol)]
    s2 = np.asarray(s, dtype=float) ** 2
    out = np.full_like(s2, c, dtype=float)
    for ai, bi in zip(a, b):
        out = out + ai * np.exp(-bi * s2)
    return out


@lru_cache(maxsize=None)
def _anomalous_table(element: str):
    path = DATA_DIR / f"{element}.json"
    if not path.exists():
        raise FileNotFoundError(f"anomalous-scattering table for {element} not found at {path}")
    d = json.loads(path.read_text())
    return np.array(d["energy_eV"]), np.array(d["f1"]), np.array(d["f2"])


def anomalous_file_for(symbol: str) -> str:
    """Relative path (inside the package) of the data file needed for this species."""
    return f"data/anomalous/{element_symbol(symbol)}.json"


def anomalous(symbol: str, energy_keV: float):
    """(f', f'') in electrons at the given photon energy, log-log-free linear interpolation in ln(E)."""
    en, f1, f2 = _anomalous_table(element_symbol(symbol))
    x = np.log(energy_keV * 1000.0)
    xe = np.log(en)
    return float(np.interp(x, xe, f1)), float(np.interp(x, xe, f2))


def scattering_factor(symbol: str, s, energy_keV: float | None = None, anomalous_corr: bool = True) -> np.ndarray:
    """Complex f = f0(s) + f' + i f''.  If ``anomalous_corr`` is False (or energy is None) only f0 is returned."""
    f = f0(symbol, s).astype(complex)
    if anomalous_corr and energy_keV is not None:
        fp, fpp = anomalous(symbol, energy_keV)
        f = f + fp + 1j * fpp
    return f
