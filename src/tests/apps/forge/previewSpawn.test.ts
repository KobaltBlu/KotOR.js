import { describe, expect, test } from "@jest/globals";
import { Quaternion, Vector3 } from "@math";
import { cameraFacing } from "@apps/forge/module-editor/previewSpawn";

/** A camera at the origin looking toward `target`, with +Z up. */
function lookingAt(target: Vector3): { quaternion: Quaternion } {
  const forward = target.clone().normalize();
  // Rotate the camera's -Z onto `forward`.
  return { quaternion: new Quaternion().setFromUnitVectors(new Vector3(0, 0, -1), forward) };
}

describe("cameraFacing", () => {
  test("is the camera's view flattened onto the floor", () => {
    const facing = cameraFacing(lookingAt(new Vector3(3, 4, -2)));
    expect(facing.facingX).toBeCloseTo(0.6);
    expect(facing.facingY).toBeCloseTo(0.8);
  });

  test("falls back to +Y when looking straight down or without a camera", () => {
    expect(cameraFacing(lookingAt(new Vector3(0, 0, -1)))).toEqual({ facingX: 0, facingY: 1 });
    expect(cameraFacing(null)).toEqual({ facingX: 0, facingY: 1 });
  });
});
