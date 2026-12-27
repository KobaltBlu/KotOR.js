import { AttackResult } from "@core/enums/combat/AttackResult";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { FeebackMessageColor } from "@engine/enums/engine/FeedbackMessageColor";
import type { TalentFeat } from "@engine/talents";
import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { GameState } from "@engine/runtime/GameState";
import { formatTlkWithCustoms, tlkText } from "@engine/world/tlkTokens";

/**
 * Lines of the Messages screen that explain a fight: what was rolled, what
 * was done and why something had no effect.
 */

/** The kind both games store with every line of these lists. */
export const LOG_LINE_TYPE = 128;
/** The party hears about a fight from this far, in metres. */
const PARTY_LOG_RANGE = 30;
/** Damage of the 15 channels a hit is made of. */
const CHANNEL_COUNT = 15;

/** One piece of a breakdown: the text and what goes in its blanks. */
export type LogPart = [strRef: number, ...values: (string | number)[]];

/** What fills a blank of a numbered message; an object stands for its name. */
export type LogValue = string | number | GameObject;

/** How an attack was rolled, kept until the blow lands. */
export interface AttackLog {
  feat?: TalentFeat;
  roll: number;
  modifier: number;
  offHand: boolean;
  natural20: boolean;
  natural1: boolean;
  attackParts: LogPart[];
  threat?: { required: number; total: number; confirmed: boolean };
  defenseParts: LogPart[];
  damage: DamageLog;
  deflection?: { total: number; parts: LogPart[] };
  /** What the hit tries to do to the victim: a state, and whether it takes. */
  state?: { type: number; result: StateResult };
  /** Messages that wait for the attack to land. */
  waiting: WaitingMessage[];
}

/** A message in the form both games keep it in while it waits. */
export interface FeedbackData {
  messageType: number;
  intList: number[];
  floatList?: number[];
  /** Ids of the objects it names. */
  objectList: number[];
}

interface WaitingMessage {
  data: FeedbackData;
  /** Who hears of it, when that creature is the player's. */
  readers: (GameObject | undefined)[];
  send: () => void;
}

/** Which side of an attack hears a waiting message; a saving throw is told in its own way. */
export const FeedbackMessageType = {
  BOTH: 0,
  SAVING_THROW: 1,
  ATTACKER: 3,
  DEFENDER: 4,
} as const;

export interface DamageLog {
  critMultiplier: number;
  /** Weapon dice and elemental bonuses, by damage channel. */
  channels: number[];
  /** The weapon's own dice, already in its channel. */
  dice: number;
  strength: number;
  specialization: number;
  bonus: number;
  /** TSL: physical damage bonuses from effects. */
  misc: number;
  sneak: number;
}

export enum StateResult {
  APPLIED = 0,
  WAS_NOT = 1,
  RESISTED = 2,
}

const Str = {
  UNKNOWN_NAME: 0,
  UNKNOWN_NAME_TSL: 0x289,
  SUCCESS: 0x570,
  FAILURE: 0x571,
  DAMAGED: 0x57a,
  DAMAGES: 0x57b,
  SAVING_THROW: 0x57e,
  KILLED: 0x57f,
  SKILL_CHECK: 0x580,
  AUTOMATIC_HIT: 0xa596,
  AUTOMATIC_MISS: 0xa597,
  MAIN_HAND: 0xa54a,
  OFF_HAND: 0xa54b,
  ROLL: 0xa54c,
  STRENGTH: 0xa4aa,
  BONUS_DAMAGE: 0xa4ab,
  SNEAK_DAMAGE: 0xa4ac,
  SPECIALIZATION: 0xa57b,
  CRITICAL_TIMES: 0xa592,
  SAVE_BASE: 0xa593,
  SAVE_MODIFIER: 0xa594,
  ATTACK_BREAKDOWN: 0xa4a2,
  THREAT_BREAKDOWN: 0xa4a4,
  DEFENSE_BREAKDOWN: 0xa4a5,
  DAMAGE_BREAKDOWN: 0xa4a6,
  EFFECT_BREAKDOWN: 0xa4ad,
  DEFLECTION_BREAKDOWN: 0xa5b1,
  MISC_DAMAGE_TSL: 0x1bc74,
  FORCE_RESISTED: 0x96c6,
  FORCE_RESIST_BREAKDOWN: 0xa423,
  POISON: 0xa3ae,
  POISONED: 0xbb01,
  STEALTH_SPOTTED: 0x9487,
  STEALTH_BREAKDOWN: 0xa48a,
  AWARENESS_BREAKDOWN: 0xa48b,
  MINE_SPOTTED: 0xa494,
  USES: 0x7e24,
  FORCE_SPENT: 0xa416,
  COST_CHANGE: 0xa418,
  COST_CHANGE_TSL: 0x2011c,
  VITALITY_SPENT_TSL: 0xbd43,
} as const;

