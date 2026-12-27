import { TalkVolume } from "@engine/enums/engine/TalkVolume";
import { PerceptionMask } from "@engine/enums/engine/PerceptionMask";
import { testStringAgainstPattern } from "@core/utility/listenPattern";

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
  notifyArea: boolean;
  notifyParty: boolean;
};

/** Within this many metres a silent talk is heard without seeing the speaker. */
export const SILENT_TALK_EARSHOT = 10;

export function getSpeakStringNotifyPlan(volume: TalkVolume): SpeakStringNotifyPlan {
  switch(volume){
    case TalkVolume.TALK:
      return { range: 1000, needsSight: false, notifyArea: true, notifyParty: true };
    case TalkVolume.WHISPER:
      return { range: 3, needsSight: false, notifyArea: true, notifyParty: true };
    case TalkVolume.SHOUT:
      return { range: 250, needsSight: false, notifyArea: true, notifyParty: true };
    case TalkVolume.SILENT_TALK:
      return { range: 35, needsSight: true, notifyArea: true, notifyParty: true };
    case TalkVolume.SILENT_SHOUT:
      return { range: 1000, needsSight: false, notifyArea: true, notifyParty: true };
    default:
      return { range: 5, needsSight: false, notifyArea: false, notifyParty: false };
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

type Listener = {
  isDead?: () => boolean;
  isListening?: boolean;
  heardStrings: { speaker: unknown; string: string }[];
  listeningPatterns: { pattern: string; number: number }[];
  onDialog(speaker: unknown, patternNumber: number, conversation: undefined, matched: string[]): boolean;
};

/**
 * Take the oldest heard line and run the object's dialog script for the first
 * pattern it matches. A line that matches nothing is dropped.
 */
export function matchNextHeardString(listener: Listener): void {
  if(!listener.isListening || !listener.heardStrings.length || listener.isDead?.()) return;
  const heard = drainHeardStringHead(listener.heardStrings);
  for(const { pattern, number } of listener.listeningPatterns){
    const result = testStringAgainstPattern(pattern, heard.string);
    if(!result.matched) continue;
    listener.onDialog(heard.speaker, number, undefined, result.substrings);
    return;
  }
}

/**
 * After matching (or failing to match) a heard shout, always drain the head so
 * unmatched strings cannot stall later patterns.
 */
export function drainHeardStringHead<T>(heardStrings: T[]): T | undefined {
  if(!heardStrings.length) return undefined;
  return heardStrings.shift();
}
