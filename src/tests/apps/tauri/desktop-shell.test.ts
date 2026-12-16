/**
 * @jest-environment node
 *
 * The pages run in desktop mode under either shell: Electron is recognised
 * by its file: origin, Tauri by the marker its bridge sets.
 */
import { afterEach, describe, expect, it } from "@jest/globals";
import { desktopShell, isDesktopShell } from "../../../core/utility/DesktopShell";

const g = globalThis as any;

function setWindow(origin: string, marker?: any) {
  g.window = { location: { origin }, ...(marker ? { __KOTOR_DESKTOP__: marker } : {}) };
}

afterEach(() => {
  delete g.window;
});

describe("desktopShell", () => {
  it("recognises the Electron shell by its file: origin", () => {
    setWindow("file://");
    expect(desktopShell()).toBe("electron");
    expect(isDesktopShell()).toBe(true);
  });

  it("recognises the Tauri shell by its marker", () => {
    setWindow("http://tauri.localhost", { shell: "tauri", platform: "windows" });
    expect(desktopShell()).toBe("tauri");
    setWindow("tauri://localhost", { shell: "tauri", platform: "macos" });
    expect(isDesktopShell()).toBe(true);
  });

  it("treats a browser as a browser, even on the Tauri origin without the bridge", () => {
    setWindow("https://play.swkotor.net");
    expect(desktopShell()).toBeNull();
    setWindow("http://tauri.localhost");
    expect(isDesktopShell()).toBe(false);
  });

  it("answers null outside a window", () => {
    expect(desktopShell()).toBeNull();
  });
});
