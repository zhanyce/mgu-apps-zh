"""MGU Store 在车机上调用上游构建脚本，生成所选的中文应用。"""

import argparse
import json
import os
import re
import runpy
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from build import clean_script, encode, pack, read_json, remove_promotion_rows, unpack, update_json


BUNDLE = "store-files.tar.gz"


def bundle_files(archive):
    # unpack 拒绝绝对路径、上级目录、重复成员和链接。只接受 Git 普通文件。
    files = unpack(archive.read_bytes())
    for name, (_, mode) in files.items():
        path = Path(name)
        if (not path.parts or "\\" in name or mode not in (0o644, 0o755)
                or {".git", "oap-sdk", "node_modules", ".font-cache", BUNDLE} & set(path.parts)
                or path.suffix in (".tgz", ".mgu") or path.match("diagnostic-*.ru.json")):
            raise ValueError(f"无效的源码归档成员 {archive} / {name}")
    return files


def expand_sources(projects):
    # 只在商店为本次应用创建的临时目录中展开，不能把归档本身打入安装包。
    for archive in sorted(projects.rglob(BUNDLE)):
        for name, (data, mode) in bundle_files(archive).items():
            target = archive.parent / name
            if target.resolve() != archive.parent.resolve() / name:
                raise ValueError(f"源码路径含链接 {target}")
            target.parent.mkdir(parents=True, exist_ok=True)
            with target.open("xb") as file:
                file.write(data)
            target.chmod(mode)
        archive.unlink()


def build_from_checkout(args, recipe):
    # 整个仓库存在时模拟按应用下载。不要在工作副本里解包或改写上游源码。
    entries = read_json(Path("mgu-repo.json"))["components"]
    entry = next(e for e in entries if e["id"] == args.id)
    build = entry["build"]
    if args.directory.resolve() != Path(entry["path"]).resolve():
        raise ValueError("构建目录与应用清单不符")
    paths = [entry["path"], *build["shared"], build["python"]]
    if build.get("sdk") and Path(build["sdk"]).is_dir():
        paths.append(build["sdk"])
    with tempfile.TemporaryDirectory(prefix="mgu-checkout-") as tmp:
        for rel in paths:
            source = Path(rel)
            if source.is_absolute() or ".." in source.parts:
                raise ValueError(f"无效的构建输入 {rel}")
            target = Path(tmp) / source
            if source.is_dir():
                shutil.copytree(source, target, dirs_exist_ok=True)
            else:
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(source, target)
        command = [sys.executable, build["python"], entry["path"], args.id, args.version]
        env = os.environ.copy()
        if args.preview:
            command.append("--preview")
        else:
            env["MGU_OUT"] = str(Path(env["MGU_OUT"]).resolve())
        subprocess.run(command, cwd=tmp, env=env, check=True)
        if args.preview:
            out = Path(recipe["kit"]) / "dist" / args.id
            shutil.copytree(Path(tmp) / out, out, dirs_exist_ok=True)
            print(f"离线预览目录 {out}")


def validate_templates(templates):
    if not isinstance(templates, dict):
        raise ValueError("界面动态译文需要使用对象")
    slots = re.compile(r"\{([0-9]+)\}")
    for key, label in templates.items():
        names = slots.findall(key)
        if (not isinstance(label, str) or not names or len(set(names)) != len(names)
                or sorted(names) != sorted(slots.findall(label)) or key.strip() != key
                or not re.search(r"[A-Za-z]", slots.sub("", key)) or re.search(r"\}\{", key)):
            raise ValueError(f"界面动态译文的占位符无效：{key}")


