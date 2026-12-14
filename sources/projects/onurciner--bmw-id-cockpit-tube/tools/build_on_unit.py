#!/usr/bin/env python3
"""Build the app on the head unit with the SDK supplied by its BMW app donor."""
import os
from pathlib import Path
import shutil
import subprocess
import sys


ROOT = Path(__file__).resolve().parent.parent
APP_ID = "onur_bmw_id_cockpit_tube"


def main():
    if len(sys.argv) != 3:
        raise SystemExit("usage: build_on_unit.py <id> <version>")
    app_id, version = sys.argv[1:]
    if app_id != APP_ID:
        raise SystemExit("unsupported app id: " + app_id)

    output = os.environ.get("MGU_OUT")
    if not output:
        raise SystemExit("MGU_OUT is not set by MGU Store")

    subprocess.run(
        [sys.executable, str(ROOT / "kit" / "tools" / "build.py"), app_id],
        cwd=str(ROOT),
        check=True,
    )
    package = ROOT / "dist" / (app_id + "@" + version + ".tgz")
    if not package.is_file():
        raise SystemExit("app build did not produce " + str(package))
    target = Path(output) / package.name
    shutil.copyfile(str(package), str(target))


if __name__ == "__main__":
    main()
