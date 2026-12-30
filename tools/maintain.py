"""离线检查 MGU Store 容量、构建影响和重复文件。仅 compact --write 写入源码清单。"""

import argparse
from collections import defaultdict
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tarfile

from build import ROOT, read_json, write
from catalog.packages import inputs
from check_source_repo import (FILE_LIMIT, MANIFEST_LIMIT, TREE_LIMIT, download_count,
                               github_tree_bytes, repository_sizes)

# 与固定版本的 MGU Store sources.js 和发布前 release_spec.verify_file 的检查保持一致。
CATALOG_LIMIT = 4 << 20
PACKAGE_LIMIT = 32 << 20
EXPANDED_LIMIT = 200 << 20
MANIFEST = "mgu-repo.json"
LEVELS = {"ok": "正常", "warning": "预警", "critical": "临界", "exceeded": "超限"}


def metric(key, title, used, limit, hint, component=None):
    if used > limit:
        level = "exceeded"
    elif used * 100 >= limit * 95:
        level = "critical"
    elif used * 100 >= limit * 85:
        level = "warning"
    else:
        level = "ok"
    return dict(key=key, title=title, component=component, used=used, limit=limit,
                remaining=limit - used, level=level, hint=hint)


def largest(rows):
    """每类列出所有达到预警线的组件，未达到时只列出最大的一项。"""
    rows = sorted(rows, key=lambda row: (-row["used"], row["component"]))
    return [row for row in rows if row["level"] != "ok"] or rows[:1]


