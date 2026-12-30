"""从已发布的 MGU Store 目录生成可离线浏览的静态网站。"""

import argparse
from collections import defaultdict
from functools import cache
from html import escape
import json
from pathlib import Path
import re
import shutil
from string import Template
import subprocess
import sys
from urllib.parse import urlsplit

from symbols import ICONS, app_icon, favorite, symbol

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT / "tools"))
sys.path.insert(0, str(ROOT / "tools/catalog"))
from build import original_title, read_json
from workspace import SOURCE, MANIFEST, source_url, verify
from packages import digest, icon_path
from release_spec import CATALOG_URL, valid_version
from requirements import COCKPIT, RUNTIME, SOURCES, plans_for
from history import read_releases, timeline
from updates import home_picks, update_page, version_history
from install import (GITHUB, compatibility, component_list, copy_box, finish_step,
                     requirements, runtime_step, source_box)

CATEGORIES = ("驾驶", "座舱", "出行", "娱乐", "诊断", "系统")


@cache
def template(name):
    return Template((HERE / f"{name}.html").read_text(encoding="utf-8"))


def frame(page, main, title, description, base=".", app=None):
    scripts = styles = ""
    if page == "updates":
        styles = '<link rel="stylesheet" href="updates.css">'
        scripts = '<script defer src="updates.js"></script>'
    if page == "instructions":
        scripts += f'<script defer src="{base}/choices.js"></script>'
    if page in ("instructions", "components", "faq"):
        scripts += f'<script defer src="{base}/support.js"></script>'
    guide_url = f'{base}/install/{app["id"]}.html' if app and not app["warning"] else f"{base}/guide.html"
    return template("page").substitute(
        ICONS, page=page, main=main, title=escape(title), description=escape(description),
        base=base, repo=GITHUB, scripts=scripts, guide_url=guide_url, main_source=source_box("source"),
        styles=styles, home_current='aria-current="page"' if page == "home" else "",
        updates_current='aria-current="page"' if page == "updates" else "",
        guide_current='aria-current="page"' if page == "instructions" else "",
        components_current='aria-current="page"' if page == "components" else "",
        faq_current='aria-current="page"' if page == "faq" else "",
    )


def readings(names):
    """ICU 一次转写所有标题。按汉字分隔以保留拼音首字母，先处理常见多音词。"""
    uconv = shutil.which("uconv")
    if not uconv:
        for prefix in ("/opt/homebrew", "/usr/local"):
            binary = Path(prefix) / "opt/icu4c/bin/uconv"
            if binary.is_file():
                uconv = str(binary)
                break
    if not uconv:
        raise RuntimeError("生成拼音索引需要 ICU 的 uconv 命令，请参考 site/README.md")
    titles = "\n".join(names)
    for phrase, reading in {
        "音乐": "yin yue", "地图": "di tu", "导航": "dao hang", "银行": "yin hang",
        "行车": "xing che", "行程": "xing cheng", "行驶": "xing shi", "重启": "chong qi",
        "胎压": "tai ya", "转向": "zhuan xiang", "泊车": "bo che",
    }.items():
        titles = titles.replace(phrase, f" {reading} ")
    titles = re.sub(r"([\u3400-\u9fff])", r" \1 ", titles)
    lines = subprocess.check_output(
        [uconv, "-f", "UTF-8", "-t", "UTF-8", "-x", "Han-Latin; Latin-ASCII; Lower"],
        input=titles.encode("utf-8"),
    ).decode("utf-8").splitlines()
    for line in lines:
        words = re.findall("[a-z0-9]+", line)
        yield "".join(words) + " " + "".join(w[0] for w in words)


def by_id(rows):
    index = {i["id"]: i for i in rows}
    if len(index) != len(rows) or not all(re.fullmatch(r"[a-zA-Z0-9_-]+", key) for key in index):
        raise ValueError("清单中存在重复或非法的组件 ID")
    return index


def read_catalog(file):
    raw = file.read_bytes() if file else subprocess.check_output([
        "curl", "--proto", "=https", "-fsSL", "--retry", "2", "--connect-timeout", "10",
        "--max-time", "45", "--max-filesize", str(4 << 20), CATALOG_URL,
    ])
    doc = json.loads(raw)
    if len(raw) > 4 << 20 or doc["schema"] != 2 or not re.fullmatch("[0-9a-f]{40}", doc["commit"]):
        raise ValueError("发布目录的大小、格式或提交号不符合要求")
    return doc


