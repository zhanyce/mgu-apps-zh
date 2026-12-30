"""定位主仓库和构建源码，发布时严格使用主仓库记录的源码提交。"""

import argparse
from pathlib import Path
import re
import subprocess
from urllib.parse import quote

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "src"
SOURCE_REPO = "zhanyce/mgu-apps-zh-sources"
SOURCE_URL = f"https://github.com/{SOURCE_REPO}"
MANIFEST = "mgu-repo.json"


def git(root, *args):
    return subprocess.check_output(["git", *args], cwd=root)


def checkout(root=ROOT):
    """防止空子模块目录中的 git 命令沿父目录返回主仓库提交。"""
    source = root / "src"
    if (source.is_symlink() or not (source / ".git").exists()
            or Path(git(source, "rev-parse", "--show-toplevel").decode().strip()).resolve() != source.resolve()
            or not (source / MANIFEST).is_file()):
        raise ValueError("缺少独立源码仓库。请在主仓库执行 git submodule update --init --checkout -- src")
    return git(source, "rev-parse", "HEAD").decode().strip()


def pin(root=ROOT, ref="HEAD"):
    entry = git(root, "ls-tree", ref, "--", "src").decode().strip()
    match = re.fullmatch(r"160000 commit ([a-f0-9]{40})\tsrc", entry)
    if not match:
        raise ValueError(f"主仓库 {ref} 未记录 src 的源码提交")
    return match[1]


def verify(root=ROOT):
    actual = checkout(root)
    expected = pin(root)
    if actual != expected:
        raise ValueError(f"主仓库要求 src 提交 {expected}，当前为 {actual}。请先核对两个仓库的提交")
    if (root / MANIFEST).exists():
        raise ValueError("主仓库仅通过 Releases 提供应用，请移除根目录下的 mgu-repo.json")
    url = git(root, "config", "-f", ".gitmodules", "--get", "submodule.src.url").decode().strip()
    path = git(root, "config", "-f", ".gitmodules", "--get", "submodule.src.path").decode().strip()
    if path != "src" or url != SOURCE_URL + ".git":
        raise ValueError(f"源码仓库地址不符，预期为 {SOURCE_URL}.git")
    if git(root / "src", "status", "--porcelain", "--untracked-files=all"):
        raise ValueError("src 中存在未提交的变更，无法用已记录的提交生成发布目录")
    return actual


def verify_published(root, revision):
    """推送主仓库前，确认固定提交已在公开源码仓库的 main 历史中。"""
    ref = git(root, "ls-remote", "--exit-code", SOURCE_URL + ".git", "refs/heads/main")
    tip = ref.decode().split()[0]
    if tip != revision:
        result = subprocess.run(["git", "merge-base", "--is-ancestor", revision, tip],
                                cwd=root / "src", stderr=subprocess.DEVNULL)
        if result.returncode:
            raise ValueError("未确认源码提交已进入远端 main。请在 src 获取最新 main 并核对提交，再发布主仓库")


def source_url(commit, path, *, raw=False):
    encoded = quote(path)
    if raw:
        return f"https://raw.githubusercontent.com/{SOURCE_REPO}/{commit}/{encoded}"
    kind = "tree" if path.endswith("/") else "blob"
    return f"{SOURCE_URL}/{kind}/{commit}/{encoded}"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--published", action="store_true", help="额外只读检查公开源码分支是否包含此提交")
    args = parser.parse_args()
    try:
        revision = verify()
        print(f"已核对源码仓库 {SOURCE_REPO}，提交 {revision}")
        if args.published:
            verify_published(ROOT, revision)
            print("源码提交已包含在公开 main 分支中")
    except (ValueError, OSError, subprocess.CalledProcessError) as error:
        raise SystemExit(str(error))
