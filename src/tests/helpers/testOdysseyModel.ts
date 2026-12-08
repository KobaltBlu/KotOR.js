/**
 * Builds small K1 binary MDL/MDX buffers in memory for model tests, so no
 * game files need to be committed.
 *
 * Layout: a root dummy node, optionally with one trimesh child. The trimesh is
 * a flat textured quad (4 vertices, 2 faces) with single-key position,
 * orientation, scale, self-illum colour and alpha controllers. Its MDX rows hold
 * vertex, normal and UV1 data, followed by the end-of-mesh sentinel row.
 */
import { OdysseyModelControllerType } from '@core/enums/odyssey/OdysseyModelControllerType';
import { OdysseyModelMDXFlag } from '@core/enums/odyssey/OdysseyModelMDXFlag';
import { OdysseyModelNodeType } from '@core/enums/odyssey/OdysseyModelNodeType';
import {
  MDL_FN_PTR_K1_PC,
  MDL_GEOMETRY_TYPE_MODEL,
  MDL_NODE_HEADER_SIZE,
  MDL_TRIMESH_EXTRA_SIZE,
  MDL_WRAPPER_SIZE,
  MDX_SENTINEL_NON_SKIN,
} from '@engine/odyssey/binary/OdysseyModelBinaryLayout';

export type TestModelOptions = {
  /** Model (and root node) name. */
  name: string;
  /** Name of the quad trimesh child; omit for a root-only model. */
  meshName?: string;
  /** Texture on the quad. */
  texture?: string;
};

export type TestModelBuffers = { mdl: Uint8Array; mdx: Uint8Array };

/** Quad corners, two faces sharing the 1-2 edge. */
export const TEST_QUAD_VERTICES = [
  -1, -1, 0,
  1, -1, 0,
  -1, 1, 0,
  1, 1, 0,
];
export const TEST_QUAD_UVS = [0, 0, 1, 0, 0, 1, 1, 1];
export const TEST_QUAD_FACES = [0, 1, 2, 3, 2, 1];
export const TEST_QUAD_POSITION = [0.5, -0.25, 2];
/** 90 degrees about X, as x, y, z, w. */
export const TEST_QUAD_ORIENTATION = [Math.SQRT1_2, 0, 0, Math.SQRT1_2];

const MDX_STRIDE = 32;
const MDX_VERTEX_OFFSET = 0;
const MDX_NORMAL_OFFSET = 12;
const MDX_UV1_OFFSET = 24;
const FACE_SIZE = 32;
const CONTROLLER_KEY_SIZE = 16;

/** Little-endian growable writer with absolute offsets. */
class Bytes {
  private buf = new Uint8Array(1024);
  private view = new DataView(this.buf.buffer);
  length = 0;

  private ensure(end: number): void {
    if (end <= this.buf.length) return;
    let size = this.buf.length;
    while (size < end) size *= 2;
    const next = new Uint8Array(size);
    next.set(this.buf);
    this.buf = next;
    this.view = new DataView(next.buffer);
  }

  reserve(size: number): number {
    const at = this.length;
    this.ensure(at + size);
    this.length += size;
    return at;
  }

  u8(at: number, v: number): void { this.view.setUint8(at, v); }
  u16(at: number, v: number): void { this.view.setUint16(at, v, true); }
  i16(at: number, v: number): void { this.view.setInt16(at, v, true); }
  u32(at: number, v: number): void { this.view.setUint32(at, v >>> 0, true); }
  i32(at: number, v: number): void { this.view.setInt32(at, v, true); }
  f32(at: number, v: number): void { this.view.setFloat32(at, v, true); }

  chars(at: number, text: string, width: number): void {
    for (let i = 0; i < width; i++) {
      this.u8(at + i, i < text.length ? text.charCodeAt(i) : 0);
    }
  }

  /** Offset, count, count (the usual array definition). */
  array(at: number, offset: number, count: number): void {
    this.u32(at, count ? offset : 0);
    this.u32(at + 4, count);
    this.u32(at + 8, count);
  }

  bytes(): Uint8Array {
    return this.buf.slice(0, this.length);
  }
}

type ControllerSpec = { type: OdysseyModelControllerType; values: number[] };

function writeNodeHeader(
  out: Bytes,
  at: number,
  nodeType: number,
  nodeNumber: number,
  parent: number,
  position: number[],
  orientation: number[],
): void {
  out.u16(at + 0x00, nodeType);
  out.u16(at + 0x02, nodeNumber);
  out.u16(at + 0x04, nodeNumber); // name index
  out.u32(at + 0x08, 0); // offset to root
  out.u32(at + 0x0c, parent);
  out.f32(at + 0x10, position[0]);
  out.f32(at + 0x14, position[1]);
  out.f32(at + 0x18, position[2]);
  // Node header stores w first.
  out.f32(at + 0x1c, orientation[3]);
  out.f32(at + 0x20, orientation[0]);
  out.f32(at + 0x24, orientation[1]);
  out.f32(at + 0x28, orientation[2]);
}

