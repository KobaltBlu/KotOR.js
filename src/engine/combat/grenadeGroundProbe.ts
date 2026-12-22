import { Vector3 } from "@math";
import type { Area } from "@engine/module/area/Area";
import { findWalkableAttachmentAt } from "@engine/movement/areaMovementQueries";
import type { GrenadeGroundProbe } from "@engine/combat/spellProjectileMotion";

const _probePoint = new Vector3();

/**
 * Ground under an x/y point on the area walkmesh, for planning grenade hops.
 * Returns undefined when the area has no rooms to probe.
 *
 * @file grenadeGroundProbe.ts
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
