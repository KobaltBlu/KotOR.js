import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
};

/** The place of a path in a folder, or undefined for one that leads out of it. */
export function placeIn(folder, wanted) {
  const root = path.resolve(folder);
  const place = path.resolve(root, `.${path.sep}${wanted}`);
  return place === root || place.startsWith(root + path.sep) ? place : undefined;
}

/**
 * Serves folders to this computer only, for reading: `folders` by name at
 * /folders/<name>, for readOnlyFolders.page.js, and `site` as a website.
 * Only pages of `origin` may read them, or the site's own when left out.
 */
export async function serveFolders({ folders, site, origin }) {
  const open = new Map();
  const server = http.createServer(async (request, response) => {
    const refuse = (code) => { response.writeHead(code); response.end(); };
    const own = `127.0.0.1:${server.address().port}`;
    // A page elsewhere could reach this by a name of its own that leads here.
    if (request.headers.host !== own) return refuse(403);
    if (request.method !== 'GET') return refuse(405);
    if (origin) response.setHeader('Access-Control-Allow-Origin', origin);
    try {
      const url = new URL(request.url, `http://${own}`);
      const [, , name, action] = url.pathname.split('/');
      if (url.pathname.startsWith('/folders/')) {
        const place = Object.hasOwn(folders, name) ? placeIn(folders[name], url.searchParams.get('path') ?? '') : undefined;
        if (!place) return refuse(403);
        if (action === 'list') {
          const entries = await Promise.all((await fs.promises.readdir(place)).map(async (entry) => {
            try {
              const stat = await fs.promises.stat(path.join(place, entry));
              return { name: entry, isFolder: stat.isDirectory(), size: stat.size, modified: stat.mtimeMs };
            } catch {
              return undefined;
            }
          }));
          response.setHeader('Content-Type', 'application/json');
          response.end(JSON.stringify(entries.filter(Boolean)));
          return undefined;
        }
        if (action !== 'read') return refuse(404);
        const [start, end] = ['start', 'end'].map((key) => Number(url.searchParams.get(key)));
        if (!(start >= 0 && end > start)) return refuse(400);
        if (!open.has(place)) open.set(place, fs.promises.open(place, 'r'));
        const { buffer, bytesRead } = await (await open.get(place)).read(Buffer.allocUnsafe(end - start), 0, end - start, start);
        response.end(buffer.subarray(0, bytesRead));
        return undefined;
      }
      let place = site && placeIn(site, decodeURIComponent(url.pathname));
      if (!place) return refuse(404);
      if ((await fs.promises.stat(place)).isDirectory()) place = path.join(place, 'index.html');
      const body = await fs.promises.readFile(place);
      response.setHeader('Content-Type', TYPES[path.extname(place).toLowerCase()] ?? 'application/octet-stream');
      response.end(body);
    } catch {
      refuse(404);
    }
    return undefined;
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    async close() {
      server.closeAllConnections();
      server.close();
      await Promise.all([...open.values()].map((file) => file.then((each) => each.close(), () => {})));
    },
  };
}
