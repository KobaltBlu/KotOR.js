type HturnBone = {
  rotation: { x: number; z: number };
  userData?: Record<string, unknown>;
  /** Optional scene node / OdysseyObject3D dirty hook target. */
  updateMatrix?: () => void;
  matrixWorldNeedsUpdate?: boolean;
  /** Its position, rotation or scale was written since updateMatrix. */
  transformTouched?: boolean;
  quaternion?: { x: number; y: number; z: number; w: number };
};

type HturnLookUserData = {
  _hturnAnimX?: number;
  _hturnAnimZ?: number;
  _hturnComposedX?: number;
  _hturnComposedZ?: number;
  /** The angles setPitchYaw last wrote, and the quaternion they made. */
  _hturnWrote?: Float64Array;
};

/**
 * The pitch to compose onto hturn so the head ends up aimed at `elevation`
 * (radians above level, from the head to the target, clamped to `limit`).
 * `headPitch` is where the head points now and `appliedPitch` the look
 * already on it: what is left, the animation's own bow of the neck and head,
 * is taken out, so a bowed pose does not drag the gaze down further.
 */
export function headLookPitch(elevation: number, headPitch: number, appliedPitch: number, limit: number): number {
  const posed = headPitch - appliedPitch;
  const wanted = Math.max(-limit, Math.min(limit, elevation));
  return Math.max(-limit, Math.min(limit, wanted - posed));
}

/** The world pitch (radians above level) of a head bone's forward (+Y) axis, from its world matrix. */
export function headWorldPitch(matrixWorld: { elements: ArrayLike<number> }): number {
  const e = matrixWorld.elements;
  return Math.atan2(e[6], Math.hypot(e[4], e[5]));
}

/** The look pitch composed onto hturn now (0 before any look). */
export function appliedHeadLookPitch(hturn: HturnBone): number {
  const ud = hturn.userData as HturnLookUserData | undefined;
  return typeof ud?._hturnAnimX === 'number' ? hturn.rotation.x - ud._hturnAnimX : 0;
}

/**
 * Restore post-anim hturn baselines before the next model.update.
 * Look must not remain on the bone overnight - anim blend from a looked pose
 * leaves remnants that applyHeadTrackingToHturn can bake into _hturnAnimX/Z.
 * No-op until applyHeadTrackingToHturn has stored baselines.
 */
export function stripHeadTrackingFromHturn(hturn: HturnBone): void {
  const ud = hturn.userData as HturnLookUserData | undefined;
  if(!ud || typeof ud._hturnAnimX !== 'number' || typeof ud._hturnAnimZ !== 'number'){
    return;
  }
  setPitchYaw(hturn, ud._hturnAnimX, ud._hturnAnimZ);
}

/**
 * Both angles in one write: each write of an angle works the quaternion out
 * again. False when the bone still stands exactly as the same write left it
 * (most heads look nowhere), so there was nothing to do.
 */
function setPitchYaw(hturn: HturnBone, x: number, z: number): boolean {
  const rotation = hturn.rotation as HturnBone['rotation'] & { y?: number; set?: (x: number, y: number, z: number) => unknown };
  if(!rotation.set){
    rotation.x = x;
    rotation.z = z;
    return true;
  }
  const y = rotation.y ?? 0, q = hturn.quaternion;
  if(!q){
    rotation.set(x, y, z);
    return true;
  }
  const ud = (hturn.userData || (hturn.userData = {})) as HturnLookUserData;
  const wrote = ud._hturnWrote ??= new Float64Array(7).fill(NaN);
  if(
    wrote[0] === x && wrote[1] === y && wrote[2] === z &&
    wrote[3] === q.x && wrote[4] === q.y && wrote[5] === q.z && wrote[6] === q.w &&
    rotation.x === x && rotation.z === z
  ) return false;
  rotation.set(x, y, z);
  wrote[0] = x; wrote[1] = y; wrote[2] = z;
  wrote[3] = q.x; wrote[4] = q.y; wrote[5] = q.z; wrote[6] = q.w;
  return true;
}

/**
 * Apply creature look-at offsets onto hturn_g after animation has posed it.
 *
 * Must not force idle axes to 0 - female models use a neck/hturn bind cancel
 * (+/-0.1745). Wiping hturn.x after anim makes Model B heads look down.
 *
 * Must not `+=` pitch every frame - anims that skip hturn (e.g. listen) leave
 * last frame's look in the euler, and += accumulates into a spin.
 * Compose look against a tracked post-anim baseline instead.
 *
 * Sticky detection compares against the last composed (x,z) pair, not
 * anim+prevLook per axis. Tiny Euler/quat drift (>1e-4) otherwise looks like
 * an anim write, bakes look into the baseline, and double-applies pitch.
 * Prefer stripHeadTrackingFromHturn before model.update so anim never blends
 * from a looked pose.
 *
 * False when the bone was left as it was, matrix and all.
 */
export function applyHeadTrackingToHturn(
  hturn: HturnBone,
  yaw: number,
  pitch: number,
  epsilon = 0.001,
): boolean {
  const ud = (hturn.userData || (hturn.userData = {})) as HturnLookUserData;

  const stickyEps = 1e-3;
  const hasComposed =
    typeof ud._hturnComposedX === 'number' && typeof ud._hturnComposedZ === 'number';
  const sticky =
    hasComposed &&
    Math.abs(hturn.rotation.x - (ud._hturnComposedX as number)) <= stickyEps &&
    Math.abs(hturn.rotation.z - (ud._hturnComposedZ as number)) <= stickyEps;

  if(!sticky){
    ud._hturnAnimX = hturn.rotation.x;
    ud._hturnAnimZ = hturn.rotation.z;
  }

  const lookPitch = Math.abs(pitch) > epsilon ? pitch : 0;
  const lookYaw = Math.abs(yaw) > epsilon ? yaw : undefined;

  const wrote = setPitchYaw(hturn, (ud._hturnAnimX as number) + lookPitch, lookYaw ?? (ud._hturnAnimZ as number));

  ud._hturnComposedX = hturn.rotation.x;
  ud._hturnComposedZ = hturn.rotation.z;

  if(!wrote && hturn.transformTouched === false) return false;

  // Euler look writes bypass animation controllers — keep local/world matrices valid.
  if(typeof hturn.updateMatrix === 'function'){
    hturn.updateMatrix();
    hturn.matrixWorldNeedsUpdate = true;
  }
  return true;
}
