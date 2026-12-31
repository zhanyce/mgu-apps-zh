"""使用同一份发布目录检查页面内容、组件来源和本地链接。"""

import argparse
from copy import deepcopy
from html import escape
from html.parser import HTMLParser
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from urllib.parse import urlsplit

from generate import HERE, ROOT, by_id, collect, generate, read_catalog, read_json, readings
from install import ADDRESSES
from workspace import SOURCE, SOURCE_URL, pin
from history import Batch, batches, fetch_releases, package_changes, read_releases, timeline
from release_notes import CHANGES
from requirements import COCKPIT, RUNTIME, Tool, plans_for, resolve


class Page(HTMLParser):
    def __init__(self, path):
        super().__init__()
        self.targets = set()
        self.links = []
        self.cards = []
        self.tools = []
        self.duplicates = []
        self.feed(path.read_text(encoding="utf-8"))
        self.close()

    def handle_starttag(self, tag, attrs):
        fields = dict(attrs)
        if "id" in fields:
            if fields["id"] in self.targets:
                self.duplicates.append(fields["id"])
            self.targets.add(fields["id"])
        if "data-tool" in fields:
            self.tools.append(fields["data-tool"])
        if fields.get("class") == "card":
            self.cards.append(fields["href"])
        for field in ("href", "src"):
            if field in fields:
                self.links.append(urlsplit(fields[field]))


