"""离线测试维护命令。所有写入和临时 Git 提交都在独立目录内。"""

from contextlib import redirect_stdout
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

from build import pack
from check_source_repo import download_count, github_tree_bytes, repository_sizes
import maintain as m
import source_archive
import workspace


class Limits(unittest.TestCase):
    def test_boundaries_and_exit_codes(self):
        cases = [(84, "ok", 0, 0), (85, "warning", 0, 2), (94, "warning", 0, 2),
                 (95, "critical", 0, 2), (100, "critical", 0, 2), (101, "exceeded", 1, 1)]
        for used, level, normal, strict in cases:
            with self.subTest(used=used):
                row = m.metric("tree", "容量", used, 100, "检查清单")
                self.assertEqual((row["level"], row["remaining"]), (level, 100 - used))
                self.assertEqual(m.capacity_status({"metrics": [row]}), normal)
                self.assertEqual(m.capacity_status({"metrics": [row]}, strict=True), strict)

    def test_releases_catalog_early_warning(self):
        for n, expected in [(69, "ok"), (70, "warning"), (84, "warning"),
                            (85, "critical"), (100, "critical"), (101, "exceeded")]:
            self.assertEqual(m.metric("catalog", "目录", n, 100, "")["level"], expected)

    def test_report_all_warnings_and_largest_normal(self):
        rows = [m.metric("files", "文件", n, 400, "", str(n)) for n in (100, 339, 340, 380, 410)]
        self.assertEqual([r["used"] for r in m.largest(rows)], [410, 380, 340])
        self.assertEqual([r["used"] for r in m.largest(rows[:2])], [339])
        self.assertEqual(m.largest([]), [])

    def test_github_annotations(self):
        report = dict(files=2, bytes=10, components=1, source=dict(files=1, bytes=7, manifestBytes=5),
                      release=None, metrics=[
            m.metric("tree", "树", 90, 100, "检查清单"),
            m.metric("files", "文件", 401, 400, "检查文件", "demo"),
            m.metric("package", "安装包", 1, 100, "检查体积", "demo")])
        with redirect_stdout(io.StringIO()) as output:
            text = m.capacity_text(report, github=True)
        self.assertEqual(output.getvalue().count("::warning"), 2)
        self.assertIn("90.00%25", output.getvalue())
        self.assertIn("超出 1 个", text)
        self.assertIn("跳过发布目录", text)


