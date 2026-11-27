import * as THREE from "three";
import { GameState } from "@engine/runtime/GameState";
import { DebugDraw, DebugDrawChannel, type DebugDrawEntry } from "@engine/debug/DebugDraw";

type View = {
  object: THREE.Object3D;
  kind: DebugDrawEntry['kind'];
  revision: number;
};

const BOX_EDGES = new Float32Array([
  0,0,0, 1,0,0,  1,0,0, 1,1,0,  1,1,0, 0,1,0,  0,1,0, 0,0,0,
  0,0,1, 1,0,1,  1,0,1, 1,1,1,  1,1,1, 0,1,1,  0,1,1, 0,0,1,
  0,0,0, 0,0,1,  1,0,0, 1,0,1,  1,1,0, 1,1,1,  0,1,0, 0,1,1,
]);

let unitSphere: THREE.SphereGeometry | undefined;
let unitBox: THREE.BufferGeometry | undefined;
const tmpPos = new THREE.Vector3();
const tmpScale = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();
const tmpMat = new THREE.Matrix4();

/**
 * Mirrors {@link DebugDraw} entries into three objects under the debug scene
 * groups. Runs once per frame after world matrices are flushed, so live
 * entry transforms (e.g. a trigger container's matrixWorld) are current.
 */
export class ThreeDebugDrawRenderer {
  private static readonly views = new Map<string, View>();
  private static seenRevision = -1;

  static update(): void {
    const views = ThreeDebugDrawRenderer.views;
    if(ThreeDebugDrawRenderer.seenRevision !== DebugDraw.revision){
      ThreeDebugDrawRenderer.seenRevision = DebugDraw.revision;
      for(const [id, view] of views){
        const entry = DebugDraw.get(id);
        if(!entry || entry.kind !== view.kind){
          ThreeDebugDrawRenderer.disposeView(view);
          views.delete(id);
        }
      }
    }

    for(const entry of DebugDraw.all()){
      let view = views.get(entry.id);
      if(!view){
        if(!entry.visible) continue;
        view = { object: ThreeDebugDrawRenderer.create(entry), kind: entry.kind, revision: -1 };
        views.set(entry.id, view);
      }
      const group = ThreeDebugDrawRenderer.groupFor(entry.channel);
      if(group && view.object.parent !== group){
        group.add(view.object);
      }
      view.object.visible = entry.visible;
      if(!entry.visible) continue;
      if(view.revision !== entry.revision){
        view.revision = entry.revision;
        ThreeDebugDrawRenderer.rebuild(entry, view.object);
      }
      ThreeDebugDrawRenderer.place(entry, view.object);
    }
  }

  /** Drop every three object (module unload / renderer teardown). */
  static clear(): void {
    for(const view of ThreeDebugDrawRenderer.views.values()){
      ThreeDebugDrawRenderer.disposeView(view);
    }
    ThreeDebugDrawRenderer.views.clear();
    ThreeDebugDrawRenderer.seenRevision = -1;
  }

  /** The three object for an entry, if one has been created (tests / tooling). */
  static objectFor(id: string): THREE.Object3D | undefined {
    return ThreeDebugDrawRenderer.views.get(id)?.object;
  }

  private static groupFor(channel: DebugDrawChannel): THREE.Group | undefined {
    const groups = GameState.group;
    if(!groups) return undefined;
    switch(channel){
      case DebugDrawChannel.TRIGGERS: return groups.triggers;
      case DebugDrawChannel.PATHS: return groups.path_helpers;
      case DebugDrawChannel.COLLISION: return groups.collision_helpers;
    }
    return undefined;
  }

