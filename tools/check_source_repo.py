"""检查 MGU Store 源码源及所需的运行组件。"""

import hashlib
import json
import subprocess
from functools import lru_cache
from pathlib import PurePosixPath
from urllib.parse import urlsplit

from build import ROOT, VERSION, read_json, require_build_url, validate
from build_source_app import BUNDLE, bundle_files, shared_kit_dirs, validate_templates
from catalog.packages import inputs

TREE_LIMIT = 4 << 20
MANIFEST_LIMIT = 1 << 20
FILE_LIMIT = 400


def repository_sizes(root):
    """纳入尚未提交的新文件，排除已删除的文件和 Git 忽略的本地产物。"""
    if (root / ".git").exists():
        names = subprocess.check_output(
            ["git", "ls-files", "--cached", "--others", "--exclude-standard", "-z"], cwd=root)
        files = (root / p for p in names.decode("utf-8").split("\0") if p)
    else:
        ignored = {".cache", "__pycache__", ".DS_Store", "node_modules", ".codegraph"}
        files = (p for p in root.rglob("*") if not ignored.intersection(p.relative_to(root).parts))
    return {p.relative_to(root): p.stat().st_size for p in files if p.is_file()}


def github_tree_bytes(root, sizes=None):
    """按 GitHub recursive=1 的缩进格式估算解压后的响应，目录也占条目。"""
    sha = "0" * 40
    api = "https://api.github.com/repos/zhanyce/mgu-apps-zh/git/"
    doc = dict(sha=sha, url=api + "trees/" + sha, tree=[], truncated=False)
    entries = repository_sizes(root) if sizes is None else sizes.copy()
    for rel in list(entries):
        for directory in rel.parents:
            if directory.parts:
                entries[directory] = None
    for path, size in entries.items():
        kind = "tree" if size is None else "blob"
        row = dict(path=path.as_posix(), mode="040000" if kind == "tree" else "100644",
                   type=kind, sha=sha, url=api + kind + "s/" + sha)
        if size is not None:
            row["size"] = size
        doc["tree"].append(row)
    return len(json.dumps(doc, indent=2, ensure_ascii=False).encode("utf-8")) + 1


def check_bundles(components):
    # 保持每个组件的下载边界，一个归档不能夹带别的组件的文件。
    readers = {}
    for entry in components:
        for name in inputs(entry):
            readers.setdefault(ROOT / name, set()).add(entry["id"])
    supported = {e["id"] for e in components if isinstance(e.get("build"), dict)
                 and e["build"].get("python") == "tools/build_source_app.py"}

    def consumers(file):
        return set().union(*(readers.get(p, ()) for p in (file, *file.parents)))

    expanded = set()
    directories = set()
    for archive in (ROOT / "sources/projects").rglob(BUNDLE):
        apps = consumers(archive)
        if not apps <= supported:
            raise ValueError(f"组件不支持展开源码归档 {archive}")
        for name in bundle_files(archive):
            target = archive.parent / name
            if (target.exists() or target in expanded or target in directories
                    or any(p in expanded or p.is_file() for p in target.parents)):
                raise ValueError(f"源码归档路径冲突 {target}")
            if target.match("diagnostic-full.*.json"):
                raise ValueError(f"诊断词库应保留在共享目录 {target}")
            if consumers(target) != apps:
                raise ValueError(f"归档改变了按应用下载的文件范围 {target}")
            expanded.add(target)
            directories.update(target.parents)
    return expanded


def repo_path(name, root=ROOT):
    path = PurePosixPath(name)
    if path.is_absolute() or path.as_posix() != name or ".." in path.parts or "\\" in name:
        raise ValueError(f"无效的源码路径 {name}")
    resolved = root / path
    if not resolved.exists():
        raise FileNotFoundError(resolved)
    return resolved


@lru_cache(maxsize=None)
def source_files(path):
    if path.is_file():
        return (path,)
    return tuple(f for f in path.rglob("*") if f.is_file() and "__pycache__" not in f.parts
                 and f.name != ".DS_Store" and not f.name.startswith("._"))


def download_count(entry, root=ROOT):
    paths = [repo_path(p.as_posix(), root) for p in inputs(entry)]
    return len({file for path in paths for file in source_files(path)})


