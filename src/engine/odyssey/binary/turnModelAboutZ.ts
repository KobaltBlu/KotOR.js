/**
 * Turn a binary model a number of quarter turns about its vertical axis,
 * in place in the MDL bytes.
 *
 * The geometry of each node is kept in the node's own space, and each node
 * is placed by its parent, so turning the nodes directly under the root (and
 * their keys in every animation) turns the whole model. Nothing changes
 * size, so the MDX is untouched and the MDL keeps its layout. The model's
 * bounding box is turned to match.
 *
 * The root itself must sit at the origin unturned, as room models do.
 *
 * @file turnModelAboutZ.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { MDL_WRAPPER_SIZE } from "@engine/odyssey/binary/OdysseyModelBinaryLayout";

const POSITION_CONTROLLER = 8;
const ORIENTATION_CONTROLLER = 20;

const GEOMETRY_ROOT_NODE = 0x28;
const MODEL_ANIMATIONS = 0x58;
const MODEL_BOUNDS_MIN = 0x68;
const MODEL_BOUNDS_MAX = 0x74;

const NODE_POSITION = 0x10;
const NODE_ORIENTATION = 0x1c;
const NODE_CHILDREN = 0x2c;
const NODE_CONTROLLERS = 0x38;
const NODE_CONTROLLER_DATA = 0x44;
const CONTROLLER_SIZE = 16;

const QUAT_X_MASK = 0x07ff;
const QUAT_Y_MASK = 0x07ff;
const QUAT_Z_MASK = 0x03ff;
const QUAT_Y_SHIFT = 11;
const QUAT_Z_SHIFT = 22;

export class ModelTurnError extends Error {}

interface Turn {
  cos: number;
  sin: number;
  /** The turn as a quaternion about Z: (0, 0, qz, qw). */
  qz: number;
  qw: number;
}

/**
 * The MDL bytes of `mdl` turned `quarterTurns` quarter turns counter-clockwise
 * seen from above. Throws ModelTurnError when the model can't be turned this way.
 */
export function turnModelAboutZ(mdl: Uint8Array, quarterTurns: number): Uint8Array {
  const turns = ((Math.round(quarterTurns) % 4) + 4) % 4;
  const out = mdl.slice();
  if(!turns) return out;
  const half = (turns * Math.PI) / 4;
  const turn: Turn = {
    cos: [1, 0, -1, 0][turns],
    sin: [0, 1, 0, -1][turns],
    qz: Math.sin(half),
    qw: Math.cos(half),
  };
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  const base = MDL_WRAPPER_SIZE;
  const u32 = (offset: number) => view.getUint32(base + offset, true);
  if(out.byteLength < base + 0xc0 || view.getUint32(0, true) !== 0){
    throw new ModelTurnError("Not a binary model.");
  }

  const geometryRoot = u32(GEOMETRY_ROOT_NODE);
  checkRootUnturned(view, base, geometryRoot);
  turnChildrenOf(view, base, geometryRoot, turn);

  const animations = u32(MODEL_ANIMATIONS);
  const animationCount = u32(MODEL_ANIMATIONS + 4);
  for(let i = 0; i < animationCount; i++){
    const animation = u32(animations + i * 4);
    const root = u32(animation + GEOMETRY_ROOT_NODE);
    if(root) turnChildrenOf(view, base, root, turn);
  }

  turnBounds(view, base, turn);
  return out;
}

