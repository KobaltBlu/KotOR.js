/**
 * Codemod: rename source files and update every module path that points at them.
 *
 * Takes a JSON file that maps old paths to new ones, relative to the repo root:
 *   { "src/engine/combat/attack-range.ts": "src/engine/combat/attackRange.ts" }
 *
 * Files are moved with `git mv`. String literals that resolve to a moved file
 * (imports, exports, require, jest.mock and so on) are rewritten in the form
 * they were written in: aliases stay aliases, relative paths stay relative.
 * `@file` header comments are updated too.
 *
 * Usage:
 *   node scripts/codemods/rename-modules.mjs <mapping.json> [--dry]
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DRY = process.argv.includes('--dry');
const mappingFile = process.argv.slice(2).find((a) => !a.startsWith('--'));
if (!mappingFile) throw new Error('Usage: rename-modules.mjs <mapping.json> [--dry]');

const ALIASES = { '@core': 'src/core', '@math': 'src/math', '@gpu': 'src/gpu', '@engine': 'src/engine', '@apps': 'src/apps', '@assets': 'src/assets', '@': 'src' };
const EXT = /\.(tsx?|mjs|js)$/;
const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 });

const mapping = new Map(Object.entries(JSON.parse(fs.readFileSync(mappingFile, 'utf8'))));
const tracked = git('ls-files', '-z').split('\0').filter(Boolean);
const trackedSet = new Set(tracked);
const targets = new Set();
for (const [from, to] of mapping) {
  if (!trackedSet.has(from)) throw new Error(`Not a tracked file: ${from}`);
  if (targets.has(to) || (trackedSet.has(to) && !mapping.has(to))) throw new Error(`Target already in use: ${to}`);
  targets.add(to);
}

/** Repo path of the tracked file a specifier resolves to, or null. */
function resolve(spec, fromFile) {
  let base;
  if (spec.startsWith('.')) base = path.posix.join(path.posix.dirname(fromFile), spec);
  else {
    const alias = Object.keys(ALIASES).find((a) => spec.startsWith(`${a}/`));
    if (!alias) return null;
    base = ALIASES[alias] + spec.slice(alias.length);
  }
  return [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].find((c) => trackedSet.has(c)) ?? null;
}

function respell(spec, fromFile, target) {
  const newFrom = mapping.get(fromFile) ?? fromFile;
  let to = mapping.get(target) ?? target;
  if (!EXT.test(spec)) to = to.replace(/\/index\.tsx?$/, '').replace(EXT, '');
  if (spec.startsWith('.')) {
    const rel = path.posix.relative(path.posix.dirname(newFrom), to);
    return rel.startsWith('.') ? rel : `./${rel}`;
  }
  const alias = Object.keys(ALIASES).find((a) => spec.startsWith(`${a}/`));
  return alias + to.slice(ALIASES[alias].length);
}

let rewritten = 0;
let edited = 0;
for (const file of tracked) {
  if (!EXT.test(file) || !fs.existsSync(path.join(ROOT, file))) continue;
  const abs = path.join(ROOT, file);
  const before = fs.readFileSync(abs, 'utf8');
  const folderMoved = mapping.has(file) && path.posix.dirname(mapping.get(file)) !== path.posix.dirname(file);
  let after = before.replace(/(['"`])([.@][^'"`\s$]*)\1/g, (match, quote, spec) => {
    const target = resolve(spec, file);
    if (!target || !(mapping.has(target) || (folderMoved && spec.startsWith('.')))) return match;
    const next = respell(spec, file, target);
    if (next !== spec) rewritten++;
    return `${quote}${next}${quote}`;
  });
  if (mapping.has(file)) {
    after = after.replaceAll(`@file ${path.posix.basename(file)}`, `@file ${path.posix.basename(mapping.get(file))}`);
  }
  if (after !== before) {
    edited++;
    if (!DRY) fs.writeFileSync(abs, after);
  }
}

if (!DRY) {
  for (const [from, to] of mapping) {
    fs.mkdirSync(path.join(ROOT, path.posix.dirname(to)), { recursive: true });
    // Two steps, so a change of letter case works on case-insensitive disks.
    git('mv', from, `${to}.renaming`);
    git('mv', `${to}.renaming`, to);
  }
}
console.log(`${DRY ? '[dry] ' : ''}${mapping.size} file(s) renamed, ${rewritten} path(s) updated in ${edited} file(s)`);
