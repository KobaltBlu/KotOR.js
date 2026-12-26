import { GameEffectSetStateType } from "@core/enums/effects/GameEffectSetStateType";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { TwoDAManager } from "@core/managers/TwoDAManager";
import { sendFeedbackToBoth } from "@engine/combat/combatLog";
import type { EffectLink } from "@engine/effects/EffectLink";
import type { GameEffect } from "@engine/effects/GameEffect";
import { hasImmunityType } from "@engine/effects/hasteSlow";
import { isCreature } from "@engine/module/guards/isCreature";
import type { Creature } from "@engine/module/creature/Creature";
import { GameState } from "@engine/runtime/GameState";

/** gameeffects.2da row of each effect that an immunity can stop. */
const EFFECT_ROWS: Readonly<Partial<Record<GameEffectType, number>>> = {
  [GameEffectType.EffectEntangle]: 1,
  [GameEffectType.EffectPoison]: 2,
  [GameEffectType.EffectAbilityDecrease]: 3,
  [GameEffectType.EffectAttackDecrease]: 4,
  [GameEffectType.EffectDamageDecrease]: 5,
  [GameEffectType.EffectDamageImmunityDecrease]: 6,
  [GameEffectType.EffectACDecrease]: 7,
  [GameEffectType.EffectMovementSpeedDecrease]: 8,
  [GameEffectType.EffectSavingThrowDecrease]: 9,
  [GameEffectType.EffectForceResistanceDecrease]: 10,
  [GameEffectType.EffectSkillDecrease]: 11,
  [GameEffectType.EffectBlasterDeflectionDecrease]: 12,
  [GameEffectType.EffectDamageForcePoints]: 14,
  [GameEffectType.EffectPsychicStatic]: 16,
  [GameEffectType.EffectLightSaberThrow]: 17,
  [GameEffectType.EffectDeath]: 20,
};

const STATE_ROWS: Readonly<Record<number, number>> = {
  [GameEffectSetStateType.CUT_SCENE_HORRIFIED]: 13,
  [GameEffectSetStateType.CHOKE]: 15,
  [GameEffectSetStateType.CUT_SCENE_PARALYZE]: 18,
  [GameEffectSetStateType.CUT_SCENE_STUNNED]: 19,
  [GameEffectSetStateType.DROID_STUN]: 21,
  [GameEffectSetStateType.CONFUSED]: 22,
  [GameEffectSetStateType.SLEEP]: 23,
  [GameEffectSetStateType.FRIGHTENED]: 24,
};

const STATE_ROWS_TSL: Readonly<Record<number, number>> = {
  [GameEffectSetStateType.DROID_SCRAMBLE]: 25,
  [GameEffectSetStateType.MIND_TRICK]: 26,
};

/** Message for each immunity type; the others stop an effect without a word. */
const IMMUNITY_MESSAGES: Readonly<Record<number, number>> = {
  1: 0x84, 2: 0x85, 3: 0x7d, 4: 0x80, 6: 0x82, 7: 0x8b, 8: 0x8c, 9: 0x92, 10: 0x90, 11: 0x91, 12: 0x8a,
  13: 0x87, 16: 0x89, 17: 0x8d, 18: 0x88, 28: 0x81, 29: 0x83, 31: 0x7e, 32: 0x7f,
};

function getEffectRow(effect: GameEffect): number | undefined {
  if(effect.type !== GameEffectType.EffectSetState) return EFFECT_ROWS[effect.type];
  const state = effect.getInt(0) | 0;
  return STATE_ROWS[state] ?? (GameState.GameKey === GameEngineType.TSL ? STATE_ROWS_TSL[state] : undefined);
}

/**
 * Whether a creature is immune to an effect or to anything linked to it. The
 * creature and whoever made the effect are told which immunity stopped it.
 */
export function isLinkImmune(creature: Creature, effect: GameEffect | undefined): boolean {
  if(!effect) return false;
  if(effect.type === GameEffectType.EffectLink){
    const { effect1, effect2 } = effect as EffectLink;
    return isLinkImmune(creature, effect1) || isLinkImmune(creature, effect2);
  }

  const row = getEffectRow(effect);
  const table = row === undefined ? undefined : TwoDAManager.datatables?.get('gameeffects');
  if(!table?.rows?.[row]) return false;
  // Past the row's label, the columns follow the immunity types.
  const columns: string[] = table.columns.slice(2);
  const type = columns.findIndex((column, i) => Number(table.rows[row][column]) > 0 && hasImmunityType(creature, i));
  if(type < 0) return false;

  const creator = effect.getCreator?.();
  const message = IMMUNITY_MESSAGES[type];
  if(message) sendFeedbackToBoth(creature, isCreature(creator) ? creator : undefined, message, [creature]);
  return true;
}