/** The pieces of an attack roll, in the words of the talk table. */
export const AttackPart = {
  BASE: 0xa598,
  TWO_WEAPONS: 0xa55d,
  SMALL_OFF_HAND: 0xa55e,
  FEAT: 0xa54e,
  CLOSE_RANGE: 0xa55a,
  MELEE_ON_RANGED: 0xa54d,
  STRENGTH: 0xa4aa,
  DEXTERITY: 0xa587,
  WEAPON_FOCUS: 0xa55b,
  DUAL_STRIKE_TSL: 0xbc49,
  PLAYER_CHARISMA_TSL: 0x1eee6,
  EFFECTS: 0xa55c,
} as const;

/** The pieces of a Defense total. */
export const DefensePart = {
  ARMOR: 0xa562,
  DEXTERITY: 0xa563,
  CLASS: 0xa564,
  NATURAL: 0xa565,
  EFFECTS: 0xa566,
  FEAT: 0xa567,
  DEBILITATED: 0xa5bb,
} as const;

/** What moves a look for someone in stealth, in the order the log names them. */
const SpotPart = {
  STANDING_STILL: 0xa48d,
  DISTANCE: 0xa48e,
  BEHIND: 0xa48f,
  COMBAT: 0xa491,
} as const;

/** The pieces of a deflection roll. */
export const DeflectionPart = {
  ROLL: 0xa54c,
  FEAT: 0xa54e,
  BASE: 0xa5b3,
  ITEMS: 0xa67c,
} as const;

/** Text of a state, and of its "is not" form 0x29 further on. */
const STATE_TEXT: Readonly<Record<number, number>> = {
  1: 0xa42f, 2: 0xa433, 3: 0xa434, 4: 0xa430, 5: 0xa435,
  6: 0xa436, 7: 0xa431, 8: 0xa438, 9: 0xa432, 10: 0xa437,
};
const STATE_IMMUNE_OFFSET = 0x29;
/** TSL names these too. */
const STATE_TEXT_TSL: Readonly<Record<number, number>> = {
  14: 0xbc32, 15: 0xbd9d, 16: 0xa42f, 18: 0x1bc7e, 19: 0x1e582,
};

/** Word for each damage channel; the first three share one. */
const CHANNEL_TEXT = [
  0x58f, 0x58f, 0x58f, 0x58e, 0x5a0, 0x5a1, 0x5a2, 0x5a3, 0x5a4, 0x5a5, 0x5a6, 0x5a7, 0x5a8,
];

/** Poison is a kind of damage of its own, past the channels. */
const POISON_FLAG = 0x2000;

const isTSL = () => GameState.GameKey === GameEngineType.TSL;

export function createAttackLog(): AttackLog {
  return {
    roll: 0, modifier: 0, offHand: false, natural20: false, natural1: false,
    attackParts: [], defenseParts: [], damage: createDamageLog(), waiting: [],
  };
}

export function createDamageLog(): DamageLog {
  return {
    critMultiplier: 0, channels: new Array(CHANNEL_COUNT).fill(0),
    dice: 0, strength: 0, specialization: 0, bonus: 0, misc: 0, sneak: 0,
  };
}

/** Name of an object as the log shows it. */
export function logName(object: GameObject | undefined): string {
  let name = '';
  try{
    name = object?.getName?.() || '';
  }catch{
    name = '';
  }
  return name || tlkText(isTSL() ? Str.UNKNOWN_NAME_TSL : Str.UNKNOWN_NAME);
}

