"""列出、核对、展开和重打包 store-files.tar.gz，不覆盖输入文件。"""

import argparse
from pathlib import Path
import tarfile
from tempfile import TemporaryDirectory

from build import pack
from src.tools.build_source_app import BUNDLE, bundle_files


def directory_files(folder):
    if folder.is_symlink() or not folder.is_dir():
        raise ValueError(f"请指定普通目录 {folder}")
    files = {}
    for file in folder.rglob("*"):
        if file.is_symlink():
            raise ValueError(f"不支持符号链接 {file}")
        if not file.is_file() or file.name == ".DS_Store" or file.name.startswith("._"):
            continue
        mode = 0o755 if file.stat().st_mode & 0o111 else 0o644
        files[file.relative_to(folder).as_posix()] = (file.read_bytes(), mode)
    if not files:
        raise ValueError("没有可打包的文件")
    return files


def verify(files, expected):
    changed = sorted(name for name in files.keys() | expected.keys() if files.get(name) != expected.get(name))
    if changed:
        raise ValueError(f"{len(changed)} 个文件的路径、内容或权限不符，首个差异为 {changed[0]}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="源码归档或已展开的文件夹")
    parser.add_argument("destination", type=Path, nargs="?", help="新文件夹、新归档路径或待核对的目录")
    action = parser.add_mutually_exclusive_group()
    action.add_argument("--list", action="store_true", help="只列出归档内容、权限和字节数")
    action.add_argument("--verify", action="store_true", help="核对归档和已展开的目录，不写入文件")
    args = parser.parse_args()
    src, dest = args.source, args.destination
    if args.list:
        if dest or not src.is_file():
            parser.error("--list 只接受一个归档文件")
        files = bundle_files(src)
        for name, (data, mode) in sorted(files.items()):
            print(f"{mode:04o} {len(data):>10}  {name}")
        size = sum(len(data) for data, _ in files.values())
        print(f"{len(files)} 个文件，原始 {size} 字节，归档 {src.stat().st_size} 字节")
        return
    if dest is None:
        parser.error("请提供目标路径")
    if args.verify:
        if not src.is_file():
            parser.error("--verify 需要先指定归档，再指定待核对的目录")
        files = bundle_files(src)
        verify(files, directory_files(dest))
        print(f"{len(files)} 个文件的路径、内容和权限全部一致")
        return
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
        files = directory_files(src)
        data = pack(files)
        with TemporaryDirectory() as tmp:
            archive = Path(tmp) / BUNDLE
            archive.write_bytes(data)
            verify(bundle_files(archive), files)
        with dest.open("xb") as file:
            file.write(data)
    else:
        parser.error(f"找不到输入 {src}")
    print(f"{len(files)} 个文件，已写入 {dest}")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, tarfile.TarError) as error:
        raise SystemExit(f"源码归档操作失败，{error}") from error
