"""页面共用的线条图标和应用图标。"""

from html import escape

PATHS = {
    "star": "m12 2 3.04 6.2 6.86 1-4.96 4.84 1.17 6.83L12 17.65l-6.11 3.22 1.17-6.83L2.1 9.2l6.86-1Z",
    "clock": "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM12 6v6l4 2",
    "plus": "M12 5v14M5 12h14",
    "close": "m6 6 12 12M18 6 6 18",
    "menu": "M3 6h18M3 12h18M3 18h18",
    "search": "M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0Zm-2.2 5.3L21 21",
    "external": "M6 18 18 6M7 6h11v11",
    "back": "M20 12H4m7-7-7 7 7 7",
    "arrow": "M4 12h16m-7-7 7 7-7 7",
    "next": "m9 6 6 6-6 6",
    "down": "m6 9 6 6 6-6",
    "filter": "M2 6h5m4 0h11M2 18h11m4 0h5M11 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0Zm6 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z",
    "sort": "M3 6h12M3 12h8M3 18h4M18 5v15m-4-4 4 4 4-4",
    "info": "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 11v6M12 7v.5",
    "alert": "M10.3 4a2 2 0 0 1 3.4 0L22 18a2 2 0 0 1-1.7 3H3.7A2 2 0 0 1 2 18ZM12 9v5m0 3v.2",
    "check": "m4 12 5 5L20 6",
    "layers": "m12 3 10 5-10 5L2 8Zm-10 9 10 5 10-5M2 16l10 5 10-5",
    "help": "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM9 9a3 3 0 1 1 4.6 2.5c-.8.5-1.6 1-1.6 2.5M12 17v.15",
    "screen": "M4 4h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V6q0-2 2-2Zm4 17h8m-4-3v3",
    "copy": "M9 9h12v12H9zM5 15H3V3h12v2",
    "share": "m10 13 4-4m-6 1-2 2a5 5 0 0 0 7 7l2-2m1-3 2-2a5 5 0 0 0-7-7L9 7",
    "全部": "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
    "驾驶": "M3 13a9 9 0 1 1 18 0 9 9 0 0 1-18 0Zm0-1h6l3 3 3-3h6m-9 3v7m-8-7 5 2 1 4m10-6-5 2-1 4",
    "座舱": "M5 19a9 9 0 1 1 14 0Z M12 15l4-6m-10 3h1m5-5v1m5 4h1",
    "出行": "m3 10 18-7-7 18-3-8z",
    "娱乐": "M9 17V5l11-2v12M9 9l11-2M9 17a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm11-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
    "诊断": "M2 13h5l3-9 4 16 3-10 2 3h3",
    "系统": "M9 2h6l.5 3 2.5 1.5L21 6l2 5-3 2v2l1 2-4 4-3-2h-4l-3 2-4-4 1-2v-2l-3-2 2-5 3 .5L8.5 5Z M15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0Z",
}


def symbol(name):
    return (f'<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" '
            f'stroke="currentColor" stroke-width="1.8" stroke-linecap="round" '
            f'stroke-linejoin="round"><path d="{PATHS[name]}"/></svg>')


ICONS = {key: symbol(key) for key in PATHS}
ICONS["github"] = (
    '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">'
    '<path d="M12 .7a11.6 11.6 0 0 0-3.66 22.62c.58.1.79-.25.79-.56v-2.15c-3.23.7-3.91-1.37-3.91-1.37-.53-1.34-1.29-1.7-1.29-1.7-1.05-.72.08-.7.08-.7 1.17.08 1.78 1.2 1.78 1.2 1.04 1.78 2.73 1.27 3.4.97.1-.76.4-1.27.74-1.57-2.58-.29-5.29-1.29-5.29-5.72 0-1.27.45-2.3 1.2-3.11-.12-.3-.52-1.48.11-3.07 0 0 .98-.31 3.2 1.19a11.25 11.25 0 0 1 5.82 0c2.22-1.5 3.2-1.19 3.2-1.19.63 1.59.23 2.77.11 3.07.75.81 1.2 1.84 1.2 3.11 0 4.45-2.72 5.42-5.31 5.71.42.36.79 1.06.79 2.14v3.17c0 .31.21.67.8.56A11.6 11.6 0 0 0 12 .7Z"/></svg>'
)


def app_icon(app, base=".", lazy=True):
    if not app["icon_path"]:
        return f'<span class="app-icon fallback">{symbol(app["category"])}</span>'
    loading = 'loading="lazy"' if lazy else 'fetchpriority="high"'
    return (f'<img class="app-icon" src="{base}/icons/{app["id"]}.png" '
            f'width="64" height="64" alt="" {loading}>')


def favorite(app, label=False):
    text = "<span>收藏</span>" if label else ""
    return (f'<button class="favorite" type="button" hidden data-save="{app["id"]}" '
            f'aria-pressed="false" aria-label="收藏{escape(app["name"])}">{symbol("star")}{text}</button>')
