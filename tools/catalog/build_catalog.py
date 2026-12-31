"""Generate a verified incremental MGU release, without write access to GitHub."""
import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time
from urllib.parse import quote

from packages import (HERE, ROOT, check_contents, check_modules, digest, icon_path, inputs,
                      pack, read_json, source_build, unpack)
from workspace import SOURCE, SOURCE_REPO, MANIFEST, source_url, verify
from someip import adapt_package, capabilities
from release_notes import release_notes
from release_spec import BATCH_SNAPSHOTS, REPO, CATALOG_URL, check_plan, asset_url, valid_version

STORE = "b744890f90ada37226336b132d726242be85c177"
JS = {
    "sources.js": "19236096c8a5c2060c307bb432bc8ccfd0e400be0c05f733bfbeda5490031f7c",
    "catalog.js": "936ef9e6b8840239eac56e925357aa2890a555d0ec6c7dda1f52d2df6e3831fd",
    "tar.js": "70c9a5d94af24e6f830b35dd746cc08e7143dab03df3886ac6ff356b8c7fc1d5",
}


def fetch(url, path, initial=False):
    status = subprocess.check_output([
        "curl", "--silent", "--show-error", "--location", "--proto", "=https",
        "--retry", "4", "--connect-timeout", "15", "--max-time", "90",
        "--max-filesize", "4194304", "-o", str(path), "-w", "%{http_code}", url
    ]).decode()
    if initial and status == "404":
        return None
    if status != "200":
        raise RuntimeError(f"HTTP {status} reading {url}")
    return path.read_bytes()


def store_tools(tmp, local):
    for name, expected in JS.items():
        target = tmp / name
        if local:
            target.write_bytes((local / name).read_bytes())
        else:
            fetch(f"https://raw.githubusercontent.com/robertnisipeanu/mgu-store/{STORE}/native/mgu-updater/js/{name}", target)
        if digest(target.read_bytes()) != expected:
            raise ValueError(f"Wrong MGU Store helper digest: {name}")

    def run(op, path, ids=None):
        command = ["node", str(HERE / "store.js"), str(tmp), op, str(path)]
        subprocess.run(command, cwd=ROOT, check=True, input=json.dumps(ids).encode())
    return run


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT)


def index():
    objects = {}
    for line in git("-C", str(SOURCE), "ls-tree", "-rzt", "HEAD").decode().strip("\0").split("\0"):
        meta, path = line.split("\t", 1)
        if meta.split()[0] not in ("100644", "100755", "040000"):
            raise ValueError(f"Unexpected mode {path}")
        objects[path] = meta
    return objects


def fingerprint(entry, objects):
    # Directory tree IDs include all nested names, executable bits and content.
    values = [(p.as_posix(), objects[p.as_posix()]) for p in inputs(entry)]
    return digest(json.dumps([entry, values, STORE, 1], sort_keys=True).encode())


def compile_app(entry, row, dest, fixtures):
    attempts = 3 if entry["build"].get("network") else 1
    for i in range(attempts):
        try:
            package = source_build(entry, row, fixtures)
            dest.write_bytes(package)
            return
        except (RuntimeError, subprocess.TimeoutExpired):
            if i + 1 == attempts:
                raise
            time.sleep(5 * (i + 1))


def dependencies(entries, rows):
    versions = {c["id"]: c["version"] for c in read_json(ROOT / "runtime/catalog.json")["components"]}
    versions.update({k: v["version"] for k, v in rows.items()})
    for key, item in entries.items():
        available = versions.copy()
        if item.get("runtimeCatalog"):
            extra = read_json(ROOT / item["runtimeCatalog"])
            available.update({c["id"]: c["version"] for c in extra["components"]})
        for tool, ver in rows[key].get("requires", {}).items():
            if tool not in available or valid_version(available[tool]) < valid_version(ver):
                raise ValueError(f"{key} needs {tool} >= {ver}")


def reusable_icon(before, checksum, previous_commit):
    if not before or before.get("iconSha256") != checksum or not before.get("icon"):
        return False
    # 标签重新关联后，仅重新生成该批次指向独立源码仓库的图标地址。
    return not (before["icon"].startswith(f"https://raw.githubusercontent.com/{SOURCE_REPO}/")
                and any(tag.rsplit("-", 1)[-1] == previous_commit for tag in BATCH_SNAPSHOTS))


