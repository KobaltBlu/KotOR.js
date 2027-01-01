import { OdysseyModelEngine } from "@core/enums/odyssey/OdysseyModelEngine";
import { OdysseyModelMDXFlag } from "@core/enums/odyssey/OdysseyModelMDXFlag";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import type { OdysseyModelNode } from "@engine/odyssey/OdysseyModelNode";
import { OdysseyModelNodeMesh } from "@engine/odyssey/OdysseyModelNodeMesh";
import { OdysseyModelNodeSaber } from "@engine/odyssey/OdysseyModelNodeSaber";
import { OdysseyModelNodeSkin } from "@engine/odyssey/OdysseyModelNodeSkin";
import { clipMeshes } from "@engine/odyssey/binary/clipMeshes";
import { faceAdjacency, meshBounds, vertexNormals } from "@engine/odyssey/binary/deriveMeshGeometry";
import { Color, Vector3 } from "@math";
import {
  MDL_FN_PTR_K1_PC,
  MDL_FN_PTR_K2_PC,
  MDL_GEOMETRY_TYPE_ANIMATION,
  MDL_GEOMETRY_TYPE_MODEL,
} from "@engine/odyssey/binary/OdysseyModelBinaryLayout";

/** The pair of values each kind of header starts with in the shipped PC models. */
interface HeaderWords {
  model: [number, number];
  animation: [number, number];
  mesh: [number, number];
  skin: [number, number];
  dangly: [number, number];
}

const PC_HEADER_WORDS: Partial<Record<OdysseyModelEngine, HeaderWords>> = {
  [OdysseyModelEngine.K1]: {
    model: [MDL_FN_PTR_K1_PC, 4216096],
    animation: [4273392, 4451552],
    mesh: [4216656, 4216672],
    skin: [4216592, 4216608],
    dangly: [4216640, 4216624],
  },
  [OdysseyModelEngine.K2]: {
    model: [MDL_FN_PTR_K2_PC, 4216320],
    animation: [4284816, 4522928],
    mesh: [4216880, 4216896],
    skin: [4216816, 4216832],
    dangly: [4216864, 4216848],
  },
};

/**
 * Fill in what a binary MDL/MDX needs but a model built another way (from
 * ASCII, or by hand) may lack: the header words of the model, its
 * animations and meshes; and for each such mesh its bounds, centre,
 * radius, area, face adjacency, vertex normals, its vertex layout in the
 * MDX and how it is drawn. Fields a binary file already supplied are left as they are.
 */
export function prepareModelForBinary(model: OdysseyModel, game?: OdysseyModelEngine): void {
  const gh = model.geometryHeader;
  // A model not read from a binary file is written for the game asked for,
  // taking that game's header words in place of any it was given.
  const fromBinary = model.rootNode?.nodePosition !== undefined;
  const retarget = !fromBinary && game !== undefined && PC_HEADER_WORDS[game] !== undefined;
  if(retarget){
    model.engine = game;
    gh.functionPointer0 = 0;
    gh.functionPointer1 = 0;
    for(const animation of model.animations ?? []) animation.functionPointer0 = 0;
  }
  const engine = model.engine ?? OdysseyModelEngine.K1;
  const words = PC_HEADER_WORDS[engine];

  if(words){
    if(!gh.functionPointer0) gh.functionPointer0 = words.model[0];
    if(!gh.functionPointer1 || gh.functionPointer1 === gh.functionPointer0) gh.functionPointer1 = words.model[1];
    for(const animation of model.animations ?? []){
      // Animations take their own pair; one copied from the model's is replaced.
      if(!animation.functionPointer0 || animation.functionPointer0 === gh.functionPointer0){
        animation.functionPointer0 = words.animation[0];
        animation.functionPointer1 = words.animation[1];
      }
    }
  }
  if(!gh.geometryType) gh.geometryType = MDL_GEOMETRY_TYPE_MODEL;
  for(const animation of model.animations ?? []){
    if(!animation.geometryType) animation.geometryType = MDL_GEOMETRY_TYPE_ANIMATION;
  }

  const visit = (node: OdysseyModelNode) => {
    if(node instanceof OdysseyModelNodeMesh){
      const type = node.nodeType ?? node.type;
      if(words && (!node.functionPointer0 || (retarget && node.nodePosition === undefined))){
        const pair = type & OdysseyModelNodeType.Skin ? words.skin
          : type & OdysseyModelNodeType.Dangly ? words.dangly
          : words.mesh;
        node.functionPointer0 = pair[0];
        node.functionPointer1 = pair[1];
      }
      // A mesh that wasn't read from a binary file: work out what the
      // original tools would have stored for it.
      if(node.nodePosition === undefined){
        deriveMeshFields(node);
        // A saber keeps its vertices in the MDL and has no MDX row.
        if(!node.MDXDataSize && !(node instanceof OdysseyModelNodeSaber)) layOutMdxRow(node);
      }
      setDrawFields(node);
    }
    node.children?.forEach(visit);
  };
  if(model.rootNode) visit(model.rootNode);
  for(const animation of model.animations ?? []) clipMeshes(animation).forEach(visit);
}