/** Writes single-key controllers; returns nothing, fills the node's controller arrays. */
function writeControllers(out: Bytes, nodeAt: number, controllers: ControllerSpec[]): void {
  if (!controllers.length) return;
  const keysAt = out.reserve(controllers.length * CONTROLLER_KEY_SIZE);
  const data: number[] = [];
  controllers.forEach((ctrl, i) => {
    const key = keysAt + i * CONTROLLER_KEY_SIZE;
    const timeIndex = data.length;
    data.push(0); // time 0
    const valueIndex = data.length;
    data.push(...ctrl.values);
    out.i32(key + 0, ctrl.type);
    out.i16(key + 4, -1); // no supermodel link
    out.u16(key + 6, 1); // one keyframe
    out.u16(key + 8, timeIndex);
    out.u16(key + 10, valueIndex);
    out.u8(key + 12, ctrl.values.length);
  });
  const dataAt = out.reserve(data.length * 4);
  data.forEach((v, i) => out.f32(dataAt + i * 4, v));
  out.array(nodeAt + 0x38, keysAt, controllers.length);
  out.array(nodeAt + 0x44, dataAt, data.length);
}

function faceNormal(a: number, b: number, c: number): number[] {
  const v = TEST_QUAD_VERTICES;
  const ux = v[b * 3] - v[a * 3], uy = v[b * 3 + 1] - v[a * 3 + 1], uz = v[b * 3 + 2] - v[a * 3 + 2];
  const wx = v[c * 3] - v[a * 3], wy = v[c * 3 + 1] - v[a * 3 + 1], wz = v[c * 3 + 2] - v[a * 3 + 2];
  const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
  const len = Math.hypot(nx, ny, nz) || 1;
  return [nx / len, ny / len, nz / len];
}

function writeQuadMesh(out: Bytes, at: number, texture: string): void {
  const vertexCount = TEST_QUAD_VERTICES.length / 3;
  const faceCount = TEST_QUAD_FACES.length / 3;
  const m = at + MDL_NODE_HEADER_SIZE;

  out.u32(m + 0x00, 0);
  out.u32(m + 0x04, 0);
  // bounding box, radius, average
  out.f32(m + 0x14, -1); out.f32(m + 0x18, -1); out.f32(m + 0x1c, 0);
  out.f32(m + 0x20, 1); out.f32(m + 0x24, 1); out.f32(m + 0x28, 0);
  out.f32(m + 0x2c, Math.SQRT2);
  // diffuse, ambient
  for (let i = 0; i < 6; i++) out.f32(m + 0x3c + i * 4, 1);
  out.chars(m + 0x58, texture, 32);
  out.chars(m + 0x78, '', 32);
  out.chars(m + 0x98, '', 12);
  out.chars(m + 0xa4, '', 12);
  // MDX layout
  out.u32(m + 0xfc, MDX_STRIDE);
  out.u32(m + 0x100, OdysseyModelMDXFlag.VERTEX | OdysseyModelMDXFlag.NORMAL | OdysseyModelMDXFlag.UV1);
  out.i32(m + 0x104, MDX_VERTEX_OFFSET);
  out.i32(m + 0x108, MDX_NORMAL_OFFSET);
  out.i32(m + 0x10c, -1); // colours
  out.i32(m + 0x110, MDX_UV1_OFFSET);
  for (let i = 0; i < 7; i++) out.i32(m + 0x114 + i * 4, -1); // UV2-4, tangents
  out.u16(m + 0x130, vertexCount);
  out.u16(m + 0x132, 1); // texture count
  out.u8(m + 0x139, 1); // render
  out.u32(m + 0x144, 0); // MDX data offset

  // Faces
  const facesAt = out.reserve(faceCount * FACE_SIZE);
  for (let f = 0; f < faceCount; f++) {
    const [a, b, c] = TEST_QUAD_FACES.slice(f * 3, f * 3 + 3);
    const n = faceNormal(a, b, c);
    const p = facesAt + f * FACE_SIZE;
    out.f32(p + 0, n[0]); out.f32(p + 4, n[1]); out.f32(p + 8, n[2]);
    out.f32(p + 12, -(n[0] * TEST_QUAD_VERTICES[a * 3] + n[1] * TEST_QUAD_VERTICES[a * 3 + 1] + n[2] * TEST_QUAD_VERTICES[a * 3 + 2]));
    out.u32(p + 16, 1); // walk material
    out.i16(p + 20, -1); out.i16(p + 22, -1); out.i16(p + 24, -1);
    out.u16(p + 26, a); out.u16(p + 28, b); out.u16(p + 30, c);
  }
  out.array(m + 0x08, facesAt, faceCount);

  // Index count, index location and inverted counter arrays (one entry each)
  const indexCountAt = out.reserve(4);
  out.u32(indexCountAt, TEST_QUAD_FACES.length);
  out.array(m + 0xb0, indexCountAt, 1);
  const indicesAt = out.reserve(TEST_QUAD_FACES.length * 2);
  TEST_QUAD_FACES.forEach((idx, i) => out.u16(indicesAt + i * 2, idx));
  const indexLocAt = out.reserve(4);
  out.u32(indexLocAt, indicesAt);
  out.array(m + 0xbc, indexLocAt, 1);
  const invertedAt = out.reserve(4);
  out.u32(invertedAt, 1);
  out.array(m + 0xc8, invertedAt, 1);

  // MDL-side vertex copy
  const vertsAt = out.reserve(TEST_QUAD_VERTICES.length * 4);
  TEST_QUAD_VERTICES.forEach((v, i) => out.f32(vertsAt + i * 4, v));
  out.u32(m + 0x148, vertsAt);
}

