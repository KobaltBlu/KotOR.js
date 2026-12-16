#!/usr/bin/env node
/**
 * Builds the production bundles and lists what fills each one: emitted JS
 * files, then source size by npm package or source folder (before
 * minification). Use it to catch a dependency that stops tree-shaking or an
 * app that starts bundling its own engine copy.
 *
 *   npm run analyze                    all apps, desktop (tauri) target
 *   npm run analyze -- forge,debugger  only these apps
 *   BUILD_TARGET=web npm run analyze   another target
 *
 * Writes the full module list to <build folder>/bundle-report.json.
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(ROOT);
process.env.NODE_ENV = 'production';
process.env.BUILD_TARGET ??= 'tauri';
if (process.argv[2]) process.env.WEBPACK_TARGET = process.argv[2];

const require = createRequire(import.meta.url);
const webpack = require('webpack');
const configs = require(path.join(ROOT, 'webpack.config.js'));
const { OUTPUT_ROOT } = require(path.join(ROOT, 'webpack/common.js'));

const MB = (n) => (n / 1048576).toFixed(2).padStart(6) + ' MB';
const KB = (n) => (n / 1024).toFixed(0).padStart(6) + ' KB';

/** npm package, or the first two folders under src/. */
function groupOf(name) {
  const pkg = /node_modules[\\/]((?:@[^\\/]+[\\/])?[^\\/]+)/.exec(name);
  if (pkg) return 'npm:' + pkg[1].replace(/\\/g, '/');
  const parts = name.replace(/^(?:\.\/)?(?:src\/)?/, '').split(/[\\/]/);
  return parts.slice(0, Math.min(2, parts.length - 1)).join('/') || name;
}

/** Leaf modules, skipping webpack's grouping and orphan entries. */
function leafModules(modules, out = []) {
  for (const m of modules ?? []) {
    if (m.modules) leafModules(m.modules, out);
    else if (m.name && !m.orphan) out.push(m);
  }
  return out;
}

webpack(configs, (err, multi) => {
  if (err || !multi) {
    console.error(err);
    process.exit(1);
  }
  if (multi.hasErrors()) {
    console.error(multi.toString({ all: false, errors: true }));
    process.exit(1);
  }
  const report = {};
  for (const stats of multi.stats) {
    const json = stats.toJson({
      all: false, assets: true, modules: true, nestedModules: true, cachedModules: true,
      orphanModules: false, runtimeModules: false, modulesSpace: Infinity, nestedModulesSpace: Infinity,
    });
    const name = stats.compilation.name;
    const assets = json.assets.filter((a) => a.name.endsWith('.js')).sort((a, b) => b.size - a.size);
    const groups = {};
    for (const m of leafModules(json.modules)) groups[groupOf(m.name)] = (groups[groupOf(m.name)] ?? 0) + m.size;
    const ranked = Object.entries(groups).sort((a, b) => b[1] - a[1]);
    report[name] = { assets: assets.map((a) => ({ name: a.name, size: a.size })), groups: Object.fromEntries(ranked) };

    console.log(`\n${name}`);
    for (const a of assets.slice(0, 6)) console.log(`  ${MB(a.size)}  ${a.name}`);
    console.log('  source by package/folder:');
    for (const [group, size] of ranked.slice(0, 15)) console.log(`    ${KB(size)}  ${group}`);
  }
  const out = path.join(OUTPUT_ROOT, 'bundle-report.json');
  fs.writeFileSync(out, JSON.stringify(report, null, 2));
  console.log(`\nFull report: ${path.relative(ROOT, out)}`);
});
