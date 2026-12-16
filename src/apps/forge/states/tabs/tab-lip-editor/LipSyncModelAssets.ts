/**
 * Where Forge gets the lip-sync model (the Rhubarb engine's script, wasm and
 * its 38 MB speech data) for LIP generation.
 *
 * The hosted site serves the files beside Forge. The desktop builds leave them
 * out to keep the download small: the first LIP generation fetches them from a
 * CDN, checks them against the hashes of the release Forge was built with, and
 * keeps them in Cache Storage so later runs (and offline use) skip the download.
 */

export interface LipSyncModelFile {
  sha256: string;
  size: number;
}

export interface LipSyncModelInfo {
  /** True when the build leaves the model out and downloads it on first use. */
  remote: boolean;
  version: string;
  files: Record<string, LipSyncModelFile>;
}

export interface LipSyncAssetPaths {
  wasmPath: string;
  dataPath: string;
  jsPath: string;
  workerScriptUrl: string;
}

export type LipSyncDownloadProgress = (loaded: number, total: number) => void;

const SCRIPT = "lip-sync-engine.js";
const WASM = "lip-sync-engine.wasm";
const DATA = "lip-sync-engine.data";

const MIME: Record<string, string> = {
  [SCRIPT]: "text/javascript",
  [WASM]: "application/wasm",
  [DATA]: "application/octet-stream",
};

const CACHE_NAME = "kotor-forge-lip-sync";

/** Version-pinned mirrors, tried in order. */
export function lipSyncMirrors(version: string): string[] {
  return [
    `https://unpkg.com/lip-sync-engine@${version}/dist/wasm/`,
    `https://cdn.jsdelivr.net/npm/lip-sync-engine@${version}/dist/wasm/`,
  ];
}

/** The build's model info, or undefined outside a webpack build (tests). */
export function lipSyncModelInfo(): LipSyncModelInfo | undefined {
  const info = process.env.LIP_SYNC_MODEL as unknown;
  return info && typeof info === "object" ? (info as LipSyncModelInfo) : undefined;
}

function localBase(): URL {
  return new URL("wasm/", typeof window !== "undefined" ? window.location.href : "http://localhost/forge/");
}

export async function sha256Hex(bytes: ArrayBuffer): Promise<string | undefined> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return undefined;
  const digest = new Uint8Array(await subtle.digest("SHA-256", bytes));
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Throws unless the bytes are the file this build expects. */
export async function verifyLipSyncFile(name: string, bytes: ArrayBuffer, expected: LipSyncModelFile): Promise<void> {
  if (bytes.byteLength !== expected.size) {
    throw new Error(`${name}: expected ${expected.size} bytes, got ${bytes.byteLength}`);
  }
  const hash = await sha256Hex(bytes);
  if (hash !== undefined && hash !== expected.sha256) {
    throw new Error(`${name}: checksum mismatch`);
  }
}

async function openCache(): Promise<Cache | undefined> {
  try {
    return typeof caches !== "undefined" ? await caches.open(CACHE_NAME) : undefined;
  } catch {
    return undefined;
  }
}

function cacheKey(version: string, name: string): string {
  // A stable same-origin-looking key; the version keeps releases apart.
  return `https://lip-sync-model.invalid/${version}/${name}`;
}

async function readBody(response: Response, onBytes: (n: number) => void): Promise<ArrayBuffer> {
  if (!response.body) {
    const buf = await response.arrayBuffer();
    onBytes(buf.byteLength);
    return buf;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    length += value.byteLength;
    onBytes(value.byteLength);
  }
  const out = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out.buffer;
}

async function download(
  info: LipSyncModelInfo,
  name: string,
  onBytes: (n: number) => void,
  fetchImpl: typeof fetch,
): Promise<ArrayBuffer> {
  const expected = info.files[name];
  const errors: string[] = [];
  for (const mirror of lipSyncMirrors(info.version)) {
    let counted = 0;
    try {
      const response = await fetchImpl(mirror + name, { cache: "no-store" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const bytes = await readBody(response, (n) => {
        counted += n;
        onBytes(n);
      });
      await verifyLipSyncFile(name, bytes, expected);
      return bytes;
    } catch (error) {
      onBytes(-counted);
      errors.push(`${mirror}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  throw new Error(`Could not download the lip-sync model (${name}). An internet connection is needed the first time.\n${errors.join("\n")}`);
}

/**
 * Model files as blob: URLs, from the cache or downloaded. The blobs are typed
 * so the wasm can stream-compile.
 */
export async function loadRemoteLipSyncFiles(
  info: LipSyncModelInfo,
  onProgress?: LipSyncDownloadProgress,
  fetchImpl: typeof fetch = fetch,
): Promise<Record<string, string>> {
  const cache = await openCache();
  const names = [SCRIPT, WASM, DATA];
  const total = names.reduce((sum, n) => sum + info.files[n].size, 0);
  let loaded = 0;
  const bump = (n: number) => {
    loaded += n;
    onProgress?.(loaded, total);
  };

  const urls: Record<string, string> = {};
  for (const name of names) {
    const key = cacheKey(info.version, name);
    let bytes: ArrayBuffer | undefined;
    const cached = await cache?.match(key).catch((): undefined => undefined);
    if (cached) {
      const candidate = await cached.arrayBuffer();
      try {
        await verifyLipSyncFile(name, candidate, info.files[name]);
        bytes = candidate;
        bump(candidate.byteLength);
      } catch {
        await cache?.delete(key).catch(() => false);
      }
    }
    if (!bytes) {
      bytes = await download(info, name, bump, fetchImpl);
      await cache
        ?.put(key, new Response(bytes, { headers: { "Content-Type": MIME[name] } }))
        .catch((): void => undefined);
    }
    urls[name] = URL.createObjectURL(new Blob([bytes], { type: MIME[name] }));
  }
  return urls;
}

/** Drops cached model files from releases other than this build's. */
export async function pruneLipSyncCache(info: LipSyncModelInfo): Promise<void> {
  const cache = await openCache();
  if (!cache) return;
  const keep = `/${info.version}/`;
  for (const request of await cache.keys()) {
    if (!new URL(request.url).pathname.startsWith(keep)) await cache.delete(request);
  }
}

/** Paths for the worker pool: local files, or downloaded blobs on desktop builds. */
export async function resolveLipSyncAssetPaths(onProgress?: LipSyncDownloadProgress): Promise<LipSyncAssetPaths> {
  const base = localBase();
  const workerScriptUrl = new URL("worker.js", base).href;
  const info = lipSyncModelInfo();
  if (!info?.remote) {
    return {
      wasmPath: new URL(WASM, base).href,
      dataPath: new URL(DATA, base).href,
      jsPath: new URL(SCRIPT, base).href,
      workerScriptUrl,
    };
  }
  const urls = await loadRemoteLipSyncFiles(info, onProgress);
  void pruneLipSyncCache(info).catch((): void => undefined);
  return { wasmPath: urls[WASM], dataPath: urls[DATA], jsPath: urls[SCRIPT], workerScriptUrl };
}
