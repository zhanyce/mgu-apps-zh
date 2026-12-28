"""生成和核对 MGU Store 源码应用目录，并提供源码构建用的打包工具。"""

import argparse
import gzip
import io
import json
import re
import tarfile
import tempfile
import xml.etree.ElementTree as ET
from collections import defaultdict
from pathlib import Path, PurePosixPath
from urllib.parse import quote, unquote, urlsplit

ROOT = Path(__file__).resolve().parents[1]
VERSION = re.compile(r"\d+\.\d+\.\d+")
REFERENCE_OWNER = "jackiez123430"
UPSTREAM_TABLE_START = "<!-- upstream-table:start -->"
UPSTREAM_TABLE_END = "<!-- upstream-table:end -->"


def read_json(path):
    return json.loads(path.read_bytes())


def encode(value):
    return (json.dumps(value, ensure_ascii=False, indent=2) + "\n").encode()


def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        tmp.write(data)
    Path(tmp.name).chmod(0o644)
    Path(tmp.name).replace(path)


def unpack(data):
    files = {}
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as archive:
        for member in archive:
            path = PurePosixPath(member.name)
            if path.is_absolute() or ".." in path.parts:
                raise ValueError(f"无效路径 {path}")
            if member.isdir():
                continue
            if not member.isfile() or path.as_posix() in files:
                raise ValueError(f"无效安装包成员 {path}")
            files[path.as_posix()] = (archive.extractfile(member).read(), member.mode & 0o777)
    return files


def pack(files):
    output = io.BytesIO()
    with gzip.GzipFile(fileobj=output, mode="wb", filename="", mtime=0, compresslevel=9) as zipped:
        with tarfile.open(fileobj=zipped, mode="w", format=tarfile.GNU_FORMAT) as archive:
            for name, (data, mode) in sorted(files.items()):
                item = tarfile.TarInfo(name)
                item.size, item.mode = len(data), mode
                archive.addfile(item, io.BytesIO(data))
    return output.getvalue()


def require_build_url(url):
    parsed = urlsplit(url)
    parts = unquote(parsed.path).casefold().split("/")
    if parsed.hostname and (REFERENCE_OWNER in parts or parsed.hostname.split(".")[0] == REFERENCE_OWNER):
        raise ValueError(f"小白仓库仅供参考，不可作为构建或下载来源：{url}")


def update_json(files, path, change):
    data, mode = files[path]
    obj = json.loads(data)
    change(obj)
    files[path] = (encode(obj), mode)


def remove_promotion_rows(files, path):
    obj = json.loads(files[path][0])
    removed = set()
    for state in obj.get("containers", {}).values():
        components = state.get("components", {})
        for key, component in list(components.items()):
            if component.get("name") in ("CN_CREDITS", "translationCredit"):
                removed.add(key)
                del components[key]
    if not removed:
        return
    xml_path = path.rsplit("/", 1)[0] + "/application.xml"
    xml = ET.fromstring(files[xml_path][0])
    found = set()
    for parent in xml.iter():
        for child in list(parent):
            if child.tag == "component" and child.get("id") in removed:
                found.add(child.get("id"))
                parent.remove(child)
    if found != removed:
        raise ValueError(f"RHMI 描述与布局中的控件编号不一致：{path}")
    files[path] = (encode(obj), files[path][1])
    files[xml_path] = (ET.tostring(xml, encoding="utf-8", xml_declaration=True), files[xml_path][1])


def clean_script(name, data, app_id):
    text = data.decode("utf-8")
    promotion = re.compile(r"(?:translation\s+by|translated\s+by|翻译|汉化|translation credit)", re.I)
    lines = []
    for line in text.splitlines(keepends=True):
        stripped = line.lstrip()
        if promotion.search(line):
            if stripped.startswith("//") and not re.search(r"copyright|SPDX", line, re.I):
                continue
            if name.endswith("/credits.js") and stripped.startswith("const CREDIT ="):
                line = "const CREDIT = '';\n"
            elif name.endswith("/credits.js"):
                line = re.sub(r"['\"][^'\"]*(?:translation|翻译|汉化|credit)[^'\"]*['\"]",
                              "CREDIT", line, flags=re.I)
            elif name == "src/i18n.js":
                line = re.sub(r'CREDIT: "Translation by:[^"]*"', 'CREDIT: ""', line)
            elif app_id == "ram_mic_calibration" and name.endswith("/view.js") and stripped.startswith("cv.text("):
                continue
            elif app_id == "dk_backgammon" and stripped.startswith("const CREDIT ="):
                continue
        if app_id == "dk_backgammon" and name == "src/app.js":
            if "'SID_NARDY_CREDIT',CREDIT" in line:
                continue
            line = line.replace("setRowCount(rows.length + 1)", "setRowCount(rows.length)")
        lines.append(line)
    return "".join(lines).encode()


