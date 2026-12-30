"""根据已检出的源码提交生成或核对中文应用目录。"""

import argparse
import re
import sys
from urllib.parse import unquote

from workspace import ROOT, SOURCE, SOURCE_REPO, MANIFEST, checkout, source_url

# 构建器保留原始相对路径和内容，避免迁移改变现有应用的构建指纹。
if not (SOURCE / "tools/build.py").is_file():
    raise SystemExit("请先在主仓库执行 git submodule update --init --checkout -- src")
sys.path.insert(0, str(ROOT))
from src.tools.build import (UPSTREAM_TABLE_END, UPSTREAM_TABLE_START, VERSION, clean_script,
                             directory, encode, original_title, pack, read_json, remove_promotion_rows,
                             require_build_url, unpack, update_json, upstream_table, validate, write)


def source_links(text, commit):
    """更新正文、图标及生成表格的源码链接，保留行号和锚点。"""
    pattern = (r'(?P<prefix>\]\(|href="|src=")'
               rf'(?:https://(?:github\.com/{re.escape(SOURCE_REPO)}/(?:tree|blob)|'
               rf'raw\.githubusercontent\.com/{re.escape(SOURCE_REPO)})/[0-9a-f]{{40}}/)?'
               r'(?P<path>sources/[^"\s)#]+)')

    def replace(match):
        path = unquote(match["path"])
        if not (SOURCE / path).exists():
            raise ValueError(f"源码链接不存在 {path}")
        url = source_url(commit, path, raw=match["prefix"] == 'src="')
        return match["prefix"] + url

    return re.sub(pattern, replace, text).encode()


def readme_with_upstream_table(apps, source):
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    before, start, current = readme.partition(UPSTREAM_TABLE_START)
    _, end, after = current.partition(UPSTREAM_TABLE_END)
    if not start or not end:
        raise ValueError("README.md 缺少上游仓库表的起止标记")
    table = upstream_table(apps, source)
    return f"{before}{start}\n\n{table}\n\n{end}{after}"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("index", "check"))
    args = parser.parse_args()
    commit = checkout()
    apps = read_json(ROOT / "data/apps.json")
    entries = read_json(SOURCE / MANIFEST)["components"]
    source = {entry["id"]: entry for entry in entries if entry["kind"] == "app"}
    documents = {
        "APPS.md": directory(apps, source).decode().replace("本仓库中的源码", "对应版本的源码"),
        "README.md": readme_with_upstream_table(apps, source),
    }
    for name, text in documents.items():
        path = ROOT / name
        content = source_links(text, commit)
        if path.read_bytes() == content:
            continue
        if args.action == "index":
            write(path, content)
        else:
            raise SystemExit(f"{name} 与当前源码提交不一致，请运行 python3 tools/build.py index")
    print(f"{len(apps)} 款源码应用，源码提交 {commit[:12]}")


if __name__ == "__main__":
    main()
