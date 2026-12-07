"""Creates a project's .venv: python setup_venv.py, run from the project root by the extension when the .venv is missing.

uv comes from the Python that starts this script; pip installs it there first when it is missing. uv downloads a
Python matching requires-python on its own.
"""

import subprocess
import sys

UV = [sys.executable, "-m", "uv"]

if __name__ == "__main__":
    if subprocess.run([*UV, "--version"], capture_output=True, check=False).returncode != 0:
        print("uv not found, installing it with pip")
        subprocess.run([sys.executable, "-m", "pip", "install", "uv"], check=True)
    raise SystemExit(subprocess.run([*UV, "sync"], check=False).returncode)
