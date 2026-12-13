const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DIST = path.resolve(__dirname, '../dist');
const { version } = require('../package.json');

/** Files left out of the list: this script's own outputs. */
const SKIP = new Set(['manifest.json', 'web-manifest.json', 'sw.js']);

function hashFile(filePath) {
  const buf = fs.readFileSync(filePath);
  return 'sha256-' + crypto.createHash('sha256').update(buf).digest('hex');
}

function walkDir(dir, base, files = {}) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel  = path.relative(base, full).replace(/\\/g, '/');
    if (entry.isDirectory()) {
      walkDir(full, base, files);
    } else if (!SKIP.has(rel)) {
      files[rel] = { hash: hashFile(full), size: fs.statSync(full).size };
    }
  }
  return files;
}

const files = walkDir(DIST, DIST);
const sortedPaths = Object.keys(files).sort();
const sorted = Object.fromEntries(sortedPaths.map((p) => [p, files[p]]));

const manifest = {
  version,
  timestamp: Math.floor(Date.now() / 1000),
  files: sorted,
};

fs.writeFileSync(
  path.join(DIST, 'web-manifest.json'),
  JSON.stringify(manifest, null, 2)
);
console.log(`web-manifest.json written (${sortedPaths.length} files, v${version})`);

/*
 * Stamp the release into the offline worker. The id comes from the file
 * hashes, so the worker changes (and browsers update) exactly when the site's
 * files change.
 */
const swPath = path.join(DIST, 'sw.js');
if (fs.existsSync(swPath)) {
  const id = crypto.createHash('sha256')
    .update(sortedPaths.map((p) => `${p}:${sorted[p].hash}`).join('\n'))
    .digest('hex')
    .slice(0, 16);
  const release = {
    id,
    version,
    timestamp: manifest.timestamp,
    files: Object.fromEntries(sortedPaths.map((p) => [p, { hash: sorted[p].hash }])),
  };
  const marker = /\/\* @release-start \*\/[\s\S]*?\/\* @release-end \*\//;
  const source = fs.readFileSync(swPath, 'utf8');
  if (!marker.test(source)) {
    throw new Error('sw.js has no release marker to stamp');
  }
  fs.writeFileSync(swPath, source.replace(marker,
    () => `/* @release-start */\nconst RELEASE = ${JSON.stringify(release)};\n/* @release-end */`));
  console.log(`sw.js stamped with release ${id}`);
}
