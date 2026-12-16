/**
 * @jest-environment node
 *
 * The Tauri build gets the same desktop page treatment as Electron's, with a
 * policy for its own origin: scripts only from the app, and its IPC scheme
 * allowed so the bridge can reach the shell.
 */
import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { transformHtmlForTarget, desktopCsp, ELECTRON_CSP } = require("../../../../webpack/common");

const ROOT = path.resolve(__dirname, "../../../..");
const PAGES = ["launcher", "game", "forge"].map((app) => path.join(ROOT, "src", "apps", app, "index.html"));
const directive = (csp: string, name: string) => csp.split("; ").find((d) => d.startsWith(`${name} `));

describe("Tauri pages", () => {
  it("drop the web-only markup and carry the Tauri policy", () => {
    const csp = desktopCsp("tauri");
    for (const page of PAGES) {
      const out = transformHtmlForTarget(fs.readFileSync(page, "utf8"), "tauri");
      expect(out).not.toMatch(/canonical|og:|twitter:|ld\+json|<noscript|name="robots"|web-only/);
      expect(out).toContain(`<meta http-equiv="Content-Security-Policy" content="${csp}">`);
    }
  });

  it("only allow the app's own scripts, and no file: URLs", () => {
    const csp = desktopCsp("tauri");
    expect(directive(csp, "script-src")).toBe("script-src 'self' blob: 'wasm-unsafe-eval'");
    expect(csp).not.toContain("file:");
    expect(csp).toContain("object-src 'none'");
  });

  it("let the bridge reach the shell over IPC on every platform", () => {
    const connect = directive(desktopCsp("tauri"), "connect-src")!;
    expect(connect).toContain("ipc:");
    expect(connect).toContain("http://ipc.localhost");
  });

  it("leave Electron's policy as it was", () => {
    expect(desktopCsp("electron")).toBe(ELECTRON_CSP);
    expect(directive(ELECTRON_CSP, "script-src")).toBe("script-src 'self' file: blob: 'wasm-unsafe-eval'");
    expect(ELECTRON_CSP).not.toContain("ipc:");
  });
});
