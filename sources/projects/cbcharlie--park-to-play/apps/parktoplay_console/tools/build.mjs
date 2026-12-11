#!/usr/bin/env node
/**
 * Checks the OAP source package the way the head unit's linker will read it,
 * then packs `oap/` as a source package (`<id>@<version>.tgz`) for a USB stick
 * or a catalog, and writes the `catalog.json` that points at it. The repo-tree
 * layout in `mgu-repo.json` needs no package: the car builds from the folder.
 *
 * These are the rules `tools/oap_link.js` enforces on the head unit
 * (MGU Store `docs/PUBLISHING.md`), plus the tree files the HMI needs:
 *
 * - ids and versions agree across `mgu-app.json`, `tree/package.json` and
 *   `tree/rhmiData/application.json`;
 * - every module in `mgu-app.json` exists and parses as the car's Node 8;
 * - a module requires another app module as `./<file name>` where the file
 *   name is one of `modules` — not `./src/x.js`, and not a file left out of
 *   the list, which is the failure that bites hardest (it stops the install);
 * - every other require is an `sdk` name or a Node builtin;
 * - the tree's `main`, SOME/IP manifest, UI description, entry-point icon
 *   and en_GB strings exist;
 * - the page defines the state `ROOT_STATE` maps the tile to, and every page
 *   it lists is for a head unit `tree/package.json` declares.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { builtinModules } from "node:module";
import { fileURLToPath } from "node:url";
import { tgz } from "../../tools/tgz.mjs";
import { verify as verifyLicences } from "./licences.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const oap = path.resolve(here, "..");
const root = path.resolve(oap, "..");

const problems = [];
const note = (message) => problems.push(message);
const rel = (file) => path.relative(root, file);

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    note(`${rel(file)}: ${error.message}`);
    return null;
  }
}

const manifest = readJson(path.join(oap, "mgu-app.json"));
const treePkg = readJson(path.join(oap, "tree", "package.json"));
const application = readJson(path.join(oap, "tree", "rhmiData", "application.json"));
const treeDir = path.join(oap, "tree");

/* The tree is what the Store stages on the unit, and it carries Apache-2.0
 * code (src/jsnes.js), so its licence and NOTICE have to be there too. */
for (const problem of verifyLicences(treeDir, root)) note(problem);

