"""Common laboratory and synchrotron wavelengths.

Characteristic lines: Bearden, Rev. Mod. Phys. 39, 78 (1967) / International Tables
for Crystallography Vol. C, Table 4.2.2.1 (wavelengths in Angstrom).  The K-alpha2 / K-alpha1
intensity ratio is the usual ~0.5.
"""
from __future__ import annotations

from .units import energy_to_wavelength, wavelength_to_energy

# name -> (label, ka1, ka2, ratio)
_LAB = {
    "Cr": ("Cr Kα", 2.289700, 2.293610, 0.5),
    "Fe": ("Fe Kα", 1.936042, 1.939980, 0.5),
    "Co": ("Co Kα", 1.788965, 1.792850, 0.5),
    "Cu": ("Cu Kα", 1.540562, 1.544390, 0.5),
    "Mo": ("Mo Kα", 0.709300, 0.713590, 0.5),
    "Ag": ("Ag Kα", 0.559421, 0.563798, 0.5),
}

SOURCES = {}
for _k, (_label, _a1, _a2, _r) in _LAB.items():
    SOURCES[f"{_k}-Ka"] = {
        "id": f"{_k}-Ka", "label": f"{_label} (lab, doublet)", "kind": "lab",
        "wavelengths": [_a1, _a2], "weights": [1.0, _r],
    }
for _wl, _label in ((1.0, "Synchrotron 1.0 \u00c5 (ID02)"),
                    (0.186723, "Synchrotron 0.186723 \u00c5 (ID15A)"),
                    (0.7, "Synchrotron 0.7 \u00c5"),
                    (0.5, "Synchrotron 0.5 \u00c5")):
    SOURCES[f"sync-{_wl}"] = {
        "id": f"sync-{_wl}", "label": _label, "kind": "synchrotron",
        "wavelengths": [_wl], "weights": [1.0],
    }
for _s in SOURCES.values():
    _s["energy_keV"] = wavelength_to_energy(_s["wavelengths"][0])


def get_source(source_id: str) -> dict:
    return SOURCES[source_id]


def manual_source(wavelength_A: float) -> dict:
    return {"id": "manual", "label": "Manual", "kind": "manual", "wavelengths": [wavelength_A],
            "weights": [1.0], "energy_keV": wavelength_to_energy(wavelength_A)}


def manual_source_from_energy(energy_keV: float) -> dict:
    return manual_source(energy_to_wavelength(energy_keV))
