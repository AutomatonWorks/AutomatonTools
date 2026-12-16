"""Syncs a project's .venv with its uv.lock: python setup_venv.py, run from the project root by the extension before
every Run, Compile and Deploy, so a dependency added upstream is installed before anything starts.

uv comes from the Python that starts this script; pip installs it there first when it is missing. uv downloads a
Python matching requires-python on its own and creates the .venv when it is missing.
"""

import subprocess
import sys

UV = [sys.executable, "-m", "uv"]

if __name__ == "__main__":
    if subprocess.run([*UV, "--version"], capture_output=True, check=False).returncode != 0:
        print("uv not found, installing it with pip")
        subprocess.run([sys.executable, "-m", "pip", "install", "uv"], check=True)
    # --inexact: the shared ZZZ venv also carries the other repos installed editable by Setup-AutomatonWorks.ps1
    raise SystemExit(subprocess.run([*UV, "sync", "--inexact"], check=False).returncode)
