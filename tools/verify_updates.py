"""从公开入口复查候选目录、运行组件和本批新增附件。只读，不触发发布。"""
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import tarfile
from datetime import datetime
from urllib.parse import urlsplit

from maintain import components
from upstream import RUNTIMES, fetch_json
from workspace import ROOT, SOURCE, MANIFEST, git, verify

sys.path.insert(0, str(ROOT / "tools/catalog"))
from build_catalog import fingerprint, index, store_tools
from release_spec import REPO, BASE, CATALOG_URL, asset_url, batch_tag, valid_version, verify_file

PAGES = f"https://{REPO.replace('/', '.github.io/')}/"
RAW = f"https://raw.githubusercontent.com/{REPO}/main/"


def download(url, dest, limit):
    loc = urlsplit(url)
    if (loc.scheme != "https" or loc.netloc not in
            ("github.com", "raw.githubusercontent.com", urlsplit(PAGES).netloc)):
        raise ValueError(f"下载来源不符合预期 {loc.hostname}")
    subprocess.run(["curl", "-qfsSL", "--proto", "=https", "--retry", "2", "--connect-timeout", "10",
                    "--max-time", "90", "--max-filesize", str(limit), "-o", dest, url],
                   check=True, timeout=300)
    return dest


def changed(before, after, channel):
    # 同一个组件可同时出现在主源、标准运行源和专用源中，按来源分别比较。
    old, new = components(before, 2), components(after, 2)
    if old.keys() - new.keys():
        raise ValueError(f"{channel} 移除了组件 {sorted(old.keys() - new.keys())}")
    changes = []
    for key, row in new.items():
        prior = old.get(key)
        version = valid_version(row["version"])
        if prior:
            if row["kind"] != prior["kind"] or version < valid_version(prior["version"]):
                raise ValueError(f"{channel} {key} 类型改变或版本回退")
            if prior["version"] == row["version"]:
                if row["artifact"] != prior["artifact"]:
                    raise ValueError(f"{channel} {key} 同版本附件变化")
                continue
        asset = row["artifact"]
        if channel == "catalog" and asset["url"] != asset_url(after["commit"], asset["name"]):
            raise ValueError(f"{key} 附件未指向本批次")
        changes.append((channel, row))
    return changes


def verify_one(item):
    channel, row = item
    a = row["artifact"]
    if type(a["size"]) is not int or a["size"] <= 0 or not re.fullmatch(r"[a-f0-9]{64}", a["sha256"]):
        raise ValueError(f"{row['id']} 附件大小或摘要格式错误")
    with tempfile.TemporaryDirectory(prefix="mgu-asset-") as tmp:
        try:
            f = download(a["url"], Path(tmp) / "package.tgz", a["size"])
            verify_file(f, row)
        except (ValueError, OSError, KeyError, tarfile.TarError, subprocess.SubprocessError) as exc:
            raise ValueError(f"{channel} {row['id']}，{exc}") from exc
        return dict(channel=channel, id=row["id"], version=row["version"], size=f.stat().st_size,
                    sha256=a["sha256"])


def check_source(after, metadata):
    rows = components(after, 2)
    entries = components(json.loads((SOURCE / MANIFEST).read_bytes()), 1)
    if rows.keys() != entries.keys() or rows.keys() != {item["id"] for item in metadata}:
        raise ValueError("候选目录和本地源码的组件 ID 不一致")
    objects = index()
    for item in metadata:
        key = item["id"]
        row = rows[key]
        if (any(item.get(k) != row.get(k) for k in ("kind", "version", "requires"))
                or row["sourceSha256"] != fingerprint(entries[key], objects)):
            raise ValueError(f"候选目录与本地源码不符 {key}")


