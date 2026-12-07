"""JSON-in / JSON-out entry points used by the website (Pyodide) - and handy for scripts too."""
from __future__ import annotations

import json
import math

from . import sources, structures
from .cif import CIFError, read_cif
from .crystal import Crystal
from .formfactors import anomalous_file_for
from .units import energy_to_wavelength, two_theta_to_q, q_to_two_theta, q_to_d, d_to_q


def catalog() -> str:
    """Built-in structures and X-ray sources."""
    return json.dumps({"structures": structures.list_structures(), "sources": list(sources.SOURCES.values())})


def builtin_cif(structure_id: str) -> str:
    return structures.cif_text(structure_id)


def required_files(cif_text: str) -> str:
    """Package data files (relative to xray/toolbox) needed to simulate this CIF with anomalous dispersion."""
    try:
        cr = Crystal.from_cif(cif_text)
        files = sorted({anomalous_file_for(a.symbol) for a in cr.atoms})
    except (CIFError, KeyError, ValueError):
        files = []          # simulate_xrd reports the error properly
    return json.dumps(files)


def _clean(o):
    if isinstance(o, dict):
        return {k: _clean(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [_clean(v) for v in o]
    if hasattr(o, "tolist"):
        return _clean(o.tolist())
    if isinstance(o, float):
        return o if math.isfinite(o) else None
    return o


def simulate_xrd(cif_text: str, params_json: str) -> str:
    """Run the powder simulation.  ``params`` keys: wavelength (A) or source id, size_nm, K, instrument_fwhm,
    two_theta_min/max, n_points, polarization, anomalous, strain_percent, b_extra,
    expansion ([da, db, dc] in percent: lattice expansion of a, b, c)."""
    from . import xrd
    p = json.loads(params_json)
    try:
        cr = Crystal.from_cif(cif_text)
        expansion = [float(v) for v in p.get("expansion", (0.0, 0.0, 0.0))]
        if any(expansion):
            cr = cr.expanded(*expansion)
        if p.get("source") and p["source"] in sources.SOURCES:
            src = dict(sources.SOURCES[p["source"]])
        else:
            src = sources.manual_source(float(p["wavelength"]))
        res = xrd.simulate(
            cr, src,
            size_nm=float(p.get("size_nm", 50.0)), K=float(p.get("K", 0.9)),
            instrument_fwhm_deg=float(p.get("instrument_fwhm", 0.03)),
            two_theta_min=float(p.get("two_theta_min", 5.0)), two_theta_max=float(p.get("two_theta_max", 90.0)),
            n_points=int(p.get("n_points", 6000)), polarization=p.get("polarization"),
            anomalous=bool(p.get("anomalous", True)), strain_percent=float(p.get("strain_percent", 0.0)),
            b_extra=float(p.get("b_extra", 0.0)))
        res["pattern_name"] = cr.name
        res["expansion"] = expansion
        res["ok"] = True
        # round big arrays to keep the JSON small
        for k, nd in (("two_theta", 4), ("q", 5), ("intensity", 3)):
            res[k] = [round(float(v), nd) for v in res[k]]
        return json.dumps(_clean(res))
    except (CIFError, KeyError, ValueError, FileNotFoundError) as e:
        return json.dumps({"ok": False, "error": f"{type(e).__name__}: {e}"})
