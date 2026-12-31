"""日常维护工具的离线回归测试。所有缓存和报告写入临时目录。"""
import copy
from contextlib import redirect_stderr, redirect_stdout
import io
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import daily
import upstream as u
import preview_updates as preview
import verify_updates as verify


class Temporary(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)


class Upstream(Temporary):
    def setUp(self):
        super().setUp()
        self.repo = "example/apps"
        self.row = dict(id="a", version="1.0.101", upstream="1.0.1", kind="app", own=False,
                        original={"id": "a", "version": "1.0.1"}, aliases=["a"], path="apps/a", archive=[], manifest="app.json", commit="a" * 40)
        self.index = dict(components=[dict(id="a", path="apps/a"), dict(id="extra")])
        self.inputs = self.root / "repos.json"
        self.inputs.write_text('["example/apps", "Example/Apps"]')
        m = patch.object(u, "registry", side_effect=lambda: {self.repo: [self.row]})
        m.start()
        self.addCleanup(m.stop)

    def scan(self):
        return u.scan(self.root, 2, self.inputs)

    def test_fresh_refs_with_cached_metadata_and_changed_tag(self):
        def get(url):
            return self.index if url.endswith("mgu-repo.json") else dict(id="a", version="1.0.2")

        with patch.object(u, "fetch_json", side_effect=get) as read, patch.object(u, "refs") as refs:
            refs.return_value = "b" * 40, {"a@1.0.2": "c" * 40}
            cold = self.scan()
            self.assertEqual(cold["changed"], 1)
            self.assertEqual(cold["repositories"][0]["changes"][0]["diff"], ["version"])
            self.assertEqual(cold["repositories"][0]["newIds"], ["extra"])
            self.assertEqual(read.call_count, 2)
            refs.return_value = "b" * 40, {"a@1.0.2": "d" * 40, "a@1.0.10": "e" * 40}
            warm = self.scan()
            self.assertEqual(warm["hits"], 2)
            self.assertEqual(refs.call_count, 2)
            self.assertEqual(read.call_count, 2)
            self.assertEqual(warm["repositories"][0]["tagVersions"]["app/a"], ["1.0.1", "1.0.10"])
            self.assertIn("a@1.0.2", warm["repositories"][0]["updatedTags"])
            self.assertEqual(warm["repositories"][0]["changes"], cold["repositories"][0]["changes"])
            refs.return_value = "f" * 40, {}
            new = self.scan()
            self.assertEqual(new["hits"], 0)
            self.assertEqual(new["repositories"][0]["removedTags"], ["a@1.0.10", "a@1.0.2"])
            self.assertEqual(read.call_count, 4)

    def test_unreachable_is_not_unchanged(self):
        with patch.object(u, "refs", side_effect=OSError("offline")):
            result = self.scan()
        self.assertTrue(result["errors"])
        self.assertFalse((self.root / "refs").exists())

    def test_missing_and_failed_reads_are_not_cached(self):
        m = u.Metadata(self.root)
        with patch.object(u, "fetch_json", side_effect=[None, OSError("offline"), self.index]) as fetch:
            self.assertIsNone(m.read(self.repo, "a" * 40, "mgu-repo.json"))
            with self.assertRaises(OSError):
                m.read(self.repo, "a" * 40, "mgu-repo.json")
            self.assertEqual(m.read(self.repo, "a" * 40, "mgu-repo.json"), self.index)
            self.assertEqual(fetch.call_count, 3)

    def test_corrupt_cache_is_discarded(self):
        m = u.Metadata(self.root)
        with patch.object(u, "fetch_json", return_value=self.index) as read:
            for bad in ("{", '{"url":"other"}'):
                m.read(self.repo, "b" * 40, "app.json")
                next((self.root / "raw").glob("*.json")).write_text(bad)
            self.assertEqual(m.read(self.repo, "b" * 40, "app.json"), self.index)
            self.assertEqual(read.call_count, 3)

    def test_unchanged_commit_still_has_new_ids(self):
        with patch.object(u, "refs", return_value=("a" * 40, {})), patch.object(u, "fetch_json", return_value=self.index):
            result = self.scan()
            self.assertEqual(result["repositories"][0]["newIds"], ["extra"])
            self.assertEqual(result["changed"], 0)

    def test_relocated_or_unmatched_source_needs_review(self):
        with patch.object(u, "refs", return_value=("b" * 40, {})), patch.object(u, "fetch_json", return_value=None):
            self.assertEqual(self.scan()["repositories"][0]["manual"][0]["id"], "a")

    def test_incomplete_search_is_visible(self):
        with patch.object(u, "fetch_json", return_value=dict(total_count=1, items=[{"full_name": self.repo}],
                                                            incomplete_results=True)):
            names, errors = u.discover(7)
            self.assertEqual(names, {self.repo})
            self.assertTrue(errors)

    def test_only_uploaded_stable_runtime_assets(self):
        row = dict(id="tool", version="2.0.0", kind=u.RUNTIMES[1],
                   artifact=dict(url="https://github.com/r/tool%402.0.0.tgz", size=8, sha256="a" * 64))

        def release(version, pre=False, draft=False):
            name = f"tool@{version}.tgz"
            asset = dict(name=name, browser_download_url="https://github.com/r/" + name, size=8,
                         state="uploaded", digest="sha256:" + "a" * 64)
            return dict(tag_name="v1", prerelease=pre, draft=draft, assets=[asset])

        releases = [release("2.0.0"), release("1.9.9"), release("3.0.0", True), release("2.0.10"),
                    release("2.1.0", draft=True)]
        with patch.object(u, "fetch_json", return_value=releases):
            item = u.recent_assets(self.repo, [row])[0]
            self.assertEqual(item["channel"], u.RUNTIMES[1])
            self.assertEqual(item["status"], "元数据一致")
            self.assertEqual([r["version"] for r in item["candidates"]], ["2.0.10"])
            releases[0]["assets"][0]["size"] += 1
            self.assertIn("变化", u.recent_assets(self.repo, [row])[0]["status"])

    def test_runtime_limits_do_not_hide_existing_files(self):
        self.row.update(kind=u.RUNTIMES[0], artifact=dict(size=5))
        with patch.object(u, "fetch_json", side_effect=ValueError("HTTP 403")) as fetch, \
                patch.object(u, "current_size", return_value=5):
            result = u.runtime(2)
            self.assertIn("403", result["errors"][0])
            self.assertEqual(result["assets"][0]["onlineSize"], 5)
            self.assertFalse(u.runtime(2, True)["errors"])
            fetch.assert_called_once()

    def test_final_response_size(self):
        data = b"HTTP/2 302\r\ncontent-length: 0\r\n\r\nHTTP/2 200\r\nContent-Length: 8\r\n\r\n"
        with patch.object(u.subprocess, "check_output", return_value=data):
            self.assertEqual(u.current_size(dict(url="test", size=8)), 8)
            with self.assertRaises(ValueError):
                u.current_size(dict(url="test", size=0))

    def test_reject_foreign_or_relative_paths(self):
        for value in ("../x", "a/b/c", "a/..", "-a/b?x", "https://github.com/a/b"):
            with self.assertRaises(ValueError):
                u.check_repo(value)
        with self.assertRaises(ValueError):
            u.Metadata(self.root).read(self.repo, "b" * 40, "../file")

    def test_partial_scan_exit_code_and_report(self):
        out = self.root / "result.json"
        with patch.object(u, "refs", side_effect=OSError("offline")), redirect_stdout(io.StringIO()), \
                redirect_stderr(io.StringIO()):
            code = daily.main(["scan", "--cache", str(self.root), "--candidates", str(self.inputs),
                               "--report", str(out)])
        self.assertEqual(code, 2)
        self.assertIn("offline", json.loads(out.read_text())["errors"][0])