function buildQuadMdx(): Uint8Array {
  const vertexCount = TEST_QUAD_VERTICES.length / 3;
  const out = new Bytes();
  const at = out.reserve((vertexCount + 1) * MDX_STRIDE);
  for (let i = 0; i < vertexCount; i++) {
    const row = at + i * MDX_STRIDE;
    out.f32(row + MDX_VERTEX_OFFSET, TEST_QUAD_VERTICES[i * 3]);
    out.f32(row + MDX_VERTEX_OFFSET + 4, TEST_QUAD_VERTICES[i * 3 + 1]);
    out.f32(row + MDX_VERTEX_OFFSET + 8, TEST_QUAD_VERTICES[i * 3 + 2]);
    out.f32(row + MDX_NORMAL_OFFSET + 8, 1);
    out.f32(row + MDX_UV1_OFFSET, TEST_QUAD_UVS[i * 2]);
    out.f32(row + MDX_UV1_OFFSET + 4, TEST_QUAD_UVS[i * 2 + 1]);
  }
  out.f32(at + vertexCount * MDX_STRIDE, MDX_SENTINEL_NON_SKIN);
  return out.bytes();
}

/** Build a K1 binary model: MDL bytes (with the 12-byte wrapper) and its MDX. */
export function buildTestModelBuffers(options: TestModelOptions): TestModelBuffers {
  const { name, meshName, texture = 'test_tex' } = options;
  const names = meshName ? [name, meshName] : [name];
  const mdx = meshName ? buildQuadMdx() : new Uint8Array(0);

  const out = new Bytes();
  const header = out.reserve(0x50 + 0x74);

  // Geometry header
  out.u32(header + 0x00, MDL_FN_PTR_K1_PC);
  out.u32(header + 0x04, 0);
  out.chars(header + 0x08, name, 32);
  out.u32(header + 0x2c, names.length);
  out.u8(header + 0x4c, MDL_GEOMETRY_TYPE_MODEL);

  // Model header
  out.u8(header + 0x50, 2); // classification
  out.u8(header + 0x53, 1); // fog
  out.f32(header + 0x68, -1); out.f32(header + 0x6c, -1); out.f32(header + 0x70, 0);
  out.f32(header + 0x74, 1); out.f32(header + 0x78, 1); out.f32(header + 0x7c, 0);
  out.f32(header + 0x80, Math.SQRT2);
  out.f32(header + 0x84, 1); // animation scale
  out.chars(header + 0x88, 'NULL', 32);
  out.u32(header + 0xb0, mdx.length);

  // Name table
  const nameOffsetsAt = out.reserve(names.length * 4);
  names.forEach((n, i) => {
    const strAt = out.reserve(n.length + 1);
    out.chars(strAt, n, n.length + 1);
    out.u32(nameOffsetsAt + i * 4, strAt);
  });
  out.array(header + 0xb8, nameOffsetsAt, names.length);

  // Root node
  const root = out.reserve(MDL_NODE_HEADER_SIZE);
  writeNodeHeader(out, root, OdysseyModelNodeType.Header, 0, 0, [0, 0, 0], [0, 0, 0, 1]);
  out.u32(header + 0x28, root);
  out.u32(header + 0xa8, root); // animation root

  if (meshName) {
    const mesh = out.reserve(MDL_NODE_HEADER_SIZE + MDL_TRIMESH_EXTRA_SIZE);
    writeNodeHeader(
      out, mesh, OdysseyModelNodeType.Header | OdysseyModelNodeType.Mesh, 1, root,
      TEST_QUAD_POSITION, TEST_QUAD_ORIENTATION,
    );
    writeControllers(out, mesh, [
      { type: OdysseyModelControllerType.Position, values: TEST_QUAD_POSITION },
      { type: OdysseyModelControllerType.Orientation, values: TEST_QUAD_ORIENTATION },
      { type: OdysseyModelControllerType.Alpha, values: [1] },
      { type: OdysseyModelControllerType.Scale, values: [1] },
      { type: OdysseyModelControllerType.SelfIllumColor, values: [1, 1, 1] },
    ]);
    writeQuadMesh(out, mesh, texture);

    const childrenAt = out.reserve(4);
    out.u32(childrenAt, mesh);
    out.array(root + 0x2c, childrenAt, 1);
  }

  const content = out.bytes();
  const mdl = new Uint8Array(MDL_WRAPPER_SIZE + content.length);
  const wrapper = new DataView(mdl.buffer);
  wrapper.setUint32(0, 0, true); // binary
  wrapper.setUint32(4, content.length, true);
  wrapper.setUint32(8, mdx.length, true);
  mdl.set(content, MDL_WRAPPER_SIZE);
  return { mdl, mdx };
}