function checkRootUnturned(view: DataView, base: number, node: number): void {
  const f = (offset: number) => view.getFloat32(base + node + offset, true);
  const at = [f(NODE_POSITION), f(NODE_POSITION + 4), f(NODE_POSITION + 8)];
  const q = [f(NODE_ORIENTATION), f(NODE_ORIENTATION + 4), f(NODE_ORIENTATION + 8), f(NODE_ORIENTATION + 12)];
  const placed = at.some((v) => Math.abs(v) > 1e-4) || Math.abs(Math.abs(q[0]) - 1) > 1e-4;
  if(placed) throw new ModelTurnError("The model's root node is moved or turned.");
  forEachController(view, base, node, (type, rows, columns, dataAt) => {
    if(type !== POSITION_CONTROLLER && type !== ORIENTATION_CONTROLLER) return;
    for(let r = 0; r < rows; r++){
      if(type === POSITION_CONTROLLER && (columns & 0x0f) === 3){
        for(let c = 0; c < 3; c++){
          if(Math.abs(view.getFloat32(dataAt + (r * 3 + c) * 4, true)) > 1e-4) throw new ModelTurnError("The model's root node is moved.");
        }
      }else if(type === ORIENTATION_CONTROLLER && columns === 4){
        if(Math.abs(Math.abs(view.getFloat32(dataAt + (r * 4 + 3) * 4, true)) - 1) > 1e-4) throw new ModelTurnError("The model's root node is turned.");
      }
    }
  });
}

function turnChildrenOf(view: DataView, base: number, node: number, turn: Turn): void {
  const children = view.getUint32(base + node + NODE_CHILDREN, true);
  const count = view.getUint32(base + node + NODE_CHILDREN + 4, true);
  for(let i = 0; i < count; i++){
    turnNode(view, base, view.getUint32(base + children + i * 4, true), turn);
  }
}

function turnVector(view: DataView, at: number, turn: Turn): void {
  const x = view.getFloat32(at, true), y = view.getFloat32(at + 4, true);
  view.setFloat32(at, turn.cos * x - turn.sin * y, true);
  view.setFloat32(at + 4, turn.sin * x + turn.cos * y, true);
}

/** (0, 0, qz, qw) · (x, y, z, w). */
function turnQuaternion(turn: Turn, x: number, y: number, z: number, w: number): [number, number, number, number] {
  return [
    turn.qw * x - turn.qz * y,
    turn.qw * y + turn.qz * x,
    turn.qw * z + turn.qz * w,
    turn.qw * w - turn.qz * z,
  ];
}

function turnNode(view: DataView, base: number, node: number, turn: Turn): void {
  const at = base + node;
  turnVector(view, at + NODE_POSITION, turn);
  // The header holds w, x, y, z.
  const o = at + NODE_ORIENTATION;
  const [x, y, z, w] = turnQuaternion(turn,
    view.getFloat32(o + 4, true), view.getFloat32(o + 8, true), view.getFloat32(o + 12, true), view.getFloat32(o, true));
  view.setFloat32(o, w, true);
  view.setFloat32(o + 4, x, true);
  view.setFloat32(o + 8, y, true);
  view.setFloat32(o + 12, z, true);

  forEachController(view, base, node, (type, rows, columns, dataAt) => {
    if(type === POSITION_CONTROLLER){
      // Plain rows are one point; Bezier rows a point and two handles.
      const width = (columns & 0x0f) === 3 ? ((columns & 0x10) ? 9 : 3) : 0;
      if(!width) return;
      for(let r = 0; r < rows; r++){
        for(let v = 0; v < width; v += 3) turnVector(view, dataAt + (r * width + v) * 4, turn);
      }
    }else if(type === ORIENTATION_CONTROLLER){
      if(columns === 4){
        for(let r = 0; r < rows; r++){
          const q = dataAt + r * 16;
          const turned = turnQuaternion(turn,
            view.getFloat32(q, true), view.getFloat32(q + 4, true), view.getFloat32(q + 8, true), view.getFloat32(q + 12, true));
          turned.forEach((value, i) => view.setFloat32(q + i * 4, value, true));
        }
      }else if(columns === 2){
        for(let r = 0; r < rows; r++){
          const q = dataAt + r * 4;
          const [x, y, z, w] = unpackQuaternion(view.getUint32(q, true));
          view.setUint32(q, packQuaternion(turnQuaternion(turn, x, y, z, w)), true);
        }
      }
    }
  });
}

