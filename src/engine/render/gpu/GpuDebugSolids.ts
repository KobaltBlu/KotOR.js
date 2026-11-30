import { Matrix4, ShapeUtils } from "@math";
import type { DebugDrawEntry, DebugDrawPolygon, DebugDrawSphere } from "@engine/debug/DebugDraw";
import type { DebugChannelFilter } from "@engine/render/gpu/GpuDebugLines";
import type { ForgeMarker } from "@engine/render/gpu/GpuMarkers";

/** DebugDraw entries drawn as filled solids: trigger / encounter polygons and collision spheres. */
export function isDebugSolid(entry: DebugDrawEntry): entry is DebugDrawPolygon | DebugDrawSphere {
  return entry.kind === 'polygon' || entry.kind === 'sphere';
}

const _matrix = new Matrix4();

/**
 * The shown solid entries as unlit markers: polygons triangulated in their XY
 * plane and drawn from both sides, spheres scaled from a unit sphere. Neither
 * is pickable. Geometry ids carry the entry revision so an edited polygon
 * rebuilds.
 */
export function debugSolidMarkers(entries: Iterable<DebugDrawEntry>, shown: DebugChannelFilter): ForgeMarker[] {
  const markers: ForgeMarker[] = [];
  for (const entry of entries) {
    if (!isDebugSolid(entry) || !entry.visible || !shown(entry.channel)) continue;
    if (entry.kind === 'polygon') {
      if (entry.points.length < 3) continue;
      const index = ShapeUtils.triangulateShape(entry.points, []).flat();
      if (!index.length) continue;
      const positions = new Float32Array(entry.points.length * 3);
      entry.points.forEach((p, i) => positions.set([p.x, p.y, p.z], i * 3));
      markers.push({
        key: entry.id,
        shape: { kind: 'mesh', id: `debug|${entry.id}|${entry.revision}`, positions, index },
        matrix: entry.matrix ? entry.matrix.elements : _matrix.identity().elements.slice(),
        color: entry.color,
        opacity: entry.opacity,
        doubleSided: true,
        pickable: false,
      });
    } else {
      const { center, radius } = entry.sphere;
      _matrix.makeScale(radius, radius, radius).setPosition(center.x, center.y, center.z);
      if (entry.matrix) _matrix.premultiply(entry.matrix);
      markers.push({
        key: entry.id,
        matrix: _matrix.elements.slice(),
        color: entry.color,
        opacity: entry.opacity,
        pickable: false,
      });
    }
  }
  return markers;
}
