"""Powder X-ray diffraction simulation.

Peak positions     Bragg's law,  lambda = 2 d sin(theta)
Peak intensities   I_hkl = m |F_hkl|^2 LP(theta)   (kinematic)
Structure factor   F_hkl = sum_j  occ_j f_j(s) exp(-B_j s^2) exp[2 pi i (h x_j + k y_j + l z_j)]
Line profile       pseudo-Voigt, widths from the Thompson-Cox-Hastings (TCH) mixing rule with
                   a Lorentzian crystallite-size term (Scherrer) and a Gaussian instrument term.
"""
from __future__ import annotations

import math

import numpy as np

from .crystal import Crystal
from .formfactors import scattering_factor
from .units import energy_to_wavelength, wavelength_to_energy


# ----------------------------------------------------------------------------- reflections
def reflections(crystal: Crystal, wavelength_A: float, two_theta_max: float = 120.0,
                anomalous: bool = True, group_tol: float = 1e-5, b_extra: float = 0.0):
    """List the allowed reflections up to ``two_theta_max`` (deg) for one wavelength.

    Equivalent reflections (same d and same |F|^2) are grouped; ``m`` is the multiplicity.
    Returns a list of dicts sorted by d (descending); intensities are not yet scaled.
    """
    lam = wavelength_A
    s_max = math.sin(math.radians(min(two_theta_max, 179.9)) / 2.0) / lam      # sin(theta)/lambda
    lengths = np.linalg.norm(crystal.A, axis=1)
    hmax = [int(math.floor(2 * s_max * L)) for L in lengths]
    h, k, l = np.meshgrid(*[np.arange(-m, m + 1) for m in hmax], indexing="ij")
    hkl = np.stack([h.ravel(), k.ravel(), l.ravel()], axis=1)
    hkl = hkl[np.any(hkl != 0, axis=1)]
    g = hkl @ crystal.B
    inv_d = np.linalg.norm(g, axis=1)
    keep = inv_d / 2.0 <= s_max
    hkl, inv_d = hkl[keep], inv_d[keep]
    s = inv_d / 2.0                                   # sin(theta)/lambda
    energy = wavelength_to_energy(lam)

    # structure factors, one atom type at a time (f depends only on type and s)
    pos = np.array([a.frac for a in crystal.atoms])
    phase = np.exp(2j * np.pi * (hkl @ pos.T))        # (nhkl, natoms)
    F = np.zeros(len(hkl), dtype=complex)
    cache: dict = {}
    for j, a in enumerate(crystal.atoms):
        if a.symbol not in cache:
            cache[a.symbol] = scattering_factor(a.symbol, s, energy, anomalous)
        f = cache[a.symbol] * np.exp(-(a.b_iso + b_extra) * s ** 2)
        F += a.occupancy * f * phase[:, j]
    F2 = np.abs(F) ** 2
    present = F2 > 1e-6 * max(F2.max(), 1e-30)
    hkl, inv_d, F, F2 = hkl[present], inv_d[present], F[present], F2[present]

    d = 1.0 / inv_d
    # cluster by d, then split each cluster by |F|^2 (equivalent reflections share both)
    order = np.argsort(-d, kind="stable")
    clusters, cur = [], [order[0]] if len(order) else []
    for i in order[1:]:
        if abs(d[i] - d[cur[-1]]) <= group_tol * d[i] * 10:
            cur.append(i)
        else:
            clusters.append(cur)
            cur = [i]
    if cur:
        clusters.append(cur)
    out = []
    for cl in clusters:
        cl = sorted(cl, key=lambda i: F2[i])
        sub, last = [], None
        for i in cl:
            if last is not None and abs(F2[i] - F2[last]) <= 1e-4 * max(F2[i], F2[last]) + 1e-9:
                sub[-1].append(i)
            else:
                sub.append([i])
            last = i
        for idx in sub:
            members = [tuple(int(v) for v in hkl[i]) for i in idx]
            rep = max(members, key=lambda t: (sum(v >= 0 for v in t), t[0], t[1], t[2]))
            i0 = idx[0]
            out.append({
                "hkl": rep, "equivalents": sorted(members, reverse=True)[:12], "m": len(members),
                "d": float(d[i0]), "F": float(math.sqrt(F2[i0])), "F2": float(F2[i0]),
            })
    out.sort(key=lambda r: -r["d"])
    return out


def lorentz_polarization(theta_rad, polarization: str = "unpolarized"):
    """LP factor for a powder sample.  'unpolarized' (laboratory tube, no monochromator): (1+cos^2 2theta)/(sin^2 theta cos theta);
    'synchrotron' (linearly polarised in the plane perpendicular to the scattering plane): 1/(sin^2 theta cos theta)."""
    t = np.asarray(theta_rad)
    lp = 1.0 / (np.sin(t) ** 2 * np.cos(t))
    if polarization == "unpolarized":
        lp = lp * (1.0 + np.cos(2 * t) ** 2) / 2.0
    elif polarization not in ("synchrotron", "none"):
        raise ValueError("polarization must be 'unpolarized', 'synchrotron' or 'none'")
    if polarization == "none":
        lp = np.ones_like(lp)
    return lp


