import { Box3, Color, type Intersection, Matrix4, Ray, Raycaster, Triangle, Vector3, isBox3, isVector3 } from "@math";
import { WalkmeshEdge } from "@engine/odyssey/WalkmeshEdge";
import { BinaryReader } from "@core/binary/BinaryReader";
import { OdysseyWalkMeshType } from "@core/enums/odyssey/OdysseyWalkMeshType";
import { IOdysseyModelAABBNode } from "@engine/interface/odyssey/IOdysseyModelAABBNode";
import { TwoDAManager } from "@core/managers/TwoDAManager";
import type { GameObject } from "@engine/module/game-object/GameObject";
import type { AreaRoom } from "@engine/module/area/AreaRoom";
import { OdysseyFace3 } from "@engine/render/odyssey/OdysseyFace3";
import { SurfaceMaterial } from "@engine/movement/SurfaceMaterial";
import { TileColor } from "@engine/movement/TileColor";
import { BinaryWriter } from "@core/binary/BinaryWriter";
import { IPerimeter } from "@core/interface/odyssey";
import { OdysseyModelUtility } from "@engine/odyssey/OdysseyModelUtility";
import { clearWalkCheckMaterialMaskCache } from "@engine/pathfinding/walkCheckMaterialMask";
import { noteWalkmeshGeometryChanged } from "@engine/pathfinding/WalkFaceGrid";

const _identityMatrix4 = new Matrix4();
const _raycastInverseMatrix = new Matrix4();
/** The matrix _raycastInverseMatrix is the inverse of. */
const _raycastInverseOf = new Float64Array(16).fill(NaN);
const _raycastLocalRay = new Ray();
const _raycastLocalHit = new Vector3();
const _raycastWorldHit = new Vector3();
const _sectorBoxScratch = new Box3();

/** Conservative sector size (meters) for walkmesh box-query LRU caches. */
const WOK_SECTOR_SIZE = 1.0;
const WOK_SECTOR_CACHE_LIMIT = 32;
/** Max edges packed into one BVH leaf (reduces tree depth vs 1-per-leaf). */
const EDGE_BVH_LEAF_SIZE = 4;
/** Module-scope iterative BVH traversal stack (avoids per-query alloc). */
const _edgeBvhStack = new Int32Array(64);
/** Scratch ints for sector snap (minIx,minIy,minIz,maxIx,maxIy,maxIz). */
const _sectorCoords = new Int32Array(6);

type WOKSectorCacheEntry<T> = {
  /** Packed numeric sector key (see snapBoxToSector). */
  sectorKey: number;
  /** Exact sector cell ints for collision-safe Map lookup. */
  minIx: number;
  minIy: number;
  minIz: number;
  maxIx: number;
  maxIy: number;
  maxIz: number;
  sectorBox: Box3;
  items: T[];
};

