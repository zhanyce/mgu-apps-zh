#!/usr/bin/env node
/**
 * Keeps the licence files the head-unit app has to carry beside itself.
 *
 * The Store stages only `oap/tree/` into `/var/opt/<id>/`, and that tree is
 * also what the source package from `npm run oap:build` contains. The app
 * links `src/jsnes.js`, which is Apache-2.0 code, so a copy of the licence and
 * this repository's NOTICE have to be in the tree — not only at the
 * repository root, which never reaches the unit (Apache-2.0 §4(a) and §4(d)).
 *
 *   npm run licences:sync                 copy LICENSE, NOTICE and licenses/* into oap/tree/
 *   node oap/tools/licences.mjs --check    fail when the copies are missing or stale
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const oap = path.resolve(here, "..");
const root = path.resolve(oap, "..");

/** Every file the app carries: the two at the root, then each licence text. */
export function licenceFiles(rootDir) {
  const base = rootDir || root;
  const names = fs
    .readdirSync(path.join(base, "licenses"))
    .filter((name) => name.endsWith(".txt"))
    .sort();
  return ["LICENSE", "NOTICE", ...names.map((name) => `licenses/${name}`)];
}

/** `[]` when `treeDir` carries exactly the current copies, else what is wrong. */
export function verify(treeDir, rootDir) {
  const base = rootDir || root;
  const problems = [];
  const expected = licenceFiles(base);
  for (const rel of expected) {
    const to = path.join(treeDir, rel);
    if (!fs.existsSync(to)) {
      problems.push(`oap/tree/${rel} is missing: run npm run licences:sync`);
      continue;
    }
    if (!fs.readFileSync(to).equals(fs.readFileSync(path.join(base, rel)))) {
      problems.push(`oap/tree/${rel} is out of date: run npm run licences:sync`);
    }
  }
  const shipped = path.join(treeDir, "licenses");
  if (fs.existsSync(shipped)) {
    for (const name of fs.readdirSync(shipped)) {
      if (expected.indexOf(`licenses/${name}`) < 0) {
        problems.push(`oap/tree/licenses/${name} is not one of the repository's licence texts: run npm run licences:sync`);
      }
    }
  }
  return problems;
}

/** Copies them, and removes a copy whose text is no longer in `licenses/`. */
export function sync(treeDir, rootDir) {
  const base = rootDir || root;
  const expected = licenceFiles(base);
  for (const rel of expected) {
    const to = path.join(treeDir, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(base, rel), to);
  }
  const shipped = path.join(treeDir, "licenses");
  if (fs.existsSync(shipped)) {
    for (const name of fs.readdirSync(shipped)) {
      if (expected.indexOf(`licenses/${name}`) < 0) fs.rmSync(path.join(shipped, name));
    }
  }
  return expected.length;
}

/* Imported by oap/tools/build.mjs for its checks; a CLI when run directly. */
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const tree = path.join(oap, "tree");
  if (process.argv.indexOf("--check") >= 0) {
    const problems = verify(tree, root);
    if (problems.length) {
      console.error(problems.join("\n"));
      process.exit(1);
    }
    console.log(`oap/tree carries all ${licenceFiles(root).length} licence files`);
  } else {
    const count = sync(tree, root);
    console.log(`copied ${count} licence files into oap/tree/`);
  }
}
