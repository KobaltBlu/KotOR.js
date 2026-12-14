/*
 * KotOR.js offline support.
 *
 * Player game files never pass through here; they are read from the player's
 * own folder. This worker only keeps the site's own files (pages, scripts,
 * workers, wasm, fonts, images) so the installed app opens without a network.
 *
 * Every deploy is one release. The release id and its file list are stamped
 * into this file after the build (scripts/generate-manifest.js), so the
 * browser sees a changed worker exactly when the site's files change. Each
 * release keeps its files in its own cache, and pages are always served from
 * the release that is active, so a page never mixes files from two deploys.
 *
 * - Core files (launcher, engine, game) are cached when the release installs.
 * - Forge and the debugger are large and optional, so their files are cached
 *   the first time they are loaded.
 * - Files that did not change since the previous release are copied from its
 *   cache instead of downloaded again.
 * - A new release waits until no page is using the old one, or until the
 *   launcher is the only page open and asks it to take over.
 */

/* @release-start */
const RELEASE = null;
/* @release-end */

const CACHE_PREFIX = 'kotorjs-';
const META_PATH = '__release.json';

/** Files cached when a release installs; the rest are cached on first use. */
const LAZY_PREFIXES = ['forge/', 'debugger/'];

/** Files a release never serves. */
function isExcluded(path) {
  return path.endsWith('.map')
    || path.endsWith('.LICENSE.txt')
    // Source art and desktop icons that ship in the build but no page loads.
    || path.endsWith('.psd')
    || path.endsWith('.icns')
    || path.startsWith('electron/')
    || path === 'sw.js'
    || path === 'web-manifest.json'
    || path === 'server.js';
}

function isLazy(path) {
  return LAZY_PREFIXES.some((prefix) => path.startsWith(prefix));
}

const releaseFiles = new Map();
if (RELEASE && RELEASE.files) {
  for (const [path, info] of Object.entries(RELEASE.files)) {
    if (!isExcluded(path)) releaseFiles.set(path, info);
  }
}

const cacheName = RELEASE ? `${CACHE_PREFIX}${RELEASE.id}` : null;

/** "sha256-<hex>" of some bytes, matching the deploy file list. */
async function hashOf(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  return `sha256-${hex}`;
}

/** A cacheable copy of a response whose body has already been read. */
function rebuild(response, bytes) {
  return new Response(bytes, { status: response.status, statusText: response.statusText, headers: response.headers });
}

/** Downloads one file and checks it is the copy this release lists. */
async function fetchVerified(path, info) {
  const response = await fetch(`/${path}`, { cache: 'no-store' });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  const bytes = await response.arrayBuffer();
  if ((await hashOf(bytes)) !== info.hash) throw new Error(`${path}: content does not match this release`);
  return rebuild(response, bytes);
}

/** Earlier releases' caches, newest first, with the file hashes each holds. */
async function previousReleases() {
  const names = (await caches.keys()).filter((name) => name.startsWith(CACHE_PREFIX) && name !== cacheName);
  const releases = [];
  for (const name of names) {
    const cache = await caches.open(name);
    const meta = await cache.match(`/${META_PATH}`);
    if (!meta) continue;
    try {
      const data = await meta.json();
      releases.push({ cache, files: data.files || {}, timestamp: data.timestamp || 0 });
    } catch (e) { /* unreadable meta; skip that cache */ }
  }
  return releases.sort((a, b) => b.timestamp - a.timestamp);
}

/** Puts a file in the new cache, reusing an unchanged copy when one exists. */
async function cacheFile(cache, path, info, previous) {
  for (const release of previous) {
    if (release.files[path] !== info.hash) continue;
    const copy = await release.cache.match(`/${path}`);
    if (copy) {
      await cache.put(`/${path}`, copy);
      return;
    }
  }
  await cache.put(`/${path}`, await fetchVerified(path, info));
}

async function installRelease() {
  if (!cacheName) return;
  const cache = await caches.open(cacheName);
  const previous = await previousReleases();
  const core = [...releaseFiles].filter(([path]) => !isLazy(path));

  // A few downloads at a time keeps memory down for the large bundles.
  let next = 0;
  const workers = Array.from({ length: 4 }, async () => {
    while (next < core.length) {
      const [path, info] = core[next++];
      await cacheFile(cache, path, info, previous);
    }
  });
  await Promise.all(workers);

  // Carry over lazily cached files that this release still ships unchanged.
  for (const [path, info] of releaseFiles) {
    if (!isLazy(path)) continue;
    for (const release of previous) {
      if (release.files[path] !== info.hash) continue;
      const copy = await release.cache.match(`/${path}`);
      if (copy) { await cache.put(`/${path}`, copy); break; }
    }
  }

  const files = Object.fromEntries([...releaseFiles].map(([path, info]) => [path, info.hash]));
  await cache.put(`/${META_PATH}`, new Response(JSON.stringify({
    id: RELEASE.id,
    version: RELEASE.version,
    timestamp: RELEASE.timestamp,
    files,
  }), { headers: { 'Content-Type': 'application/json' } }));
}

self.addEventListener('install', (event) => {
  event.waitUntil(installRelease());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    if (cacheName) {
      const names = await caches.keys();
      await Promise.all(names
        .filter((name) => name.startsWith(CACHE_PREFIX) && name !== cacheName)
        .map((name) => caches.delete(name)));
    }
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'activate-if-alone') {
    event.waitUntil((async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      if (windows.length <= 1) {
        await self.skipWaiting();
      } else {
        event.source?.postMessage({ type: 'update-waiting', otherPages: windows.length - 1 });
      }
    })());
  } else if (data.type === 'release-info') {
    event.source?.postMessage({
      type: 'release-info',
      id: RELEASE ? RELEASE.id : null,
      version: RELEASE ? RELEASE.version : null,
      files: releaseFiles.size,
    });
  }
});

/** The release path a same-origin URL maps to, or null if it isn't one. */
function releasePath(url) {
  let path = decodeURIComponent(url.pathname).replace(/^\/+/, '');
  if (path === '' || path.endsWith('/')) path += 'index.html';
  if (releaseFiles.has(path)) return path;
  // "/launcher" style links without the trailing slash.
  if (!/\.[a-z0-9]+$/i.test(path) && releaseFiles.has(`${path}/index.html`)) return `${path}/index.html`;
  return null;
}

async function respond(event, path) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(`/${path}`);
  if (cached) return cached;

  // Not cached yet (a lazily cached file, or the core install is still
  // running). Keep the network copy only if it belongs to this release.
  const response = await fetch(`/${path}`);
  if (response.ok) {
    const copy = response.clone();
    event.waitUntil((async () => {
      const bytes = await copy.arrayBuffer();
      if ((await hashOf(bytes)) === releaseFiles.get(path).hash) {
        await cache.put(`/${path}`, rebuild(copy, bytes));
      }
    })().catch(() => { /* no offline copy yet; the next load tries again */ }));
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  if (!cacheName) return;
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const path = releasePath(url);
  if (!path) return;
  event.respondWith(respond(event, path).catch(() => fetch(request)));
});
