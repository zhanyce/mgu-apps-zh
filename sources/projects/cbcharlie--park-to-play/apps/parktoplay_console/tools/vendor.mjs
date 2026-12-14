#!/usr/bin/env node
/**
 * Rebuilds `oap/src/jsnes.js`, the NES core the head-unit app links.
 *
 * jsnes 2.1.0 ships ES modules (`src/`) and an ES-module bundle (`dist/`), but
 * the car links app modules as CommonJS and runs Node 8: this bundles the
 * library's own source into one CommonJS file for that runtime, with its
 * licence header. The output is committed, so a build of the app needs no
 * bundler; run this only to change the core's version.
 *
 *   npm run oap:vendor
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const oap = path.resolve(here, "..");
const repo = path.resolve(oap, "..");
const out = path.join(oap, "src", "jsnes.js");

let esbuild;
try {
  esbuild = await import("esbuild");
} catch {
  console.error("oap:vendor: esbuild is missing (npm install), it is the only bundler this needs");
  process.exit(1);
}

const entry = path.join(repo, "node_modules", "jsnes", "src", "index.js");
if (!fs.existsSync(entry)) {
  console.error(`oap:vendor: ${entry} is missing; npm install first`);
  process.exit(1);
}
const version = JSON.parse(fs.readFileSync(path.join(repo, "node_modules", "jsnes", "package.json"), "utf8")).version;

const built = await esbuild.build({
  entryPoints: [entry],
  bundle: true,
  format: "cjs",
  platform: "node",
  target: "node8",
  write: false,
  legalComments: "none"
});

const header = `'use strict';
/*
 * jsnes ${version} - a JavaScript NES emulator: 6502 CPU, PPU, APU and mappers.
 *
 * Copyright 2020 Ben Firshman and the jsnes contributors.
 * Licensed under the Apache License, Version 2.0 (see licenses/jsnes-LICENSE.txt).
 * https://github.com/bfirsh/jsnes
 *
 * Vendored, not modified: \`npm run oap:vendor\` bundles the library's own
 * src/index.js into this CommonJS file, because the head unit links app
 * modules as CommonJS and runs Node 8. Do not edit by hand.
 */

`;
fs.writeFileSync(out, header + built.outputFiles[0].text);
console.log(`oap/src/jsnes.js: jsnes ${version}, ${(fs.statSync(out).size / 1024).toFixed(0)} KB`);
