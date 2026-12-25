"""Exercise the startup import check without executing third-party code."""
import json
import unittest

from packages import check_modules


def package(files, prefix="package/"):
    data = {"package.json": '{"main":"javascript/app.js"}', **files}
    return {prefix + name: (s.encode(), 0o644) for name, s in data.items()}


class Modules(unittest.TestCase):
    def test_required_dependencies(self):
        for name in ("ev_hv", "lang", "profile_settings"):
            with self.subTest(name=name), self.assertRaisesRegex(ValueError, "missing ./" + name):
                check_modules(package({"javascript/app.js": f"const shared = require('./{name}');"}), "example")

    def test_transitive_and_circular(self):
        files = {"javascript/app.js": "require('./art');",
                 "javascript/art.js": "require('./app'); require('./kit/uplink');"}
        with self.assertRaisesRegex(ValueError, "art.js:1 missing ./kit/uplink"):
            check_modules(package(files, ""), "themes")
        files["javascript/kit/uplink.js"] = "module.exports = require('../config');"
        files["javascript/config.json"] = "{}"
        check_modules(package(files, ""), "themes")

    def test_optional_and_host_fallbacks(self):
        check_modules(package({"javascript/app.js": """
            /* require('./comment') */
            const name = "require('./text')";
            try { require('./optional'); } catch (e) {}
            const pack = installed ? require('./pack') : require('../../kit/runtime/pack');
            function onDemand() { require('./deferred'); }
            require('oap-sdk');
            throw Error('must not execute an app');
        """}), "optional")

    def test_unit_layout(self):
        spec = {"modules": ["src/main.js", "lib/tools.js"]}
        files = {"mgu-app.json": (json.dumps(spec).encode(), 0o644),
                 "src/main.js": (b"require('./tools.js')", 0o644),
                 "lib/tools.js": (b"module.exports = {}", 0o644)}
        check_modules(files, "unit")
        files["lib/tools.js"] = (b"require('./gone')", 0o644)
        with self.assertRaisesRegex(ValueError, "tools.js:1 missing ./gone"):
            check_modules(files, "unit")

    def test_unit_on_demand(self):
        spec = {"modules": ["src/main.js", "lib/client.js"], "onDemand": ["lib/client.js"]}
        files = {"mgu-app.json": (json.dumps(spec).encode(), 0o644),
                 "src/main.js": (b"function start() { return require('./client.js'); }", 0o644),
                 "lib/client.js": (b"require('net'); require('events');", 0o644)}
        check_modules(files, "unit")
        for source in (b"/* example: require('./client.js') */",
                       b"function load() { return require('./main.js'); }",
                       b"require('third-party');"):
            with self.subTest(source=source), self.assertRaisesRegex(ValueError, "client.js:1 onDemand"):
                files["lib/client.js"] = (source, 0o644)
                check_modules(files, "unit")


if __name__ == "__main__":
    unittest.main()
