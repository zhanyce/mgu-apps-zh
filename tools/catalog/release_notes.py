"""按车机实际可用的前后两份目录生成中文 Release 正文。"""
from html import escape
import json
from pathlib import Path
import re

from release_spec import REPO, valid_version

CHANGES = Path(__file__).with_name("changes.zh-CN.json")


def cell(value):
    # 限定为单行纯文本，避免上游标题或说明插入表格、链接或通知其他用户。
    text = escape(" ".join(value.split()), quote=False)
    return re.sub(r"([\\|`*_\[\]~])", r"\\\1", text).replace("@", "&#64;")


def chinese_summary(key, summary):
    if not isinstance(summary, str) or not re.search(r"[\u3400-\u9fff]", summary):
        raise ValueError(f"请根据本次实际改动在 {CHANGES.name} 补充 {key} 的中文说明")
    return summary.strip()


def app_summary(before, row, changes):
    key = f"{row['id']}@{row['version']}"
    if not before:
        description = row.get("description") or ""
        return chinese_summary(key, description if re.search(r"[\u3400-\u9fff]", description) else changes.get(key))
    # 连续提交只成功发布一次时，也要带上中间版本的改动。
    low, high = valid_version(before["version"]), valid_version(row["version"])
    notes = {high: chinese_summary(key, changes.get(key))}
    for item, detail in changes.items():
        name, _, version = item.partition("@")
        if name == row["id"] and low < (number := valid_version(version)) < high:
            notes[number] = chinese_summary(item, detail)
    return " ".join(dict.fromkeys(notes[v] for v in sorted(notes)))


def release_notes(previous, current, changes=None):
    if changes is None:
        changes = json.loads(CHANGES.read_bytes())
    old = {r["id"]: r for r in previous["components"]}
    added, updated, tools = [], [], []
    for row in sorted(current["components"], key=lambda r: (r.get("title") or r["id"], r["id"])):
        ident, version = row["id"], row["version"]
        before = old.get(ident)
        if before and before["version"] == version:
            continue
        title = cell(row.get("title") or ident)
        versions = f"`{version}`" if not before else f"`{before['version']}` → `{version}`"
        if row["kind"] == "tool":
            tools.append(f"| {title} | `{ident}` | {versions} |")
            continue
        detail = app_summary(before, row, changes)
        target = updated if before else added
        target.append(f"| {title} | `{ident}` | {versions} | {cell(detail)} |")

    lines = ["## 中文更新日志", "",
             f"新增 {len(added)} 款应用，更新 {len(updated)} 款应用，配套工具变动 {len(tools)} 项。"]
    for name, column, rows in (("新增应用", "版本 | 功能", added), ("更新应用", "原版本 → 新版本 | 具体变化", updated)):
        if rows:
            lines += ["", f"### {name}", "", f"| 应用 | ID | {column} |", "| --- | --- | --- | --- |", *rows]
    if tools:
        lines += ["", "### 配套工具", "", "| 名称 | ID | 版本 |", "| --- | --- | --- |", *tools]
    if not (added or updated or tools):
        lines += ["", "本批仅更新发布目录，应用和工具的版本保持不变。"]
    lines += ["", f"[本批应用目录](https://github.com/{REPO}/blob/{current['commit']}/APPS.md) · "
              f"[添加来源与检查更新](https://github.com/{REPO}#添加软件源)"]
    return "\n".join(lines)
