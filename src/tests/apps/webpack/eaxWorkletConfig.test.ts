/**
 * @jest-environment node
 *
 * The EAX reverb AudioWorklet is built by a compiler of its own that the dev
 * server leaves alone. An AudioWorkletGlobalScope has no `self`, WebSocket or
 * timers, so the hot reload client the dev server adds to every entry it
 * serves throws there before the processor registers, and the reverb never
 * starts.
 */
import { afterEach, describe, expect, it, jest } from "@jest/globals";

// eslint-disable-next-line @typescript-eslint/no-var-requires
const libraryConfig = require("../../../../webpack/KotOR");

describe("EAX reverb worklet build", () => {
  const target = process.env.WEBPACK_TARGET;
  afterEach(() => {
    if (target === undefined) delete process.env.WEBPACK_TARGET;
    else process.env.WEBPACK_TARGET = target;
  });

  it("is not an entry of the library compiler the dev server serves", () => {
    const config = libraryConfig("KotOR.js", "green");
    expect(Object.keys(config.entry)).not.toContain("eax-reverb-worklet");
    expect(config.devServer).not.toBe(false);
  });

  it("is a compiler of its own that the dev server skips", () => {
    const config = libraryConfig.worklet();
    expect(config.entry).toEqual({ "eax-reverb-worklet": "./src/engine/audio/EAXReverbProcessor.worklet.ts" });
    expect(config.devServer).toBe(false);
    expect(config.output.filename).toBe("[name].js");
    expect(config.output.path).toBe(libraryConfig("KotOR.js", "green").output.path);
    // Worklet scopes may not allow eval(), which eval source maps rely on.
    expect(String(config.devtool)).not.toMatch(/eval/);
  });

  it("builds whenever the library does", () => {
    process.env.WEBPACK_TARGET = "kotor,game";
    let names: string[] = [];
    const log = jest.spyOn(console, "log").mockImplementation(() => undefined);
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      names = require("../../../../webpack.config.js").map((c: { name: string }) => c.name);
    });
    log.mockRestore();
    expect(names).toEqual(["kotor", "kotor-worklet", "game"]);
  });
});
