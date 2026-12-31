"""只读检查上游分支、标签、应用清单及新项目，缓存固定提交下的元数据。"""
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
import hashlib
import json
import os
from pathlib import Path
from threading import BoundedSemaphore, Lock
import re
import subprocess
import tempfile
from urllib.parse import quote, unquote, urlencode, urlsplit

from build import read_json
from catalog.packages import relative
from workspace import ROOT, SOURCE, SOURCE_REPO, MANIFEST, checkout

REPO = re.compile(r"[\w.-]+/[\w.-]+", re.ASCII)
SHA = re.compile(r"[0-9a-f]{40}")
RUNTIMES = ("runtime/catalog.json", "runtime/cockpit-plus/catalog.json")
ERRORS = (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError)


def check_repo(name):
    if not REPO.fullmatch(name) or any(p in (".", "..") for p in name.split("/")):
        raise ValueError(f"仓库名无效 {name}")
    return name


def registry():
    checkout()
    groups = defaultdict(list)
    for entry in read_json(SOURCE / MANIFEST)["components"]:
        folder = SOURCE / relative(entry["path"])
        parent = folder
        while parent != SOURCE and not (parent / "SOURCE.json").is_file():
            parent = parent.parent
        if parent == SOURCE:
            raise ValueError(f"{entry['id']} 缺少 SOURCE.json")
        pin = read_json(parent / "SOURCE.json")
        manifest = entry.get("manifest", "mgu-app.json" if entry["kind"] == "app" else "component.json")
        spec = read_json(folder / relative(manifest))
        app = read_json(folder / "app.json") if (folder / "app.json").is_file() else spec
        groups[check_repo(pin["repo"])].append(dict(
            id=entry["id"], version=spec["version"], kind=entry["kind"], commit=pin.get("commit"),
            own=pin.get('origin') == '本仓库原创应用' and not pin.get('commit'),
            dependencies=pin.get('dependencies', []),
            upstream=spec.get("upstreamVersion", pin.get("upstreamVersion", spec["version"])),
            original=app, aliases=list(dict.fromkeys([entry["id"], app.get("id", entry["id"]), folder.name])),
            path=entry["path"], archive=pin.get("archivePaths", []),
            manifest="app.json" if manifest == "store-source.json" else manifest))
    for name in RUNTIMES:
        for row in read_json(ROOT / name)["components"]:
            url = urlsplit(row["artifact"]["url"])
            if url.scheme != "https" or url.hostname not in ("github.com", "raw.githubusercontent.com"):
                raise ValueError(f"需核查运行组件来源 {row['id']}")
            repo = check_repo("/".join(url.path.strip("/").split("/")[:2]))
            groups[repo].append(dict(id=row["id"], kind=name, upstream=row["version"],
                                     version=row["version"], artifact=row["artifact"]))
    return dict(groups)


def save_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    raw = json.dumps(value, ensure_ascii=False, indent=2) + "\n"
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, delete=False) as f:
        f.write(raw)
    os.replace(f.name, path)


def refs(repo):
    cmd = ["git", "-c", "credential.helper=", "ls-remote", "--symref",
           f"https://github.com/{check_repo(repo)}.git", "HEAD", "refs/tags/*"]
    for attempt in range(2):
        try:
            raw = subprocess.check_output(cmd, timeout=30, text=True, stderr=subprocess.PIPE,
                                          env=dict(os.environ, GIT_TERMINAL_PROMPT="0"))
            break
        except (subprocess.TimeoutExpired, subprocess.CalledProcessError):
            if attempt:
                raise ValueError("无法读取 Git 分支与标签，重试后仍失败") from None
    pairs = [line.split("\t") for line in raw.splitlines() if "\t" in line]
    values = {name: sha for sha, name in pairs if SHA.fullmatch(sha)}
    if "HEAD" not in values:
        raise ValueError("上游没有可读取的 HEAD")
    tags = {k.removeprefix("refs/tags/").removesuffix("^{}"): v
            for k, v in values.items() if k.startswith("refs/tags/")}
    return values["HEAD"], tags


