/**
 * Wheeled droids and large beasts lean with the ground, and so do bodies on a slope.
 * @jest-environment node
 */
import { describe, expect, it } from "@jest/globals";
import { Quaternion, Vector3 } from "@math";
import { leansWithGround, updateGroundTilt } from "@engine/module/creature/groundTilt";
import type { Creature } from "@engine/module/creature/Creature";

/** Normal of ground rising `slope` degrees towards +x. */
const slope = (degrees: number) => {
  const a = degrees * Math.PI / 180;
  return new Vector3(-Math.sin(a), 0, Math.cos(a));
};

function creatureOn(normal: Vector3, options: { tilts?: boolean; dead?: boolean; yaw?: number }){
  return {
    model: { quaternion: new Quaternion() },
    container: { quaternion: new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), options.yaw ?? 0) },
    groundTilt: new Quaternion(),
    leaning: false,
    isDead: () => !!options.dead,
    getDeadTemp: () => false,
    getAppearance: () => ({ groundtilt: !!options.tilts }),
    getGroundNormalForShadowBlob: () => normal,
  } as unknown as Creature;
}

const upOf = (creature: Creature) => new Vector3(0, 0, 1)
  .applyQuaternion(creature.model.quaternion)
  .applyQuaternion(creature.container.quaternion as unknown as Quaternion);

describe("ground tilt", () => {
  it("leans the living up to 50 degrees, and only those that tilt", () => {
    expect(leansWithGround(slope(20), false, true)).toBe(true);
    expect(leansWithGround(slope(55), false, true)).toBe(false);
    expect(leansWithGround(slope(20), false, false)).toBe(false);
  });

  it("lays bodies along slopes of 10 to 25 degrees", () => {
    expect(leansWithGround(slope(5), true, false)).toBe(false);
    expect(leansWithGround(slope(20), true, false)).toBe(true);
    expect(leansWithGround(slope(30), true, true)).toBe(false);
  });

  it("matches the ground whichever way the creature faces, half of it in the first frame", () => {
    const creature = creatureOn(slope(20), { tilts: true, yaw: 1.2 });
    updateGroundTilt(creature);
    expect(upOf(creature).angleTo(new Vector3(0, 0, 1)) * 180 / Math.PI).toBeCloseTo(10, 3);
    updateGroundTilt(creature);
    expect(upOf(creature).distanceTo(slope(20))).toBeLessThan(1e-6);
  });

  it("leaves an ordinary creature's model alone", () => {
    const creature = creatureOn(slope(20), {});
    creature.model.quaternion.set(0, 0, 1, 0);
    updateGroundTilt(creature);
    expect(creature.model.quaternion.z).toBe(1);
  });

  it("stands up again on ground too steep to lean with", () => {
    const creature = creatureOn(slope(20), { tilts: true });
    updateGroundTilt(creature);
    creature.getGroundNormalForShadowBlob = () => slope(60);
    updateGroundTilt(creature);
    updateGroundTilt(creature);
    expect(creature.model.quaternion.w).toBe(1);
  });
});
