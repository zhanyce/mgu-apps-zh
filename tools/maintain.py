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

from build import read_json, write
from workspace import ROOT, SOURCE, MANIFEST, checkout, git, pin
from catalog.packages import inputs
from check_source_repo import repository_sizes

# 目录和解压体积分别由商店和发布器强制检查。压缩体积仅用于项目预警。
CATALOG_LIMIT = 4 << 20
EXPANDED_LIMIT = 200 << 20
PACKAGE_REFERENCE = 32 << 20
LEVELS = {"ok": "正常", "warning": "预警", "critical": "临界", "exceeded": "超限",
          "advisory": "超出参考值"}


def metric(key, title, used, limit, hint, component=None):
    warning, critical = (70, 85) if key == "catalog" else (85, 95)
    if used > limit:
        level = "advisory" if key == "package" else "exceeded"
    elif used * 100 >= limit * critical:
        level = "critical"
    elif used * 100 >= limit * warning:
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
                      "评估按独立来源拆分发布目录，保留已有应用的安装来源。")]
    compressed, expanded = [], []
    for ident, row in rows.items():
        size = row["artifact"]["size"]
        if type(size) is not int or size <= 0:
            raise ValueError(f"{ident} 的安装包大小无效")
        compressed.append(metric("package", "单包压缩体积（参考）", size, PACKAGE_REFERENCE,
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
    source = root / "src"
    files = repository_sizes(source)
    manifest = source / MANIFEST
    entries = components(read_json(manifest), 1)
    metrics, release = release_metrics(catalog, packages) if catalog else ([], None)
    return dict(files=len(sizes), bytes=sum(sizes.values()), components=len(entries),
                source=dict(files=len(files), bytes=sum(files.values()), manifestBytes=manifest.stat().st_size),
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
    source = report["source"]
    lines = ["## MGU Store Releases 容量", "",
             f"主仓库 {report['files']:,} 个文件，共 {amount(report['bytes'])}。"
             f"源码仓库 {source['files']:,} 个文件，共 {amount(source['bytes'])}。",
             f"内部构建清单 {amount(source['manifestBytes'])}，共 {report['components']} 个组件。", ""]
    if report["metrics"]:
        lines += ["| 检查项 | 已用 | 上限或参考值 | 占用 | 剩余 | 状态 |", "| --- | ---: | ---: | ---: | ---: | --- |"]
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
        lines.append("未提供 catalog.json，跳过发布目录和安装包检查。请用 --catalog 指定发布目录。")
    return "\n".join(lines)


def capacity_status(report, strict=False):
    levels = {row["level"] for row in report["metrics"]}
    if "exceeded" in levels:
        return 1
    return 2 if strict and levels - {"ok"} else 0


def tracked(root, *args):
    """按路径比较 Git 对象和权限，可跨仓库核对迁移前的提交。"""
    result = {}
    for line in git(root, *args).decode().split("\0"):
        if line:
            meta, name = line.split("\t", 1)
            mode, _, oid = meta.split()
            result[Path(name)] = (mode, oid)
    return result


def impact(root, base="HEAD", paths=()):
    """基准是主仓库提交。只比较它记录的源码与当前 src 工作区。"""
    commit = git(root, "rev-parse", "--verify", "--end-of-options", base + "^{commit}").decode().strip()
    source = root / "src"
    checkout(root)
    migrated = bool(git(root, "ls-tree", commit, "--", "src"))
    repo, revision = (source, pin(root, commit)) if migrated else (root, commit)
    if paths:
        changed = set()
        for value in paths:
            path = Path(value)
            if path.is_absolute() or ".." in path.parts:
                raise ValueError("请使用相对主仓库根目录的路径")
            if path.is_relative_to("src"):
                changed.add(path.relative_to("src"))
            elif path.is_relative_to("sources") or path in (Path("."), Path(MANIFEST)):
                changed.add(path)
    else:
        # 兼容拆仓前的提交，按相同的逻辑路径比较，避免把迁移本身算作升级。
        changed = set()
        if not migrated:
            scope = ("sources", MANIFEST, "tools/build.py", "tools/build_source_app.py", "tools/build_with_assets.py")
            old = tracked(root, "ls-tree", "-rz", commit, "--", *scope)
            new = tracked(source, "ls-tree", "-rz", "HEAD", "--", *scope)
            changed.update(p for p in old.keys() | new.keys() if old.get(p) != new.get(p))
        diff = git(source, "diff", "--name-only", "--no-renames", "-z", revision if migrated else "HEAD", "--")
        other = git(source, "ls-files", "--others", "--exclude-standard", "-z")
        changed.update(Path(p) for p in (diff + other).decode().split("\0") if p)
    current = components(read_json(source / MANIFEST), 1)
    previous = components(json.loads(git(repo, "show", f"{revision}:{MANIFEST}")), 1)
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
    cap = commands.add_parser("capacity", help="统计双仓库检出体积并检查 Releases 容量")
    cap.add_argument("--catalog", type=Path, help="已下载或刚生成的 catalog.json")
    cap.add_argument("--packages", type=Path, help="检查此目录中本次生成的 .tgz 的解压体积")
    cap.add_argument("--strict", action="store_true", help="达到预警线时返回 2")
    changes = commands.add_parser("impact", help="估算变动影响的组件，默认检查当前工作区")
    changes.add_argument("--base", default="HEAD", help="用于比较的主仓库提交")
    changes.add_argument("paths", nargs="*", help="只分析指定路径，例如 src/tools/build.py")
    storage = commands.add_parser("audit", help="列出大文件、重复文件和文件数最多的项目")
    storage.add_argument("--repo", choices=("src", "main"), default="src", help="默认检查源码仓库")
    storage.add_argument("--top", type=int, default=5, help="每组显示的条数")
    for command in (cap, changes, storage):
        command.add_argument("--json", action="store_true", help="输出 JSON，体积单位为字节")
    fmt = commands.add_parser("compact", help="预估缩短清单缩进后节省的字节")
    fmt.add_argument("--write", action="store_true", help="仅在体积减小时写入 mgu-repo.json")
    args = parser.parse_args()
    if args.command == "compact":
        saved = compact(SOURCE / MANIFEST, args.write)
        print(f"src/{MANIFEST} {'已' if args.write else '可'}减少 {saved} 字节")
        return 0
    status = 0
    if args.command == "capacity":
        if args.packages is not None and (not args.catalog or not args.packages.is_dir()):
            parser.error("--packages 需要有效的目录和 --catalog")
        if args.strict and not args.catalog:
            parser.error("--strict 需要 --catalog 指定本次检查的发布目录")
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
        report = audit(SOURCE if args.repo == "src" else ROOT, args.top)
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
