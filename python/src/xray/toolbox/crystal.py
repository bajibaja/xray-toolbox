"""Crystal structure: unit cell, symmetry expansion, reciprocal lattice."""
from __future__ import annotations

from collections import OrderedDict
from dataclasses import dataclass

import numpy as np

from .cif import CIFData, read_cif


def lattice_matrix(a, b, c, alpha, beta, gamma) -> np.ndarray:
    """Rows are the direct lattice vectors a, b, c (Cartesian, Angstrom)."""
    al, be, ga = np.radians([alpha, beta, gamma])
    cx = c * np.cos(be)
    cy = c * (np.cos(al) - np.cos(be) * np.cos(ga)) / np.sin(ga)
    cz = np.sqrt(max(c * c - cx * cx - cy * cy, 0.0))
    return np.array([[a, 0.0, 0.0],
                     [b * np.cos(ga), b * np.sin(ga), 0.0],
                     [cx, cy, cz]])


@dataclass
class Atom:
    symbol: str
    frac: np.ndarray
    occupancy: float
    b_iso: float
    label: str


class Crystal:
    def __init__(self, cell, atoms, space_group="", name="", formula=""):
        self.cell = tuple(float(v) for v in cell)
        self.atoms = atoms
        self.space_group = space_group
        self.name = name
        self.formula = formula
        self.A = lattice_matrix(*self.cell)
        self.B = np.linalg.inv(self.A).T          # rows: reciprocal vectors a*, b*, c* (1/Angstrom, no 2 pi)

    # ------------------------------------------------------------------ construction
    @classmethod
    def from_cif_data(cls, cd: CIFData, tol: float = 1e-3) -> "Crystal":
        atoms: list[Atom] = []
        for site in cd.sites:
            x0 = np.array(site.frac)
            seen: list[np.ndarray] = []
            for R, t in cd.symops:
                x = (R @ x0 + t) % 1.0
                x[np.isclose(x, 1.0, atol=tol)] = 0.0
                if any(np.all(np.minimum(np.abs(x - y), 1 - np.abs(x - y)) < tol) for y in seen):
                    continue
                seen.append(x)
                atoms.append(Atom(site.symbol, x, site.occupancy, site.b_iso, site.label))
        return cls(cd.cell, atoms, cd.space_group, cd.name, cd.formula)

    @classmethod
    def from_cif(cls, text: str) -> "Crystal":
        return cls.from_cif_data(read_cif(text))

    # ------------------------------------------------------------------ deformation
    def expanded(self, a_percent: float = 0.0, b_percent: float = 0.0, c_percent: float = 0.0) -> "Crystal":
        """Copy of the crystal with the cell edges expanded (negative = contracted) by the given percentages.

        a' = a (1 + a_percent / 100), likewise b and c.  Cell angles and fractional coordinates are unchanged
        (affine, "clamped-ion" approximation).  Equal values give an isotropic expansion; unequal values an
        anisotropic one, which can lower the symmetry (reflections that were equivalent then split).
        """
        factors = [1.0 + float(v) / 100.0 for v in (a_percent, b_percent, c_percent)]
        if min(factors) <= 0.5 or max(factors) >= 1.5:
            raise ValueError("lattice expansion must lie between -50 % and +50 %")
        a, b, c, al, be, ga = self.cell
        cell = (a * factors[0], b * factors[1], c * factors[2], al, be, ga)
        return Crystal(cell, self.atoms, self.space_group, self.name, self.formula)

    # ------------------------------------------------------------------ properties
    @property
    def volume(self) -> float:
        return float(abs(np.linalg.det(self.A)))

    def composition(self) -> "OrderedDict[str, float]":
        comp: OrderedDict[str, float] = OrderedDict()
        for a in self.atoms:
            comp[a.symbol] = comp.get(a.symbol, 0.0) + a.occupancy
        return comp

    def formula_sum(self) -> str:
        from .formfactors import element_symbol
        counts: OrderedDict[str, float] = OrderedDict()
        for a in self.atoms:
            el = element_symbol(a.symbol)
            counts[el] = counts.get(el, 0.0) + a.occupancy
        return " ".join(f"{k}{_fmt(v)}" for k, v in counts.items())

    def d_spacing(self, hkl) -> np.ndarray:
        hkl = np.atleast_2d(np.asarray(hkl, dtype=float))
        g = hkl @ self.B
        return 1.0 / np.linalg.norm(g, axis=1)

    def elements(self) -> list[str]:
        from .formfactors import element_symbol
        return sorted({element_symbol(a.symbol) for a in self.atoms})


def _fmt(v: float) -> str:
    if abs(v - round(v)) < 1e-6:
        return "" if round(v) == 1 else str(int(round(v)))
    return f"{v:.3g}"
