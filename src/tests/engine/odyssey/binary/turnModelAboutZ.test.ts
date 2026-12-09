/**
 * @jest-environment node
 *
 * Turning a binary model a quarter turn at a time: the nodes under the root
 * and their position and orientation keys turn (in the model and in its
 * animations), the bounding box turns, and nothing else changes.
 */
import { describe, expect, it } from "@jest/globals";
import { ModelTurnError, packQuaternion, turnModelAboutZ, unpackQuaternion } from "@engine/odyssey/binary/turnModelAboutZ";

const BASE = 12;
const ROOT = 0x100, CHILDREN = 0x180, CHILD = 0x200, KEYS = 0x300, DATA = 0x380;
const ANIMATIONS = 0x500, ANIMATION = 0x520, ANIM_ROOT = 0x600, ANIM_CHILDREN = 0x680, ANIM_CHILD = 0x700, ANIM_KEYS = 0x800, ANIM_DATA = 0x880;
const SIZE = 0xa00;

type Quat = [number, number, number, number];
const SQRT_HALF = Math.SQRT1_2;
/** About Z by `angle`, as x, y, z, w. */
const aboutZ = (angle: number): Quat => [0, 0, Math.sin(angle / 2), Math.cos(angle / 2)];

function node(view: DataView, at: number, position: number[], orientationWXYZ: number[]): void {
  position.forEach((v, i) => view.setFloat32(BASE + at + 0x10 + i * 4, v, true));
  orientationWXYZ.forEach((v, i) => view.setFloat32(BASE + at + 0x1c + i * 4, v, true));
}

function controller(view: DataView, keys: number, index: number, type: number, rows: number, valueIndex: number, columns: number): void {
  const at = BASE + keys + index * 16;
  view.setInt32(at, type, true);
  view.setInt16(at + 4, -1, true);
  view.setUint16(at + 6, rows, true);
  view.setUint16(at + 8, 0, true);
  view.setUint16(at + 10, valueIndex, true);
  view.setUint8(at + 12, columns);
}

/** A model with one node under its root and one animation that moves and turns it. */
function makeModel(rootPosition = [0, 0, 0]): Uint8Array {
  const bytes = new Uint8Array(SIZE);
  const view = new DataView(bytes.buffer);
  const u32 = (at: number, v: number) => view.setUint32(BASE + at, v, true);
  const f32 = (at: number, v: number) => view.setFloat32(BASE + at, v, true);

  u32(0x28, ROOT);
  u32(0x58, ANIMATIONS); u32(0x5c, 1); u32(0x60, 1);
  [-1, -2, 0].forEach((v, i) => f32(0x68 + i * 4, v));
  [3, 4, 5].forEach((v, i) => f32(0x74 + i * 4, v));

  node(view, ROOT, rootPosition, [1, 0, 0, 0]);
  u32(ROOT + 0x2c, CHILDREN); u32(ROOT + 0x30, 1); u32(ROOT + 0x34, 1);
  u32(CHILDREN, CHILD);

  // A quarter turn (about Z) placed at (1, 2, 3).
  node(view, CHILD, [1, 2, 3], [SQRT_HALF, 0, 0, SQRT_HALF]);
  u32(CHILD + 0x38, KEYS); u32(CHILD + 0x3c, 2); u32(CHILD + 0x40, 2);
  u32(CHILD + 0x44, DATA); u32(CHILD + 0x48, 12); u32(CHILD + 0x4c, 12);
  // Data: time 0, position (1, 2, 3), time 0, packed orientation.
  controller(view, KEYS, 0, 8, 1, 1, 3);
  [1, 2, 3].forEach((v, i) => f32(DATA + (1 + i) * 4, v));
  controller(view, KEYS, 1, 20, 1, 5, 2);
  view.setUint32(BASE + DATA + 5 * 4, packQuaternion([0, 0, 0, 1]), true);

  u32(ANIMATIONS, ANIMATION);
  u32(ANIMATION + 0x28, ANIM_ROOT);
  node(view, ANIM_ROOT, [0, 0, 0], [1, 0, 0, 0]);
  u32(ANIM_ROOT + 0x2c, ANIM_CHILDREN); u32(ANIM_ROOT + 0x30, 1); u32(ANIM_ROOT + 0x34, 1);
  u32(ANIM_CHILDREN, ANIM_CHILD);
  node(view, ANIM_CHILD, [0, 0, 0], [1, 0, 0, 0]);
  u32(ANIM_CHILD + 0x38, ANIM_KEYS); u32(ANIM_CHILD + 0x3c, 2); u32(ANIM_CHILD + 0x40, 2);
  u32(ANIM_CHILD + 0x44, ANIM_DATA); u32(ANIM_CHILD + 0x48, 24); u32(ANIM_CHILD + 0x4c, 24);
  // A Bezier position row (point and two handles) and a plain orientation row.
  controller(view, ANIM_KEYS, 0, 8, 1, 1, 0x13);
  [1, 0, 0, 0, 1, 0, 2, 2, 7].forEach((v, i) => f32(ANIM_DATA + (1 + i) * 4, v));
  controller(view, ANIM_KEYS, 1, 20, 1, 11, 4);
  [0, 0, 0, 1].forEach((v, i) => f32(ANIM_DATA + (11 + i) * 4, v));
  return bytes;
}