def components(doc, schema):
    rows = doc["components"]
    by_id = {row["id"]: row for row in rows}
    if (doc["schema"] != schema or not rows or len(by_id) != len(rows)
            or any(not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,63}", key) for key in by_id)):
        raise ValueError("清单格式、组件 ID 或数量无效")
    return by_id


def release_metrics(catalog, packages=None):
    data = catalog.read_bytes()
    rows = components(json.loads(data), 2)
    metrics = [metric("catalog", "发布目录 catalog.json", len(data), CATALOG_LIMIT,
                      "精简目录中的重复说明，将长文保留在应用详情页。")]
    compressed, expanded = [], []
    for ident, row in rows.items():
        size = row["artifact"]["size"]
        if type(size) is not int or size <= 0:
            raise ValueError(f"{ident} 的安装包大小无效")
        compressed.append(metric("package", "安装包", size, PACKAGE_LIMIT,
                                 "检查包内大文件和重复素材，内容变化须升版。", ident))
        if packages is None:
            continue
        name = row["artifact"]["name"]
        path = packages / name
        if name != f"{ident}@{row['version']}.tgz" or path.name != name or path.is_symlink():
            raise ValueError(f"{ident} 的安装包路径无效")
        if not path.exists():
            continue  # 增量构建只在输出目录中保留本次发布的包。
        if not path.is_file() or path.stat().st_size != size:
            raise ValueError(f"{ident} 的安装包大小与目录不符")
        with tarfile.open(path, "r:gz") as archive:
            total = sum(member.size for member in archive)
        expanded.append(metric("expanded", "解压后文件合计", total, EXPANDED_LIMIT,
                               "核对实际打包的资源范围，移除非运行必需的文件。", ident))
    metrics.extend(largest(compressed))
    metrics.extend(largest(expanded))
    return metrics, dict(components=len(rows), bytes=sum(r["used"] for r in compressed),
                         expandedChecked=len(expanded))


def capacity(root, catalog=None, packages=None):
    sizes = repository_sizes(root)
    manifest = root / MANIFEST
    entries = components(read_json(manifest), 1)
    metrics = [
        metric("tree", "递归文件清单（估算）", github_tree_bytes(root, sizes), TREE_LIMIT,
               "运行 audit 定位大目录，在同一下载范围内合并静态素材。"),
        metric("manifest", MANIFEST, manifest.stat().st_size, MANIFEST_LIMIT,
               "运行 compact 检查缩进开销，检查重复的共享输入。"),
    ]
    metrics.extend(largest(metric("files", "单组件下载文件数", download_count(entry, root), FILE_LIMIT,
                                  "检查该组件的共享输入和资源归档。", ident)
                           for ident, entry in entries.items()))
    release = None
    if catalog is not None:
        more, release = release_metrics(catalog, packages)
        metrics.extend(more)
    return dict(files=len(sizes), bytes=sum(sizes.values()), components=len(entries),
                metrics=metrics, release=release)


def amount(value, unit="bytes"):
    if unit == "files":
        return f"{value} 个"
    if abs(value) < 1024:
        return f"{value} B"
    if abs(value) < 1 << 20:
        return f"{value / 1024:.1f} KiB"
    return f"{value / (1 << 20):.2f} MiB"


def capacity_text(report, github=False):
    lines = ["## MGU Store 容量", "",
             f"工作区 {report['files']:,} 个文件，共 {amount(report['bytes'])}。"
             f"源码清单包含 {report['components']} 个组件。", "",
             "| 检查项 | 已用 | 上限 | 占用 | 剩余 | 状态 |", "| --- | ---: | ---: | ---: | ---: | --- |"]
    warnings = []
    for row in report["metrics"]:
        title = row["title"] + (" · " + row["component"] if row["component"] else "")
        used, limit = row["used"], row["limit"]
        level = LEVELS[row["level"]]
        pct = f"{100 * used / limit:.2f}%"
        left = amount(abs(row["remaining"]), row["key"])
        margin = "超出 " if row["remaining"] < 0 else "剩余 "
        lines.append(f"| {title} | {amount(used, row['key'])} | {amount(limit, row['key'])} "
                     f"| {pct} | {'超出 ' if row['remaining'] < 0 else ''}{left} | {level} |")
        if row["level"] != "ok":
            message = f"{title} {level}，已用 {pct}，{margin}{left}。{row['hint']}"
            warnings.append("- " + message)
            if github:
                print("::warning title=MGU Store 容量::" + message.replace("%", "%25"))
    lines += ["", *warnings, ""]
    release = report["release"]
    if release:
        lines.append(f"发布目录含 {release['components']} 个组件，安装包共 {amount(release['bytes'])}。"
                     f"已检查 {release['expandedChecked']} 个本地安装包的解压体积。")
    else:
        lines.append("未提供 catalog.json，跳过发布目录和安装包检查。")
    return "\n".join(lines)


def capacity_status(report, strict=False):
    levels = {row["level"] for row in report["metrics"]}
    if "exceeded" in levels:
        return 1
    return 2 if strict and levels - {"ok"} else 0


def git(root, *args):
    return subprocess.check_output(["git", *args], cwd=root)


def impact(root, base="HEAD", paths=()):
    """根据发布器的组件配置和目录输入识别需要复核的组件，包含删除和未跟踪文件。"""
    commit = git(root, "rev-parse", "--verify", "--end-of-options", base + "^{commit}").decode().strip()
    if paths:
        changed = {Path(p) for p in paths}
        if any(p.is_absolute() or ".." in p.parts for p in changed):
            raise ValueError("请使用相对仓库根目录的路径")
    else:
        diff = git(root, "diff", "--name-only", "--no-renames", "-z", commit, "--")
        other = git(root, "ls-files", "--others", "--exclude-standard", "-z")
        changed = {Path(p) for p in (diff + other).decode().split("\0") if p}
    current = components(read_json(root / MANIFEST), 1)
    previous = components(json.loads(git(root, "show", f"{commit}:{MANIFEST}")), 1)
    changed_dirs = {parent for p in changed for parent in p.parents}
    touched = set()
    manifest_changed = Path(MANIFEST) in changed or Path(".") in changed
    if manifest_changed:
        touched.update(k for k, row in current.items() if row != previous.get(k))
    for key, row in current.items():
        for path in inputs(row):
            if path in changed or path in changed_dirs or changed.intersection(path.parents):
                touched.add(key)
                break
    removed = sorted(previous.keys() - current.keys()) if manifest_changed else []
    return dict(base=commit, paths=len(changed), total=len(current), affected=sorted(touched), removed=removed)


def audit(root, top):
    """按相同长度分组后再比较内容。重复字节只描述检出后的文件，Git 已按对象去重。"""
    sizes = repository_sizes(root)
    by_size, groups, folders = defaultdict(list), defaultdict(list), defaultdict(int)
    for path, size in sizes.items():
        by_size[size].append(path)
        if len(path.parts) > 3 and path.parts[:2] == ("sources", "projects"):
            folders["/".join(path.parts[:3])] += 1
    for size, paths in by_size.items():
        if size and len(paths) > 1:
            for path in paths:
                groups[(size, hashlib.sha256((root / path).read_bytes()).digest())].append(path.as_posix())
    duplicates = sorted((dict(bytes=size * (len(paths) - 1), paths=sorted(paths))
                         for (size, _), paths in groups.items() if len(paths) > 1),
                        key=lambda r: (-r["bytes"], r["paths"]))
    largest_files = sorted(sizes, key=lambda p: (-sizes[p], p))[:top]
    return dict(files=len(sizes), bytes=sum(sizes.values()),
                largest=[dict(path=p.as_posix(), bytes=sizes[p]) for p in largest_files],
                projects=sorted(folders.items(), key=lambda p: (-p[1], p[0]))[:top],
                duplicateBytes=sum(row["bytes"] for row in duplicates), duplicates=duplicates[:top])


def unique_object(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError("清单包含同名字段，停止格式化")
    return result


def compact(path, apply=False):
    """只减少缩进字符，保留字段顺序和逐行可读的共享输入。"""
    before = path.read_bytes()
    doc = json.loads(before, object_pairs_hook=unique_object)
    components(doc, 1)
    after = (json.dumps(doc, ensure_ascii=False, indent="\t", allow_nan=False) + "\n").encode()
    saved = max(0, len(before) - len(after))
    if apply and saved:
        if path.is_symlink() or path.read_bytes() != before:
            raise ValueError("清单指向链接或已发生变化，停止写入")
        write(path, after)
    return saved


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    cap = commands.add_parser("capacity", help="检查分支源及发布目录的容量")
    cap.add_argument("--catalog", type=Path, help="已下载或刚生成的 catalog.json")
    cap.add_argument("--packages", type=Path, help="检查此目录中本次生成的 .tgz 的解压体积")
    cap.add_argument("--strict", action="store_true", help="达到预警线时返回 2")
    changes = commands.add_parser("impact", help="估算变动影响的组件，默认检查当前工作区")
    changes.add_argument("--base", default="HEAD", help="用于比较的 Git 提交")
    changes.add_argument("paths", nargs="*", help="只分析这些仓库相对路径")
    storage = commands.add_parser("audit", help="列出大文件、重复文件和文件数最多的项目")
    storage.add_argument("--top", type=int, default=5, help="每组显示的条数")
    for command in (cap, changes, storage):
        command.add_argument("--json", action="store_true", help="输出 JSON，体积单位为字节")
    fmt = commands.add_parser("compact", help="预估缩短清单缩进后节省的字节")
    fmt.add_argument("--write", action="store_true", help="仅在体积减小时写入 mgu-repo.json")
    args = parser.parse_args()
    if args.command == "compact":
        saved = compact(ROOT / MANIFEST, args.write)
        print(f"{MANIFEST} {'已' if args.write else '可'}减少 {saved} 字节")
        return 0
    status = 0
    if args.command == "capacity":
        if args.packages is not None and (not args.catalog or not args.packages.is_dir()):
            parser.error("--packages 需要有效的目录和 --catalog")
        report = capacity(ROOT, args.catalog, args.packages)
        status = capacity_status(report, args.strict)
        if not args.json:
            text = capacity_text(report, github=os.environ.get("GITHUB_ACTIONS") == "true")
            print(text)
            if os.environ.get("GITHUB_STEP_SUMMARY"):
                with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as summary:
                    print(text, file=summary)
    elif args.command == "impact":
        report = impact(ROOT, args.base, args.paths)
        if not args.json:
            print(f"{report['paths']} 个路径，预计复核 {len(report['affected'])} / {report['total']} 个组件")
            if report["affected"]:
                print("、".join(report["affected"]))
            if report["removed"]:
                print("清单移除了已登记的组件，请检查 " + "、".join(report["removed"]))
    else:
        if args.top < 1:
            parser.error("--top 应为正整数")
        report = audit(ROOT, args.top)
        if not args.json:
            print(f"{report['files']} 个文件，检出后共 {amount(report['bytes'])}")
            for path, count in report["projects"]:
                print(f"{count:>8} 个文件  {path}")
            for item in report["largest"]:
                print(f"{amount(item['bytes']):>12}  {item['path']}")
            print(f"工作区重复内容共 {amount(report['duplicateBytes'])}，Git 已按对象去重。")
            for item in report["duplicates"]:
                paths = item["paths"]
                print(f"{amount(item['bytes']):>12}  {len(paths)} 份  " + "、".join(paths[:2]))
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    return status


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (KeyError, TypeError, ValueError, OSError, subprocess.CalledProcessError, tarfile.TarError) as error:
        sys.exit(f"维护检查失败，{error}")