def fetch_json(url):
    data = subprocess.check_output([
        "curl", "-qsSL", "--proto", "=https", "--connect-timeout", "8", "--max-time", "45",
        "--max-filesize", "4500000", "--retry", "1", "-w", "%{http_code}", url
    ], timeout=105)
    if data[-3:] == b"404":
        return None
    if data[-3:] != b"200":
        raise ValueError(f"HTTP {data[-3:].decode()}")
    return json.loads(data[:-3].decode("utf-8-sig"))


class Metadata:
    """只复用按仓库、完整提交号和路径定位的文件。网络故障和缺失文件不写入缓存。"""

    def __init__(self, cache, jobs=9):
        self.cache = cache
        self.hits = 0
        self.lock = Lock()
        self.requests = BoundedSemaphore(jobs)

    def read(self, repo, head, path):
        if not SHA.fullmatch(head):
            raise ValueError("无效的提交号")
        url = f"https://raw.githubusercontent.com/{check_repo(repo)}/{head}/{quote(relative(path).as_posix())}"
        target = self.cache / "raw" / (hashlib.sha256(url.encode()).hexdigest() + ".json")
        if target.exists():
            try:
                value = read_json(target)
                if isinstance(value, dict) and value.get("url") == url:
                    raw = value["body"].encode()
                    if hashlib.sha256(raw).hexdigest() == value["digest"]:
                        item = json.loads(raw)
                        with self.lock:
                            self.hits += 1
                        return item
            except (OSError, KeyError, ValueError, AttributeError, TypeError):
                pass
        with self.requests:
            item = fetch_json(url)
        if item is None:
            return None
        if not isinstance(item, dict):
            raise ValueError(f"{path} 需要提供 JSON 对象")
        raw = json.dumps(item, ensure_ascii=False)
        save_json(target, dict(url=url, body=raw, digest=hashlib.sha256(raw.encode()).hexdigest()))
        return item


def discover(days):
    since = (date.today() - timedelta(days=days)).isoformat()
    projects, errors = set(), []
    for words in ('"idrive 7"', '"mgu store"', 'bmw id7', 'idrive7', 'bmw mgu', 'BMW widget MGU'):
        query = f"{words} pushed:>={since}"
        for page in (1, 2):
            params = urlencode(dict(q=query, per_page=100, page=page))
            try:
                result = fetch_json("https://api.github.com/search/repositories?" + params)
                projects.update(check_repo(x["full_name"]) for x in result["items"])
                if result.get("incomplete_results") or result["total_count"] > 200:
                    errors.append(f"搜索结果不完整，需复核 {query}")
                if len(result["items"]) < 100 or result["total_count"] <= page * 100:
                    break
            except ERRORS as exc:
                errors.append(f"{query} 第 {page} 页，{exc}")
                break
    return projects, sorted(set(errors))


def recent_assets(repo, rows):
    # 标签不变时，滚动发布的附件也可能变化。始终重新获取最近的正式发布记录。
    releases = fetch_json(f"https://api.github.com/repos/{check_repo(repo)}/releases?per_page=20")
    if not isinstance(releases, list):
        raise ValueError("无法读取发布记录")
    assets = [(release["tag_name"], a) for release in releases
              if not release["draft"] and not release["prerelease"]
              for a in release["assets"] if a["state"] == "uploaded"]
    results = []
    for row in rows:
        current = row["artifact"]
        record = dict(repo=repo, channel=row["kind"], id=row["id"], version=row["version"],
                      status="未在近期发布中找到", candidates=[])
        for tag, asset in assets:
            match = re.fullmatch(re.escape(row["id"]) + r"@(\d+\.\d+\.\d+)\.tgz", asset["name"])
            if not match:
                continue
            digest = asset.get("digest")
            url = asset["browser_download_url"]
            if unquote(url) == unquote(current["url"]):
                if (asset["size"] != current["size"] or digest and digest != "sha256:" + current["sha256"]):
                    record["status"] = "同一地址的附件大小或摘要变化"
                else:
                    record["status"] = "元数据一致" if digest else "缺少线上摘要"
            version = match.group(1)
            if tuple(map(int, version.split("."))) > tuple(map(int, row["version"].split("."))):
                record["candidates"].append(dict(tag=tag, version=version, url=url,
                                                 size=asset["size"], digest=digest))
        results.append(record)
    return results


