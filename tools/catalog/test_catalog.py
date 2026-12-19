"""Offline checks for incremental publication and failed handover."""
import copy
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from build_catalog import fingerprint
from packages import digest, pack, check_contents, unpack
import publish_catalog as publish
from release_spec import asset_url, check_plan, REPO


class Publication(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.path = Path(work.name)
        self.commit = "a" * 40
        self.rel = {"id": 11, "tag_name": "catalog", "draft": False}
        self.first = self.package("first", "1.0.0")
        self.empty = {"components": []}

    def package(self, name, version):
        filename = f"{name}@{version}.tgz"
        data = pack({"package.json": (json.dumps({"name": name, "version": version}).encode(), 0o644),
                     "rhmiData/application.json": (json.dumps({"application": {
                         "name": name, "version": version}}).encode(), 0o644)})
        (self.path / filename).write_bytes(data)
        return {"id": name, "kind": "app", "version": version, "sourceSha256": "b" * 64,
                "artifact": {"name": filename, "size": len(data), "sha256": digest(data),
                             "url": asset_url(self.commit, filename)}}

    def catalog(self, rows):
        doc = {"components": rows, "schema": 2, "commit": self.commit}
        (self.path / "catalog.json").write_text(json.dumps(doc))
        (self.path / "base.sha256").write_text("initial")
        return doc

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
        tag = "packages-" + self.commit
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
                                       {"draft": False, "make_latest": "false", "name": "v2026.12.20.1"})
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