# ----------------------------------------------------------------------------- profile
def tch_fwhm_eta(gamma_g, gamma_l):
    """Thompson-Cox-Hastings: Gaussian & Lorentzian FWHM -> pseudo-Voigt FWHM and mixing eta."""
    g5 = (gamma_g ** 5 + 2.69269 * gamma_g ** 4 * gamma_l + 2.42843 * gamma_g ** 3 * gamma_l ** 2
          + 4.47163 * gamma_g ** 2 * gamma_l ** 3 + 0.07842 * gamma_g * gamma_l ** 4 + gamma_l ** 5)
    gam = g5 ** 0.2
    r = gamma_l / gam
    eta = 1.36603 * r - 0.47719 * r ** 2 + 0.11116 * r ** 3
    return gam, eta


def pseudo_voigt(x, x0, fwhm, eta):
    """Area-normalised pseudo-Voigt  eta*L + (1-eta)*G  with common FWHM."""
    dx = x - x0
    L = (2.0 / (math.pi * fwhm)) / (1.0 + 4.0 * (dx / fwhm) ** 2)
    sig = fwhm / (2.0 * math.sqrt(2.0 * math.log(2.0)))
    G = np.exp(-0.5 * (dx / sig) ** 2) / (sig * math.sqrt(2.0 * math.pi))
    return eta * L + (1.0 - eta) * G


def peak_fwhm_deg(two_theta_deg, wavelength_A, size_nm, K=0.9, instrument_fwhm_deg=0.03, strain_percent=0.0):
    """TCH width (deg 2theta) for one reflection: Lorentzian size broadening + Gaussian instrument (+ optional strain)."""
    th = math.radians(two_theta_deg) / 2.0
    gl = 0.0
    if size_nm and size_nm > 0:
        gl = math.degrees(K * wavelength_A / (size_nm * 10.0 * math.cos(th)))
    gg = instrument_fwhm_deg
    if strain_percent:
        gg = math.hypot(gg, math.degrees(4.0 * strain_percent / 100.0 * math.tan(th)))
    gg = max(gg, 1e-4)
    return tch_fwhm_eta(gg, gl)


# ----------------------------------------------------------------------------- main entry
def simulate(crystal: Crystal, source: dict, size_nm: float = 50.0, K: float = 0.9,
             instrument_fwhm_deg: float = 0.03, two_theta_min: float = 5.0, two_theta_max: float = 90.0,
             n_points: int = 6000, polarization: str | None = None, anomalous: bool = True,
             strain_percent: float = 0.0, b_extra: float = 0.0):
    """Simulate a powder pattern.

    ``source`` is a dict like the entries in :data:`xray.toolbox.sources.SOURCES`
    (``wavelengths`` and relative ``weights``; the first wavelength is the primary one).
    Returns a dict with the reflection list (primary wavelength; intensities scaled to 100 for the
    strongest line) and the profile on a uniform 2theta grid.
    """
    lams, weights = list(source["wavelengths"]), list(source["weights"])
    lam0 = lams[0]
    if polarization is None:
        polarization = "unpolarized" if source.get("kind") == "lab" else "synchrotron"
    # reflections must be searched up to the 2theta limit of the longest wavelength -> use primary
    refl = reflections(crystal, lam0, two_theta_max + 2.0, anomalous, b_extra=b_extra)
    rows = []
    for r in refl:
        s = lam0 / (2.0 * r["d"])
        if s > 1:
            continue
        th = math.asin(s)
        tt = 2.0 * math.degrees(th)
        if tt < two_theta_min - 1.0 or tt > two_theta_max + 1.0:
            continue
        lp = float(lorentz_polarization(th, polarization))
        rows.append({**r, "two_theta": tt, "q": 2 * math.pi / r["d"],
                     "I_raw": r["m"] * r["F2"] * lp})
    if not rows:
        raise ValueError("no reflections in the requested range")
    imax = max(r["I_raw"] for r in rows)
    for r in rows:
        r["I"] = 100.0 * r["I_raw"] / imax
        del r["I_raw"]
        r["fwhm"], r["eta"] = peak_fwhm_deg(r["two_theta"], lam0, size_nm, K, instrument_fwhm_deg, strain_percent)
    rows.sort(key=lambda r: r["two_theta"])

    tt = np.linspace(two_theta_min, two_theta_max, n_points)
    y = np.zeros_like(tt)
    for r in rows:
        for lam, w in zip(lams, weights):
            sin_t = lam / (2.0 * r["d"])
            if sin_t >= 1:
                continue
            c = 2.0 * math.degrees(math.asin(sin_t))
            fw, eta = peak_fwhm_deg(c, lam, size_nm, K, instrument_fwhm_deg, strain_percent)
            lo = np.searchsorted(tt, c - 12 * fw)
            hi = np.searchsorted(tt, c + 12 * fw)
            if hi > lo:
                # peak height scales with I / FWHM so that the area follows the integrated intensity
                y[lo:hi] += w * r["I"] * pseudo_voigt(tt[lo:hi], c, fw, eta)
    wsum = sum(weights)
    y = y / wsum
    # normalise the profile so that the strongest peak (height) is 100
    y = 100.0 * y / y.max() if y.max() > 0 else y
    q = 4.0 * np.pi * np.sin(np.radians(tt) / 2.0) / lam0
    return {
        "wavelength": lam0, "energy_keV": wavelength_to_energy(lam0),
        "wavelengths": lams, "weights": weights, "polarization": polarization,
        "two_theta": tt, "q": q, "intensity": y, "reflections": rows,
        "cell": crystal.cell, "volume": crystal.volume, "formula": crystal.formula_sum(),
        "space_group": crystal.space_group, "name": crystal.name,
    }
