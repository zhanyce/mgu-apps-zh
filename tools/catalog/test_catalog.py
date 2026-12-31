"""Offline checks for incremental publication and failed handover."""
import copy
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from build_catalog import fingerprint, reusable_icon
from packages import digest, pack, check_contents, unpack
import publish_catalog as publish
from release_notes import release_notes
from release_spec import asset_url, batch_tag, check_plan, REPO


class Publication(unittest.TestCase):
    def test_store_recovery(self):
        subprocess.run(["node", str(Path(__file__).with_name("test_store.js"))], check=True)

    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.path = Path(work.name)
        self.commit = "a" * 40
        clock = patch("release_spec.check_output", return_value=b"1797681600")
        clock.start()
        self.addCleanup(clock.stop)
        self.addCleanup(batch_tag.cache_clear)
        self.rel = {"id": 11, "tag_name": "catalog", "draft": False}
        self.first = self.package("first", "1.0.0")
        self.empty = {"components": []}

    def package(self, name, version):
        filename = f"{name}@{version}.tgz"
        data = pack({"manifest.json": (b'{"proxies":{}}', 0o644),
                     "package.json": (json.dumps({"name": name, "version": version}).encode(), 0o644),
                     "rhmiData/application.json": (json.dumps({"application": {
                         "name": name, "version": version}}).encode(), 0o644)})
        (self.path / filename).write_bytes(data)
        return {"id": name, "kind": "app", "version": version, "sourceSha256": "b" * 64,
                "title": name, "description": "测试用应用",
                "artifact": {"name": filename, "size": len(data), "sha256": digest(data),
                             "url": asset_url(self.commit, filename)}}

    def catalog(self, rows):
        doc = {"components": rows, "schema": 2, "commit": self.commit}
        (self.path / "catalog.json").write_text(json.dumps(doc))
        (self.path / "base.sha256").write_text("initial")
        return doc

    def test_batch_tag_order(self):
        first, second = "f" * 40, "0" * 40
        with patch("release_spec.check_output", side_effect=[b"1797681600", b"1797681601"]):
            self.assertLess(batch_tag(first), batch_tag(second))
            self.assertTrue(batch_tag(first).endswith(first))
            self.assertIn(batch_tag(second), asset_url(second, "example.tgz"))

    def test_icon_after_relinking_release(self):
        commit = "b" * 40
        source = "https://raw.githubusercontent.com/zhanyce/mgu-apps-zh-sources/"
        row = dict(icon=source + "old/icon.png", iconSha256="a" * 64)
        with patch("build_catalog.BATCH_SNAPSHOTS", {"packages-" + commit: "c" * 40}):
            self.assertFalse(reusable_icon(row, row["iconSha256"], commit))
            self.assertTrue(reusable_icon(row, row["iconSha256"], "d" * 40))
            row["icon"] = "https://raw.githubusercontent.com/zhanyce/mgu-apps-zh/main/icon.png"
            self.assertTrue(reusable_icon(row, row["iconSha256"], commit))
            self.assertFalse(reusable_icon(row, "e" * 64, commit))

    def test_incremental(self):
        old = self.catalog([self.first, self.package("second", "1.0.0")])
        self.assertEqual(len(check_plan(self.path, self.commit, self.empty)), 2)
        for item in self.path.glob("*.tgz"):
            item.unlink()
        self.commit = "c" * 40
        added = self.package("new", "1.0.0")
        updated = self.package("second", "1.1.0")
        self.catalog([self.first, updated, added])
        self.assertEqual(check_plan(self.path, self.commit, old), [updated, added])
        self.catalog([updated, added])
        with self.assertRaises(ValueError):
            check_plan(self.path, self.commit, old)

    def test_release_notes(self):
        unchanged = self.package("held", "1.0.0")
        before = self.catalog([unchanged, self.first])
        updated = dict(self.first, version="1.0.2", title="换挡提示")
        added = dict(self.package("album", "1.0.0"), title="车载相册", description="浏览照片")
        tool = dict(self.package("engine", "1.0.0"), kind="tool")
        after = self.catalog([unchanged, updated, added, tool])
        notes = release_notes(before, after, {
            "first@1.0.0": "过期说明", "first@1.0.1": "增加转速提示。",
            "first@1.0.2": "可以调整位置。", "first@1.0.3": "未来版本",
        })
        self.assertIn("新增 1 款应用，更新 1 款应用，配套工具变动 1 项", notes)
        self.assertIn("车载相册 | `album` | `1.0.0` | 浏览照片", notes)
        self.assertIn("换挡提示 | `first` | `1.0.0` → `1.0.2` | 增加转速提示。 可以调整位置。", notes)
        self.assertNotIn("held", notes)
        self.assertNotIn("过期说明", notes)
        self.assertNotIn("未来版本", notes)
        self.assertIn("仅更新发布目录", release_notes(after, after, {}))
        with self.assertRaisesRegex(ValueError, "first@1.0.2"):
            release_notes(before, after, {"first@1.0.1": "旧记录"})
        with self.assertRaisesRegex(ValueError, "first@1.0.1"):
            release_notes(before, after, {"first@1.0.1": "English", "first@1.0.2": "新版改进。"})

    def test_first_batch_body_and_retry(self):
        row = dict(self.first, title="相册 | 小组件", description="显示照片\n@user <img>")
        body = publish.batch_body(self.empty, self.catalog([row]))
        self.assertIn(publish.MARKER, body)
        self.assertIn("新增 1 款应用，更新 0 款应用", body)
        self.assertIn(r"相册 \| 小组件", body)
        self.assertNotIn("@user", body)
        self.assertNotIn("<img>", body)
        draft = {"id": 12, "tag_name": batch_tag(self.commit), "draft": True}
        actual = dict(draft, draft=False, name="v2026.12.19.1", body=body.replace("\n", "\r\n"))
        with patch.object(publish, "next_batch_title", return_value=actual["name"]), \
                patch.object(publish, "request", return_value=actual) as request:
            publish.activate(draft, body)
            self.assertEqual(request.call_args.args[2]["body"], body)
            request.reset_mock()
            publish.activate(actual, body)
            request.assert_not_called()
            request.return_value = dict(actual, body=publish.MARKER)
            with self.assertRaisesRegex(RuntimeError, "Publication failed"):
                publish.activate(draft, body)

    def test_tamper(self):
        old = self.catalog([self.first])
        current = copy.deepcopy(self.first)
        current["artifact"]["sha256"] = "f" * 64
        self.catalog([current])
        for baseline in [self.empty, old]:
            with self.assertRaises(ValueError):
                check_plan(self.path, self.commit, baseline)
        self.catalog([self.package("first", "0.9.0")])
        with self.assertRaisesRegex(ValueError, "downgrade"):
            check_plan(self.path, self.commit, old)
        files = unpack((self.path / self.first["artifact"]["name"]).read_bytes())
        check_contents(files, self.first)
        files["node_modules/oap-sdk/index.js"] = (b"private", 0o644)
        with self.assertRaises(ValueError):
            check_contents(files, self.first)

    def test_shared_input(self):
        app = {"path": "first", "build": {"python": "build.py", "shared": ["shared"]}}
        tree = {"first": "a", "build.py": "b", "shared": "c"}
        old = fingerprint(app, tree)
        self.assertEqual(old, fingerprint(app, dict(tree, unrelated="new")))
        self.assertNotEqual(old, fingerprint(app, dict(tree, shared="new")))

    def test_batch_title_uses_beijing_publication_date(self):
        tag = batch_tag(self.commit)
        draft = {"id": 12, "tag_name": tag, "draft": True, "name": "v2026.12.19.2"}
        first = dict(draft, id=10, tag_name="packages-" + "b" * 40, draft=False, name="v2026.12.19.1")
        published = dict(draft, draft=False, name="v2026.12.20.1")
        times = iter(datetime(2026, 12, 19, hour, minute, tzinfo=timezone.utc)
                     for hour, minute in [(15, 59), (16, 0)])
        with patch.object(publish, "datetime") as clock, patch.object(publish, "request") as request:
            clock.now.side_effect = lambda tz: next(times).astimezone(tz)
            request.side_effect = [None, [first], draft, [draft, first], published]
            batch = publish.release(tag, self.commit, create=True)
            creation = request.call_args.args[2]
            self.assertEqual(creation["name"], "v2026.12.19.2")
            self.assertEqual(creation["tag_name"], tag)
            self.assertEqual(creation["target_commitish"], self.commit)
            publish.activate(batch)
            request.assert_called_with("releases/12", "PATCH",
                                       {"draft": False, "make_latest": "true", "name": "v2026.12.20.1"})
            request.reset_mock()
            publish.activate(published)
            request.assert_not_called()

    def test_batch_sequence_across_pages(self):
        def batch(n, **opts):
            return dict({"tag_name": f"packages-{n:040x}", "draft": False, "name": f"v2026.12.19.{n}"}, **opts)

        first = [batch(9), batch(1), batch(60, draft=True), batch(80, tag_name="catalog")]
        first.extend(batch(n, name=f"v2026.12.18.{n}") for n in range(100, 196))
        second = [batch(10), batch(12, name=None), batch(13, name="v2026.12.19.13-test")]
        with patch.object(publish, "datetime") as clock, patch.object(publish, "request", side_effect=[first, second]):
            clock.now.return_value = datetime(2026, 12, 19)
            self.assertEqual(publish.next_batch_title(publish.pages("releases")), "v2026.12.19.11")

    def test_catalog_keeps_its_name(self):
        with patch.object(publish, "request", side_effect=[None, [], dict(self.rel, draft=True), self.rel]) as request:
            live = publish.release("catalog", self.commit, create=True)
            self.assertEqual(request.call_args.args[2]["name"], "catalog")
            publish.activate(live)
            request.assert_called_with("releases/11", "PATCH", {"draft": False, "make_latest": "false"})

    def test_restore_old_catalog(self):
        old = {"id": 1}
        new = {"id": 2}
        calls = []

        def rename(item, name):
            calls.append((item["id"], name))
            if item == new:
                raise OSError("upload interrupted")

        with patch.object(publish, "rename", rename), patch.object(publish, "assets", return_value={}):
            with self.assertRaises(OSError):
                publish.switch(self.rel, old, new, b"data")
        self.assertEqual(calls, [(1, "previous-1.json"), (2, "catalog.json"), (1, "catalog.json")])

    def test_interruption_before_switch(self):
        self.catalog([self.first])
        with patch.dict(os.environ, GITHUB_REPOSITORY=REPO, GITHUB_REF="refs/heads/main",
                        GITHUB_SHA=self.commit), patch.object(publish, "request", return_value={
                            "object": {"sha": self.commit}}), patch.object(publish, "release",
                            side_effect=[None, {"id": 12}]), patch.object(publish, "assets", return_value={}), \
                patch.object(publish, "upload", side_effect=OSError), patch.object(publish, "switch") as switch:
            with self.assertRaises(OSError):
                publish.main(self.path)
            switch.assert_not_called()


if __name__ == "__main__":
    unittest.main()