/**
 * OdysseyWalkMesh class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file OdysseyWalkMesh.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class OdysseyWalkMesh {
  // static SURFACEMATERIALS: SurfaceMaterial =;
  static TILECOLORS: TileColor[] = [];
  name: string;
  gameObject: GameObject | AreaRoom;
  header: any = { };
  /**
   * relative_use_positions[0] —
   * loaded by LoadMeshBinary into relative_use_position_1.
   * Used by GetNearestActionPoint.
   */
  relativeUsePosition1: Vector3 = new Vector3();
  /** relative_use_positions[1] → relative_use_position_2. */
  relativeUsePosition2: Vector3 = new Vector3();
  /**
   * absolute_use_positions[0/1].
   * Present in the 136-byte header; LoadMeshBinary does not copy these into
   * the collision mesh (only the relative pair is used at runtime).
   */
  absoluteUsePosition1: Vector3 = new Vector3();
  absoluteUsePosition2: Vector3 = new Vector3();
  walkableFaces: OdysseyFace3[] = [];
  walkableFacesWithEdge: OdysseyFace3[] = [];
  grassFaces: OdysseyFace3[] = [];
  rootNode: any;
  box: Box3;
  mat4: Matrix4;
  faces: OdysseyFace3[] = [];
  vertices: Vector3[] = [];
  _vertices: Vector3[] = [];
  walkTypes: number[] = [];
  normals: Vector3[] = [];
  _normals: Vector3[] = [];
  facePlaneCoefficients: number[] = [];
  aabbNodes: IOdysseyModelAABBNode[] = [];
  walkableFacesEdgesAdjacencyMatrix: number[][] = [];
  edges: Map<number, WalkmeshEdge>;
  /**
   * Flat edge BVH (not the WOK on-disk face AABB).
   * Bounds: 6 floats/node (minXYZ,maxXYZ). Child: left index, or -(itemStart+1) for leaf.
   * Right sibling is always left+1. Count: leaf item count (0 for internals).
   */
  edgeBvhBounds: Float32Array = new Float32Array(0);
  edgeBvhChild: Int32Array = new Int32Array(0);
  edgeBvhCount: Uint8Array = new Uint8Array(0);
  edgeBvhItems: WalkmeshEdge[] = [];
  /** Root node index; -1 when empty. */
  edgeBvhRoot = -1;
  perimeters: IPerimeter[] = [];
  edgeLines: any[] = [];
  wokReader: BinaryReader;
  walkableFacesEdgesAdjacencyMatrixDiff: number[][];
  matrixWorld: Matrix4;
  aabbRoot: IOdysseyModelAABBNode;
  uuid: string = crypto.randomUUID();
  /** Bounded LRU of sector-snapped face AABB queries. */
  private _faceSectorCache = new Map<number, WOKSectorCacheEntry<OdysseyFace3>>();
  /** Bounded LRU of sector-snapped edge AABB queries. */
  private _edgeSectorCache = new Map<number, WOKSectorCacheEntry<WalkmeshEdge>>();

  /** True when a flat edge BVH has been built. */
  get hasEdgeBvh(): boolean {
    return this.edgeBvhRoot >= 0;
  }

  /** Bumped whenever vertex positions change (area walk-face grids check it). */
  geometryVersion = 0;

  /**
   * Bumped whenever anything a debug/editor view draws changes (positions,
   * faces, surface colors). Render-side views compare it to rebuild lazily.
   */
  renderRevision = 0;

  /** Called from dispose() so render-side views can release their resources. */
  static readonly disposeListeners = new Set<(wok: OdysseyWalkMesh) => void>();

  /** Invalidate sector caches after geometry/transform changes. */
  invalidateSpatialCaches(): void {
    this._faceSectorCache.clear();
    this._edgeSectorCache.clear();
    this.geometryVersion++;
    this.renderRevision++;
    noteWalkmeshGeometryChanged();
  }

  /**
   * Snap `box` to 1m sector cells. Writes snapped AABB into `out` and integer
   * cell coords into `_sectorCoords`. Returns a packed numeric key (hash of the
   * six ints); callers must also match stored ints to rule out collisions.
   */
  private static snapBoxToSector(box: Box3, out: Box3): number {
    const s = WOK_SECTOR_SIZE;
    let minIx = Math.floor(box.min.x / s);
    let minIy = Math.floor(box.min.y / s);
    let minIz = Math.floor(box.min.z / s);
    let maxIx = Math.ceil(box.max.x / s);
    let maxIy = Math.ceil(box.max.y / s);
    let maxIz = Math.ceil(box.max.z / s);
    // Degenerate / zero-volume guard — always at least one sector cell.
    if(maxIx <= minIx) maxIx = minIx + 1;
    if(maxIy <= minIy) maxIy = minIy + 1;
    if(maxIz <= minIz) maxIz = minIz + 1;
    _sectorCoords[0] = minIx;
    _sectorCoords[1] = minIy;
    _sectorCoords[2] = minIz;
    _sectorCoords[3] = maxIx;
    _sectorCoords[4] = maxIy;
    _sectorCoords[5] = maxIz;
    out.min.set(minIx * s, minIy * s, minIz * s);
    out.max.set(maxIx * s, maxIy * s, maxIz * s);
    // 53-bit-safe mix of the six ints (collisions resolved via stored coords).
    let h = (minIx * 73856093) ^ (minIy * 19349663) ^ (minIz * 83492791);
    h = (h ^ (maxIx * 50331653) ^ (maxIy * 12582917) ^ (maxIz * 8508397)) | 0;
    return h;
  }

  private static sectorCoordsMatch(entry: WOKSectorCacheEntry<unknown>): boolean {
    return (
      entry.minIx === _sectorCoords[0] &&
      entry.minIy === _sectorCoords[1] &&
      entry.minIz === _sectorCoords[2] &&
      entry.maxIx === _sectorCoords[3] &&
      entry.maxIy === _sectorCoords[4] &&
      entry.maxIz === _sectorCoords[5]
    );
  }

  /** The entry each sector cache holds last, which needs no moving to stay there. */
  private _newestFaceSector: unknown;
  private _newestEdgeSector: unknown;

  private noteNewestSector(cache: unknown, entry: unknown): void {
    if(cache === this._faceSectorCache) this._newestFaceSector = entry;
    else this._newestEdgeSector = entry;
  }

  private touchSectorEntry<T>(
    cache: Map<number, WOKSectorCacheEntry<T>>,
    key: number,
    entry: WOKSectorCacheEntry<T>
  ): void {
    // Map insertion order = LRU: delete+re-set moves to newest.
    if(entry === this._newestFaceSector || entry === this._newestEdgeSector) return;
    cache.delete(key);
    cache.set(key, entry);
    this.noteNewestSector(cache, entry);
  }

  private putSectorEntry<T>(
    cache: Map<number, WOKSectorCacheEntry<T>>,
    entry: WOKSectorCacheEntry<T>
  ): void {
    cache.set(entry.sectorKey, entry);
    this.noteNewestSector(cache, entry);
    while(cache.size > WOK_SECTOR_CACHE_LIMIT){
      const oldest = cache.keys().next().value;
      if(oldest === undefined) break;
      cache.delete(oldest);
    }
  }

  constructor( wokReader?: BinaryReader ){

    this.header = {
      walkMeshType: OdysseyWalkMeshType.NONE
    };

    this.rootNode = null;
    this.box = new Box3();
    this.mat4 = new Matrix4();
    this.edges = new Map<number, WalkmeshEdge>();

    this.wokReader = wokReader;
    this.readBinary();
    this.wokReader = undefined;

    //Build Face Colors
    for (let i = 0, len = this.faces.length; i < len; i++){
      let face = this.faces[i];
      face.materialIndex = this.walkTypes[i];
      face.walkIndex = face.materialIndex;
      face.color = OdysseyWalkMesh.colorForMaterialIndex(this.walkTypes[i]);
      face.surfacemat = OdysseyModelUtility.SURFACEMATERIALS[face.walkIndex];
      face.triangle = new Triangle(
        this.vertices[face.a],
        this.vertices[face.b],
        this.vertices[face.c],
      );

      if(face.surfacemat == undefined){
        throw new Error(`Face ${i} uses surface material ${face.walkIndex}, which surfacemat.2da doesn't have.`);
      }

      face.blocksLineOfSight = face.surfacemat.lineOfSight;
      face.walkCheck = face.surfacemat.walkCheck;
      face.walk = face.surfacemat.walk;

      //Is this face walkable
      if(face.surfacemat.walk){
        let walkIdx = this.walkableFaces.push(face) - 1;
        face.adjacent = this.walkableFacesEdgesAdjacencyMatrix[walkIdx];
        face.adjacentDiff = this.walkableFacesEdgesAdjacencyMatrixDiff[walkIdx];
        face.adjacentWalkableFaces.a = this.faces[(face.adjacent || [] )[0]];
        face.adjacentWalkableFaces.b = this.faces[(face.adjacent || [] )[1]];
        face.adjacentWalkableFaces.c = this.faces[(face.adjacent || [] )[2]];

        if(face.adjacentWalkableFaces.a instanceof WalkmeshEdge ||
           face.adjacentWalkableFaces.b instanceof WalkmeshEdge ||
           face.adjacentWalkableFaces.c instanceof WalkmeshEdge){
          this.walkableFacesWithEdge.push(face);
        }
      }

      let edge1 = (i * 3) + 0;
      let edge2 = (i * 3) + 1;
      let edge3 = (i * 3) + 2;

      if(!face.adjacentWalkableFaces.a && this.edges.has(edge1)){
        face.adjacentWalkableFaces.a = this.edges.get(edge1);
        if(face.adjacentWalkableFaces.a instanceof WalkmeshEdge){
          face.adjacentWalkableFaces.a.index = edge1;
          face.adjacentWalkableFaces.a.face = face;
          face.adjacentWalkableFaces.a.side = 0;
          face.adjacentWalkableFaces.a.update();
        }
      }

      if(!face.adjacentWalkableFaces.b && this.edges.has(edge2)){
        face.adjacentWalkableFaces.b = this.edges.get(edge2);
        if(face.adjacentWalkableFaces.b instanceof WalkmeshEdge){
          face.adjacentWalkableFaces.b.index = edge2;
          face.adjacentWalkableFaces.b.face = face;
          face.adjacentWalkableFaces.b.side = 1;
          face.adjacentWalkableFaces.b.update();
        }
      }

      if(!face.adjacentWalkableFaces.c && this.edges.has(edge3)){
        face.adjacentWalkableFaces.c = this.edges.get(edge3);
        if(face.adjacentWalkableFaces.c instanceof WalkmeshEdge){
          face.adjacentWalkableFaces.c.index = edge3;
          face.adjacentWalkableFaces.c.face = face;
          face.adjacentWalkableFaces.c.side = 2;
          face.adjacentWalkableFaces.c.update();
        }
      }

      //Is this face grassy
      if(face.surfacemat.grass){
        this.grassFaces.push(face);
      }

      //Get centroid of the face
      face.centroid = new Vector3( 0, 0, 0 );
      if ( face instanceof OdysseyFace3 ) {
        face.centroid.add( this.vertices[ face.a ] );
        face.centroid.add( this.vertices[ face.b ] );
        face.centroid.add( this.vertices[ face.c ] );
        face.centroid.divideScalar( 3 );
      }

      const perimeter = this.detectFacePerimiterLines(face);
    }

    this.matrixWorld = new Matrix4();
    this.box = new Box3(new Vector3, new Vector3);
    this.computeLocalBox();

    for(let i = 0; i < this.aabbNodes.length; i++){
      let node = this.aabbNodes[i];
      node.face = this.faces[node.faceIdx];
      node.leftNode = this.aabbNodes[node.leftNodeOffset];
      node.rightNode = this.aabbNodes[node.rightNodeOffset];

      if(node.face == undefined){
        node.type = 'node';
      }else{
        node.type = 'leaf';
      }

    }

    this.aabbRoot = this.aabbNodes[0];
    this.buildEdgeAABBTree();

  }

  /**
   * Local-space bounds of the face vertices (the space faces and AABB nodes
   * live in). World placement comes from matrixWorld.
   */
  computeLocalBox(): Box3 {
    this.box.makeEmpty();
    for(let i = 0, len = this.faces.length; i < len; i++){
      const face = this.faces[i];
      const va = this.vertices[face.a], vb = this.vertices[face.b], vc = this.vertices[face.c];
      if(va) this.box.expandByPoint(va);
      if(vb) this.box.expandByPoint(vb);
      if(vc) this.box.expandByPoint(vc);
    }
    if(this.box.isEmpty()){
      this.box.min.set(0, 0, 0);
      this.box.max.set(0, 0, 0);
    }
    return this.box;
  }

  updateMatrix(){
    //updateMatrix
    this.edges.forEach( (edge) => {
      edge.update();
    });

    //transform vertex positions
    for(let i = 0, len = this.vertices.length; i < len; i++){
      this.vertices[i].copy(this._vertices[i]);
      this.vertices[i].applyMatrix4(this.mat4);
    }
    const normalMatrix = this.mat4.clone().setPosition(0, 0, 0);
    for(let i = 0, len = this.normals.length; i < len; i++){
      this.normals[i].copy(this._normals[i]);
      this.normals[i].applyMatrix4(normalMatrix);
    }
    for (let i = 0, len = this.faces.length; i < len; i++){
      const face = this.faces[i];
      //Get centroid of the face
      face.centroid.set(0, 0, 0);
      if ( face instanceof OdysseyFace3 ) {
        face.centroid.add( this.vertices[ face.a ] );
        face.centroid.add( this.vertices[ face.b ] );
        face.centroid.add( this.vertices[ face.c ] );
        face.centroid.divideScalar( 3 );
      }
    }

    //updateMatrix
    this.edges.forEach( (edge) => {
      edge.update();
    });
    this.buildEdgeAABBTree();
    this.invalidateSpatialCaches();
  }

  readBinary(){
    if(this.wokReader instanceof BinaryReader){
      this.header = this.readHeader();
      this.relativeUsePosition1.copy(this.header.relativeUsePosition1 || this.relativeUsePosition1);
      this.relativeUsePosition2.copy(this.header.relativeUsePosition2 || this.relativeUsePosition2);
      this.absoluteUsePosition1.copy(this.header.absoluteUsePosition1 || this.absoluteUsePosition1);
      this.absoluteUsePosition2.copy(this.header.absoluteUsePosition2 || this.absoluteUsePosition2);
      //READ Verticies
      this.wokReader.seek(this.header.offsetToVertices);
      for (let i = 0; i < this.header.verticesCount; i++){
        this._vertices[i] = new Vector3(this.wokReader.readSingle(), this.wokReader.readSingle(), this.wokReader.readSingle());
        this.vertices[i] = this._vertices[i].clone();
      }

      //READ Faces
      this.wokReader.seek(this.header.offsetToFaces);
      for (let i = 0; i < this.header.facesCount; i++){
        this.faces[i] = new OdysseyFace3(this.wokReader.readInt32(), this.wokReader.readInt32(), this.wokReader.readInt32());
        this.faces[i].adjacentWalkableFaces = {
          a: undefined,
          b: undefined,
          c: undefined
        }
        this.faces[i].walkmesh = this;
      }

      //READ Walk Types
      this.wokReader.seek(this.header.offsetToWalkTypes);
      for (let i = 0; i < this.header.facesCount; i++)
        this.walkTypes[i] = this.wokReader.readInt32();

      //READ Normals
      this.wokReader.seek(this.header.offsetToNormalizedInvertedNormals);
      for (let i = 0; i < this.header.facesCount; i++){
        this.faces[i].normal = this.normals[i] = new Vector3(this.wokReader.readSingle(), this.wokReader.readSingle(), this.wokReader.readSingle());
        this._normals[i] = this.normals[i].clone();
      }

      //READ Face Plane Coefficients
      this.wokReader.seek(this.header.offsetToFacePlanesCoefficien);
      for (let i = 0; i < this.header.facesCount; i++)
        this.faces[i].coeff = this.facePlaneCoefficients[i] = this.wokReader.readSingle();

      this.wokReader.seek(this.header.offsetToAABBs);
      for (let i = 0; i < this.header.aabbCount; i++)
        this.aabbNodes[i] = this.readAABB();


      this.wokReader.seek(this.header.offsetToWalkableFacesEdgesAdjacencyMatrix);
      this.walkableFacesEdgesAdjacencyMatrix = [];
      this.walkableFacesEdgesAdjacencyMatrixDiff = [];
      for (let i = 0; i < this.header.walkableFacesEdgesAdjacencyMatrixCount; i++){
        //Every array of 3 Int32's references the 3 walkable faces adjacent to it.
        //If the value is -1 then the adjacent face on that side is not walkable, and has a corresponding edge in the edge array.
        //If it is greater or equal to zero then it is an index into the this.faces array, after it is divided by 3 and floored.

        let adj1 = this.wokReader.readInt32();
        let adj2 = this.wokReader.readInt32();
        let adj3 = this.wokReader.readInt32();

        let adj = [-1, -1, -1];
        let diff = [-1, -1, -1];

        if(adj1 >= 0){
          adj[0] = Math.floor(adj1/3);
          diff[0] = (adj1 - adj[0]);
        }

        if(adj2 >= 0){
          adj[1] = Math.floor(adj2/3);
          diff[1] = (adj1 - adj[1]);
        }

        if(adj3 >= 0){
          adj[2] = Math.floor(adj3/3);
          diff[2] = (adj1 - adj[2]);
        }

        this.walkableFacesEdgesAdjacencyMatrix.push(adj);
        this.walkableFacesEdgesAdjacencyMatrixDiff.push(diff);
      }

      this.wokReader.seek(this.header.offsetToEdges);
      for (let i = 0; i < this.header.edgesCount; i++){
        const index = this.wokReader.readInt32();
        const edge = new WalkmeshEdge(this.wokReader.readInt32());
        this.edges.set(index, edge);
        edge.setWalkmesh(this);
      }

      this.wokReader.seek(this.header.offsetToPerimeters);
      for (let i = 0; i < this.header.perimetersCount; i++){
        this.perimeters.push({
          edge: this.wokReader.readInt32()
        });
      }

    }
  }

  detectFacePerimiterLines( face: OdysseyFace3 ){
    if(this.header.walkMeshType != OdysseyWalkMeshType.NONE){
      return;
    }

    let aEdge = true;
    let bEdge = true;
    let cEdge = true;

    for(let i = 0; i < this.faces.length; i++){
      const adjFace = this.faces[i];
      if(adjFace == face)
        continue;

      for(let j = 0; j < 3; j++){
        if(j == 0 && aEdge){
          if( (face.a == adjFace.a && face.b == adjFace.b) || (face.a == adjFace.b && face.b == adjFace.a) ||
            (face.a == adjFace.b && face.b == adjFace.c) || (face.a == adjFace.c && face.b == adjFace.b) ||
            (face.a == adjFace.c && face.b == adjFace.a) || (face.a == adjFace.a && face.b == adjFace.c)){
            aEdge = false;
          }
        }else if(j == 1 && bEdge){
          if( (face.b == adjFace.a && face.c == adjFace.b) || (face.b == adjFace.b && face.c == adjFace.a) ||
            (face.b == adjFace.b && face.c == adjFace.c) || (face.b == adjFace.c && face.c == adjFace.b) ||
            (face.b == adjFace.c && face.c == adjFace.a) || (face.b == adjFace.a && face.c == adjFace.c)){
            bEdge = false;
          }
        }else if(j == 2 && cEdge){
          if( (face.c == adjFace.a && face.a == adjFace.b) || (face.c == adjFace.b && face.a == adjFace.a) ||
            (face.c == adjFace.b && face.a == adjFace.c) || (face.c == adjFace.c && face.a == adjFace.b) ||
            (face.c == adjFace.c && face.a == adjFace.a) || (face.c == adjFace.a && face.a == adjFace.c)){
            cEdge = false;
          }
        }
      }

    }

    return {
      a: aEdge ? this.generateFaceWalkmeshEdge(face, 0) : undefined,
      b: bEdge ? this.generateFaceWalkmeshEdge(face, 1) : undefined,
      c: cEdge ? this.generateFaceWalkmeshEdge(face, 2) : undefined,
    };
  }

  generateFaceWalkmeshEdge(face: OdysseyFace3, index: number = 0){
    if(!face){
      return;
    }
    const edge = new WalkmeshEdge(-1);
    edge.setWalkmesh(this);
    edge.setSide(index);
    edge.setFace(face);
    edge.update();
    edge.exportable = false;
    const f_idx = this.faces.indexOf(face);
    this.edges.set((f_idx * 3) + index, edge);
    return edge;
  }

  dispose(){
    for(const listener of OdysseyWalkMesh.disposeListeners){
      listener(this);
    }
  }

  readAABB(){
    let aabb: IOdysseyModelAABBNode = {
      type: '',
      box: new Box3(
        new Vector3(this.wokReader.readSingle(), this.wokReader.readSingle(), this.wokReader.readSingle()),
        new Vector3(this.wokReader.readSingle(), this.wokReader.readSingle(), this.wokReader.readSingle())
      ),
      faceIdx: this.wokReader.readInt32(),
      face: undefined,
      unknownFixedAt4: this.wokReader.readInt32(),
      mostSignificantPlane: this.wokReader.readInt32(),
      leftNodeOffset: this.wokReader.readInt32(),
      rightNodeOffset: this.wokReader.readInt32()
    };
    aabb._box = aabb.box.clone();
    return aabb;
  }

  readHeader(){
    // walkmesh header (size 0x88 = 136) —
    // written by SaveBinaryMesh, read by LoadMeshBinary.
    return {
      fileType: this.wokReader.readChars(4),
      version: this.wokReader.readChars(4),
      // name: world_coords (LocalToWorld treats non-zero as already-world)
      walkMeshType: this.wokReader.readUInt32(),
      relativeUsePosition1: new Vector3(this.wokReader.readSingle(), this.wokReader.readSingle(), this.wokReader.readSingle()),
      relativeUsePosition2: new Vector3(this.wokReader.readSingle(), this.wokReader.readSingle(), this.wokReader.readSingle()),
      absoluteUsePosition1: new Vector3(this.wokReader.readSingle(), this.wokReader.readSingle(), this.wokReader.readSingle()),
      absoluteUsePosition2: new Vector3(this.wokReader.readSingle(), this.wokReader.readSingle(), this.wokReader.readSingle()),
      position: new Vector3(this.wokReader.readSingle(), this.wokReader.readSingle(), this.wokReader.readSingle()),
      verticesCount: this.wokReader.readUInt32(),
      offsetToVertices: this.wokReader.readUInt32(),
      facesCount: this.wokReader.readUInt32(),
      offsetToFaces: this.wokReader.readUInt32(),
      offsetToWalkTypes: this.wokReader.readUInt32(),
      offsetToNormalizedInvertedNormals: this.wokReader.readUInt32(),
      offsetToFacePlanesCoefficien: this.wokReader.readUInt32(),
      aabbCount: this.wokReader.readUInt32(),
      offsetToAABBs: this.wokReader.readUInt32(),
      unknownEntry: this.wokReader.readUInt32(),
      walkableFacesEdgesAdjacencyMatrixCount: this.wokReader.readUInt32(),
      offsetToWalkableFacesEdgesAdjacencyMatrix: this.wokReader.readUInt32(),
      edgesCount: this.wokReader.readUInt32(),
      offsetToEdges: this.wokReader.readUInt32(),
      perimetersCount: this.wokReader.readUInt32(),
      offsetToPerimeters: this.wokReader.readUInt32()
    }

  }

  sign(p1: any, p2: any, p3: any){
    return (p1.x - p3.x) * (p2.y - p3.y) - (p2.x - p3.x) * (p1.y - p3.y);
  }

  pointInFace2d(pt: any, face: any){
    let v1 = this.vertices[face.a];
    let v2 = this.vertices[face.b];
    let v3 = this.vertices[face.c];

    let d1 = this.sign(pt, v1, v2);
    let d2 = this.sign(pt, v2, v3);
    let d3 = this.sign(pt, v3, v1);

    let has_neg = (d1 < 0) || (d2 < 0) || (d3 < 0);
    let has_pos = (d1 > 0) || (d2 > 0) || (d3 > 0);

    return !(has_neg && has_pos);
  }

  isPointWalkable(point: Vector3){
    for(let i = 0, len = this.walkableFaces.length; i < len; i++){
      if(this.walkableFaces[i].pointInFace2d(point)){
        return true;
      }
    }
    return false;
  }

  getNearestWalkablePoint(point: Vector3){
    let nearest = Infinity;
    let nearest_point = point.clone();
    let distance = 0;
    const target = new Vector3();
    for(let i = 0, len = this.walkableFaces.length; i < len; i++){
      this.walkableFaces[i].triangle.closestPointToPoint(point, target)
      distance = point.distanceTo(target);
      if(distance >= nearest)
        continue;

      nearest_point.copy(target);//this.walkableFaces[i].centroid;
      nearest = distance;
    }
    return nearest_point;
  }

  /**
   * World-space relative use/action point —
   * LocalToWorld of relative_use_position_1/2.
   * Returns undefined when the local vector is zero (GetNearestActionPoint fallback).
   *
   * Baked area PWK/DWK use non-identity mat4; parented/spawned placeables (bodybags)
   * keep identity mat4 and transform via matrixWorld (container world pose).
   */
  getRelativeUsePositionWorld(index: 1 | 2 = 1, out?: Vector3): Vector3 | undefined {
    const local = index === 2 ? this.relativeUsePosition2 : this.relativeUsePosition1;
    if(local.x === 0 && local.y === 0 && local.z === 0){
      return undefined;
    }
    const result = out || new Vector3();
    result.copy(local);
    if(this.mat4 && !this.mat4.equals(_identityMatrix4)){
      result.applyMatrix4(this.mat4);
    }else if(this.matrixWorld){
      result.applyMatrix4(this.matrixWorld);
    }
    return result;
  }

  #tmpTriangle = new Triangle();
  #tmpVec3z = new Vector3();

  isPointInsideTriangle2d(point: Vector3, triangle: Triangle): boolean {
    this.#tmpVec3z.set(point.x, point.y, 0);
    this.#tmpTriangle.a.set(triangle.a.x, triangle.a.y, 0);
    this.#tmpTriangle.b.set(triangle.b.x, triangle.b.y, 0);
    this.#tmpTriangle.c.set(triangle.c.x, triangle.c.y, 0);

    return this.#tmpTriangle.containsPoint(this.#tmpVec3z);
  }

  //BSP Tree?
  //https://www.gamasutra.com/view/feature/131508/bsp_collision_detection_as_used_in_.php?print=1

  containsPointOrBox( box: Box3, pointOrBox: Box3 | Vector3 ){
    if(pointOrBox){
      if(isBox3(pointOrBox)){
        return box.intersectsBox(pointOrBox) || box.containsBox(pointOrBox);
      }else if(isVector3(pointOrBox)){
        return box.containsPoint(pointOrBox);
      }
    }
    return false;
  }

  private faceOverlapsBox(face: OdysseyFace3 | undefined, box: Box3): boolean {
    if(!face) return false;
    let faceBox = face.aabb;
    if(!faceBox){
      const a = this.vertices[face.a];
      const b = this.vertices[face.b];
      const c = this.vertices[face.c];
      if(!a || !b || !c) return false;
      faceBox = new Box3().makeEmpty();
      faceBox.expandByPoint(a);
      faceBox.expandByPoint(b);
      faceBox.expandByPoint(c);
      face.aabb = faceBox;
    }
    return faceBox.intersectsBox(box);
  }

  private collectAABBFaces(
    box: Box3,
    node: IOdysseyModelAABBNode | undefined,
    out: OdysseyFace3[]
  ): OdysseyFace3[] {
    if(!node || !node.box.intersectsBox(box)) return out;
    if(node.faceIdx > -1){
      const face = this.faces[node.faceIdx];
      if(face && this.faceOverlapsBox(face, box)){
        out.push(face);
      }
      return out;
    }
    this.collectAABBFaces(box, node.leftNode, out);
    this.collectAABBFaces(box, node.rightNode, out);
    return out;
  }

  private edgeOverlapsBox(edge: WalkmeshEdge | undefined, box: Box3): boolean {
    if(!edge?.line) return false;
    return edge.box.intersectsBox(box);
  }

  private edgeOverlapsBounds(
    edge: WalkmeshEdge,
    minX: number, minY: number, minZ: number,
    maxX: number, maxY: number, maxZ: number
  ): boolean {
    const b = edge.box;
    return (
      b.min.x <= maxX && b.max.x >= minX &&
      b.min.y <= maxY && b.max.y >= minY &&
      b.min.z <= maxZ && b.max.z >= minZ
    );
  }

  /**
   * Iterative flat-BVH query. Writes overlapping edges into `out` (does not clear).
   */
  private collectEdgesInBox(
    minX: number, minY: number, minZ: number,
    maxX: number, maxY: number, maxZ: number,
    out: WalkmeshEdge[]
  ): void {
    const root = this.edgeBvhRoot;
    if(root < 0) return;
    const bounds = this.edgeBvhBounds;
    const child = this.edgeBvhChild;
    const count = this.edgeBvhCount;
    const items = this.edgeBvhItems;
    const stack = _edgeBvhStack;
    let sp = 0;
    stack[sp++] = root;

    while(sp > 0){
      const ni = stack[--sp];
      const bo = ni * 6;
      if(
        bounds[bo] > maxX || bounds[bo + 3] < minX ||
        bounds[bo + 1] > maxY || bounds[bo + 4] < minY ||
        bounds[bo + 2] > maxZ || bounds[bo + 5] < minZ
      ){
        continue;
      }
      const c = child[ni];
      if(c < 0){
        // Leaf: c = -(itemStart + 1)
        const start = -c - 1;
        const n = count[ni];
        for(let i = 0; i < n; i++){
          const edge = items[start + i];
          if(edge && this.edgeOverlapsBounds(edge, minX, minY, minZ, maxX, maxY, maxZ)){
            out.push(edge);
          }
        }
      }else{
        // Internal: right sibling is left+1
        if(sp + 2 > stack.length){
          // Extremely deep tree — skip rather than overflow.
          continue;
        }
        stack[sp++] = c;
        stack[sp++] = c + 1;
      }
    }
  }

  getFacesInBox(box: Box3, out: OdysseyFace3[] = []): OdysseyFace3[] {
    out.length = 0;
    if(!this.faces?.length) return out;

    const sectorKey = OdysseyWalkMesh.snapBoxToSector(box, _sectorBoxScratch);
    let entry = this._faceSectorCache.get(sectorKey);
    if(entry && !OdysseyWalkMesh.sectorCoordsMatch(entry)){
      entry = undefined;
    }
    if(!entry){
      const sectorItems: OdysseyFace3[] = [];
      if(this.aabbRoot){
        this.collectAABBFaces(_sectorBoxScratch, this.aabbRoot, sectorItems);
      }else{
        for(let i = 0, len = this.faces.length; i < len; i++){
          if(this.faceOverlapsBox(this.faces[i], _sectorBoxScratch)){
            sectorItems.push(this.faces[i]);
          }
        }
      }
      entry = {
        sectorKey,
        minIx: _sectorCoords[0],
        minIy: _sectorCoords[1],
        minIz: _sectorCoords[2],
        maxIx: _sectorCoords[3],
        maxIy: _sectorCoords[4],
        maxIz: _sectorCoords[5],
        sectorBox: _sectorBoxScratch.clone(),
        items: sectorItems,
      };
      this.putSectorEntry(this._faceSectorCache, entry);
    }else{
      this.touchSectorEntry(this._faceSectorCache, sectorKey, entry);
    }

    // Exact filter — sector is a conservative superset.
    for(let i = 0, len = entry.items.length; i < len; i++){
      const face = entry.items[i];
      if(this.faceOverlapsBox(face, box)){
        out.push(face);
      }
    }
    return out;
  }

  getEdgesInBox(box: Box3, out: WalkmeshEdge[] = []): WalkmeshEdge[] {
    out.length = 0;
    if(!this.edges?.size) return out;

    const sectorKey = OdysseyWalkMesh.snapBoxToSector(box, _sectorBoxScratch);
    let entry = this._edgeSectorCache.get(sectorKey);
    if(entry && !OdysseyWalkMesh.sectorCoordsMatch(entry)){
      entry = undefined;
    }
    if(!entry){
      const sectorItems: WalkmeshEdge[] = [];
      if(this.edgeBvhRoot >= 0){
        this.collectEdgesInBox(
          _sectorBoxScratch.min.x, _sectorBoxScratch.min.y, _sectorBoxScratch.min.z,
          _sectorBoxScratch.max.x, _sectorBoxScratch.max.y, _sectorBoxScratch.max.z,
          sectorItems
        );
      }else{
        for(const edge of this.edges.values()){
          if(this.edgeOverlapsBox(edge, _sectorBoxScratch)){
            sectorItems.push(edge);
          }
        }
      }
      entry = {
        sectorKey,
        minIx: _sectorCoords[0],
        minIy: _sectorCoords[1],
        minIz: _sectorCoords[2],
        maxIx: _sectorCoords[3],
        maxIy: _sectorCoords[4],
        maxIz: _sectorCoords[5],
        sectorBox: _sectorBoxScratch.clone(),
        items: sectorItems,
      };
      this.putSectorEntry(this._edgeSectorCache, entry);
    }else{
      this.touchSectorEntry(this._edgeSectorCache, sectorKey, entry);
    }

    for(let i = 0, len = entry.items.length; i < len; i++){
      const edge = entry.items[i];
      if(this.edgeOverlapsBox(edge, box)){
        out.push(edge);
      }
    }
    return out;
  }

  getAABBCollisionFaces(box = new Box3, node?: IOdysseyModelAABBNode, collisions: any[] = []){

    if(this.header.walkMeshType == OdysseyWalkMeshType.AABB){

      if(!this.aabbRoot){
        return this.faces;
      }

      if(node == undefined){
        node = this.aabbRoot;
        if(node){
          if(this.containsPointOrBox(node.box, box)){
            if(node.leftNode != undefined){
              this.getAABBCollisionFaces(box, node.leftNode, collisions)
            }

            if(node.rightNode != undefined){
              this.getAABBCollisionFaces(box, node.rightNode, collisions)
            }
          }

          if(node.faceIdx > -1)
            collisions.push(this.faces[node.faceIdx]);
        }

      }else{

        if(this.containsPointOrBox(node.box, box)){
          if(node.leftNode != undefined){
            this.getAABBCollisionFaces(box, node.leftNode, collisions)
          }

          if(node.rightNode != undefined){
            this.getAABBCollisionFaces(box, node.rightNode, collisions)
          }
        }

        if(node.faceIdx > -1)
          collisions.push(this.faces[node.faceIdx]);

      }

      return collisions;

    }else{
      if(this.containsPointOrBox(node.box, box)){
        return this.faces;
      }else{
        return [];
      }
    }

  }

  /**
   * Raycast against this walkmesh in world space.
   * - `faces` given (other than this walkmesh's own `faces`): test only those faces.
   * - otherwise: walk the face AABB tree when there is one, else test all faces.
   *   Passing `this.faces` is the same as passing nothing: every face, by the tree.
   * - `filter`: only faces it accepts can be hit.
   * Hits are sorted nearest first; `object` is this walkmesh.
   */
  raycast(raycaster: Raycaster, faces: OdysseyFace3[] = [], filter?: (face: OdysseyFace3) => boolean): Intersection<OdysseyWalkMesh>[] {
    if(faces?.length && faces !== this.faces){
      return this.raycastFaces(raycaster, faces, filter);
    }
    if(!this.faces?.length){
      return [];
    }
    if(!this.aabbRoot){
      return this.raycastFaces(raycaster, this.faces, filter);
    }

    const matrixWorld = this.beginLocalRaycast(raycaster);
    const intersects: Intersection<OdysseyWalkMesh>[] = [];
    this.raycastAABBNode(this.aabbRoot, raycaster, matrixWorld, intersects, 0, filter);
    intersects.sort((x, y) => x.distance - y.distance);
    return intersects;
  }

  raycastFaces(raycaster: Raycaster, faces: OdysseyFace3[] = [], filter?: (face: OdysseyFace3) => boolean): Intersection<OdysseyWalkMesh>[] {
    if(!faces?.length) return [];

    const matrixWorld = this.beginLocalRaycast(raycaster);
    const intersects: Intersection<OdysseyWalkMesh>[] = [];
    for(let i = 0, len = faces.length; i < len; i++){
      const face = faces[i];
      if(!face || (filter && !filter(face))) continue;
      this.raycastFace(face, -1, raycaster, matrixWorld, intersects);
    }

    intersects.sort((x, y) => x.distance - y.distance);
    return intersects;
  }

  /** The distance of raycast's nearest hit alone (Infinity for none). */
  nearestHitDistance(raycaster: Raycaster, faces: OdysseyFace3[]): number {
    if(!faces?.length || faces === this.faces) return this.raycast(raycaster, faces)[0]?.distance ?? Infinity;
    const matrixWorld = this.beginLocalRaycast(raycaster);
    const near = raycaster.near ?? 0, far = raycaster.far ?? Infinity;
    let nearest = Infinity;
    for(let i = 0, len = faces.length; i < len; i++){
      const face = faces[i];
      if(!face) continue;
      const distance = this.faceHitDistance(face, raycaster, matrixWorld);
      if(distance < nearest && distance >= near && distance <= far) nearest = distance;
    }
    return nearest;
  }

  /** How far along the ray a face is hit, before near and far (-1 for a miss); leaves the point in _raycastWorldHit. */
  private faceHitDistance(face: OdysseyFace3, raycaster: Raycaster, matrixWorld: Matrix4): number {
    const a = this.vertices[face.a];
    const b = this.vertices[face.b];
    const c = this.vertices[face.c];
    if(!a || !b || !c) return -1;

    const hit = _raycastLocalRay.intersectTriangle(a, b, c, false, _raycastLocalHit);
    if(!hit) return -1;

    _raycastWorldHit.copy(hit).applyMatrix4(matrixWorld);
    return raycaster.ray.origin.distanceTo(_raycastWorldHit);
  }

  /** Puts the ray in walkmesh-local space; returns the local-to-world matrix. */
  private beginLocalRaycast(raycaster: Raycaster): Matrix4 {
    const matrixWorld = this.matrixWorld || _identityMatrix4;
    // Rays come in runs against one walkmesh, and most rooms' matrices are the same.
    const from = matrixWorld.elements;
    let same = 0;
    while(same < 16 && from[same] === _raycastInverseOf[same]) same++;
    if(same < 16){
      for(let i = 0; i < 16; i++) _raycastInverseOf[i] = from[i];
      _raycastInverseMatrix.copy(matrixWorld).invert();
    }
    _raycastLocalRay.copy(raycaster.ray).applyMatrix4(_raycastInverseMatrix);
    return matrixWorld;
  }

  private raycastAABBNode(
    node: IOdysseyModelAABBNode | undefined,
    raycaster: Raycaster,
    matrixWorld: Matrix4,
    out: Intersection<OdysseyWalkMesh>[],
    depth: number,
    filter?: (face: OdysseyFace3) => boolean,
  ): void {
    if(!node || depth > 64) return;
    if(!_raycastLocalRay.intersectsBox(node.box)) return;
    if(node.faceIdx > -1){
      const face = this.faces[node.faceIdx];
      if(face && (!filter || filter(face))) this.raycastFace(face, node.faceIdx, raycaster, matrixWorld, out);
      return;
    }
    this.raycastAABBNode(node.leftNode, raycaster, matrixWorld, out, depth + 1, filter);
    this.raycastAABBNode(node.rightNode, raycaster, matrixWorld, out, depth + 1, filter);
  }

  private raycastFace(
    face: OdysseyFace3,
    faceIndex: number,
    raycaster: Raycaster,
    matrixWorld: Matrix4,
    out: Intersection<OdysseyWalkMesh>[],
  ): void {
    const distance = this.faceHitDistance(face, raycaster, matrixWorld);
    if(distance < 0) return;
    const near = raycaster.near ?? 0;
    const far = raycaster.far ?? Infinity;
    if(distance < near || distance > far) return;

    const intersection = {
      distance,
      point: _raycastWorldHit.clone(),
      object: this,
      face,
      faceIndex: faceIndex >= 0 ? faceIndex : this.faces.indexOf(face),
    } as Intersection<OdysseyWalkMesh>;
    (intersection as any).walkIndex = face.walkIndex;
    out.push(intersection);
  }

  static Init(){
    OdysseyWalkMesh.TILECOLORS = [];
    const tilecolor2DA = TwoDAManager.datatables.get('tilecolor');
    if(tilecolor2DA){
      for(let i = 0; i < tilecolor2DA.RowCount; i++){
        let tileColor = tilecolor2DA.rows[i];
        OdysseyWalkMesh.TILECOLORS.push(
          TileColor.From2DA(tileColor)
        );
      }
    }

    const surfacemat2DA = TwoDAManager.datatables.get('surfacemat');
    if(surfacemat2DA){
      OdysseyModelUtility.SURFACEMATERIALS = [];
      for(let i = 0, len = surfacemat2DA.RowCount; i < len; i++){
        OdysseyModelUtility.SURFACEMATERIALS[i] = SurfaceMaterial.From2DA(surfacemat2DA.rows[i]);
      }
      clearWalkCheckMaterialMaskCache();
    }
  }

  /**
   * Display color for a walk/surface material index (tilecolor.2da), matching WOK mesh coloring.
   * Safe before {@link Init} or if TILECOLORS is empty (neutral gray).
   */
  static colorForMaterialIndex(materialIndex: number): Color {
    const idx = materialIndex | 0;
    const tc = OdysseyWalkMesh.TILECOLORS[idx] || OdysseyWalkMesh.TILECOLORS[0];
    return tc?.color?.clone() ?? new Color(0.5, 0.5, 0.5);
  }

  getAdjacentFaces(faceIndex: number = 0): { a: OdysseyFace3, b: OdysseyFace3, c: OdysseyFace3 } {
    const face = this.faces[1];
    const vertIndexes = [face.a, face.b, face.c];
    const adjacent = this.faces.filter( (f) => {
      if(face != f){
        const _a = vertIndexes.indexOf(f.a) >= 0;
        const _b = vertIndexes.indexOf(f.b) >= 0;
        const _c = vertIndexes.indexOf(f.c) >= 0;

        const _sideA = (_a && _b);
        const _sideB = (_b && _c);
        const _sideC = (_c && _a);

        return _sideA || _sideB || _sideC;
      } return false;
    });
    return {
      a: adjacent.find( (f) => {
        const _a = vertIndexes.indexOf(f.a) >= 0;
        const _b = vertIndexes.indexOf(f.b) >= 0;

        const _sideA = (_a && _b);
        return _sideA;
      }),
      b: adjacent.find( (f) => {
        const _b = vertIndexes.indexOf(f.b) >= 0;
        const _c = vertIndexes.indexOf(f.c) >= 0;

        const _sideB = (_b && _c);
        return _sideB;
      }),
      c: adjacent.find( (f) => {
        const _c = vertIndexes.indexOf(f.c) >= 0;
        const _a = vertIndexes.indexOf(f.a) >= 0;

        const _sideC = (_c && _a);
        return _sideC;
      }),
    };
  }

  getAdjacentFaceByIndex(faceIndex: number = 0, side: 0 | 1 | 2 = 0): OdysseyFace3 {
    const adjacent = this.getAdjacentFaces(faceIndex);
    switch(side){
      case 0:
        return adjacent.a;
      case 1:
        return adjacent.b;
      case 2:
        return adjacent.c;
    }
  }

  /**
   * Set a face's walk index; render-side views pick up the color change via renderRevision.
   * Does not rebuild adjacency; call rebuild before export if needed.
   */
  setFaceWalkIndex(faceIndex: number, walkIndex: number): void {
    if (faceIndex < 0 || faceIndex >= this.faces.length) return;
    const face = this.faces[faceIndex];
    this.walkTypes[faceIndex] = walkIndex;
    face.materialIndex = walkIndex;
    face.walkIndex = walkIndex;
    face.color = OdysseyWalkMesh.colorForMaterialIndex(walkIndex);
    face.surfacemat = OdysseyModelUtility.SURFACEMATERIALS[walkIndex];
    if (face.surfacemat) {
      face.blocksLineOfSight = face.surfacemat.lineOfSight;
      face.walkCheck = face.surfacemat.walkCheck;
      face.walk = face.surfacemat.walk;
    }
    this.renderRevision++;
    noteWalkmeshGeometryChanged();
  }

  /**
   * Fully rebuild all derived walkmesh data from vertices, faces, and walkTypes.
   * Call after structural edits (delete face/vertex, extrude, etc.).
   */
  /**
   * Move the whole walkmesh by (dx, dy, dz): vertices, face planes and
   * centroids, the face tree, edges and bounds, without rebuilding links
   * (moving changes no topology). Room walkmeshes are in area space, so a
   * room moved in a layout moves its walkmesh this way.
   */
  translate(dx: number, dy: number, dz: number): void {
    if(!dx && !dy && !dz) return;
    const moved = new Set<Vector3>();
    const move = (v: Vector3 | undefined) => {
      if(!v || moved.has(v)) return;
      moved.add(v);
      v.x += dx; v.y += dy; v.z += dz;
    };
    for(const v of this.vertices) move(v);
    for(const v of this._vertices ?? []) move(v);
    for(let i = 0; i < this.faces.length; i++){
      const face = this.faces[i];
      const triangle = face.triangle as unknown as { a?: Vector3; b?: Vector3; c?: Vector3 } | undefined;
      move(triangle?.a); move(triangle?.b); move(triangle?.c);
      move(face.centroid);
      const shift = face.normal ? face.normal.x * dx + face.normal.y * dy + face.normal.z * dz : 0;
      face.coeff -= shift;
      if(typeof this.facePlaneCoefficients[i] === 'number') this.facePlaneCoefficients[i] -= shift;
    }
    const offset = new Vector3(dx, dy, dz);
    for(const node of this.aabbNodes){
      node.box?.translate(offset);
      if(node._box && node._box !== node.box) node._box.translate(offset);
    }
    for(const edge of this.edges.values()) edge.update();
    this.computeLocalBox();
    this.buildEdgeAABBTree();
    this.invalidateSpatialCaches();
  }

  /**
   * Turn the walkmesh a number of quarter turns counter-clockwise (seen from
   * above) about the vertical line through (cx, cy). Quarter turns keep every
   * coordinate exact; the face tree is rebuilt, as its split axes swap.
   */
  turnAboutZ(quarterTurns: number, cx: number, cy: number): void {
    const turns = ((Math.round(quarterTurns) % 4) + 4) % 4;
    if(!turns) return;
    const cos = [1, 0, -1, 0][turns], sin = [0, 1, 0, -1][turns];
    const turned = new Set<Vector3>();
    const turnPoint = (v: Vector3 | undefined) => {
      if(!v || turned.has(v)) return;
      turned.add(v);
      const x = v.x - cx, y = v.y - cy;
      v.x = cx + cos * x - sin * y;
      v.y = cy + sin * x + cos * y;
    };
    const turnDirection = (v: Vector3 | undefined) => {
      if(!v || turned.has(v)) return;
      turned.add(v);
      const x = v.x, y = v.y;
      v.x = cos * x - sin * y;
      v.y = sin * x + cos * y;
    };
    for(const v of this.vertices) turnPoint(v);
    for(const v of this._vertices ?? []) turnPoint(v);
    for(const n of this.normals ?? []) turnDirection(n);
    for(const n of this._normals ?? []) turnDirection(n);
    for(let i = 0; i < this.faces.length; i++){
      const face = this.faces[i];
      const triangle = face.triangle as unknown as { a?: Vector3; b?: Vector3; c?: Vector3 } | undefined;
      turnPoint(triangle?.a); turnPoint(triangle?.b); turnPoint(triangle?.c);
      turnPoint(face.centroid);
      turnDirection(face.normal);
      const corner = this.vertices[face.a];
      if(face.normal && corner){
        face.coeff = -(face.normal.x * corner.x + face.normal.y * corner.y + face.normal.z * corner.z);
        if(typeof this.facePlaneCoefficients[i] === 'number') this.facePlaneCoefficients[i] = face.coeff;
      }
    }
    if(this.aabbNodes.length) this.buildAABBTree();
    for(const edge of this.edges.values()) edge.update();
    this.computeLocalBox();
    this.buildEdgeAABBTree();
    this.invalidateSpatialCaches();
  }

  /**
   * Keep walkable faces ahead of the rest, as the game expects: the adjacency
   * table is read by face index for the first faces only, so a face made
   * walkable later in the list would read another face's neighbours. Faces
   * keep their order within each group; edges move with their faces.
   */
  private orderWalkableFacesFirst(): void {
    const walkable = (i: number) => !!OdysseyModelUtility.SURFACEMATERIALS[this.walkTypes[i]]?.walk;
    let sorted = true;
    let seenUnwalkable = false;
    for (let i = 0; i < this.faces.length; i++) {
      if (!walkable(i)) seenUnwalkable = true;
      else if (seenUnwalkable) { sorted = false; break; }
    }
    if (sorted) return;
    const order: number[] = [];
    for (let i = 0; i < this.faces.length; i++) if (walkable(i)) order.push(i);
    for (let i = 0; i < this.faces.length; i++) if (!walkable(i)) order.push(i);
    const newIndex = new Array<number>(order.length);
    order.forEach((oldIdx, newIdx) => { newIndex[oldIdx] = newIdx; });
    this.faces = order.map((i) => this.faces[i]);
    this.walkTypes = order.map((i) => this.walkTypes[i]);
    const edges = [...this.edges];
    this.edges.clear();
    for (const [index, edge] of edges) {
      const moved = newIndex[Math.floor(index / 3)];
      if (moved === undefined) continue;
      const to = moved * 3 + (index % 3);
      edge.index = to;
      this.edges.set(to, edge);
    }
    this.renderRevision++;
  }

  rebuild(): void {
    // Ensure walkTypes is in sync with faces
    while (this.walkTypes.length < this.faces.length) {
      this.walkTypes.push(this.walkTypes[this.walkTypes.length - 1] ?? 0);
    }
    this.walkTypes.length = this.faces.length;

    this.orderWalkableFacesFirst();

    // Update face properties from walkTypes
    for (let i = 0; i < this.faces.length; i++) {
      const face = this.faces[i];
      const walkIndex = this.walkTypes[i];
      face.materialIndex = walkIndex;
      face.walkIndex = walkIndex;
      face.color = OdysseyWalkMesh.colorForMaterialIndex(walkIndex);
      face.surfacemat = OdysseyModelUtility.SURFACEMATERIALS[walkIndex];
      if (face.surfacemat) {
        face.blocksLineOfSight = face.surfacemat.lineOfSight;
        face.walkCheck = face.surfacemat.walkCheck;
        face.walk = face.surfacemat.walk;
      }
    }

    // Compute normals and plane coefficients
    this.normals.length = 0;
    this.facePlaneCoefficients.length = 0;
    for (let i = 0; i < this.faces.length; i++) {
      const face = this.faces[i];
      const v1 = this.vertices[face.a];
      const v2 = this.vertices[face.b];
      const v3 = this.vertices[face.c];
      const cb = v3.clone().sub(v2);
      const ab = v1.clone().sub(v2);
      cb.cross(ab);
      face.normal.copy(cb).normalize();
      face.coeff = -((v1.x * face.normal.x) + (v1.y * face.normal.y) + (v1.z * face.normal.z));
      this.normals.push(face.normal.clone());
      this.facePlaneCoefficients.push(face.coeff);
    }
    this._normals = this.normals.map((n) => n.clone());
    this._vertices = this.vertices.map((v) => v.clone());

    // Update face triangles and centroids
    for (let i = 0; i < this.faces.length; i++) {
      const face = this.faces[i];
      face.triangle = new Triangle(
        this.vertices[face.a],
        this.vertices[face.b],
        this.vertices[face.c],
      );
      face.centroid ??= new Vector3(0, 0, 0);
      face.centroid.set(0, 0, 0).add(this.vertices[face.a]).add(this.vertices[face.b]).add(this.vertices[face.c]).divideScalar(3);
      face.adjacentWalkableFaces ??= { a: undefined, b: undefined, c: undefined };
      face.adjacentWalkableFaces.a = undefined;
      face.adjacentWalkableFaces.b = undefined;
      face.adjacentWalkableFaces.c = undefined;
    }

    // Build walkable faces list
    this.walkableFaces = this.faces.filter((f) => f.surfacemat?.walk);
    this.walkableFacesWithEdge = [];
    this.grassFaces = this.faces.filter((f) => f.surfacemat?.grass);

    // Preserve edge transitions before clearing (keyed by vertex indices so they survive face reindexing)
    const getEdgeVertices = (f: OdysseyFace3, side: 0 | 1 | 2): [number, number] => {
      if (side === 0) return [f.a, f.b];
      if (side === 1) return [f.b, f.c];
      return [f.c, f.a];
    };
    const edgeKey = (v1: number, v2: number) => `${Math.min(v1, v2)}_${Math.max(v1, v2)}`;
    const transitionByEdge = new Map<string, number>();
    for (const [index, edge] of this.edges) {
      const faceIdx = Math.floor(index / 3);
      const side = index % 3;
      const face = this.faces[faceIdx];
      if (face) {
        const [v1, v2] = getEdgeVertices(face, side as 0 | 1 | 2);
        transitionByEdge.set(edgeKey(v1, v2), edge.transition);
      }
    }

    // Clear and rebuild adjacency matrix and edges
    this.walkableFacesEdgesAdjacencyMatrix = [];
    this.walkableFacesEdgesAdjacencyMatrixDiff = [];
    this.edges.clear();

    // Every face edge by its two vertices, in face order, so the face across
    // an edge is a lookup rather than a scan of every face.
    const faceIndexOf = new Map<OdysseyFace3, number>();
    const facesByEdge = new Map<string, { faceIdx: number; edgeIndex: number }[]>();
    for (let f = 0; f < this.faces.length; f++) {
      const other = this.faces[f];
      faceIndexOf.set(other, f);
      for (let side = 0; side < 3; side++) {
        const [a, b] = getEdgeVertices(other, side as 0 | 1 | 2);
        const key = edgeKey(a, b);
        let list = facesByEdge.get(key);
        if (!list) facesByEdge.set(key, list = []);
        list.push({ faceIdx: f, edgeIndex: side });
      }
    }
    const findShared = (v1: number, v2: number, excludeFaceIdx: number) =>
      facesByEdge.get(edgeKey(v1, v2))?.find((entry) => entry.faceIdx !== excludeFaceIdx) ?? null;

    for (let i = 0; i < this.walkableFaces.length; i++) {
      const face = this.walkableFaces[i];
      const faceIdx = faceIndexOf.get(face) ?? this.faces.indexOf(face);
      const adj: number[] = [-1, -1, -1];
      const diff: number[] = [-1, -1, -1];

      for (let side = 0; side < 3; side++) {
        const [v1, v2] = getEdgeVertices(face, side as 0 | 1 | 2);
        const shared = findShared(v1, v2, faceIdx);
        if (shared) {
          const adjFace = this.faces[shared.faceIdx];
          if (adjFace.surfacemat?.walk) {
            adj[side] = shared.faceIdx;
            diff[side] = shared.edgeIndex;
          }
        }
        if (adj[side] < 0) {
          const transition = transitionByEdge.get(edgeKey(v1, v2)) ?? -1;
          const edge = new WalkmeshEdge(transition);
          edge.setWalkmesh(this);
          edge.setSide(side);
          edge.setFace(face);
          edge.index = faceIdx * 3 + side;
          edge.update();
          edge.exportable = true;
          const edgeIndex = faceIdx * 3 + side;
          this.edges.set(edgeIndex, edge);
          face.adjacentWalkableFaces[side === 0 ? 'a' : side === 1 ? 'b' : 'c'] = edge;
        }
      }

      this.walkableFacesEdgesAdjacencyMatrix.push(adj);
      this.walkableFacesEdgesAdjacencyMatrixDiff.push(diff);
    }

    // Wire up face.adjacent, face.adjacentDiff, and adjacentWalkableFaces for walkable faces
    for (let i = 0; i < this.walkableFaces.length; i++) {
      const face = this.walkableFaces[i];
      face.adjacent = this.walkableFacesEdgesAdjacencyMatrix[i];
      face.adjacentDiff = this.walkableFacesEdgesAdjacencyMatrixDiff[i];
      face.adjacentWalkableFaces.a = face.adjacent[0] >= 0 ? this.faces[face.adjacent[0]] : face.adjacentWalkableFaces.a;
      face.adjacentWalkableFaces.b = face.adjacent[1] >= 0 ? this.faces[face.adjacent[1]] : face.adjacentWalkableFaces.b;
      face.adjacentWalkableFaces.c = face.adjacent[2] >= 0 ? this.faces[face.adjacent[2]] : face.adjacentWalkableFaces.c;
      if (
        face.adjacentWalkableFaces.a instanceof WalkmeshEdge ||
        face.adjacentWalkableFaces.b instanceof WalkmeshEdge ||
        face.adjacentWalkableFaces.c instanceof WalkmeshEdge
      ) {
        this.walkableFacesWithEdge.push(face);
      }
    }

    // Attach edges to faces that reference them
    for (let i = 0; i < this.faces.length; i++) {
      const face = this.faces[i];
      for (let side = 0; side < 3; side++) {
        const edgeIndex = i * 3 + side;
        const edge = this.edges.get(edgeIndex);
        if (edge && !face.adjacentWalkableFaces[side === 0 ? 'a' : side === 1 ? 'b' : 'c']) {
          face.adjacentWalkableFaces[side === 0 ? 'a' : side === 1 ? 'b' : 'c'] = edge;
          edge.index = edgeIndex;
          edge.face = face;
          edge.side = side;
          edge.update();
        }
      }
    }

    // Rebuild AABB tree
    this.buildAABBTree();
    this.buildEdgeAABBTree();

    this.computeLocalBox();
    this.renderRevision++;
  }

  /**
   * Build AABB tree for spatial queries. Uses top-down median split along longest axis.
   * Aligned with KAurora: unknownFixedAt4=4, mostSignificantPlane=0, ±0.01 box expansion,
   * median split at floor(n/2)-1, walkable faces first.
   */
  private buildAABBTree(): void {
    if (this.faces.length === 0) {
      this.aabbNodes = [];
      this.aabbRoot = undefined;
      return;
    }

    const getFaceBox = (faceIdx: number): Box3 => {
      const face = this.faces[faceIdx];
      const box = new Box3();
      box.setFromPoints([
        this.vertices[face.a].clone(),
        this.vertices[face.b].clone(),
        this.vertices[face.c].clone(),
      ]);
      return box;
    };

    type AABBNodeData = {
      box: Box3;
      faceIdx: number;
      mostSignificantPlane: number;
      left?: AABBNodeData;
      right?: AABBNodeData;
    };

    const buildNode = (faceIndices: number[]): AABBNodeData => {
      const box = new Box3();
      for (const fi of faceIndices) {
        box.union(getFaceBox(fi));
      }
      box.min.subScalar(0.01);
      box.max.addScalar(0.01);

      if (faceIndices.length === 1) {
        return {
          box,
          faceIdx: faceIndices[0],
          mostSignificantPlane: 0,
        };
      }

      const size = box.getSize(new Vector3());
      const axis = size.x >= size.y && size.x >= size.z ? 0 : size.y >= size.z ? 1 : 2;
      const getCentroid = (fi: number) => {
        const f = this.faces[fi];
        const c = this.vertices[f.a].clone().add(this.vertices[f.b]).add(this.vertices[f.c]).divideScalar(3);
        return axis === 0 ? c.x : axis === 1 ? c.y : c.z;
      };
      faceIndices.sort((a, b) => getCentroid(a) - getCentroid(b));
      const mid = Math.max(0, Math.floor(faceIndices.length / 2) - 1);
      const leftIndices = faceIndices.slice(0, mid + 1);
      const rightIndices = faceIndices.slice(mid + 1);

      const leftNode = buildNode(leftIndices);
      const rightNode = buildNode(rightIndices);

      return {
        box,
        faceIdx: -1,
        mostSignificantPlane: 0,
        left: leftNode,
        right: rightNode,
      };
    };

    const faceIndices = this.faces
      .map((_, i) => i)
      .sort((a, b) => {
        const aWalk = this.faces[a].surfacemat?.walk ? 1 : 0;
        const bWalk = this.faces[b].surfacemat?.walk ? 1 : 0;
        return bWalk - aWalk;
      });
    const root = buildNode(faceIndices);

    const countNodes = (n: AABBNodeData): number =>
      1 + (n.left ? countNodes(n.left) : 0) + (n.right ? countNodes(n.right) : 0);

    const flatten = (n: AABBNodeData, offset: number): number => {
      const leftCount = n.left ? countNodes(n.left) : 0;
      const leftOffset = n.left ? offset + 1 : -1;
      const rightOffset = n.right ? offset + 1 + leftCount : -1;

      const node: IOdysseyModelAABBNode = {
        type: n.faceIdx >= 0 ? 'leaf' : 'node',
        box: n.box.clone(),
        faceIdx: n.faceIdx,
        mostSignificantPlane: n.mostSignificantPlane,
        leftNodeOffset: leftOffset,
        rightNodeOffset: rightOffset,
        face: n.faceIdx >= 0 ? this.faces[n.faceIdx] : undefined,
        unknownFixedAt4: 4,
      };
      this.aabbNodes[offset] = node;

      let nextOffset = offset + 1;
      if (n.left) nextOffset = flatten(n.left, nextOffset);
      if (n.right) nextOffset = flatten(n.right, nextOffset);

      return nextOffset;
    };

    this.aabbNodes = new Array(countNodes(root));
    flatten(root, 0);

    for (let i = 0; i < this.aabbNodes.length; i++) {
      const node = this.aabbNodes[i];
      node.leftNode = node.leftNodeOffset >= 0 ? this.aabbNodes[node.leftNodeOffset] : undefined;
      node.rightNode = node.rightNodeOffset >= 0 ? this.aabbNodes[node.rightNodeOffset] : undefined;
    }

    this.aabbRoot = this.aabbNodes[0];
    this.invalidateSpatialCaches();
  }

  /**
   * Build flat AABB tree over walkmesh edges for getEdgesInBox.
   * Top-down median (nth-element) split along longest axis, ±0.01 expansion,
   * up to EDGE_BVH_LEAF_SIZE edges per leaf. Stored as contiguous typed arrays.
   * Internal nodes store left-child index; right sibling is always left+1.
   */
  buildEdgeAABBTree(): void {
    const edgeList: WalkmeshEdge[] = [];
    for(const edge of this.edges.values()){
      if(!edge?.line) continue;
      // Ensure cached box is current (edges may be queried before update).
      if(edge.box.isEmpty()){
        edge.box.expandByPoint(edge.line.start);
        edge.box.expandByPoint(edge.line.end);
      }
      edgeList.push(edge);
    }

    if(!edgeList.length){
      this.edgeBvhBounds = new Float32Array(0);
      this.edgeBvhChild = new Int32Array(0);
      this.edgeBvhCount = new Uint8Array(0);
      this.edgeBvhItems = [];
      this.edgeBvhRoot = -1;
      this.invalidateSpatialCaches();
      return;
    }

    // Worst case: ~2n nodes for n edges with leaf size 1; over-allocate then trim.
    const maxNodes = edgeList.length * 2;
    const bounds = new Float32Array(maxNodes * 6);
    const child = new Int32Array(maxNodes);
    const countArr = new Uint8Array(maxNodes);
    const items: WalkmeshEdge[] = new Array(edgeList.length);
    let nodeCount = 0;
    let itemWrite = 0;
    const expand = 0.01;

    const writeBounds = (ni: number, edges: WalkmeshEdge[], lo: number, hi: number): void => {
      let minX = Infinity, minY = Infinity, minZ = Infinity;
      let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
      for(let i = lo; i < hi; i++){
        const b = edges[i].box;
        if(b.min.x < minX) minX = b.min.x;
        if(b.min.y < minY) minY = b.min.y;
        if(b.min.z < minZ) minZ = b.min.z;
        if(b.max.x > maxX) maxX = b.max.x;
        if(b.max.y > maxY) maxY = b.max.y;
        if(b.max.z > maxZ) maxZ = b.max.z;
      }
      const bo = ni * 6;
      bounds[bo]     = minX - expand;
      bounds[bo + 1] = minY - expand;
      bounds[bo + 2] = minZ - expand;
      bounds[bo + 3] = maxX + expand;
      bounds[bo + 4] = maxY + expand;
      bounds[bo + 5] = maxZ + expand;
    };

    const midAxis = (e: WalkmeshEdge, axis: number): number => {
      const s = e.line.start;
      const t = e.line.end;
      if(axis === 0) return (s.x + t.x) * 0.5;
      if(axis === 1) return (s.y + t.y) * 0.5;
      return (s.z + t.z) * 0.5;
    };

    /** Partition edges[lo..hi) so the k-th (0-based within range) is in place. */
    const nthElement = (edges: WalkmeshEdge[], lo: number, hi: number, k: number, axis: number): void => {
      let left = lo;
      let right = hi - 1;
      const target = lo + k;
      while(left < right){
        const pivot = midAxis(edges[(left + right) >> 1], axis);
        let i = left;
        let j = right;
        while(i <= j){
          while(midAxis(edges[i], axis) < pivot) i++;
          while(midAxis(edges[j], axis) > pivot) j--;
          if(i <= j){
            const tmp = edges[i];
            edges[i] = edges[j];
            edges[j] = tmp;
            i++;
            j--;
          }
        }
        if(target <= j){
          right = j;
        }else if(target >= i){
          left = i;
        }else{
          return;
        }
      }
    };

    /**
     * Fill node `ni`. Descendants of an internal node's children are allocated
     * after the reserved sibling pair so right is always left+1.
     */
    const fillNode = (ni: number, edges: WalkmeshEdge[], lo: number, hi: number): void => {
      writeBounds(ni, edges, lo, hi);
      const n = hi - lo;
      if(n <= EDGE_BVH_LEAF_SIZE){
        const start = itemWrite;
        for(let i = lo; i < hi; i++){
          items[itemWrite++] = edges[i];
        }
        child[ni] = -(start + 1);
        countArr[ni] = n;
        return;
      }

      const bo = ni * 6;
      const sx = bounds[bo + 3] - bounds[bo];
      const sy = bounds[bo + 4] - bounds[bo + 1];
      const sz = bounds[bo + 5] - bounds[bo + 2];
      const axis = sx >= sy && sx >= sz ? 0 : sy >= sz ? 1 : 2;
      // Median split (same bias as prior: floor(n/2)-1 → left gets mid+1 elems).
      let midRel = Math.max(0, Math.floor(n / 2) - 1);
      nthElement(edges, lo, hi, midRel, axis);
      let mid = lo + midRel + 1;
      // Degenerate split guard (all midpoints equal): force a balanced split.
      if(mid <= lo || mid >= hi){
        mid = lo + Math.max(1, Math.floor(n / 2));
      }

      const leftIndex = nodeCount;
      nodeCount += 2; // reserve left + right sibling pair
      child[ni] = leftIndex;
      countArr[ni] = 0;
      fillNode(leftIndex, edges, lo, mid);
      fillNode(leftIndex + 1, edges, mid, hi);
    };

    this.edgeBvhRoot = 0;
    nodeCount = 1; // root claimed
    fillNode(0, edgeList, 0, edgeList.length);

    // Trim arrays to used size (copy — subarray shares buffer and can be large).
    this.edgeBvhBounds = bounds.slice(0, nodeCount * 6);
    this.edgeBvhChild = child.slice(0, nodeCount);
    this.edgeBvhCount = countArr.slice(0, nodeCount);
    this.edgeBvhItems = items;
    this.invalidateSpatialCaches();
  }

  buildPerimeters(){
    const edges: WalkmeshEdge[] = this.walkableFaces.reduce( (acc: WalkmeshEdge[], c: OdysseyFace3) => {
      if(c.adjacentWalkableFaces.a instanceof WalkmeshEdge) acc.push(c.adjacentWalkableFaces.a);
      if(c.adjacentWalkableFaces.b instanceof WalkmeshEdge) acc.push(c.adjacentWalkableFaces.b);
      if(c.adjacentWalkableFaces.c instanceof WalkmeshEdge) acc.push(c.adjacentWalkableFaces.c);
      return acc;
    }, [] as WalkmeshEdge[]);

    const perimeters: {
      closed: boolean;
      start: number;
      next: number;
      edges: WalkmeshEdge[];
    }[] = [];

    // The edges starting at each vertex, in order, so following a perimeter
    // is a lookup rather than a scan of every edge left.
    const startingAt = new Map<number, number[]>();
    for(let i = 0; i < edges.length; i++){
      let list = startingAt.get(edges[i].vertIdx1);
      if(!list) startingAt.set(edges[i].vertIdx1, list = []);
      list.push(i);
    }
    const used = new Uint8Array(edges.length);
    const take = (vertex: number): number => {
      const list = startingAt.get(vertex);
      while(list?.length){
        const i = list.shift()!;
        if(!used[i]) return i;
      }
      return -1;
    };

    for(let first = 0; first < edges.length; first++){
      if(used[first]) continue;
      used[first] = 1;
      const edge = edges[first];
      const current_perimeter = { closed: false, start: edge.vertIdx1, next: edge.vertIdx2, edges: [edge] };
      perimeters.push(current_perimeter);
      while(true){
        if(current_perimeter.next == current_perimeter.start){
          current_perimeter.closed = true;
          break;
        }
        const next_idx = take(current_perimeter.next);
        if(next_idx < 0) break;
        used[next_idx] = 1;
        current_perimeter.edges.push(edges[next_idx]);
        current_perimeter.next = edges[next_idx].vertIdx2;
      }
    }
    return perimeters;
  }

  public getMinZ(){
    const minZ = this.vertices.reduce((minZ, vec) => {
      return vec.z < minZ ? vec.z : minZ;
    }, Infinity);
    return isFinite(minZ) ? minZ : 0;
  }

  public getBoundingSize(){
    return this.box.getSize(new Vector3());
  }

  public toExportBuffer(){

    this.rebuild();

    const perimeters = this.buildPerimeters();
    const edgesCount = perimeters.reduce((acc, p) => acc + p.edges.length, 0);

    const header_size     = 136;

    const vertices_offset = header_size;
    const vertices_size   = 12 * this.vertices.length;

    const faces_offset = vertices_offset + vertices_size;
    const faces_size   = 12 * this.faces.length;

    const walkTypes_offset = faces_offset + faces_size;
    const walkTypes_size   = 4 * this.faces.length;

    const normals_offset  = walkTypes_offset + walkTypes_size;
    const normals_size    = 12 * this.faces.length;

    const planeCoeff_offset = normals_offset + normals_size;
    const planeCoeff_size   = 4 * this.faces.length;

    const aabb_offset = planeCoeff_offset + planeCoeff_size;
    const aabb_size   = 44 * this.aabbNodes.length;

    const adjacent_offset = aabb_offset + aabb_size;
    const adjacent_size   = 12 * this.walkableFaces.length;

    const edge_offset = adjacent_offset + adjacent_size;
    const edge_size   = 8 * edgesCount;

    const perimeter_offset  = edge_offset + edge_size;
    const perimeter_size    = 4 * perimeters.length;

    const EOF = perimeter_offset + perimeter_size;

    const bw = new BinaryWriter(new Uint8Array(EOF));

    //--------//
    // HEADER
    //--------//

    bw.writeChars(this.header.fileType);
    bw.writeChars(this.header.version);
    bw.writeUInt32(this.header.walkMeshType);
    bw.writeSingle(this.relativeUsePosition1.x);
    bw.writeSingle(this.relativeUsePosition1.y);
    bw.writeSingle(this.relativeUsePosition1.z);
    bw.writeSingle(this.relativeUsePosition2.x);
    bw.writeSingle(this.relativeUsePosition2.y);
    bw.writeSingle(this.relativeUsePosition2.z);
    bw.writeSingle(this.absoluteUsePosition1.x);
    bw.writeSingle(this.absoluteUsePosition1.y);
    bw.writeSingle(this.absoluteUsePosition1.z);
    bw.writeSingle(this.absoluteUsePosition2.x);
    bw.writeSingle(this.absoluteUsePosition2.y);
    bw.writeSingle(this.absoluteUsePosition2.z);
    bw.writeSingle(this.header.position.x);
    bw.writeSingle(this.header.position.y);
    bw.writeSingle(this.header.position.z);

    //verts
    bw.writeUInt32(this.vertices.length);
    bw.writeUInt32(vertices_offset);

    //faces
    bw.writeUInt32(this.faces.length);
    bw.writeUInt32(faces_offset);

    //offsetToWalkTypes
    bw.writeUInt32(walkTypes_offset);

    //offsetToNormalizedInvertedNormals
    bw.writeUInt32(normals_offset); //96

    //offsetToFacePlanesCoefficien
    bw.writeUInt32(planeCoeff_offset);

    //aabb
    bw.writeUInt32(this.aabbNodes.length);
    bw.writeUInt32(aabb_offset); //108

    //unknownEntry
    bw.writeUInt32(0); //112

    //walkable adjacent matrix
    bw.writeUInt32(this.walkableFacesEdgesAdjacencyMatrix.length); //116
    bw.writeUInt32(adjacent_offset);

    //edges
    bw.writeUInt32(edgesCount);
    bw.writeUInt32(edge_offset);

    //perimeters
    bw.writeUInt32(perimeters.length);
    bw.writeUInt32(perimeter_offset);

    //------//
    // DATA
    //------//

    //vertices
    for(let i = 0; i < this.vertices.length; i++){
      const vertex = this.vertices[i];
      bw.writeSingle(vertex.x);
      bw.writeSingle(vertex.y);
      bw.writeSingle(vertex.z);
    }

    //faces
    for(let i = 0; i < this.faces.length; i++){
      const face = this.faces[i];
      bw.writeInt32(face.a);
      bw.writeInt32(face.b);
      bw.writeInt32(face.c);
    }

    //walkIndexes
    for(let i = 0; i < this.faces.length; i++){
      const face = this.faces[i];
      bw.writeInt32(face.walkIndex);
    }

    //normals
    for(let i = 0; i < this.faces.length; i++){
      const face = this.faces[i];
      bw.writeSingle(face.normal.x);
      bw.writeSingle(face.normal.y);
      bw.writeSingle(face.normal.z);
    }

    //face plane coeff
    for(let i = 0; i < this.faces.length; i++){
      const face = this.faces[i];
      bw.writeSingle(face.coeff);
    }

    //aabb
    for(let i = 0; i < this.aabbNodes.length; i++){
      const aabb = this.aabbNodes[i];
      bw.writeSingle(aabb.box.min.x);
      bw.writeSingle(aabb.box.min.y);
      bw.writeSingle(aabb.box.min.z);
      bw.writeSingle(aabb.box.max.x);
      bw.writeSingle(aabb.box.max.y);
      bw.writeSingle(aabb.box.max.z);
      bw.writeInt32(aabb.faceIdx);
      bw.writeInt32(aabb.unknownFixedAt4);
      bw.writeInt32(aabb.mostSignificantPlane);
      bw.writeInt32(aabb.leftNodeOffset);
      bw.writeInt32(aabb.rightNodeOffset);
    }

    //walkable face edge adjacency matrix: each side names the face across it and which of that face's sides it is
    const exportFaceIndex = new Map<OdysseyFace3, number>();
    this.faces.forEach((face, index) => exportFaceIndex.set(face, index));
    for(let i = 0; i < this.walkableFacesEdgesAdjacencyMatrix.length; i++){
      const adj = this.walkableFacesEdgesAdjacencyMatrix[i];
      const currentFaceIdx = exportFaceIndex.get(this.walkableFaces[i]) ?? -1;
      for(let side = 0; side < 3; side++){
        if(adj[side] >= 0){
          const face = this.faces[adj[side]];
          const adjacentIndex = face.adjacent.indexOf(currentFaceIdx);
          bw.writeInt32((adj[side] * 3) + (adjacentIndex >= 0 ? adjacentIndex : 0));
        }else{ bw.writeInt32(-1); }
      }
    }

    //edges
    for(let i = 0; i < perimeters.length; i++){
      const perimeter = perimeters[i];
      for(let j = 0; j < perimeter.edges.length; j++){
        const edge = perimeter.edges[j];
        bw.writeInt32(edge.index);
        bw.writeInt32(edge.transition);
      }
    }

    //perimeters
    let offset = 0;
    for(let i = 0; i < perimeters.length; i++){
      const perimeter = perimeters[i];
      offset += perimeter.edges.length;
      bw.writeInt32(offset);
    }

    return bw.buffer;
  }

}
