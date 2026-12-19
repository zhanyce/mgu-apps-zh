"""在商店的临时构建目录中还原已校验的共用资源，再运行应用的构建脚本。"""
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys


def checked_path(root, name):
    path = (root / name).resolve()
    if not path.is_relative_to(root.resolve()):
        raise ValueError(f"资源路径超出目录范围 {name}")
    return path


def main():
    args = sys.argv[1:]
    if args[0] == "--app-root":
        project = checked_path(Path("sources/projects"), Path(args[1]).relative_to("sources/projects"))
        app = checked_path(project / "apps", args[-1])
        builder = project / "vendor/cauliflowermossgrape-idrive7-apps/kit/tools/build.py"
    else:
        app = checked_path(Path("sources/projects"), Path(args[0]).relative_to("sources/projects"))
        project = app.parents[1]
        builder = Path("tools/build_source_app.py")
    source = json.loads((app / "SOURCE.json").read_bytes())
    for target, spec in source["sharedAssets"].items():
        path = Path(spec["source"]).relative_to("sources/projects")
        src = checked_path(Path("sources/projects"), path)
        dest = checked_path(project, target)
        if src.name != dest.name or src.suffix not in (".json", ".tsv", ".pack"):
            raise ValueError(f"无效的资源文件 {target}")
        if hashlib.sha256(src.read_bytes()).hexdigest() != spec["sha256"] or src.stat().st_mode & 0o111:
            raise ValueError(f"资源校验失败 {src}")
        if dest.exists():
            if dest.read_bytes() != src.read_bytes():
                raise ValueError(f"资源文件冲突 {dest}")
            continue
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dest)
    subprocess.run([sys.executable, str(builder), *args], check=True)


if __name__ == "__main__":
    main()
