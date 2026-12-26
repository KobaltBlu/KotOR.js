import { describe, expect, test } from "@jest/globals";
import { readPsd, writePsdUint8Array, type Layer } from "ag-psd";
import { flattenDocument } from "@apps/forge/image/imageBlend";
import { canMergeDown, canvasChangeLosses, mergeDown } from "@apps/forge/image/imageDocument";
import { canvasSize, cropDocument, flipDocumentHorizontal, resizeDocument, rotateDocument90, translateLayerPixels } from "@apps/forge/image/imageOps";
import { readForgePsd, writeForgePsd } from "@apps/forge/image/psdIo";
import type { ImageDocument } from "@apps/forge/image/imageTypes";

const RED = [255, 0, 0, 255], GREEN = [0, 255, 0, 255], BLUE = [0, 0, 255, 255];

/** A solid picture. `w` by `h`, from `left`. */
const solid = (color: number[], w = 4, h = 1, left = 0): Layer => ({
  left, top: 0, right: left + w, bottom: h,
  imageData: { width: w, height: h, data: Uint8ClampedArray.from({ length: w * h * 4 }, (_, i) => color[i % 4]) },
});
const maskOf = (values: number[], defaultColor = 0, left = 0): Layer["mask"] => ({
  left, top: 0, right: left + values.length, bottom: 1, defaultColor,
  imageData: { width: values.length, height: 1, data: Uint8ClampedArray.from(values.flatMap((v) => [v, v, v, 255])) },
});
const open = (children: Layer[], width = 4, height = 1): ImageDocument =>
  readForgePsd(writePsdUint8Array({ width, height, children, imageData: { width, height, data: new Uint8ClampedArray(width * height * 4) } }));
const pixels = (doc: ImageDocument): number[][] => {
  const flat = flattenDocument(doc);
  return Array.from({ length: doc.width * doc.height }, (_, i) => [...flat.slice(i * 4, i * 4 + 4)]);
};
const saved = (doc: ImageDocument) => readPsd(writeForgePsd(doc), { useImageData: true });
const redOf = (doc: ImageDocument) => pixels(doc).map((p) => p[0]);

describe("a PSD looks as it does in Photoshop", () => {
  test("a mask hides what it covers", () => {
    const doc = open([solid(GREEN), { ...solid(RED), mask: maskOf([255, 0], 0) }]);
    expect(pixels(doc)).toEqual([RED, GREEN, GREEN, GREEN]);
    expect(pixels(open([solid(GREEN), { ...solid(RED), mask: maskOf([0], 255, 1) }]))).toEqual([RED, GREEN, RED, RED]);
    expect(pixels(open([solid(GREEN), { ...solid(RED), mask: { ...maskOf([0, 0, 0, 0]), disabled: true } }]))).toEqual([RED, RED, RED, RED]);
  });

  test("a clipped layer shows only on what is below it, and goes when that is hidden", () => {
    const layers = (hidden = false): Layer[] => [solid(GREEN), { ...solid(BLUE, 2), hidden }, { ...solid(RED), clipping: true }];
    expect(pixels(open(layers()))).toEqual([RED, RED, GREEN, GREEN]);
    expect(pixels(open(layers(true)))).toEqual([GREEN, GREEN, GREEN, GREEN]);
  });

  test("a hidden group hides its layers, and its opacity and mask count", () => {
    const group = (extra: Layer): Layer[] => [solid(GREEN), { name: "G", children: [solid(RED)], ...extra }];
    expect(pixels(open(group({ hidden: true })))[0]).toEqual(GREEN);
    for (const blendMode of ["normal", "pass through"] as const) {
      const [half] = pixels(open(group({ opacity: 0.5, blendMode })));
      expect(half[0]).toBeGreaterThan(125);
      expect(half[0]).toBeLessThan(130);
      expect(half[3]).toBe(255);
      expect(pixels(open(group({ blendMode, mask: maskOf([255, 0, 0, 0]) })))).toEqual([RED, GREEN, GREEN, GREEN]);
    }
  });

  test("layers in a pass through group blend with what is below it, in another only with the group", () => {
    const group = (blendMode: "normal" | "pass through"): Layer[] => [solid(GREEN), { name: "G", blendMode, children: [{ ...solid(RED), blendMode: "multiply" }] }];
    expect(pixels(open(group("pass through")))[0]).toEqual([0, 0, 0, 255]);
    expect(pixels(open(group("normal")))[0]).toEqual(RED);
  });
});

test("a blend mode over nothing shows the layer's own colour", () => {
  expect(pixels(open([{ ...solid(RED), blendMode: "multiply" }]))[0]).toEqual(RED);
});