def current_size(asset):
    # 只检查现有链接和大小，不下载超过 1 GiB 的全部运行包。新增包仍由 verify 下载核对。
    headers = subprocess.check_output(["curl", "-qfsSIL", "--proto", "=https", "--retry", "1",
                                       "--connect-timeout", "8", "--max-time", "30", asset["url"]],
                                      timeout=75).decode("latin1")
    final = headers.replace("\r", "").strip().split("\n\n")[-1]
    size = re.search(r"(?im)^content-length:\s*(\d+)$", final)
    if not size or int(size[1]) != asset["size"] or not re.match(r"HTTP/\S+ 200\b", final):
        raise ValueError("下载地址或附件大小不符，需下载核对")
    return int(size[1])


def runtime(jobs, current_only=False):
    rows, errors = [], []
    with ThreadPoolExecutor(jobs) as pool:
        tasks, checks = {}, []
        for repo, group in sorted(registry().items()):
            tools = [row for row in group if row["kind"] in RUNTIMES]
            if tools and not current_only:
                tasks[repo] = pool.submit(recent_assets, repo, tools)
            for row in tools:
                checks.append((repo, row, pool.submit(current_size, row["artifact"])))
        details = {}
        for repo, task in tasks.items():
            try:
                for item in task.result():
                    details[item["channel"], item["id"]] = item
            except ERRORS as exc:
                errors.append(f"{repo}，{exc}")
        for repo, row, task in checks:
            info = details.get((row["kind"], row["id"])) or dict(
                repo=repo, channel=row["kind"], id=row["id"], version=row["version"],
                status="未检查新版本" if current_only else "未取得发行记录", candidates=[])
            rows.append(info)
            if info["status"] == "同一地址的附件大小或摘要变化":
                errors.append(f"{repo} {row['id']}，{info['status']}")
            try:
                info["onlineSize"] = task.result()
            except ERRORS as exc:
                errors.append(f"{repo} {row['id']}，{exc}")
    return dict(assets=rows, errors=errors)


def candidates(row, index):
    names = row["aliases"]
    folders = [item["path"] for item in index if item.get("id") in names and item.get("path")]
    folders += [path for path in row["archive"] if Path(path).name in [*names, "app"]]
    prefix = "apps/" if row["kind"] == "app" else "tools/"
    folders.append(prefix + Path(row["path"]).name)
    if prefix in row["path"]:
        folders.append(prefix + row["path"].split(prefix, 1)[1])
    # 有些原项目把工具放在 kit 或 native 目录，而不在仓库的 tools 子目录。
    rel = re.sub(r"^sources/projects/[^/]+/(?:revisions/[a-f0-9]+/)?", "", row["path"])
    if rel.startswith(("native/", "kit/")):
        folders.append(rel)
    return [f"{folder}/{row['manifest']}" for folder in dict.fromkeys(folders)] + [row["manifest"]]


def inspect_component(repo, head, row, index, metadata):
    for path in candidates(row, index):
        obj = metadata.read(repo, head, path)
        if obj and isinstance(obj.get("version"), str) and obj.get("id", row["id"]) in row["aliases"]:
            return dict(id=row["id"], path=path, local=row["version"], upstream=row["upstream"],
                        current=obj["version"], pinned=row["commit"], requires=obj.get("requires", {}),
                        diff=sorted(k for k, v in obj.items() if v != row["original"].get(k)))
    return None


