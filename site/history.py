"""用正式发布附件和 Git 中的运行组件清单还原版本记录。"""

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from functools import cache
import json
from pathlib import Path
import re
import subprocess

from build import write
from release_notes import app_summary
from release_spec import BATCH_SNAPSHOTS, REPO, valid_version
from requirements import COCKPIT, RUNTIME

ROOT = Path(__file__).resolve().parents[1]
BEIJING = timezone(timedelta(hours=8))
TAG = re.compile(r"packages-(?:v[0-9]{14}-)?([a-f0-9]{40})")


@dataclass(frozen=True)
class Batch:
    commit: str
    stamp: int
    name: str
    tag: str = ""

    @property
    def date(self):
        return datetime.fromtimestamp(self.stamp, BEIJING).date()


@dataclass(frozen=True)
class Change:
    batch: Batch
    key: str
    source: str
    previous: str
    version: str
    summary: str
    initial: bool = False

    @property
    def kind(self):
        if self.source:
            return "tool"
        return "updated" if self.previous else "new"


def read_releases(path, live):
    if path:
        return json.loads(path.read_bytes())
    # 同一车机目录的批次不会变化。只有目录前进时才需要访问 GitHub API。
    saved = ROOT / ".cache/preview-inputs/releases.json"
    if saved.is_file():
        releases = json.loads(saved.read_bytes())
        if any(r["tag_name"].endswith("-" + live) and not r["draft"] and not r["prerelease"]
               for r in releases):
            return releases
    releases = fetch_releases()
    batches(releases, live)
    saved.parent.mkdir(parents=True, exist_ok=True)
    write(saved, json.dumps(releases, ensure_ascii=False).encode())
    return releases


def fetch_releases():
    releases = []
    page = 1
    while True:
        url = f"https://api.github.com/repos/{REPO}/releases?per_page=100&page={page}"
        raw = subprocess.check_output([
            "curl", "--proto", "=https", "-fsSL", "--retry", "2", "--connect-timeout", "10",
            "--max-time", "60", "--max-filesize", str(32 << 20), url,
        ])
        data = json.loads(raw)
        if not isinstance(data, list):
            raise ValueError("无法读取 GitHub 发布列表")
        releases.extend(data)
        if len(data) < 100:
            return releases
        page += 1


def batches(releases, live):
    """发布附件先于车机目录公开，截到车机实际可见的批次。"""
    result = []
    for release in releases:
        match = TAG.fullmatch(release["tag_name"])
        if not match or release["draft"] or release["prerelease"]:
            continue
        snapshot_id = BATCH_SNAPSHOTS.get(release["tag_name"], match[1])
        name = release["name"]
        if (release["target_commitish"] not in (match[1], snapshot_id)
                or not re.fullmatch(r"v\d{4}\.\d{2}\.\d{2}\.\d+", name)):
            raise ValueError(f"发布批次的名称或目标提交无效 {snapshot_id}")
        stamp = datetime.fromisoformat(release["published_at"].replace("Z", "+00:00"))
        batch = Batch(snapshot_id, int(stamp.timestamp()), name, release["tag_name"])
        result.append((batch, release["assets"]))
    result.sort(key=lambda pair: (pair[0].stamp, int(pair[0].name.split(".")[-1])))
    for i, (batch, _) in enumerate(result):
        if batch.commit == live or batch.tag.rsplit("-", 1)[-1] == live:
            return result[:i + 1]
    raise ValueError("发布列表中缺少正式目录对应的批次，请重新获取发布记录")


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT)


@cache
def snapshot(commit, path):
    data = json.loads(git("show", f"{commit}:{path}"))
    return {r["id"]: r for r in (data if isinstance(data, list) else data["components"])}


def package_changes(releases, rows, notes):
    """每个新版本都发布独立附件，目录中沿用的旧附件不重复计数。"""
    versions, checksums = {}, {}
    history = []
    for index, (batch, assets) in enumerate(releases):
        if not any(asset["name"] == "catalog.json" for asset in assets):
            raise ValueError(f"{batch.name} 缺少发布目录")
        for asset in assets:
            if asset["name"] == "catalog.json":
                continue
            match = re.fullmatch(r"([a-z0-9_-]+)@([\d.]+)\.tgz", asset["name"])
            if not match or match[1] not in rows or asset["state"] != "uploaded":
                raise ValueError(f'{batch.name} 的附件无效 {asset["name"]}')
            key, version = match.groups()
            previous = versions.get(key, "")
            number = valid_version(version)
            if previous and number <= valid_version(previous):
                raise ValueError(f"{batch.name} 重复发布或降级了 {key}")
            source = "source" if rows[key]["kind"] == "tool" else ""
            summary = notes.get(f"{key}@{version}", "")
            if index and not source:
                # 新增应用的介绍取自收录当天，更新沿用发布脚本合并中间版本的逻辑。
                row = ({"id": key, "version": version} if previous
                       else snapshot(batch.commit, "data/apps.json")[key])
                summary = app_summary({"version": previous} if previous else None, row, notes)
            history.append(Change(batch, key, source, previous, version, summary, index == 0))
            versions[key] = version
            checksums[key] = asset.get("digest")
    for key, row in rows.items():
        if versions.get(key) != row["version"] or checksums[key] != "sha256:" + row["artifact"]["sha256"]:
            raise ValueError(f"{key} 的发布记录与车机目录的版本或附件摘要不一致")
    return history


def runtime_changes(releases, tools):
    """独立运行源由 main 直接提供。只改运行源的提交也要计入，并保留专用源的区别。"""
    first = releases[0][0].commit
    published = {batch.commit: batch for batch, _ in releases}
    paths = {"runtime": RUNTIME, "cockpit": COCKPIT}
    before = {source: snapshot(first, path) for source, path in paths.items()}
    commits = git("log", "--reverse", "--first-parent", "--format=%H %ct",
                  f"{first}..HEAD", "--", *paths.values()).decode().splitlines()
    history = []
    for line in commits:
        commit, timestamp = line.split()
        batch = published.get(commit) or Batch(commit, int(timestamp), "组件清单")
        for source, path in paths.items():
            after = snapshot(commit, path)
            for key, row in after.items():
                old = before[source].get(key, {}).get("version", "")
                version = row["version"]
                valid_version(version)
                if old != version:
                    history.append(Change(batch, key, source, old, version, ""))
            before[source] = after
    for source, rows in before.items():
        if {k: r["version"] for k, r in rows.items()} != {
            t.row["id"]: t.row["version"] for t in tools if t.source == source
        }:
            raise ValueError(f"{source} 运行组件与 Git 记录不一致，请使用已提交的组件清单")
    return history


def timeline(releases, doc, rows, tools, notes):
    published = batches(releases, doc["commit"])
    commits = set(git("rev-list", "HEAD").decode().splitlines())
    if any(batch.commit not in commits for batch, _ in published):
        raise ValueError("当前分支未包含完整发布历史，请使用完整的 Git 仓库")
    changes = package_changes(published, rows, notes)
    changes += runtime_changes(published, tools)
    return sorted(changes, key=lambda change: change.batch.stamp, reverse=True)