/** Each of a node's controllers: its type, row count, columns, and where its value rows start in the file. */
function forEachController(
  view: DataView,
  base: number,
  node: number,
  visit: (type: number, rows: number, columns: number, dataAt: number) => void,
): void {
  const keys = view.getUint32(base + node + NODE_CONTROLLERS, true);
  const count = view.getUint32(base + node + NODE_CONTROLLERS + 4, true);
  const data = view.getUint32(base + node + NODE_CONTROLLER_DATA, true);
  for(let i = 0; i < count; i++){
    const key = base + keys + i * CONTROLLER_SIZE;
    const type = view.getInt32(key, true);
    const rows = view.getUint16(key + 6, true);
    const valueIndex = view.getUint16(key + 10, true);
    const columns = view.getUint8(key + 12);
    if(rows === 0xffff) continue;
    visit(type, rows, columns, base + data + valueIndex * 4);
  }
}

/** A packed orientation key: x and y in 11 bits, z in 10, w implied. */
export function unpackQuaternion(packed: number): [number, number, number, number] {
  const p = packed >>> 0;
  const x = (p & QUAT_X_MASK) / 1023 - 1;
  const y = ((p >>> QUAT_Y_SHIFT) & QUAT_Y_MASK) / 1023 - 1;
  const z = ((p >>> QUAT_Z_SHIFT) & QUAT_Z_MASK) / 511 - 1;
  const squares = x * x + y * y + z * z;
  if(squares <= 1) return [x, y, z, Math.sqrt(1 - squares)];
  const length = Math.sqrt(squares);
  return [x / length, y / length, z / length, 0];
}

export function packQuaternion([x, y, z, w]: [number, number, number, number]): number {
  // w is implied positive: flip the sign of the whole when it isn't.
  if(w < 0){ x = -x; y = -y; z = -z; w = -w; }
  const clamp = (v: number, max: number) => Math.max(0, Math.min(max, v));
  const bx = Math.round((x + 1) * 1023), by = Math.round((y + 1) * 1023), bz = Math.round((z + 1) * 511);
  // Nearest rounding can land just inside or outside the unit sphere and so
  // change the implied w; take the neighbouring code that unpacks closest.
  let best = 0, bestError = Infinity;
  for(let dz = 0; dz <= 2; dz++){
    for(let dy = 0; dy <= 2; dy++){
      for(let dx = 0; dx <= 2; dx++){
        const px = clamp(bx + (dx === 2 ? -1 : dx), QUAT_X_MASK);
        const py = clamp(by + (dy === 2 ? -1 : dy), QUAT_Y_MASK);
        const pz = clamp(bz + (dz === 2 ? -1 : dz), QUAT_Z_MASK);
        const packed = (px | (py << QUAT_Y_SHIFT) | (pz << QUAT_Z_SHIFT)) >>> 0;
        const [ux, uy, uz, uw] = unpackQuaternion(packed);
        const error = (ux - x) ** 2 + (uy - y) ** 2 + (uz - z) ** 2 + (uw - w) ** 2;
        if(error < bestError){ best = packed; bestError = error; }
      }
    }
  }
  return best;
}

function turnBounds(view: DataView, base: number, turn: Turn): void {
  const f = (offset: number) => view.getFloat32(base + offset, true);
  const min = [f(MODEL_BOUNDS_MIN), f(MODEL_BOUNDS_MIN + 4)];
  const max = [f(MODEL_BOUNDS_MAX), f(MODEL_BOUNDS_MAX + 4)];
  if(!(min[0] <= max[0] && min[1] <= max[1])) return;
  const xs: number[] = [], ys: number[] = [];
  for(const x of [min[0], max[0]]){
    for(const y of [min[1], max[1]]){
      xs.push(turn.cos * x - turn.sin * y);
      ys.push(turn.sin * x + turn.cos * y);
    }
  }
  view.setFloat32(base + MODEL_BOUNDS_MIN, Math.min(...xs), true);
  view.setFloat32(base + MODEL_BOUNDS_MIN + 4, Math.min(...ys), true);
  view.setFloat32(base + MODEL_BOUNDS_MAX, Math.max(...xs), true);
  view.setFloat32(base + MODEL_BOUNDS_MAX + 4, Math.max(...ys), true);
}
