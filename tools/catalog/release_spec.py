"""Validate the unprivileged build output before any release write."""
from datetime import datetime, timezone
from functools import cache
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
from subprocess import check_output
import tarfile

from someip import verify_package

REPO = "zhanyce/mgu-apps-zh"
BASE = f"https://github.com/{REPO}/releases/download"
CATALOG_URL = f"{BASE}/catalog/catalog.json"
HEX = re.compile(r"[0-9a-f]{64}")

# 已发布附件按原标签下载，构建网站时使用对应的源码快照。
BATCH_SNAPSHOTS = {
    "packages-v20261230232619-ba0131803277ad0117801525f6fddeebd51242a9":
        "8dc9af320cc5bf1074ff28183ef8389aa079bc42",
}


@cache
def batch_tag(commit):
    # 构建和发布分别运行，使用同一提交的固定时间，跨日重试也能定位原附件。
    if not re.fullmatch("[a-f0-9]{40}", commit):
        raise ValueError("Invalid commit")
    stamp = check_output(["git", "show", "-s", "--no-show-signature", "--format=%ct", commit],
                         cwd=Path(__file__).resolve().parent)
    when = datetime.fromtimestamp(int(stamp), timezone.utc)
    return f"packages-v{when:%Y%m%d%H%M%S}-{commit}"


def asset_url(commit, name):
    return f"{BASE}/{batch_tag(commit)}/{name}"


def valid_version(version):
    if not re.fullmatch(r"(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)", version):
        raise ValueError(f"Invalid version {version}")
    return tuple(map(int, version.split(".")))


def verify_file(path, row):
    asset = row["artifact"]
    if path.is_symlink() or not path.is_file() or path.stat().st_size != asset["size"]:
        raise ValueError(f"Invalid file {path}")
    if hashlib.sha256(path.read_bytes()).hexdigest() != asset["sha256"]:
        raise ValueError(f"Checksum mismatch for {path.name}")
    names, total = set(), 0
    with tarfile.open(path, mode="r:gz") as archive:
        for member in archive:
            rel = PurePosixPath(member.name)
            total += member.size
            if (total > 200 << 20 or rel.is_absolute() or not member.isfile() or
                    {"..", ".git", "oap-sdk"} & set(rel.parts) or "\\" in member.name or
                    str(rel) != member.name or member.name in names):
                raise ValueError(f"Invalid member of {path.name}: {member.name}")
            names.add(member.name)
        if row["kind"] == "tool":
            manifest, key = "component.json", "id"
        elif row.get("build") == "unit":
            manifest, key = "mgu-app.json", "id"
        else:
            manifest, key = ("package/package.json" if "package/package.json" in names else "package.json"), "name"
        pkg = json.load(archive.extractfile(manifest))
        if (pkg[key], pkg["version"]) != (row["id"], row["version"]):
            raise ValueError(f"Package identity mismatch for {path.name}")
        if row["kind"] == "app" and row.get("mguHmi") != ["ID8"]:
            verify_package(archive, names, row)
            # Some Kit versions load wheel during runInner, even without a wheel menu.
            for runtime in (n for n in names if n.endswith("javascript/kit/mgu.js")):
                kit = runtime.rsplit("/", 1)[0]
                code = archive.extractfile(runtime).read()
                if re.search(rb"""\brequire\s*\(\s*['"]\./wheel(?:\.js)?['"]\s*\)""", code):
                    wheel = kit + "/wheel.js"
                    if wheel not in names or not archive.extractfile(wheel).read().strip():
                        raise ValueError(f"{row['id']}: {runtime} requires missing {wheel}")


def check_plan(out, commit, old):
    raw = (out / "catalog.json").read_bytes()
    doc = json.loads(raw)
    if (len(raw) > 4 << 20 or doc["schema"] != 2 or not doc["components"]
            or doc["commit"] != commit or not re.fullmatch("[a-f0-9]{40}", commit)):
        raise ValueError("Unexpected catalog or commit")
    previous = {r["id"]: r for r in old["components"]}
    expected = {"catalog.json", "base.sha256"}
    seen = set()
    uploads = []
    for row in doc["components"]:
        ident, kind, ver, a = row["id"], row["kind"], row["version"], row["artifact"]
        name = f"{ident}@{ver}.tgz"
        if (ident in seen or not re.fullmatch("[a-z0-9][a-z0-9_-]{0,63}", ident)
                or kind not in ("app", "tool") or a["name"] != name or not HEX.fullmatch(a["sha256"])
                or a["size"] <= 0 or not HEX.fullmatch(row["sourceSha256"])):
            raise ValueError(f"Invalid entry {ident}")
        seen.add(ident)
        prior = previous.get(ident)
        version = valid_version(ver)
        if prior:
            if prior["kind"] != kind or version < valid_version(prior["version"]):
                raise ValueError(f"Refusing to downgrade or replace {ident}")
            if prior["version"] == ver:
                if a != prior["artifact"]:
                    raise ValueError(f"Attempted overwrite of {name}")
                continue
        if a["url"] != asset_url(commit, name):
            raise ValueError(f"Wrong asset origin {name}")
        expected.add(name)
        verify_file(out / name, row)
        uploads.append(row)
    if previous.keys() - seen or expected != {f.name for f in out.iterdir()}:
        raise ValueError("Missing component or unexpected output")
    return uploads
