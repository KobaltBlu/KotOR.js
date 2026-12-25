import { TalkVolume } from "@engine/enums/engine/TalkVolume";
import { PerceptionMask } from "@engine/enums/engine/PerceptionMask";

/**
 * SpeakString / BroadcastDialog notify plan (volume → range + who hears).
 * Party lives in PartyManager.party and must be notified for every volume that
 * notifies area creatures (SILENT_TALK delivers GEN_I_WAS_ATTACKED to companions).
 *
 * @file speakStringBroadcast.ts
 * @see BroadcastDialog 
 */

export type SpeakStringNotifyPlan = {
  /** Metres. */
  range: number;
  /** Listeners farther than {@link SILENT_TALK_EARSHOT} must also see the speaker. */
  needsSight: boolean;
  notifyCreatures: boolean;
  notifyParty: boolean;
};

/** Within this many metres a silent talk is heard without seeing the speaker. */
export const SILENT_TALK_EARSHOT = 10;

export function getSpeakStringNotifyPlan(volume: TalkVolume): SpeakStringNotifyPlan {
  switch(volume){
    case TalkVolume.TALK:
      return { range: 1000, needsSight: false, notifyCreatures: true, notifyParty: true };
    case TalkVolume.WHISPER:
      return { range: 3, needsSight: false, notifyCreatures: true, notifyParty: true };
    case TalkVolume.SHOUT:
      return { range: 250, needsSight: false, notifyCreatures: true, notifyParty: true };
    case TalkVolume.SILENT_TALK:
      return { range: 35, needsSight: true, notifyCreatures: true, notifyParty: true };
    case TalkVolume.SILENT_SHOUT:
      return { range: 1000, needsSight: false, notifyCreatures: true, notifyParty: true };
    default:
      return { range: 5, needsSight: false, notifyCreatures: false, notifyParty: false };
  }
}

/**
 * BroadcastDialog creature→creature gate: listener must already HEAR the
 * speaker (visibility HEARD bit). Party mutual perception is forced in,
 * so party notify skips this check.
 */
export function listenerHearsSpeaker(
  listener: { perceptionList?: Array<{ object?: unknown; data?: number }> },
  speaker: unknown,
  needsSight: boolean = false
): boolean {
  if(!listener || !speaker || listener === speaker) return true;
  const list = listener.perceptionList;
  if(!list?.length) return false;
  for(let i = 0; i < list.length; i++){
    const entry = list[i];
    if(entry?.object === speaker && (entry.data & PerceptionMask.HEARD)){
      return !needsSight || !!(entry.data & PerceptionMask.SEEN);
    }
  }
  return false;
}

/**
 * After matching (or failing to match) a heard shout, always drain the head so
 * unmatched strings cannot stall later patterns.
 */
export function drainHeardStringHead<T>(heardStrings: T[]): T | undefined {
  if(!heardStrings.length) return undefined;
  return heardStrings.shift();
}