class Site(unittest.TestCase):
    catalog = None
    releases = None

    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.temp.cleanup)
        cls.path = Path(cls.temp.name).resolve()
        cls.doc = read_catalog(cls.catalog)
        cls.records = read_releases(cls.releases, cls.doc["commit"])
        cls.content = read_json(HERE / "content.json")
        cls.registry = by_id(read_json(ROOT / "data/apps.json"))
        cls.rows = by_id(cls.doc["components"])
        cls.apps, _ = collect(cls.doc, cls.content)
        cls.catalogs = {
            "source": {k: row for k, row in cls.rows.items() if row["kind"] == "tool"},
            "runtime": by_id(read_json(ROOT / RUNTIME)["components"]),
            "cockpit": by_id(read_json(ROOT / COCKPIT)["components"]),
        }
        cls.plans, cls.tools = plans_for(cls.apps, cls.catalogs)
        cls.changes = timeline(cls.records, cls.doc, cls.rows, cls.tools, read_json(CHANGES))
        generate(cls.doc, cls.path, cls.records)
        cls.pages = {p: Page(p) for p in cls.path.rglob("*.html")}

    def page(self, key):
        return (self.path / "apps" / f"{key}.html").read_text(encoding="utf-8")

    def test_all_registered_apps(self):
        homepage = self.pages[self.path / "index.html"]
        self.assertCountEqual(homepage.cards, [f"apps/{key}.html" for key in self.registry])
        for key, item in self.registry.items():
            with self.subTest(key=key):
                row = self.rows[key]
                page = self.page(key)
                self.assertIn(f'<h1>{escape(item["title"])}</h1>', page)
                self.assertIn(f'<span>v{row["version"]}</span>', page)
                self.assertIn(" / ".join(row["mguHmi"]), page)
                self.assertIn(escape(item["project"]), page)
                self.assertIn(escape(item["source"]), page)
                self.assertEqual(page.count('data-tool="'), len(self.plans[key].items))
                for tool, version in row["requires"].items():
                    self.assertIn(f"<small>{tool} · ", page)
                    self.assertIn(f"应用本身要求 ≥ {version}。", page)
                self.assertEqual((self.path / "icons" / f"{key}.png").is_file(), bool(row.get("icon")))

    def test_source_links_follow_the_pinned_checkout(self):
        entries = by_id(read_json(SOURCE / "mgu-repo.json")["components"])
        revision = pin()
        readme = (ROOT / "README.md").read_text()
        directory = (ROOT / "APPS.md").read_text()
        for key in self.registry:
            path = entries[key]["path"]
            self.assertTrue((SOURCE / path).is_dir())
            link = f"{SOURCE_URL}/tree/{revision}/{path}/"
            self.assertIn(link, self.page(key))
            self.assertIn(link, readme)
            self.assertIn(link, directory)

    def test_releases_migration(self):
        faq = (self.path / "faq.html").read_text()
        tip = faq.split('id="releases"', 1)[1].split("</details>", 1)[0]
        self.assertIn("https://github.com/zhanyce/mgu-apps-zh/releases", tip)
        self.assertIn("只移除这条旧来源", tip)
        for key in ("guide.html", "install/redline.html"):
            page = (self.path / key).read_text()
            self.assertIn("faq.html#releases", page)
            self.assertNotIn("mgu-apps-zh-sources", page)

    def test_local_links_and_fragments(self):
        for path, page in self.pages.items():
            self.assertFalse(page.duplicates, (path, page.duplicates))
            for link in page.links:
                if link.scheme:
                    self.assertEqual(link.scheme, "https")
                    continue
                self.assertFalse(link.netloc or link.path.startswith("/"))
                target = (path.parent / link.path).resolve() if link.path else path
                self.assertTrue(target.is_relative_to(self.path) and target.is_file(), (path, link))
                if link.fragment:
                    self.assertIn(link.fragment, self.pages[target].targets, (path, link))

    def test_app_history_and_favorites(self):
        home = (self.path / "index.html").read_text()
        updates = (self.path / "updates.html").read_text()
        for key, app in self.apps.items():
            versions = [r for r in self.changes if r.key == key and not r.source]
            self.assertEqual(versions[0].version, app["version"])
            self.assertFalse(versions[-1].previous)
            for newer, older in zip(versions, versions[1:]):
                self.assertEqual(newer.previous, older.version)
            page = self.page(key)
            self.assertEqual(page.count('<li id="v-'), len(versions))
            self.assertIn(f'data-save="{key}"', home)
            self.assertIn(f'data-save="{key}"', page)
            for record in versions:
                self.assertIn(f'id="v-{record.version}"', page)
                self.assertIn(f'/releases/tag/{record.batch.tag}', page)
                link = f'href="apps/{key}.html#v-{record.version}"'
                self.assertEqual(link in updates, not record.initial, link)
            if app["warning"]:
                self.assertIn(escape(app["warning"]), updates)
                self.assertNotIn(f'install/{key}.html', updates)
            elif app["upgrade"]:
                self.assertIn(escape(app["upgrade"]), updates)
                self.assertIn(f'install/{key}.html', updates)

    def test_published_changes_and_component_origins(self):
        updates = (self.path / "updates.html").read_text()
        self.assertEqual(updates.count('class="change-row"'), sum(not c.initial for c in self.changes))
        self.assertNotIn("api.github.com", updates)
        self.assertIn("components.html#runtime-cluster-render", updates)
        self.assertIn("components.html#source-waze-on-cluster", updates)
        self.assertIn('data-period="since"', updates)
        self.assertIn('data-period="30"', updates)
        self.assertIn('data-period="7"', updates)
        # 固定核对已发布的一天，后续发布不影响这组历史记录。
        day = [c for c in self.changes if c.batch.name == "v2026.12.30.1"]
        self.assertEqual({c.key for c in day if c.kind == "new"}, {"bmw_cluster"})
        self.assertEqual(len([c for c in day if c.kind == "updated"]), 8)
        self.assertEqual({c.key for c in day if c.source == "runtime"},
                         {"mgu-deploy", "cluster-render", "mgu-updater"})
        self.assertTrue(all(str(c.batch.date) == "2026-12-30" for c in day))
        self.assertFalse(any(c.batch.name in {"v2026.12.28.2", "v2026.12.28.3"} for c in self.changes))

    def test_component_sources(self):
        for key in ("id7_cockpit_plus", "id7_cockpit_plus_fork"):
            self.assertIn("cluster-render · Cockpit+ 专用源", self.page(key))
            self.assertIn(f'../install/{key}.html#cockpit', self.page(key))
            self.assertIn("waze-on-cluster · Cockpit+ 专用源", self.page(key))
            self.assertNotIn("cluster-render · 标准运行组件源", self.page(key))
        regular = self.page("zhanyce_comfort_art")
        self.assertIn("cluster-render · 标准运行组件源", regular)
        self.assertIn("cluster-comfort-art · 中文应用源", regular)
        self.assertNotIn("cluster-render · Cockpit+ 专用源", regular)
        self.assertIn("waze-on-cluster · 中文应用源", self.page("robertn_waze_cluster"))

    def test_versioned_warnings(self):
        for key in self.registry:
            warned = f'{key}@{self.rows[key]["version"]}' in self.content["warnings"]
            self.assertEqual('class="warning"' in self.page(key), warned, key)
            if warned:
                self.assertNotIn("在车机上安装", self.page(key))
                self.assertFalse((self.path / "install" / f"{key}.html").exists())
                self.assertNotIn(f"install/{key}.html", self.page(key))

    def test_guides_and_picker(self):
        raw = (self.path / "choices.js").read_text().removeprefix("const guideApps = ").strip().removesuffix(";")
        choices = by_id(json.loads(raw))
        self.assertEqual(choices.keys(), self.registry.keys())
        for key, app in self.apps.items():
            with self.subTest(key=key):
                self.assertEqual(choices[key]["warning"], bool(app["warning"]))
                self.assertEqual(choices[key]["systems"], self.rows[key]["mguHmi"])
                if app["warning"]:
                    continue
                path = self.path / "install" / f"{key}.html"
                page = self.pages[path]
                body = path.read_text()
                self.assertTrue({"prepare", "source", "runtime", "install"} <= page.targets)
                self.assertIn('href="../faq.html#network"', body)
                self.assertIn(f'data-systems="{" ".join(app["mguHmi"])}"', body)
                self.assertIn(escape(app["name"]), body)
                self.assertIn(f'v{app["version"]}', body)
                self.assertEqual(page.tools, self.pages[self.path / "apps" / path.name].tools)
                for source in ("runtime", "cockpit"):
                    self.assertEqual(ADDRESSES[source] in body, bool(self.plans[key].from_source(source)))
                if not app["requires"]:
                    self.assertIn("未声明额外的运行组件", body)
                if app.get("build") == "unit":
                    self.assertIn("构建中", body)

    def test_all_transitive_requirements(self):
        for key, app in self.apps.items():
            with self.subTest(key=key):
                tools = {**self.catalogs["runtime"], **self.catalogs["source"]}
                if app["runtime"]:
                    tools.update(self.catalogs["cockpit"])
                expected = {}
                pending = [app]
                while pending:
                    row = pending.pop()
                    for child, minimum in row["requires"].items():
                        if child not in expected:
                            pending.append(tools[child])
                        expected.setdefault(child, []).append(tuple(map(int, minimum.split("."))))
                plan = self.plans[key]
                self.assertEqual(plan.items.keys(), expected.keys())
                for dep, limits in expected.items():
                    req = plan.items[dep]
                    self.assertEqual(tuple(map(int, req.minimum.split("."))), max(limits))
                    self.assertEqual(req.tool.row["version"], tools[dep]["version"])
                    self.assertIn(f'data-minimum="{req.minimum}" data-current="{req.tool.row["version"]}"', self.page(key))
                indirect = len(expected) - len(app["requires"])
                self.assertEqual(self.page(key).count("<em>间接依赖</em>"), indirect)

    def test_component_lookup_and_capabilities(self):
        directory = self.path / "components.html"
        self.assertEqual(len(self.tools), sum(len(rows) for rows in self.catalogs.values()))
        for tool in self.tools:
            self.assertIn(tool.anchor, self.pages[directory].targets)
        self.assertIn("标准运行组件源", self.page("robertn_store"))
        self.assertIn("renderer", self.page("m_power"))
        self.assertIn("components.html#source-idrive7-renderd", self.page("m_power"))
        self.assertIn("components.html#runtime-mgu-render", self.page("m_power"))
        self.assertIn("mgu-python", self.plans["robertn_store"].items)

    def test_same_id_in_multiple_sources(self):
        for key, special in self.catalogs["cockpit"].items():
            standard = self.catalogs["source"].get(key) or self.catalogs["runtime"].get(key)
            if not standard:
                continue
            for app_id, plan in self.plans.items():
                if key not in plan.items:
                    continue
                dedicated = self.apps[app_id]["runtime"] == COCKPIT
                selected, other = (special, standard) if dedicated else (standard, special)
                tool = plan.items[key].tool
                self.assertEqual(tool.row, selected)
                self.assertEqual(tool.other_version, other["version"])
                self.assertIn(f'data-alternative="{tool.other_version}"', self.page(app_id))

    def test_remove_outdated_guides(self):
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp)
            old_pages = [dest / "install/old_app.html", dest / "apps/old_app.html"]
            old_pages.extend(dest / f"install/{key}.html" for key, app in self.apps.items() if app["warning"])
            for old in old_pages:
                old.parent.mkdir(exist_ok=True)
                old.write_text("old")
            generate(self.doc, dest, self.records)
            for old in old_pages:
                self.assertFalse(old.exists(), old)

    def test_bad_dependency_graph(self):
        app = dict(id="example", mguHmi=["ID7"], requires={"parent": "1.0.0"})
        tools = {"parent": Tool("source", dict(id="parent", version="1.0.0", requires={"child": "0.10.0"}))}
        with self.assertRaisesRegex(ValueError, "缺少运行组件 child"):
            resolve(app, tools)
        child = dict(id="child", version="0.9.9", requires={})
        tools["child"] = Tool("runtime", child)
        with self.assertRaisesRegex(ValueError, "至少为 0.10.0"):
            resolve(app, tools)
        child.update(version="0.10.1", requires={"parent": "1.0.0"})
        with self.assertRaisesRegex(ValueError, "循环依赖"):
            resolve(app, tools)
        child.update(requires={}, mguHmi=["ID8"])
        with self.assertRaisesRegex(ValueError, "车机系统不匹配"):
            resolve(app, tools)
        child.update(mguHmi=["ID7"], mguNeeds=["renderer"])
        with self.assertRaisesRegex(ValueError, "提供 renderer"):
            resolve(app, tools)

    def test_faq_and_source_addresses(self):
        faq = self.pages[self.path / "faq.html"]
        self.assertTrue({"network", "tools-only", "failed", "cockpit", "missing", "renderer", "store-update"} <= faq.targets)
        readme = (ROOT / "README.md").read_text()
        guide = (self.path / "guide.html").read_text()
        for address in ADDRESSES.values():
            self.assertIn(address, readme)
            self.assertIn(f'<code>{address}</code>', guide)
        self.assertIn("<!-- upstream-table:start -->", readme)
        self.assertIn("<!-- upstream-table:end -->", readme)

    def test_hotspot_proxy_help(self):
        faq = (self.path / "faq.html").read_text()
        network = faq.split('id="network"', 1)[1].split("</details>", 1)[0]
        self.assertIn('href="./faq.html#network"', (self.path / "guide.html").read_text())
        self.assertIn('data-filter="source install"', network)
        self.assertIn("ECONNRESET", network)
        for text in (network, (ROOT / "README.md").read_text()):
            for term in ("64 MB", "手机热点", "VPN", "局域网", "Quantumult X", "HTTP 代理服务器",
                         "Shadowrocket", "代理共享", "启用共享", "设置 → 网络选项 → 代理",
                         "http://手机IP:端口", "设置 → 立即检查"):
                self.assertIn(term, text)

    def test_lookup(self):
        self.assertEqual(list(readings(["音乐封面背景", "换挡提示", "地图"])),
                         ["yinyuefengmianbeijing yyfmbj", "huandangtishi hdts", "ditu dt"])
        index = (self.path / "index.html").read_text(encoding="utf-8")
        self.assertIn("Redline|redline|huandangtishi hdts", index)
        self.assertIn("cauliflowermossgrape/idrive7-apps", index)

    def test_reject_mismatched_catalog(self):
        bad = deepcopy(self.doc)
        bad["components"].append(bad["components"][0])
        with self.assertRaisesRegex(ValueError, "重复"):
            collect(bad, self.content)
        bad = deepcopy(self.doc)
        row = next(x for x in bad["components"] if x["kind"] == "app" and x.get("icon"))
        row["version"] = "999.999.999"
        with self.assertRaisesRegex(ValueError, "版本"):
            collect(bad, self.content)
        row["version"] = self.rows[row["id"]]["version"]
        row["iconSha256"] = "0" * 64
        with self.assertRaisesRegex(ValueError, "图标"):
            collect(bad, self.content)


