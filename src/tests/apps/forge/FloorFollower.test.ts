import { describe, expect, it } from "@jest/globals";
import { FloorFollower, floorBelow, isOnFloor, FLOOR_REACH_UP, type CastFloorDown } from "@apps/forge/module-editor/FloorFollower";

/** A floor at z = 0 for x < 10, a ramp rising 0.5 per metre from x = 10 to 20, then a 5 m ledge; nothing past x = 30. */
const ramp: CastFloorDown = (x, _y, fromZ) => {
  if(x >= 30) return null;
  const floor = x < 10 ? 0 : x < 20 ? (x - 10) * 0.5 : 5;
  return floor <= fromZ ? floor : null;
};

/** Two storeys: a ground floor at 0 and an upper floor at 4. */
const storeys: CastFloorDown = (_x, _y, fromZ) => (fromZ >= 4 ? 4 : fromZ >= 0 ? 0 : null);

describe("floorBelow", () => {
  it("finds the floor under an object above it", () => {
    expect(floorBelow(0, 0, 3, ramp)).toBe(0);
  });

  it("finds the floor over an object sunk slightly into it", () => {
    expect(floorBelow(0, 0, -0.4, ramp)).toBe(0);
    expect(floorBelow(0, 0, -FLOOR_REACH_UP - 0.1, ramp)).toBeNull();
  });

  it("keeps to the storey the object is on", () => {
    expect(floorBelow(0, 0, 0.2, storeys)).toBe(0);
    expect(floorBelow(0, 0, 4.1, storeys)).toBe(4);
  });
});

describe("isOnFloor", () => {
  it("counts objects within the tolerance as standing on the floor", () => {
    expect(isOnFloor(0.1, 0)).toBe(true);
    expect(isOnFloor(-0.1, 0)).toBe(true);
    expect(isOnFloor(0.5, 0)).toBe(false);
    expect(isOnFloor(0, null)).toBe(false);
  });
});

describe("FloorFollower", () => {
  it("only follows objects that start on the floor", () => {
    const follower = new FloorFollower<string>(ramp);
    expect(follower.addIfOnFloor("crate", 0, 0, 0.05)).toBe(true);
    expect(follower.addIfOnFloor("lamp", 0, 0, 2)).toBe(false);
    expect(follower.has("crate")).toBe(true);
    expect(follower.has("lamp")).toBe(false);
    expect(follower.heightAt("lamp", 15, 0)).toBeUndefined();
  });

  it("climbs a ramp a step at a time", () => {
    const follower = new FloorFollower<string>(ramp);
    follower.addIfOnFloor("crate", 0, 0, 0);
    const heights = [5, 10, 12, 14, 16, 18, 20, 25].map((x) => follower.heightAt("crate", x, 0));
    expect(heights).toEqual([0, 0, 1, 2, 3, 4, 5, 5]);
  });

  it("keeps its last height off the walkmesh", () => {
    const follower = new FloorFollower<string>(ramp);
    follower.addIfOnFloor("crate", 0, 0, 0);
    for(const x of [12, 14, 16, 18, 20, 25]) follower.heightAt("crate", x, 0);
    expect(follower.heightAt("crate", 35, 0)).toBe(5);
  });

  it("does not jump onto a floor out of reach above it", () => {
    const follower = new FloorFollower<string>(ramp);
    follower.addIfOnFloor("crate", 0, 0, 0);
    expect(follower.heightAt("crate", 25, 0)).toBe(0);
  });

  it("forgets everything on clear", () => {
    const follower = new FloorFollower<string>(ramp);
    follower.addIfOnFloor("crate", 0, 0, 0);
    follower.clear();
    expect(follower.size).toBe(0);
  });
});
