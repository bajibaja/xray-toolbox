"""Write python/manifest.json: the files of xray.toolbox that the website mirrors into Pyodide's file system.

Anomalous-scattering tables (data/anomalous/*.json) are NOT listed: the browser fetches only the ones it needs
(see xray.toolbox.web.required_files).
"""
import json
from pathlib import Path

root = Path(__file__).resolve().parents[1]
pkg = root / "src" / "xray" / "toolbox"
files = sorted(str(p.relative_to(pkg)) for p in pkg.rglob("*") if p.is_file()
               and p.suffix in (".py", ".cif") and "__pycache__" not in p.parts)
(root / "manifest.json").write_text(json.dumps({"base": "python/src/xray/toolbox/", "files": files}, indent=1) + "\n")
print(len(files), "files")
