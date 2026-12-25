import { beforeAll, describe, expect, test } from "@jest/globals";
import { Editors, loadEditors, openEditor } from "@/tests/apps/forge/editors/editorHarness";
import {
  addLayer, buildTpcExportBuffer, compositeLayer, createUntitledDocument, DEFAULT_ENCODE_POLICY, flattenDocument,
  replaceTpcTxi, restoreDocument, snapshotDocument, snapshotsOverLimit, type ImageDocument,
} from "@apps/forge/image";

let editors: Editors;
beforeAll(() => { editors = loadEditors(); }, 180000);

/** Colour everywhere, half of it fully transparent, as in a texture whose alpha is its shine. */
const shiny = (size: number): Uint8Array => {
  const pixels = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) pixels.set([200, 120, 40, i % size < size / 2 ? 0 : 255], i * 4);
  return pixels;
};

const tpc = (size: number, format: "rgba" | "dxt5", txi = "") => buildTpcExportBuffer(shiny(size), size, size, txi, { ...DEFAULT_ENCODE_POLICY, format });
const open = async (buffer: Uint8Array) => {
  const tab = await openEditor(editors, "TabImageViewerState", "tex", "tpc", buffer);
  tab.file.unsaved_changes = false;
  return tab;
};

describe("transparent pixels", () => {
  test("keep their colour when saved after an edit", async () => {
    const tab = await open(tpc(16, "rgba"));
    tab.document.foreground = { r: 1, g: 2, b: 3, a: 255 };
    tab.setTool("brush");
    tab.brushSize = 1;
    tab.pointerDown(15, 15, 0);
    tab.pointerUp();
    const reopened = await open(await tab.getExportBuffer("tex", "tpc"));
    expect([...reopened.composite.slice(0, 4)]).toEqual([200, 120, 40, 0]);
    expect([...reopened.composite.slice(-4)]).toEqual([1, 2, 3, 255]);
  });

  test("an empty layer above changes nothing", () => {
    const doc = createUntitledDocument(4, 4);
    doc.layers[0].pixels.set(shiny(4));
    addLayer(doc);
    expect([...flattenDocument(doc)]).toEqual([...shiny(4)]);
  });

  test("blend modes ignore the colour of a clear pixel below", () => {
    const below = new Uint8ClampedArray([200, 120, 40, 0]);
    compositeLayer(below, new Uint8ClampedArray([10, 10, 10, 255]), 1, "add");
    expect([...below]).toEqual([10, 10, 10, 255]);
  });
});

describe("saving a TPC", () => {
  test("only new TXI text leaves the compressed pixels as they were", async () => {
    // Noise, which compressing a second time would change.
    const noise = Uint8Array.from({ length: 16 * 16 * 4 }, (_, i) => (i * i * 31 + i * 7) % 256);
    const file = buildTpcExportBuffer(noise, 16, 16, "envmaptexture CM_Bright", { ...DEFAULT_ENCODE_POLICY, format: "dxt5" });
    const tab = await open(file);
    tab.setTXIText("bumpyshinytexture CM_Baremetal");
    const saved: Uint8Array = await tab.getExportBuffer("tex", "tpc");
    const end = file.length - "envmaptexture CM_Bright\n\0".length;
    expect(Buffer.from(saved.subarray(0, end)).equals(Buffer.from(file.subarray(0, end)))).toBe(true);
    expect((await open(saved)).getTXIText().trim()).toBe("bumpyshinytexture cm_baremetal");
  });

  test("text can be added to and taken from a file", () => {
    const plain = tpc(16, "dxt5");
    const added = replaceTpcTxi(plain, "decal 1")!;
    expect(added.length).toBe(plain.length + "decal 1\n\0".length);
    expect(Buffer.from(replaceTpcTxi(added, "")!).equals(Buffer.from(plain))).toBe(true);
  });

  test("text that lays the pixels out anew makes the file again", () => {
    expect(replaceTpcTxi(tpc(16, "dxt5"), "proceduretype cycle\nnumx 2\nnumy 2")).toBeUndefined();
  });

  test("another format makes the file again", async () => {
    const tab = await open(tpc(16, "dxt5"));
    tab.document.encode.format = "rgba";
    expect((await tab.getExportBuffer("tex", "tpc")).length).toBeGreaterThan(16 * 16 * 4);
  });
});

