/**
 * @jest-environment node
 *
 * The desktop app only gives its file-system bridge and IPC to its own
 * bundled pages, only hands web and mail links to the operating system, and
 * only loads launcher profiles that name one of its own pages.
 */
import { describe, expect, it } from "@jest/globals";
import * as path from "path";
import { pathToFileURL } from "url";
import { isAppUrl, isPermissionAllowed, isSafeExternalUrl, resolveAppPage } from "../../../apps/electron/urlPolicy";

const ROOT = path.resolve(__dirname, "fixture-app");
const fileUrl = (...parts: string[]) => pathToFileURL(path.join(ROOT, ...parts)).href;

describe("isAppUrl", () => {
  it("accepts the app's own pages, with a query or hash", () => {
    expect(isAppUrl(fileUrl("game", "index.html"), ROOT)).toBe(true);
    expect(isAppUrl(`${fileUrl("game", "index.html")}?key=kotor#x`, ROOT)).toBe(true);
    expect(isAppUrl(fileUrl("launcher", "index.html"), ROOT)).toBe(true);
  });

  it("refuses files outside the app folder, including ones reached with ..", () => {
    expect(isAppUrl(pathToFileURL(path.resolve(ROOT, "..", "other.html")).href, ROOT)).toBe(false);
    expect(isAppUrl(`${pathToFileURL(ROOT).href}/../secret.html`, ROOT)).toBe(false);
    expect(isAppUrl(pathToFileURL(`${ROOT}-evil/index.html`).href, ROOT)).toBe(false);
  });

  it("refuses web pages and junk", () => {
    expect(isAppUrl("https://example.com/game/index.html", ROOT)).toBe(false);
    expect(isAppUrl("http://localhost:8080/game/index.html", ROOT)).toBe(false);
    expect(isAppUrl("not a url", ROOT)).toBe(false);
    expect(isAppUrl(undefined, ROOT)).toBe(false);
  });
});

describe("isSafeExternalUrl", () => {
  it("allows web and mail links", () => {
    expect(isSafeExternalUrl("https://swkotor.net")).toBe(true);
    expect(isSafeExternalUrl("http://example.com")).toBe(true);
    expect(isSafeExternalUrl("mailto:someone@example.com")).toBe(true);
  });

  it("refuses links that would run or open local things", () => {
    expect(isSafeExternalUrl("file:///C:/Windows/System32/calc.exe")).toBe(false);
    expect(isSafeExternalUrl("smb://host/share/payload.exe")).toBe(false);
    expect(isSafeExternalUrl("ms-msdt:/id PCWDiagnostic")).toBe(false);
    expect(isSafeExternalUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeExternalUrl("")).toBe(false);
  });
});

describe("resolveAppPage", () => {
  it("resolves a profile's page inside the app folder", () => {
    expect(resolveAppPage(ROOT, "game/index.html")).toBe(path.join(ROOT, "game", "index.html"));
    expect(resolveAppPage(ROOT, "forge/index.html")).toBe(path.join(ROOT, "forge", "index.html"));
  });

  it("refuses pages outside it", () => {
    expect(resolveAppPage(ROOT, "../../evil.html")).toBeNull();
    expect(resolveAppPage(ROOT, path.resolve(ROOT, "..", "evil.html"))).toBeNull();
    expect(resolveAppPage(ROOT, "")).toBeNull();
    expect(resolveAppPage(ROOT, undefined)).toBeNull();
  });
});

describe("isPermissionAllowed", () => {
  it("grants the app's pages what they ask for", () => {
    expect(isPermissionAllowed("pointerLock", fileUrl("game", "index.html"), ROOT)).toBe(true);
    expect(isPermissionAllowed("media", fileUrl("forge", "index.html"), ROOT)).toBe(true);
  });

  it("lets embeds go fullscreen but nothing else", () => {
    expect(isPermissionAllowed("fullscreen", "https://www.youtube.com/embed/x", ROOT)).toBe(true);
    expect(isPermissionAllowed("media", "https://www.youtube.com/embed/x", ROOT)).toBe(false);
    expect(isPermissionAllowed("geolocation", "https://example.com", ROOT)).toBe(false);
  });
});