def collect(doc, content):
    rows = by_id(doc["components"])
    revision = verify()
    entries = by_id(read_json(SOURCE / MANIFEST)["components"])
    registry = by_id(read_json(ROOT / "data/apps.json"))
    if rows.keys() != entries.keys() or {i for i, row in rows.items() if row["kind"] == "app"} != registry.keys():
        raise ValueError("发布目录和本地应用范围不同，请使用与源码匹配的 catalog.json")
    featured = {item[0]: f"illustrated art-{i}" for i, item in enumerate(content["featured"])}
    apps = {}
    pinyin = readings(item["title"] for item in registry.values())
    for (key, meta), reading in zip(registry.items(), pinyin, strict=True):
        row, entry = rows[key], entries[key]
        if meta["version"] != row["version"] or entry["kind"] != "app":
            raise ValueError(f"{key} 的版本或类型与发布目录不符")
        valid_version(row["version"])
        if meta["category"] not in CATEGORIES or not row["mguHmi"] or not set(row["mguHmi"]) <= {"ID7", "ID8"}:
            raise ValueError(f"{key} 需要补充分类或车机筛选条件")
        if not all(url.startswith("https://github.com/") for url in (meta["project"], meta["source"])):
            raise ValueError(f"{key} 的项目地址无效")
        icon = icon_path(entry, row) if row.get("icon") else None
        if row.get("icon") and (not icon or digest((ROOT / icon).read_bytes()) != row["iconSha256"]):
            raise ValueError(f"{key} 的本地图标与发布版本不符")
        version_key = key + "@" + row["version"]
        apps[key] = dict(
            row, name=meta["title"], category=meta["category"],
            original=original_title(meta, entry["path"]), project=meta["project"], source=meta["source"],
            project_name=urlsplit(meta["project"]).path.strip("/"), reading=reading,
            local_source=source_url(revision, entry["path"] + "/"),
            icon_path=icon, runtime=entry.get("runtimeCatalog"),
            upgrade=content["upgrades"].get(version_key), warning=content["warnings"].get(version_key),
            note=content["notes"].get(key), keywords=content["keywords"].get(key, ""),
            after=content["after_install"].get(key),
            art=featured.get(key, ""), intro=content["introductions"].get(version_key, row["description"]),
        )
    return apps, rows


def card(app, records):
    words = (app["original"], app["id"], app["reading"], app["project_name"], app["keywords"])
    note = '<span class="caution">暂缓安装</span>' if app["warning"] else ""
    systems = " ".join(app["mguHmi"])
    updated = records[0].batch.stamp if records[0].previous else 0
    added = records[-1].batch.stamp if not records[-1].initial else 0
    return (
        f'<div class="app-tile" data-key="{app["id"]}" data-category="{app["category"]}" '
        f'data-updated="{updated}" data-new="{added}" '
        f'data-hmi="{systems}" data-terms="{escape("|".join(words))}">'
        f'<a class="card" href="apps/{app["id"]}.html">'
        f'{app_icon(app)}<div class="card-body"><h3>{escape(app["name"])}</h3>'
        f'<p>{escape(app["intro"])}</p><div class="card-meta">{app["category"]}'
        f'<span>v{app["version"]}</span>{note}</div></div></a>{favorite(app)}</div>'
    )


def home(apps, content, changes, histories):
    featured = []
    for i, (key, caption) in enumerate(content["featured"]):
        app = apps[key]
        featured.append(
            f'<a class="feature art-{i}" href="apps/{key}.html">'
            f'<h3>{escape(app["name"])}</h3><p>{escape(caption)}</p>{symbol("arrow")}</a>'
        )
    categories = "".join(
        f'<button type="button" data-category="{name}" aria-pressed="{str(not name).lower()}">'
        f'{symbol(name or "全部")}{name or "全部"}</button>' for name in ("", *CATEGORIES)
    )
    systems = sorted({hmi for app in apps.values() for hmi in app["mguHmi"]})
    order = dict.fromkeys([*content["recommended"], *apps])
    priority = {key: rank for rank, key in enumerate(order)}
    recent = sorted(changes, key=lambda c: (-c.batch.stamp, priority.get(c.key, len(order))))
    body = template("home").substitute(
        ICONS, count=len(apps), projects=len({a["project"] for a in apps.values()}),
        features="\n".join(featured), categories=categories,
        systems="".join(f'<option>{name}</option>' for name in systems),
        stamp=changes[0].batch.stamp, updates=home_picks(recent, apps, "updated"),
        new=home_picks(recent, apps, "new"),
        cards="\n".join(card(apps[key], histories[key]) for key in order),
    )
    return frame("home", body, "BMW iDrive 中文应用中心 · MGU Apps",
                 "浏览 BMW 车机中文应用，查找仪表、音乐、导航和诊断工具，查看版本、运行组件和 MGU Store 安装说明。")


