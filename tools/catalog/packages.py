"""Build in disposable directories, without credentials or a donor SDK."""
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import shutil
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(ROOT / "tools"))
from build import pack, unpack, read_json
from workspace import SOURCE

# Some upstream builders insist on copying these two files. Neither placeholder
# is distributable. The deploy tool on the head unit provides the actual SDK.
MARK = b"MGU_CATALOG_COPY_ONLY_NO_SDK"
EMPTY_SDK = {"index.js": b"// " + MARK + b"\n",
             "package.json": b'{"name":"oap-sdk","description":"' + MARK + b'"}\n'}


def relative(name):
    path = PurePosixPath(name)
    if not path.parts or path.is_absolute() or ".." in path.parts or "\\" in name or name != str(path):
        raise ValueError(f"Invalid relative path {name!r}")
    return Path(name)


def inputs(entry):
    build = entry.get("build")
    paths = [entry["path"]]
    if isinstance(build, dict):
        if not build.get("shared"):
            raise ValueError(f"Missing build.shared for {entry['id']}")
        paths += [build.get("python") or build["node"], *build["shared"]]
    return [relative(p) for p in dict.fromkeys(paths)]


def digest(data):
    return hashlib.sha256(data).hexdigest()


def check_contents(files, row):
    ident, version = row["id"], row["version"]
    for name, (data, mode) in files.items():
        p = relative(name)
        if "oap-sdk" in p.parts or ".git" in p.parts or MARK in data:
            raise ValueError(f"Private or placeholder file in {ident}: {name}")
    if sum(len(data) for data, mode in files.values()) > 200 << 20:
        raise ValueError(f"{ident}: expanded package too large")
    if row["kind"] == "tool":
        manifest = json.loads(files["component.json"][0])
        if manifest.get("kind") != "tool":
            raise ValueError(f"{ident}: invalid tool")
        for item in manifest.get("files", []):
            content, mode = files["files/" + item["path"]]
            if digest(content) != item["sha256"] or int(item["mode"], 8) != mode:
                raise ValueError(f"{ident}: tool input changed")
        name = manifest["id"]
    elif row.get("build") == "unit":
        manifest = json.loads(files["mgu-app.json"][0])
        name = manifest["id"]
    else:
        if "mgu-app.json" in files or "component.json" in files:
            raise ValueError(f"{ident}: conflicting package format")
        prefix = "package/" if "package/package.json" in files else ""
        manifest = json.loads(files[prefix + "package.json"][0])
        name = manifest["name"]
        app = json.loads(files[prefix + "rhmiData/application.json"][0])["application"]
        if (app["name"], app["version"]) != (ident, version):
            raise ValueError(f"{ident}: RHMI identity mismatch")
    if (name, manifest["version"]) != (ident, version):
        raise ValueError(f"{ident}: identity mismatch")


def check_modules(files, ident):
    """Follow local imports from the actual entry point after SDK removal."""
    modules = None
    on_demand = []
    if "mgu-app.json" in files:
        # oap_link exposes unit modules by basename, entry first.
        manifest = json.loads(files["mgu-app.json"][0])
        paths = manifest["modules"]
        modules = [PurePosixPath(path).name for path in paths]
        if not modules or len(set(modules)) != len(modules):
            raise ValueError(f"{ident}: missing or ambiguous unit modules")
        for path in manifest.get("onDemand", []):
            if path not in paths[1:]:
                raise ValueError(f"{ident}: invalid onDemand module {path}")
            on_demand.append(PurePosixPath(path).name)
        sources = {name: files[path][0].decode("utf-8-sig") for name, path in zip(modules, paths)}
        main = modules[0]
    else:
        prefix = "package/" if "package/package.json" in files else ""
        main = json.loads(files[prefix + "package.json"][0]).get("main")
        sources = {name[len(prefix):]: data.decode("utf-8-sig") if name.endswith((".js", ".json", ".cjs")) else None
                   for name, (data, _) in files.items() if name.startswith(prefix)}
    result = subprocess.run(["node", str(HERE / "check_modules.js")],
                            input=json.dumps(dict(main=main, modules=modules, files=sources,
                                                  onDemand=on_demand), ensure_ascii=False).encode(),
                            stderr=subprocess.PIPE, timeout=60)
    if result.returncode:
        raise ValueError(f"{ident}: {result.stderr.decode(errors='replace')[:500]}")