def check_shared_kit(spec, build, expanded):
    folders = list(shared_kit_dirs(spec))
    declared = [name for name in build["shared"] if name.startswith("sources/shared/")]
    if declared != [folder.as_posix() for folder in folders]:
        raise ValueError(f"{spec['id']} 的共享目录与商店下载清单不一致")
    kit = ROOT / spec["kit"] / spec.get("kitDirectory", "kit")
    seen = set()
    for folder in folders:
        for file in source_files(ROOT / folder):
            rel = file.relative_to(ROOT / folder)
            if rel in seen or (kit / rel).exists() or (kit / rel) in expanded:
                raise ValueError(f"{spec['id']} 的共享文件会覆盖 {rel}")
            seen.add(rel)
    if spec["id"] in ("dtc_scanner", "dimon_dtc_scanner"):
        if PurePosixPath("localization/diagnostic-full.zh-CN.json") not in seen:
            raise ValueError(f"{spec['id']} 缺少共享的简体中文诊断词库")


def shared_kit_key(folder):
    digest = hashlib.sha256()
    files = source_files(folder)
    for file in sorted(files, key=lambda p: p.relative_to(folder).as_posix()):
        sha = hashlib.sha256(file.read_bytes()).hexdigest()
        executable = int(bool(file.stat().st_mode & 0o111))
        digest.update(f"{sha} {executable} {file.relative_to(folder).as_posix()}\n".encode())
    return digest.hexdigest()[:20] if files else None


def check_shared_sources(components):
    used = {path for e in components if isinstance(e.get("build"), dict)
            for path in e["build"]["shared"] if path.startswith("sources/shared/")}
    for folder in (ROOT / "sources/shared").iterdir():
        if folder.name == ".DS_Store":
            continue
        if not folder.is_dir() or folder.relative_to(ROOT).as_posix() not in used:
            raise ValueError(f"未使用的共享目录 {folder}")
        if shared_kit_key(folder) != folder.name:
            raise ValueError(f"共享目录内容已变化，请为新版本生成独立目录 {folder}")


def check_app(entry, folder, expanded):
    app_id = entry["id"]
    build = entry["build"]
    if build == "unit":
        spec = read_json(folder / "mgu-app.json")
        tree = repo_path(spec["tree"], folder)
        package = read_json(tree / "package.json")
        rhmi = read_json(tree / "rhmiData/application.json")["application"]
        if (app_id, spec["version"]) != (package["name"], package["version"]):
            raise ValueError(f"{app_id} 的 mgu-app.json 与 package.json 不符")
        if (app_id, spec["version"]) != (rhmi["name"], rhmi["version"]):
            raise ValueError(f"{app_id} 的 mgu-app.json 与车机清单不符")
        for path in spec["modules"]:
            if repo_path(path, folder).suffix != ".js":
                raise ValueError(f"{app_id} 的模块需要 JavaScript 文件")
        return spec
    if not build.get("shared") or not repo_path(build["python"]).is_file():
        raise ValueError(f"{app_id} 的构建脚本缺失")
    count = download_count(entry)
    if count > FILE_LIMIT:
        raise ValueError(f"{app_id} 需下载 {count} 个文件，超过 MGU Store 按路径下载的 {FILE_LIMIT} 个文件上限")
    spec = read_json(repo_path(entry["manifest"], folder))
    if entry["manifest"] == "app.json":
        output = build["output"].format(id=app_id, version=spec["version"], dir=entry["path"])
        output_path = PurePosixPath(output)
        if "{id}" not in build["args"] or output_path.name != f"{app_id}@{spec['version']}.tgz":
            raise ValueError(f"{app_id} 的构建输出与应用版本不符")
        repo_path(output_path.parent.parent.as_posix())
        if "sdk" in build:
            sdk = PurePosixPath(build["sdk"])
            if sdk.name != "oap-sdk" or (repo_path(sdk.parent.as_posix()) / sdk.name).exists():
                raise ValueError(f"{app_id} 的车机 SDK 路径无效")
        return spec
    if build["args"] != ["{dir}", "{id}", "{version}"]:
        raise ValueError(f"{app_id} 的构建参数无效")
    if build["sdk"] != spec["kit"] + "/oap-sdk" or (ROOT / build["sdk"]).exists():
        raise ValueError(f"{app_id} 的车机 SDK 路径无效")
    if spec["upstreamVersion"] != read_json(folder / "app.json")["version"]:
        raise ValueError(f"{app_id} 的原项目版本与构建配置不符")
    check_shared_kit(spec, build, expanded)
    validate_templates(spec.get("displayTemplates", {}))
    if "browserBuilder" in spec:
        repo_path(spec["browserBuilder"])
    else:
        repo_path(spec["kit"] + "/" + spec.get("buildScript", "kit/tools/build.py"))
    if "widgetBuilder" in spec:
        repo_path(spec["widgetBuilder"])
    return spec


