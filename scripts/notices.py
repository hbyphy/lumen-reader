"""Collect local dependency license files for the macOS distribution."""

import subprocess
from pathlib import Path
import json

host = (
    subprocess.check_output(["rustc", "-vV"], text=True)
    .split("host: ")[1]
    .splitlines()[0]
)
info = json.loads(
    subprocess.check_output(
        [
            "cargo",
            "metadata",
            "--locked",
            "--offline",
            "--format-version",
            "1",
            "--filter-platform",
            host,
        ]
    )
)


def notice(name, license, base):
    print("\n\n", name, license, "\n", "=" * 64)
    for f in sorted(base.iterdir()):
        if f.is_file() and f.name.lower().startswith(
            ("license", "licence", "copying", "notice", "copyright")
        ):
            print(f.read_text(errors="replace"))


for dep in info["packages"]:
    if dep["source"]:
        notice(
            dep["name"] + " " + dep["version"],
            dep.get("license"),
            Path(dep["manifest_path"]).parent,
        )
for path, dep in json.loads(Path("package-lock.json").read_text())["packages"].items():
    if path and Path(path).exists() and not dep.get("dev"):
        notice(
            path.split("node_modules/")[-1] + " " + dep["version"],
            dep.get("license"),
            Path(path),
        )
