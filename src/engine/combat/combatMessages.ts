import { GameState } from "@engine/runtime/GameState";
import { GameEngineType } from "@core/enums/engine/GameEngineType";

/** What the status line over the action queue can say about the controlled character. */
export enum CombatMessage {
  Engaged = 0,
  Moving = 1,
  Closing = 2,
  Blocked = 3,
  Debilitated = 4,
}

/** Seconds "path blocked" stays up; nothing replaces it meanwhile. */
const BLOCKED_HOLD_SECONDS = 2.5;
const NO_HOLD = -1;
/** Movement input below this counts as standing still. */
const MOVING_INPUT = 0.25;
/** An approach shorter than this (squared, metres) isn't announced. */
const CLOSING_DISTANCE_SQ = 0.25;

const STRREF_ENGAGED_K1 = 48208;
const STRREF_ENGAGED_TSL = 111303;
const STRREF: Record<CombatMessage, number> = {
  [CombatMessage.Engaged]: STRREF_ENGAGED_K1,
  [CombatMessage.Moving]: 42476,
  [CombatMessage.Closing]: 42477,
  [CombatMessage.Blocked]: 47859,
  [CombatMessage.Debilitated]: 47915,
};

type Rgb = readonly [number, number, number];
const COLOR_K1: Record<CombatMessage, Rgb> = {
  [CombatMessage.Engaged]: [0.74, 0.11, 0],
  [CombatMessage.Moving]: [0.28, 0.92, 0.11],
  [CombatMessage.Closing]: [0, 0.66, 0.98],
  [CombatMessage.Blocked]: [0.95, 0, 0.85],
  [CombatMessage.Debilitated]: [0.98, 0.45, 0],
};
/** TSL writes every message in one colour. */
const COLOR_TSL: Rgb = [0.7, 0.7, 0.6];

/** The parts of a creature the status line looks at. */
export type CombatMessageCreature = {
  clientCombatMode?: boolean;
  position?: { x: number; y: number; z: number };
  playerControl?: { axisForward: number; axisRight: number };
  isDead?: () => boolean;
  isDebilitated?: () => boolean;
  canLevelUp?: () => boolean;
};

/** What the line says now, and how long it is held. */
export const combatMessageLine = {
  message: CombatMessage.Engaged,
  holdTimer: NO_HOLD,
};

/** Each party member's own message, shown when that member is controlled. */
let memberMessages = new WeakMap<object, CombatMessage>();

const isTSL = () => GameState.GameKey === GameEngineType.TSL;
const controlled = () => GameState.PartyManager?.getCurrentPlayer?.() as CombatMessageCreature | undefined;

export function getMemberCombatMessage(creature: object): CombatMessage {
  return memberMessages.get(creature) ?? CombatMessage.Engaged;
}

/**
 * Put a message on the line. A held message can't be replaced, and nothing
 * about movement is shown while the game is auto-paused.
 */
export function showCombatMessage(message: CombatMessage): void {
  if(combatMessageLine.holdTimer !== NO_HOLD) return;
  if(message === CombatMessage.Moving || message === CombatMessage.Closing || message === CombatMessage.Blocked){
    if(GameState.AutoPauseManager?.AutoPaused) return;
  }
  if(message === CombatMessage.Blocked) combatMessageLine.holdTimer = BLOCKED_HOLD_SECONDS;
  combatMessageLine.message = message;
}

/** Give a party member a message; the controlled character's shows at once. */
export function setMemberCombatMessage(creature: CombatMessageCreature | undefined, message: CombatMessage): void {
  if(!creature || !(GameState.PartyManager?.party as unknown[])?.includes(creature)) return;
  memberMessages.set(creature, message);
  if(creature === controlled()) showCombatMessage(message);
}

/** A party member has to walk to its target before it can act. */
export function noteCombatApproach(
  creature: CombatMessageCreature | undefined,
  target: { x: number; y: number; z: number } | undefined,
): void {
  if(!creature?.position || !target) return;
  const dx = target.x - creature.position.x;
  const dy = target.y - creature.position.y;
  const dz = target.z - creature.position.z;
  if(dx * dx + dy * dy + dz * dz > CLOSING_DISTANCE_SQ){
    setMemberCombatMessage(creature, CombatMessage.Closing);
  }
}

/** The controlled character found no way around the creature in its path. */
export function noteCombatPathBlocked(creature: CombatMessageCreature | undefined): void {
  if(creature && creature === controlled()) showCombatMessage(CombatMessage.Blocked);
}

/** Drop a held message, as when the combat display closes. */
export function releaseCombatMessage(): void {
  combatMessageLine.holdTimer = NO_HOLD;
}

/** A target action picked outside combat mode starts the line afresh. */
export function startCombatMessage(): void {
  releaseCombatMessage();
  showCombatMessage(CombatMessage.Engaged);
}

export function resetCombatMessages(): void {
  memberMessages = new WeakMap();
  combatMessageLine.message = CombatMessage.Engaged;
  releaseCombatMessage();
}

/** Once a frame: movement input, the party's condition and the hold timer. */
export function updateCombatMessage(delta: number): void {
  const leader = controlled();
  if(!leader) return;

  if(leader.clientCombatMode){
    const { axisForward = 0, axisRight = 0 } = leader.playerControl ?? {};
    if(Math.max(Math.abs(axisForward), Math.abs(axisRight)) >= MOVING_INPUT){
      setMemberCombatMessage(leader, CombatMessage.Moving);
    }else if(getMemberCombatMessage(leader) === CombatMessage.Moving){
      setMemberCombatMessage(leader, CombatMessage.Engaged);
    }
    const own = getMemberCombatMessage(leader);
    if(own !== CombatMessage.Engaged) showCombatMessage(own);
  }

  const party = (GameState.PartyManager.party ?? []) as CombatMessageCreature[];
  for(let i = 0; i < party.length; i++){
    const member = party[i];
    if(member.isDead?.() || member.canLevelUp?.()) continue;
    if(member.isDebilitated?.()){
      if(i === 0) showCombatMessage(CombatMessage.Debilitated);
    }else if(combatMessageLine.message === CombatMessage.Debilitated){
      showCombatMessage(CombatMessage.Engaged);
    }
  }

  if(combatMessageLine.holdTimer !== NO_HOLD){
    combatMessageLine.holdTimer -= delta;
    if(combatMessageLine.holdTimer <= 0){
      releaseCombatMessage();
      setMemberCombatMessage(leader, CombatMessage.Engaged);
    }
  }
}

export function getCombatMessageStrRef(message: CombatMessage = combatMessageLine.message): number {
  if(message === CombatMessage.Engaged && isTSL()) return STRREF_ENGAGED_TSL;
  return STRREF[message];
}

export function getCombatMessageColor(message: CombatMessage = combatMessageLine.message): Rgb {
  return isTSL() ? COLOR_TSL : COLOR_K1[message];
}

/** A held message fades over the second half of its time. */
export function getCombatMessageOpacity(): number {
  if(combatMessageLine.holdTimer === NO_HOLD) return 1;
  return Math.min(1, 2 * combatMessageLine.holdTimer / BLOCKED_HOLD_SECONDS);
}