def generate(args, tmp):
    out = args.output.resolve()
    if out.is_relative_to(ROOT) or out.exists() and any(out.iterdir()):
        raise ValueError("Choose a fresh output directory outside the repository")
    out.mkdir(parents=True, exist_ok=True)
    commit = git("rev-parse", "HEAD").decode().strip()
    if os.environ.get("GITHUB_ACTIONS") and (args.previous or args.fixtures or args.store_js
                                           or commit != os.environ["GITHUB_SHA"]):
        raise RuntimeError("Production builds use the triggering commit and pinned inputs")
    revision = verify()
    print(f"已核对构建源码 {revision}", flush=True)
    previous = None
    if args.incremental:
        previous = fetch(CATALOG_URL, tmp / "previous.json", initial=True)
    elif args.previous:
        previous = args.previous.read_bytes()
    old = json.loads(previous) if previous else {"components": []}
    prior = {e["id"]: e for e in old["components"]}
    if previous and (not prior or len(prior) != len(old["components"])):
        raise ValueError("Invalid previous catalog")
    run = store_tools(tmp, args.store_js)
    previous_path = tmp / "previous.json" if args.incremental else args.previous
    if old.get("commit") == commit:
        run("check", previous_path.resolve())
        return False
    run("list", tmp / "metadata.json")
    rows = {row["id"]: row for row in read_json(tmp / "metadata.json")}
    sources = read_json(SOURCE / MANIFEST)["components"]
    entries = {e["id"]: e for e in sources}
    if entries.keys() != rows.keys() or len(entries) != len(sources):
        raise ValueError("Source and updater disagree on the component IDs")
    if prior.keys() - rows.keys():
        raise ValueError(f"Unexpected removal of IDs: {sorted(prior.keys() - rows.keys())}")
    dependencies(entries, rows)
    print(f"ID7 SOME/IP profile: {len(capabilities())} capabilities", flush=True)
    objects = index()
    pack_ids, changed, errors = [], [], []
    with ThreadPoolExecutor(max_workers=args.jobs) as pool:
        pending = {}
        for ident, row in rows.items():
            entry = entries[ident]
            before = prior.get(ident)
            version = row["version"]
            if before and (before["kind"] != row["kind"] or valid_version(version) < valid_version(before["version"])):
                raise ValueError(f"Unexpected kind change or downgrade: {ident}")
            row["sourceSha256"] = fingerprint(entry, objects)
            icon = icon_path(entry, row)
            if icon:
                row["iconSha256"] = digest((ROOT / icon).read_bytes())
                if reusable_icon(before, row["iconSha256"], old.get("commit", "")):
                    row["icon"] = before["icon"]
                elif (ROOT / icon).is_relative_to(SOURCE):
                    row["icon"] = source_url(revision, (ROOT / icon).relative_to(SOURCE).as_posix(), raw=True)
                else:
                    row["icon"] = f"https://raw.githubusercontent.com/{REPO}/{commit}/{quote(icon.as_posix())}"
            if before and before["version"] == version and before.get("sourceSha256") == row["sourceSha256"]:
                row["artifact"] = before["artifact"]
                continue
            changed.append(ident)
            filename = f"{ident}@{version}.tgz"
            if isinstance(entry.get("build"), dict):
                job = pool.submit(compile_app, entry, row, out / filename, args.fixtures)
                pending[job] = ident
            else:
                pack_ids.append(ident)
        print(f"{len(rows)} components, building {len(changed)}, reusing {len(rows)-len(changed)}", flush=True)
        if pack_ids:
            run("pack", out, pack_ids)
        for n, job in enumerate(as_completed(pending), 1):
            try:
                job.result()
            except Exception as error:
                print(f"::error::{pending[job]} {error}", flush=True)
                errors.append(pending[job])
            if n % 25 == 0:
                print(f"Built {n} of {len(pending)} scripted packages", flush=True)
    if errors:
        raise RuntimeError(f"Not publishing an incomplete catalog: {errors}")
    checked, adjusted = 0, []
    for ident in changed:
        row = rows[ident]
        filename = f"{ident}@{row['version']}.tgz"
        target = out / filename
        data = target.read_bytes()
        files = unpack(data)
        check_contents(files, row)
        if row["kind"] == "app":
            check_modules(files, ident)
        if row["kind"] == "app" and row.get("mguHmi") != ["ID8"]:
            checked += 1
            missing = adapt_package(files, row, SOURCE / entries[ident]["path"])
            if missing:
                print(f"ID7 SOME/IP {ident} omitted: {json.dumps(sorted(missing))}", flush=True)
                adjusted.append(ident)
                data = pack(files)
                target.write_bytes(data)
        before = prior.get(ident)
        if before and before["version"] == row["version"]:
            if digest(data) != before["artifact"]["sha256"]:
                raise ValueError(f"{ident} changed without a version bump. Raise its version before publication.")
            row["artifact"] = before["artifact"]
            target.unlink()  # Only the duplicate freshly built in the temporary output.
        else:
            row["artifact"] = dict(name=filename, size=len(data), sha256=digest(data),
                                   url=asset_url(commit, filename))
    if prior == rows:
        run("check", previous_path.resolve())
        return False
    doc = {"schema": 2, "commit": commit, "components": list(rows.values())}
    raw = json.dumps(doc, ensure_ascii=False, separators=(",", ":")).encode() + b"\n"
    (out / "catalog.json").write_bytes(raw)
    (out / "base.sha256").write_text(digest(previous) if previous else "initial")
    check_plan(out, commit, old)
    report = f"ID7 SOME/IP 预检通过，共检查 {checked} 个应用包，自动适配 {len(adjusted)} 个。"
    if adjusted:
        report += " 涉及 " + "、".join(f"`{key}`" for key in adjusted) + "。"
    print(report, flush=True)
    # 在无写权限的构建阶段检查更新说明。发布时按实际在线目录重新生成。
    notes = release_notes(old, doc)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as summary:
            print(notes, file=summary)
            print("\n" + report, file=summary)
    run("check", out / "catalog.json")
    print(f"{len(raw)} catalog bytes, {len(list(out.glob('*.tgz')))} new packages")
    return True


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--incremental", action="store_true")
    group.add_argument("--previous", type=Path)
    parser.add_argument("--store-js", type=Path)
    parser.add_argument("--fixtures", type=lambda s: Path(s).resolve())
    parser.add_argument("--jobs", type=int, default=4)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="mgu-release-") as folder:
        changed = generate(args, Path(folder).resolve())
    if os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a") as output:
            print(f"changed={str(changed).lower()}", file=output)
    if not changed:
        print("No catalog changes")


if __name__ == "__main__":
    main()
