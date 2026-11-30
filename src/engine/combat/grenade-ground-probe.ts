import { Vector3 } from "@math";
import type { Area } from "@engine/module/Area";
import { findWalkableAttachmentAt } from "@engine/movement/area-movement-queries";
import type { GrenadeGroundProbe } from "@engine/combat/spell-projectile-motion";

const _probePoint = new Vector3();

/**
 * Ground under an x/y point on the area walkmesh, for planning grenade hops.
 * Returns undefined when the area has no rooms to probe.
 *
 * @file grenade-ground-probe.ts
 */
export function areaGrenadeGroundProbe(area: Area | undefined): GrenadeGroundProbe | undefined {
  if(!area?.rooms?.length) return undefined;
  return (x: number, y: number) => {
    _probePoint.set(x, y, 0);
    const hit = findWalkableAttachmentAt(area, _probePoint);
    if(!hit) return undefined;
    return { z: hit.z, surfaceId: (hit.face?.walkIndex ?? -1) | 0 };
  };
}