if (manifest && treePkg && application) {
  const id = manifest.id;
  const version = manifest.version;
  const app = application.application || {};

  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id || "")) note(`id ${id} is not a valid app id`);
  if (!/^\d+\.\d+\.\d+$/.test(version || "")) note(`version ${version} is not x.y.z`);
  if (treePkg.name !== id) note(`tree/package.json name ${treePkg.name} is not ${id}`);
  if (app.name !== id) note(`rhmiData/application.json name ${app.name} is not ${id}`);
  if (treePkg.version !== version) note(`tree/package.json version ${treePkg.version} is not ${version}`);
  if (app.version !== version) note(`rhmiData/application.json version ${app.version} is not ${version}`);

  /* ---- modules ---- */

  const modules = Array.isArray(manifest.modules) ? manifest.modules : [];
  const basenames = new Set();
  if (!modules.length) note("mgu-app.json lists no modules");
  for (const file of modules) {
    if (!fs.existsSync(path.join(oap, file))) {
      note(`missing module ${file}`);
      continue;
    }
    const base = path.posix.basename(file);
    if (basenames.has(base)) {
      note(`${file}: two modules share the file name ${base}; modules are linked by file name`);
    }
    basenames.add(base);
  }
  const moduleNames = new Set([...basenames].map((base) => `./${base}`));

  /* ---- requires ---- */

  const builtin = new Set(builtinModules.flatMap((name) => [name, `node:${name}`]));
  const sdkNames = new Set(Array.isArray(manifest.sdk) ? manifest.sdk : []);
  if (!sdkNames.size) note("mgu-app.json lists no sdk modules");
  const requiredSdk = new Set();

  for (const file of modules) {
    const full = path.join(oap, file);
    if (!fs.existsSync(full)) continue;
    const source = fs.readFileSync(full, "utf8");
    /* The linker reads require('name') literally (tools/oap_link.js). */
    const pattern = /require\(\s*['"]([^'"]+)['"]\s*\)/g;
    let match = pattern.exec(source);
    while (match) {
      const request = match[1];
      if (request.startsWith("./") || request.startsWith("../")) {
        if (!moduleNames.has(request)) {
          note(
            `${file} requires "${request}", which is not one of mgu-app.json's modules ` +
              `(app modules are linked as "./<file name>"; add ${file.slice(0, file.lastIndexOf("/") + 1)}${request.replace(/^\.\//, "")} to modules)`
          );
        }
      } else if (sdkNames.has(request)) {
        requiredSdk.add(request);
      } else if (!builtin.has(request)) {
        note(`${file} requires "${request}": not an app module, a Node builtin or an sdk name in mgu-app.json`);
      }
      match = pattern.exec(source);
    }
  }
  for (const name of sdkNames) {
    if (!requiredSdk.has(name)) note(`sdk names ${name}, which no module requires`);
  }

  /* ---- the staged tree ---- */

  const main = typeof treePkg.main === "string" ? path.posix.normalize(treePkg.main) : "";
  if (!main) note("tree/package.json has no main");
  else if (main !== "javascript/app.js" && !fs.existsSync(path.join(treeDir, main))) {
    /* The linker supplies a donor entry point there and loads javascript/app.js. */
    if (!/^javascript\/[A-Za-z0-9_.-]+\.js$/.test(main)) {
      note(`tree/package.json main ${main} is neither javascript/app.js nor javascript/<file>.js`);
    }
  }
  if (fs.existsSync(path.join(treeDir, "javascript", "app.js"))) {
    note("tree/javascript/app.js exists; the head unit writes it (the source package must not ship it)");
  }
  if (!Array.isArray(treePkg.mguHmi) || treePkg.mguHmi.indexOf("ID7") < 0) {
    note("tree/package.json does not declare mguHmi ID7");
  }
  /* The unit stages the tree by this list, so a licence outside it would not
   * reach the unit even though the package contains it. */
  if (Array.isArray(treePkg.files)) {
    for (const name of ["LICENSE", "NOTICE", "licenses", "config"]) {
      if (treePkg.files.indexOf(name) < 0) {
        note(`tree/package.json files does not list ${name}: the app would be staged without it`);
      }
    }
  }
  /* A newer donor SDK (27.x) builds the app's screens and entry point only
   * when the tree turns both on, and the app then installs and opens
   * nothing at all (idrive7-apps, kit/tools/build.py). */
  const baseConfig = readJson(path.join(treeDir, "config", "base.json"));
  if (!baseConfig) {
    note("tree/config/base.json is missing: a newer donor oap-sdk would build no screens or entry point");
  } else {
    for (const flag of ["rhmiLoadingEnabled", "entryPointLoadingEnabled"]) {
      if (baseConfig[flag] !== true) {
        note(`tree/config/base.json does not set ${flag}: the app would have no screens or no entry point`);
      }
    }
  }

  const settings = treePkg.oapAppSettings || {};
  if (!settings.someipManifest) {
    note("tree/package.json oapAppSettings has no someipManifest, so the app registers no SOME/IP interfaces");
  } else if (!fs.existsSync(path.join(treeDir, settings.someipManifest))) {
    note(`tree/${settings.someipManifest} is missing`);
  } else {
    const someip = readJson(path.join(treeDir, settings.someipManifest));
    const proxies = (someip && someip.proxies) || {};
    const needed = [
      "de.bmw.infotainment.hmi.remote.RemoteHmiApplication",
      "de.bmw.infotainment.hmi.entrypoint.EntryPointManager"
    ];
    for (const name of needed) {
      if (!proxies[name]) note(`tree/${settings.someipManifest} lacks the proxy ${name}, which the entry point needs`);
    }
  }

  const uis = app.uiDescriptions || [];
  const declaredHmi = Array.isArray(treePkg.mguHmi) ? treePkg.mguHmi : [];
  if (!uis.length) note("rhmiData/application.json lists no uiDescriptions");
  const states = new Set();
  for (const ui of uis) {
    for (const key of ["applicationFilePath", "uiDescriptionFilePath"]) {
      const file = ui[key] && path.join(treeDir, "rhmiData", ui[key]);
      if (!file || !fs.existsSync(file)) {
        note(`rhmiData/application.json ${key} ${ui[key]} does not exist`);
        continue;
      }
      if (key !== "uiDescriptionFilePath") continue;
      const description = readJson(file) || {};
      for (const container of Object.values(description.containers || {})) {
        if (container && container.type === "state" && container.name) states.add(container.name);
      }
    }
    for (const hmi of ui.hmi || []) {
      if (declaredHmi.indexOf(hmi) < 0) {
        note(`rhmiData/application.json has a ${hmi} page, which tree/package.json's mguHmi does not declare`);
      }
    }
  }

  /* The tile opens ROOT_STATE: a page that does not define it installs and
   * then opens nothing (the bug this check exists for). */
  const rootState = (() => {
    try {
      const source = fs.readFileSync(path.join(oap, "src", "app.js"), "utf8");
      const match = /ROOT_STATE\s*=\s*['"]([^'"]+)['"]/.exec(source);
      return match ? match[1] : null;
    } catch {
      return null;
    }
  })();
  if (!rootState) note("src/app.js has no ROOT_STATE to map the tile to");
  else if (states.size && !states.has(rootState)) {
    note(
      `no UI description defines the state ${rootState} (src/app.js ROOT_STATE); it defines ${[...states].join(", ")} ` +
        "- regenerate the page from oap/kit/app.json (oap/README.md, 'The HMI page')"
    );
  }

  const entry = (app.entryPoints || [])[0];
  if (!entry) {
    note("rhmiData/application.json has no entryPoints: the Store's tile comes from here");
  } else {
    if (!/^[0-9a-f-]{36}$/.test(entry.uuid || "")) note(`entry point uuid ${entry.uuid} is not a uuid`);
    if (!entry.textId) note("the entry point has no textId");
    const groups = app.variantGroups || [];
    let foundText = false;
    let foundIcon = false;
    for (const group of groups) {
      const language = app.defaultLanguage || "en_GB";
      const texts = group.stringsPath && path.join(treeDir, "rhmiData", group.stringsPath, `${language}.json`);
      if (texts && fs.existsSync(texts)) {
        const table = readJson(texts) || {};
        if (entry.textId && table[entry.textId]) foundText = true;
        else note(`${rel(texts)} has no ${entry.textId} for the tile's label`);
      }
      const icon = group.resourcesPath && path.join(treeDir, "rhmiData", group.resourcesPath, entry.icon || "");
      if (entry.icon && icon && fs.existsSync(icon)) {
        foundIcon = true;
        if (fs.statSync(icon).size > 128 * 1024) note(`${rel(icon)} is over the 128 KiB icon limit`);
      }
    }
    if (!foundText) note(`no ${app.defaultLanguage || "en_GB"} strings file for the entry point`);
    if (entry.icon && !foundIcon) note(`the entry point icon ${entry.icon} is not in any variantGroup's images folder`);
  }
}