/** Add a line. TSL keeps fights in a list of their own; K1 has only the one. */
export function postLogLine(message: string, options: { highlight?: boolean; combat?: boolean } = {}){
  if(!message) return;
  const color = options.highlight ? FeebackMessageColor.ATTACK : FeebackMessageColor.INFO;
  if(options.combat && isTSL()){
    GameState.PartyManager?.AddCombatMessage?.(message, color, LOG_LINE_TYPE);
    return;
  }
  GameState.FeedbackMessageManager?.AddMessage?.(message, color, LOG_LINE_TYPE);
}

function leader(): Creature | undefined {
  return GameState.PartyManager?.getCurrentPlayer?.();
}

/** Whether something this creature is part of is told to the player. */
export function reachesParty(creature: GameObject | undefined, range = PARTY_LOG_RANGE): boolean {
  const player = leader();
  if(!creature || !player) return false;
  if(creature === player) return true;
  const faction = (creature as Creature).faction;
  if(
    !GameState.PartyManager.party?.includes(creature as Creature) &&
    !(faction && faction === player.faction)
  ){
    return false;
  }
  if(creature.area !== player.area) return false;
  return creature.position.distanceToSquared(player.position) <= range * range;
}

/** The attack being worked out; what it causes is told once it lands. */
let attackInProgress: AttackLog | undefined;

/** Work out an attack, holding back every message it causes until it lands. */
export function duringAttack(log: AttackLog, resolve: () => void){
  const outer = attackInProgress;
  attackInProgress = log;
  try{
    resolve();
  }finally{
    attackInProgress = outer;
  }
}

function deliver(message: WaitingMessage){
  if(attackInProgress) attackInProgress.waiting.push(message);
  else message.send();
}

const FEEDBACK_IMMUNITY = 0x3e;
const FEEDBACK_ABILITY_REDUCED = 0x8e;
const ABILITY_NAMES = [0xd3, 0xd4, 0xd5, 0xd7, 0xd6, 0xd8];

function playerReads(readers: (GameObject | undefined)[]): boolean {
  const player = leader();
  return !!player && readers.includes(player);
}

function showNumbered(readers: (GameObject | undefined)[], id: number, customs: LogValue[]){
  if(!playerReads(readers)) return;
  let texts = customs.map((value) => typeof value === 'object' ? logName(value) : String(value));
  // Its text names the kind of damage, given by its flags, but not the amount.
  if(id === FEEDBACK_IMMUNITY){
    texts = [texts[0], typeof customs[2] === 'number' ? damageWord(customs[2]) : texts[2]];
  }
  GameState.FeedbackMessageManager?.SendFeedbackMessage?.(id, texts);
}

function sendNumbered(readers: (GameObject | undefined)[], id: number, customs: LogValue[]){
  deliver({
    data: {
      messageType: FeedbackMessageType.BOTH,
      intList: [id, ...customs.filter((value): value is number => typeof value === 'number')],
      objectList: customs.filter((value): value is GameObject => typeof value === 'object').map((object) => object.id),
    },
    readers,
    send: () => showNumbered(readers, id, customs),
  });
}

/** A numbered message goes only to the creature the player controls. */
export function sendFeedbackTo(creature: GameObject | undefined, id: number, customs: LogValue[] = []){
  if(creature) sendNumbered([creature], id, customs);
}

/** The same message to both sides of something; each player character reads it once. */
export function sendFeedbackToBoth(
  first: GameObject | undefined, second: GameObject | undefined, id: number, customs: LogValue[] = []
){
  sendNumbered([first, second], id, customs);
}

function showAbilityReduced(
  readers: (GameObject | undefined)[], victim: LogValue, ability: number, amount: number, seconds: number
){
  if(!playerReads(readers)) return;
  showNumbered(readers, FEEDBACK_ABILITY_REDUCED, [
    victim, tlkText(ABILITY_NAMES[ability] ?? 0), amount, Math.trunc(seconds),
  ]);
}

