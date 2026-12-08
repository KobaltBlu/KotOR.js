import { describe, expect, test, jest } from "@jest/globals";
import { Euler, MathUtils, Quaternion, Vector3 } from "@math";
import { placeableCameraOrientation } from "@engine/render/aurora-camera-orientation";
import { cameraOrientationFromYaw, yawFromCameraOrientation } from "@apps/forge/helpers/cameraOrientation";

/** The editor's look direction: pitch about X, then yaw about Z, looking down local -Z. */
function editorDirection(pitchDeg: number, yawRad: number): Vector3 {
  const e = new Euler(MathUtils.degToRad(pitchDeg), 0, yawRad, "YZX");
  return new Vector3(0, 0, -1).applyQuaternion(new Quaternion().setFromEuler(e));
}

describe("GIT camera pose", () => {
  test.each([
    // Orientations as the shipped areas store them (danm13, tar_m02aa).
    [{ x: 0, y: 0, z: 0, w: 1 }, 0],
    [{ x: 0, y: 0, z: 0.0980171263217926, w: 0.9951846599578857 }, 11.25],
    [{ x: 0, y: 0, z: 0.6688058972358704, w: 0.7434371113777161 }, 83.9],
    [{ x: 0, y: 0, z: -0.9869963526725769, w: 0.16074256598949432 }, -161.5],
  ])("reads the heading of %p", (orientation, degrees) => {
    expect(MathUtils.radToDeg(yawFromCameraOrientation(orientation))).toBeCloseTo(degrees, 0);
  });

  test("writes a heading it reads back", () => {
    for (const yaw of [-3, -1.2, 0, 0.4, 2.9]) {
      expect(yawFromCameraOrientation(cameraOrientationFromYaw(yaw))).toBeCloseTo(yaw, 6);
    }
  });

  test.each([
    [90, 0], [90, 1.2], [75, -2.4], [110, 3.0], [60, 0.5],
  ])("editor pitch %p yaw %p looks where the game does", (pitch, yaw) => {
    const game = new Vector3(0, 0, -1).applyQuaternion(placeableCameraOrientation(cameraOrientationFromYaw(yaw), pitch));
    const editor = editorDirection(pitch, yaw);
    expect(editor.x).toBeCloseTo(game.x, 4);
    expect(editor.y).toBeCloseTo(game.y, 4);
    expect(editor.z).toBeCloseTo(game.z, 4);
  });
});