def related(app, plan, base):
    topics = {
        "robertn_store": ("store-update", "更新商店前要装什么"),
        "zhanyce_comfort_art": ("cover", "音乐封面没有显示"),
        "f40_widgets": ("f40", "如何选择 F40 仪表版本"),
        "f40_widgets_auto": ("f40", "如何选择 F40 仪表版本"),
    }
    links = []
    if app:
        if app["warning"]:
            links.append(("warning", "为什么建议暂缓安装"))
        if app["id"] in topics:
            links.append(topics[app["id"]])
        if "cluster-render" in plan.items:
            links.append(("cockpit", "渲染器应该选哪一个"))
        if plan.capabilities:
            links.append(("renderer", "提示缺少 renderer"))
        if app.get("build") == "unit":
            links.append(("build", "商店一直显示构建中"))
    links.extend([("tools-only", "商店里只有工具"), ("missing", "提示缺少运行组件"), ("network", "刷新后显示 0 个组件")])
    return "".join(f'<a class="related-link" href="{base}/faq.html#{target}">{label}{symbol("next")}</a>'
                   for target, label in links[:3])


def choices(apps, content):
    order = dict.fromkeys([*(item[0] for item in content["featured"]), *content["recommended"], *apps])
    data = []
    for key in order:
        app = apps[key]
        data.append(dict(id=key, name=app["name"], terms=" ".join([
            app["original"], app["reading"], key, app["keywords"], app["project_name"]]),
            systems=app["mguHmi"], warning=bool(app["warning"]), icon=bool(app["icon_path"])))
    return "const guideApps = " + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n"


def guide(app=None, plan=None, alternative=None):
    base = ".." if app else "."
    heading, pick_text, title = "按应用查看", "选择应用", "安装向导"
    chosen = '<p>选择要安装的应用，查看对应的车机要求、组件版本和来源。也可以先按通用步骤添加应用源。</p>'
    compat_text = "请按应用的发布清单核对车机系统。实际功能还与车型、硬件和固件有关。"
    return_url, return_label = "./index.html#catalog", "浏览应用"
    notes = systems = ""
    if app:
        name = escape(app["name"])
        heading, pick_text, title = "当前应用", "更换应用", app["name"] + " · 安装向导"
        return_url, return_label = f'../apps/{app["id"]}.html', "返回应用详情"
        systems = " ".join(app["mguHmi"])
        hmi = " / ".join(app["mguHmi"])
        chosen = (f'<a class="selected-app" href="{return_url}" data-hmi-link>{app_icon(app, base, False)}'
                  f'<span><strong>{name}</strong><small>v{app["version"]}　·　{hmi}</small></span></a>')
        counts = "".join(f'<li>{source}<span>{len(plan.from_source(key))} 项</span></li>'
                         for key, source in SOURCES.items() if plan.from_source(key))
        if counts:
            chosen += f'<ul class="source-counts">{counts}</ul>'
        compat_text = f'「{name}」的发布清单标注为 {hmi}。请先核对系统再安装。'
        notes = compatibility(app, plan, alternative, base, in_guide=True)
    body = template("guide").substitute(
        ICONS, base=base, systems=systems, notes=notes, compat_text=compat_text,
        chosen=chosen, target_heading=heading, pick_text=pick_text, main_source=source_box("source"),
        release_source=copy_box(GITHUB + "/releases", "发布地址"), runtime=runtime_step(app, plan),
        finish=finish_step(app, base), finish_heading="升级商店并确认版本" if app and app["id"] == "robertn_store" else "安装应用并确认版本",
        related=related(app, plan, base), return_url=return_url, return_label=return_label,
    )
    return frame("instructions", body, title + " · MGU Apps", "核对车机系统，添加来源，在 MGU Store 中安装和更新应用。", base)


def installation(app, plan):
    if app["warning"]:
        return ("安装提醒", '<p>建议等待上游确认修复后再安装。已安装的车友请先查看最新说明。</p>'
                f'<a class="text-link" href="{escape(app["project"])}/releases">查看上游发布记录 {symbol("external")}</a>')
    url = f'../install/{app["id"]}.html'
    sources = [f'<a data-hmi-link href="{url}#{key}">{label}</a>' for key, label in SOURCES.items()
               if key == "source" or plan.from_source(key)]
    text = "、".join(sources)
    mode = '该应用在车机上构建，请等待商店处理完成。' if app.get("build") == "unit" else ""
    steps = (f'<p>停车后，在 MGU Store 中核对{text}。</p><p>{mode}</p>'
             f'<a class="button primary" href="{url}" data-hmi-link>打开安装向导 {symbol("arrow")}</a>')
    return ("在车机上升级" if app["id"] == "robertn_store" else "在车机上安装"), steps


