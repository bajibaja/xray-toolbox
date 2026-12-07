import json, math
import numpy as np
import pytest

from xray.toolbox import Crystal, units, sources, structures, xrd, web
from xray.toolbox.cif import parse_symop, read_cif, CIFError, to_float
from xray.toolbox.formfactors import f0, waasmaier_key, anomalous


def test_unit_roundtrip():
    assert units.energy_to_wavelength(12.398419843) == pytest.approx(1.0, rel=1e-9)
    assert units.wavelength_to_energy(units.energy_to_wavelength(8.04778)) == pytest.approx(8.04778)
    q = units.two_theta_to_q(30.0, 1.5406)
    assert units.q_to_two_theta(q, 1.5406) == pytest.approx(30.0)
    assert units.q_to_d(q) == pytest.approx(1.5406 / (2 * math.sin(math.radians(15))))
    with pytest.raises(ValueError):
        units.q_to_two_theta(10.0, 1.5406)


def test_scherrer_roundtrip():
    fw = units.scherrer_fwhm_2theta(500.0, 40.0, 1.5406)
    assert units.scherrer_size_from_2theta(fw, 40.0, 1.5406) == pytest.approx(500.0)
    # q-form: 100 nm -> dq = 2 pi K / D
    assert units.scherrer_size_from_q(2 * math.pi * 0.9 / 1000.0) == pytest.approx(1000.0)


def test_symop_parser():
    R, t = parse_symop("-x+1/2, y+1/2, -z+0.25")
    assert R.tolist() == [[-1, 0, 0], [0, 1, 0], [0, 0, -1]]
    assert t.tolist() == [0.5, 0.5, 0.25]
    R, t = parse_symop("x-y, x, z+1/3")
    assert R.tolist() == [[1, -1, 0], [1, 0, 0], [0, 0, 1]]
    with pytest.raises(CIFError):
        parse_symop("x,y")


def test_uncertainty_numbers():
    assert to_float("5.6402(1)") == 5.6402
    assert to_float("?") is None


def test_form_factors():
    assert f0("Na", 0.0)[()] == pytest.approx(11.0, abs=0.05)
    assert f0("Cl1-", 0.0)[()] == pytest.approx(18.0, abs=0.05)
    assert waasmaier_key("Na+") == "Na1+" and waasmaier_key("O2-") == "O2-"
    assert waasmaier_key("Fe") == "Fe"
    fp, fpp = anomalous("Cu", 8.048)           # just above the Cu K edge, f'' ~ 0.5 .. 4
    assert fpp > 0.4 and fp < 0


def test_builtin_atom_counts():
    expect = {"NaCl": 8, "CeO2": 12, "Au": 4, "Si": 8, "LaB6": 7, "CsPbBr3": 20}
    for k, n in expect.items():
        assert len(structures.load(k).atoms) == n


def test_nacl_cu_ka_pattern():
    cr = structures.load("NaCl")
    res = xrd.simulate(cr, sources.SOURCES["Cu-Ka"], two_theta_max=70.0)
    pk = {r["hkl"]: r for r in res["reflections"]}
    # Bragg positions (a = 5.6402 A, Cu Ka1 1.540562 A)
    assert pk[(2, 0, 0)]["two_theta"] == pytest.approx(31.70, abs=0.02)
    assert pk[(2, 2, 0)]["two_theta"] == pytest.approx(45.45, abs=0.02)
    assert pk[(1, 1, 1)]["two_theta"] == pytest.approx(27.37, abs=0.02)
    assert pk[(2, 0, 0)]["I"] == pytest.approx(100.0)
    assert pk[(2, 0, 0)]["m"] == 6 and pk[(2, 2, 0)]["m"] == 12
    # rock salt: only all-even or all-odd hkl
    for h, k, l in pk:
        assert (h % 2 == k % 2 == l % 2)
    # (200) is the strongest; (220) is second
    ranked = sorted(res["reflections"], key=lambda r: -r["I"])
    assert ranked[0]["hkl"] == (2, 0, 0) and ranked[1]["hkl"] == (2, 2, 0)


def test_fcc_selection_rules_gold():
    res = xrd.simulate(structures.load("Au"), sources.SOURCES["Cu-Ka"], two_theta_max=100.0)
    for r in res["reflections"]:
        h, k, l = r["hkl"]
        assert h % 2 == k % 2 == l % 2
    assert res["reflections"][0]["two_theta"] == pytest.approx(38.18, abs=0.05)   # Au (111)