class Language(unittest.TestCase):
    def test_preserve_existing_and_recommend_only_exact_matches(self):
        old = dict(translations={"From": "起点", "Next": "下一首"})
        current = dict(translations={"Next": "下一个"})
        r = preview.compare_words(current, old, {"From": "来自", "Close": "关闭"},
                                  ["Next", "From", "Close", "Close door"])
        self.assertEqual(r["suggestions"], {"From": "起点", "Close": "关闭"})
        self.assertEqual(r["untranslated"], ["Close door"])
        self.assertEqual(current["translations"], {"Next": "下一个"})

    def test_placeholders(self):
        for key, value in [("Track {0}", "曲目"), ("Runs %d", "次数 %s"), ("${count} alerts", "通知")]:
            with self.assertRaises(ValueError):
                preview.compare_words(dict(translations={key: value}), {}, {}, [])

    def test_font_coverage_and_inherited_glyphs(self):
        glyphs = {"油": {}, str(ord("温")): {}}
        files = {"package/javascript/kit/fonts/cjk.json": (json.dumps({"sizes": [{"glyphs": glyphs}]}), 420)}
        current = dict(translations={"Oil": "油温淡出"})
        before = dict(translations={"Oil": "油温出"})
        result = preview.check_font(files, current, before)
        self.assertEqual(result["newGlyphs"], "淡")
        self.assertEqual(set(result["missingGlyphs"]["Oil"]), set("淡出"))
        self.assertFalse(preview.check_font({}, current, before)["fontChecked"])


