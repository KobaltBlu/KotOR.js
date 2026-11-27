import { Vector3 } from "@math";
import { GameObjectConstant } from '@core/enums/module/GameObjectConstant';

/** party-follow info fields (FollowInfo GFF struct). */
export interface CreaturePartyFollowInfo {
  followObject: number;
  followLocation: Vector3;
  lastLeaderPos: Vector3;
  lastFollowerPos: Vector3;
  maxSpeed: number;
  stickToPos: number;
  result: number;
  timeElapsed: number;
  inSafetyRange: number;
}

export function createDefaultPartyFollowInfo(): CreaturePartyFollowInfo {
  return {
    followObject: GameObjectConstant.OBJECT_INVALID,
    followLocation: new Vector3(0, 0, 0),
    lastLeaderPos: new Vector3(0, 0, 0),
    lastFollowerPos: new Vector3(0, 0, 0),
    maxSpeed: 0,
    stickToPos: 0,
    result: 2,
    timeElapsed: 0,
    // party-member defaults 0 after place/reset; only saved
    // FollowInfo.InSafetyRange=1 should hold chase until leader ≥7.
    inSafetyRange: 0,
  };
}