def source_build(entry, row, fixtures=None):
    script = entry["build"]
    kind = "python" if "python" in script else "node"
    values = dict(id=row["id"], version=row["version"], dir=entry["path"])
    with tempfile.TemporaryDirectory(prefix="mgu-source-") as tmp:
        root = Path(tmp).resolve()
        output = root / "out"
        output.mkdir()
        stage = root / "repo"
        for rel in inputs(entry):
            src, dest = SOURCE / rel, stage / rel
            if src.is_dir():
                shutil.copytree(src, dest, dirs_exist_ok=True, ignore=shutil.ignore_patterns(
                    ".DS_Store", "__pycache__", ".git", "node_modules", "oap-sdk"))
            else:
                dest.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(src, dest)
        if script.get("sdk"):
            sdk = stage / relative(script["sdk"])
            sdk.mkdir(parents=True)
            for name, data in EMPTY_SDK.items():
                (sdk / name).write_bytes(data)
        env = dict(PATH=os.environ["PATH"], HOME=tmp, TMPDIR=tmp, MGU_OUT=str(output),
                   LANG="C.UTF-8", PYTHONDONTWRITEBYTECODE="1", PYTHONHASHSEED="0")
        if script.get("network"):
            for key in ("http_proxy", "https_proxy", "HTTP_PROXY", "HTTPS_PROXY", "SSL_CERT_FILE"):
                if os.environ.get(key):
                    env[key] = os.environ[key]
            if fixtures and row["id"] == "mgu_browser":
                env["MGU_KIT_ARCHIVE"] = str(fixtures / "browser-kit.tar.gz")
            if fixtures and row["id"] == "doom":
                # The upstream build verifies its digest before use.
                shutil.copyfile(fixtures / "freedoom1.wad", stage / entry["path"] / "freedoom1.wad")
        cmd = [sys.executable if kind == "python" else "node", str(relative(script[kind]))]
        cmd += [arg.format(**values) for arg in script["args"]]
        result = subprocess.run(cmd, cwd=stage, env=env, stdout=subprocess.PIPE,
                                stderr=subprocess.STDOUT, timeout=600)
        if result.returncode:
            raise RuntimeError(f"{row['id']} build failed\n" + result.stdout.decode(errors="replace")[-1300:])
        name = f"{row['id']}@{row['version']}.tgz"
        tgz = stage / relative(script["output"].format(**values)) if "output" in script else output / name
        if tgz.name != name or not tgz.is_file() or not tgz.resolve().is_relative_to(root):
            raise ValueError("Unexpected output " + str(tgz))
        files = unpack(tgz.read_bytes())
        for path in list(files):
            if "oap-sdk" not in PurePosixPath(path).parts:
                continue
            leaf = PurePosixPath(path).name
            if (path not in ("node_modules/oap-sdk/" + leaf, "package/node_modules/oap-sdk/" + leaf)
                    or files[path][0] != EMPTY_SDK.get(leaf)):
                raise ValueError(f"{row['id']} contains unexpected SDK material: {path}")
            del files[path]
        check_contents(files, row)
        return pack(files)


def icon_path(entry, row):
    if row["kind"] != "app":
        return None
    folder = relative(entry["path"])
    candidates = [folder / relative(entry.get("icon", "icon.png"))]
    if row.get("build") == "unit":
        rhmi = folder / relative(read_json(SOURCE / folder / "mgu-app.json")["tree"]) / "rhmiData"
        app = read_json(SOURCE / rhmi / "application.json")["application"]
        points = app.get("entryPoints") or [{}]
        if points[0].get("icon"):
            icon = relative(points[0]["icon"])
            for group in app.get("variantGroups", []):
                if group.get("resourcesPath"):
                    candidates.append(rhmi / relative(group["resourcesPath"].removeprefix("./").rstrip("/")) / icon)
            candidates.append(rhmi / "resources" / icon)
    candidates = [SOURCE.relative_to(ROOT) / name for name in candidates]
    candidates.append(Path("icons") / (row["id"] + ".png"))
    for file in candidates:
        path = ROOT / file
        if path.is_file() and path.stat().st_size <= 128 << 10 and path.read_bytes().startswith(b"\x89PNG\r\n\x1a\n"):
            return file
    return None
