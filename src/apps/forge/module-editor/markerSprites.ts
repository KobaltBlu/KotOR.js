import storeImage from "@assets/forge/images/module-editor/store.png";
import waypointImage from "@assets/forge/images/module-editor/waypoint.png";
import waypointNoteImage from "@assets/forge/images/module-editor/waypoint-note.png";
import triggerImage from "@assets/forge/images/module-editor/trigger.png";
import encounterImage from "@assets/forge/images/module-editor/encounter.png";
import soundImage from "@assets/forge/images/module-editor/sound.png";

/** An editor sprite: its image and the image's width over height. */
export interface MarkerSprite {
  image: string;
  aspect: number;
}

export const STORE_SPRITE: MarkerSprite = { image: storeImage, aspect: 512 / 480 };
export const WAYPOINT_SPRITE: MarkerSprite = { image: waypointImage, aspect: 380 / 512 };
/** A waypoint that shows a note on the area map. */
export const WAYPOINT_NOTE_SPRITE: MarkerSprite = { image: waypointNoteImage, aspect: 381 / 512 };
export const TRIGGER_SPRITE: MarkerSprite = { image: triggerImage, aspect: 512 / 275 };
export const ENCOUNTER_SPRITE: MarkerSprite = { image: encounterImage, aspect: 512 / 356 };
export const SOUND_SPRITE: MarkerSprite = { image: soundImage, aspect: 1 };

/** How high a trigger or encounter's icon floats over its area, in metres. */
export const POLYGON_ICON_LIFT = 1;

/** Texels fainter than this are dropped, so clicks pass through the clear parts. */
export const SPRITE_ALPHA_TEST = 0.02;

/**
 * A column-major matrix that stands a quad at (x, y, z) square to the camera:
 * its X along the camera's right, Y along its up and +Z towards it.
 * `cameraWorld` is the camera's world matrix elements.
 */
export function cameraFacingMatrix(cameraWorld: ArrayLike<number>, x: number, y: number, z: number): number[] {
  const axis = (i: number) => {
    const len = Math.hypot(cameraWorld[i], cameraWorld[i + 1], cameraWorld[i + 2]) || 1;
    return [cameraWorld[i] / len, cameraWorld[i + 1] / len, cameraWorld[i + 2] / len];
  };
  const [rx, ry, rz] = axis(0), [ux, uy, uz] = axis(4), [bx, by, bz] = axis(8);
  return [rx, ry, rz, 0, ux, uy, uz, 0, bx, by, bz, 0, x, y, z, 1];
}