def scan_repo(repo, rows, metadata, manifests):
    report = dict(repo=repo, errors=[], changes=[], newIds=[], tags={}, runtime=[], manual=[], local=[])
    try:
        with metadata.requests:
            head, tags = refs(repo)
        report.update(head=head, tags=tags)
        changed = []
        aliases = set()
        for row in rows:
            if row["kind"] in RUNTIMES:
                aliases.add(row["id"])
                report["runtime"].append(row)
            elif row["own"]:
                report["local"].append(dict(id=row["id"], dependencies=row["dependencies"]))
            else:
                aliases.update(row["aliases"])
                if row.get("commit") != head:
                    changed.append(row)
        # 即使本地已固定到 HEAD，上游清单里仍可能存在未收录的新应用。
        obj = metadata.read(repo, head, "mgu-repo.json")
        index = obj.get("components", []) if obj else []
        if not isinstance(index, list) or not all(isinstance(x, dict) and isinstance(x.get("id"), str)
                                                  for x in index):
            raise ValueError("上游组件列表格式错误")
        report["newIds"] = sorted({item["id"] for item in index} - aliases)
        jobs = [(row, manifests.submit(inspect_component, repo, head, row, index, metadata)) for row in changed]
        for row, task in jobs:
            try:
                item = task.result()
                if item is None:
                    report["manual"].append(dict(id=row["id"], upstream=row["upstream"], pinned=row["commit"]))
                else:
                    report["changes"].append(item)
            except ERRORS as exc:
                report["errors"].append(f"{row['id']}，{exc}")
        if not rows:
            report["candidate"] = True
    except ERRORS as exc:
        report["errors"].append(str(exc))
    return report


def scan(cache, jobs, search_file=None, days=7):
    groups = registry()
    registry_names = set(groups)
    if search_file:
        names = read_json(search_file)
        if not isinstance(names, list):
            raise ValueError("搜索结果应为仓库名数组")
        names, errors = {check_repo(name) for name in names}, []
    else:
        names, errors = discover(days)
    known = {name.lower() for name in groups} | {SOURCE_REPO.lower()}
    existing = {item["id"] for rows in groups.values() for item in rows}
    for repo in sorted(names):
        if repo.lower() not in known:
            groups[repo] = []
            known.add(repo.lower())
    metadata = Metadata(cache, jobs)
    # 分开调度仓库和组件，避免大型项目占用单个线程串行下载数十份清单。
    with ThreadPoolExecutor(jobs) as pool, ThreadPoolExecutor(jobs) as manifests:
        reports = list(pool.map(lambda k: scan_repo(k, groups[k], metadata, manifests), sorted(groups)))
    for item in reports:
        repo = item["repo"]
        # 同一 ID 已由其他项目提供时，只列为冲突，不能自动当作新应用。
        item["conflicts"] = sorted(existing.intersection(item["newIds"]))
        item["newIds"] = sorted(set(item["newIds"]) - existing)
        errors.extend(f"{repo}，{e}" for e in item["errors"])
        if "head" not in item:
            continue
        state = cache / "refs" / (repo + ".json")
        before = {}
        if state.exists():
            try:
                before = read_json(state)
            except (ValueError, OSError):
                pass
        tags = item.pop("tags")
        old_tags = before.get("tags") if isinstance(before, dict) else None
        if not isinstance(old_tags, dict):
            old_tags = {}
        item["tagCount"] = len(tags)
        item["previousHead"] = before.get("head") if isinstance(before, dict) else None
        item["updatedTags"] = sorted(k for k, v in tags.items() if old_tags.get(k) != v)
        item["removedTags"] = sorted(old_tags.keys() - tags.keys())
        item["tagVersions"] = {}
        for row in groups[repo]:
            prefix = row["id"] + "@"
            versions = [name[len(prefix):] for name in tags if name.startswith(prefix)
                        and re.fullmatch(r"\d+\.\d+\.\d+", name[len(prefix):])]
            if versions:
                latest = max(versions, key=lambda ver: tuple(map(int, ver.split("."))))
                if latest != row["upstream"]:
                    item["tagVersions"][row["kind"] + "/" + row["id"]] = [row["upstream"], latest]
        current = dict(head=item["head"], tags=tags)
        if not item["errors"] and before != current:
            save_json(state, current)
    return dict(repositories=reports, errors=errors, searchCount=len(names), registered=len(registry_names),
                candidateCount=len(groups) - len(registry_names),
                hits=metadata.hits, changed=sum(len(r["changes"]) for r in reports))
