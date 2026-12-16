#!/usr/bin/env node
/**
 * Empties a build output folder before a release build, so files left by
 * older builds (renamed chunks, removed workers) never ship.
 *
 *   node scripts/clean-build-dir.mjs dist
 *   node scripts/clean-build-dir.mjs dist-electron
 *   node scripts/clean-build-dir.mjs dist-tauri
 */
import { rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ALLOWED = new Set(['dist', 'dist-electron', 'dist-tauri']);

const target = process.argv[2];
if (!ALLOWED.has(target)) {
  console.error(`clean-build-dir: expected one of ${[...ALLOWED].join(', ')}, got "${target ?? ''}"`);
  process.exit(1);
}

rmSync(path.join(ROOT, target), { recursive: true, force: true });
console.log(`clean-build-dir: emptied ${target}/`);
