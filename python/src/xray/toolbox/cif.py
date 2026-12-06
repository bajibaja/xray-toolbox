"""A small, dependency-free CIF reader (enough for powder-diffraction work).

It understands data blocks, ``loop_`` tables, quoted strings, semicolon text fields,
standard uncertainties such as ``5.6402(1)`` and the symmetry-operator loops of both the
old (``_symmetry_equiv_pos_as_xyz``) and new (``_space_group_symop_operation_xyz``) dictionaries.
Structures exported by the Materials Project (P1 cells, ``Na+`` style type symbols) and by
COD / ICSD (space-group symmetry plus asymmetric unit) are both supported.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from fractions import Fraction

import numpy as np


class CIFError(ValueError):
    pass


# --------------------------------------------------------------------------- tokenizer
def _tokens(text: str):
    """Yield CIF tokens as (kind, value); kind in {'tag','loop','data','value','text'}."""
    n = len(text)
    i = 0
    line_start = True
    while i < n:
        c = text[i]
        if c in " \t\r":
            i += 1
            continue
        if c == "\n":
            i += 1
            line_start = True
            continue
        if c == "#":
            while i < n and text[i] != "\n":
                i += 1
            continue
        if c == ";" and line_start:
            j = text.find("\n;", i + 1)
            if j < 0:
                raise CIFError("unterminated semicolon text field")
            yield "text", text[i + 1:j].strip("\n")
            i = j + 2
            line_start = False
            continue
        line_start = False
        if c in "'\"":
            j = i + 1
            while j < n:
                if text[j] == c and (j + 1 >= n or text[j + 1] in " \t\r\n"):
                    break
                if text[j] == "\n":
                    break
                j += 1
            yield "value", text[i + 1:j]
            i = j + 1
            continue
        j = i
        while j < n and text[j] not in " \t\r\n":
            j += 1
        w = text[i:j]
        i = j
        lw = w.lower()
        if w.startswith("_"):
            yield "tag", lw
        elif lw == "loop_":
            yield "loop", None
        elif lw.startswith("data_"):
            yield "data", w[5:]
        elif lw.startswith(("save_", "global_", "stop_")):
            continue
        else:
            yield "value", w


def parse_blocks(text: str) -> list[dict]:
    """Parse text into a list of blocks: {'name', 'items': {tag: value}, 'loops': [{tag: [values]}]}."""
    blocks: list[dict] = []
    cur = None
    toks = list(_tokens(text))
    k = 0
    while k < len(toks):
        kind, val = toks[k]
        if kind == "data":
            cur = {"name": val, "items": {}, "loops": []}
            blocks.append(cur)
            k += 1
        elif kind == "tag":
            if cur is None:
                cur = {"name": "", "items": {}, "loops": []}
                blocks.append(cur)
            if k + 1 < len(toks) and toks[k + 1][0] in ("value", "text"):
                cur["items"][val] = toks[k + 1][1]
                k += 2
            else:
                k += 1
        elif kind == "loop":
            if cur is None:
                cur = {"name": "", "items": {}, "loops": []}
                blocks.append(cur)
            k += 1
            tags = []
            while k < len(toks) and toks[k][0] == "tag":
                tags.append(toks[k][1])
                k += 1
            vals = []
            while k < len(toks) and toks[k][0] in ("value", "text"):
                vals.append(toks[k][1])
                k += 1
            if tags:
                if len(vals) % len(tags):
                    raise CIFError("loop with %d tags has %d values" % (len(tags), len(vals)))
                cols = {t: vals[i::len(tags)] for i, t in enumerate(tags)}
                cur["loops"].append(cols)
        else:
            k += 1
    return blocks


_NUM = re.compile(r"^([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)(?:\(\d+\))?$")


def to_float(s, default=None):
    if s is None:
        return default
    m = _NUM.match(str(s).strip())
    if not m:
        return default
    return float(m.group(1))


# --------------------------------------------------------------------------- symmetry
_TERM = re.compile(r"([+-]?)\s*(?:(\d+(?:\.\d*)?|\.\d+)(?:/(\d+))?\s*\*?\s*)?([xyz])|([+-]?)\s*(\d+(?:\.\d*)?|\.\d+)(?:/(\d+))?")


def parse_symop(op: str):
    """'-x+1/2, y, -z+1/4' -> (R (3x3 int/float array), t (3,))."""
    s = op.lower().replace(" ", "").replace("'", "").strip()
    parts = s.split(",")
    if len(parts) != 3:
        raise CIFError(f"bad symmetry operator: {op!r}")
    R = np.zeros((3, 3))
    t = np.zeros(3)
    for r, expr in enumerate(parts):
        pos = 0
        if not expr:
            raise CIFError(f"bad symmetry operator: {op!r}")
        while pos < len(expr):
            m = _TERM.match(expr, pos)
            if not m or m.end() == pos:
                raise CIFError(f"bad symmetry operator: {op!r}")
            if m.group(4):                      # coefficient * axis
                sign = -1.0 if m.group(1) == "-" else 1.0
                coef = 1.0
                if m.group(2):
                    coef = float(m.group(2))
                    if m.group(3):
                        coef /= float(m.group(3))
                R[r, "xyz".index(m.group(4))] += sign * coef
            else:                               # constant translation
                sign = -1.0 if m.group(5) == "-" else 1.0
                val = float(m.group(6))
                if m.group(7):
                    val /= float(m.group(7))
                t[r] += sign * val
            pos = m.end()
    return R, t


# --------------------------------------------------------------------------- data model
@dataclass
class Site:
    label: str
    symbol: str                 # as written, e.g. 'Na', 'Na1+', 'O2-'
    frac: tuple
    occupancy: float = 1.0
    b_iso: float = 0.0          # Debye-Waller B (A^2)


@dataclass
class CIFData:
    name: str
    cell: tuple                 # a, b, c, alpha, beta, gamma
    sites: list = field(default_factory=list)
    symops: list = field(default_factory=list)   # list of (R, t)
    space_group: str = ""
    formula: str = ""


_ELEMENT = re.compile(r"^([A-Z][a-z]?)")


def element_of(symbol: str) -> str:
    """'Na1+' -> 'Na';  'Fe3+' -> 'Fe';  'O2-' -> 'O';  'Wat' -> error-prone, so only used on type symbols."""
    m = _ELEMENT.match(symbol.strip().capitalize() if symbol.isupper() and len(symbol) <= 2 else symbol.strip())
    if not m:
        raise CIFError(f"cannot read element from {symbol!r}")
    return m.group(1)


def _first(d: dict, *keys, default=None):
    for k in keys:
        if k in d:
            return d[k]
    return default


def read_cif(text: str, block: int = 0) -> CIFData:
    blocks = [b for b in parse_blocks(text) if b["items"] or b["loops"]]
    if not blocks:
        raise CIFError("no data block found")
    # use the first block that has a cell + atom sites
    candidates = [blocks[block]] + blocks if block == 0 else [blocks[block]]
    b = None
    for cand in candidates:
        if "_cell_length_a" in cand["items"]:
            b = cand
            break
    if b is None:
        raise CIFError("no _cell_length_a: not a crystal-structure CIF")
    it = b["items"]
    cell = tuple(to_float(it.get(k), d) for k, d in (
        ("_cell_length_a", None), ("_cell_length_b", None), ("_cell_length_c", None),
        ("_cell_angle_alpha", 90.0), ("_cell_angle_beta", 90.0), ("_cell_angle_gamma", 90.0)))
    if any(v is None for v in cell):
        raise CIFError("incomplete unit cell")

    sg = _first(it, "_space_group_name_h-m_alt", "_symmetry_space_group_name_h-m",
                "_space_group_name_h-m", default="")
    # symmetry operators
    ops = []
    for lp in b["loops"]:
        key = _first(lp, "_space_group_symop_operation_xyz", "_symmetry_equiv_pos_as_xyz")
        if key is not None:
            ops = [parse_symop(s) for s in key]
            break
    if not ops:
        key = _first(it, "_space_group_symop_operation_xyz", "_symmetry_equiv_pos_as_xyz")
        if key:
            ops = [parse_symop(key)]
    if not ops:
        ops = [(np.eye(3), np.zeros(3))]           # P1

    # atom sites
    sites = []
    for lp in b["loops"]:
        if "_atom_site_fract_x" not in lp:
            continue
        n = len(lp["_atom_site_fract_x"])
        labels = lp.get("_atom_site_label", [f"A{i+1}" for i in range(n)])
        types = lp.get("_atom_site_type_symbol")
        for i in range(n):
            lab = labels[i]
            sym = types[i] if types else lab
            if types is None:
                m = re.match(r"^([A-Z][a-z]?)", lab)
                sym = m.group(1) if m else lab
            x = [to_float(lp[f"_atom_site_fract_{a}"][i]) for a in "xyz"]
            if any(v is None for v in x):
                raise CIFError(f"bad fractional coordinates for {lab}")
            occ = to_float(lp["_atom_site_occupancy"][i], 1.0) if "_atom_site_occupancy" in lp else 1.0
            if occ is None:
                occ = 1.0
            B = 0.0
            if "_atom_site_b_iso_or_equiv" in lp:
                B = to_float(lp["_atom_site_b_iso_or_equiv"][i], 0.0) or 0.0
            elif "_atom_site_u_iso_or_equiv" in lp:
                B = 8.0 * np.pi ** 2 * (to_float(lp["_atom_site_u_iso_or_equiv"][i], 0.0) or 0.0)
            sites.append(Site(lab, sym, tuple(x), occ, float(B)))
        break
    if not sites:
        raise CIFError("no atom sites found")
    name = _first(it, "_chemical_name_mineral", "_chemical_name_common", "_chemical_name_systematic", default=b["name"])
    formula = _first(it, "_chemical_formula_sum", "_chemical_formula_structural", default="")
    return CIFData(name=name or b["name"], cell=cell, sites=sites, symops=ops,
                   space_group=sg, formula=formula)
