"""Built-in structure database (a handful of textbook / reference structures shipped as CIF files)."""
from __future__ import annotations

from pathlib import Path

CIF_DIR = Path(__file__).resolve().parent / "cifs"

# id -> display name, file, provenance note
STRUCTURES = {
    "NaCl": {"name": "NaCl (halite)", "file": "NaCl.cif", "space_group": "Fm-3m",
             "note": "Literature lattice parameter a = 5.6402 Å; ions Na⁺ / Cl⁻; B = 0 (add a global B below)."},
    "CsPbBr3": {"name": "CsPbBr₃ (orthorhombic, Pnma)", "file": "CsPbBr3_Pnma.cif", "space_group": "Pnma",
                "note": "Stoumpos et al., Cryst. Growth Des. 13, 2722 (2013), 293 K single-crystal structure. Not a Materials Project file."},
    "CeO2": {"name": "CeO₂ (ceria)", "file": "CeO2.cif", "space_group": "Fm-3m",
             "note": "Fluorite type, a = 5.4113 Å (NIST SRM 674b value)."},
    "Au": {"name": "Au (gold)", "file": "Au.cif", "space_group": "Fm-3m", "note": "fcc, a = 4.0782 Å."},
    "LaB6": {"name": "LaB₆", "file": "LaB6.cif", "space_group": "Pm-3m",
             "note": "NIST SRM 660 type, a = 4.1569 Å, B at x = 0.1996."},
    "Si": {"name": "Si (diamond)", "file": "Si.cif", "space_group": "Fd-3m",
           "note": "a = 5.43102 Å (NIST SRM 640 value); written as an explicit 8-atom cell."},
}


def list_structures() -> list[dict]:
    return [{"id": k, **{kk: v for kk, v in d.items() if kk != "file"}} for k, d in STRUCTURES.items()]


def cif_text(structure_id: str) -> str:
    return (CIF_DIR / STRUCTURES[structure_id]["file"]).read_text()


def load(structure_id: str):
    from .crystal import Crystal
    return Crystal.from_cif(cif_text(structure_id))
