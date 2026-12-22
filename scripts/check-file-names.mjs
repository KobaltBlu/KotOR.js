/**
 * Enforces the KotOR.js file naming rules (see CONTRIBUTING.md):
 *   PascalCase.ts  → the file exports a class, enum, interface, type or component
 *   camelCase.ts   → the file exports functions and constants. An error class
 *                    beside them is fine; any other class needs PascalCase
 *   folders        → lowercase, kebab-case when more than one word
 *   tests          → <subject>[.<behaviour>].test.ts, with a PascalCase or
 *                    camelCase subject
 *                    a test named after the module it imports sits in the
 *                    same folder under src/tests/ as that module does in src/
 *   siblings       → a file and a folder may not differ only by letter case
 *
 * Only files tracked by git are checked.
 *
 * Usage:
 *   node scripts/check-file-names.mjs
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const PASCAL = /^[A-Z][A-Za-z0-9]*$/;
const CAMEL = /^[a-z][A-Za-z0-9]*$/;
const FOLDER = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const SPECIAL_FOLDER = /^__[a-z0-9]+__$/;

const hasModifier = (node, kind) => !!node.modifiers?.some((m) => m.kind === kind);

/** An error thrown by the functions in a file does not make it a class file. */
const isMainClass = (name) => !name?.endsWith('Error');

/** What a module exports: names, declared types, and whether one is a class. */
function readExports(file) {
  const kind = file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(file, fs.readFileSync(path.join(ROOT, file), 'utf8'), ts.ScriptTarget.Latest, false, kind);
  const classes = new Set();
  const names = new Set();
  const types = new Set();
  let hasDefault = false;
  let hasStar = false;
  let hasClass = false;

  for (const node of source.statements) {
    if (ts.isClassDeclaration(node) && node.name && isMainClass(node.name.text)) classes.add(node.name.text);
  }
  for (const node of source.statements) {
    if (ts.isExportAssignment(node)) {
      hasDefault = true;
      if (ts.isIdentifier(node.expression)) {
        names.add(node.expression.text);
        if (classes.has(node.expression.text)) hasClass = true;
      }
    } else if (ts.isExportDeclaration(node)) {
      if (!node.exportClause) hasStar = true;
      else if (ts.isNamedExports(node.exportClause)) {
        for (const el of node.exportClause.elements) {
          names.add(el.name.text);
          if (!node.moduleSpecifier && classes.has((el.propertyName ?? el.name).text)) hasClass = true;
        }
      } else names.add(node.exportClause.name.text);
    } else if (hasModifier(node, ts.SyntaxKind.ExportKeyword)) {
      if (hasModifier(node, ts.SyntaxKind.DefaultKeyword)) hasDefault = true;
      if (ts.isClassDeclaration(node) && isMainClass(node.name?.text)) hasClass = true;
      if (ts.isClassDeclaration(node) || ts.isEnumDeclaration(node) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) {
        if (node.name) types.add(node.name.text);
      }
      if (ts.isVariableStatement(node)) {
        for (const d of node.declarationList.declarations) {
          if (ts.isIdentifier(d.name)) names.add(d.name.text);
        }
      } else if (node.name) names.add(node.name.text);
    }
  }
  return { names, types, hasClass, hasDefault, hasStar };
}

/** @returns {string | null} why the file name breaks a rule */
function checkFile(file) {
  const name = path.posix.basename(file);
  if (/^index\.tsx?$/.test(name) || name.endsWith('.d.ts')) return null;

  if (file.startsWith('src/tests/') && /\.test\.tsx?$/.test(name)) {
    const subject = name.split('.')[0];
    return PASCAL.test(subject) || CAMEL.test(subject)
      ? null
      : 'test names start with a PascalCase or camelCase subject';
  }

  const base = name.replace(/(\.worklet)?\.tsx?$/, '');
  if (file.startsWith('src/tests/')) {
    return base.split('.').every((s) => PASCAL.test(s) || CAMEL.test(s)) ? null : 'use PascalCase or camelCase';
  }
  const { names, types, hasClass, hasDefault, hasStar } = readExports(file);
  // Classes named after a GUI control, such as LBL_MapView, keep that name.
  if (types.has(base)) return null;
  if (!PASCAL.test(base) && !CAMEL.test(base)) {
    return 'use PascalCase for a type or component, camelCase for functions';
  }
  if (CAMEL.test(base)) return hasClass ? 'exports a class, so use PascalCase' : null;
  const exportsType = types.size > 0 || [...names].some((n) => PASCAL.test(n) && n !== n.toUpperCase());
  if (names.size > 0 && !exportsType && !hasDefault && !hasStar && !names.has(base)) {
    return 'exports only functions or constants, so use camelCase';
  }
  return null;
}

const tracked = execFileSync('git', ['ls-files', '-z', '--', 'src'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 })
  .split('\0')
  .filter((f) => /\.tsx?$/.test(f) && fs.existsSync(path.join(ROOT, f)));

/** @type {Map<string, string>} path → reason */
const violations = new Map();
const folders = new Set();

/** Module name → the test folders that mirror where modules of that name live. */
const mirrors = new Map();
for (const file of tracked) {
  if (file.startsWith('src/tests/')) continue;
  const name = path.posix.basename(file).replace(/\.tsx?$/, '');
  mirrors.set(name, (mirrors.get(name) ?? new Set()).add(`src/tests/${path.posix.dirname(file).slice('src/'.length)}`));
}
/** The release workflows run these folders as a whole, so they stay together. */
const GROUPED_TESTS = /^src\/tests\/apps\/(electron|tauri|webpack)\//;

/** @returns {string | null} the folder a test belongs in, if it is elsewhere */
function misplacedTest(file) {
  if (!file.startsWith('src/tests/') || !/\.test\.tsx?$/.test(file) || GROUPED_TESTS.test(file)) return null;
  const subject = path.posix.basename(file).split('.')[0];
  const homes = mirrors.get(subject);
  if (homes?.size !== 1 || homes.has(path.posix.dirname(file))) return null;
  const importsSubject = new RegExp(`/${subject}(\\.tsx?)?['"]`).test(fs.readFileSync(path.join(ROOT, file), 'utf8'));
  return importsSubject ? [...homes][0] : null;
}

for (const file of tracked) {
  const reason = checkFile(file);
  if (reason) violations.set(file, reason);
  const home = misplacedTest(file);
  if (home) violations.set(file, `tests ${path.posix.basename(file).split('.')[0]}, so it belongs in ${home}/`);
  for (let dir = path.posix.dirname(file); dir !== 'src' && dir !== '.'; dir = path.posix.dirname(dir)) folders.add(dir);
}
for (const dir of folders) {
  const name = path.posix.basename(dir);
  if (!FOLDER.test(name) && !SPECIAL_FOLDER.test(name)) violations.set(`${dir}/`, 'use lowercase or kebab-case for folders');
}
const folderByLowerCase = new Map([...folders].map((d) => [d.toLowerCase(), d]));
for (const file of tracked) {
  const twin = folderByLowerCase.get(file.replace(/\.tsx?$/, '').toLowerCase());
  if (twin && !violations.has(file)) violations.set(file, `differs from the folder ${twin}/ only by letter case or extension`);
}

if (violations.size === 0) {
  console.log('File name check: OK (0 violations)');
} else {
  console.log(`File name check: ${violations.size} violation(s)\n`);
  for (const [file, reason] of [...violations].sort()) console.log(`  ${file}\n    ${reason}`);
  process.exitCode = 1;
}