def timings(run_ids):
    result = dict(actions=[], errors=[])
    for run in dict.fromkeys(run_ids):
        try:
            doc = fetch_json(f"https://api.github.com/repos/{REPO}/actions/runs/{int(run)}/jobs?per_page=100")
            if not doc or not doc["jobs"] or doc["total_count"] != len(doc["jobs"]):
                raise ValueError("作业记录缺失或不完整")
            for job in doc["jobs"]:
                if job["run_id"] != run:
                    raise ValueError("工作流编号不符")
                item = dict(run=run, name=job["name"], commit=job["head_sha"], conclusion=job["conclusion"],
                            queueSeconds=None, runSeconds=None)
                times = [datetime.fromisoformat(job[k].replace("Z", "+00:00")) if job[k] else None
                         for k in ("created_at", "started_at", "completed_at")]
                created, start, end = times
                if start and created:
                    item["queueSeconds"] = int((start - created).total_seconds())
                if start and end:
                    item["runSeconds"] = int((end - start).total_seconds())
                result["actions"].append(item)
        except (OSError, ValueError, TypeError, KeyError, subprocess.SubprocessError) as exc:
            result["errors"].append(f"工作流 {run}，{exc}")
    return result


def verify_online(previous, expected, base, jobs, store):
    pin = verify()
    commit = git(ROOT, "rev-parse", "HEAD").decode().strip()
    base = git(ROOT, "rev-parse", "--verify", "--end-of-options", base + "^{commit}").decode().strip()
    original = previous.read_bytes()
    before = json.loads(original)
    raw = expected.read_bytes()
    after = json.loads(raw)
    new_batch = original != raw
    if new_batch and after["commit"] != commit:
        raise ValueError("候选目录与当前主仓库提交不符")
    updates = changed(before, after, "catalog")
    for channel in RUNTIMES:
        old = json.loads(git(ROOT, "show", f"{base}:{channel}"))
        updates.extend(changed(old, json.loads((ROOT / channel).read_bytes()), channel))

    with tempfile.TemporaryDirectory(prefix="mgu-online-") as folder, ThreadPoolExecutor(jobs) as pool:
        tmp = Path(folder)
        catalog = tmp / "catalog.json"
        count = sum(r["kind"] == "app" for r in after["components"])
        pages = {"": f"收录 <strong>{count}</strong> 款应用"}
        for channel, row in updates:
            if channel == "catalog" and row["kind"] == "app":
                pages[f"apps/{row['id']}.html"] = f"<span>v{row['version']}</span>"
        urls = {CATALOG_URL: raw, **{RAW + k: (ROOT / k).read_bytes() for k in RUNTIMES}}
        if new_batch:
            urls[f"{BASE}/{batch_tag(commit)}/catalog.json"] = raw
        reads = {url: pool.submit(download, url, catalog if url == CATALOG_URL else tmp / str(i), 4 << 20)
                 for i, url in enumerate(urls)}
        run = store_tools(tmp, store)
        run("list", tmp / "metadata.json")
        check_source(after, json.loads((tmp / "metadata.json").read_bytes()))
        for url, task in reads.items():
            if task.result().read_bytes() != urls[url]:
                raise ValueError(f"线上内容与本地不一致 {url}")
        run("check", catalog)
        if new_batch:
            latest = subprocess.check_output([
                "curl", "-qfsSL", "--proto", "=https", "--max-time", "45", "--retry", "2",
                "-o", str(tmp / "latest.html"), "-w", "%{url_effective}",
                f"https://github.com/{REPO}/releases/latest"
            ], text=True)
            if latest != f"https://github.com/{REPO}/releases/tag/{batch_tag(commit)}":
                raise ValueError("Latest 尚未指向本批次")

        def page(item):
            i, (name, marker) = item
            html = download(PAGES + name, tmp / f"page-{i}", 8 << 20).read_text(encoding="utf-8")
            if marker not in html or (name and f"-sources/tree/{pin}/" not in html):
                raise ValueError(f"Pages 版本或源码链接不符 {name or '首页'}")
            return name or "index.html"

        packages = [pool.submit(verify_one, item) for item in updates]
        checked_pages = list(pool.map(page, enumerate(pages.items())))
        checks = [task.result() for task in packages]
    return dict(commit=after["commit"], catalogSha256=hashlib.sha256(raw).hexdigest(),
                newBatch=new_batch, downloads=checks, pages=checked_pages, errors=[])
