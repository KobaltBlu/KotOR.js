/**
 * Codemod: move three.js math-class references onto the @math library.
 *
 *   THREE.Vector3        -> Vector3   (named import from "@math")
 *   import { Vector3 } from "three"  -> from "@math" (math names only)
 *
 * The `import * as THREE from "three"` line is removed when nothing else in the
 * file still uses THREE. Files that declare their own identifier with the same
 * name (for example a local `class Vector3` mock) are left alone for that name
 * and reported.
 *
 * Usage:
 *   node scripts/codemods/three-math-to-math.mjs [--dry] [paths...]
 * Defaults to src/ when no paths are given.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');

const MATH_NAMES = [
  'Vector2', 'Vector3', 'Vector4', 'Quaternion', 'Euler', 'Matrix3', 'Matrix4',
  'Box2', 'Box3', 'Sphere', 'Plane', 'Frustum', 'Ray', 'Line3', 'Triangle',
  'Color', 'MathUtils', 'Spherical', 'Raycaster', 'Intersection',
];
const MATH_SET = new Set(MATH_NAMES);

const args = process.argv.slice(2);
const DRY = args.includes('--dry');
const targets = args.filter((a) => !a.startsWith('--'));
if (targets.length === 0) targets.push(path.join(ROOT, 'src'));

function walk(p, out = []) {
  const st = fs.statSync(p);
  if (st.isFile()) {
    if (/\.(ts|tsx)$/.test(p) && !p.endsWith('.d.ts')) out.push(p);
    return out;
  }
  for (const ent of fs.readdirSync(p, { withFileTypes: true })) {
    if (ent.name === 'node_modules' || ent.name === 'dist') continue;
    const child = path.join(p, ent.name);
    if (ent.isDirectory()) {
      // Never rewrite the math library itself.
      if (path.relative(ROOT, child).replace(/\\/g, '/') === 'src/math') continue;
      walk(child, out);
    } else {
      walk(child, out);
    }
  }
  return out;
}

/** Identifiers the file declares or imports itself (to avoid shadowing). */
function localNames(src) {
  const names = new Set();
  const declRe = /\b(?:class|interface|type|enum|function|const|let|var)\s+([A-Za-z_$][\w$]*)/g;
  let m;
  while ((m = declRe.exec(src))) names.add(m[1]);
  const importRe = /import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+['"]([^'"]+)['"]/g;
  while ((m = importRe.exec(src))) {
    if (m[2] === 'three' || m[2] === '@math') continue;
    for (const part of m[1].split(',')) {
      const local = part.trim().split(/\s+as\s+/).pop()?.replace(/^type\s+/, '').trim();
      if (local) names.add(local);
    }
  }
  const defaultRe = /import\s+(?:type\s+)?([A-Za-z_$][\w$]*)\s*(?:,|\s+from)/g;
  while ((m = defaultRe.exec(src))) names.add(m[1]);
  return names;
}

const NAMESPACE_IMPORT_RE = /^[ \t]*import\s+(type\s+)?\*\s+as\s+THREE\s+from\s+['"]three['"];?[ \t]*\r?\n?/m;
const NAMED_IMPORT_RE = /^([ \t]*)import\s+(type\s+)?\{([^}]*)\}\s+from\s+['"]three['"];?/gm;

const report = { changed: 0, skippedNames: [] };

for (const file of targets.flatMap((t) => walk(path.resolve(t)))) {
  const original = fs.readFileSync(file, 'utf8');
  let src = original;
  const eol = src.includes('\r\n') ? '\r\n' : '\n';
  const rel = path.relative(ROOT, file).replace(/\\/g, '/');
  const locals = localNames(src);

  const valueNames = new Set();
  const typeNames = new Set();

  // 1. Named imports from "three": move math names to @math.
  src = src.replace(NAMED_IMPORT_RE, (full, indent, typeKw, list) => {
    const keep = [];
    for (const raw of list.split(',')) {
      const part = raw.trim();
      if (!part) continue;
      const isTypePart = /^type\s+/.test(part);
      const name = part.replace(/^type\s+/, '').split(/\s+as\s+/)[0].trim();
      if (MATH_SET.has(name) && !/\s+as\s+/.test(part)) {
        (typeKw || isTypePart ? typeNames : valueNames).add(name);
      } else {
        keep.push(part);
      }
    }
    if (keep.length === 0) return `${indent}__REMOVE_LINE__`;
    return `${indent}import ${typeKw || ''}{ ${keep.join(', ')} } from "three";`;
  });

  // 2. THREE.<MathName> references.
  const nsMatch = src.match(NAMESPACE_IMPORT_RE);
  const nsIsType = !!(nsMatch && nsMatch[1]);
  if (nsMatch) {
    const refRe = new RegExp(`\\bTHREE\\.(${MATH_NAMES.join('|')})\\b`, 'g');
    src = src.replace(refRe, (full, name) => {
      if (locals.has(name)) {
        report.skippedNames.push(`${rel}: ${name}`);
        return full;
      }
      (nsIsType ? typeNames : valueNames).add(name);
      return name;
    });
  }

  if (valueNames.size === 0 && typeNames.size === 0) continue;

  // A name needed as a value must not also be imported type-only.
  for (const n of valueNames) typeNames.delete(n);

  const importLines = [];
  if (valueNames.size) importLines.push(`import { ${[...valueNames].sort().join(', ')} } from "@math";`);
  if (typeNames.size) importLines.push(`import type { ${[...typeNames].sort().join(', ')} } from "@math";`);
  const block = importLines.join(eol);

  // 3. Drop the THREE namespace import if THREE is no longer referenced.
  const stillUsesThree = /\bTHREE\./.test(src.replace(NAMESPACE_IMPORT_RE, ''));

  if (nsMatch) {
    if (stillUsesThree) {
      src = src.replace(NAMESPACE_IMPORT_RE, (line) => line.replace(/\r?\n?$/, '') + eol + block + eol);
    } else {
      src = src.replace(NAMESPACE_IMPORT_RE, block + eol);
    }
  } else if (src.includes('__REMOVE_LINE__')) {
    src = src.replace(/[ \t]*__REMOVE_LINE__/, block);
  } else {
    // Named-import file with remaining three names: add after first three import.
    src = src.replace(/^([ \t]*import[^\n]*from\s+['"]three['"];?)/m, `$1${eol}${block}`);
  }
  src = src.replace(/^[ \t]*__REMOVE_LINE__\r?\n/gm, '');

  if (src !== original) {
    report.changed++;
    if (!DRY) fs.writeFileSync(file, src);
  }
}

console.log(`three-math-to-math: ${report.changed} file(s) ${DRY ? 'would change' : 'changed'}`);
if (report.skippedNames.length) {
  console.log('Skipped (local name collision):');
  for (const s of report.skippedNames) console.log('  ' + s);
}