/** A hit took points off an ability for a while. */
export function logAbilityReduced(
  victim: GameObject, attacker: GameObject, ability: number, amount: number, seconds: number
){
  const readers = [victim, attacker];
  deliver({
    data: {
      messageType: FeedbackMessageType.BOTH,
      intList: [FEEDBACK_ABILITY_REDUCED, ability, amount],
      floatList: [seconds],
      objectList: [victim.id],
    },
    readers,
    send: () => showAbilityReduced(readers, victim, ability, amount, seconds),
  });
}

/**
 * Hand over the messages that wait for a shot to land, each to be told after
 * its flight. They wait in the module's queue, which a save keeps.
 */
export function queueWaitingFeedback(
  log: AttackLog, attacker: GameObject, defender: GameObject | undefined, flightMs: number
){
  const module = GameState.module;
  if(!defender || flightMs <= 0 || !module) return;
  const due = module.timeManager.getFutureTimeFromSeconds(Math.floor(flightMs) / 1000);
  for(const { data, readers } of log.waiting.splice(0)){
    const event = new GameState.GameEventFactory.EventFeedbackMessage();
    event.messageType = data.messageType;
    if(data.messageType === FeedbackMessageType.BOTH && !readers.includes(defender)){
      event.messageType = FeedbackMessageType.ATTACKER;
    }else if(data.messageType === FeedbackMessageType.BOTH && !readers.includes(attacker)){
      event.messageType = FeedbackMessageType.DEFENDER;
    }
    event.intList = data.intList;
    event.floatList = data.floatList ?? [];
    event.objectList = data.objectList;
    event.setCaller(attacker);
    event.setObject(defender);
    event.setDay(due.pauseDay);
    event.setTime(due.pauseTime);
    module.addEvent(event);
  }
}

/** Tell a message that waited in the queue. Something other than a creature hears nothing itself. */
export function tellQueuedFeedback(
  data: FeedbackData, attacker: GameObject | undefined, defender: GameObject | undefined
){
  const objectOf = (id: number): GameObject | undefined => GameState.GameObjectManager.GetObjectById(id);
  if(data.messageType === FeedbackMessageType.SAVING_THROW){
    const [kind, , roll, modifier, base, dc, creatureId] = data.intList;
    showSavingThrow([defender, attacker], objectOf(creatureId), { kind, roll, base, modifier, dc });
    return;
  }

  const [id, ...values] = data.intList;
  if(id === undefined) return;
  const readers =
    data.messageType === FeedbackMessageType.ATTACKER ? [attacker] :
    data.messageType === FeedbackMessageType.DEFENDER ? [defender] : [defender, attacker];
  const customs: LogValue[] = [...data.objectList.map((object) => logName(objectOf(object))), ...values];
  if(id === FEEDBACK_ABILITY_REDUCED){
    showAbilityReduced(readers, customs[0], values[0], values[1], data.floatList?.[0] ?? 0);
    return;
  }
  showNumbered(readers, id, customs);
}

const format = (part: LogPart): string => formatTlkWithCustoms(part[0], part.slice(1).map(String));

/** Word for the kind of damage these flags stand for, without an amount. */
export function damageWord(flags: number): string {
  for(let i = 0; i < CHANNEL_TEXT.length; i++){
    if(flags & (1 << i)) return formatTlkWithCustoms(CHANNEL_TEXT[i], ['']);
  }
  return flags & POISON_FLAG ? formatTlkWithCustoms(Str.POISON, ['']) : '';
}

/** "energy 12", "fire 4": every channel in use, the physical three as one. */
function damageWords(channels: number[], inUse: (value: number) => boolean): { channel: number; text: string }[] {
  const words: { channel: number; text: string }[] = [];
  let physical = -1;
  for(let i = 0; i < 3; i++){
    if((channels[i] ?? -1) >= 0) physical = Math.max(0, physical) + channels[i];
  }
  if(inUse(physical)) words.push({ channel: 0, text: format([CHANNEL_TEXT[0], physical]) });
  for(let i = 3; i < CHANNEL_TEXT.length; i++){
    const value = channels[i] ?? -1;
    if(inUse(value)) words.push({ channel: i, text: format([CHANNEL_TEXT[i], value]) });
  }
  return words;
}

