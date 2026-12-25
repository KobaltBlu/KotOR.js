/**
 * Loads the real editor tabs, with only what draws on screen left out, so a
 * test can open, edit and save files the way Forge does.
 */
import { jest } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";

const FORGE = path.resolve(__dirname, "../../../../apps/forge");

/** The browser's own storage, by store. Here, so it is in place before a test's other imports. */
export const storage = new Map<string, Map<string, unknown>>();
const storeOf = (name = "") => storage.get(name) ?? storage.set(name, new Map()).get(name)!;
jest.doMock("idb-keyval", () => ({
  get: async (key: string, name?: string) => storeOf(name).get(key),
  // Fails on what a browser can't store either.
  set: async (key: string, value: unknown, name?: string) => { storeOf(name).set(key, structuredClone(value)); },
  del: async (key: string, name?: string) => { storeOf(name).delete(key); },
  keys: async (name?: string) => [...storeOf(name).keys()],
  entries: async (name?: string) => [...storeOf(name).entries()],
  createStore: (name: string) => name,
}));

const filesIn = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true })
  .flatMap((entry) => (entry.isDirectory() ? filesIn(path.join(dir, entry.name)) : [path.join(dir, entry.name)]));

/** Stands in for anything on screen: every property is another one, and it can be called. */
const onScreen = (): any => {
  const own: Record<PropertyKey, any> = {};
  const target = function(){ /* drawn nowhere */ };
  return new Proxy(target, {
    get(_t, key){
      if(key in own) return own[key];
      if(key === "then" || key === "toJSON") return undefined;
      if(key === Symbol.toPrimitive) return () => 0;
      if(key === Symbol.iterator) return [][Symbol.iterator].bind([]);
      return (own[key] = onScreen());
    },
    set(_t, key, value){ own[key] = value; return true; },
    apply: () => onScreen(),
    construct: () => onScreen(),
  });
};

const viewModule = () => new Proxy({ __esModule: true } as Record<PropertyKey, any>, {
  get: (known, key) => (key in known ? known[key] : key === "then" ? undefined : (): null => null),
});

export interface Editors {
  tabs: typeof import("@apps/forge/states/tabs");
  EditorFile: typeof import("@apps/forge/EditorFile").EditorFile;
  ForgeState: typeof import("@apps/forge/states/ForgeState").ForgeState;
  KotOR: typeof import("@apps/forge/KotOR");
}

/** Call from `beforeAll`: loading the whole engine takes a while. */
export function loadEditors(): Editors {
  const scope = globalThis as any;
  scope.document ??= onScreen();
  scope.document.baseURI = "http://localhost/forge/";
  const stored = new Map<string, string>();
  Object.defineProperty(scope, "localStorage", { configurable: true, value: {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => { stored.set(key, value); },
    removeItem: (key: string) => { stored.delete(key); },
  } });
  scope.alert ??= () => undefined;
  scope.AudioContext ??= class { constructor(){ return onScreen(); } };
  scope.HTMLElement ??= class {};
  scope.Image ??= class {};
  scope.ResizeObserver ??= class { observe(){} unobserve(){} disconnect(){} };
  scope.requestAnimationFrame ??= () => 0;
  scope.cancelAnimationFrame ??= () => undefined;

  // A timer an editor leaves running must not keep the tests from ending.
  const { setInterval } = scope;
  scope.setInterval = (...args: unknown[]) => {
    const timer = setInterval(...args);
    timer.unref?.();
    return timer;
  };

  filesIn(path.join(FORGE, "components")).filter((file) => file.endsWith(".tsx")).forEach((file) => {
    jest.doMock(file, viewModule);
  });
  jest.doMock("@apps/forge/helpers/utxPreview3D", () => ({
    attachUtxModelPreview: async () => undefined,
    bindUtxPreviewOnGameData: () => undefined,
    utxShouldShow3DPreview: () => false,
  }));
  jest.doMock("monaco-editor/esm/vs/editor/editor.api", onScreen, { virtual: true });

  // The engine first, then the state: they and the tabs import each other.
  const KotOR = require("@apps/forge/KotOR");
  require("@apps/forge/states/ForgeState");
  const { ForgeState } = require("@apps/forge/states/ForgeState");
  return {
    tabs: require("@apps/forge/states/tabs"),
    EditorFile: require("@apps/forge/EditorFile").EditorFile,
    ForgeState,
    KotOR,
  };
}

/** Open a file in its editor. Rejects with what the editor reported when it can't. */
export async function openEditor(editors: Editors, name: keyof Editors["tabs"], resref: string, ext: string, buffer: Uint8Array): Promise<any> {
  const file = new editors.EditorFile({ resref, ext, buffer } as any);
  const Tab = editors.tabs[name] as any;
  let report: jest.SpiedFunction<typeof console.error> | undefined;
  const tab = await new Promise<any>((resolve, reject) => {
    report = jest.spyOn(console, "error").mockImplementation((from, error) => {
      if (from === "TabState.loadEditorFile") reject(error);
    });
    const opened = new Tab({ editorFile: file });
    opened.addEventListener("onEditorFileLoad", () => resolve(opened));
    opened.addEventListener("onLIPLoaded", () => resolve(opened));
    // Its view opens the file.
    if (name === "TabLIPEditorState") opened.openFile();
  }).finally(() => report?.mockRestore());
  return tab;
}

export { onScreen };