class Online(Temporary):
    def setUp(self):
        super().setUp()
        self.a = dict(kind="tool", id="renderer", version="1.0.0", artifact=dict(name="renderer.tgz",
                      size=10, url="https://github.com/owner/repo/bin", sha256="c" * 64))
        self.doc = dict(schema=2, components=[self.a])

    def test_noop_and_runtime_delta(self):
        self.assertEqual(verify.changed(self.doc, self.doc, "runtime"), [])
        new = copy.deepcopy(self.doc)
        new["components"][0]["version"] = "1.1.0"
        for catalog in u.RUNTIMES:
            self.assertEqual(verify.changed(self.doc, new, catalog)[0][0], catalog)

    def test_same_version_overwrite_downgrade_and_removal(self):
        for field, value in [("artifact", {}), ("version", "0.9.0"), ("kind", "app"), ("id", "other")]:
            doc = copy.deepcopy(self.doc)
            doc["components"][0][field] = value
            with self.assertRaises(ValueError):
                verify.changed(self.doc, doc, "runtime")

    def test_reject_stale_source_with_matching_ids(self):
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder)
            (source / verify.MANIFEST).write_text(json.dumps(dict(schema=1, components=[self.a])))
            self.a["sourceSha256"] = "a" * 64
            with patch.object(verify, "SOURCE", source), patch.object(verify, "index", return_value={}), \
                    patch.object(verify, "fingerprint", return_value="a" * 64):
                verify.check_source(self.doc, [self.a])
                for changes in (dict(version="1.1.0"), dict(requires={"new": "1.2.3"})):
                    with self.assertRaisesRegex(ValueError, "renderer"):
                        verify.check_source(self.doc, [{**self.a, **changes}])
                self.a["sourceSha256"] = "b" * 64
                with self.assertRaisesRegex(ValueError, "renderer"):
                    verify.check_source(self.doc, [self.a])

    def test_wait_and_compute_are_separate(self):
        job = dict(name="build", run_id=7, created_at="2026-12-31T00:00:00Z", started_at="2026-12-31T00:01:00Z",
                   completed_at="2026-12-31T00:01:25Z", head_sha="a" * 40, conclusion="success")
        with patch.object(verify, "fetch_json", return_value=dict(total_count=1, jobs=[job])):
            row = verify.timings([7])["actions"][0]
            self.assertEqual((row["queueSeconds"], row["runSeconds"]), (60, 25))
            job.update(started_at=None, completed_at=None, conclusion=None)
            self.assertIsNone(verify.timings([7])["actions"][0]["queueSeconds"])
            self.assertTrue(verify.timings([8])["errors"])

    def test_bad_download(self):
        def bad(url, path, limit):
            path.write_bytes(b"x" * limit)
            return path
        with patch.object(verify, "download", side_effect=bad):
            with self.assertRaisesRegex(ValueError, "Checksum mismatch"):
                verify.verify_one(("runtime", self.a))
        with self.assertRaises(ValueError):
            verify.download("http://github.com/owner/a", self.root / "a", 1)

    def test_no_changed_output_for_bad_catalog(self):
        (self.root / "broken").write_text("{}")
        out = self.root / "verify.json"
        with patch.object(verify, "verify", return_value="a" * 40), \
                redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()):
            code = daily.main(["verify", "--base", "HEAD", "--previous", str(self.root / "broken"),
                               "--expected", str(self.root / "broken"), "--report", str(out)])
        self.assertEqual(code, 1)
        self.assertTrue(json.loads(out.read_text())["errors"])


class Checks(unittest.TestCase):
    def test_failed_index_stops_checks(self):
        args = daily.parse(["check", "--index", "--catalog", "foo"])
        with patch.object(daily, "run_check", return_value=dict(code=1, command=["index"], log="error")) as run:
            self.assertTrue(daily.check(args)["errors"])
            run.assert_called_once()

    def test_nonzero_status_is_retained(self):
        check = daily.run_check([daily.sys.executable, "-c", "print('unexpected');raise SystemExit(3)"])
        self.assertEqual(check["code"], 3)
        self.assertIn("unexpected", check["log"])

    def test_invalid_workers(self):
        with redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
            daily.parse(["scan", "--jobs", "0"])


if __name__ == "__main__":
    unittest.main()