class History(unittest.TestCase):
    def test_release_pagination(self):
        first = [{"id": i} for i in range(100)]
        last = [{"id": 100}]
        with patch("history.subprocess.check_output", side_effect=[json.dumps(first), json.dumps(last)]) as get:
            self.assertEqual(fetch_releases(), first + last)
            self.assertTrue(get.call_args_list[1].args[0][-1].endswith("&page=2"))

    def test_live_cutoff_and_unpublished_assets(self):
        def release(number, **extra):
            commit = f"{number:040x}"
            return dict(name=f"v2026.12.25.{number}", tag_name="packages-" + commit,
                        target_commitish=commit, published_at=f"2026-12-25T01:00:{number:02d}Z",
                        draft=False, prerelease=False, assets=[]) | extra

        live = release(10)
        candidates = [release(11), live, release(9), release(8, draft=True), release(7, prerelease=True),
                      {"tag_name": "catalog"}, {"tag_name": "unmanaged"}]
        published = batches(candidates, live["target_commitish"])
        self.assertEqual([b.name for b, _ in published], ["v2026.12.25.9", "v2026.12.25.10"])
        with self.assertRaisesRegex(ValueError, "缺少正式目录"):
            batches(candidates, "a" * 40)

    def test_relinked_release_uses_verified_snapshot(self):
        original, current = "a" * 40, "b" * 40
        tag = "packages-" + original
        release = dict(name="v2026.12.25.1", tag_name=tag, target_commitish=original,
                       published_at="2026-12-25T01:00:01Z", draft=False, prerelease=False, assets=[])
        with patch("history.BATCH_SNAPSHOTS", {tag: current}):
            for target in (original, current):
                release["target_commitish"] = target
                batch = batches([release], original)[0][0]
                self.assertEqual((batch.commit, batch.tag), (current, tag))
            release["target_commitish"] = "c" * 40
            with self.assertRaises(ValueError):
                batches([release], original)

    def test_intermediate_changes_and_verification(self):
        def batch(version):
            return Batch("a" * 40, 1, "测试"), [
                {"name": "catalog.json"},
                dict(name=f"app@{version}.tgz", digest="sha256:" + "a" * 64, state="uploaded"),
            ]

        notes = {"app@1.0.2": "新增显示选项。", "app@1.0.3": "修正显示位置。"}
        rows = {"app": dict(kind="app", version="1.0.3", artifact={"sha256": "a" * 64})}
        releases = [batch("1.0.1"), batch("1.0.3")]
        changes = package_changes(releases, rows, notes)
        self.assertTrue(changes[0].initial)
        self.assertEqual(changes[1].summary, "新增显示选项。 修正显示位置。")
        with self.assertRaisesRegex(ValueError, "重复发布或降级"):
            package_changes(releases + [batch("1.0.2")], rows, notes)
        with self.assertRaisesRegex(ValueError, "版本或附件摘要"):
            package_changes(releases[:1], rows, notes)
        releases[-1][1][1]["digest"] = "sha256:" + "b" * 64
        with self.assertRaisesRegex(ValueError, "版本或附件摘要"):
            package_changes(releases, rows, notes)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--catalog", type=Path)
    parser.add_argument("--releases", type=Path)
    args, remaining = parser.parse_known_args()
    Site.catalog = args.catalog
    Site.releases = args.releases
    unittest.main(argv=[__file__, *remaining])
