"""Energy / wavelength / scattering-angle conversions.

Conventions:  energies in keV, lengths in Angstrom, angles in degrees (2theta)
unless a function name says otherwise.

    E [keV] = hc / lambda,    q = 4 pi sin(theta) / lambda,    d = 2 pi / q
"""
from __future__ import annotations

import math

from .constants import HC_KEV_A

ENERGY_UNITS = {"eV": 1e-3, "keV": 1.0}              # -> keV
LENGTH_UNITS = {"pm": 1e-2, "A": 1.0, "nm": 10.0}     # -> Angstrom


def energy_to_wavelength(energy_keV: float) -> float:
    """Photon energy (keV) -> wavelength (Angstrom)."""
    if energy_keV <= 0:
        raise ValueError("energy must be positive")
    return HC_KEV_A / energy_keV


def wavelength_to_energy(wavelength_A: float) -> float:
    """Wavelength (Angstrom) -> photon energy (keV)."""
    if wavelength_A <= 0:
        raise ValueError("wavelength must be positive")
    return HC_KEV_A / wavelength_A


def two_theta_to_q(two_theta_deg, wavelength_A: float):
    """Scattering angle 2theta (deg) -> momentum transfer q (1/Angstrom).  Works on numpy arrays."""
    import numpy as np
    return 4.0 * np.pi * np.sin(np.radians(np.asarray(two_theta_deg, dtype=float)) / 2.0) / wavelength_A


def q_to_two_theta(q, wavelength_A: float):
    """q (1/Angstrom) -> 2theta (deg).  Raises ValueError if sin(theta) > 1."""
    import numpy as np
    s = np.asarray(q, dtype=float) * wavelength_A / (4.0 * np.pi)
    if np.any(s > 1.0):
        raise ValueError("q is not reachable at this wavelength (sin(theta) > 1)")
    return 2.0 * np.degrees(np.arcsin(s))


def q_to_d(q):
    """q (1/Angstrom) -> d-spacing (Angstrom)."""
    import numpy as np
    return 2.0 * np.pi / np.asarray(q, dtype=float)


def d_to_q(d):
    """d-spacing (Angstrom) -> q (1/Angstrom)."""
    import numpy as np
    return 2.0 * np.pi / np.asarray(d, dtype=float)


def d_to_two_theta(d, wavelength_A: float):
    """Bragg's law, lambda = 2 d sin(theta), solved for 2theta (deg)."""
    return q_to_two_theta(d_to_q(d), wavelength_A)


def scherrer_size_from_2theta(fwhm_deg: float, two_theta_deg: float, wavelength_A: float, K: float = 0.9) -> float:
    """Scherrer: D = K lambda / (beta cos theta), beta = FWHM in radians.  Returns D in Angstrom."""
    beta = math.radians(fwhm_deg)
    return K * wavelength_A / (beta * math.cos(math.radians(two_theta_deg) / 2.0))


def scherrer_size_from_q(fwhm_q: float, K: float = 0.9) -> float:
    """Scherrer in q-space: D = 2 pi K / dq  (dq = FWHM in 1/Angstrom).  Returns D in Angstrom."""
    return 2.0 * math.pi * K / fwhm_q


def scherrer_fwhm_2theta(size_A: float, two_theta_deg: float, wavelength_A: float, K: float = 0.9) -> float:
    """Inverse of :func:`scherrer_size_from_2theta`; returns the FWHM in degrees 2theta."""
    return math.degrees(K * wavelength_A / (size_A * math.cos(math.radians(two_theta_deg) / 2.0)))