/** An array offset or count the games take as "none". */
const NONE = -1;
/** How the games' own meshes with faces are drawn: a list of separate triangles. */
const TRIANGLE_LIST = 3;

/**
 * What the games draw a mesh by. They take anything but "none" in the second
 * index list as a list to load, and draw nothing safely without the kind of
 * list the first one is, so a mesh without these can crash them. Files
 * written before these were filled in are put right too.
 */
function setDrawFields(mesh: OdysseyModelNodeMesh): void {
  if(!(mesh.faceCount | 0)) return;
  // The second list is never written, so there is never one to point to.
  if(((mesh.InvertedCountArrayDefDuplicate?.count ?? 0) | 0) !== NONE){
    mesh.InvertedCountArrayDefDuplicate = { offset: NONE, count: NONE, count2: 0 };
  }
  // A saber made by the games holds leftovers here, and is drawn another way.
  const kept = mesh.saberBytes ?? [];
  const madeByGames = mesh.nodePosition !== undefined && (mesh instanceof OdysseyModelNodeSaber || kept.some((byte) => byte !== 0));
  if(madeByGames) return;
  mesh.saberBytes = [TRIANGLE_LIST, 0, 0, 0, 0, 0, 0, 0];
  // Only as many sets of texture coordinates as this says are used.
  const F = OdysseyModelMDXFlag;
  // A saber's are in the MDL, so nothing flags them.
  mesh.textureCount = mesh instanceof OdysseyModelNodeSaber ? 1 : [F.UV1, F.UV2, F.UV3, F.UV4].filter((flag) => mesh.MDXDataBitmap & flag).length;
}

/**
 * A mesh's MDX row: position, normal, color, the UV sets and tangent
 * spaces it has, then a skin's bone weights and indices, in that order.
 */
function layOutMdxRow(mesh: OdysseyModelNodeMesh): void {
  const F = OdysseyModelMDXFlag;
  const count = mesh.verticesCount || (mesh.vertices?.length ?? 0) / 3;
  const has = (values: ArrayLike<number> | undefined, width: number) => !!values && values.length >= count * width && count > 0;

  // Whatever the mesh holds goes in the row, along with anything already
  // flagged. Vertex colors don't: the game never puts them in a row of its own.
  let flags = (mesh.MDXDataBitmap | 0) & ~F.COLOR;
  if(has(mesh.vertices, 3)) flags |= F.VERTEX;
  if(has(mesh.normals, 3)) flags |= F.NORMAL;
  [F.UV1, F.UV2, F.UV3, F.UV4].forEach((flag, i) => { if(has(mesh.tvectors?.[i], 2)) flags |= flag; });
  mesh.MDXDataBitmap = flags;

  let stride = 0;
  const take = (flag: number, size: number): number => {
    if(!(flags & flag)) return -1;
    const at = stride;
    stride += size;
    return at;
  };
  mesh.MDXVertexOffset = take(F.VERTEX, 12);
  mesh.MDXVertexNormalsOffset = take(F.NORMAL, 12);
  mesh.MDXVertexColorsOffset = -1;
  mesh.MDXUVOffset1 = take(F.UV1, 8);
  mesh.MDXUVOffset2 = take(F.UV2, 8);
  mesh.MDXUVOffset3 = take(F.UV3, 8);
  mesh.MDXUVOffset4 = take(F.UV4, 8);
  mesh.offsetToMdxTangent1 = take(F.TANGENT1, 36);
  mesh.offsetToMdxTangent2 = take(F.TANGENT2, 36);
  mesh.offsetToMdxTangent3 = take(F.TANGENT3, 36);
  mesh.offsetToMdxTangent4 = take(F.TANGENT4, 36);
  if(mesh instanceof OdysseyModelNodeSkin){
    mesh.MDXBoneWeightOffset = stride;
    mesh.MDXBoneIndexOffset = stride + 16;
    stride += 32;
  }
  mesh.MDXDataSize = stride;
  if(!mesh.verticesCount) mesh.verticesCount = count;
}

/** Bounds, centre, radius, area, face adjacency and normals, from the vertices and faces. */
function deriveMeshFields(mesh: OdysseyModelNodeMesh): void {
  if(!mesh.vertices?.length || !(mesh.faceCount | 0)) return;
  const bounds = meshBounds(mesh);
  mesh.boundingBox = { min: new Vector3(...bounds.min), max: new Vector3(...bounds.max) };
  mesh.average = new Vector3(...bounds.average);
  mesh.radius = bounds.radius;
  mesh._totalArea = bounds.totalArea;
  if(!mesh.faceAdjacent || mesh.faceAdjacent.every((f) => f === -1)) mesh.faceAdjacent = faceAdjacency(mesh);
  if(!mesh.normals || mesh.normals.length < mesh.vertices.length) mesh.normals = vertexNormals(mesh);
  if(!mesh.diffuse) mesh.diffuse = new Color(1, 1, 1);
  if(!mesh.ambient) mesh.ambient = new Color(1, 1, 1);
}
