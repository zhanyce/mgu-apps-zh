"""为更新中心、应用详情和首页生成同一组版本信息。"""

from collections import Counter
from datetime import datetime
from html import escape
from itertools import groupby

from history import BEIJING, snapshot
from install import GITHUB
from requirements import RUNTIME, COCKPIT, SOURCES
from symbols import app_icon, favorite, symbol

LABELS = {"new": "新收录", "updated": "应用更新", "tool": "运行组件"}


def release_link(batch):
    url = f"{GITHUB}/releases/tag/{batch.tag}" if batch.tag else f"{GITHUB}/commit/{batch.commit}"
    return f'<a class="batch" href="{url}">{batch.name} {symbol("external")}</a>'


def notice(record, content):
    key = f"{record.key}@{record.version}"
    warning = content["warnings"].get(key)
    upgrade = content["upgrades"].get(key)
    if not warning and not upgrade:
        return ""
    label = "暂缓安装" if warning else ("安装前" if not record.previous else "升级提示")
    return (f'<p class="change-notice{" danger" if warning else ""}">'
            f'{symbol("alert")}<span><strong>{label}</strong>{escape(warning or upgrade)}</span></p>')


def version_history(app, records, content):
    items = []
    for record in records:
        batch = record.batch
        stamp = datetime.fromtimestamp(batch.stamp, BEIJING)
        label = "首批收录" if record.initial else ("新收录" if not record.previous else "")
        summary = f'<p>{escape(record.summary)}</p>' if record.summary else ""
        items.append(
            f'<li id="v-{record.version}"><div class="version-line"><strong>v{record.version}</strong>'
            f'<time datetime="{stamp.isoformat()}">{stamp:%Y-%m-%d %H:%M}</time>'
            f'{release_link(batch)}</div>{f"<small>{label}</small>" if label else ""}'
            f'{summary}{notice(record, content)}</li>'
        )
    older = ""
    if len(items) > 1:
        older = (f'<details class="past-versions"><summary>历史版本（{len(items)-1}）{symbol("down")}</summary>'
                 f'<ol>{"".join(items[1:])}</ol></details>')
    return (f'<section id="versions"><h2>版本记录<span>{escape(app["name"])} · 北京时间</span></h2>'
            f'<ol>{items[0]}</ol>{older}'
            f'<a class="text-link" href="../updates.html">查看全部更新 {symbol("arrow")}</a></section>')


def home_picks(changes, apps, kind):
    result = {}
    for record in changes:
        if record.initial or record.kind != kind or record.key in result:
            continue
        app, day = apps[record.key], record.batch.date
        tag = "暂缓安装" if app["warning"] else f"{day.month} 月 {day.day} 日"
        result[record.key] = (
            f'<a class="recent" href="apps/{record.key}.html">{app_icon(app)}'
            f'<div><h3>{escape(app["name"])}</h3><p>v{record.version} · {tag}</p></div></a>'
        )
        if len(result) == 4:
            break
    return "".join(result.values())


def reminders(apps):
    links = []
    for app in sorted(apps.values(), key=lambda a: not a["warning"]):
        warning, upgrade = app["warning"], app["upgrade"]
        if not warning and not upgrade:
            continue
        badge = '<em>暂缓安装</em>' if warning else ""
        prefix = "apps" if warning else "install"
        links.append(
            f'<a href="{prefix}/{app["id"]}.html"><strong>{escape(app["name"])}{badge}'
            f'{symbol("next")}</strong><span>{escape(warning or upgrade)}</span></a>'
        )
    if not links:
        return ""
    return (f'<details class="support-box reminders" open><summary>{symbol("alert")}升级提醒'
            f'<span>{len(links)} 项</span>{symbol("down")}</summary>{"".join(links)}</details>')


def change_row(record, apps, tools, content):
    key, version, source = record.key, record.version, record.source
    terms = key
    note = record.summary
    flag = button = ""
    previous = f"{record.previous} → " if record.previous else ""
    target = f"apps/{key}.html"
    if not source:
        app = apps[key]
        name, icon = app["name"], app_icon(app)
        if record.kind == "new":
            note = content["introductions"].get(f"{key}@{version}", note)
        terms += " " + app["original"] + " " + app["reading"] + " " + app["keywords"]
        flag = notice(record, content)
        button = favorite(app)
        versions = (f'<a class="change-version" href="{target}#v-{version}" '
                    f'aria-label="查看{escape(name)} {version} 的版本记录">{previous}{version}</a>')
    else:
        icon = f'<span class="app-icon tool-icon">{symbol("layers")}</span>'
        if tool := tools.get((source, key)):
            name = tool.row.get("title") or key
            target = f"components.html#{tool.anchor}"
        else:
            # 已迁移的组件保留当时来源，不能链接到当前同名的另一个版本。
            path = COCKPIT if source == "cockpit" else RUNTIME
            target = f"{GITHUB}/blob/{record.batch.commit}/{path}"
            name = snapshot(record.batch.commit, path)[key].get("title") or key
        note = " · ".join(part for part in (SOURCES[source], key, note) if part)
        versions = f'<span class="change-version">{previous}{version}</span>'
    description = f'<p>{escape(note)}</p>' if note else ""
    return (
        f'<li class="change-row" data-kind="{record.kind}" data-key="{key}" '
        f'data-stamp="{record.batch.stamp}" data-terms="{escape(terms)}">'
        f'{icon}<div class="change-body"><div class="change-line">'
        f'<h3><a href="{target}">{escape(name)}</a></h3>'
        f'<small>{LABELS[record.kind]}</small>{versions}</div>{description}{flag}</div>{button}</li>'
    )


def update_days(days, apps, tools, content):
    index = {(t.source, t.row["id"]): t for t in tools}
    result = []
    for date, records in days.items():
        batches = list(dict.fromkeys(c.batch for c in records))
        source = release_link(batches[0]) if len(batches) == 1 else (
            f'<details class="day-batches"><summary>当日 {len(batches)} 次发布 {symbol("down")}</summary>'
            f'<div>{"".join(map(release_link, batches))}</div></details>'
        )
        ordered = sorted(records, key=lambda c: list(LABELS).index(c.kind))
        rows = "".join(change_row(c, apps, index, content) for c in ordered)
        result.append(
            f'<section class="update-day" data-date="{date}"><div class="date-line">'
            f'<h2><time datetime="{date}">{date.month} 月 {date.day} 日</time>'
            f'<span>{date.year} 年</span></h2>{source}</div><ul>{rows}</ul>'
            f'<button type="button" class="day-more" hidden>展开当天其余更新 {symbol("down")}</button></section>'
        )
    return "\n".join(result)


def update_page(changes, apps, tools, content):
    days = {date: list(group) for date, group in groupby(
        (c for c in changes if not c.initial), key=lambda c: c.batch.date)}
    latest = changes[0].batch
    counts = Counter(kind for kind, _, _ in {(c.kind, c.source, c.key) for c in days.get(latest.date, [])})
    categories = "".join(
        f'<button type="button" data-kind="{key}" aria-pressed="{str(not key).lower()}">'
        f'{label}<span></span></button>' for key, label in {"": "全部", **LABELS}.items()
    )
    return dict(
        stamp=latest.stamp, date=f"{latest.date.month} 月 {latest.date.day} 日",
        added=counts["new"], changed=counts["updated"], components=counts["tool"],
        days=update_days(days, apps, tools, content), filters=categories, reminders=reminders(apps),
    )