/**
 * Someone or something was hurt.
 * @param channels damage by channel; those below 0 took no part
 */
export function logDamage(
  victim: GameObject, damager: GameObject | undefined, channels: number[], total: number, victimIsCreature: boolean
){
  if(!(victimIsCreature && reachesParty(victim)) && !reachesParty(damager)) return;
  let message = damager
    ? format([Str.DAMAGES, logName(damager), logName(victim), total])
    : format([Str.DAMAGED, logName(victim), '', total]);
  const words = damageWords(channels, (value) => value > -1).map((word) => word.text);
  if(words.length) message += ` (${words.join(' ')})`;
  postLogLine(message, { combat: true });
}

/** Experience for a kill, told to the party of whoever did it. */
export function logKill(victim: GameObject, killer: GameObject | undefined, experience: number){
  const teller = killer ?? leader();
  if(!reachesParty(teller)) return;
  postLogLine(format([Str.KILLED, logName(teller), logName(victim), Math.trunc(experience)]), { combat: true });
}

export interface SavingThrowLog {
  kind: number;
  /** What it was made against (poison, fire and so on). */
  against?: number;
  roll: number;
  base: number;
  modifier: number;
  dc: number;
}

const SAVE_TEXT: Readonly<Record<number, number>> = { 1: 0x55f, 2: 0x55e, 3: 0x560 };

/**
 * A saving throw. Shown when the player's creature made it or when it was
 * made against that creature.
 * @param kind 1 fortitude, 2 reflex, 3 will
 */
export function logSavingThrow(
  creature: GameObject, versus: GameObject | undefined,
  save: SavingThrowLog
){
  const readers = [creature, versus];
  deliver({
    data: {
      messageType: FeedbackMessageType.SAVING_THROW,
      intList: [save.kind, save.against ?? 0, save.roll, save.modifier, save.base, save.dc, creature.id],
      objectList: [],
    },
    readers,
    send: () => showSavingThrow(readers, creature, save),
  });
}

function showSavingThrow(readers: (GameObject | undefined)[], creature: GameObject | undefined, save: SavingThrowLog){
  if(!playerReads(readers)) return;
  const total = save.roll + save.base + save.modifier;
  const parts =
    (save.base ? format([Str.SAVE_BASE, save.base]) : '') +
    (save.modifier ? format([Str.SAVE_MODIFIER, save.modifier]) : '');
  postLogLine(format([
    Str.SAVING_THROW, logName(creature), tlkText(SAVE_TEXT[save.kind] ?? 0),
    tlkText(total < save.dc ? Str.FAILURE : Str.SUCCESS), total, save.roll, parts, save.dc,
  ]), { combat: true });
}

/** A skill check by the player's creature: `skill` and `rankName` are talk table ids. */
export function skillCheckLine(
  creature: GameObject | undefined,
  check: { skill: number; rankName: number; roll: number; rank: number; dc: number; succeeded: boolean }
): string {
  return format([
    Str.SKILL_CHECK, logName(creature), tlkText(check.succeeded ? Str.SUCCESS : Str.FAILURE), tlkText(check.skill),
    check.roll + check.rank, check.roll, check.rank < 0 ? '-' : '+', tlkText(check.rankName), Math.abs(check.rank), check.dc,
  ]);
}

/** Someone near the player used a power, or an item that holds one. */
export function logPowerUsed(
  caster: GameObject,
  power: { name?: number },
  options: { itemName?: string; baseCost?: number; cost?: number; vitality?: number } = {}
){
  const player = leader();
  if(!player || caster.area !== player.area) return;
  if(caster.position.distanceToSquared(player.position) > PARTY_LOG_RANGE * PARTY_LOG_RANGE) return;
  let message = format([Str.USES, logName(caster), options.itemName ?? tlkText(power.name ?? 0)]);
  const cost = options.cost ?? 0;
  if(cost){
    const base = options.baseCost ?? cost;
    const change = `${cost < base ? '-' : '+'} ${Math.abs(cost - base)}`;
    const word = tlkText(isTSL() ? Str.COST_CHANGE_TSL : Str.COST_CHANGE);
    message += ` ${tlkText(Str.FORCE_SPENT)} ${cost} (${base} ${change} ${word})`;
  }
  if(options.vitality && isTSL()) message += ` ${tlkText(Str.VITALITY_SPENT_TSL)} ${options.vitality}`;
  postLogLine(message, { highlight: true, combat: true });
}