def test_silicon_forbidden_222():
    res = xrd.simulate(structures.load("Si"), sources.SOURCES["Cu-Ka"], two_theta_max=100.0)
    hkls = {r["hkl"] for r in res["reflections"]}
    assert (1, 1, 1) in hkls and (2, 2, 0) in hkls and (3, 1, 1) in hkls
    assert (2, 0, 0) not in hkls and (2, 2, 2) not in hkls     # (222) forbidden for diamond (no thermal asphericity)
    assert {r["hkl"]: r for r in res["reflections"]}[(1, 1, 1)]["two_theta"] == pytest.approx(28.44, abs=0.03)


def test_csPbBr3_pnma():
    res = xrd.simulate(structures.load("CsPbBr3"), sources.SOURCES["Cu-Ka"], two_theta_max=40.0)
    strongest = max(res["reflections"], key=lambda r: r["I"])
    assert strongest["two_theta"] == pytest.approx(21.5, abs=0.1)     # the well-known ~21.5 deg triplet
    tt = [r["two_theta"] for r in res["reflections"]]
    assert any(abs(t - 15.1) < 0.2 for t in tt) and any(abs(t - 30.6) < 0.4 for t in tt)


def test_wavelength_changes_angle_not_q():
    cr = structures.load("NaCl")
    a = xrd.simulate(cr, sources.SOURCES["Cu-Ka"], two_theta_max=60.0)
    b = xrd.simulate(cr, sources.SOURCES["Mo-Ka"], two_theta_max=60.0)
    qa = {r["hkl"]: r["q"] for r in a["reflections"]}
    qb = {r["hkl"]: r["q"] for r in b["reflections"]}
    for k in set(qa) & set(qb):
        assert qa[k] == pytest.approx(qb[k], rel=1e-9)


def test_size_broadening_scherrer():
    cr = structures.load("NaCl")
    res = xrd.simulate(cr, sources.manual_source(1.540562), size_nm=10.0, instrument_fwhm_deg=1e-3, two_theta_max=40.0)
    r200 = [r for r in res["reflections"] if r["hkl"] == (2, 0, 0)][0]
    expected = units.scherrer_fwhm_2theta(100.0, r200["two_theta"], 1.540562)
    assert r200["fwhm"] == pytest.approx(expected, rel=0.01)       # pure-Lorentzian limit
    narrow = xrd.simulate(cr, sources.manual_source(1.540562), size_nm=200.0, two_theta_max=40.0)
    assert [r for r in narrow["reflections"] if r["hkl"] == (2, 0, 0)][0]["fwhm"] < r200["fwhm"]


def test_pseudo_voigt_area_and_limits():
    x = np.linspace(-100, 100, 400001)
    for eta in (0.0, 0.5, 1.0):
        assert np.trapz(xrd.pseudo_voigt(x, 0.0, 0.2, eta), x) == pytest.approx(1.0, abs=3e-3)
    g, e = xrd.tch_fwhm_eta(0.1, 1e-9)
    assert g == pytest.approx(0.1, rel=1e-6) and e == pytest.approx(0.0, abs=1e-6)
    g, e = xrd.tch_fwhm_eta(1e-9, 0.1)
    assert g == pytest.approx(0.1, rel=1e-6) and e == pytest.approx(1.0, abs=1e-4)


def test_ka2_doublet_adds_peak_pair():
    cr = structures.load("NaCl")
    res = xrd.simulate(cr, sources.SOURCES["Cu-Ka"], size_nm=500.0, instrument_fwhm_deg=0.02, two_theta_max=70.0, n_points=20000)
    tt, y = np.array(res["two_theta"]), np.array(res["intensity"])
    sel = (tt > 66) & (tt < 67)
    peaks = [i for i in range(1, len(y) - 1) if y[i] > y[i-1] and y[i] > y[i+1] and sel[i] and y[i] > 1]
    assert len(peaks) == 2                                          # (400): Ka1 + Ka2