class Workspace(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.main = Path(work.name).resolve()
        self.root = self.main / "src"
        self.manifest = self.root / m.MANIFEST
        self.entries = [
            dict(id="one", path="apps/one",
                 build=dict(python="build.py", shared=["shared", "shared/x", "apps/one/a"])),
            dict(id="two", path="apps/two", build=dict(python="build.py", shared=["shared"])),
            dict(id="other", path="apps/other", build="unit"),
        ]
        self.put(".gitignore", ".cache/\n")
        self.put("apps/one/a", "一")
        self.put("apps/two/b", "二")
        self.put("apps/other/c", "三")
        self.put("build.py", "# 构建")
        self.put("shared/x", "共享文件")
        self.save()

    def put(self, name, value):
        file = self.root / name
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(value, encoding="utf-8")
        return file

    def save(self):
        self.put(m.MANIFEST, json.dumps(dict(schema=1, components=self.entries), indent=2) + "\n")

    def start_git(self):
        m.git(self.root, "init", "-q")
        m.git(self.root, "add", ".")
        m.git(self.root, "-c", "user.name=Local Test", "-c", "user.email=test@localhost",
              "-c", "commit.gpgsign=false", "commit", "-qm", "创建测试目录")

        m.git(self.main, "init", "-q")
        (self.main / ".gitmodules").write_text(
            f'[submodule "src"]\n\tpath = src\n\turl = {workspace.SOURCE_URL}.git\n')
        m.git(self.main, "add", ".gitmodules")
        self.pin()

    def pin(self):
        revision = m.git(self.root, "rev-parse", "HEAD").decode().strip()
        m.git(self.main, "update-index", "--add", "--cacheinfo", f"160000,{revision},src")
        m.git(self.main, "-c", "user.name=Local Test", "-c", "user.email=test@localhost",
              "-c", "commit.gpgsign=false", "commit", "-qm", "固定源码提交")

    def test_empty_or_nested_folder_is_not_a_checkout(self):
        m.git(self.main, "init", "-q")
        with self.assertRaisesRegex(ValueError, "缺少独立源码仓库"):
            workspace.checkout(self.main)

    def test_wrong_source_and_uncommitted_changes(self):
        self.start_git()
        first = workspace.verify(self.main)
        self.put("apps/one/new", "新增资源")
        with self.assertRaisesRegex(ValueError, "未提交"):
            workspace.verify(self.main)
        m.git(self.root, "add", ".")
        with self.assertRaisesRegex(ValueError, "未提交"):
            workspace.verify(self.main)
        m.git(self.root, "-c", "user.name=Local Test", "-c", "user.email=test@localhost",
              "-c", "commit.gpgsign=false", "commit", "-qm", "更新一个应用")
        with self.assertRaisesRegex(ValueError, "主仓库要求"):
            workspace.verify(self.main)
        self.assertEqual(m.impact(self.main)["affected"], ["one"])
        self.pin()
        second = workspace.verify(self.main)
        self.assertNotEqual(first, second)
        self.assertEqual(m.impact(self.main)["affected"], [])
        self.assertEqual(m.impact(self.main, "HEAD^")["affected"], ["one"])
        with patch.object(workspace, "git", return_value=f"{second}\trefs/heads/main\n".encode()):
            workspace.verify_published(self.main, first)
            workspace.verify_published(self.main, second)
        with patch.object(workspace, "git", return_value=f"{first}\trefs/heads/main\n".encode()):
            with self.assertRaisesRegex(ValueError, "远端 main"):
                workspace.verify_published(self.main, second)

    def test_only_releases_from_the_primary_repository(self):
        self.start_git()
        (self.main / m.MANIFEST).write_text("{}")
        with self.assertRaisesRegex(ValueError, "仅通过 Releases"):
            workspace.verify(self.main)
        (self.main / m.MANIFEST).unlink()
        m.git(self.main, "config", "-f", ".gitmodules", "submodule.src.url", "https://example.invalid/other")
        with self.assertRaisesRegex(ValueError, "地址不符"):
            workspace.verify(self.main)

    def test_source_growth_does_not_consume_release_limits(self):
        self.entries[0]["description"] = "a" * (1 << 20)
        self.save()
        for n in range(401):
            self.put(f"apps/one/{n}", "资源")
        self.start_git()
        report = m.capacity(self.main)
        self.assertEqual(report["files"], 1)
        self.assertGreater(report["source"]["manifestBytes"], 1 << 20)
        self.assertGreater(download_count(self.entries[0], self.root), 400)
        self.assertEqual(report["metrics"], [])
        self.assertEqual(m.capacity_status(report), 0)

    def test_source_paths_and_size(self):
        self.assertEqual(download_count(self.entries[0], self.root), 3)
        self.assertEqual(download_count(self.entries[2], self.root), 1)
        self.put(".cache/extra", "忽略")
        self.put("node_modules/extra", "忽略")
        sizes = repository_sizes(self.root)
        self.assertEqual(sizes[Path("apps/one/a")], 3)
        self.assertEqual(len(sizes), 7)
        total = github_tree_bytes(self.root, sizes)
        self.assertEqual(total, github_tree_bytes(self.root))
        self.assertEqual(len(sizes), 7)
        self.assertGreater(github_tree_bytes(self.root, {Path("一/b"): 1}),
                           github_tree_bytes(self.root, {Path("abc"): 1}))

    def test_working_tree_and_impact(self):
        self.start_git()
        self.put(".cache/new", "忽略")
        self.assertEqual(m.impact(self.main)["paths"], 0)
        self.put("apps/two/new", "新文件")
        (self.root / "apps/one/a").unlink()
        paths = repository_sizes(self.root)
        self.assertNotIn(Path(".cache/new"), paths)
        self.assertNotIn(Path("apps/one/a"), paths)
        self.assertIn(Path("apps/two/new"), paths)
        self.assertEqual(m.impact(self.main)["affected"], ["one", "two"])
        m.git(self.root, "add", "-A")
        self.assertEqual(m.impact(self.main)["affected"], ["one", "two"])

    def test_shared_and_directory_impact(self):
        self.start_git()
        for path in ("shared", "shared/x", "build.py"):
            self.assertEqual(m.impact(self.main, paths=["src/" + path])["affected"], ["one", "two"])
        self.assertEqual(m.impact(self.main, paths=["src/apps"])["affected"], ["one", "other", "two"])
        self.assertEqual(m.impact(self.main, paths=["src/apps/onekit", "site"])["affected"], [])
        with self.assertRaises(ValueError):
            m.impact(self.main, paths=["../other"])

    def test_compact_and_manifest_impact(self):
        self.start_git()
        before = self.manifest.read_bytes()
        self.assertGreater(m.compact(self.manifest), 0)
        self.assertEqual(self.manifest.read_bytes(), before)
        saved = m.compact(self.manifest, True)
        self.assertEqual(len(before) - self.manifest.stat().st_size, saved)
        self.assertEqual(json.loads(self.manifest.read_bytes()), json.loads(before))
        self.assertEqual(m.compact(self.manifest, True), 0)
        self.assertEqual(m.impact(self.main)["affected"], [])
        self.entries.pop()
        self.entries[1]["title"] = "新标题"
        self.save()
        result = m.impact(self.main)
        self.assertEqual(result["affected"], ["two"])
        self.assertEqual(result["removed"], ["other"])

    def test_reject_duplicate_keys_or_ids(self):
        for text in ('{"schema":1,"schema":1,"components":[{"id":"one"}]}',
                     '{"schema":1,"components":[{"id":"one"},{"id":"one"}]}'):
            self.manifest.write_text(text)
            with self.assertRaises(ValueError):
                m.compact(self.manifest, True)
            self.assertEqual(self.manifest.read_text(), text)

    def test_audit_checks_content_not_just_size(self):
        self.put("sources/projects/test/b", "完全相同")
        self.put("sources/projects/test/c", "完全相同")
        self.put("sources/projects/test/d", "不同内容")
        report = m.audit(self.root, 3)
        self.assertEqual(report["projects"], [("sources/projects/test", 3)])
        self.assertEqual(report["duplicateBytes"], 12)
        self.assertEqual(len(report["duplicates"][0]["paths"]), 2)

    def test_release_sizes_and_reuse(self):
        data = pack({"test": (b"a" * 80, 0o644), "test2": (b"b" * 200, 0o755)})
        (self.root / "one@1.0.0.tgz").write_bytes(data)
        rows = [dict(id=key, version="1.0.0", artifact=dict(name=f"{key}@1.0.0.tgz", size=size))
                for key, size in (("one", len(data)), ("two", m.PACKAGE_REFERENCE + 1))]
        file = self.put("catalog.json", json.dumps(dict(schema=2, components=rows)))
        self.start_git()
        report = m.capacity(self.main, file, self.root)
        self.assertEqual(report["release"]["expandedChecked"], 1)
        self.assertEqual(report["release"]["bytes"], len(data) + m.PACKAGE_REFERENCE + 1)
        metrics = {row["key"]: row for row in report["metrics"]}
        self.assertEqual(metrics["expanded"]["used"], 280)
        self.assertEqual(metrics["package"]["component"], "two")
        self.assertEqual(metrics["catalog"]["used"], file.stat().st_size)
        self.assertEqual(metrics["package"]["level"], "advisory")
        self.assertEqual(m.capacity_status(report), 0)
        self.assertEqual(m.capacity_status(report, strict=True), 2)
        self.assertEqual(m.release_metrics(file)[1]["expandedChecked"], 0)

    def test_bad_package_metadata(self):
        for name, size in (("../test.tgz", 10), ("one@1.0.0.tgz", 0),
                           ("one@1.0.0.tgz", True), ("one@1.0.0.tgz", 2)):
            self.put("one@1.0.0.tgz", "x")
            row = dict(id="one", version="1.0.0", artifact=dict(name=name, size=size))
            f = self.put("catalog.json", json.dumps(dict(schema=2, components=[row])))
            with self.assertRaises(ValueError):
                m.release_metrics(f, self.root)

    def archive(self, *args):
        with patch.object(sys, "argv", ["source_archive.py", *map(str, args)]), redirect_stdout(io.StringIO()) as out:
            source_archive.main()
        return out.getvalue()

    def test_archive_round_trip(self):
        folder = self.root / "assets"
        self.put("assets/a/run", "脚本").chmod(0o755)
        self.put("assets/b", "字形")
        archive = self.root / "store-files.tar.gz"
        self.archive(folder, archive)
        self.assertIn("0755", self.archive("--list", archive))
        self.archive("--verify", archive, folder)
        dest = self.root / "unpacked"
        self.archive(archive, dest)
        self.archive("--verify", archive, dest)
        with self.assertRaises(FileExistsError):
            self.archive(folder, archive)
        (dest / "a/run").chmod(0o644)
        with self.assertRaisesRegex(ValueError, "a/run"):
            self.archive("--verify", archive, dest)
        self.assertEqual((dest / "a/run").stat().st_mode & 0o777, 0o644)

    def test_archive_differences(self):
        src = self.root / "apps/one"
        archive = self.root / "store-files.tar.gz"
        self.archive(src, archive)
        self.put("apps/one/a", "换")
        with self.assertRaisesRegex(ValueError, "首个差异为 a"):
            self.archive("--verify", archive, src)
        (src / "link").symlink_to(self.manifest)
        with self.assertRaisesRegex(ValueError, "链接"):
            self.archive("--verify", archive, src)


if __name__ == "__main__":
    unittest.main()
