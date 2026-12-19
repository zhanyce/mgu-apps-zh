"""Fit ID7 release manifests to known capabilities. Never infer new permissions."""
from functools import lru_cache
import hashlib
import json
from pathlib import Path, PurePosixPath
import re

HERE = Path(__file__).resolve().parent
PROFILE = HERE / "id7.profile"
ACCESS = {"r": 1, "w": 2, "s": 4}


def load_profile(path):
    header, body = path.read_bytes().split(b"\n", 1)
    expected = b"id7-v1 " + hashlib.sha256(body).hexdigest().encode()
    if header != expected or not body:
        raise ValueError("Invalid ID7 profile checksum or schema")
    caps = {}
    for row in body.decode("ascii").splitlines():
        if not re.fullmatch("[0-9a-f]{32}[0-7]", row) or row[:-1] in caps:
            raise ValueError("Invalid ID7 profile entry")
        caps[row[:-1]] = int(row[-1])
    return caps


@lru_cache(maxsize=1)
def capabilities():
    return load_profile(PROFILE)


def lookup(*parts):
    raw = json.dumps(parts, ensure_ascii=False, separators=(",", ":")).encode()
    return capabilities().get(hashlib.sha256(raw).hexdigest()[:32])


def relative(value):
    if not isinstance(value, str) or "\\" in value:
        raise ValueError("Invalid SOME/IP path")
    path = PurePosixPath(value)
    if not path.parts or path.is_absolute() or ".." in path.parts:
        raise ValueError(f"Invalid SOME/IP path {value!r}")
    return str(path)


def package_manifest(row, names, read):
    """Resolve the actual package root and oapAppSettings.someipManifest like oap_link."""
    if row.get("build") == "unit":
        root = relative(read("mgu-app.json")["tree"]) + "/"
    else:
        root = "package/" if "package/package.json" in names else ""
    settings = read(root + "package.json").get("oapAppSettings") or {}
    name = root + relative(settings.get("someipManifest", "manifest.json"))
    if name not in names:
        raise ValueError(f"{row['id']}: missing SOME/IP manifest {name}")
    doc = read(name)
    if not isinstance(doc, dict):
        raise ValueError(f"{row['id']}: invalid SOME/IP manifest")
    return root, name, doc


def fit(doc, ident, signals=None, reviewed=None):
    """Modify only explicitly optional requests. No policy arguments means strict validation."""
    missing = {}

    def fail(iface, detail):
        raise ValueError(f"{ident}: ID7 SOME/IP {iface}: {detail}")

    def trim(iface, cfg, optional, exceptions, gone, service):
        if cfg == "*":
            return True
        if not isinstance(cfg, dict):
            fail(iface, "invalid manifest entry")
        wants_members = any(cfg.get(k) for k in ("methods", "broadcasts", "attributes"))
        for key, kind in (("instances", "instances"), ("methods", "methods"), ("broadcasts", "events")):
            if key not in cfg or cfg[key] == "*" or (service and key != "instances"):
                continue
            names = cfg[key] if isinstance(cfg[key], list) else [cfg[key]]
            keep = []
            for name in names:
                if not isinstance(name, str) or not name:
                    fail(iface, f"invalid {key}")
                if ((key == "instances" and "${userId}" in name)
                        or lookup(kind, iface, name) is not None):
                    keep.append(name)
                elif optional or name in exceptions.get(key, []):
                    gone.append(f"{key} {name}")
                else:
                    fail(iface, f"required {key} {name} unavailable")
            if keep == names:
                continue
            if keep:
                cfg[key] = keep
            elif key == "instances":
                # Removing the instances property would broaden the request.
                return False
            else:
                del cfg[key]
        if service:
            return True
        attrs = cfg.get("attributes", {})
        if attrs != "*":
            if not isinstance(attrs, dict):
                fail(iface, "invalid attributes")
            for name, mode in list(attrs.items()):
                if not isinstance(mode, str) or not re.fullmatch(r"\*|[rsw]+", mode):
                    fail(iface, f"invalid access for {name}")
                mask = lookup("fields", iface, name)
                left = "" if mask is None else ("*" if mode == "*" else "".join(
                    ch for ch in mode if mask & ACCESS[ch]))
                if left == mode:
                    continue
                lost = "".join(ch for ch in mode if ch not in left)
                allow = exceptions.get("attributes", {}).get(name)
                if not optional and allow != [mode, left]:
                    fail(iface, f"required field {name} ({lost}) unavailable")
                gone.append(name if mask is None else f"{name} ({lost})")
                if left:
                    attrs[name] = left
                else:
                    del attrs[name]
                    if not attrs:
                        del cfg["attributes"]
        return not wants_members or any(cfg.get(k) for k in ("methods", "broadcasts", "attributes"))

    for section in ("services", "proxies"):
        table = doc.get(section, {})
        if not isinstance(table, dict):
            fail(section, "expected an object")
        service = section == "services"
        for iface, cfg in list(table.items()):
            spec = (signals or {}).get(iface)
            reason = spec.get("_optional") if not service and isinstance(spec, dict) else None
            exceptions = {} if service else (reviewed or {}).get(iface, {})
            if not lookup("interface", iface):
                if not reason:
                    fail(iface, "required interface or instance map unavailable")
                del table[iface]
                missing[iface] = reason
                continue
            gone = []
            configs = cfg if isinstance(cfg, list) and not service else [cfg]
            if not configs:
                fail(iface, "empty proxy list")
            keep = [c for c in configs if trim(iface, c, reason, exceptions, gone, service)]
            if not keep:
                if not reason:
                    fail(iface, "no usable members or instances left")
                del table[iface]
            elif isinstance(cfg, list):
                table[iface] = keep
            if gone:
                missing[iface + ": " + ", ".join(gone)] = reason or "these signals"
    return missing


def adapt_package(files, row, source):
    """Called only on build outputs. No changes to source inputs or installed apps."""
    root, name, doc = package_manifest(row, files, lambda path: json.loads(files[path][0]))
    spec = source / "app.json"
    signals = json.loads(spec.read_bytes()).get("signals", {}) if spec.is_file() else {}
    reviews = json.loads((HERE / "id7-reviewed.json").read_bytes())
    key = f"{row['id']}@{row['version']}"
    missing = fit(doc, key, signals, reviews.get(key))
    if missing:
        files[name] = (json.dumps(doc, ensure_ascii=False, indent=2).encode(), files[name][1])
        kit = root + "javascript/kit/"
        if kit + "app-spec.json" in files:
            note = kit + "missing-interfaces.json"
            raw, mode = files.get(note, (b"{}", 0o644))
            files[note] = (json.dumps({**json.loads(raw), **missing}, indent=1).encode(), mode)
    return missing


def verify_package(archive, names, row):
    """Re-read the final tarball without policy exceptions or running any packaged code."""
    def read(name):
        return json.load(archive.extractfile(name))

    _, _, doc = package_manifest(row, names, read)
    fit(doc, row["id"])
