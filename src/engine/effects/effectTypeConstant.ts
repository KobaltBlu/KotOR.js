import { GameEffectNWScriptEffectType as Constant } from "@core/enums/effects/GameEffectNWScriptEffectType";
import { GameEffectSetStateType } from "@core/enums/effects/GameEffectSetStateType";
import { GameEffectType } from "@core/enums/effects/GameEffectType";

/** The EFFECT_TYPE_* constant scripts know each kind of effect by. */
const CONSTANTS: { [type: number]: Constant } = {
  [GameEffectType.EffectDamageResistance]: Constant.EffectDamageResistance,
  [GameEffectType.EffectRegenerate]: Constant.EffectRegenerate,
  [GameEffectType.EffectDamageReduction]: Constant.EffectDamageReduction,
  [GameEffectType.EffectTemporaryHitPoints]: Constant.EffectTemporaryHitPoints,
  [GameEffectType.EffectEntangle]: Constant.EffectEntangle,
  [GameEffectType.EffectDeaf]: Constant.EffectDeaf,
  [GameEffectType.EffectImmunity]: Constant.EffectImmunity,
  [GameEffectType.EffectEnemyAttackBonus]: Constant.EffectEnemyAttackBonus,
  [GameEffectType.EffectArcaneSpellFailure]: Constant.EffectArcaneSpellFailure,
  [GameEffectType.EffectAreaOfEffect]: Constant.EffectAreaOfEffect,
  [GameEffectType.EffectBeam]: Constant.EffectBeam,
  [GameEffectType.EffectPoison]: Constant.EffectPoison,
  [GameEffectType.EffectDisease]: Constant.EffectDisease,
  [GameEffectType.EffectCurse]: Constant.EffectCurse,
  [GameEffectType.EffectSilence]: Constant.EffectSilence,
  [GameEffectType.EffectHaste]: Constant.EffectHaste,
  [GameEffectType.EffectSlow]: Constant.EffectSlow,
  [GameEffectType.EffectAbilityIncrease]: Constant.EffectAbilityIncrease,
  [GameEffectType.EffectAbilityDecrease]: Constant.EffectAbilityDecrease,
  [GameEffectType.EffectAttackIncrease]: Constant.EffectAttackIncrease,
  [GameEffectType.EffectAttackDecrease]: Constant.EffectAttackDecrease,
  [GameEffectType.EffectDamageIncrease]: Constant.EffectDamageIncrease,
  [GameEffectType.EffectDamageDecrease]: Constant.EffectDamageDecrease,
  [GameEffectType.EffectDamageImmunityIncrease]: Constant.EffectDamageImmunityIncrease,
  [GameEffectType.EffectDamageImmunityDecrease]: Constant.EffectDamageImmunityDecrease,
  [GameEffectType.EffectACIncrease]: Constant.EffectACIncrease,
  [GameEffectType.EffectACDecrease]: Constant.EffectACDecrease,
  [GameEffectType.EffectMovementSpeedIncrease]: Constant.EffectMovementSpeedIncrease,
  [GameEffectType.EffectMovementSpeedDecrease]: Constant.EffectMovementSpeedDecrease,
  [GameEffectType.EffectSavingThrowIncrease]: Constant.EffectSavingThrowIncrease,
  [GameEffectType.EffectSavingThrowDecrease]: Constant.EffectSavingThrowDecrease,
  [GameEffectType.EffectForceResistanceIncrease]: Constant.EffectForceResistanceIncrease,
  [GameEffectType.EffectForceResistanceDecrease]: Constant.EffectForceResistanceDecrease,
  [GameEffectType.EffectSkillIncrease]: Constant.EffectSkillIncrease,
  [GameEffectType.EffectSkillDecrease]: Constant.EffectSkillDecrease,
  [GameEffectType.EffectInvisibility]: Constant.EffectInvisibility,
  [GameEffectType.EffectDarkness]: Constant.EffectDarkness,
  [GameEffectType.EffectDispellMagic]: Constant.EffectDispellMagic,
  [GameEffectType.EffectDamageShield]: Constant.EffectElementalShield,
  [GameEffectType.EffectNegativeLevel]: Constant.EffectNegativeLevel,
  [GameEffectType.EffectDisguise]: Constant.EffectDisguise,
  [GameEffectType.EffectSanctuary]: Constant.EffectSanctuary,
  [GameEffectType.EffectTrueseeing]: Constant.EffectTrueseeing,
  [GameEffectType.EffectSeeInvisible]: Constant.EffectSeeInvisible,
  [GameEffectType.EffectTimeStop]: Constant.EffectTimeStop,
  [GameEffectType.EffectBlindness]: Constant.EffectBlindness,
  [GameEffectType.EffectSpellLevelAbsorption]: Constant.EffectSpellLevelAbsorption,
  [GameEffectType.EffectDispellMagicBest]: Constant.EffectDispellMagicBest,
  [GameEffectType.EffectUltraVision]: Constant.EffectUltraVision,
  [GameEffectType.EffectMissChance]: Constant.EffectMissChance,
  [GameEffectType.EffectConcealment]: Constant.EffectConcealment,
  [GameEffectType.EffectSpellImmunity]: Constant.EffectSpellImmunity,
  [GameEffectType.EffectAssuredHit]: Constant.EffectAssuredHit,
  [GameEffectType.EffectVisualEffect]: Constant.EffectVisualEffect,
  [GameEffectType.EffectLightSaberThrow]: Constant.EffectLightSaberThrow,
  [GameEffectType.EffectForceJump]: Constant.EffectForceJump,
  [GameEffectType.EffectAssuredDeflection]: Constant.EffectAssuredDeflection,
};

/** States such as stun share one kind of effect, but scripts tell them apart. */
const STATE_CONSTANTS: { [state: number]: Constant } = {
  [GameEffectSetStateType.CONFUSED]: Constant.EffectConfused,
  [GameEffectSetStateType.FRIGHTENED]: Constant.EffectFrightened,
  [GameEffectSetStateType.DROID_STUN]: Constant.EffectTurned,
  [GameEffectSetStateType.CUT_SCENE_STUNNED]: Constant.EffectStunned,
  [GameEffectSetStateType.CUT_SCENE_PARALYZE]: Constant.EffectParalyze,
  [GameEffectSetStateType.SLEEP]: Constant.EffectSleep,
  // TSL only
  16: Constant.EffectDroidConfused,
  18: Constant.EffectMindTrick,
  19: Constant.EffectDroidScramble,
};

/** GetEffectType: 0 for no effect, and for kinds scripts have no name for. */
export function getEffectTypeConstant(effect?: { type: number; getInt(index: number): number }): number {
  if(!effect) return Constant.EffectInvalidEffect;
  const constant = effect.type === GameEffectType.EffectSetState
    ? STATE_CONSTANTS[effect.getInt(0)]
    : CONSTANTS[effect.type];
  return constant ?? Constant.EffectInvalidEffect;
}