def detail(app, plan, alternative, versions):
    heading, steps = installation(app, plan)
    warning = original = ""
    if app["original"] != app["name"]:
        original = f'<p class="original">{escape(app["original"])}</p>'
    if app["warning"]:
        warning = f'<section class="warning"><h2>暂缓安装</h2><p>{escape(app["warning"])}</p></section>'
    body = template("detail").substitute(
        ICONS, name=escape(app["name"]), original=original, category=app["category"],
        icon=app_icon(app, "..", False), intro=escape(app["intro"]), warning=warning, art=app["art"],
        version=app["version"], method="车机构建" if app.get("build") == "unit" else "预构建包",
        systems=" / ".join(app["mguHmi"]), system_keys=" ".join(app["mguHmi"]), repo=GITHUB,
        notes=compatibility(app, plan, alternative, ".."), versions=versions, favorite=favorite(app, True),
        related=related(app, plan, ".."),
        dependencies=requirements(app, plan), install_heading=heading, steps=steps,
        **{k: escape(app[k]) for k in ("project_name", "source", "project", "local_source")},
    )
    return frame("detail-page", body, app["name"] + " · MGU Apps", app["description"], "..", app)


def generate(doc, output, releases):
    content = read_json(HERE / "content.json")
    apps, rows = collect(doc, content)
    plans, tools = plans_for(apps, {
        "source": {k: row for k, row in rows.items() if row["kind"] == "tool"},
        "runtime": by_id(read_json(ROOT / RUNTIME)["components"]),
        "cockpit": by_id(read_json(ROOT / COCKPIT)["components"]),
    })
    notes = read_json(ROOT / "tools/catalog/changes.zh-CN.json")
    changes = timeline(releases, doc, rows, tools, notes)
    histories = defaultdict(list)
    for record in changes:
        if not record.source:
            histories[record.key].append(record)
    updates = template("updates").substitute(
        ICONS, repo=GITHUB, **update_page(changes, apps, tools, content),
    )
    components = template("components").substitute(
        ICONS, count=len(tools), tools=component_list(tools, apps, plans),
    )
    faq = template("faq").substitute(
        ICONS, repo=GITHUB, main_source=source_box("source"), runtime_source=source_box("runtime"),
        release_source=copy_box(GITHUB + "/releases", "发布地址"),
    )
    pages = {
        "index.html": home(apps, content, changes, histories), "guide.html": guide(),
        "updates.html": frame("updates", updates, "更新中心 · MGU Apps", "查看最新收录、版本变化、组件更新和升级提醒。"),
        "components.html": frame("components", components, "运行组件 · MGU Apps", "按名称或 ID 查找运行组件、版本和来源。"),
        "faq.html": frame("faq", faq, "常见问题 · MGU Apps", "排查 MGU Store 添加来源、安装和更新时遇到的问题。"),
        "choices.js": choices(apps, content),
    }
    for key, app in apps.items():
        alternative = content["alternatives"].get(key)
        other = apps[alternative] if alternative else None
        versions = version_history(app, histories[key], content)
        pages[f"apps/{key}.html"] = detail(app, plans[key], other, versions)
        if not app["warning"]:
            pages[f"install/{key}.html"] = guide(app, plans[key], other)

    for folder in ("apps", "icons", "install"):
        (output / folder).mkdir(exist_ok=True, parents=True)
    shutil.copytree(HERE / "assets", output / "assets", dirs_exist_ok=True)
    for name in ("style.css", "support.css", "updates.css", "library.js", "catalog.js", "support.js", "updates.js"):
        shutil.copyfile(HERE / name, output / name)
    for key, app in apps.items():
        if app["icon_path"]:
            shutil.copyfile(ROOT / app["icon_path"], output / "icons" / f"{key}.png")
    for name, html in pages.items():
        (output / name).write_text(html, encoding="utf-8")
    # 下架或暂缓安装的版本不应继续通过旧的直达链接进入向导。
    for folder in ("apps", "install"):
        for page in (output / folder).glob("*.html"):
            if page.relative_to(output).as_posix() not in pages:
                page.unlink()
    print(f'{len(apps)} 款应用，{len(tools)} 条组件记录，{sum(bool(a["icon_path"]) for a in apps.values())} 个图标，'
          f'{sum(not c.initial for c in changes)} 条更新，发布提交 {doc["commit"][:8]}，预览目录 {output}')


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--catalog", type=Path, help="读取本地已发布的 catalog.json，默认下载线上目录")
    parser.add_argument("--releases", type=Path, help="本地的完整发布列表，默认分页读取 GitHub 公开记录")
    parser.add_argument("--output", type=Path, default=ROOT / ".cache/site", help="静态网站输出目录")
    args = parser.parse_args()
    if args.output.resolve() != (ROOT / ".cache/site").resolve() and args.output.exists():
        if not args.output.is_dir() or any(args.output.iterdir()):
            parser.error("自定义输出目录必须为空，以免覆盖已有文件")
    doc = read_catalog(args.catalog)
    generate(doc, args.output, read_releases(args.releases, doc["commit"]))