def localize_kit(kit, source, app_id, edits, templates, translate_literal, preserve_credits=False):
    runtime = kit / "runtime"
    locales = runtime / "locales"
    locales.mkdir(exist_ok=True)
    zh = locales / "zh-CN.json"
    shared = read_json(source / "zh-CN.json")
    words = {**shared, **(read_json(zh) if zh.exists() else {}), **edits}
    zh.write_bytes(encode(words))
    scoped = locales / "apps" / app_id / "zh-CN.json"
    if scoped.is_file():
        localized = read_json(scoped)
        target = localized.get("words", localized)
        target.update(edits)
        scoped.write_bytes(encode(localized))
    rows = "".join(f"{english}\t{label}\n" for english, label in words.items()
                   if not any(c in english or c in label for c in "\n\r\t"))
    (locales / "zh-CN.tsv").write_text(rows, encoding="utf-8")
    fonts = runtime / "fonts"
    fonts.mkdir(exist_ok=True)
    for name in ("cjk.json", "OFL-NotoSansSC.txt"):
        if not (fonts / name).is_file():
            shutil.copyfile(source / name, fonts / name)
    credit = kit / "localization/credit.zh-CN.json"
    credit.parent.mkdir(exist_ok=True)
    if not preserve_credits or not credit.is_file():
        credit.write_bytes(encode(dict(settingsTitle="", settingsLink="", corner="", comment=[])))
    if templates or translate_literal:
        validate_templates(templates)
        shutil.copyfile(source / "display-templates.js", runtime / "display-templates.js")
        (runtime / "display-templates.json").write_bytes(encode(templates))
        with (runtime / "i18n.js").open("a", encoding="utf-8") as script:
            script.write("\nrequire('./display-templates').configure(module.exports, "
                         "require('./display-templates.json')"
                         + (", require('./display-literal.json')" if translate_literal else "") + ");\n")
    if translate_literal:
        (runtime / "display-literal.json").write_bytes(encode(edits))
        for name in ("canvas.js", "record.js"):
            file = runtime / name
            code = file.read_text(encoding="utf-8")
            old = "opts.literal ? String(str) : t(str)"
            imported = "const { t } = require('./i18n');"
            if code.count(old) != 2 or code.count(imported) != 1:
                raise ValueError(f"{kit.name} 的 {name} 文字绘制实现已更新，需要复核中文译文")
            code = code.replace(imported, "const { t, tLiteral } = require('./i18n');")
            file.write_text(code.replace(old, "opts.literal ? tLiteral(str) : t(str)"), encoding="utf-8")


def shared_kit_dirs(recipe):
    for key in recipe.get("sharedKit", []):
        if not re.fullmatch(r"[a-f0-9]{20}", key):
            raise ValueError(f"无效的共享目录 {key}")
        yield Path("sources/shared") / key


def prepare_kit(recipe, kit, path):
    # MGU Store 只下载当前应用声明的目录。先复制再汉化，避免修改共享源文件。
    for folder in shared_kit_dirs(recipe):
        shutil.copytree(folder, kit, dirs_exist_ok=True)
    # 将仪表图片按文件名合并存储，使单个应用的下载文件数保持在商店限制内。
    if recipe.get("hudPictures") == "hud-pictures.json":
        pictures = path / "hud/pictures"
        pictures.mkdir(parents=True, exist_ok=True)
        for name, data in read_json(path / "hud-pictures.json").items():
            if not re.fullmatch(r"[a-zA-Z0-9_.-]+\.json", name):
                raise ValueError(f"无效的仪表图片名称 {name}")
            (pictures / name).write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")),
                                         encoding="utf-8")


def build_kit(recipe, store_dir, app_id, preview, output=None):
    root = Path(recipe["kit"])
    path = root / "apps" / app_id
    if path.resolve() != store_dir.resolve():
        path.parent.mkdir(parents=True, exist_ok=True)
        shutil.copytree(store_dir, path, dirs_exist_ok=True)
    spec_file = path / "app.json"
    spec = read_json(spec_file)
    if spec["version"] != recipe["upstreamVersion"]:
        raise ValueError(f"{app_id} 的上游版本与清单不符")
    spec["id"] = app_id
    edits = recipe.get("translations", {})
    widget = spec.get("startWidget")
    if widget and widget.get("name") in edits:
        widget["name"] = edits[widget["name"]]
    spec_file.write_bytes(encode(spec))
    kit = root / recipe.get("kitDirectory", "kit")
    prepare_kit(recipe, kit, path)
    localize_kit(kit, Path("sources/zh"), app_id, edits,
                 recipe.get("displayTemplates", {}),
                 recipe.get("translateLiteral", False), recipe.get("preserveCredits", False))
    command = [sys.executable, recipe.get("buildScript", "kit/tools/build.py"), "--language", "zh-CN"]
    command.extend(recipe.get("buildOptions", []))
    if preview:
        command.append("--preview-only")
    command.append(app_id)
    env = os.environ.copy()
    if output is not None:
        output.mkdir()
        env["MGU_OUT"] = str(output)
    subprocess.run(command, cwd=root, env=env, check=True)
    if preview:
        return None
    matching = [archive for directory in (root / "dist", output)
                for archive in directory.glob(f"{app_id}@*.tgz")]
    if len(matching) != 1:
        raise ValueError(f"{app_id} 的上游构建未生成唯一安装包")
    stage = root / "dist" / app_id
    widgets = {}
    if "widgetBuilder" in recipe:
        path = runpy.run_path(recipe["widgetBuilder"])["package_widget"](stage)
        widgets = {
            item.relative_to(path.parent).as_posix(): (item.read_bytes(), 0o644)
            for item in path.rglob("*") if item.is_file()
        }
    return matching[0], widgets


def build_browser(recipe, store_dir, app_id, temporary):
    root = Path(recipe["kit"]).resolve()
    output = temporary / "browser"
    upstream = recipe["upstreamVersion"]
    command = [sys.executable, str(Path(recipe["browserBuilder"]).resolve()),
               "--app", app_id, "--version", upstream,
               "--source", str(store_dir.resolve().relative_to(root))]
    subprocess.run(command, cwd=root, env={**os.environ, "MGU_OUT": str(output)}, check=True)
    return output / f"{app_id}@{upstream}.tgz", {}


