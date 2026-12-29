import { crc32, deflateSync } from "zlib";
import { beforeAll, describe, expect, test } from "@jest/globals";
import { Editors, loadEditors, openEditor } from "@/tests/apps/forge/editors/editorHarness";
import {
  addLayer, buildTpcExportBuffer, compositeLayer, createUntitledDocument, DEFAULT_ENCODE_POLICY, flattenDocument,
  readPng, replaceTpcTxi, restoreDocument, snapshotDocument, snapshotsOverLimit, writePng, type ImageDocument,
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

describe("PNG", () => {
  const word = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const chunk = (type: string, body: number[] | Uint8Array) => {
    const named = Buffer.concat([Buffer.from(type), Buffer.from(body)]);
    return Buffer.concat([Buffer.from(word(body.length)), named, Buffer.from(word(crc32(named)))]);
  };
  /** A PNG from its raw rows, each led by its filter byte. */
  const png = (width: number, height: number, depth: number, color: number, rows: number[], more: Buffer[] = [], interlace = 0) => {
    const data = deflateSync(Buffer.from(rows));
    return new Uint8Array(Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk("IHDR", [...word(width), ...word(height), depth, color, 0, 0, interlace]),
      ...more,
      // In two parts, as most programs write them.
      chunk("IDAT", data.subarray(0, 5)), chunk("IDAT", data.subarray(5)), chunk("IEND", []),
    ]));
  };
  const read = (file: Uint8Array) => [...readPng(file).pixels];
  const noise = (size: number) => Uint8Array.from({ length: size * size * 4 }, (_, i) => (i * i * 31 + i * 7) % 256);

  test("a texture opened, saved and opened again keeps every byte", async () => {
    for (const pixels of [shiny(16), noise(16)]) {
      const tab = await openEditor(editors, "TabImageViewerState", "tex", "png", writePng(pixels, 16, 16));
      expect([...tab.composite]).toEqual([...pixels]);
      expect(read(await tab.getExportBuffer("tex", "png"))).toEqual([...pixels]);
    }
  });

  test("every row filter is undone", () => {
    const rows = [1, 10, 20, 5, 5, 2, 1, 1, 1, 1, 3, 10, 10, 10, 10, 4, 1, 1, 1, 1, 0, 7, 8, 9, 10];
    expect(read(png(4, 5, 8, 0, rows)).filter((_, i) => i % 4 === 0)).toEqual([
      10, 30, 35, 40, 11, 31, 36, 41, 15, 33, 44, 52, 16, 34, 45, 53, 7, 8, 9, 10,
    ]);
  });

  test("16-bit, grey and few-colour files are read", () => {
    expect(read(png(1, 1, 16, 6, [0, 255, 255, 128, 0, 0, 0, 0, 0]))).toEqual([255, 128, 0, 0]);
    expect(read(png(2, 1, 8, 4, [0, 90, 0, 91, 255]))).toEqual([90, 90, 90, 0, 91, 91, 91, 255]);
    expect(read(png(3, 1, 2, 0, [0, 0b00011100])).filter((_, i) => i % 4 === 0)).toEqual([0, 85, 255]);
    expect(read(png(2, 1, 1, 3, [0, 0b01000000], [chunk("PLTE", [1, 2, 3, 4, 5, 6]), chunk("tRNS", [0])])))
      .toEqual([1, 2, 3, 0, 4, 5, 6, 255]);
    expect(read(png(2, 1, 8, 2, [0, 1, 2, 3, 4, 5, 6], [chunk("tRNS", [0, 1, 0, 2, 0, 3])])))
      .toEqual([1, 2, 3, 0, 4, 5, 6, 255]);
  });

  test("an interlaced file is put back in order", () => {
    // 3 by 3, each pixel its own index: passes 1, 4, 5, 6 and 7 hold any.
    const rows = [0, 0, 0, 2, 0, 6, 8, 0, 1, 0, 7, 0, 3, 4, 5];
    expect(read(png(3, 3, 8, 0, rows, [], 1)).filter((_, i) => i % 4 === 0)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  });

  test("a damaged file is refused", () => {
    const file = writePng(noise(8), 8, 8);
    const flipped = file.slice();
    flipped[60] ^= 1;
    const tooFewRows = png(4, 4, 8, 0, [0, 1, 2, 3, 4]);
    const noSuchColour = png(1, 1, 8, 3, [0, 5], [chunk("PLTE", [1, 2, 3])]);
    for (const bad of [new Uint8Array(4), file.slice(0, 80), flipped, tooFewRows, noSuchColour]) {
      expect(() => readPng(bad)).toThrow("It is damaged");
    }
  });
});
