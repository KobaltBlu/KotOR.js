/**
 * Run a TypeScript script that imports engine modules under Node.
 *
 * Usage: node scripts/run-ts.mjs <script.ts> [script options]
 *
 * Path aliases come from tsconfig.json, shaders load as text, and the window
 * shim is in place before any engine module loads.
 */
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { mkdtemp, rm } from 'node:fs/promises';
import { rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [script, ...args] = process.argv.slice(2);
if (!script) {
  console.error('Usage: node scripts/run-ts.mjs <script.ts> [script options]');
  process.exit(1);
}
const entry = path.resolve(script);

// Inside node_modules, so the bundle finds the project's packages and git ignores it.
const outDir = await mkdtemp(path.join(root, 'node_modules', '.run-ts-'));
process.on('exit', () => rmSync(outDir, { recursive: true, force: true }));
const outfile = path.join(outDir, 'script.cjs');

try {
  await build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    packages: 'external',
    tsconfig: path.join(root, 'tsconfig.json'),
    inject: [path.join(root, 'scripts', 'lib', 'node-window-shim.cjs')],
    define: { __dirname: JSON.stringify(path.dirname(entry)), __filename: JSON.stringify(entry) },
    loader: { '.wgsl': 'text', '.glsl': 'text', '.vert': 'text', '.frag': 'text' },
    sourcemap: 'inline',
    logLevel: 'error',
  });
} catch {
  await rm(outDir, { recursive: true, force: true });
  process.exit(1);
}

process.setSourceMapsEnabled(true);
process.argv = [process.argv[0], entry, ...args];
createRequire(import.meta.url)(outfile);