def validate(entries):
    versions = {}
    for entry in entries:
        key, version, a = entry["id"], entry["version"], entry["artifact"]
        require_build_url(a["url"])
        if key in versions or not VERSION.fullmatch(version) or a["name"] != f"{key}@{version}.tgz":
            raise ValueError(f"组件标识或版本有误 {key}")
        if not re.fullmatch(r"[a-f0-9]{64}", a["sha256"]) or a["size"] <= 0:
            raise ValueError(f"缺少有效校验值 {key}")
        versions[key] = tuple(map(int, version.split(".")))
    for entry in entries:
        for key, minimum in entry.get("requires", {}).items():
            if key not in versions or versions[key] < tuple(map(int, minimum.split("."))):
                raise ValueError(f"{entry['id']} 依赖 {key} >= {minimum}")


def project_link(project):
    name = urlsplit(project).path.strip("/")
    return f"[{name}]({project})"


def original_title(app, path):
    title = app.get("originalTitle")
    if title is None:
        manifest = ROOT / path / "app.json"
        if manifest.is_file():
            title = read_json(manifest).get("title")
    if not isinstance(title, str) or not title.strip():
        raise ValueError(f"{app['id']} 缺少应用原名，请在 data/apps.json 中填写 originalTitle")
    return " ".join(title.splitlines()).strip()


def table_label(text):
    return re.sub(r"([\\\[\]|])", r"\\\1", text)


def directory(apps, source):
    lines = [
        "# 应用目录", "",
        "可在页面内搜索应用原名、GitHub 用户名、组织名或仓库名。点击仓库名打开原项目，点击发布方式查看本仓库中的源码。"
        "版本列显示本应用源提供的版本。", "",
    ]
    for group in ("驾驶", "诊断", "座舱", "出行", "娱乐", "系统"):
        lines += ["## " + group, "", "| 应用 | 应用原名 | 上游 GitHub 仓库 | 功能 | 版本 | 发布方式 |",
                  "| --- | --- | --- | --- | --- | --- |"]
        for app in apps:
            if app["category"] != group:
                continue
            entry = source[app["id"]]
            manifest = entry.get("manifest", "mgu-app.json")
            version = read_json(ROOT / entry["path"] / manifest)["version"]
            method = "车机构建" if entry["build"] == "unit" else "预构建包"
            delivery = f"[{method}]({entry['path']}/)"
            project = app["project"]
            original = table_label(original_title(app, entry["path"]))
            lines.append(f"| [{table_label(app['title'])}]({project}) | {original} | {project_link(project)} | "
                         f"{app['description']} | `{version}` | {delivery} |")
        lines.append("")
    return "\n".join(lines).encode()


def upstream_table(apps, source):
    projects = defaultdict(list)
    for app in sorted(apps, key=lambda row: row["title"].casefold()):
        title = app["title"]
        path = source[app["id"]]["path"]
        original = original_title(app, path)
        if original.casefold() not in title.casefold():
            title = f"{title}（{original}）"
        label = table_label(title)
        projects[app["project"]].append(f"[{label}]({quote(path)}/)")

    lines = [
        f"下表列出 {len(projects)} 个上游仓库及本合集收录的 {len(apps)} 款应用。",
        "点击仓库名打开原项目，点击应用名查看本合集的源码和构建配置。括号内为应用清单中的原名。",
        "应用功能和版本见 [应用目录](APPS.md)。",
        "",
        "| 上游仓库 | 应用数 | 收录应用 |",
        "| --- | ---: | --- |",
    ]
    for project, links in sorted(projects.items(), key=lambda item: item[0].casefold()):
        lines.append(f"| {project_link(project)} | {len(links)} | {'、'.join(links)} |")
    return "\n".join(lines)


def readme_with_upstream_table(apps, source):
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    before, start, current = readme.partition(UPSTREAM_TABLE_START)
    _, end, after = current.partition(UPSTREAM_TABLE_END)
    if not start or not end:
        raise ValueError("README.md 缺少上游仓库表的起止标记")
    table = upstream_table(apps, source)
    return f"{before}{start}\n\n{table}\n\n{end}{after}".encode()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("index", "check"))
    args = parser.parse_args()
    apps = read_json(ROOT / "data/apps.json")
    entries = read_json(ROOT / "mgu-repo.json")["components"]
    source = {entry["id"]: entry for entry in entries if entry["kind"] == "app"}
    documents = {
        "APPS.md": directory(apps, source),
        "README.md": readme_with_upstream_table(apps, source),
    }
    for name, content in documents.items():
        path = ROOT / name
        if args.action == "index":
            write(path, content)
        elif path.read_bytes() != content:
            raise SystemExit(f"{name} 与当前源码应用清单不一致")
    print(f"{len(apps)} 款源码应用")


if __name__ == "__main__":
    main()