/* ---- the car runs Node 8.16: parse every module as that ---- */

if (manifest && Array.isArray(manifest.modules)) {
  let esbuild = null;
  try {
    esbuild = await import("esbuild");
  } catch {
    console.warn("esbuild is not installed; skipping the Node 8 syntax check");
  }
  if (esbuild) {
    for (const file of manifest.modules) {
      const full = path.join(oap, file);
      if (!fs.existsSync(full)) continue;
      try {
        esbuild.transformSync(fs.readFileSync(full, "utf8"), { loader: "js", target: "node8" });
      } catch (error) {
        note(`${file} does not parse as Node 8: ${(error.message || "").split("\n")[0]}`);
      }
    }
  }
}

if (problems.length) {
  console.error(`oap package is not buildable:\n  ${problems.join("\n  ")}`);
  process.exit(1);
}

/* ---- pack ---- */

/* A source package holds mgu-app.json at its root, the modules it names, and
 * the staged tree (without javascript/app.js: the head unit writes that).
 * tools/oap_link.js reads mgu-app.json from the archive root, so a folder
 * prefix here means "mgu-app.json: missing" on the unit. */
const walk = (dir, base, out) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const relPath = path.posix.join(base, entry.name);
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, relPath, out);
    else out.push(relPath);
  }
  return out;
};

const treeFiles = walk(path.join(oap, manifest.tree), manifest.tree, [])
  .filter((file) => file !== `${manifest.tree}/javascript/app.js` && file !== `${manifest.tree}/javascript/build.json`);
const files = [...new Set(["mgu-app.json", ...manifest.modules, ...treeFiles])].sort();

const entries = files.map((file) => ({
  name: file,
  data: fs.readFileSync(path.join(oap, file)),
  mode: 0o644
}));

const outDir = path.join(root, "dist", "store");
fs.mkdirSync(outDir, { recursive: true });
const name = `${manifest.id}@${manifest.version}.tgz`;
const bytes = tgz(entries);
fs.writeFileSync(path.join(outDir, name), bytes);

const sha256 = crypto.createHash("sha256").update(bytes).digest("hex");

/* The catalog the Store's Releases layout reads. The artifact has to be named
 * <id>@<x.y.z>.tgz, and its url is the asset in the catalog release. */
const kit = readJson(path.join(oap, "kit", "app.json")) || {};
const repo = process.env.GITHUB_REPOSITORY || "cbcharlie/park-to-play";
const catalogTag = process.env.PTP_CATALOG_TAG || "catalog";
const iconName = `${manifest.id}.png`;
const icon = path.join(oap, "tree", "rhmiData", "variantGroups", "Common", "images", iconName);
if (fs.existsSync(icon)) fs.copyFileSync(icon, path.join(outDir, iconName));

const catalog = {
  schema: 2,
  components: [
    {
      id: manifest.id,
      kind: "app",
      title: kit.title || manifest.id,
      description: treePkg.description || kit.description || "",
      author: treePkg.author || "",
      version: manifest.version,
      artifact: {
        name,
        size: bytes.length,
        sha256,
        url:
          process.env.PTP_ARTIFACT_URL ||
          `https://github.com/${repo}/releases/download/${catalogTag}/${name}`
      },
      build: "unit",
      uninstallable: true,
      mguHmi: treePkg.mguHmi
    }
  ]
};
if (fs.existsSync(icon)) catalog.components[0].icon = iconName;
fs.writeFileSync(path.join(outDir, "catalog.json"), `${JSON.stringify(catalog, null, 2)}\n`);

console.log(
  [
    `oap source package ok: ${manifest.id}@${manifest.version} (${manifest.modules.length} modules, ${files.length} files)`,
    `wrote dist/store/${name} — ${(bytes.length / 1024).toFixed(0)} KB, sha256 ${sha256}`,
    `wrote dist/store/catalog.json — the Releases layout builds ${manifest.id}@${manifest.version} on the unit`,
    "the head unit also builds it from mgu-repo.json; this archive is for a USB stick or a catalog"
  ].join("\n")
);
