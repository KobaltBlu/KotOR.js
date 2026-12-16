import { createHash } from "crypto";
import {
  LipSyncModelInfo,
  lipSyncMirrors,
  loadRemoteLipSyncFiles,
  verifyLipSyncFile,
} from "@apps/forge/states/tabs/tab-lip-editor/LipSyncModelAssets";

const FILES: Record<string, Uint8Array> = {
  "lip-sync-engine.js": new TextEncoder().encode("self.createLipSyncEngineModule=()=>{};"),
  "lip-sync-engine.wasm": new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]),
  "lip-sync-engine.data": new Uint8Array(1024).map((_, i) => i & 255),
};

function info(): LipSyncModelInfo {
  const files: LipSyncModelInfo["files"] = {};
  for (const [name, bytes] of Object.entries(FILES)) {
    files[name] = { sha256: createHash("sha256").update(bytes).digest("hex"), size: bytes.byteLength };
  }
  return { remote: true, version: "1.0.3", files };
}

function fakeFetch(serve: (url: string) => Uint8Array | number): { fetch: typeof fetch; calls: string[] } {
  const calls: string[] = [];
  const impl = (async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    const body = serve(url);
    return typeof body === "number" ? new Response(null, { status: body }) : new Response(body);
  }) as typeof fetch;
  return { fetch: impl, calls };
}

const fileName = (url: string) => url.slice(url.lastIndexOf("/") + 1);

describe("lip-sync model download", () => {
  it("pins every mirror to the build's release", () => {
    for (const mirror of lipSyncMirrors("1.0.3")) {
      expect(mirror).toMatch(/^https:\/\//);
      expect(mirror).toContain("lip-sync-engine@1.0.3/");
    }
  });

  it("rejects files whose size or checksum don't match the build", async () => {
    const model = info();
    const data = FILES["lip-sync-engine.data"];
    await expect(verifyLipSyncFile("lip-sync-engine.data", data.slice().buffer, model.files["lip-sync-engine.data"])).resolves.toBeUndefined();
    await expect(verifyLipSyncFile("lip-sync-engine.data", data.slice(1).buffer, model.files["lip-sync-engine.data"])).rejects.toThrow(/bytes/);
    const tampered = data.slice();
    tampered[0] ^= 1;
    await expect(verifyLipSyncFile("lip-sync-engine.data", tampered.buffer, model.files["lip-sync-engine.data"])).rejects.toThrow(/checksum/);
  });

  it("downloads each file as a blob URL and reports progress to the full size", async () => {
    const { fetch, calls } = fakeFetch((url) => FILES[fileName(url)]);
    const progress: Array<[number, number]> = [];
    const urls = await loadRemoteLipSyncFiles(info(), (l, t) => progress.push([l, t]), fetch);
    expect(Object.keys(urls).sort()).toEqual(Object.keys(FILES).sort());
    for (const url of Object.values(urls)) expect(url).toMatch(/^blob:/);
    expect(calls.every((u) => u.startsWith(lipSyncMirrors("1.0.3")[0]))).toBe(true);
    const total = Object.values(FILES).reduce((s, b) => s + b.byteLength, 0);
    expect(progress[progress.length - 1]).toEqual([total, total]);
  });

  it("falls back to the next mirror when one fails or serves the wrong file", async () => {
    const [first] = lipSyncMirrors("1.0.3");
    const { fetch, calls } = fakeFetch((url) => {
      if (url.startsWith(first)) return url.endsWith(".data") ? new Uint8Array(1024) : 503;
      return FILES[fileName(url)];
    });
    const urls = await loadRemoteLipSyncFiles(info(), undefined, fetch);
    expect(Object.keys(urls)).toHaveLength(3);
    expect(calls.filter((u) => !u.startsWith(first))).toHaveLength(3);
  });

  it("says the internet is needed when no mirror answers", async () => {
    const { fetch } = fakeFetch(() => 404);
    await expect(loadRemoteLipSyncFiles(info(), undefined, fetch)).rejects.toThrow(/internet connection/);
  });
});
