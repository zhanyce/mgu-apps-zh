"""在工作目录中展开、重打包 store-files.tar.gz，不覆盖输入文件。"""

import argparse
from pathlib import Path
from tempfile import TemporaryDirectory

from build import pack
from build_source_app import BUNDLE, bundle_files


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="源码归档或已展开的文件夹")
    parser.add_argument("destination", type=Path, help="新文件夹或新归档路径")
    args = parser.parse_args()
    src, dest = args.source, args.destination
    if src.is_file():
        files = bundle_files(src)
        dest.mkdir(parents=True, exist_ok=False)
        for name, (data, mode) in files.items():
            target = dest / name
            target.parent.mkdir(parents=True, exist_ok=True)
            with target.open("xb") as file:
                file.write(data)
            target.chmod(mode)
    elif src.is_dir():
        files = {}
        for file in src.rglob("*"):
            if file.is_symlink():
                raise ValueError(f"不支持符号链接 {file}")
            if not file.is_file() or file.name == ".DS_Store" or file.name.startswith("._"):
                continue
            mode = 0o755 if file.stat().st_mode & 0o111 else 0o644
            files[file.relative_to(src).as_posix()] = (file.read_bytes(), mode)
        if not files:
            raise ValueError("没有可打包的文件")
        data = pack(files)
        with TemporaryDirectory() as tmp:
            archive = Path(tmp) / BUNDLE
            archive.write_bytes(data)
            if bundle_files(archive) != files:
                raise ValueError("归档与输入的文件内容或权限不符")
        with dest.open("xb") as file:
            file.write(data)
    else:
        parser.error(f"找不到输入 {src}")
    print(f"{len(files)} 个文件，已写入 {dest}")


if __name__ == "__main__":
    main()
