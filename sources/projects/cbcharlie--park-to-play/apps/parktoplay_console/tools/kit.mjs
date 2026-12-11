#!/usr/bin/env node
/**
 * Stages the emulator shell into an `idrive7-apps` checkout.
 *
 *   node oap/tools/kit.mjs /path/to/idrive7-apps
 *   IDRIVE7_APPS=/path/to/idrive7-apps npm run oap:kit
 *
 * The kit builds and runs an app as `apps/<id>/`: one folder, every module at
 * its top level (`build.py` copies `*.js` from there and packs subfolders),
 * `main.js` renamed to the installed `javascript/app.js`. So this writes
 * `apps/parktoplay_console/` from `oap/kit/` plus the modules of `oap/src/`,
 * with `src/app.js` under the name `parktoplay.js` (the kit reserves
 * `app.js` for the renamed `main.js`).
 *
 * Nothing is built or installed here, and the kit's own files are untouched.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const oap = path.resolve(here, "..");
const kitRoot = process.argv[2] || process.env.IDRIVE7_APPS || "";

const die = (text) => {
  console.error(`oap:kit: ${text}`);
  process.exit(1);
};

if (!kitRoot) {
  die("give the checkout: node oap/tools/kit.mjs /path/to/idrive7-apps (or set IDRIVE7_APPS)");
}
const kit = path.resolve(kitRoot);
if (!fs.existsSync(path.join(kit, "kit", "tools", "build.py"))) {
  die(`${kit} is not an idrive7-apps checkout (no kit/tools/build.py)`);
}

const manifest = JSON.parse(fs.readFileSync(path.join(oap, "mgu-app.json"), "utf8"));
const id = manifest.id;
const target = path.join(kit, "apps", id);

const copy = (from, to) => {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
};

fs.rmSync(target, { recursive: true, force: true });
fs.mkdirSync(target, { recursive: true });

/* The spec keeps the version of the package it stands for. */
const spec = JSON.parse(fs.readFileSync(path.join(oap, "kit", "app.json"), "utf8"));
spec.id = id;
spec.version = manifest.version;
fs.writeFileSync(path.join(target, "app.json"), `${JSON.stringify(spec, null, 2)}\n`);

copy(path.join(oap, "kit", "main.js"), path.join(target, "main.js"));
/* Every module `mgu-app.json` lists, flat, with app.js under its own name. */
for (const module of manifest.modules) {
  const name = path.basename(module);
  copy(path.join(oap, module), path.join(target, name === "app.js" ? "parktoplay.js" : name));
}

/* The tile's picture, where the tree already has one. */
const icon = path.join(oap, "tree", "rhmiData", "variantGroups", "Common", "images", `${id}.png`);
if (fs.existsSync(icon)) copy(icon, path.join(target, "icon.png"));

const modules = fs.readdirSync(target).filter((name) => name.endsWith(".js"));
console.log(`apps/${id}/ written to ${target}`);
console.log(`  ${modules.length} modules: ${modules.join(", ")}`);
console.log(`  app.json (${spec.screens.length} screen: ${spec.screens.map((s) => `${s.name} (${s.kind})`).join(", ")}), icon ${fs.existsSync(path.join(target, "icon.png")) ? "yes" : "no"}`);
console.log(`
Run it in the emulator:
  cd ${kit}
  python3 kit/tools/build.py --preview-only ${id}   # no SDK: checks the page and the build
  MGU_RENDERER=software node kit/tools/emu.js ${id}  # http://localhost:8077

The emulator's own build step calls build.py without --preview-only, so it
needs an oap-sdk: node kit/tools/extract_sdk.js <your unit's app.js>, which
writes oap-sdk/ at the checkout's root.`);
