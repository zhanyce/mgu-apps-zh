"""安装向导、组件查询和应用详情使用相同的来源与版本说明。"""

from collections import defaultdict
from html import escape

from release_spec import REPO
from requirements import COCKPIT, RUNTIME, SOURCES
from symbols import symbol

GITHUB = f"https://github.com/{REPO}"
RAW = f"https://raw.githubusercontent.com/{REPO}/main/"
ADDRESSES = {"source": REPO, "runtime": RAW + RUNTIME, "cockpit": RAW + COCKPIT}


def copy_box(text, label):
    return (f'<div class="copy-box"><code>{escape(text)}</code>'
            f'<button class="icon-btn" data-copy aria-label="复制{escape(label)}">{symbol("copy")}</button></div>')


def source_box(key):
    return copy_box(ADDRESSES[key], "仓库名" if key == "source" else SOURCES[key] + "地址")


def component_link(tool, label=None, prefix="../components.html"):
    title = escape(label or tool.row["title"])
    return f'<a href="{prefix}#{tool.anchor}">{title}</a>'


def capability_note(plan):
    paragraphs = []
    for need, providers in plan.capabilities.items():
        labels = "、".join(component_link(tool) for tool in providers)
        name = "图形渲染能力（renderer）" if need == "renderer" else escape(need)
        paragraphs.append(f'<p class="capability">需要{name}。{labels}均可提供这项能力。'
                          '请按商店提示核对已安装的渲染器和下方列出的组件版本。</p>')
    return "".join(paragraphs)


def requirements(app, plan):
    if not plan.items:
        return '<p>此版本未声明额外的运行组件。</p>' + capability_note(plan)
    items = []
    for source in SOURCES:
        for item in plan.from_source(source):
            tool, row = item.tool, item.tool.row
            key = row["id"]
            indirect = app["id"] not in item.parents
            tag = '<em>间接依赖</em>' if indirect else ""
            causes = []
            for parent, version in item.parents.items():
                title = "应用本身" if parent == app["id"] else "「" + escape(plan.items[parent].tool.row["title"]) + "」"
                causes.append(f"{title}要求 ≥ {version}")
            items.append(
                f'<li><details class="dependency" data-tool="{tool.anchor}"><summary>'
                f'<span class="dep-name">{escape(row["title"])}{tag}'
                f'<small>{key} · {SOURCES[source]}</small></span>'
                f'<span class="version"><span>最低版本</span>{item.minimum}</span>'
                f'<span class="version"><span>源内版本</span>{row["version"]}</span>{symbol("down")}'
                f'</summary><div class="dependency-info"><p>{"。".join(causes)}。</p>'
                f'<p>车机系统　{" / ".join(row.get("mguHmi") or []) or "组件清单未标注，请以商店检查结果为准"}</p>'
                f'<div class="check-version" hidden data-minimum="{item.minimum}" data-current="{row["version"]}" '
                f'data-alternative="{tool.other_version}" data-origin="{SOURCES[source]}">'
                f'<label>已装版本<input type="text" aria-label="{key} 已装版本" placeholder="例如 {item.minimum}" '
                f'maxlength="32" autocomplete="off" spellcheck="false"></label>'
                f'<span role="status"></span></div>'
                f'{component_link(tool, "查看组件和来源")} {symbol("next")}</div></details></li>'
            )
    summary = f'共 {len(items)} 项'
    count = len(items) - len(app["requires"])
    if count:
        summary += f'，含 {count} 项间接依赖'
    return (f'<p class="dep-intro">{summary}。展开可查看依赖关系<span hidden data-version-tip>并对比已装版本</span>。</p>'
            f'{capability_note(plan)}<ul class="dependency-list">{"".join(items)}</ul>'
            '<p class="secondary">最低版本取各项要求中的最高值。源内版本来自本次发布目录。'
            '请在车机的「已安装」中核对实际版本。</p>')


def compatibility(app, plan, alternative, base, in_guide=False):
    notes = []
    if app["note"]:
        notes.append(escape(app["note"]))
    if plan.from_source("cockpit"):
        notes.append('需要 Cockpit+ 专用的 <code>cluster-render</code> 和 <code>waze-on-cluster</code>。'
                     '安装前请核对两个同名组件的来源。')
    elif "cluster-render" in plan.items:
        notes.append('本应用使用标准版 <code>cluster-render</code>。已用 Cockpit+ 时，请先核对渲染器来源。')
    if not notes and not alternative:
        return ""
    links = []
    if alternative:
        directory = "install" if in_guide and not alternative["warning"] else "apps"
        links.append(f'<a data-hmi-link href="{base}/{directory}/{alternative["id"]}.html">'
                     f'改看{escape(alternative["name"])} {symbol("arrow")}</a>')
    if "cluster-render" in plan.items:
        links.append(f'<a href="{base}/faq.html#cockpit">如何区分两种渲染器</a>')
    return ('<div class="compat-note">' + "".join(f"<p>{note}</p>" for note in notes)
            + "".join(links) + "</div>")