def test_mp_style_p1_cif():
    # Materials-Project style: P1 cell with oxidation-state symbols
    cif = """data_NaCl
_cell_length_a 3.988
_cell_length_b 3.988
_cell_length_c 3.988
_cell_angle_alpha 60
_cell_angle_beta 60
_cell_angle_gamma 60
_symmetry_space_group_name_H-M 'P 1'
loop_
 _symmetry_equiv_pos_site_id
 _symmetry_equiv_pos_as_xyz
 1 'x, y, z'
loop_
 _atom_site_type_symbol
 _atom_site_label
 _atom_site_symmetry_multiplicity
 _atom_site_fract_x
 _atom_site_fract_y
 _atom_site_fract_z
 _atom_site_occupancy
 Na+ Na0 1 0.0 0.0 0.0 1
 Cl- Cl1 1 0.5 0.5 0.5 1
"""
    cr = Crystal.from_cif(cif)
    assert len(cr.atoms) == 2 and cr.volume == pytest.approx(5.6402 ** 3 / 4, rel=2e-3)
    res = xrd.simulate(cr, sources.SOURCES["Cu-Ka"], two_theta_max=70.0)
    best = max(res["reflections"], key=lambda r: r["I"])
    assert best["two_theta"] == pytest.approx(31.70, abs=0.05)


def test_web_roundtrip_and_errors():
    out = json.loads(web.simulate_xrd(structures.cif_text("NaCl"), json.dumps({"wavelength": 1.0, "size_nm": 20})))
    assert out["ok"] and out["reflections"][0]["hkl"] and len(out["two_theta"]) == len(out["intensity"])
    bad = json.loads(web.simulate_xrd("data_x\n_cell_length_a 1", json.dumps({"wavelength": 1.0})))
    assert not bad["ok"] and "CIFError" in bad["error"]
    cat = json.loads(web.catalog())
    assert {s["id"] for s in cat["structures"]} >= {"NaCl", "CsPbBr3"}
    assert any(s["id"] == "sync-1.0" for s in cat["sources"])
    id15 = [s for s in cat["sources"] if "ID15A" in s["label"]][0]
    assert id15["wavelengths"] == [0.186723] and abs(id15["energy_keV"] - 66.40) < 0.01


def test_required_files_exist():
    for sid in structures.STRUCTURES:
        for f in json.loads(web.required_files(structures.cif_text(sid))):
            assert (structures.CIF_DIR.parent / f).exists(), f


def test_manifest_is_up_to_date():
    from pathlib import Path
    root = Path(__file__).resolve().parents[1]
    pkg = root / "src" / "xray" / "toolbox"
    expected = sorted(str(p.relative_to(pkg)) for p in pkg.rglob("*")
                      if p.is_file() and p.suffix in (".py", ".cif") and "__pycache__" not in p.parts)
    assert json.loads((root / "manifest.json").read_text())["files"] == expected, "run python/tools/make_manifest.py"


def test_isotropic_lattice_expansion():
    cr = structures.load("NaCl")
    big = cr.expanded(1.0, 1.0, 1.0)
    assert big.cell[:3] == pytest.approx([5.6402 * 1.01] * 3)
    assert big.volume == pytest.approx(cr.volume * 1.01 ** 3)
    a = xrd.simulate(cr, sources.SOURCES["Cu-Ka"], two_theta_max=70.0)["reflections"]
    b = xrd.simulate(big, sources.SOURCES["Cu-Ka"], two_theta_max=70.0)["reflections"]
    qa = {r["hkl"]: r for r in a}
    for r in b:
        if r["hkl"] in qa:                      # every q scales by 1/1.01, multiplicities are kept
            assert r["q"] == pytest.approx(qa[r["hkl"]]["q"] / 1.01)
            assert r["m"] == qa[r["hkl"]]["m"]


def test_anisotropic_expansion_splits_cubic_reflections():
    res = xrd.simulate(structures.load("NaCl").expanded(0.0, 0.0, 2.0), sources.SOURCES["Cu-Ka"], two_theta_max=40.0)
    fam = {r["hkl"]: r for r in res["reflections"] if sorted(map(abs, r["hkl"])) == [0, 0, 2]}
    assert set(fam) == {(2, 0, 0), (0, 0, 2)}   # cubic {200} (m = 6) splits into tetragonal 4 + 2
    assert fam[(2, 0, 0)]["m"] == 4 and fam[(0, 0, 2)]["m"] == 2
    assert fam[(0, 0, 2)]["d"] == pytest.approx(fam[(2, 0, 0)]["d"] * 1.02)


def test_expansion_through_web_api():
    cif = structures.cif_text("NaCl")
    out = json.loads(web.simulate_xrd(cif, json.dumps({"wavelength": 1.0, "expansion": [1, 2, 3]})))
    assert out["ok"] and out["cell"][:3] == pytest.approx([5.6402 * 1.01, 5.6402 * 1.02, 5.6402 * 1.03])
    bad = json.loads(web.simulate_xrd(cif, json.dumps({"wavelength": 1.0, "expansion": [80, 0, 0]})))
    assert not bad["ok"] and "expansion" in bad["error"]
