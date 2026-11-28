import { Geometry, Material, Mesh, type Node } from "@gpu";

/**
 * An editor marker: an unlit sphere at a point (a path point, a placement
 * preview). `key` is handed back when a pick lands on it.
 */
export interface ForgeMarker {
  key: unknown;
  position: { x: number; y: number; z: number };
  radius: number;
  /** 0xRRGGBB, linear. */
  color: number;
  opacity?: number;
  visible?: boolean;
}

/** A unit UV sphere: positions, matching normals and a triangle index. */
export function sphereGeometryData(widthSegments = 16, heightSegments = 12): { positions: Float32Array; normals: Float32Array; index: Uint16Array } {
  const cols = widthSegments + 1, rows = heightSegments + 1;
  const positions = new Float32Array(cols * rows * 3);
  for (let y = 0; y < rows; y++) {
    const theta = (y / heightSegments) * Math.PI;
    for (let x = 0; x < cols; x++) {
      const phi = (x / widthSegments) * Math.PI * 2;
      const o = (y * cols + x) * 3;
      positions[o] = -Math.cos(phi) * Math.sin(theta);
      positions[o + 1] = Math.cos(theta);
      positions[o + 2] = Math.sin(phi) * Math.sin(theta);
    }
  }
  const index: number[] = [];
  for (let y = 0; y < heightSegments; y++) {
    for (let x = 0; x < widthSegments; x++) {
      const a = y * cols + x, b = a + cols, c = b + 1, d = a + 1;
      if (y !== 0) index.push(a, b, d);
      if (y !== heightSegments - 1) index.push(b, c, d);
    }
  }
  return { positions, normals: positions.slice(), index: Uint16Array.from(index) };
}

interface Entry {
  mesh: Mesh;
  seen: boolean;
}

/** Editor markers drawn as GPU spheres, one mesh each sharing one geometry, synced every frame. */
export class GpuMarkers {
  private readonly entries = new Map<unknown, Entry>();
  private geometry: Geometry | null = null;

  constructor(private readonly parent: Node) {}

  sync(markers: Iterable<ForgeMarker>): void {
    for (const entry of this.entries.values()) entry.seen = false;
    for (const marker of markers) {
      let entry = this.entries.get(marker.key);
      if (!entry) {
        const material = new Material();
        material.name = 'marker';
        material.shader = 'basic';
        material.constants.USE_LIGHTING = false;
        const mesh = new Mesh(this.sphere(), material);
        mesh.name = 'marker';
        mesh.userData.markerKey = marker.key;
        this.parent.add(mesh);
        entry = { mesh, seen: true };
        this.entries.set(marker.key, entry);
      }
      entry.seen = true;
      const mesh = entry.mesh, material = mesh.material;
      const opacity = marker.opacity ?? 1;
      const r = ((marker.color >> 16) & 255) / 255, g = ((marker.color >> 8) & 255) / 255, b = (marker.color & 255) / 255;
      if (material.color.r !== r || material.color.g !== g || material.color.b !== b || material.opacity !== opacity) {
        material.color.setRGB(r, g, b);
        material.opacity = opacity;
        material.markDataChanged();
      }
      const transparent = opacity < 1;
      if (material.transparent !== transparent) {
        material.transparent = transparent;
        material.depthWrite = !transparent;
        material.markStateChanged();
      }
      mesh.visible = marker.visible !== false;
      mesh.position.set(marker.position.x, marker.position.y, marker.position.z);
      mesh.scale.set(marker.radius, marker.radius, marker.radius);
      mesh.updateMatrixWorld();
    }
    for (const [key, entry] of this.entries) {
      if (entry.seen) continue;
      entry.mesh.removeFromParent();
      this.entries.delete(key);
    }
  }

  /** The marker key a picked mesh carries, if it is a marker. */
  keyOf(mesh: Node | null): unknown {
    return mesh?.userData?.markerKey;
  }

  clear(): void {
    for (const entry of this.entries.values()) entry.mesh.removeFromParent();
    this.entries.clear();
  }

  private sphere(): Geometry {
    if (!this.geometry) {
      const { positions, normals, index } = sphereGeometryData();
      this.geometry = new Geometry();
      this.geometry.name = 'marker-sphere';
      this.geometry.setAttribute('position', positions, 3);
      this.geometry.setAttribute('normal', normals, 3);
      this.geometry.setIndex(index);
    }
    return this.geometry;
  }
}