test("exporting writes a copy and the tab keeps its own file", async () => {
  const tab = await open(tpc(16, "rgba"));
  tab.file.setPath("C:/x/tex.tpc");
  const written: Uint8Array[] = [];
  let offered: any;
  (globalThis as any).window ??= globalThis;
  (globalThis as any).window.showSaveFilePicker = async (options: any) => {
    offered = options;
    return { name: "tex.tga", createWritable: async () => ({ write: async (data: Uint8Array) => { written.push(data); }, close: async () => undefined }) };
  };
  tab.file.unsaved_changes = true;
  expect(await tab.exportAs("tga")).toBe(true);
  expect(offered.suggestedName).toBe("tex.tga");
  expect(offered.types[0].accept["image/*"]).toEqual([".tga"]);
  expect(written[0][2]).toBe(2);
  expect(tab.file.path).toBe("C:/x/tex.tpc");
  expect(tab.file.ext).toBe("tpc");
  expect(tab.file.unsaved_changes).toBe(true);
});

describe("selecting", () => {
  test("a click selects nothing, a drag selects without marking the file unsaved", async () => {
    const tab = await open(tpc(16, "rgba"));
    tab.setTool("marquee");
    tab.pointerDown(5, 5, 0);
    tab.pointerUp();
    expect(tab.document.selection).toBeNull();
    expect(tab.canUndo).toBe(false);

    tab.pointerDown(2, 2, 0);
    tab.pointerMove(4, 4, 1);
    tab.pointerUp();
    expect(tab.document.selection.filter(Boolean)).toHaveLength(9);

    tab.pointerDown(5, 5, 0);
    tab.pointerUp();
    expect(tab.document.selection).toBeNull();
    tab.undo();
    expect(tab.document.selection.filter(Boolean)).toHaveLength(9);
    expect(tab.file.unsaved_changes).toBe(false);
  });

  test("a click with Crop or Move changes nothing", async () => {
    const tab = await open(tpc(16, "rgba"));
    for (const tool of ["crop", "move"]) {
      tab.setTool(tool);
      tab.pointerDown(5, 5, 0);
      tab.pointerUp();
    }
    expect(tab.document.width).toBe(16);
    expect(tab.file.unsaved_changes).toBe(false);
    expect(tab.canUndo).toBe(false);
  });
});

describe("painting", () => {
  test("redrawing only the stroke gives the same picture as redrawing all of it", async () => {
    const tab = await open(tpc(64, "rgba"));
    tab.newLayer();
    tab.setTool("brush");
    tab.brushOpacity = 0.5;
    tab.pointerDown(3, 60, 0);
    [[20, 40], [63, 0], [40, 63]].forEach(([x, y]) => tab.pointerMove(x, y, 1));
    tab.pointerUp();
    expect(Buffer.from(tab.composite).equals(Buffer.from(flattenDocument(tab.document)))).toBe(true);
  });

  test("undo and redo give back every pixel", async () => {
    const tab = await open(tpc(300, "rgba"));
    const states = [Buffer.from(tab.composite)];
    tab.setTool("brush");
    for (const [x, y] of [[10, 10], [280, 290], [130, 126]]) {
      tab.pointerDown(x, y, 0);
      tab.pointerMove(x + 9, y + 5, 1);
      tab.pointerUp();
      states.push(Buffer.from(tab.composite));
    }
    for (let i = 2; i >= 0; i--) {
      tab.undo();
      expect(Buffer.from(tab.composite).equals(states[i])).toBe(true);
    }
    tab.redoSteps(3);
    expect(Buffer.from(tab.composite).equals(states[3])).toBe(true);
  });
});

describe("undo memory", () => {
  const document = (): ImageDocument => {
    const doc = createUntitledDocument(300, 200);
    doc.selection = new Uint8Array(300 * 200).fill(255);
    return doc;
  };

  test("a snapshot shares every tile that didn't change", () => {
    const doc = document();
    const first = snapshotDocument(doc);
    doc.layers[0].pixels[(150 * 300 + 290) * 4] = 9;
    const second = snapshotDocument(doc, first);
    expect(second.tiles[0].map((tile, i) => tile === first.tiles[0][i])).toEqual([true, true, true, true, true, false]);
    expect(second.selection).toBe(first.selection);
    expect(restoreDocument(first).layers[0].pixels[(150 * 300 + 290) * 4]).toBe(0);
    expect(restoreDocument(second)).toEqual(doc);
  });

  test("the oldest steps go once the rest are over the limit", () => {
    const doc = document();
    const steps = [snapshotDocument(doc)];
    const bytes = 300 * 200 * 4 + 300 * 200;
    for (let i = 1; i < 4; i++) {
      doc.layers[0].pixels.fill(i);
      doc.selection!.fill(i);
      steps.push(snapshotDocument(doc, steps[i - 1]));
    }
    expect(snapshotsOverLimit(steps, bytes * 4)).toBe(0);
    expect(snapshotsOverLimit(steps, bytes * 2)).toBe(2);
    expect(snapshotsOverLimit(steps, 1)).toBe(3);
  });
});