def runtime_catalog(path):
    runtime = read_json(repo_path(path))
    if runtime["schema"] != 2:
        raise ValueError(f"{path} 的软件源格式版本不符")
    archives = runtime["components"]
    if any(e["kind"] != "tool" or urlsplit(e["artifact"]["url"]).scheme != "https" for e in archives):
        raise ValueError("运行组件源需要使用 HTTPS 的 tool 条目")
    if len({e["id"] for e in archives}) != len(archives):
        raise ValueError(f"{path} 包含重复的运行组件")
    return {e["id"]: e for e in archives}


def main():
    tree_size = github_tree_bytes(ROOT)
    if tree_size > TREE_LIMIT:
        raise ValueError(f"GitHub 递归文件清单约 {tree_size} 字节，超过 MGU Store 的 4 MiB 上限")
    print(f"GitHub 递归文件清单预计 {tree_size} 字节，上限 {TREE_LIMIT} 字节")
    if (ROOT / "mgu-repo.json").stat().st_size > MANIFEST_LIMIT:
        raise ValueError("mgu-repo.json 超过 MGU Store 的 1 MiB 上限")
    doc = read_json(ROOT / "mgu-repo.json")
    if doc["schema"] != 1:
        raise ValueError("源码源格式版本不符")
    expanded = check_bundles(doc["components"])
    runtime = runtime_catalog("runtime/catalog.json")
    validate(list(runtime.values()))
    versions = {app_id: entry["version"] for app_id, entry in runtime.items()}
    source_apps = set()
    for entry in doc["components"]:
        app_id = entry["id"]
        folder = repo_path(entry["path"])
        if entry["kind"] == "app":
            spec = check_app(entry, folder, expanded)
            source_apps.add(app_id)
        elif entry["kind"] == "tool":
            spec = read_json(folder / "component.json")
            for group in ("files", "units", "dropins"):
                for row in spec.get(group, []):
                    repo_path(row.get("from") or row.get("path") or row["name"], folder)
        else:
            raise ValueError(f"{app_id} 的组件类型无效")
        if app_id in versions or spec["id"] != app_id or not VERSION.fullmatch(spec["version"]):
            raise ValueError(f"{app_id} 的源码清单标识或版本无效")
        versions[app_id] = spec["version"]
        for src in [folder, *folder.parents]:
            if (src / "SOURCE.json").is_file():
                pin = read_json(src / "SOURCE.json")
                require_build_url("https://github.com/" + pin["repo"])
                break
        else:
            raise ValueError(f"{app_id} 缺少原项目提交记录")
        entry["requires"] = {**spec.get("requires", {}), **entry.get("requires", {})}
    runtime_overrides = {}
    for entry in doc["components"]:
        available = versions
        path = entry.get("runtimeCatalog")
        if path:
            if path not in runtime_overrides:
                overrides = runtime_catalog(path)
                validate(list({**runtime, **overrides}.values()))
                runtime_overrides[path] = {key: tool["version"] for key, tool in overrides.items()}
            available = {**versions, **runtime_overrides[path]}
        for dep, needed in entry["requires"].items():
            if dep not in available or version_tuple(available[dep]) < version_tuple(needed):
                raise ValueError(f"{entry['id']} 需要 {dep} >= {needed}")
    app_data = read_json(ROOT / "data/apps.json")
    apps = {app["id"] for app in app_data}
    if len(apps) != len(app_data) or source_apps != apps:
        raise ValueError("源码源与登记的应用范围不符")
    for app in app_data:
        if app["version"] != versions[app["id"]]:
            raise ValueError(f"{app['id']} 的登记版本与应用清单不一致")
        require_build_url(app["source"])
    catalogs = []
    for file in (ROOT / "sources").rglob("*"):
        parts = file.relative_to(ROOT).parts
        if file.name.startswith("diagnostic-full.") and file.suffix == ".json":
            catalogs.append(file)
        if (file.is_symlink() or {"oap-sdk", "node_modules", ".font-cache"} & set(parts)
                or file.suffix in (".tgz", ".mgu") or file.match("diagnostic-*.ru.json")):
            raise ValueError(f"源码目录包含不应发布的文件 {file.relative_to(ROOT)}")
    if (len(catalogs) != 1 or catalogs[0].name != "diagnostic-full.zh-CN.json"
            or ROOT / "sources/shared" not in catalogs[0].parents):
        raise ValueError("源码源应只保留一份共享的简体中文诊断词库")
    check_shared_sources(doc["components"])
    print(f"{len(source_apps)} 款源码应用，{len(versions) - len(source_apps)} 个运行组件")


def version_tuple(text):
    if not VERSION.fullmatch(text):
        raise ValueError(f"版本号无效 {text}")
    return tuple(map(int, text.split(".")))


if __name__ == "__main__":
    main()
