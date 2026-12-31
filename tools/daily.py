"""日常维护入口。扫描、试构建、检查、线上复核分开执行，不提交或推送。"""
import argparse
from concurrent.futures import ThreadPoolExecutor
import os
from pathlib import Path
import subprocess
import sys
import tarfile
import time

import upstream
from build import read_json
from workspace import ROOT, git, pin

CACHE = ROOT / ".cache/daily"


def workers(value):
    count = int(value)
    if not 1 <= count <= 12:
        raise argparse.ArgumentTypeError("并发数应在 1 至 12 之间")
    return count


def run_check(command):
    start = time.perf_counter()
    result = subprocess.run(command, cwd=ROOT, env=dict(os.environ, PYTHONDONTWRITEBYTECODE="1"),
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    return dict(command=list(map(str, command)), seconds=round(time.perf_counter() - start, 3),
                code=result.returncode, log=result.stdout.strip())


def check(args):
    py = [sys.executable, "-B"]
    base = git(ROOT, "rev-parse", "--verify", "--end-of-options", args.base + "^{commit}").decode().strip()
    tasks = [
        [*py, "tools/build.py", "check"],
        [*py, "tools/check_source_repo.py"],
        [*py, "tools/test_maintain.py"],
        [*py, "tools/test_daily.py"],
        ["node", "tools/catalog/test_store.js"],
        *[[*py, f"tools/catalog/test_{test}.py"] for test in ("catalog", "modules", "someip")],
        [*py, "tools/maintain.py", "capacity", "--catalog", args.catalog],
        ["git", "diff", "--check", base, "--"],
        ["git", "-C", "src", "diff", "--check", pin(ROOT, base), "--"],
    ]
    if args.releases:
        tasks.append([*py, "site/test_site.py", "--catalog", args.catalog, "--releases", args.releases])
    results = []
    # 索引生成会改写两个文件，必须先完成，再并行执行只读检查。
    if args.index:
        results.append(run_check([*py, "tools/build.py", "index"]))
    if not results or results[0]["code"] == 0:
        with ThreadPoolExecutor(args.jobs) as pool:
            results.extend(pool.map(run_check, tasks))
    errors = [" ".join(r["command"]) + "\n" + r["log"][-1600:] for r in results if r["code"]]
    return dict(checks=results, errors=errors)


def parse(argv):
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    scan = commands.add_parser("scan", help="核对上游提交、标签、应用清单和新仓库")
    scan.add_argument("--cache", type=Path, default=CACHE / "upstream")
    scan.add_argument("--candidates", type=Path, help="用已有 GitHub 搜索结果（仓库名数组）替代本次搜索")
    scan.add_argument("--days", type=int, default=7, help="搜索最近多少天有提交的项目")
    runtime = commands.add_parser("runtime", help="核对两个运行源的近期正式发布附件")
    runtime.add_argument("--current-only", action="store_true", help="只查看现有下载地址和文件大小")
    timing = commands.add_parser("timing", help="分别统计 GitHub Actions 作业等待及执行时间")
    timing.add_argument("--run", type=int, action="append", required=True, help="工作流运行编号，可重复")
    preview = commands.add_parser("preview", help="在临时目录试构建，复核依赖、译文、字形和 ID7 接口")
    preview.add_argument("--labels", type=Path, help="按应用 ID 分组的待译文本数组")
    preview.add_argument("--id", action="append", default=[], help="额外复核的组件，可重复")
    tests = commands.add_parser("check", help="并行执行仓库原有检查和新增工具测试")
    tests.add_argument("--index", action="store_true", help="检查前先更新本地 APPS.md 和 README.md")
    tests.add_argument("--catalog", type=Path, required=True, help="用于容量检查的目录")
    tests.add_argument("--releases", type=Path, help="提供发布历史时同时运行网站测试")
    verify = commands.add_parser("verify", help="从公开入口校验目录、运行组件、新包和网站")
    verify.add_argument("--previous", type=Path, required=True, help="更新前保存的线上目录")
    verify.add_argument("--expected", type=Path, required=True, help="候选目录，无变化时传入原目录")
    for sub in (preview, tests, verify):
        sub.add_argument("--base", default="HEAD" if sub != verify else None, required=sub == verify,
                         help="修改前的主仓库提交")
    for sub in (preview, verify):
        sub.add_argument("--store-js", type=Path, help="复用本地商店解析器，仍核对固定摘要")
    for sub in (scan, runtime, preview, tests, verify, timing):
        if sub != timing:
            sub.add_argument("--jobs", type=workers, default=9 if sub == scan else 4)
        sub.add_argument("--report", type=Path, help="保存 JSON 结果，默认 .cache/daily/命令名.json")
    args = parser.parse_args(argv)
    if args.command == "scan" and args.days < 1:
        parser.error("--days 必须大于零")
    args.report = (args.report or CACHE / (args.command + ".json")).resolve()
    if args.report.is_relative_to(ROOT) and not args.report.is_relative_to(ROOT / ".cache"):
        parser.error("仓库内的报告只允许保存在 .cache 下")
    if args.command == "scan":
        args.cache = args.cache.resolve()
        if args.cache.is_relative_to(ROOT) and not args.cache.is_relative_to(ROOT / ".cache"):
            parser.error("仓库内的缓存只允许保存在 .cache 下")
    return args


def execute(args):
    if args.command == "scan":
        return upstream.scan(args.cache, args.jobs, args.candidates, args.days)
    if args.command == "runtime":
        return upstream.runtime(args.jobs, args.current_only)
    if args.command == "timing":
        from verify_updates import timings
        return timings(args.run)
    if args.command == "preview":
        from preview_updates import preview
        labels = read_json(args.labels) if args.labels else None
        return preview(args.base, args.jobs, args.store_js, labels, args.id)
    if args.command == "verify":
        from verify_updates import verify_online
        return verify_online(args.previous, args.expected, args.base, args.jobs, args.store_js)
    return check(args)


def describe(report):
    if "repositories" in report:
        repos = report["repositories"]
        print(f"检查 {report['registered']} 个已登记来源、{report['candidateCount']} 个候选仓库，"
              f"匹配 {report['changed']} 个待复核清单，缓存命中 {report['hits']} 次")
        for repo in repos:
            versions = [f"{r['id']} {r['upstream']} → {r['current']}" for r in repo["changes"]
                        if r["upstream"] != r["current"]]
            if repo["manual"]:
                print(repo["repo"], "请核实原项目布局或正式发行", "、".join(x["id"] for x in repo["manual"]))
            if versions or repo.get("tagVersions") or repo["newIds"]:
                print(repo["repo"], "、".join(versions),
                      f"标签差异 {len(repo.get('tagVersions', {}))} 项，待核查新 ID {len(repo['newIds'])} 个")
    for item in report.get("actions", []):
        print(item["run"], item["name"], item["conclusion"] or "未结束",
              "等待秒数", item["queueSeconds"], "执行秒数", item["runSeconds"])
    if "assets" in report:
        print("下载地址和大小已核对", sum("onlineSize" in item for item in report["assets"]), "项")
    for item in report.get("assets", []):
        if item["status"] not in ("元数据一致", "未检查新版本") or item["candidates"]:
            print(item["channel"], item["id"], item["status"], "较新附件", len(item["candidates"]))
    for item in report.get("components", []):
        print(item["id"], item["version"], "ID7 适配", item.get("id7", []),
              "缺字", item.get("missingGlyphs", "无适用字库"))
    for item in report.get("checks", []):
        print("通过" if not item["code"] else "失败", f"{item['seconds']:.3f} 秒", " ".join(item["command"]))
        if "capacity" in item["command"]:
            print(item["log"])
    if "downloads" in report:
        print(f"已核对 {len(report['downloads'])} 个新附件和 {len(report['pages'])} 个页面")
    for error in report["errors"]:
        print(error, file=sys.stderr)


def main(argv=None):
    args = parse(argv)
    start = time.perf_counter()
    try:
        report = execute(args)
    except (OSError, ValueError, TypeError, KeyError, RuntimeError, tarfile.TarError,
            subprocess.SubprocessError) as exc:
        report = dict(errors=[str(exc)])
    report.update(command=args.command, seconds=round(time.perf_counter() - start, 3))
    upstream.save_json(args.report, report)
    describe(report)
    print(f"{report['seconds']:.3f} 秒，报告保存在 {args.report}")
    if report["errors"]:
        return 2 if "repositories" in report or "assets" in report else 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
