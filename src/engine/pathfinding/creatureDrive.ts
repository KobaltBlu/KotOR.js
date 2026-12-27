/**
 * Per-frame creature drive — compatibility facade.
 *
 * Implementation lives in `@/engine/movement/drivePolicy` (propose/resolve/commit).
 * Keep this path for existing imports and DriveUpdateResult enum.
 */

export {
  drivePrepareDestination as driveResolveMoveTarget,
  drivePrepareDestination,
  resolveDriveStep,
  tickCreatureDrive,
} from "@engine/movement/drivePolicy";

export { queryDoorCrossing as getDoorCrossed } from "@engine/movement/areaMovementQueries";

/** Drive update result codes (action compatibility). */
export enum DriveUpdateResult {
  OK = 1,
  ARRIVED = 2,
  BLOCKED = 3,
  /** Somebody is in the way for good: the walk is over. */
  SHUT = 4,
}
