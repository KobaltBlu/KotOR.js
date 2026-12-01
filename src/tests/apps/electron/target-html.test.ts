/**
 * @jest-environment node
 *
 * The hosted site and the desktop app are built separately from the same
 * pages: the site keeps its search and social markup, the desktop app drops
 * it and gets a content security policy that only lets the app's own scripts
 * run.
 */
import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { transformHtmlForTarget, ELECTRON_CSP } = require("../../../../webpack/common");

const ROOT = path.resolve(__dirname, "../../../..");
const PAGES = ["launcher", "game", "forge"].map((app) => path.join(ROOT, "src", "apps", app, "index.html"));

describe("transformHtmlForTarget", () => {
  it("leaves the hosted site's pages as written", () => {
    for (const page of PAGES) {
      const html = fs.readFileSync(page, "utf8");
      expect(transformHtmlForTarget(html, "web")).toBe(html);
    }
  });

  it("strips the web-only markup from every desktop page and adds the policy", () => {
    for (const page of PAGES) {
      const out = transformHtmlForTarget(fs.readFileSync(page, "utf8"), "electron");
      expect(out).not.toMatch(/canonical|og:|twitter:|ld\+json|<noscript|name="robots"|web-only/);
      expect(out).toContain(`<meta http-equiv="Content-Security-Policy" content="${ELECTRON_CSP}">`);
      expect(out).toContain('href="favicon.ico"');
      expect(out).toContain("<style>");
    }
  });

  it("only allows the app's own scripts", () => {
    const scriptSrc = ELECTRON_CSP.split("; ").find((d: string) => d.startsWith("script-src"));
    expect(scriptSrc).toBe("script-src 'self' file: blob: 'wasm-unsafe-eval'");
    expect(ELECTRON_CSP).toContain("object-src 'none'");
  });
});
