"""在提交前试构建受影响的包，核对实际字库、动态译文和 ID7 接口。"""
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import re
import sys
import subprocess
import tarfile
import tempfile

from build import read_json, unpack
from maintain import components, impact
from workspace import ROOT, SOURCE, MANIFEST, git, pin
from src.tools.build_source_app import validate_templates

# 发布脚本作为独立入口运行，沿用其模块搜索路径和同一套解析器。
sys.path.insert(0, str(ROOT / "tools/catalog"))
from build_catalog import compile_app, dependencies, store_tools
from packages import check_contents, check_modules, relative
from someip import adapt_package


def slots(text):
    return sorted(re.findall(r"\{\d+\}|\$\{[^{}]+\}|%(?:\d+\$)?[sdif]", text))


def translations(recipe):
    return {**recipe.get("translations", {}), **recipe.get("displayTemplates", {})}


def compare_words(recipe, previous, shared, labels):
    validate_templates(recipe.get("displayTemplates", {}))
    words = translations(recipe)
    old = translations(previous)
    changed = {k: v for k, v in words.items() if old.get(k) != v}
    for key, label in changed.items():
        if not isinstance(label, str) or slots(key) != slots(label):
            raise ValueError(f"译文占位符不匹配，{key}")
    # 不跨应用猜测菜单含义。仅对完全相同的原文建议复用，已有译文优先。
    memory = {**shared, **old}
    pending = sorted(set(labels) - words.keys())
    reuse = {k: memory[k] for k in pending if k in memory and slots(k) == slots(memory[k])}
    return dict(reused=sum(old.get(k) == v for k, v in words.items()), edited=len(changed),
                dropped=sorted(old.keys() - words.keys()), suggestions=reuse,
                untranslated=[k for k in pending if k not in reuse])


def check_font(files, recipe, previous):
    # 用实际打包的字库检查，兼容共享 kit、本地字库和归档展开后的覆盖顺序。
    fonts = [name for name in files if name.endswith("javascript/kit/fonts/cjk.json")]
    if not fonts:
        return dict(fontChecked=False)
    font = json.loads(files[fonts[0]][0])
    available = set.intersection(*(set(size["glyphs"]) for size in font["sizes"]))
    words = translations(recipe)
    old = translations(previous)
    words["<title>"] = recipe.get("title", "")
    old["<title>"] = previous.get("title", "")
    missing, introduced = {}, set()
    for k, text in words.items():
        chars = {c for c in text if "\u3400" <= c <= "\u9fff" and c not in available
                 and str(ord(c)) not in available}
        if chars:
            missing[k] = "".join(sorted(chars))
            introduced.update(chars - set(old.get(k, "")))
    return dict(fontChecked=True, missingGlyphs=missing, newGlyphs="".join(sorted(introduced)))


def preview(base, jobs, store, labels=None, selected=()):
    scope = impact(ROOT, base)
    if scope["removed"]:
        raise ValueError(f"存在已移除的组件 {scope['removed']}")
    entries = components(read_json(SOURCE / MANIFEST), 1)
    labels = labels or {}
    if not isinstance(labels, dict) or not all(isinstance(v, list) and all(isinstance(k, str) for k in v)
                                               for v in labels.values()):
        raise ValueError("待译清单应按应用 ID 提供原文数组")
    ids = sorted(set(scope["affected"]) | set(selected) | labels.keys())
    if not ids:
        return dict(components=[], errors=[])
    if set(ids) - entries.keys():
        raise ValueError(f"找不到组件 {sorted(set(ids) - entries.keys())}")
    revision = pin(ROOT, scope["base"])
    prior = components(json.loads(git(SOURCE, "show", f"{revision}:{MANIFEST}")), 1)
    shared = read_json(SOURCE / "sources/zh/zh-CN.json")
    with tempfile.TemporaryDirectory(prefix="mgu-preview-") as folder:
        tmp = Path(folder)
        run = store_tools(tmp, store)
        run("list", tmp / "metadata.json")
        rows = {row["id"]: row for row in read_json(tmp / "metadata.json")}
        if rows.keys() != entries.keys():
            raise ValueError("商店和源码清单的组件 ID 不一致")
        dependencies(entries, rows)
        pack = [k for k in ids if not isinstance(entries[k].get("build"), dict)]
        if pack:
            run("pack", tmp, pack)

        def precheck(key):
            entry, row = entries[key], rows[key]
            dest = tmp / f"{key}@{row['version']}.tgz"
            source = SOURCE / relative(entry["path"])
            review = dict(id=key, version=row["version"])
            recipe, previous = {}, {}
            if entry.get("manifest") == "store-source.json":
                recipe = read_json(source / "store-source.json")
                before = prior.get(key)
                if before and before.get("manifest") == "store-source.json":
                    path = relative(before["path"]) / "store-source.json"
                    previous = json.loads(git(SOURCE, "show", f"{revision}:{path}"))
                review["translation"] = compare_words(recipe, previous, shared, labels.get(key, []))
            if key not in pack:
                compile_app(entry, row, dest, None)
            files = unpack(dest.read_bytes())
            check_contents(files, row)
            if row["kind"] == "app":
                check_modules(files, key)
                if row.get("mguHmi") != ["ID8"]:
                    review["id7"] = sorted(adapt_package(files, row, source))
                if recipe:
                    review.update(check_font(files, recipe, previous))
            return review

        errors, checked = [], []
        with ThreadPoolExecutor(jobs) as pool:
            pending = {key: pool.submit(precheck, key) for key in ids}
            for key, task in pending.items():
                try:
                    item = task.result()
                except (ValueError, KeyError, TypeError, RuntimeError, OSError, tarfile.TarError,
                        subprocess.SubprocessError) as exc:
                    errors.append(f"{key}，{exc}")
                    continue
                checked.append(item)
                if item.get("newGlyphs"):
                    errors.append(f"{key} 新译文缺字 {item['newGlyphs']}")
        return dict(components=checked, errors=errors)
