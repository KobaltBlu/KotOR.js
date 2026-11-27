import * as THREE from "three";
import { OdysseyWalkMesh } from "@engine/odyssey/OdysseyWalkMesh";

/**
 * three.js view of an {@link OdysseyWalkMesh}: one non-indexed triangle per
 * walkmesh face (so a three `faceIndex` maps straight to `wok.faces`), colored
 * by surface material. The walkmesh itself holds no renderer objects; this
 * adapter rebuilds lazily when `wok.renderRevision` changes.
 *
 * Game debug views place the mesh with {@link syncTransform}; Forge editors
 * own the mesh transform themselves and never call it.
 */
export class WalkmeshRenderAdapter {
  private static readonly adapters = new WeakMap<OdysseyWalkMesh, WalkmeshRenderAdapter>();

  /** Get or create the adapter for `wok`. */
  static for(wok: OdysseyWalkMesh): WalkmeshRenderAdapter {
    let adapter = WalkmeshRenderAdapter.adapters.get(wok);
    if(!adapter){
      adapter = new WalkmeshRenderAdapter(wok);
      WalkmeshRenderAdapter.adapters.set(wok, adapter);
    }
    return adapter;
  }

  /** The adapter for `wok` if one was created, without creating it. */
  static peek(wok: OdysseyWalkMesh | undefined): WalkmeshRenderAdapter | undefined {
    return wok ? WalkmeshRenderAdapter.adapters.get(wok) : undefined;
  }

  readonly wok: OdysseyWalkMesh;
  private readonly _mesh: THREE.Mesh;
  readonly material: THREE.MeshBasicMaterial;
  edgeNormalHelpers?: THREE.Group;
  private _geometry: THREE.BufferGeometry;
  private syncedRevision = -1;
  private disposed = false;

  private constructor(wok: OdysseyWalkMesh){
    this.wok = wok;
    this.material = new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.FrontSide,
    });
    this._geometry = new THREE.BufferGeometry();
    this._mesh = new THREE.Mesh(this._geometry, this.material);
    this._mesh.name = wok.name ?? '';
    this._mesh.userData.wok = wok;
    this.sync();
  }

  /** Mesh (geometry brought up to date first). `userData.wok` is the walkmesh. */
  get mesh(): THREE.Mesh {
    this.sync();
    return this._mesh;
  }

  /** Geometry, rebuilt first if the walkmesh changed since the last sync. */
  get geometry(): THREE.BufferGeometry {
    this.sync();
    return this._geometry;
  }

  /**
   * Rebuild positions/normals/colors from the walkmesh if its renderRevision
   * moved. Attributes are rewritten in place when the face count is unchanged,
   * so meshes sharing this geometry (e.g. editor wireframes) keep working.
   */
  sync(): boolean {
    if(this.disposed || this.syncedRevision === this.wok.renderRevision){
      return false;
    }
    this.syncedRevision = this.wok.renderRevision;

    const wok = this.wok;
    const faceCount = wok.faces.length;
    const floats = faceCount * 9;
    const positions = new Float32Array(floats);
    const normals = new Float32Array(floats);
    const colors = new Float32Array(floats);

    for(let i = 0; i < faceCount; i++){
      const face = wok.faces[i];
      const o = i * 9;
      const verts = [wok.vertices[face.a], wok.vertices[face.b], wok.vertices[face.c]];
      for(let k = 0; k < 3; k++){
        const v = verts[k];
        const p = o + k * 3;
        positions[p] = v?.x ?? 0;
        positions[p + 1] = v?.y ?? 0;
        positions[p + 2] = v?.z ?? 0;
        normals[p] = face.normal?.x ?? 0;
        normals[p + 1] = face.normal?.y ?? 0;
        normals[p + 2] = face.normal?.z ?? 1;
        colors[p] = face.color?.r ?? 0.5;
        colors[p + 1] = face.color?.g ?? 0.5;
        colors[p + 2] = face.color?.b ?? 0.5;
      }
    }

    const current = this._geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
    if(current && current.array.length === floats){
      (this._geometry.getAttribute('position') as THREE.BufferAttribute).copyArray(positions).needsUpdate = true;
      (this._geometry.getAttribute('normal') as THREE.BufferAttribute).copyArray(normals).needsUpdate = true;
      (this._geometry.getAttribute('color') as THREE.BufferAttribute).copyArray(colors).needsUpdate = true;
    }else{
      const next = new THREE.BufferGeometry();
      next.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      next.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
      next.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      this._geometry.dispose();
      this._geometry = next;
      this._mesh.geometry = next;
    }
    this._geometry.computeBoundingBox();
    this._geometry.computeBoundingSphere();
    return true;
  }

  /**
   * Place the mesh at the walkmesh's world transform (parent must be an
   * identity-transform group). `zOffset` lifts room walkmeshes off the floor
   * they overlay to avoid z-fighting; it is display-only.
   */
  syncTransform(zOffset = 0): void {
    const mesh = this._mesh;
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(this.wok.matrixWorld as unknown as THREE.Matrix4);
    if(zOffset){
      mesh.matrix.elements[14] += zOffset;
    }
    mesh.matrixWorld.copy(mesh.matrix);
    mesh.matrixWorldNeedsUpdate = false;
  }

  /**
   * Debug-only edge normal arrows, parented to the mesh. Idempotent unless
   * `force`.
   */
  buildEdgeNormalHelpers(color: number = 0xff0000, maxLength: number = 0.5, force: boolean = false): THREE.Group {
    if(this.edgeNormalHelpers && !force){
      if(!this.edgeNormalHelpers.parent){
        this._mesh.add(this.edgeNormalHelpers);
      }
      return this.edgeNormalHelpers;
    }

    this.disposeEdgeNormalHelpers();

    const helpers = new THREE.Group();
    for(const edge of this.wok.edges.values()){
      if(!edge?.line || !edge?.normal) continue;
      const length = Math.min(maxLength, edge.line.distance() * 0.5);
      const arrow = new THREE.ArrowHelper(
        edge.normal as unknown as THREE.Vector3,
        edge.center_point as unknown as THREE.Vector3,
        length,
        color,
      );
      helpers.add(arrow);
    }

    this.edgeNormalHelpers = helpers;
    this._mesh.add(helpers);
    return helpers;
  }

  private disposeEdgeNormalHelpers(): void {
    if(!this.edgeNormalHelpers) return;
    this.edgeNormalHelpers.removeFromParent();
    this.edgeNormalHelpers.traverse((obj: any) => {
      if(obj.geometry) obj.geometry.dispose();
      if(obj.material) obj.material.dispose();
    });
    this.edgeNormalHelpers = undefined;
  }

  dispose(): void {
    if(this.disposed) return;
    this.disposed = true;
    this._mesh.removeFromParent();
    this.disposeEdgeNormalHelpers();
    this._geometry.dispose();
    this.material.dispose();
    WalkmeshRenderAdapter.adapters.delete(this.wok);
  }
}

OdysseyWalkMesh.disposeListeners.add((wok) => {
  WalkmeshRenderAdapter.peek(wok)?.dispose();
});
