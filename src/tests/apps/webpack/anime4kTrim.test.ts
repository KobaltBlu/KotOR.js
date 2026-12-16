/**
 * The library build trims anime4k-webgpu to the networks the texture upscaler
 * uses (webpack/loaders/anime4k-trim.js).
 */
import * as fs from "fs";
import * as path from "path";

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { trimAnime4k } = require("../../../../webpack/loaders/anime4k-trim.js");

const ROOT = path.resolve(__dirname, "../../../..");
const LIB = fs.readFileSync(path.join(ROOT, "node_modules/anime4k-webgpu/lib/index.js"), "utf8");

function load(code: string): Record<string, unknown> {
  const module = { exports: {} as Record<string, unknown> };
  new Function("module", "exports", code)(module, module.exports);
  return module.exports;
}

/** The network names in the loader's `keep` option in webpack/KotOR.js. */
function configuredNetworks(): string[] {
  const config = fs.readFileSync(path.join(ROOT, "webpack/KotOR.js"), "utf8");
  const match = /anime4k-trim\.js'\),\s*options:\s*\{\s*keep:\s*\[([^\]]*)\]/.exec(config);
  expect(match).not.toBeNull();
  return [...match![1].matchAll(/'(\w+)'/g)].map((m) => m[1]);
}

describe("anime4k trim", () => {
  it("keeps every network the texture upscaler uses", () => {
    const upscaler = fs.readFileSync(path.join(ROOT, "src/engine/render/gpu/GpuTextureUpscaler.ts"), "utf8");
    const used = [...new Set([...upscaler.matchAll(/anime4k\.(\w+)/g)].map((m) => m[1]))];
    expect(used.length).toBeGreaterThan(0);
    expect(configuredNetworks().sort()).toEqual(used.sort());
  });

  it("exports only the kept networks, as working classes, at a fraction of the size", () => {
    const keep = configuredNetworks();
    const { code, kept, total } = trimAnime4k(LIB, keep);
    expect(kept).toBeLessThan(total);
    expect(code.length).toBeLessThan(LIB.length / 4);
    const trimmed = load(code);
    expect(Object.keys(trimmed).sort()).toEqual([...keep].sort());
    for (const name of keep) {
      expect(typeof trimmed[name]).toBe("function");
      // Same class source as the untrimmed package.
      expect(String(trimmed[name])).toBe(String(load(LIB)[name]));
    }
  });

  it("fails the build instead of shipping a broken bundle when the package changes", () => {
    expect(() => trimAnime4k(LIB, ["NoSuchNetwork"])).toThrow(/anime4k-trim/);
    expect(() => trimAnime4k("module.exports = {}", ["CNNx2M"])).toThrow(/anime4k-trim/);
  });
});