/** `target` resisted a Force power. The player reads it as its caster or its target, with the roll behind it. */
export function logForceResisted(
  target: GameObject, caster: GameObject, check: { roll: number; level: number; resistance: number }
){
  const player = leader();
  if(!player || (target !== player && caster !== player)) return;
  postLogLine(format([Str.FORCE_RESISTED, logName(target)]), { combat: true });
  postLogLine(format([
    Str.FORCE_RESIST_BREAKDOWN, logName(caster), check.roll, check.level, logName(target), check.resistance,
  ]), { combat: true });
}

/** A poison took hold. `poisonName` is a talk table id. */
export function logPoisoned(creature: GameObject, poisonName: number){
  if(!reachesParty(creature)) return;
  postLogLine(format([Str.POISONED, logName(creature), tlkText(poisonName)]), { combat: true });
}

/** Someone in the party, however far off, notices a mine. */
export function logMineSpotted(finder: Creature, mine: GameObject, check: { roll: number; skill: number; dc: number }){
  if(!reachesParty(finder, Infinity)) return;
  const name = logName(finder);
  const total = check.roll + check.skill;
  postLogLine(format([Str.MINE_SPOTTED, name, logName(mine), total, check.dc]), { highlight: true });
  postLogLine(format([Str.AWARENESS_BREAKDOWN, name, total, check.roll, check.skill]));
}

export interface StealthSpotCheck {
  roll: number;
  awareness: number;
  standingStill: number;
  distance: number;
  behind: number;
  combat: number;
  hideRoll: number;
  stealth: number;
  targetStandingStill: number;
}

/** Someone in stealth is seen. TSL says nothing of it, nor does KotOR of a companion. */
export function logStealthSpotted(observer: Creature, target: Creature, check: StealthSpotCheck){
  const player = leader();
  if(isTSL() || !player || (observer !== player && target !== player)) return;
  const awareness = check.roll + check.awareness + check.standingStill + check.distance + check.behind + check.combat;
  const stealth = check.hideRoll + check.stealth + check.targetStandingStill;
  const [seer, hidden] = [logName(observer), logName(target)];
  const parts = (list: LogPart[]) => list.filter(([, value]) => value !== 0).map((part) => ` + ${format(part)}`).join('');
  postLogLine(format([Str.STEALTH_SPOTTED, seer, hidden, awareness, stealth]), { highlight: true });
  postLogLine(format([Str.AWARENESS_BREAKDOWN, seer, awareness, check.roll, check.awareness]) + parts([
    [SpotPart.STANDING_STILL, check.standingStill],
    [SpotPart.DISTANCE, check.distance],
    [SpotPart.BEHIND, check.behind],
    [SpotPart.COMBAT, check.combat],
  ]));
  postLogLine(format([Str.STEALTH_BREAKDOWN, hidden, stealth, check.hideRoll, check.stealth]) + parts([
    [SpotPart.STANDING_STILL, check.targetStandingStill],
  ]));
}

/** "is stunned", or "is not stunned" when the victim is immune. */
export function stateText(type: number, immune: boolean): string {
  const known = STATE_TEXT[type];
  if(known !== undefined) return tlkText(known + (immune ? STATE_IMMUNE_OFFSET : 0));
  const tsl = isTSL() ? STATE_TEXT_TSL[type] : undefined;
  return tsl !== undefined ? tlkText(tsl) : '';
}

const joinParts = (parts: LogPart[]): string =>
  parts.filter((part) => part[part.length - 1] !== 0).map(format).join('');

export function attackBreakdown(log: AttackLog): string {
  let message = format([
    Str.ATTACK_BREAKDOWN, tlkText(log.offHand ? Str.OFF_HAND : Str.MAIN_HAND), log.roll + log.modifier,
  ]) + format([Str.ROLL, log.roll]);
  if(log.natural20) message += ` ${tlkText(Str.AUTOMATIC_HIT)}`;
  else if(log.natural1) message += ` ${tlkText(Str.AUTOMATIC_MISS)}`;
  return message + joinParts(log.attackParts);
}