  private static create(entry: DebugDrawEntry): THREE.Object3D {
    let object: THREE.Object3D;
    switch(entry.kind){
      case 'lines':
        object = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffffff }));
      break;
      case 'polygon':
        object = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
      break;
      case 'sphere':
        unitSphere ??= new THREE.SphereGeometry(1, 16, 16);
        object = new THREE.Mesh(unitSphere, new THREE.MeshBasicMaterial());
        object.userData.sharedGeometry = true;
      break;
      case 'box':
        if(!unitBox){
          unitBox = new THREE.BufferGeometry();
          unitBox.setAttribute('position', new THREE.Float32BufferAttribute(BOX_EDGES, 3));
        }
        object = new THREE.LineSegments(unitBox, new THREE.LineBasicMaterial());
        object.userData.sharedGeometry = true;
      break;
    }
    object.name = `debugdraw:${entry.id}`;
    object.matrixAutoUpdate = false;
    return object;
  }

  private static rebuild(entry: DebugDrawEntry, object: THREE.Object3D): void {
    switch(entry.kind){
      case 'lines': {
        const lines = object as THREE.LineSegments;
        const material = lines.material as THREE.LineBasicMaterial;
        const geometry = lines.geometry;
        ThreeDebugDrawRenderer.writeAttribute(geometry, 'position', entry.positions);
        const hasColors = !!entry.colors && entry.colors.length === entry.positions.length;
        if(hasColors){
          ThreeDebugDrawRenderer.writeAttribute(geometry, 'color', entry.colors!);
        }else if(geometry.getAttribute('color')){
          geometry.deleteAttribute('color');
        }
        geometry.setDrawRange(0, entry.positions.length / 3);
        geometry.computeBoundingSphere();
        if(material.vertexColors !== hasColors){
          material.vertexColors = hasColors;
          material.needsUpdate = true;
        }
        material.color.setHex(hasColors ? 0xffffff : entry.color);
      } break;
      case 'polygon': {
        const mesh = object as THREE.Mesh;
        const geometry = new THREE.BufferGeometry();
        try{
          const contour = entry.points.map((p) => new THREE.Vector2(p.x, p.y));
          const triangles = THREE.ShapeUtils.triangulateShape(contour, []);
          geometry.setIndex(triangles.flat());
          geometry.setAttribute('position', new THREE.Float32BufferAttribute(entry.points.flatMap((p) => [p.x, p.y, p.z]), 3));
          geometry.computeVertexNormals();
          geometry.computeBoundingSphere();
        }catch(e){
          console.error('DebugDraw', 'Failed to triangulate polygon', entry.id, e);
        }
        mesh.geometry.dispose();
        mesh.geometry = geometry;
        const material = mesh.material as THREE.MeshBasicMaterial;
        material.color.setHex(entry.color);
        material.opacity = entry.opacity;
        material.transparent = entry.opacity < 1;
      } break;
      case 'sphere': {
        const material = (object as THREE.Mesh).material as THREE.MeshBasicMaterial;
        material.color.setHex(entry.color);
        material.opacity = entry.opacity;
        material.transparent = entry.opacity < 1;
      } break;
      case 'box': {
        ((object as THREE.LineSegments).material as THREE.LineBasicMaterial).color.setHex(entry.color);
      } break;
    }
  }

  /** Set the object's transform; debug groups are identity, so matrixWorld = matrix. */
  private static place(entry: DebugDrawEntry, object: THREE.Object3D): void {
    const m = object.matrix;
    switch(entry.kind){
      case 'sphere': {
        const s = entry.sphere;
        if(s.radius <= 0){ object.visible = false; return; }
        tmpPos.set(s.center.x, s.center.y, s.center.z);
        tmpScale.setScalar(s.radius);
        m.compose(tmpPos, tmpQuat.identity(), tmpScale);
      } break;
      case 'box': {
        const b = entry.box;
        if(b.isEmpty()){ object.visible = false; return; }
        tmpPos.set(b.min.x, b.min.y, b.min.z);
        tmpScale.set(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z);
        m.compose(tmpPos, tmpQuat.identity(), tmpScale);
      } break;
      default:
        m.identity();
    }
    if(entry.matrix){
      tmpMat.fromArray(entry.matrix.elements);
      m.premultiply(tmpMat);
    }
    object.matrixWorld.copy(m);
    object.matrixWorldNeedsUpdate = false;
  }

  private static writeAttribute(geometry: THREE.BufferGeometry, name: string, data: Float32Array): void {
    const current = geometry.getAttribute(name) as THREE.BufferAttribute | undefined;
    if(current && current.array.length === data.length){
      current.copyArray(data);
      current.needsUpdate = true;
    }else{
      geometry.setAttribute(name, new THREE.BufferAttribute(data.slice(), 3));
    }
  }

  private static disposeView(view: View): void {
    const object = view.object as THREE.Mesh;
    object.removeFromParent();
    if(!object.userData.sharedGeometry){
      object.geometry?.dispose();
    }
    (object.material as THREE.Material)?.dispose();
  }
}