def runtime_step(app, plan):
    if app and not plan.items:
        return (requirements(app, plan) +
                '<p>无需为本应用额外添加组件源。若商店提示缺少工具，请核对应用版本和来源。</p>')
    blocks = []
    if app:
        count = len(plan.from_source("source"))
        supplied = f'中文应用源已提供其中 {count} 项。' if count else ""
        action = ('缺少以下来源时，请在「来源 → 添加来源」中逐个输入地址。'
                  if len(plan.items) != count else '无需再添加其他运行组件源。')
        blocks.append(f'<p>{supplied}{action}</p>')
    else:
        blocks.append('<p>先在应用详情中查看「运行组件」。如果缺少 Python、仪表盘渲染器等标准组件，'
                      '请在「来源 → 添加来源」中单独添加下方地址。</p>')
    if not app or plan.from_source("runtime"):
        title = SOURCES["runtime"]
        if app:
            title += f' · {len(plan.from_source("runtime"))} 项'
        blocks.append(f'<h3>{title}</h3>{source_box("runtime")}')
    if not app or plan.from_source("cockpit"):
        body = ('<p>仅供 Cockpit+ 使用。Hyperionism 版和 hiawind 版二选一。'
                '专用渲染器和地图组件与普通版本同名，核对来源后再继续。</p>' + source_box("cockpit"))
        if app:
            blocks.append(f'<div id="cockpit"><h3>Cockpit+ 专用源 · {len(plan.from_source("cockpit"))} 项</h3>{body}</div>')
        else:
            blocks.append(f'<details id="cockpit"><summary>安装 Cockpit+ 时才需要的专用源</summary>{body}</details>')
    blocks.append('<p>选择「设置 → 立即检查」。在「主机工具」中核对组件，按商店提示安装缺失的组件或更新旧版。</p>')
    if app:
        blocks.append(f'<h3>组件版本与来源</h3>{requirements(app, plan)}')
    return "".join(blocks)


def finish_step(app, base):
    name = f'「{escape(app["name"])}」' if app else '目标应用'
    version = f' v{app["version"]}' if app else ''
    items = ['进入「设置 → 立即检查」，等商店刷新完成。']
    if app and app["id"] == "robertn_store":
        items.append(f'确认商店语言字体和商店保护已安装，再从「已安装」打开 MGU Store，核对目标版本{version}后更新。')
    else:
        items.append(f'在「应用商店」中找到{name}，核对版本{version}，选择「安装」。已有旧版时，从「已安装」单独更新。')
    if app and app.get("build") == "unit":
        items.append('此应用在车机上构建。若显示「构建中」，请等商店处理完成。')
    restart = "" if app and app["id"] == "zhanyce_comfort_art" else "若提示「等待重启」，请在停车时按提示重启主机。"
    items.append(f'在「已安装」核对{name}的版本。{restart}')
    if app and app["after"]:
        items.append(escape(app["after"]))
    return ('<ol class="directions">' + "".join(f"<li>{item}</li>" for item in items) + '</ol>'
            f'<a class="text-link" href="{base}/faq.html#failed">安装或更新失败怎么办 {symbol("arrow")}</a>')


def component_list(tools, apps, plans):
    """反向索引用来源和 ID 共同定位，避免把同名的专用组件算入普通应用。"""
    used = defaultdict(list)
    for key, plan in plans.items():
        for item in plan.items.values():
            used[item.tool.anchor].append(key)
    alternatives = defaultdict(list)
    for tool in tools:
        alternatives[tool.row["id"]].append(tool)
    cards = []
    for tool in sorted(tools, key=lambda t: t.row["id"]):
        row = tool.row
        key = row["id"]
        users = used[tool.anchor]
        other = [component_link(t, SOURCES[t.source] + "中的同名组件", "") for t in alternatives[key] if t != tool]
        note = ('<p class="variant">另有' + "、".join(other) + '。请按应用选择来源，版本号大小不能用来区分用途。</p>') if other else ""
        if key == "xu-amap-hud" and any(apps[k]["warning"] for k in users):
            note += '<p class="variant">此引擎对应的高德抬头显示增强版本有已知问题，请暂缓安装。</p>'
        requirements = []
        for dep, minimum in row.get("requires", {}).items():
            # 配套工具可能来自中文源，却依赖专用源。先看实际引用它的应用。
            candidates = {plans[k].items[dep].tool.anchor for k in users}
            available = [candidate for candidate in alternatives[dep]
                         if not candidates or candidate.anchor in candidates]
            if not available:
                raise ValueError(f"{key} 的依赖 {dep} 没有可用来源")
            requirements.extend(component_link(t, f'{dep} ≥ {minimum}', "") for t in available)
        extra = f'<p>依赖组件　{"、".join(requirements)}</p>' if requirements else ""
        if row.get("mguNeeds"):
            extra += f'<p>还需要提供 {escape("、".join(row["mguNeeds"]))} 能力的工具。</p>'
        if row.get("mguProvides"):
            extra += f'<p>提供 {escape(row["mguProvides"])} 能力。</p>'
        if users:
            app_links = "".join(f'<a href="apps/{k}.html#requirements">{escape(apps[k]["name"])}</a>' for k in users)
            extra += (f'<details class="used-by"><summary>查看依赖此组件的 {len(users)} 款应用</summary>'
                      f'<div>{app_links}</div></details>')
        hmi = " / ".join(row.get("mguHmi") or []) or "清单未标注，请以商店检查结果为准"
        cards.append(
            f'<details id="{tool.anchor}" class="lookup" data-filter="{tool.source}" '
            f'data-terms="{escape(row["title"] + " " + key + " " + SOURCES[tool.source] + " " + row.get("description", ""))}">'
            f'<summary><span class="tool-name">{escape(row["title"])}<small>{key}</small></span>'
            f'<span class="source-name">{SOURCES[tool.source]}</span><span class="tool-version">v{row["version"]}</span>'
            f'{symbol("down")}</summary><div class="answer">{note}'
            f'<p>{escape(row.get("description", ""))}</p><p>车机系统　{hmi}</p>{extra}'
            f'<p>添加{SOURCES[tool.source]}</p>{source_box(tool.source)}'
            f'<a class="text-link" href="guide.html#{tool.source}">查看添加步骤 {symbol("arrow")}</a></div></details>'
        )
    return "".join(cards)
