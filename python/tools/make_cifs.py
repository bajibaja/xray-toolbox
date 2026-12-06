"""Write the built-in CIF database (textbook structures; symmetry operators generated).

NaCl, CeO2, Au, LaB6, Si: standard literature lattice parameters / positions.
CsPbBr3 (Pnma) is written by hand from Stoumpos et al., Cryst. Growth Des. 13, 2722 (2013) -> see cifs/.
"""
import itertools
from fractions import Fraction
from pathlib import Path

out = Path(__file__).resolve().parents[1] / "src" / "xray" / "toolbox" / "cifs"

def frac(v):
    f = Fraction(v).limit_denominator(12)
    return f"{f.numerator}/{f.denominator}" if f.denominator != 1 else str(f.numerator)

def point_ops_oh():
    ops = []
    for perm in itertools.permutations("xyz"):
        for signs in itertools.product("+-", repeat=3):
            ops.append([("-" if sg == "-" else "") + ax for sg, ax in zip(signs, perm)])
    return ops

def symops(centerings):
    lines = []
    for t in centerings:
        for op in point_ops_oh():
            terms = []
            for expr, tv in zip(op, t):
                terms.append(expr + (f"+{frac(tv)}" if tv else ""))
            lines.append("'" + ", ".join(terms) + "'")
    return lines

F = [(0, 0, 0), (0, .5, .5), (.5, 0, .5), (.5, .5, 0)]
P = [(0, 0, 0)]

def write(fname, name, formula, a, sg, itn, cent, atoms, note, cell=None, explicit=None):
    cell = cell or (a, a, a, 90, 90, 90)
    L = [f"data_{fname}", f"# {note}", f"_chemical_name_mineral '{name}'", f"_chemical_formula_sum '{formula}'",
         f"_cell_length_a {cell[0]}", f"_cell_length_b {cell[1]}", f"_cell_length_c {cell[2]}",
         f"_cell_angle_alpha {cell[3]}", f"_cell_angle_beta {cell[4]}", f"_cell_angle_gamma {cell[5]}",
         f"_space_group_name_H-M_alt '{sg}'", f"_space_group_IT_number {itn}", "loop_",
         " _space_group_symop_operation_xyz"]
    L += [" " + s for s in (symops(cent) if explicit is None else explicit)]
    L += ["loop_", " _atom_site_label", " _atom_site_type_symbol", " _atom_site_fract_x", " _atom_site_fract_y",
          " _atom_site_fract_z", " _atom_site_occupancy", " _atom_site_B_iso_or_equiv"]
    L += [" " + a_ for a_ in atoms]
    (out / f"{fname}.cif").write_text("\n".join(L) + "\n")

write("NaCl", "Halite", "Cl Na", 5.6402, "F m -3 m", 225, F,
      ["Na1 Na1+ 0 0 0 1 0", "Cl1 Cl1- 0.5 0.5 0.5 1 0"],
      "Rock salt, a = 5.6402 A (literature, room temperature). Isotropic B = 0 (ideal static lattice).")
write("CeO2", "Cerianite", "Ce O2", 5.4113, "F m -3 m", 225, F,
      ["Ce1 Ce4+ 0 0 0 1 0", "O1 O2- 0.25 0.25 0.25 1 0"],
      "Fluorite-type CeO2, a = 5.4113 A (NIST SRM 674b value, literature).")
write("Au", "Gold", "Au", 4.0782, "F m -3 m", 225, F,
      ["Au1 Au 0 0 0 1 0"], "fcc gold, a = 4.0782 A (literature).")
write("LaB6", "Lanthanum hexaboride", "B6 La", 4.1569, "P m -3 m", 221, P,
      ["La1 La 0 0 0 1 0", "B1 B 0.1996 0.5 0.5 1 0"],
      "NIST SRM 660 type LaB6, a = 4.1569 A, B x = 0.1996 (literature).")
# diamond-structure silicon as an explicit 8-atom P1 cell
si = []
for i, t in enumerate(F):
    for j, s in enumerate(((0, 0, 0), (.25, .25, .25))):
        si.append(f"Si{i * 2 + j + 1} Si " + " ".join(f"{t[k] + s[k]:g}" for k in range(3)) + " 1 0")
write("Si", "Silicon", "Si", 5.43102, "F d -3 m", 227, P, si,
      "Diamond-type Si (Fd-3m), a = 5.43102 A (NIST SRM 640 value, literature). All 8 atoms of the cell are listed explicitly, so only the identity operator is given.", explicit=["'x, y, z'"])