describe("saving a PSD", () => {
  test("keeps what lies outside the canvas, with the canvas part as edited", () => {
    const doc = open([solid(RED, 8, 1, -2)]);
    doc.layers[0].pixels.set(BLUE, 0);
    const [layer] = saved(doc).children!;
    expect([layer.left, layer.right]).toEqual([-2, 6]);
    expect([...layer.imageData!.data].filter((_, i) => i % 4 === 0)).toEqual([255, 255, 0, 255, 255, 255, 255, 255]);
  });

  test("keeps masks, clipping and groups, also after the canvas changed", () => {
    const layers: Layer[] = [solid(GREEN), { name: "G", opacity: 0.5, children: [{ ...solid(BLUE, 2), mask: maskOf([255, 0]) }, { ...solid(RED), clipping: true }] }];
    const doc = open(layers);
    expect(pixels(readForgePsd(writeForgePsd(doc)))).toEqual(pixels(doc));
    const before = pixels(doc);
    flipDocumentHorizontal(doc);
    expect(pixels(doc)).toEqual([...before].reverse());
    const again = readForgePsd(writeForgePsd(doc));
    expect(pixels(again)).toEqual([...before].reverse());
    expect(again.layers.map((l) => [l.kind, l.groupDepth, !!l.clipping])).toEqual([["raster", 0, false], ["group", 0, false], ["raster", 1, false], ["raster", 1, true]]);
  });

  test("says when the file is finer than Forge", () => {
    const heard: string[] = [];
    const width = 2;
    const file = writePsdUint8Array({ width, height: 1, children: [solid(RED, 2)], imageData: { width, height: 1, data: new Uint8ClampedArray(8) } });
    readForgePsd(file, (m) => heard.push(m));
    expect(heard).toEqual([]);
    // Header, then an empty picture without layers: 16 bits per channel.
    const deep = Uint8Array.from([
      0x38, 0x42, 0x50, 0x53, 0, 1, 0, 0, 0, 0, 0, 0, 0, 3, 0, 0, 0, 1, 0, 0, 0, 2, 0, 16, 0, 3,
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...new Array(12).fill(0xff),
    ]);
    readForgePsd(deep, (m) => heard.push(m));
    expect(heard).toHaveLength(1);
    expect(heard[0]).toContain("16 bits");
  });
});

describe("changing the canvas", () => {
  test("pixels off the canvas move with their layer and come back", () => {
    const doc = open([solid(GREEN), { ...solid(RED, 4, 1, 4), }]);
    expect(redOf(doc)).toEqual([0, 0, 0, 0]);
    translateLayerPixels(doc.layers[1], doc, -2, 0);
    expect(redOf(doc)).toEqual([0, 0, 255, 255]);
    canvasSize(doc, 6, 1, 0, 0);
    expect(redOf(doc)).toEqual([0, 0, 255, 255, 255, 255]);
  });

  test("masks and off-canvas pixels turn with the picture", () => {
    const doc = open([{ ...solid(RED, 6), mask: maskOf([255, 0, 255, 255], 255) }]);
    rotateDocument90(doc, 1);
    expect([doc.width, doc.height]).toEqual([1, 4]);
    expect(pixels(doc).map((p) => p[3])).toEqual([255, 0, 255, 255]);
    expect(doc.layers[0].overflow).toMatchObject({ x: 0, y: 0, width: 1, height: 6 });
    rotateDocument90(doc, 3);
    expect(pixels(doc).map((p) => p[3])).toEqual([255, 0, 255, 255]);
    cropDocument(doc, { x: 1, y: 0, w: 2, h: 1 });
    expect(pixels(doc).map((p) => p[3])).toEqual([0, 255]);
    expect(doc.layers[0].overflow).toBeUndefined();
    resizeDocument(doc, 4, 1);
    expect(doc.layers[0].mask!.pixels).toHaveLength(4);
  });

  test("text shows, becomes ordinary pixels, and that is said beforehand", () => {
    const doc = open([solid(GREEN), { ...solid(RED, 2), name: "Title", text: { text: "Hi" } }, { name: "Levels", adjustment: { type: "invert" } }]);
    expect(pixels(doc)).toEqual([RED, RED, GREEN, GREEN]);
    expect(canvasChangeLosses(doc)).toEqual([expect.stringContaining("\"Title\""), expect.stringContaining("\"Levels\"")]);
    flipDocumentHorizontal(doc);
    expect(pixels(doc)).toEqual([GREEN, GREEN, RED, RED]);
    expect(doc.layers.map((l) => l.kind)).toEqual(["raster", "raster"]);
    expect(canvasChangeLosses(doc)).toEqual([]);
    expect(canvasChangeLosses(open([solid(GREEN)]))).toEqual([]);
  });
});

test("merging down looks the same as before, and keeps the other layers' groups", () => {
  const doc = open([{ name: "G", children: [solid(RED, 1)] }, { ...solid(GREEN), mask: maskOf([0, 255, 255, 0]) }, { ...solid(BLUE), clipping: true, mask: maskOf([255, 255, 0, 0]) }]);
  const before = pixels(doc);
  doc.activeLayerId = doc.layers[doc.layers.length - 1].id;
  expect(mergeDown(doc)).toBe(true);
  expect(pixels(doc).filter((p) => p[3])).toEqual(before.filter((p) => p[3]));
  expect(canMergeDown(doc)).toBe(false);
  expect(saved(doc).children!.map((c) => !!c.children)).toEqual([true, false]);
});