export function threatBreakdown(log: AttackLog, defense: number): string {
  if(!log.threat) return '';
  return format([
    Str.THREAT_BREAKDOWN, log.roll, log.threat.required,
    tlkText(log.threat.confirmed ? Str.SUCCESS : Str.FAILURE), log.threat.total, defense,
  ]);
}

export function defenseBreakdown(log: AttackLog, defense: number): string {
  return defense ? format([Str.DEFENSE_BREAKDOWN, defense]) + joinParts(log.defenseParts) : '';
}

export function damageBreakdown(damage: DamageLog, total: number): string {
  if(total <= 0) return '';
  let text = '';
  for(const { channel, text: word } of damageWords(damage.channels, (value) => value > 0)){
    if(!text) text = word;
    // Physical and energy damage lead, the rest follows.
    else if(channel < 3 || channel === 12) text = `${word} + ${text}`;
    else text += ` + ${word}`;
  }
  if(damage.strength) text += ` ${format([Str.STRENGTH, damage.strength])}`;
  if(damage.specialization) text += ` ${format([Str.SPECIALIZATION, damage.specialization])}`;
  if(damage.bonus > 0) text += ` + ${format([Str.BONUS_DAMAGE, damage.bonus])}`;
  if(damage.misc && isTSL()) text += ` + ${format([Str.MISC_DAMAGE_TSL, damage.misc])}`;
  if(damage.sneak > 0) text += ` + ${format([Str.SNEAK_DAMAGE, damage.sneak])}`;
  const critical = damage.critMultiplier > 0 ? format([Str.CRITICAL_TIMES, damage.critMultiplier]) : '';
  return format([Str.DAMAGE_BREAKDOWN, `${critical}${total}`, text]);
}

const STATE_RESULT_TEXT: Readonly<Record<StateResult, number>> = {
  [StateResult.APPLIED]: 0xa4ae,
  [StateResult.WAS_NOT]: 0xa4af,
  [StateResult.RESISTED]: 0xa4b0,
};

function stateBreakdown(log: AttackLog, defender: GameObject | undefined): string {
  if(!log.state || log.state.result === StateResult.WAS_NOT) return '';
  const text = stateText(log.state.type, false);
  if(!text) return '';
  return `${tlkText(Str.EFFECT_BREAKDOWN)} ${format([STATE_RESULT_TEXT[log.state.result], logName(defender), text])}`;
}

function deflectionBreakdown(
  log: AttackLog, result: AttackResult, attackTotal: number, defender: GameObject | undefined
): string {
  const deflection = log.deflection;
  if(!deflection?.total || result < AttackResult.PARRIED || result > AttackResult.REFLECTED) return '';
  return format([
    Str.DEFLECTION_BREAKDOWN, logName(defender), deflection.total, joinParts(deflection.parts), attackTotal,
  ]);
}

/**
 * Tell the player how an attack was worked out, once it lands: the summary,
 * then each breakdown, then the messages that waited for it.
 */
export function logAttack(input: {
  attacker: Creature;
  defender: GameObject | undefined;
  defenderIsCreature: boolean;
  summary: () => string;
  log: AttackLog;
  result: AttackResult;
  attackTotal: number;
  defense: number;
  damage: number;
}){
  const { attacker, defender, log } = input;
  const attackerHeard = reachesParty(attacker);
  const defenderHeard = input.defenderIsCreature && reachesParty(defender);
  for(const heard of [attackerHeard, defenderHeard]){
    if(heard) postLogLine(input.summary(), { highlight: true, combat: true });
  }

  if(attackerHeard){
    for(const line of [
      attackBreakdown(log),
      threatBreakdown(log, input.defense),
      defenseBreakdown(log, input.defense),
      damageBreakdown(log.damage, input.damage),
      stateBreakdown(log, defender),
      deflectionBreakdown(log, input.result, input.attackTotal, defender),
    ]){
      postLogLine(line, { combat: true });
    }
  }
  for(const message of log.waiting.splice(0)) message.send();
}
