import { Box3, Color, Matrix4, Quaternion, Vector3 } from "@math";
import { BinaryReader } from "@core/binary/BinaryReader";
import { OdysseyModelEngine } from "@core/enums/odyssey/OdysseyModelEngine";
import { OdysseyModelClass } from "@core/enums/odyssey/OdysseyModelClass";
import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";
import { OdysseyModelMDXFlag } from "@core/enums/odyssey/OdysseyModelMDXFlag";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import type { IOdysseyControllerFrameGeneric } from "@core/interface/odyssey/controller/IOdysseyControllerFrameGeneric";
import type { IOdysseyControllerGeneric } from "@core/interface/odyssey/controller/IOdysseyControllerGeneric";
import type { IOdysseyModelAABBNode } from "@engine/interface/odyssey/IOdysseyModelAABBNode";
import { OdysseyModelEmitterFlag } from "@core/enums/odyssey/OdysseyModelEmitterFlag";
import { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import { OdysseyModelAnimation } from "@engine/odyssey/OdysseyModelAnimation";
import { OdysseyModelAnimationNode } from "@engine/odyssey/OdysseyModelAnimationNode";
import { OdysseyModelNode } from "@engine/odyssey/OdysseyModelNode";
import { OdysseyModelNodeAABB } from "@engine/odyssey/OdysseyModelNodeAABB";
import { OdysseyModelNodeAnimMesh } from "@engine/odyssey/OdysseyModelNodeAnimMesh";
import { vertexNormals, vertexTangents } from "@engine/odyssey/binary/deriveMeshGeometry";
import { packAnimMesh, packTracks, unpackTracks } from "@engine/odyssey/animMeshTracks";
import { OdysseyModelNodeDangly } from "@engine/odyssey/OdysseyModelNodeDangly";
import { OdysseyModelNodeEmitter } from "@engine/odyssey/OdysseyModelNodeEmitter";
import { OdysseyModelNodeLight } from "@engine/odyssey/OdysseyModelNodeLight";
import { OdysseyModelNodeMesh } from "@engine/odyssey/OdysseyModelNodeMesh";
import { OdysseyModelNodeReference } from "@engine/odyssey/OdysseyModelNodeReference";
import { OdysseyModelNodeSaber } from "@engine/odyssey/OdysseyModelNodeSaber";
import { OdysseyModelNodeSkin } from "@engine/odyssey/OdysseyModelNodeSkin";
import { OdysseyControllerFactory } from "@engine/odyssey/controllers/OdysseyControllerFactory";
import {
  attachStaticController,
  buildDecodedFacesFromIndexRows,
  initMeshGeometryDefaults,
  populateMeshDirtFields,
  populateMeshFaces,
  populateMeshVertexAttributes,
} from "@engine/odyssey/domain/populateMeshFromDecoded";
import type { OdysseyFace3 } from "@engine/render/odyssey/OdysseyFace3";
import {
  asciiClassificationToEnum,
  asciiControllerBaseToType,
  axisAngleToQuaternion,
  parseControllerKeyHeader,
} from "./odysseyModelAsciiParseMaps";
import { pickRows, splitMeshCorners, type CornerSplit, type TextFace } from "./splitMeshCorners";
import { keepWritten, type NamesAsWritten } from "@engine/odyssey/writtenNames";
import { MDLAsciiParseError, MDLAsciiTokenStream, tokenizeMdlAscii, type AsciiToken } from "./OdysseyModelAsciiTokenizer";

const FN_PTR_PC_K1_MODEL = 4273776;

function applyEngineFromFunctionPointer0(model: OdysseyModel): void {
  const fp = model.geometryHeader.functionPointer0;
  switch (fp) {
    case 4273776:
      model.engine = OdysseyModelEngine.K1;
      break;
    case 4285200:
      model.engine = OdysseyModelEngine.K2;
      break;
    case 4254992:
      model.engine = OdysseyModelEngine.K1_XBOX;
      break;
    case 4285872:
      model.engine = OdysseyModelEngine.K2_XBOX;
      break;
    default:
      break;
  }
}

function cleanName(s: string): string {
  return s.replace(/\0[\s\S]*$/g, "").toLowerCase().trim();
}

/** A resource's name. "NULL", for none, is in capitals in the games' own models. */
function resourceName(s: string): string {
  const name = cleanName(s);
  return name === "null" ? "NULL" : name;
}

/** Keep a name from the text as `owner[field]`, with the spelling the text has. */
function takeName<T extends NamesAsWritten, K extends keyof T & string>(owner: T, field: K, raw: string, read: (raw: string) => string = cleanName): void {
  (owner as Record<string, unknown>)[field] = read(raw);
  keepWritten(owner, field, raw);
}

/** The names of the model's nodes, as the text spells them. */
function collectGeometryNames(tokens: AsciiToken[]): string[] {
  const names: string[] = [];
  let i = 0;
  let inGeom = false;
  while (i < tokens.length) {
    const w = tokens[i].text.toLowerCase();
    if (w === "beginmodelgeom") {
      inGeom = true;
      i++;
      continue;
    }
    if (w === "endmodelgeom") break;
    if (inGeom && w === "node" && i + 2 < tokens.length) {
      names.push(tokens[i + 2].text);
      i += 3;
      continue;
    }
    if (inGeom && w === "name" && i + 1 < tokens.length) {
      names.push(tokens[i + 1].text);
      i += 2;
      continue;
    }
    i++;
  }
  return names;
}

function nodeKindToType(kind: string): OdysseyModelNodeType {
  const k = kind.toLowerCase();
  switch (k) {
    case "dummy":
      return OdysseyModelNodeType.Header;
    case "trimesh":
      return OdysseyModelNodeType.Header | OdysseyModelNodeType.Mesh;
    case "skin":
      return OdysseyModelNodeType.Header | OdysseyModelNodeType.Mesh | OdysseyModelNodeType.Skin;
    case "danglymesh":
      return OdysseyModelNodeType.Header | OdysseyModelNodeType.Mesh | OdysseyModelNodeType.Dangly;
    case "aabb":
      return OdysseyModelNodeType.Header | OdysseyModelNodeType.Mesh | OdysseyModelNodeType.AABB;
    case "animmesh":
      return OdysseyModelNodeType.Header | OdysseyModelNodeType.Mesh | OdysseyModelNodeType.Anim;
    case "lightsaber":
      return OdysseyModelNodeType.Header | OdysseyModelNodeType.Mesh | OdysseyModelNodeType.Saber;
    case "emitter":
      return OdysseyModelNodeType.Header | OdysseyModelNodeType.Emitter;
    case "light":
      return OdysseyModelNodeType.Header | OdysseyModelNodeType.Light;
    case "reference":
      return OdysseyModelNodeType.Header | OdysseyModelNodeType.Reference;
    default:
      return OdysseyModelNodeType.Header;
  }
}

function instantiateNode(kind: string, parent: OdysseyModelNode | undefined): OdysseyModelNode {
  const p = parent as OdysseyModelNode;
  const k = kind.toLowerCase();
  if (k === "trimesh") return new OdysseyModelNodeMesh(p);
  if (k === "skin") return new OdysseyModelNodeSkin(p);
  if (k === "danglymesh") return new OdysseyModelNodeDangly(p);
  if (k === "aabb") return new OdysseyModelNodeAABB(p);
  if (k === "animmesh") return new OdysseyModelNodeAnimMesh(p);
  if (k === "lightsaber") return new OdysseyModelNodeSaber(p);
  if (k === "emitter") return new OdysseyModelNodeEmitter(p);
  if (k === "light") return new OdysseyModelNodeLight(p);
  if (k === "reference") return new OdysseyModelNodeReference(p);
  return new OdysseyModelNode(p);
}

function createAsciiShell(): OdysseyModel {
  const m = Object.create(OdysseyModel.prototype) as OdysseyModel;
  m.mdlReader = new BinaryReader(new Uint8Array(0));
  m.mdxReader = new BinaryReader(new Uint8Array(0));
  m.fileHeader = {
    flagBinary: 0,
    mdlDataSize: 0,
    mdxDataSize: 0,
    modelDataOffset: 12,
    rawDataOffset: 12,
  } as OdysseyModel["fileHeader"];
  m.geometryHeader = {
    functionPointer0: FN_PTR_PC_K1_MODEL,
    functionPointer1: FN_PTR_PC_K1_MODEL,
    modelName: "",
    rootNodeOffset: 0,
    nodeCount: 0,
    unknown1ArrayDefinition: { offset: 0, count: 0, count2: 0 },
    unknown2ArrayDefinition: { offset: 0, count: 0, count2: 0 },
    refCount: 0,
    geometryType: 0,
    unknown4: new Uint8Array(3),
    mdxOffset: 0,
    mdxLength: 0,
    padding: 0,
    rootNodeOffset2: 0,
  } as OdysseyModel["geometryHeader"];
  m.modelHeader = {
    classification: OdysseyModelClass.OTHER,
    subClassification: 0,
    smoothing: false,
    // Fogged unless it says "ignorefog", like nearly every model the games ship.
    fogged: true,
    childModelCount: 0,
    animationArrayDefinition: { offset: 0, count: 0, count2: 0 },
    parentModelPointer: 0,
    // What a model has unless it gives its own, as the games' placeables do.
    boundingMinX: -5,
    boundingMinY: -5,
    boundingMinZ: -1,
    boundingMaxX: 5,
    boundingMaxY: 5,
    boundingMaxZ: 10,
    radius: 7,
    scale: 1,
    smoothingGroupsInFile: false,
    superModelName: "",
  } as OdysseyModel["modelHeader"];
  m.engine = OdysseyModelEngine.K1;
  m.names = [];
  m.nodes = new Map();
  m.animations = [];
  m.namesArrayDefinition = { offset: 0, count: 0, count2: 0 };
  m.nameOffsetsArray = new Uint32Array(0);
  return m;
}

function putStaticController(
  node: OdysseyModelNode,
  type: OdysseyModelControllerType,
  columnCount: number,
  frames: IOdysseyControllerFrameGeneric[],
): void {
  attachStaticController(node, type, columnCount, frames);
}

function applyGeometryController(
  node: OdysseyModelNode,
  word: string,
  s: MDLAsciiTokenStream,
): boolean {
  const w = word.toLowerCase();
  if (w === "position") {
    const x = s.takeNumber();
    const y = s.takeNumber();
    const z = s.takeNumber();
    node.position.set(x, y, z);
    return true;
  }
  if (w === "orientation") {
    const ax = s.takeNumber();
    const ay = s.takeNumber();
    const az = s.takeNumber();
    const ang = s.takeNumber();
    const q = axisAngleToQuaternion(ax, ay, az, ang);
    node.quaternion.copy(q);
    return true;
  }
  if (w === "scale") {
    const sc = s.takeNumber();
    putStaticController(node, OdysseyModelControllerType.Scale, 1, [
      { time: 0, value: sc } as IOdysseyControllerFrameGeneric,
    ]);
    return true;
  }

  const mapped = asciiControllerBaseToType(w, node.nodeType);
  if (!mapped) return false;
  const { type } = mapped;

  if (w === "selfillumcolor" && (node.nodeType & OdysseyModelNodeType.Mesh)) {
    const x = s.takeNumber();
    const y = s.takeNumber();
    const z = s.takeNumber();
    putStaticController(node, OdysseyModelControllerType.SelfIllumColor, 3, [
      { time: 0, x, y, z } as IOdysseyControllerFrameGeneric,
    ]);
    return true;
  }
  if (w === "alpha" && (node.nodeType & OdysseyModelNodeType.Mesh)) {
    const v = s.takeNumber();
    putStaticController(node, OdysseyModelControllerType.Alpha, 1, [{ time: 0, value: v } as IOdysseyControllerFrameGeneric]);
    return true;
  }
  if (w === "color" && (node.nodeType & OdysseyModelNodeType.Light)) {
    const r = s.takeNumber();
    const g = s.takeNumber();
    const b = s.takeNumber();
    const light = node as OdysseyModelNodeLight;
    light.color = new Color(r, g, b);
    putStaticController(node, OdysseyModelControllerType.Color, 3, [
      { time: 0, x: r, y: g, z: b } as IOdysseyControllerFrameGeneric,
    ]);
    return true;
  }
  if (
    (w === "radius" || w === "shadowradius" || w === "verticaldisplacement" || w === "multiplier") &&
    (node.nodeType & OdysseyModelNodeType.Light)
  ) {
    const v = s.takeNumber();
    const light = node as OdysseyModelNodeLight;
    const lt = type;
    if (lt === OdysseyModelControllerType.Radius) light.radius = v;
    if (lt === OdysseyModelControllerType.Multiplier) light.multiplier = v;
    putStaticController(node, lt, 1, [{ time: 0, value: v } as IOdysseyControllerFrameGeneric]);
    return true;
  }

  if (node.nodeType & OdysseyModelNodeType.Emitter) {
    if (w === "colorstart" || w === "colormid" || w === "colorend") {
      const x = s.takeNumber();
      const y = s.takeNumber();
      const z = s.takeNumber();
      putStaticController(node, type, 3, [{ time: 0, x, y, z } as IOdysseyControllerFrameGeneric]);
      return true;
    }
    const v = s.takeNumber();
    putStaticController(node, type, 1, [{ time: 0, value: v } as IOdysseyControllerFrameGeneric]);
    return true;
  }

  return false;
}

/**
 * One row of a list: up to `width` numbers from the current line, the rest
 * of that line skipped, and missing values left 0. So a "u v 0" texture row
 * or a short row can't shift the rows after it.
 */
function takeRow(s: MDLAsciiTokenStream, width: number): number[] {
  const out = new Array<number>(width).fill(0);
  const line = s.peek()?.line;
  let i = 0;
  while (s.peek() && s.peek()!.line === line) {
    const t = s.take();
    if (i < width) {
      const n = Number(t.text);
      if (!Number.isFinite(n)) throw new MDLAsciiParseError(`Expected number, got '${t.text}'`, t.line);
      out[i++] = n;
    }
  }
  return out;
}

/**
 * The rows of a list keyword: a count on the keyword's line and that many
 * rows, or, with no count, rows up to "endlist".
 */
function takeRows(s: MDLAsciiTokenStream, keywordLine: number, width: number): number[][] {
  const rows: number[][] = [];
  const next = s.peek();
  if (next && next.line === keywordLine && Number.isFinite(Number(next.text))) {
    const count = s.takeInt();
    while (s.peek() && s.peek()!.line === keywordLine) s.take();
    for (let i = 0; i < count && s.peek(); i++) rows.push(takeRow(s, width));
    return rows;
  }
  while (s.peek() && s.peek()!.line === keywordLine) s.take();
  while (s.peek() && s.peek()!.text.toLowerCase() !== "endlist") rows.push(takeRow(s, width));
  s.takeIf((t) => t.text.toLowerCase() === "endlist");
  return rows;
}

function flatRows(rows: number[][], width: number): Float32Array {
  const out = new Float32Array(rows.length * width);
  rows.forEach((row, i) => { for (let k = 0; k < width; k++) out[i * width + k] = row[k]; });
  return out;
}

/** The bones each skin's text names, by slot, until the whole tree is known. */
const namedBones = new WeakMap<OdysseyModelNodeSkin, string[]>();

function parseSkinWeights(skin: OdysseyModelNodeSkin, s: MDLAsciiTokenStream, nVerts: number): void {
  skin.weights = new Array(nVerts * 4).fill(0);
  skin.boneIdx = new Array(nVerts * 4).fill(0);
  skin.bone_parts = new Array(17).fill(0);
  const boneKeyToSlot = new Map<string, number>();
  const bones: string[] = [];
  let nextSlot = 0;

  function slotForBoneName(boneToken: string): number {
    const key = cleanName(boneToken);
    const existing = boneKeyToSlot.get(key);
    if (existing !== undefined) return existing;
    if (nextSlot >= 17) return 0;
    bones.push(key);
    boneKeyToSlot.set(key, nextSlot);
    return nextSlot++;
  }

  for (let vi = 0; vi < nVerts; vi++) {
    const lineNum = s.peek()?.line;
    if (lineNum === undefined) break;
    let k = 0;
    while (k < 4 && s.peek() && s.peek()!.line === lineNum) {
      const boneTok = s.take().text;
      const wgt = s.takeNumber();
      const slot = slotForBoneName(boneTok);
      skin.boneIdx[vi * 4 + k] = slot;
      skin.weights[vi * 4 + k] = wgt;
      k++;
    }
  }
  namedBones.set(skin, bones);
}

/** Point each skin's slots at its bones' places in a depth-first walk of the tree, which is how a model counts them. */
function bindSkinBones(root: OdysseyModelNode): void {
  const walk: OdysseyModelNode[] = [];
  const visit = (node: OdysseyModelNode) => { walk.push(node); node.children.forEach(visit); };
  visit(root);
  const resting = new Map<OdysseyModelNode, Matrix4>();
  for (const node of walk) {
    const own = new Matrix4().compose(node.position, node.quaternion, new Vector3(1, 1, 1)), parent = node.parent && resting.get(node.parent);
    resting.set(node, parent ? parent.clone().multiply(own) : own);
  }
  for (const skin of walk) {
    if (!(skin instanceof OdysseyModelNodeSkin)) continue;
    if (skin.bone_quaternions?.length !== walk.length || skin.bone_translations?.length !== walk.length) {
      // Text needn't say where the skin lies from each bone at rest: the tree does.
      const places = walk.map((bone) => {
        const t = new Vector3(), q = new Quaternion();
        resting.get(bone)!.clone().invert().multiply(resting.get(skin)!).decompose(t, q, new Vector3());
        return { t, q };
      });
      skin.bone_translations = places.map(({ t }) => t);
      skin.bone_quaternions = places.map(({ q }) => q);
    }
    // The same as one matrix, which is what draws the skin.
    skin.bone_inverse_matrix = walk.map((_, i) => new Matrix4().compose(skin.bone_translations[i], skin.bone_quaternions[i], new Vector3(1, 1, 1)));
    skin.bone_mapping = walk.map(() => -1);
    (namedBones.get(skin) ?? []).forEach((name, slot) => {
      const place = walk.findIndex((node) => cleanName(node.name) === name);
      skin.bone_parts[slot] = Math.max(0, place);
      if (place >= 0) skin.bone_mapping[place] = slot;
    });
  }
}

/**
 * The split flags the game gives a node whose line doesn't state them: the
 * axis along which its two children's centres lie farthest apart, and the
 * direction from the first child to the second (1, 2, 4 for +x, +y, +z;
 * 8, 16, 32 for -x, -y, -z).
 */
export function aabbSplitFlags(node: IOdysseyModelAABBNode): number {
  const first = node.leftNode, second = node.rightNode;
  if (!first || !second) return 0;
  const d = (axis: "x" | "y" | "z") =>
    (second.box.min[axis] + second.box.max[axis]) - (first.box.min[axis] + first.box.max[axis]);
  const dx = d("x"), dy = d("y"), dz = d("z");
  if (Math.abs(dy) < Math.abs(dx) && Math.abs(dz) < Math.abs(dx)) return dx > 0 ? 1 : 8;
  if (Math.abs(dz) < Math.abs(dy)) return dy > 0 ? 2 : 16;
  return dz > 0 ? 4 : 32;
}

function parseAabbPreorder(s: MDLAsciiTokenStream, faces: OdysseyFace3[]): IOdysseyModelAABBNode | undefined {
  const p = s.peek();
  if (!p || p.text.toLowerCase() === "roomlinks") return undefined;

  const minx = s.takeNumber();
  const miny = s.takeNumber();
  const minz = s.takeNumber();
  const maxx = s.takeNumber();
  const maxy = s.takeNumber();
  const maxz = s.takeNumber();
  const line = s.peek()?.line;
  const faceIdx = s.takeInt();
  let splitFlags: number | undefined;
  if (s.peek() && s.peek()!.line === line) splitFlags = s.takeInt();
  while (s.peek() && s.peek()!.line === line) s.take();

  const node: IOdysseyModelAABBNode = {
    type: "AABB",
    box: new Box3(
      new Vector3(minx, miny, minz),
      new Vector3(maxx, maxy, maxz),
    ),
    leftNodeOffset: 0,
    rightNodeOffset: 0,
    faceIdx,
    mostSignificantPlane: 0,
    face: undefined,
  };
  if (faceIdx >= 0 && faceIdx < faces.length) {
    node.face = faces[faceIdx];
  }

  if (faceIdx >= 0) {
    return node;
  }

  if (s.peek()?.text.toLowerCase() !== "roomlinks") {
    node.leftNode = parseAabbPreorder(s, faces);
    node.leftNodeOffset = node.leftNode ? 1 : 0;
  }
  if (s.peek()?.text.toLowerCase() !== "roomlinks") {
    node.rightNode = parseAabbPreorder(s, faces);
    node.rightNodeOffset = node.rightNode ? 1 : 0;
  }
  node.mostSignificantPlane = splitFlags ?? aabbSplitFlags(node);
  return node;
}

/** How a mesh read from text was split, for the clips that move it. */
const splits = new WeakMap<OdysseyModelNodeMesh, CornerSplit>();

/** Give a mesh the vertices it was split into, with everything it keeps for each. */
function applySplit(mesh: OdysseyModelNodeMesh, split: CornerSplit, faces: ReadonlyArray<TextFace>): void {
  const count = split.verts.length;
  const vertices = pickRows(mesh.vertices, split.verts, 3);
  populateMeshVertexAttributes(mesh, {
    vertices,
    verticesCount: count,
    normals: split.normals,
    colors: mesh.colors?.length ? pickRows(mesh.colors, split.verts, 3) : undefined,
    tvectors: split.uvs.map((rows, i) => rows && pickRows(mesh.tvectors[i], rows, 2)),
  });
  if (mesh instanceof OdysseyModelNodeSkin && mesh.weights?.length) {
    mesh.weights = Array.from(pickRows(mesh.weights, split.verts, 4));
    mesh.boneIdx = Array.from(pickRows(mesh.boneIdx, split.verts, 4));
  }
  if (mesh instanceof OdysseyModelNodeDangly && mesh.constraints?.length) {
    mesh.constraints = pickRows(mesh.constraints, split.verts, 1);
  }
  populateMeshFaces(mesh, buildDecodedFacesFromIndexRows(vertices, faces.map((face, f) => ({
    ...face, a: split.corners[f * 3], b: split.corners[f * 3 + 1], c: split.corners[f * 3 + 2],
  }))));
  if (mesh instanceof OdysseyModelNodeAABB) {
    const relink = (box?: IOdysseyModelAABBNode): void => {
      if (!box) return;
      if (box.face) box.face = mesh.faces[box.faceIdx];
      relink(box.leftNode);
      relink(box.rightNode);
    };
    relink(mesh.rootAABBNode);
  }
}

/** The samples of an animated mesh that was split: the text has a row for each position and UV as it numbers them. */
function packSplitAnimMesh(mesh: OdysseyModelNodeAnimMesh, split: CornerSplit): void {
  const count = split.verts.length;
  const positions = packTracks(mesh.animVerts, split.vertexCount, count, 3, split.verts);
  mesh.positionFrames = positions.frames;
  mesh.positionTracks = positions.tracks;
  mesh.animVerts = unpackTracks(positions.tracks, positions.frames, 3);
  const uvs = packTracks(mesh.animTVerts, split.uvCount || split.vertexCount, count, 2, split.uvs[0] ?? split.verts);
  mesh.uvFrames = uvs.frames;
  mesh.uvTracks = uvs.tracks;
  mesh.animTVerts = unpackTracks(uvs.tracks, uvs.frames, 2);
}

/**
 * `field` is offered each line first, and returns whether it read it. `shape`
 * is the mesh an animated one with no vertices of its own moves.
 */
function parseMeshBody(
  model: OdysseyModel, mesh: OdysseyModelNodeMesh, s: MDLAsciiTokenStream,
  field?: (word: string) => boolean, shape: OdysseyModelNodeMesh = mesh,
): void {
  let faces: TextFace[] = [];
  let uvCorners: number[] = [];
  const texIndices: (number[] | undefined)[] = [];
  // Same empty typed buffers as binary mesh read before tverts/faces.
  initMeshGeometryDefaults(mesh);

  let verts: Float32Array = new Float32Array(0);
  let mdxFlags = 0;
  let hasTangents = false;
  while (!s.eof) {
    const p = s.peek();
    if (!p) break;
    const w = p.text.toLowerCase();
    if (w === "endnode") break;

    if (w === "newanim" || w === "donemodel" || w === "beginmodelgeom" || w === "endmodelgeom") {
      break;
    }
    if (field?.(w)) continue;

    s.take();

    if (w === "parent") {
      (mesh as OdysseyModelNode & { _asciiParent?: string })._asciiParent = cleanName(s.take().text);
    } else if (w === "diffuse") {
      const r = s.takeNumber();
      const g = s.takeNumber();
      const b = s.takeNumber();
      mesh.diffuse = new Color(r, g, b);
    } else if (w === "ambient") {
      const r = s.takeNumber();
      const g = s.takeNumber();
      const b = s.takeNumber();
      mesh.ambient = new Color(r, g, b);
    } else if (w === "transparencyhint") {
      const hint = s.takeInt();
      mesh.transparencyHintValue = hint;
      mesh.transparencyHint = !!hint;
    }
    else if (w === "animateuv") mesh.nAnimateUV = !!s.takeNumber();
    else if (w === "uvdirectionx") mesh.fUVDirectionX = s.takeNumber();
    else if (w === "uvdirectiony") mesh.fUVDirectionY = s.takeNumber();
    else if (w === "uvjitter") mesh.fUVJitter = s.takeNumber();
    else if (w === "uvjitterspeed") mesh.fUVJitterSpeed = s.takeNumber();
    else if (w === "lightmapped") mesh.hasLightmap = !!s.takeNumber();
    else if (w === "rotatetexture") mesh.rotateTexture = !!s.takeNumber();
    else if (w === "m_bisbackgroundgeometry") mesh.backgroundGeometry = !!s.takeNumber();
    else if (w === "shadow") mesh.flagShadow = !!s.takeNumber();
    else if (w === "beaming") mesh.beaming = !!s.takeNumber();
    else if (w === "render") mesh.flagRender = !!s.takeNumber();
    else if (w === "dirt_enabled") {
      populateMeshDirtFields(mesh, { dirtEnabled: s.takeInt() });
    } else if (w === "dirt_texture") {
      populateMeshDirtFields(mesh, { dirtTexture: s.takeInt() });
    } else if (w === "dirt_worldspace") {
      populateMeshDirtFields(mesh, { dirtCoordSpace: s.takeInt() });
    } else if (w === "hologram_donotdraw") {
      populateMeshDirtFields(mesh, { hideInHolograms: s.takeInt() });
    } else if (w === "tangentspace") {
      hasTangents = s.takeNumber() !== 0;
    } else if (w === "inv_count") {
      if (mesh instanceof OdysseyModelNodeSaber) {
        const sab = mesh as OdysseyModelNodeSaber;
        sab.invCount1 = s.takeInt() >>> 0;
        if (s.peek()?.line === p.line) sab.invCount2 = s.takeInt() >>> 0;
      } else {
        mesh.meshInvertedCounter = s.takeInt() >>> 0;
      }
    } else if (w === "weights") {
      const nw = s.takeInt();
      if (mesh instanceof OdysseyModelNodeSkin) {
        parseSkinWeights(mesh, s, nw);
      } else {
        for (let vi = 0; vi < nw; vi++) {
          const ln = s.peek()?.line;
          if (ln === undefined) break;
          while (s.peek() && s.peek()!.line === ln) {
            s.take();
            if (s.peek() && /^-?\d/.test(s.peek()!.text)) s.takeNumber();
            else break;
          }
        }
      }
    } else if (w === "qbone_ref_inv" && mesh instanceof OdysseyModelNodeSkin) {
      mesh.bone_quaternions = takeRows(s, p.line, 4).map((r) => axisAngleToQuaternion(r[0], r[1], r[2], r[3]));
    } else if (w === "tbone_ref_inv" && mesh instanceof OdysseyModelNodeSkin) {
      mesh.bone_translations = takeRows(s, p.line, 3).map((r) => new Vector3(r[0], r[1], r[2]));
    } else if (w === "boneconstantindices" && mesh instanceof OdysseyModelNodeSkin) {
      // Written signed, as the game reads them; held as the unsigned words they are on disk.
      mesh.bone_constants = takeRows(s, p.line, 1).map((r) => r[0] >>> 0);
    } else if (w === "sampleperiod" && mesh instanceof OdysseyModelNodeAnimMesh) {
      mesh.samplePeriod = s.takeNumber();
    } else if (w === "animverts" && mesh instanceof OdysseyModelNodeAnimMesh) {
      mesh.animVerts = takeRows(s, p.line, 3) as [number, number, number][];
    } else if (w === "animtverts" && mesh instanceof OdysseyModelNodeAnimMesh) {
      mesh.animTVerts = takeRows(s, p.line, 3) as [number, number, number][];
    } else if (w === "displacement" && mesh instanceof OdysseyModelNodeDangly) {
      (mesh as OdysseyModelNodeDangly).danglyDisplacement = s.takeNumber();
    } else if (w === "tightness" && mesh instanceof OdysseyModelNodeDangly) {
      (mesh as OdysseyModelNodeDangly).danglyTightness = s.takeNumber();
    } else if (w === "period" && mesh instanceof OdysseyModelNodeDangly) {
      (mesh as OdysseyModelNodeDangly).danglyPeriod = s.takeNumber();
    } else if (w === "constraints" && mesh instanceof OdysseyModelNodeDangly) {
      const nc = s.takeInt();
      const dang = mesh as OdysseyModelNodeDangly;
      dang.constraints = new Float32Array(nc);
      for (let i = 0; i < nc; i++) dang.constraints[i] = s.takeNumber();
    } else if (w === "aabb" && mesh instanceof OdysseyModelNodeAABB) {
      const aabb = mesh as OdysseyModelNodeAABB;
      const root = parseAabbPreorder(s, aabb.faces ?? []);
      if (root) aabb.rootAABBNode = root;
    } else if (w === "roomlinks") {
      if (s.peek() && /^-?\d/.test(s.peek()!.text)) {
        const n = s.takeInt();
        for (let i = 0; i < n * 2; i++) s.takeNumber();
      }
      if (s.peek()?.text.toLowerCase() === "endlist") s.take();
    } else if (w === "colors") {
      const colors = flatRows(takeRows(s, p.line, 3), 3);
      // Kept on the mesh, but like the game, not given a place in the MDX row.
      populateMeshVertexAttributes(mesh, { colors });
    } else if (w === "colorindices") {
      const n = s.takeInt();
      mesh.colorIndices = [];
      for (let i = 0; i < n; i++) mesh.colorIndices.push(s.takeInt());
    } else if (w === "bitmap" || w === "texture0") takeName(mesh, "textureMap1", s.takeOnLine(p.line), resourceName);
    else if (w === "texture1" || w === "bitmap2") takeName(mesh, "textureMap2", s.takeOnLine(p.line), resourceName);
    else if (w === "texture2") takeName(mesh, "textureMap3", s.takeOnLine(p.line));
    else if (w === "texture3") takeName(mesh, "textureMap4", s.takeOnLine(p.line));
    else if (w === "verts") {
      verts = flatRows(takeRows(s, p.line, 3), 3);
      populateMeshVertexAttributes(mesh, { vertices: verts, verticesCount: verts.length / 3 });
      if (verts.length) mdxFlags |= OdysseyModelMDXFlag.VERTEX;
    } else if (w === "faces") {
      // a b c, smoothing group, the three texture-vertex indices, material.
      const rows = takeRows(s, p.line, 8);
      faces = rows.map((r) => ({
        a: r[0] | 0,
        b: r[1] | 0,
        c: r[2] | 0,
        materialIndex: r[7] | 0,
        smoothingGroup: r[3] | 0,
      }));
      uvCorners = rows.flatMap((r) => r.slice(4, 7));
      populateMeshFaces(mesh, buildDecodedFacesFromIndexRows(verts, faces));
    } else if (w === "tverts") {
      const uv = flatRows(takeRows(s, p.line, 2), 2);
      populateMeshVertexAttributes(mesh, { tvectors: [uv] });
      if (uv.length) mdxFlags |= OdysseyModelMDXFlag.VERTEX | OdysseyModelMDXFlag.UV1;
    } else if (w === "texindices1") {
      texIndices[1] = takeRows(s, p.line, 3).flat();
      mdxFlags |= OdysseyModelMDXFlag.UV2;
    } else if (w === "tverts1") {
      const uv = flatRows(takeRows(s, p.line, 2), 2);
      populateMeshVertexAttributes(mesh, { tvectors: [undefined, uv] });
      if (uv.length) mdxFlags |= OdysseyModelMDXFlag.UV2;
    } else if (w === "texindices2") {
      texIndices[2] = takeRows(s, p.line, 3).flat();
      mdxFlags |= OdysseyModelMDXFlag.UV3;
    } else if (w === "tverts2") {
      const uv = flatRows(takeRows(s, p.line, 2), 2);
      populateMeshVertexAttributes(mesh, { tvectors: [undefined, undefined, uv] });
      if (uv.length) mdxFlags |= OdysseyModelMDXFlag.UV3;
    } else if (w === "texindices3") {
      texIndices[3] = takeRows(s, p.line, 3).flat();
      mdxFlags |= OdysseyModelMDXFlag.UV4;
    } else if (w === "tverts3") {
      const uv = flatRows(takeRows(s, p.line, 2), 2);
      populateMeshVertexAttributes(mesh, { tvectors: [undefined, undefined, undefined, uv] });
      if (uv.length) mdxFlags |= OdysseyModelMDXFlag.UV4;
    } else if (applyGeometryController(mesh, w, s)) {
      void 0;
    } else {
      /* unknown keyword at geometry level */
    }
  }
  // A clip's mesh is split as the one it moves was, so that they stay in step.
  const moved = shape !== mesh ? splits.get(shape) : undefined;
  const follows = !!moved && (!verts.length || verts.length === moved.vertexCount * 3);
  let split = follows ? moved : undefined;
  // The games lay a saber's blade out by the vertices as they are listed.
  if (!split && verts.length && !(mesh instanceof OdysseyModelNodeSaber)) {
    split = splitMeshCorners({
      verts,
      faces,
      uvSets: mesh.tvectors.map((rows, i) => rows?.length ? { rows, corners: texIndices[i] ?? uvCorners } : undefined),
    }, model.asciiMovesUvs);
  }
  if (split) {
    if (verts.length) {
      applySplit(mesh, split, faces);
      mdxFlags |= OdysseyModelMDXFlag.NORMAL;
    }
    splits.set(mesh, split);
  }
  // Text has no normals, and a mesh without them is lit as if it all faced up.
  if (verts.length && !mesh.normals?.length) mesh.normals = vertexNormals(mesh);
  if (hasTangents && verts.length) {
    // Text only says that a mesh has them.
    mesh.tangent1 = vertexTangents(mesh);
    mdxFlags |= OdysseyModelMDXFlag.NORMAL | OdysseyModelMDXFlag.TANGENT1;
  }
  if (mesh instanceof OdysseyModelNodeDangly && mesh.vertices?.length) {
    // It holds a second copy of its vertices, each with how far it may swing.
    const at = mesh.vertices;
    mesh.danglyVec4 = Array.from({ length: at.length / 3 }, (_, i) => [at[i * 3], at[i * 3 + 1], at[i * 3 + 2], mesh.constraints?.[i] ?? 0]).flat();
  }
  // A saber keeps its vertices in the MDL, so it has no MDX row.
  mesh.MDXDataBitmap = mesh instanceof OdysseyModelNodeSaber ? 0 : mdxFlags;
  if (!mesh.diffuse) mesh.diffuse = new Color(1, 1, 1);
  if (!mesh.ambient) mesh.ambient = new Color(1, 1, 1);
  if (mesh instanceof OdysseyModelNodeAnimMesh) {
    const source = verts.length ? mesh : shape;
    const count = (source.vertices?.length ?? 0) / 3;
    mesh.verticesCount = count;
    if (split) packSplitAnimMesh(mesh, split);
    else packAnimMesh(mesh, count, (source.tvectors?.[0]?.length ?? 0) / 2 || count);
  }
}

function syncEmitterFlagsFromNFlags(em: OdysseyModelNodeEmitter): void {
  const nf = em.nFlags | 0;
  const F = OdysseyModelEmitterFlag;
  em.flags.isP2P = !!(nf & F.P2P);
  em.flags.isP2PSel = !!(nf & F.P2P_SEL);
  em.flags.affectedByWind = !!(nf & F.AFFECTED_WIND);
  em.flags.isTinted = !!(nf & F.TINTED);
  em.flags.canBounce = !!(nf & F.BOUNCE);
  em.flags.isRandom = !!(nf & F.RANDOM);
  em.flags.canInherit = !!(nf & F.INHERIT);
  em.flags.canInheritVelocity = !!(nf & F.INHERIT_VEL);
  em.flags.canInheritLocal = !!(nf & F.INHERIT_LOCAL);
  em.flags.canSplat = !!(nf & F.SPLAT);
  em.flags.canInheritPart = !!(nf & F.INHERIT_PART);
  em.flags.isDepthTexture = !!(nf & F.DEPTH_TEXTURE);
}

function parseEmitterBody(em: OdysseyModelNodeEmitter, s: MDLAsciiTokenStream): void {
  em.nFlags = em.nFlags | 0;
  while (!s.eof) {
    const p = s.peek();
    if (!p) break;
    const w = p.text.toLowerCase();
    if (w === "endnode") return;
    s.take();
    if (w === "parent") (em as OdysseyModelNode & { _asciiParent?: string })._asciiParent = cleanName(s.take().text);
    else if (w === "deadspace") em.deadSpace = s.takeNumber();
    else if (w === "blastradius") em.blastRadius = s.takeNumber();
    else if (w === "blastlength") em.blastLength = s.takeNumber();
    else if (w === "numbranches") em.branchCount = s.takeInt();
    else if (w === "controlptsmoothing") em.controlPTSmoothing = s.takeInt();
    else if (w === "xgrid") em.gridX = s.takeInt();
    else if (w === "ygrid") em.gridY = s.takeInt();
    else if (w === "spawntype") em.spaceType = s.takeInt();
    else if (w === "update") em.updateMode = s.takeOnLine(p.line);
    else if (w === "render") em.renderMode = s.takeOnLine(p.line);
    else if (w === "blend") em.blendMode = s.takeOnLine(p.line);
    else if (w === "texture") takeName(em, "textureResRef", s.takeOnLine(p.line));
    else if (w === "chunkname") {
      // None is an empty name in the games' own models: they give up on a model whose chunk "null" they cannot find.
      const name = s.takeOnLine(p.line);
      if (cleanName(name) === "null") em.chunkResRef = "";
      else takeName(em, "chunkResRef", name);
    }
    else if (w === "twosidedtex") em.twoSidedTex = s.takeInt();
    else if (w === "loop") em.loop = s.takeInt();
    else if (w === "renderorder") em.renderOrder = s.takeInt();
    else if (w === "m_bframeblending") em.frameBlending = s.takeInt();
    else if (w === "m_sdepthtexturename") {
      const t = s.take();
      if (t?.text && t.text !== "null") takeName(em, "depthTextureName", t.text);
      else em.depthTextureName = "";
    } else if (w === "p2p") {
      if (s.takeNumber()) em.nFlags |= OdysseyModelEmitterFlag.P2P;
      else em.nFlags &= ~OdysseyModelEmitterFlag.P2P;
    } else if (w === "p2p_sel") {
      if (s.takeNumber()) em.nFlags |= OdysseyModelEmitterFlag.P2P_SEL;
      else em.nFlags &= ~OdysseyModelEmitterFlag.P2P_SEL;
    } else if (w === "affectedbywind") {
      if (s.takeNumber()) em.nFlags |= OdysseyModelEmitterFlag.AFFECTED_WIND;
      else em.nFlags &= ~OdysseyModelEmitterFlag.AFFECTED_WIND;
    } else if (w === "m_istinted") {
      if (s.takeNumber()) em.nFlags |= OdysseyModelEmitterFlag.TINTED;
      else em.nFlags &= ~OdysseyModelEmitterFlag.TINTED;
    } else if (w === "bounce") {
      if (s.takeNumber()) em.nFlags |= OdysseyModelEmitterFlag.BOUNCE;
      else em.nFlags &= ~OdysseyModelEmitterFlag.BOUNCE;
    } else if (w === "random") {
      if (s.takeNumber()) em.nFlags |= OdysseyModelEmitterFlag.RANDOM;
      else em.nFlags &= ~OdysseyModelEmitterFlag.RANDOM;
    } else if (w === "inherit") {
      if (s.takeNumber()) em.nFlags |= OdysseyModelEmitterFlag.INHERIT;
      else em.nFlags &= ~OdysseyModelEmitterFlag.INHERIT;
    } else if (w === "inheritvel") {
      if (s.takeNumber()) em.nFlags |= OdysseyModelEmitterFlag.INHERIT_VEL;
      else em.nFlags &= ~OdysseyModelEmitterFlag.INHERIT_VEL;
    } else if (w === "inherit_local") {
      if (s.takeNumber()) em.nFlags |= OdysseyModelEmitterFlag.INHERIT_LOCAL;
      else em.nFlags &= ~OdysseyModelEmitterFlag.INHERIT_LOCAL;
    } else if (w === "splat") {
      if (s.takeNumber()) em.nFlags |= OdysseyModelEmitterFlag.SPLAT;
      else em.nFlags &= ~OdysseyModelEmitterFlag.SPLAT;
    } else if (w === "inherit_part") {
      if (s.takeNumber()) em.nFlags |= OdysseyModelEmitterFlag.INHERIT_PART;
      else em.nFlags &= ~OdysseyModelEmitterFlag.INHERIT_PART;
    } else if (w === "depth_texture") {
      if (s.takeNumber()) em.nFlags |= OdysseyModelEmitterFlag.DEPTH_TEXTURE;
      else em.nFlags &= ~OdysseyModelEmitterFlag.DEPTH_TEXTURE;
    } else if (w === "emitterflag13") {
      if (s.takeNumber()) em.nFlags |= OdysseyModelEmitterFlag.RANDOM_ORDER;
      else em.nFlags &= ~OdysseyModelEmitterFlag.RANDOM_ORDER;
    } else if (applyGeometryController(em, w, s)) {
      void 0;
    } else {
      if (s.peek() && /-?\d/.test(s.peek()!.text)) s.takeNumber();
    }
  }
}

function parseLightBody(light: OdysseyModelNodeLight, s: MDLAsciiTokenStream): void {
  while (!s.eof) {
    const p = s.peek();
    if (!p) break;
    const w = p.text.toLowerCase();
    if (w === "endnode") return;
    s.take();
    if (w === "lightpriority") light.lightPriority = s.takeInt();
    else if (w === "ndynamictype" || w === "isdynamic") light.dynamicFlag = s.takeInt();
    else if (w === "ambientonly") light.ambientFlag = s.takeInt();
    else if (w === "affectdynamic") light.affectDynamicFlag = s.takeInt();
    else if (w === "shadow") light.shadowFlag = s.takeInt();
    else if (w === "generateflare" || w === "flare") light.generateFlareFlag = s.takeInt();
    else if (w === "fadinglight") light.fadingLightFlag = s.takeInt();
    else if (w === "flareradius") light.flare.radius = s.takeNumber();
    else if (w === "texturenames") {
      const n = s.takeInt();
      light.flare.textures = [];
      for (let i = 0; i < n; i++) {
        const texture = s.take().text;
        light.flare.textures.push(cleanName(texture));
        keepWritten(light.flare, String(i), texture);
      }
    } else if (w === "flaresizes") {
      const n = s.takeInt();
      for (let i = 0; i < n; i++) light.flare.sizes.push(s.takeNumber());
    } else if (w === "flarepositions") {
      const n = s.takeInt();
      for (let i = 0; i < n; i++) light.flare.positions.push(s.takeNumber());
    } else if (w === "flarecolorshifts") {
      const n = s.takeInt();
      for (let i = 0; i < n; i++) {
        light.flare.colorShifts.push({
          r: s.takeNumber(),
          g: s.takeNumber(),
          b: s.takeNumber(),
        });
      }
    } else if (w === "parent") (light as OdysseyModelNode & { _asciiParent?: string })._asciiParent = cleanName(s.take().text);
    else if (applyGeometryController(light, w, s)) {
      void 0;
    }
  }
}

function parseReferenceBody(ref: OdysseyModelNodeReference, s: MDLAsciiTokenStream): void {
  while (!s.eof) {
    const p = s.peek();
    if (!p) break;
    const w = p.text.toLowerCase();
    if (w === "endnode") return;
    s.take();
    if (w === "refmodel") takeName(ref, "modelName", s.takeOnLine(p.line));
    else if (w === "reattachable") ref.reattachable = s.takeInt();
    else if (w === "parent") (ref as OdysseyModelNode & { _asciiParent?: string })._asciiParent = cleanName(s.take().text);
    else if (applyGeometryController(ref, w, s)) {
      void 0;
    }
  }
}

function parseDummyBody(node: OdysseyModelNode, s: MDLAsciiTokenStream): void {
  while (!s.eof) {
    const p = s.peek();
    if (!p) break;
    const w = p.text.toLowerCase();
    if (w === "endnode") return;
    s.take();
    if (w === "parent") (node as OdysseyModelNode & { _asciiParent?: string })._asciiParent = cleanName(s.take().text);
    else if (applyGeometryController(node, w, s)) {
      void 0;
    }
  }
}

function parseKeyedList(
  s: MDLAsciiTokenStream,
  geoNode: OdysseyModelNode | undefined,
  nodeType: number,
  ctrlWord: string,
  keywordLine: number,
): ReturnType<typeof OdysseyControllerFactory.From> | undefined {
  const spec = parseControllerKeyHeader(ctrlWord);
  // A count on the keyword's line and that many keys, or keys up to "endlist".
  const next = s.peek();
  const counted = next?.line === keywordLine && Number.isFinite(Number(next.text));
  let left = counted ? s.takeInt() : Infinity;
  while (s.peek()?.line === keywordLine) s.take();
  const mapped = asciiControllerBaseToType(spec.baseName, nodeType);
  if (!mapped) {
    if (counted) {
      while (left-- > 0 && s.peek()) {
        const { line } = s.peek()!;
        while (s.peek()?.line === line) s.take();
      }
      return undefined as any;
    }
    while (!s.eof && s.peek()!.text.toLowerCase() !== "endlist") s.take();
    if (s.peek()?.text.toLowerCase() === "endlist") s.take();
    return undefined as any;
  }
  const { type, defaultCols } = mapped;
  let columnCount = defaultCols;
  if (spec.bezier && type === OdysseyModelControllerType.Position) {
    columnCount = 19;
  } else if (
    spec.bezier &&
    type !== OdysseyModelControllerType.Position &&
    type !== OdysseyModelControllerType.Orientation
  ) {
    columnCount = 16 + (defaultCols & 15);
  }
  const frames: IOdysseyControllerFrameGeneric[] = [];
  const gpos = geoNode?.position ?? new Vector3();

  while (!s.eof && left-- > 0) {
    const t0 = s.peek()!;
    if (t0.text.toLowerCase() === "endlist") {
      s.take();
      break;
    }
    const lineNum = t0.line;
    const time = s.takeNumber();
    const vals: number[] = [];
    while (s.peek() && s.peek()!.line === lineNum && s.peek()!.text.toLowerCase() !== "endlist") {
      vals.push(s.takeNumber());
    }

    if (type === OdysseyModelControllerType.Orientation) {
      const ax = vals[0] ?? 0;
      const ay = vals[1] ?? 0;
      const az = vals[2] ?? 0;
      const ang = vals[3] ?? 0;
      const q = axisAngleToQuaternion(ax, ay, az, ang);
      frames.push({ time, x: q.x, y: q.y, z: q.z, w: q.w } as IOdysseyControllerFrameGeneric);
    } else if (type === OdysseyModelControllerType.Position) {
      if (spec.bezier) {
        const x = (vals[0] ?? 0) - gpos.x;
        const y = (vals[1] ?? 0) - gpos.y;
        const z = (vals[2] ?? 0) - gpos.z;
        const fr: IOdysseyControllerFrameGeneric = { time, x, y, z, isBezier: false } as any;
        // Older KotOR.js exports repeat the point, as an offset, before its two handles.
        const handles = vals.length >= 12 ? 6 : vals.length >= 9 ? 3 : 0;
        if (handles) {
          fr.isBezier = true;
          fr.a = new Vector3(x, y, z);
          fr.b = new Vector3(vals[handles], vals[handles + 1], vals[handles + 2]);
          fr.c = new Vector3(vals[handles + 3], vals[handles + 4], vals[handles + 5]);
        }
        frames.push(fr);
      } else {
        const x = (vals[0] ?? 0) - gpos.x;
        const y = (vals[1] ?? 0) - gpos.y;
        const z = (vals[2] ?? 0) - gpos.z;
        frames.push({ time, x, y, z } as IOdysseyControllerFrameGeneric);
      }
    } else if (type === OdysseyModelControllerType.Scale) {
      frames.push({ time, value: vals[0] ?? 0 } as IOdysseyControllerFrameGeneric);
    } else if (spec.bezier) {
      if (defaultCols === 3) {
        const fr = { time, x: vals[0] ?? 0, y: vals[1] ?? 0, z: vals[2] ?? 0, isBezier: false } as IOdysseyControllerFrameGeneric;
        if (vals.length >= 9) {
          fr.isBezier = true;
          fr.a = new Vector3(vals[0], vals[1], vals[2]);
          fr.b = new Vector3(vals[3], vals[4], vals[5]);
          fr.c = new Vector3(vals[6], vals[7], vals[8]);
        }
        frames.push(fr);
      } else {
        frames.push({ time, value: vals[0] ?? 0 } as IOdysseyControllerFrameGeneric);
      }
    } else if (defaultCols === 3) {
      frames.push({
        time,
        x: vals[0] ?? 0,
        y: vals[1] ?? 0,
        z: vals[2] ?? 0,
      } as IOdysseyControllerFrameGeneric);
    } else {
      frames.push({ time, value: vals[0] ?? 0 } as IOdysseyControllerFrameGeneric);
    }
  }

  const gen: IOdysseyControllerGeneric = {
    type,
    nodeType,
    frameCount: frames.length,
    timeKeyIndex: 0,
    dataValueIndex: 0,
    columnCount,
    data: frames,
  };
  return OdysseyControllerFactory.From(gen);
}

function parseAnimationNode(
  model: OdysseyModel,
  anim: OdysseyModelAnimation,
  s: MDLAsciiTokenStream,
  parentAnim: OdysseyModelAnimationNode | undefined,
): OdysseyModelAnimationNode {
  s.expectWord("node");
  // Some tools give a clip's nodes the kind they have in the model. Only an animated mesh's holds more than keys.
  const animated = s.take().text.toLowerCase() === "animmesh";
  const nodeName = cleanName(s.take().text);
  const an = new OdysseyModelAnimationNode(anim);
  an.name = nodeName;
  an.parent = parentAnim as OdysseyModelAnimationNode;
  const geo = model.nodes.get(nodeName);

  const readField = (w: string): boolean => {
    if (w === "node") {
      const child = parseAnimationNode(model, anim, s, an);
      an.children.push(child);
      return true;
    }
    if (w !== "parent" && !w.endsWith("key") && !w.includes("bezier")) return false;
    const { line } = s.take();
    if (w === "parent") {
      (an as OdysseyModelAnimationNode & { _animParentName?: string })._animParentName = cleanName(s.take().text);
    } else {
      const c = parseKeyedList(s, geo, geo?.nodeType ?? OdysseyModelNodeType.Header, w, line);
      if (c && (c as { type?: number }).type !== undefined) {
        an.controllers.set((c as { type: OdysseyModelControllerType }).type, c as any);
      }
    }
    return true;
  };

  if (animated) {
    const mesh = new OdysseyModelNodeAnimMesh(undefined as any);
    mesh.name = nodeName;
    mesh.setType(OdysseyModelNodeType.Header | OdysseyModelNodeType.Mesh | OdysseyModelNodeType.Anim);
    an.setType(mesh.nodeType);
    an.animMesh = mesh;
    parseMeshBody(model, mesh, s, readField, geo instanceof OdysseyModelNodeMesh ? geo : mesh);
  }
  while (!s.eof) {
    const w = s.peek()!.text.toLowerCase();
    if (w === "endnode") {
      s.take();
      break;
    }
    if (!readField(w)) s.take();
  }

  return an;
}

function parseAnimation(model: OdysseyModel, s: MDLAsciiTokenStream): void {
  s.expectWord("newanim");
  const animName = s.take().text;
  const geomName = s.take().text;
  const anim = new OdysseyModelAnimation();
  anim.odysseyModel = model;
  takeName(anim, "name", animName);
  anim.modelName = cleanName(geomName);
  takeName(anim, "animRoot", geomName);
  anim.functionPointer0 = FN_PTR_PC_K1_MODEL;
  anim.functionPointer1 = FN_PTR_PC_K1_MODEL;

  // Listed one after another, each naming its parent, or nested.
  const listed: OdysseyModelAnimationNode[] = [];
  while (!s.eof) {
    const p = s.peek()!;
    const w = p.text.toLowerCase();
    if (w === "doneanim") {
      s.take();
      s.take();
      s.take();
      break;
    }
    if (w === "node") {
      listed.push(parseAnimationNode(model, anim, s, undefined));
      continue;
    }
    s.take();
    if (w === "length") anim.length = s.takeNumber();
    else if (w === "transtime") anim.transition = s.takeNumber();
    else if (w === "animroot") takeName(anim, "animRoot", s.take().text);
    else if (w === "event") {
      const len = s.takeNumber();
      const evName = s.take().text;
      anim.events.push({ length: len, name: evName });
    }
  }

  resolveAnimParents(anim, listed);
  model.animations.push(anim);
}

function flattenAnimNodes(root: OdysseyModelAnimationNode): OdysseyModelAnimationNode[] {
  const out: OdysseyModelAnimationNode[] = [];
  function walk(n: OdysseyModelAnimationNode) {
    out.push(n);
    for (const c of n.children) walk(c);
  }
  walk(root);
  return out;
}

function parseGeometry(model: OdysseyModel, s: MDLAsciiTokenStream): void {
  s.expectWord("beginmodelgeom");
  takeName(model.geometryHeader, "modelName", s.take().text);

  const pending: { node: OdysseyModelNode; kind: string }[] = [];
  /** How far into the name list each name has been matched, for nodes that share one. */
  const matched = new Map<string, number>();

  while (!s.eof) {
    const p = s.peek()!;
    const w = p.text.toLowerCase();
    if (w === "endmodelgeom") {
      s.take();
      s.take();
      break;
    }
    if (w === "bmin") {
      s.take();
      model.modelHeader.boundingMinX = s.takeNumber();
      model.modelHeader.boundingMinY = s.takeNumber();
      model.modelHeader.boundingMinZ = s.takeNumber();
      continue;
    }
    if (w === "bmax") {
      s.take();
      model.modelHeader.boundingMaxX = s.takeNumber();
      model.modelHeader.boundingMaxY = s.takeNumber();
      model.modelHeader.boundingMaxZ = s.takeNumber();
      continue;
    }
    if (w === "radius") {
      s.take();
      model.modelHeader.radius = s.takeNumber();
      continue;
    }
    if (w === "layoutposition") {
      s.take();
      const lx = s.takeNumber();
      const ly = s.takeNumber();
      const lz = s.takeNumber();
      model.asciiLayoutPosition = { x: lx, y: ly, z: lz };
      continue;
    }
    if (w === "node") {
      s.take();
      const kind = s.take().text;
      const nodeName = cleanName(s.take().text);
      const node = instantiateNode(kind, undefined);
      node.name = nodeName;
      node.setType(nodeKindToType(kind));
      const ni = model.names.indexOf(nodeName, matched.get(nodeName) ?? 0);
      if (ni >= 0) matched.set(nodeName, ni + 1);
      node.nameIndex = ni >= 0 ? ni : 0;
      node.padding = 0;
      node.offsetToRoot = 0;
      node.offsetToParent = 0;
      node.childArrayDefinition = { offset: 0, count: 0, count2: 0 };
      node.childOffsets = new Uint32Array(0);
      node.controllerArrayDefinition = { offset: 0, count: 0, count2: 0 };
      node.controllerDataArrayDefinition = { offset: 0, count: 0, count2: 0 };
      let parentName = "null";
      if (["trimesh", "skin", "danglymesh", "animmesh"].includes(kind.toLowerCase())) {
        parseMeshBody(model, node as OdysseyModelNodeMesh, s);
      } else if (kind.toLowerCase() === "emitter") {
        parseEmitterBody(node as OdysseyModelNodeEmitter, s);
        syncEmitterFlagsFromNFlags(node as OdysseyModelNodeEmitter);
      } else if (kind.toLowerCase() === "light") {
        const ln = node as OdysseyModelNodeLight;
        if (!ln.color) ln.color = new Color(1, 1, 1);
        parseLightBody(ln, s);
      } else if (kind.toLowerCase() === "reference") {
        parseReferenceBody(node as OdysseyModelNodeReference, s);
      } else if (kind.toLowerCase() === "dummy") {
        parseDummyBody(node, s);
      } else if (kind.toLowerCase() === "aabb" || kind.toLowerCase() === "lightsaber") {
        parseMeshBody(model, node as OdysseyModelNodeMesh, s);
      } else {
        parseDummyBody(node, s);
      }
      if (s.peek()?.text.toLowerCase() === "endnode") s.take();
      pending.push({ node, kind });
      continue;
    }
    if (w === "name") {
      s.take();
      s.take();
      continue;
    }
    s.take();
  }

  for (const { node } of pending) {
    if (!model.nodes.has(node.name)) model.nodes.set(node.name, node);
  }
  /** The latest node of each name so far: a parent several nodes share the name of is the nearest one above. */
  const above = new Map<string, OdysseyModelNode>();
  for (const { node } of pending) {
    const pn = (node as OdysseyModelNode & { _asciiParent?: string })._asciiParent;
    const parentName = pn ? cleanName(pn) : "null";
    if (parentName === "null" || parentName === "") {
      node.parent = null as any;
    } else {
      const p = above.get(parentName) ?? model.nodes.get(parentName);
      if (p && p !== node) {
        node.setParent(p);
        p.children.push(node);
      }
    }
    above.set(node.name, node);
  }

  let root: OdysseyModelNode | undefined;
  for (const { node } of pending) {
    if (!node.parent) root = node;
  }
  if (!root && pending.length) root = pending[0].node;
  if (!root) {
    throw new MDLAsciiParseError("No root geometry node (no node with parent NULL)", 0);
  }
  model.rootNode = root;
}

/** Join a clip's listed nodes into one tree by the parents they name. */
function resolveAnimParents(anim: OdysseyModelAnimation, listed: OdysseyModelAnimationNode[]): void {
  if (!listed.length) return;
  const byName = new Map<string, OdysseyModelAnimationNode>();
  for (const n of listed.flatMap(flattenAnimNodes)) {
    if (!byName.has(n.name)) byName.set(n.name, n);
  }
  const parentOf = (n: OdysseyModelAnimationNode) => {
    const want = cleanName((n as OdysseyModelAnimationNode & { _animParentName?: string })._animParentName ?? "null");
    const p = want === "null" ? undefined : byName.get(want);
    return p === n ? undefined : p;
  };
  const root = listed.find((n) => !parentOf(n)) ?? listed[0];
  for (const n of listed) {
    if (n === root) continue;
    // One whose parent the clip doesn't list goes under the root.
    const p = parentOf(n) ?? root;
    n.parent = p;
    p.children.push(n);
  }
  anim.rootNode = root;
  anim.nodes = flattenAnimNodes(root);
}

/** Whether a model file is text and not compiled. */
export function isTextModel(mdl: Uint8Array): boolean {
  const head = new TextDecoder("utf-8").decode(mdl.subarray(0, 512));
  return /\b(beginmodelgeom|newmodel|# MODEL ASCII)\b/i.test(head);
}

/**
 * Parse Aurora MDL ASCII into an {@link OdysseyModel} (no binary MDL/MDX bytes required when geometry is embedded).
 */
export function parseOdysseyModelAscii(source: string): OdysseyModel {
  const tokens = tokenizeMdlAscii(source);
  const writtenNames = collectGeometryNames(tokens);
  const names = writtenNames.map(cleanName);
  const model = createAsciiShell();
  model.names = names;
  model.writtenNames = writtenNames;
  model.asciiMovesUvs = tokens.some((t) => t.text.toLowerCase() === "animtverts");
  model.namesArrayDefinition = { offset: 0, count: names.length, count2: 0 };

  const s = new MDLAsciiTokenStream(tokens);

  while (!s.eof && s.peek()!.text.toLowerCase() !== "newmodel") {
    s.pos++;
  }
  if (s.eof) {
    throw new MDLAsciiParseError("newmodel not found", 0);
  }

  while (!s.eof && s.peek()!.text.toLowerCase() !== "beginmodelgeom") {
    const w = s.take().text.toLowerCase();
    if (w === "newmodel") {
      takeName(model.geometryHeader, "modelName", s.take().text);
    } else if (w === "setsupermodel") {
      cleanName(s.take().text);
      takeName(model.modelHeader, "superModelName", s.take().text, resourceName);
    } else if (w === "classification") {
      model.modelHeader.classification = asciiClassificationToEnum(s.take().text);
    } else if (w === "classification_unk1") {
      model.modelHeader.subClassification = s.takeInt();
    } else if (w === "ignorefog") {
      model.modelHeader.fogged = s.takeNumber() === 0;
    } else if (w === "setanimationscale") {
      model.modelHeader.scale = s.takeNumber();
    } else if (w === "compress_quaternions") {
      model.asciiCompressQuaternions = s.takeNumber();
    } else if (w === "headlink") {
      model.asciiHeadLink = s.takeNumber();
    } else if (w === "functionpointer0") {
      model.geometryHeader.functionPointer0 = Math.floor(s.takeNumber()) >>> 0;
      applyEngineFromFunctionPointer0(model);
    } else if (w === "functionpointer1") {
      model.geometryHeader.functionPointer1 = Math.floor(s.takeNumber()) >>> 0;
    }
  }

  if (!s.eof && s.peek()!.text.toLowerCase() === "beginmodelgeom") {
    parseGeometry(model, s);
  }

  while (!s.eof) {
    const w = s.peek()!.text.toLowerCase();
    if (w === "newanim") {
      parseAnimation(model, s);
      continue;
    }
    if (w === "donemodel") {
      s.take();
      if (!s.eof) s.take();
      break;
    }
    s.pos++;
  }

  if (model.rootNode) {
    bindSkinBones(model.rootNode);
    // A model that links to a head has its animations start at the neck.
    const neck = model.asciiHeadLink ? model.nodes.get("neck_g") : undefined;
    if (neck) model.animationRoot = neck;
  }
  model.geometryHeader.nodeCount = model.names.length;
  for (const animation of model.animations) animation.nodeCount = model.geometryHeader.nodeCount;
  return model;
}