def finalize(archive, widgets, recipe, app_id, version):
    files = unpack(archive.read_bytes())
    prefix = next(path[:-len("rhmiData/application.json")]
                  for path in files if path.endswith("/rhmiData/application.json") or path == "rhmiData/application.json")
    files.update({prefix + name: data for name, data in widgets.items()})
    legal = Path(recipe["kit"])
    for name in ("LICENSE", "LICENSE.md", "LICENSE.txt", "LICENSE.MIT", "COPYING",
                 "NOTICE", "NOTICE.md", "NOTICE.zh-CN.md", "CREDITS.md", "TRADEMARKS.md",
                 "THIRD_PARTY_LICENSES", "THIRD_PARTY_NOTICES.md"):
        if (legal / name).is_file():
            files.setdefault(prefix + "licenses/" + name, ((legal / name).read_bytes(), 0o644))
    files.setdefault(prefix + "licenses/NOTICE.shared.zh-CN.md",
                     (Path("sources/zh/NOTICE.zh-CN.md").read_bytes(), 0o644))
    package = read_version(files[prefix + "package.json"][0], app_id, recipe["upstreamVersion"])
    rhmi = json.loads(files[prefix + "rhmiData/application.json"][0])
    if rhmi["application"]["name"] != app_id or rhmi["application"]["version"] != package["version"]:
        raise ValueError(f"{app_id} 的车机清单与生成包不符")
    package.update(version=version, description=recipe["description"])
    if "license" in recipe:
        package["license"] = recipe["license"]
    if "startType" in recipe:
        package["mguAppStartType"] = recipe["startType"]
    files[prefix + "package.json"] = (encode(package), 0o644)
    preserve_credits = recipe.get("preserveCredits", False)
    for name, (raw, mode) in list(files.items()):
        # 部分上游会复制应用目录内的 JSON，安装包中只保留原有应用字段。
        if name == prefix + "javascript/store-source.json":
            files[name] = (encode({k: v for k, v in recipe.items() if k not in ("sharedKit", "hudPictures")}), mode)
        elif name in (prefix + "rhmiData/application.json", prefix + "rhmiDataStartWidget/application.json"):
            update_json(files, name, lambda d: d["application"].update(version=version))
        elif name in (prefix + "npm-shrinkwrap.json", prefix + "javascript/kit/app-spec.json"):
            update_json(files, name, lambda d: d.update(version=version))
        elif preserve_credits:
            continue
        elif name.endswith("/uiDescription.json"):
            remove_promotion_rows(files, name)
        elif "/texts/" in name and name.endswith(".json"):
            original = json.loads(raw)
            strings = {k: v for k, v in original.items() if "_CN_CREDITS_" not in k}
            if strings != original:
                files[name] = (encode(strings), mode)
        elif name.endswith("/kit/locale.json"):
            locale = json.loads(raw)
            for key in ("credit", "credits"):
                locale.pop(key, None)
            files[name] = (encode(locale), mode)
        elif name.startswith(prefix + "javascript/") and name.endswith(".js"):
            files[name] = (clean_script(name, raw, app_id), mode)
    return pack(files)


def read_version(raw, app_id, upstream):
    package = json.loads(raw)
    versions = re.escape(upstream) + r"(?:-zh\.cn\.\d+)?"
    if package["name"] != app_id or not re.fullmatch(versions, package["version"], re.I):
        raise ValueError(f"{app_id} 的上游安装包标识或版本不符")
    return package


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("id")
    parser.add_argument("version")
    parser.add_argument("--preview", action="store_true")
    args = parser.parse_args()
    recipe = read_json(args.directory / "store-source.json")
    if (recipe["id"], recipe["version"]) != (args.id, args.version):
        parser.error("应用 ID 或版本与 MGU Store 的来源清单不符")
    if Path("mgu-repo.json").is_file():
        return build_from_checkout(args, recipe)
    expand_sources(Path("sources/projects"))
    if args.preview:
        if recipe.get("browserBuilder"):
            parser.error("浏览器预览需使用原项目的运行组件")
        build_kit(recipe, args.directory, args.id, True)
        return
    output = Path(os.environ["MGU_OUT"])
    with tempfile.TemporaryDirectory(prefix="mgu-app-build-") as tmp:
        if recipe.get("browserBuilder"):
            archive, widgets = build_browser(recipe, args.directory, args.id, Path(tmp))
        else:
            archive, widgets = build_kit(recipe, args.directory, args.id, False, Path(tmp) / "kit")
        (output / f"{args.id}@{args.version}.tgz").write_bytes(
            finalize(archive, widgets, recipe, args.id, args.version))


if __name__ == "__main__":
    main()
