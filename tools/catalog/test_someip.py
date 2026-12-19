"""Regression tests for build-time adaptation and the independent upload gate."""
from copy import deepcopy
import io
import json
from pathlib import Path
import subprocess
import tarfile
import tempfile
import unittest
from unittest.mock import patch

from packages import digest, pack
from release_spec import verify_file
import someip


LIGHT = "de.bmw.body.Light"
BOTH = {"StatusFunctionsIndicators": "s", "StatusFunctionsIndicators2": "s"}


def raw(obj):
    return json.dumps(obj).encode(), 0o644


def make_package(doc, root="package/"):
    files = {root + "package.json": raw({"name": "demo", "version": "1.0.0",
             "oapAppSettings": {"someipManifest": "./etc/access.json"}}),
             root + "etc/access.json": raw(doc)}
    if root not in ("package/", ""):
        files["mgu-app.json"] = raw({"id": "demo", "version": "1.0.0", "tree": root.rstrip("/")})
    return files


class Compatibility(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)
        self.row = {"kind": "app", "id": "demo", "version": "1.0.0", "mguHmi": ["ID7"]}
        self.doc = {"proxies": {LIGHT: {"instances": "1", "attributes": dict(BOTH, Indicators="s")}}}

    def profile(self):
        db = {"interfaces": {
            "Parent": {"fields": {"F": {"notifier": 1, "getter": 0}}, "methods": {"m": 1}},
            "Test": {"extends": "Parent", "events": {"e": 1}}},
            "instanceIDs": {"Test": {"main": 4, "disabled": 0}}}
        path = self.folder / "test.profile"
        path.write_bytes(subprocess.check_output(["node", str(someip.HERE / "id7-profile.js")],
                                                input=json.dumps(db).encode()))
        return path

    def test_profile_integrity(self):
        path = self.profile()
        self.assertNotIn(b"Parent", path.read_bytes())
        path.write_bytes(path.read_bytes()[:-2])
        with self.assertRaisesRegex(ValueError, "checksum"):
            someip.load_profile(path)

    def test_inheritance_lists_instances_and_access(self):
        good = {"instances": ["main", "${userId}"], "methods": ["m"],
                "broadcasts": "e", "attributes": {"F": "s"}}
        with patch.object(someip, "capabilities", return_value=someip.load_profile(self.profile())):
            doc = {"services": {"Test": {"instances": "main"}}, "proxies": {"Test": [good, "*"]}}
            original = deepcopy(doc)
            self.assertEqual(someip.fit(doc, "test"), {})
            self.assertEqual(doc, original)
            for bad in ({"instances": "disabled"}, {"methods": ["unknown"]}, {"broadcasts": "wrong"},
                        {"attributes": {"F": "w"}}, {"attributes": {"F": "r"}}, {"attributes": {"F": "?"}}):
                with self.subTest(bad=bad), self.assertRaisesRegex(ValueError, "Test"):
                    someip.fit({"proxies": {"Test": bad}}, "test")
            for bad in ({"services": {"Test": {"instances": "disabled"}}}, {"services": {"Missing": "*"}},
                        {"proxies": {"Parent": "*"}}, {"proxies": {"Missing": "*"}}):
                with self.assertRaises(ValueError):
                    someip.fit(bad, "test")

    def test_only_optional_members_are_removed(self):
        with patch.object(someip, "capabilities", return_value=someip.load_profile(self.profile())):
            proxy = {"instances": ["main", "disabled"], "attributes": {"F": "rs", "bad": "s"},
                     "methods": ["lost", "m"], "broadcasts": ["e", "lost"]}
            doc = {"proxies": {"Test": [proxy, {"instances": "disabled"}], "Missing": "*"}}
            signals = {k: {"_optional": "extra"} for k in doc["proxies"]}
            self.assertTrue(someip.fit(doc, "test", signals))
            self.assertEqual(doc["proxies"], {"Test": [{"instances": ["main"], "attributes": {"F": "s"},
                                                         "methods": ["m"], "broadcasts": ["e"]}]})
            self.assertFalse(someip.fit(doc, "test"))
            for empty in ({"methods": ["absent"]}, {"instances": ["disabled"]}):
                doc = {"proxies": {"Test": empty}}
                someip.fit(doc, "test", signals)
                self.assertEqual(doc["proxies"], {})

    def test_redline_regression_and_layouts(self):
        (self.folder / "app.json").write_bytes(raw({"signals": {LIGHT: {"_optional": "HUD"}}})[0])
        for root in ("", "package/", "source@1/"):
            row = dict(self.row, build="unit" if root == "source@1/" else "script")
            files = make_package(self.doc, root)
            files[root + "javascript/kit/app-spec.json"] = raw({})
            missing = someip.adapt_package(files, row, self.folder)
            self.assertEqual(missing, {LIGHT + ": Indicators": "HUD"})
            self.assertEqual(json.loads(files[root + "etc/access.json"][0])["proxies"][LIGHT],
                             {"instances": "1", "attributes": BOTH})
            self.assertEqual(json.loads(files[root + "javascript/kit/missing-interfaces.json"][0]), missing)
            self.assertFalse(someip.adapt_package(files, row, self.folder))
            with tarfile.open(fileobj=io.BytesIO(pack(files))) as tgz:
                someip.verify_package(tgz, set(tgz.getnames()), row)

    def test_required_is_blocked_even_with_matching_archive_hash(self):
        files = make_package(self.doc)
        with self.assertRaisesRegex(ValueError, "Indicators"):
            someip.adapt_package(files, self.row, self.folder)
        data = pack(files)
        path = self.folder / "demo.tgz"
        path.write_bytes(data)
        self.row["artifact"] = {"size": len(data), "sha256": digest(data)}
        with self.assertRaisesRegex(ValueError, "Indicators"):
            verify_file(path, self.row)

    def test_review_scoped_to_version_and_exact_reduction(self):
        review = {"demo@1.0.0": {LIGHT: {"attributes": {"StatusFunctionsIndicators": ["rs", "s"]}}}}
        proxy = self.doc["proxies"][LIGHT]
        with patch.object(someip, "HERE", self.folder):
            (self.folder / "id7-reviewed.json").write_bytes(raw(review)[0])
            proxy["attributes"] = {"StatusFunctionsIndicators": "rs"}
            files = make_package(self.doc)
            self.assertTrue(someip.adapt_package(files, self.row, self.folder))
            with self.assertRaisesRegex(ValueError, "required field"):
                someip.adapt_package(make_package(self.doc), dict(self.row, version="1.0.1"), self.folder)
            proxy["attributes"] = {"StatusFunctionsIndicators": "r"}
            with self.assertRaisesRegex(ValueError, "required field"):
                someip.adapt_package(make_package(self.doc), self.row, self.folder)

    def test_manifest_path_must_be_inside_package(self):
        for name in ("../manifest.json", "/tmp/other.json", "missing.json"):
            files = make_package(self.doc)
            files["package/package.json"] = raw({"oapAppSettings": {"someipManifest": name}})
            with self.assertRaisesRegex(ValueError, "SOME/IP"):
                someip.adapt_package(files, self.row, self.folder)


if __name__ == "__main__":
    unittest.main()