const read = (bytes: Uint8Array) => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    floats: (at: number, n: number) => Array.from({ length: n }, (_, i) => view.getFloat32(BASE + at + i * 4, true)),
    u32: (at: number) => view.getUint32(BASE + at, true),
  };
};

/** The same rotation, either sign. */
function expectSameTurn(actual: Quat, expected: Quat): void {
  const dot = actual.reduce((sum, v, i) => sum + v * expected[i], 0);
  expect(Math.abs(dot)).toBeCloseTo(1, 2);
}

describe("turnModelAboutZ", () => {
  it("turns the node under the root, its keys and the bounding box", () => {
    const before = makeModel();
    const turned = turnModelAboutZ(before, 1);
    const r = read(turned);
    expect(r.floats(CHILD + 0x10, 3).map((v) => +v.toFixed(5))).toEqual([-2, 1, 3]);
    const [w, x, y, z] = r.floats(CHILD + 0x1c, 4);
    // A quarter turn on top of a quarter turn: a half turn.
    expectSameTurn([x, y, z, w], aboutZ(Math.PI));
    expect(r.floats(DATA + 4, 3).map((v) => +v.toFixed(5))).toEqual([-2, 1, 3]);
    expectSameTurn(unpackQuaternion(r.u32(DATA + 20)), aboutZ(Math.PI / 2));
    expect(r.floats(0x68, 3).map((v) => +v.toFixed(5))).toEqual([-4, -1, 0]);
    expect(r.floats(0x74, 3).map((v) => +v.toFixed(5))).toEqual([2, 3, 5]);
    // The input is left alone.
    expect(read(before).floats(CHILD + 0x10, 3)).toEqual([1, 2, 3]);
  });

  it("turns the animation's keys, Bezier handles too", () => {
    const r = read(turnModelAboutZ(makeModel(), 2));
    expect(r.floats(ANIM_DATA + 4, 9).map((v) => +v.toFixed(5) + 0)).toEqual([-1, 0, 0, 0, -1, 0, -2, -2, 7]);
    const q = r.floats(ANIM_DATA + 44, 4) as Quat;
    expectSameTurn(q, aboutZ(Math.PI));
  });

  it("leaves everything but the turned values as it was", () => {
    const before = makeModel();
    const after = turnModelAboutZ(before, 3);
    const changed: number[] = [];
    for(let i = 0; i < before.length; i += 4){
      if(before[i] !== after[i] || before[i + 1] !== after[i + 1] || before[i + 2] !== after[i + 2] || before[i + 3] !== after[i + 3]) changed.push(i - BASE);
    }
    const allowed = new Set<number>([
      0x68, 0x6c, 0x74, 0x78,
      CHILD + 0x10, CHILD + 0x14, CHILD + 0x1c, CHILD + 0x20, CHILD + 0x24, CHILD + 0x28,
      DATA + 4, DATA + 8, DATA + 20,
      ANIM_CHILD + 0x1c, ANIM_CHILD + 0x20, ANIM_CHILD + 0x24, ANIM_CHILD + 0x28,
      ...[1, 2, 4, 5, 7, 8, 11, 12, 13, 14].map((i) => ANIM_DATA + i * 4),
    ]);
    for(const at of changed) expect(allowed.has(at)).toBe(true);
  });

  it("does nothing for whole turns", () => {
    const before = makeModel();
    expect(turnModelAboutZ(before, 4)).toEqual(before);
    expect(turnModelAboutZ(before, 0)).toEqual(before);
  });

  it("four quarter turns come back to the start", () => {
    let bytes = makeModel();
    for(let i = 0; i < 4; i++) bytes = turnModelAboutZ(bytes, 1);
    const r = read(bytes);
    expect(r.floats(CHILD + 0x10, 3).map((v) => +v.toFixed(5))).toEqual([1, 2, 3]);
    expect(r.floats(0x68, 3).map((v) => +v.toFixed(5))).toEqual([-1, -2, 0]);
    expectSameTurn(unpackQuaternion(r.u32(DATA + 20)), [0, 0, 0, 1]);
  });

  it("refuses a model whose root is moved", () => {
    expect(() => turnModelAboutZ(makeModel([1, 0, 0]), 1)).toThrow(ModelTurnError);
  });

  it("packs and unpacks orientation keys", () => {
    for(const q of [aboutZ(0.3), aboutZ(-2), [SQRT_HALF, 0, 0, SQRT_HALF] as Quat, [0.5, 0.5, 0.5, -0.5] as Quat]){
      expectSameTurn(unpackQuaternion(packQuaternion(q)), q);
    }
  });
});
