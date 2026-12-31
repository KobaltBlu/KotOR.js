import { Vector3 } from "@math";
import { DefensePart, logSavingThrow, type LogPart } from "@engine/combat/combatLog";
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { isFlatFootedByAIState } from "@engine/module/creature/aiState";
import { WeaponWield } from '@core/enums/combat/WeaponWield';
import { CombatFeatType } from '@core/enums/combat/CombatFeatType';
import { ExperienceType } from '@engine/enums/engine/ExperienceType';
import { UIIconTimerType } from '@engine/enums/engine/UIIconTimerType';
import { SkillType } from '@core/enums/nwscript/SkillType';
import { CExoLocString } from '@core/resource/CExoLocString';
import { Dice } from '@core/utility/Dice';
import { DiceType } from '@core/enums/combat/DiceType';
import {
  getAbilityEffectBonus,
  getAttackEffectBonus,
  getForceResistanceBonus,
  getSavingThrowEffectBonus,
  getSkillEffectBonus,
} from '@engine/effects/effectBonuses';
import { getDefenseEffects, getDefenseEffectsVersus, netDefense } from '@engine/effects/defenseEffects';
import { isCreatureBlind } from '@engine/effects/EffectBlindness';
import { getForceBodyCostSplit } from "@engine/effects/EffectForceBody";
import { hasImmunityType } from '@engine/effects/hasteSlow';
import { getAbilityModifier } from '@engine/rules/skillPoints';
import { blueprintMaxHitPoints } from '@engine/rules/hitPointBonus';
import {
  autoBalanceArmorBonus,
  autoBalanceAttackBonus,
  autoBalancedLevel,
  autoBalanceSaveBonus,
} from '@engine/module/creature/autoBalance';
import {
  FEAT_FORCE_POINT_BONUS,
  playerLevelDice,
  playerMaxForcePoints,
  playerMaxHitPoints,
} from '@engine/rules/characterVitals';
import {
  combineSavingThrow,
  rollSavingThrow,
  savingThrowTypeToImmunity,
} from '@engine/module/saving-throw/savingThrowMath';
import type { Item } from '@engine/module/Item';
import type { SWCreatureAppearance } from '@engine/rules/SWCreatureAppearance';
import { TalentFeat } from '@engine/talents/TalentFeat';
import { TalentObject } from '@engine/talents/TalentObject';
import { TalentSkill } from '@engine/talents/TalentSkill';
import { TalentSpell } from '@engine/talents/TalentSpell';
import { TalentObjectType } from '@engine/enums/engine/TalentObjectType';
import { CombatRound } from '@engine/combat';
import { ExcitedDurationRow } from '@engine/combat/combatEngagement';
import { LightsaberForm } from '@core/enums/combat/LightsaberForm';
import { GameState } from '@engine/runtime/GameState';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import type { Creature } from '@engine/module/creature/Creature';
import { GameObject } from '@engine/module/game-object/GameObject';
import { isCreature } from '@engine/module/guards/isCreature';
import { isDoor } from '@engine/module/guards/isDoor';
import { isPlaceable } from '@engine/module/guards/isPlaceable';
import type { GameObject as GameObjectType } from '@engine/module/game-object/GameObject';
import { findItemForPower, listItemPowers } from '@engine/combat/itemForPower';
import { canUseForcePowersByAIState } from '@engine/module/creature/aiState';
import { CUSTOM_PORTRAIT_ID } from '@engine/module/creature/customPortrait';
import { SPECIAL_ABILITY_CLASS, type SpecialAbility } from '@engine/module/creature/specialAbilities';
import { isTSLJediClass } from '@engine/rules/levelUp';
import { armourDexLimit } from '@engine/items/armourDexLimit';
import {
  getDefaultRuntimeContext,
  type GameObjectRuntimeContext,
} from '@engine/runtime/context';

/** No penalty takes an ability score lower. */
const MIN_ABILITY_SCORE = 3;
/** TSL's Battle Precognition (spells.2da row). */
const BATTLE_PRECOGNITION = 179;

/** Feats that speed up recovery in TSL. */
/** TSL Force Camouflage, its improved and its master rank. */
const FORCE_CAMOUFLAGE = [156, 157, 158] as const;
const FEAT_REGENERATE_FORCE = 143;
const FEAT_REGENERATE_VITALITY = 196;
/** TSL Force forms (spells.2da rows) that speed up Force recovery. */
const FORM_FORCE_FOCUS = 265;
const FORM_FORCE_AFFINITY = 267;
/** TSL Force forms that make powers cost more. */
const COSTLY_FORMS = [266, 268];
const COSTLY_FORM_FACTOR = Math.fround(1.2);
/** What each point of Charisma modifier takes off TSL's penalty for a power of the other side. */
const PENALTY_RELIEF = Math.fround(0.05);
/** TSL's three Force Scream powers are harder to resist. */
const FORCE_SCREAM_POWERS = [159, 160, 161];

/** Slowest recovery either game works with, per second. */
const MIN_REGEN_RATE = 0.0001;

const readName = (name: unknown): string => (name instanceof CExoLocString ? name.getValue() : (name as string)) || '';

/** Talent kinds as scripts name them in nExcludeType. */
const EXCLUDE_POWER = 0;
const EXCLUDE_FEAT = 1;

function pickOne<T>(items: T[]): T | undefined {
  return items[Math.floor(Math.random() * items.length)];
}

/** Every talent sharing the highest challenge rating. */
function highestRated<T extends TalentObject>(talents: T[]): T[] {
  const top = Math.max(...talents.map((talent) => talent.maxCR));
  return talents.filter((talent) => talent.maxCR === top);
}

export class CreatureStatsService {
  constructor(
    private readonly host: Creature,
    private readonly runtime: GameObjectRuntimeContext = getDefaultRuntimeContext(),
  ) {}

  /**
   * Vitality and Force come back a little every tick, for the living party
   * only. Whole points are added as they build up; the rest is kept.
   */
  updateRegen(delta = 0){
    if(delta <= 0 || !this.host.isPartyMember() || this.host.isDead() || this.host.getHP() <= 0) return;
    if(this.runtime.getGameKey() === 'k2') this.updateRegenTSL(delta);
    else this.updateRegenK1(delta);
  }

  /** In combat, unless the last thing that kept it going was casting a power. */
  private regeneratesAsInCombat(): boolean {
    return !!this.host.combatData.combatState && this.host.combatStateReason !== ExcitedDurationRow.SpellCast;
  }

  /** K1: a percentage of the maximum each second, from regeneration.2da. */
  private updateRegenK1(delta: number){
    const row = this.runtime.getSWRuleSet?.()?.regenerations?.[this.regeneratesAsInCombat() ? 0 : 1];
    if(!row) return;
    const rate = (percent: number, maximum: number) => Math.max(MIN_REGEN_RATE, percent * 0.01 * maximum);
    const maxHP = this.host.getMaxHP();
    if(this.host.getOwnHP() > maxHP) this.setHP(maxHP);
    else if(this.host.getOwnHP() < maxHP) this.regainHP(rate(row.healthregen, maxHP) * delta);
    const maxFP = this.host.getMaxFP();
    if(maxFP > 0) this.regainFP(rate(row.forceregen, maxFP + (this.host.temporaryForce || 0)) * delta);
  }

  /** TSL: base rates by name in regeneration.2da, changed by abilities, feats, forms and the room. */
  private updateRegenTSL(delta: number){
    const values = this.runtime.getSWRuleSet?.()?.regenerationValues;
    if(!values?.size) return;
    const inCombat = this.regeneratesAsInCombat();
    const value = (name: string) => values.get(name) ?? 0;
    const countEffects = (type: GameEffectType) => this.host.effects.filter((e) => e?.type === type);

    if(this.host.getOwnHP() !== this.host.getMaxHP() && !GameState.PartyManager.DisableHealthRegen){
      let amount = value(inCombat ? 'incombathpbase' : 'outofcombathpbase');
      amount += getAbilityModifier(this.host.getCON()) * value('conmodbonus');
      if(this.host.getHasFeat(FEAT_REGENERATE_VITALITY)) amount += 0.5;
      amount *= 2 ** countEffects(GameEffectType.EffectVPRegenModifier).length;
      this.regainHP(delta * Math.max(MIN_REGEN_RATE, 1 / Math.max(MIN_REGEN_RATE, value('timeperhp'))) * amount);
    }

    const maxFP = this.host.getMaxFP();
    if(maxFP <= 0 || !this.host.area) return;
    const form = this.host.currentForm | 0;
    let amount = value('outofcombatfpbase');
    if(inCombat){
      if(form === LightsaberForm.NIMAN && this.isFormActive(form)) amount *= 0.3;
      else if(form === FORM_FORCE_AFFINITY) amount *= 0.6;
      else amount = value('incombatfpbase');
    }
    amount += getAbilityModifier(this.host.getWIS()) * value('wismodbonus');
    if(this.host.getHasFeat(FEAT_REGENERATE_FORCE)) amount += 0.25;
    for(const effect of countEffects(GameEffectType.EffectFPRegenModifier)) amount += (effect.getInt(0) || 0) / 100;
    if(form === FORM_FORCE_FOCUS) amount += 0.5;
    // A room strong in the Force helps the light side and holds the dark side back.
    const fromRoom = (this.host.room?.forceRating || 0) * amount / 100;
    if(this.host.goodEvil >= 60) amount += fromRoom;
    else if(this.host.goodEvil < 41) amount -= fromRoom;
    this.regainFP(delta * (amount / Math.max(MIN_REGEN_RATE, value('fpregentime'))) * (maxFP + (this.host.temporaryForce || 0)));
  }

  /** An amount below zero drains (a frail character in a TSL fight), never below 1. */
  private regainHP(amount: number){
    if(!amount) return;
    this.host.hpRegenRemainder += amount;
    const whole = Math.floor(this.host.hpRegenRemainder);
    this.host.hpRegenRemainder -= whole;
    if(whole) this.setHP(Math.max(1, Math.min(this.host.getOwnHP() + whole, this.host.getMaxHP())));
  }

  /** Temporary Force points stay apart: only the character's own come back. */
  private regainFP(amount: number){
    if(!amount) return;
    this.host.fpRegenRemainder += amount;
    const whole = Math.trunc(this.host.fpRegenRemainder);
    this.host.fpRegenRemainder -= whole;
    if(!whole) return;
    const own = this.host.getFP() - (this.host.temporaryForce || 0);
    const next = Math.max(0, Math.min(own + whole, Math.max(own, this.host.getMaxFP())));
    this.host.currentForce = (this.host.currentForce || 0) + next - own;
  }

  getXP(){
    return this.host.experience;
  }

  setXP(value = 0){
    this.host.experience = value;
  }

  addXP(value = 0, xpType: ExperienceType = ExperienceType.PLOT){
    this.host.experience += parseInt(value.toString());
    if(this.host.isPartyMember()){
      GameState.UINotificationManager.EnableUINotificationIconType(xpType == ExperienceType.PLOT ? UIIconTimerType.PLOT_XP_RECEIVED : UIIconTimerType.STEALTH_XP_RECEIVED);
    }
  }

  getSubraceIndex(){
    return this.host.subraceIndex;
  }

  /**
   * Current hit points are kept relative to the base vitality: what the
   * creature has is the stored value plus everything level, Constitution and
   * feats add on top of the base (max - base). A change to the maximum moves
   * current vitality by the same amount. Same for every subrace. What effects
   * lend (temporaryHitPoints) is not part of it.
   */
  setHP(nAmount = 0){
    this.host.currentHitPoints = nAmount - (this.getMaxHP() - (this.host.hitPoints | 0));
  }

  /** Heals the creature's own vitality; what effects lend stays apart. */
  addHP(nAmount = 0, ignoreMaxHitPoints = false){
    const room = this.getMaxHP() - this.getOwnHP();
    if(ignoreMaxHitPoints) this.host.currentHitPoints += nAmount;
    else if(room > 0) this.host.currentHitPoints += Math.min(nAmount, room);
    this.keepMinimumHP();
  }

  /** Lent vitality goes first, one effect after the other; an effect that is used up ends. */
  subtractHP(nAmount = 0){
    let remaining = nAmount;
    if(remaining > 0 && this.host.temporaryHitPoints > 0){
      let left = 0;
      for(const effect of this.host.effects.slice()){
        if(effect?.type !== GameEffectType.EffectTemporaryHitPoints) continue;
        const lent = effect.getInt(0) | 0;
        if(remaining < lent){
          effect.setInt(0, lent - remaining);
          left += lent - remaining;
          remaining = 0;
        }else{
          remaining -= lent;
          this.host.removeEffect(effect);
        }
      }
      this.host.temporaryHitPoints = left;
    }
    this.host.currentHitPoints -= remaining;
    this.keepMinimumHP();
  }

  private keepMinimumHP(){
    if(this.host.min1HP && this.getOwnHP() < 1) this.setHP(1);
  }

  getHP(){
    return this.getOwnHP() + (this.host.temporaryHitPoints | 0);
  }

  getOwnHP(){
    return this.getMaxHP() + (this.host.currentHitPoints | 0) - (this.host.hitPoints | 0);
  }

  /** The player's own character, not a companion the player was switched to. */
  isOwnPlayerCharacter(): boolean {
    return !!this.host.isPC && !((GameState.PartyManager?.SwitchedPlayerNPC ?? -1) >= 0);
  }

  private characterLevel(): number {
    return autoBalancedLevel(this.host, (this.host.classes || []).reduce((sum: number, cls: any) => sum + ((cls?.level | 0) || 0), 0));
  }

  /**
   * Maximum vitality is never stored: it follows from the levels, base
   * vitality, Constitution and toughness feats as they are now.
   */
  getMaxHP(): number {
    const hasFeat = (id: number) => !!this.host.getHasFeat(id);
    const level = this.characterLevel();
    if(level <= 0) return this.host.hitPoints | 0;
    if(this.isOwnPlayerCharacter()){
      const dice = playerLevelDice(this.host.classes, this.host.levelStats);
      return playerMaxHitPoints(dice, this.host.getCON(), hasFeat, GameState.GameKey);
    }
    return blueprintMaxHitPoints(this.host.hitPoints, level, this.host.getCON(), hasFeat, GameState.GameKey);
  }

  /**
   * True when the creature is alive whatever its Constitution and feats.
   * Both vitality rules give at least one point a level, so the maximum is
   * never under the character level: less damage than that leaves some.
   * False means getHP has to be worked out.
   */
  isDamageBelowLeastMaxHP(): boolean {
    const level = this.characterLevel();
    // Without levels the maximum is the stored base, which may be 0.
    if(level <= 0) return false;
    const damage = (this.host.hitPoints | 0) - (this.host.currentHitPoints | 0);
    return damage < level;
  }

  /**
   * True when the creature is alive whatever its feats, which only ever add
   * vitality: the blueprint rule gives at least the base plus the
   * Constitution modifier a level. False means getHP has to be worked out.
   */
  isAliveBeforeFeats(): boolean {
    if(this.isOwnPlayerCharacter()) return false;
    const level = this.characterLevel();
    if(level <= 0) return false;
    const conMod = Math.floor(((this.host.getCON() | 0) - 10) / 2);
    return (this.host.currentHitPoints | 0) + conMod * level > 0;
  }

  /** Script SetMaxHitPoints: replaces the base vitality and leaves the creature at its new maximum. */
  setMaxHP(nAmount = 0){
    this.host.hitPoints = nAmount;
    this.host.currentHitPoints = nAmount;
    if(this.host.min1HP && this.host.getHP() < 1)
      this.host.setHP(1);
    return nAmount;
  }

  setMinOneHP(bMinOneHP = false){
    this.host.min1HP = bMinOneHP ? true : false;
  }

  /** Force points are kept relative to the base, like vitality (see setHP). */
  getFP(){
    return (this.host.temporaryForce || 0) + Math.max(0, (this.host.currentForce || 0) + this.forceAboveBase());
  }

  private forceAboveBase(): number {
    return this.getMaxFP() - (this.host.forcePoints | 0);
  }

  /** Worked out from levels, attributes and feats as they are now, like getMaxHP. */
  getMaxFP(): number {
    if(!this.isOwnPlayerCharacter()) return this.getTemplateMaxFP();
    const classes = this.host.classes || [];
    if((this.host.race | 0) === 5 || !classes[classes.length - 1]?.isJedi?.()) return 0;
    return playerMaxForcePoints(playerLevelDice(classes, this.host.levelStats), this.getForceAbilityBonus(), this.getFlatForceBonus());
  }

  /**
   * Force points added once, whatever the level: 40 with feat 116, TSL's bonus
   * Force points, and 50 for a Consular (in TSL also its two prestige classes)
   * under the dark side mastery effect.
   */
  private getFlatForceBonus(): number {
    const isTSL = GameState.GameKey === GameEngineType.TSL;
    let bonus = this.host.getHasFeat(FEAT_FORCE_POINT_BONUS) ? 40 : 0;
    if(isTSL) bonus += (this.host.bonusForcePoints | 0);
    const consularClasses = isTSL ? [4, 12, 15] : [4];
    if(
      (this.host.classes || []).some((cls: any) => consularClasses.includes(cls?.id)) &&
      (this.host.effects || []).some((effect: any) => effect?.type === GameEffectType.EfffectPureEvilPowers)
    ) bonus += 50;
    return bonus;
  }

  /** Force ability bonus per level: Wisdom + Charisma in K1, Wisdom in TSL. */
  getForceAbilityBonus(): number {
    const wis = getAbilityModifier(this.host.getWIS());
    if(GameState.GameKey === GameEngineType.TSL) return wis;
    return wis + getAbilityModifier(this.host.getCHA());
  }

  /**
   * Max Force points of anyone but the player's own character: base Force
   * points plus the Force ability bonus for each level, plus the flat bonuses.
   * Jedi get at least their level; droids and non-Jedi get none.
   */
  getTemplateMaxFP(): number {
    if((this.host.race | 0) === 5) return 0;
    if(!this.host.classes?.some((c: any) => c?.isJedi?.())) return 0;
    const level = this.host.getTotalClassLevel();
    const max = (this.host.forcePoints | 0) + level * this.getForceAbilityBonus() + this.getFlatForceBonus();
    return Math.max(level, max);
  }

  /** Sets the creature's own Force points; what effects lend stays apart. */
  setFP(nAmount = 0){
    this.host.currentForce = Math.max(0, nAmount) - this.forceAboveBase();
  }

  /**
   * Bring vitality and Force from older saves of ours in line, once the
   * creature is complete. Those kept a companion's levelled-up vitality only
   * in the stored maximum, never in the base, so the base lacks hit dice; at
   * most those are put back. They also stored current Force points as an
   * absolute number.
   */
  reconcileSavedVitals(savedMaxHitPoints: number | undefined){
    if(savedMaxHitPoints !== undefined && !this.isOwnPlayerCharacter()){
      const dice = playerLevelDice(this.host.classes, []).reduce((sum, level) => sum + level.hitDie, 0);
      const missing = Math.min((savedMaxHitPoints | 0) - this.getMaxHP(), dice - (this.host.hitPoints | 0));
      if(missing > 0){
        this.host.hitPoints += missing;
        this.host.currentHitPoints += missing;
      }
    }
    const max = this.getMaxFP();
    if(this.getFP() - (this.host.temporaryForce || 0) > max){
      this.host.currentForce = this.host.forcePoints | 0;
    }
  }

  addFP(nAmount = 0, ignoreMaxForcePoints = false){
    if(nAmount <= 0) return;
    if(ignoreMaxForcePoints){
      this.host.currentForce += nAmount;
    }else{
      const room = Math.max(0, this.host.getMaxFP() - this.host.getFP());
      this.host.currentForce += Math.min(nAmount, room);
    }
    if(this.host.getFP() < 0) this.host.setFP(0);
  }

  subtractFP(nAmount = 0){
    if(nAmount <= 0) return;
    let remaining = nAmount;
    const temporary = this.host.temporaryForce || 0;
    if(remaining <= temporary){
      this.host.temporaryForce = temporary - remaining;
      return;
    }
    // Spending lent Force points and then losing the effect leaves a debt, settled here.
    remaining -= temporary;
    this.host.temporaryForce = 0;
    this.host.currentForce -= Math.min(remaining, this.getFP());
  }

  /** Force points a power costs, before Force Body. */
  getAdjustedForcePointCost(spell: { forcepoints?: number; goodEvil?: string }): number {
    if(GameState.GameKey === GameEngineType.TSL) return this.getTSLForcePointCost(spell);
    const base = typeof spell?.forcepoints === 'number' ? spell.forcepoints : (parseInt(String(spell?.forcepoints)) || 0);
    if(base <= 0) return 0;
    // NPCs outside party use base cost (arg2 == 0)
    if(!this.host.isPartyMember() && !this.host.isPC){
      return base;
    }
    const alignment = spell?.goodEvil || '-';
    if(alignment !== 'G' && alignment !== 'E'){
      return base;
    }
    const rowIndex = Math.min(10, Math.max(0, Math.floor(this.host.getGoodEvil() / 10)));
    const row = this.runtime.getSWRuleSet?.().forceAdjustments[rowIndex];
    if(!row) return base;
    const mult = alignment === 'G' ? row.goodcost : row.evilcost;
    if(!isFinite(mult) || mult <= 0) return base;
    // The table is read in single precision and the fraction dropped: 20 at 0.7 is 13.
    return Math.max(0, Math.trunc(base * Math.fround(mult)));
  }

  /**
   * TSL also counts Charisma, a room strong in the Force (cheaper for the
   * light side, dearer for the dark side) and two of the Force forms.
   */
  private getTSLForcePointCost(spell: { forcepoints?: number; goodEvil?: string }): number {
    let cost = parseInt(String(spell?.forcepoints)) || 0;
    if(cost <= 0) return 0;
    const alignment = Math.floor(this.host.getGoodEvil() / 10);
    if((this.host.isPartyMember() || this.host.isPC) && (spell.goodEvil === 'G' || spell.goodEvil === 'E')){
      const row = this.runtime.getSWRuleSet?.().forceAdjustments[Math.min(10, Math.max(0, alignment))];
      const listed = spell.goodEvil === 'G' ? row?.goodcost : row?.evilcost;
      let factor = Number.isFinite(listed) && listed > 0 ? Math.fround(listed) : 1;
      const charisma = getAbilityModifier(this.host.getCHA());
      if(factor > 1 && charisma > 0) factor = Math.max(1, Math.fround(factor - charisma * PENALTY_RELIEF));
      cost = Math.trunc(cost * factor);
    }
    const fromRoom = Math.trunc((this.host.room?.forceRating || 0) / 20);
    if(alignment > 5) cost -= fromRoom;
    else if(alignment < 5) cost += fromRoom;
    cost = Math.max(1, cost);
    return COSTLY_FORMS.includes(this.host.currentForm) ? Math.trunc(cost * COSTLY_FORM_FACTOR) : cost;
  }

  /** What is taken for a power: Force Body splits the cost between Force points and vitality. */
  getForcePowerPrice(spell: { forcepoints?: number; goodEvil?: string }): { fp: number; hp: number } {
    return getForceBodyCostSplit(this.getForceBodyLevel(), this.host.getAdjustedForcePointCost(spell));
  }

  /**
   * What the character has to have to use a power. Under Force Body that is
   * the part of the cost not paid in vitality, and more vitality than its share.
   */
  getForcePowerNeeds(spell: { forcepoints?: number; goodEvil?: string }): { fp: number; vitality: boolean } {
    const cost = this.host.getAdjustedForcePointCost(spell);
    if(this.getForceBodyLevel() < 0) return { fp: cost, vitality: true };
    const { hp } = this.getForcePowerPrice(spell);
    return { fp: cost - hp, vitality: this.host.getHP() - hp > 0 };
  }

  /**
   * Whether the creature can pay for a Force power it knows through a class:
   * current Force points must cover the cost (both games). Powers from items
   * are not limited this way.
   */
  canAffordSpell(spell: TalentSpell | null | undefined): boolean {
    if(!spell) return false;
    if(!this.isClassSpell(spell.id)) return true;
    return this.hasForcePointsFor(spell);
  }

  /** Force points, and vitality under Force Body, cover the power's cost. */
  hasForcePointsFor(spell: TalentSpell | null | undefined): boolean {
    if(!spell) return false;
    const needs = this.getForcePowerNeeds(spell);
    return needs.vitality && this.host.getFP() >= needs.fp;
  }

  /** A power picked for a script must leave a creature under Force Body more than 1 vitality. */
  private canPickSpell(spell: TalentSpell): boolean {
    if(this.getForceBodyLevel() < 0 || !this.isClassSpell(spell.id)) return this.canAffordSpell(spell);
    const { fp, hp } = this.getForcePowerPrice(spell);
    return this.host.getFP() >= fp && this.host.getHP() - hp > 1;
  }

  /** GetHasSpell for scripts: a class knows the power and its Force cost can be paid now. */
  canCastKnownSpell(id = 0): boolean {
    return this.isClassSpell(id) && this.host.getFP() >= this.host.getAdjustedForcePointCost(this.host.getSpell(id));
  }

  /** True when one of the creature's classes knows the power. */
  isClassSpell(id = 0): boolean {
    for(let i = 0; i < this.host.classes.length; i++){
      if(this.host.classes[i].getSpells().some((s: TalentSpell) => s.id == id)) return true;
    }
    return false;
  }

  getForceMenuResource(): number {
    if(this.host.bodyFuel){
      return this.host.getHP();
    }
    return this.host.getFP();
  }

  unreadySpell(spell: { forcepoints?: number; goodEvil?: string } | null | undefined): boolean {
    if(!spell) return false;
    const split = this.getForcePowerPrice(spell);
    const temporary = this.host.temporaryForce | 0;
    if(temporary >= split.fp){
      this.host.temporaryForce = temporary - split.fp;
      return true;
    }
    if(split.fp > 0){
      this.host.subtractFP(split.fp);
    }
    // Force Body: the same share comes out of vitality once temporary
    // Force points run short.
    if(split.hp > 0){
      const lent = Math.min(this.host.temporaryHitPoints, split.hp);
      this.host.temporaryHitPoints -= lent;
      this.host.currentHitPoints -= split.hp - lent;
      this.keepMinimumHP();
      if(this.getOwnHP() < 0) this.setHP(0);
    }
    return true;
  }

  /** Level of the first Force Body effect, or -1 without one. */
  getForceBodyLevel(): number {
    const effects = this.host.effects || [];
    for(let i = 0; i < effects.length; i++){
      const e = effects[i];
      if(e?.type === GameEffectType.EffectForceBody){
        return e.getInt(0) | 0;
      }
    }
    return -1;
  }

  /** The next special ability (SpecAbilityList) of that power left to use; each entry works once. */
  getReadySpecialAbility(spellId: number): SpecialAbility | undefined {
    return this.host.specialAbilities?.find((ability) => ability?.spell === spellId && ability.spellFlags === 1);
  }

  /** Uses up a special ability, which costs no Force points. False when none is left. */
  spendSpecialAbility(spellId: number): boolean {
    const ability = this.getReadySpecialAbility(spellId);
    if(!ability) return false;
    ability.spellFlags = 0;
    this.host.abilityCasterLevel = ability.spellCasterLevel | 0;
    return true;
  }

  /** The class a power is cast through, or SPECIAL_ABILITY_CLASS when only a special ability gives it. */
  getSpellClassIndex(spellId: number): number {
    const castable = this.isClassSpell(spellId) && this.hasForcePointsFor(this.host.getSpell(spellId));
    if(!castable && this.getReadySpecialAbility(spellId)) return SPECIAL_ABILITY_CLASS;
    return this.getForceSpellClassIndex();
  }

  getForceSpellClassIndex(): number {
    const limit = Math.min(2, this.host.classes?.length || 0);
    for(let i = 0; i < limit; i++){
      const id = this.host.classes[i]?.id | 0;
      if(id === 3 || id === 4 || id === 5){
        return i;
      }
    }
    return 0;
  }

  /** How far above its feet the camera looks at it: at its hook, else its head, else as tall as its appearance says. */
  getCameraHeight(){
    const { model } = this.host;
    if(!model) return 1.5;
    if(model.camerahook) return model.camerahook.position.z;
    const head = this.host.getFaceNodeByName('head_g')?.getWorldPosition(new Vector3());
    const height = head ? head.z - this.host.position.z : 0;
    return height > 0 ? height : this.host.creatureAppearance?.height || 0;
  }

  /** Defense as the character screen shows it: against no one in particular. */
  getAC(){
    const effects = getDefenseEffects(this.host);
    return this.getBaseDefense() + this.getDexDefense() + this.getDuelingDefense() +
      (this.host.naturalAC || 0) + netDefense(effects.natural) +
      this.getArmourDefense() + netDefense(effects.armour) + netDefense(effects.shield) +
      netDefense(effects.deflection) + effects.dodge;
  }

  /** Defense as the menus show it. TSL's Battle Precognition is on the sheet, but not in what scripts read. */
  getDisplayedAC(): number {
    return this.getAC() + this.getPrecognitionDefense();
  }

  /**
   * Defense against an attack. A touch attack ignores natural Defense, the
   * armour itself, and penalties to armour and shield. Dodge and Dexterity
   * count only against an attacker the defender can see; a poor Dexterity
   * still hurts against an invisible one.
   *
   * @param parts - filled with what the total is made of, for the log
   */
  getArmorClassVersus(attacker?: Creature, touch = false, damageFlags = 1, parts?: LogPart[]): number {
    if(!attacker) return this.getAC();
    const effects = getDefenseEffects(this.host);
    const versus = getDefenseEffectsVersus(this.host, attacker, damageFlags);

    let dexterity = 0;
    let dodge = 0;
    if(this.host.isInvisibleToObserver(attacker)){
      dexterity = Math.min(this.getDexDefense(), 0);
    }else if(this.host.hasSeenObject(attacker)){
      dexterity = this.getDexDefense();
      dodge = effects.dodge;
    }

    const armour = touch ? effects.armour.increase : this.getArmourDefense() + netDefense(effects.armour);
    const shield = touch ? effects.shield.increase : netDefense(effects.shield);
    const natural = this.getSizeDefense() + (touch ? 0 : (this.host.naturalAC || 0) + netDefense(effects.natural));
    const classes = this.getClassDefense();
    const bonuses = dodge + versus.dodge + Math.max(effects.deflection.increase, versus.deflection) +
      this.getFormDefense(attacker) + this.getPrecognitionDefense();
    const feats = this.getDuelingDefense();
    const helpless = this.getHelplessPenalty();

    // The log has no word for shield bonuses: they only show in the total.
    parts?.push(
      [DefensePart.ARMOR, armour],
      [DefensePart.DEXTERITY, dexterity],
      [DefensePart.CLASS, classes],
      [DefensePart.NATURAL, natural],
      [DefensePart.EFFECTS, bonuses],
      [DefensePart.FEAT, feats],
      [DefensePart.DEBILITATED, helpless],
    );
    return 10 + armour + shield + dexterity + classes + natural + bonuses + feats + helpless;
  }

  /** What every Defense total starts from: 10, the class bonuses and the penalty for being helpless. */
  private getBaseDefense(): number {
    return 10 + this.getClassDefense() + this.getSizeDefense() + this.getHelplessPenalty();
  }

  private getClassDefense(): number {
    return this.host.classes.reduce((total, entry) => total + (entry.getACBonus() || 0), autoBalanceArmorBonus(this.host));
  }

  /** creaturesize.2da acattachmod by appearance.sizecategory */
  private getSizeDefense(): number {
    const sizeCat = this.host.getAppearance()?.sizecategory ?? 3;
    const modifier = this.runtime.getSWRuleSet?.()?.creatureSizes?.[sizeCat]?.acattachmod;
    return typeof modifier === 'number' && modifier !== -1 ? modifier : 0;
  }

  private getHelplessPenalty(): number {
    return this.host.isDebilitated() ? -4 : 0;
  }

  /** The armour's own Defense. The bonuses on it work as effects, like those of any worn item. */
  private getArmourDefense(): number {
    return this.host.equipment.ARMOR?.baseItem?.baseAC || 0;
  }

  /** TSL lightsaber forms, with a lightsaber in the main hand. Most depend on whether the attacker is the one being fought. */
  private getFormDefense(attacker: Creature): number {
    if(GameState.GameKey !== GameEngineType.TSL || !this.host.equipment.RIGHTHAND?.isLightsaber()) return 0;
    const { lastAttemptedAttackTarget, lastAttackTarget } = this.host.combatData ?? {};
    const isTarget = attacker === lastAttemptedAttackTarget || attacker === lastAttackTarget;
    switch(this.host.currentForm){
      case LightsaberForm.SHII_CHO: return isTarget ? 0 : 3;
      case LightsaberForm.SORESU: return isTarget ? 2 : 0;
      case LightsaberForm.ATARU: return isTarget ? 3 : -2;
      case LightsaberForm.SHIEN: return isTarget ? -5 : 0;
      case LightsaberForm.NIMAN: return 1;
      case LightsaberForm.JUYO: return isTarget ? -2 : -4;
    }
    return 0;
  }

  /** TSL Battle Precognition: Wisdom helps Defense while nothing worn on the body has Defense of its own. */
  private getPrecognitionDefense(): number {
    if(GameState.GameKey !== GameEngineType.TSL || this.getArmourDefense() || !this.host.getHasSpell(BATTLE_PRECOGNITION)) return 0;
    return Math.max(0, getAbilityModifier(this.host.getWIS()));
  }

  private getDexDefense(): number {
    const armor = this.host.equipment.ARMOR;
    let dexBonus = Math.floor((this.host.getDEX() - 10) / 2);
    if(this.host.isDebilitated()){
      dexBonus = Math.min(dexBonus, 0);
    }
    if(armor){
      const maxDex = armourDexLimit(armor);
      if(maxDex !== undefined){
        dexBonus = Math.min(dexBonus, maxDex);
      }
    }
    // A dazed AI state (e.g. just after Force Push) is flat-footed against everyone.
    if(isFlatFootedByAIState(this.host as any)){
      dexBonus = Math.min(dexBonus, 0);
    }
    return dexBonus;
  }

  /**
   * Dueling feats need one single-handed melee weapon or pistol and a free
   * hand. In TSL they also work with both hands empty.
   */
  private getDuelingDefense(): number {
    const { RIGHTHAND: rightHand, LEFTHAND: leftHand } = this.host.equipment;
    if(leftHand) return 0;
    if(rightHand){
      const wield = rightHand.getWeaponWield();
      if(wield !== WeaponWield.ONE_HANDED_SWORD && wield !== WeaponWield.BLASTER_PISTOL) return 0;
    }else if(GameState.GameKey !== GameEngineType.TSL){
      return 0;
    }
    if(this.host.getHasFeat(CombatFeatType.MASTER_DUELING)) return 3;
    if(this.host.getHasFeat(CombatFeatType.ADVANCED_DUELING)) return 2;
    return this.host.getHasFeat(CombatFeatType.DUELING) ? 1 : 0;
  }

  doTouchAttack(target: GameObject, ranged = false): number {
    if(!target) return 0;
    if(
      isDoor(target) ||
      isPlaceable(target)
    ){
      return 1;
    }
    if(!isCreature(target)){
      return 0;
    }
    const defender = target as Creature;

    // Concealment → miss (ResolveDefensiveEffects subset)
    let conceal = 0;
    for(let i = 0; i < defender.effects.length; i++){
      const e = defender.effects[i];
      if(e?.type === GameEffectType.EffectConcealment){
        conceal = Math.max(conceal, e.getInt(0) || 0);
      }
    }
    if(conceal > 0 && (Math.floor(Math.random() * 100) + 1) <= conceal){
      return 0;
    }

    const atkBonus =
      this.host.getBaseAttackBonus() +
      Math.floor(((ranged ? this.host.getDEX() : this.host.getSTR()) - 10) / 2) +
      getAttackEffectBonus(this.host, { versus: defender });
    const touchAC = defender.getArmorClassVersus(this.host, true);
    const roll = Dice.rollD20(1);

    if(roll === 1) return 0;
    if(roll === 20){
      const confirm = Dice.rollD20(1);
      return (confirm + atkBonus) >= touchAC ? 2 : 1;
    }
    return (roll + atkBonus) >= touchAC ? 1 : 0;
  }

  /** An ability score with everything that changes it. It never falls below 3. */
  private getAbilityScore(ability: number, base: number): number {
    return Math.max(MIN_ABILITY_SCORE, base + getAbilityEffectBonus(this.host, ability, this.getWornItems()));
  }

  /** What is worn or held; the second weapon set doesn't count. */
  private getWornItems(): Item[] {
    const { HEAD, ARMOR, ARMS, RIGHTHAND, LEFTHAND, LEFTARMBAND, RIGHTARMBAND, IMPLANT, BELT, CLAW1, CLAW2, CLAW3, HIDE } =
      this.host.equipment;
    return [HEAD, ARMOR, ARMS, RIGHTHAND, LEFTHAND, LEFTARMBAND, RIGHTARMBAND, IMPLANT, BELT, CLAW1, CLAW2, CLAW3, HIDE]
      .filter(Boolean);
  }

  getSTR(calculateBonuses = true){
    return calculateBonuses ? this.getAbilityScore(0, this.host.str) : this.host.str;
  }

  getDEX(calculateBonuses = true){
    return calculateBonuses ? this.getAbilityScore(1, this.host.dex) : this.host.dex;
  }

  getCON(calculateBonuses = true){
    return calculateBonuses ? this.getAbilityScore(2, this.host.con) : this.host.con;
  }

  getCHA(calculateBonuses = true){
    return calculateBonuses ? this.getAbilityScore(5, this.host.cha) : this.host.cha;
  }

  getWIS(calculateBonuses = true){
    return calculateBonuses ? this.getAbilityScore(4, this.host.wis) : this.host.wis;
  }

  getFortitudeSave(){
    return combineSavingThrow(this.getCreatureSavingThrowBase(1), getSavingThrowEffectBonus(this.host, 1));
  }

  getReflexSave(){
    return combineSavingThrow(this.getCreatureSavingThrowBase(2), getSavingThrowEffectBonus(this.host, 2));
  }

  getWillSave(){
    return combineSavingThrow(this.getCreatureSavingThrowBase(3), getSavingThrowEffectBonus(this.host, 3));
  }

  fortitudeSave(nDC = 0, nSaveType = 0, oVersus: GameObject = undefined){
    return this.savingThrowRoll(1, nDC, nSaveType, oVersus);
  }

  reflexSave(nDC = 0, nSaveType = 0, oVersus: GameObject = undefined){
    return this.savingThrowRoll(2, nDC, nSaveType, oVersus);
  }

  willSave(nDC = 0, nSaveType = 0, oVersus: GameObject = undefined){
    return this.savingThrowRoll(3, nDC, nSaveType, oVersus);
  }

  private getConditioningSaveBonus(): number {
    if(this.host.getHasFeat?.(CombatFeatType.MASTER_CONDITIONING)) return 3;
    if(this.host.getHasFeat?.(CombatFeatType.IMPROVED_CONDITIONING)) return 2;
    if(this.host.getHasFeat?.(CombatFeatType.CONDITIONING)) return 1;
    return 0;
  }

  private getClassSavingThrowBonus(kind: number): number {
    let total = 0;
    const classes = this.host.classes || [];
    for(let i = 0; i < classes.length; i++){
      const creatureClass = classes[i];
      if(!creatureClass) continue;
      if(kind === 1){
        total += creatureClass.getFortSaveBonus?.() || 0;
      }else if(kind === 2){
        total += creatureClass.getRefSaveBonus?.() || 0;
      }else{
        total += creatureClass.getWillSaveBonus?.() || 0;
      }
    }
    return total + this.getConditioningSaveBonus() + autoBalanceSaveBonus(this.host);
  }

  private getCreatureSavingThrowBase(kind: number): number {
    let abilityMod = 0;
    let ownBonus = 0;
    if(kind === 1){
      abilityMod = CombatRound.GetMod(this.host.getCON());
      ownBonus = this.host.fortbonus | 0;
    }else if(kind === 2){
      abilityMod = CombatRound.GetMod(this.host.getDEX());
      if(this.host.isDebilitated?.() && abilityMod > 0){
        abilityMod = 0;
      }
      ownBonus = this.host.refbonus | 0;
    }else{
      abilityMod = CombatRound.GetMod(this.host.getWIS());
      ownBonus = this.host.willbonus | 0;
    }
    return abilityMod + ownBonus + this.getClassSavingThrowBonus(kind);
  }

  /** TSL: a room strong in the Force helps the light side resist and hinders the dark side. */
  private addRoomForceRating(bonus: number): number {
    if(GameState.GameKey !== GameEngineType.TSL) return bonus;
    const rating = this.host.room?.forceRating || 0;
    if(this.host.goodEvil >= 60) bonus += rating;
    else if(this.host.goodEvil < 41) bonus -= rating;
    return Math.min(bonus, 60);
  }

  private savingThrowRoll(
    kind: number,
    nDC: number,
    nSaveType: number,
    oVersus?: GameObject
  ): number {
    const versus = isCreature(oVersus) ? oVersus : undefined;
    const base = this.getCreatureSavingThrowBase(kind);
    const effectBonus = this.addRoomForceRating(getSavingThrowEffectBonus(this.host, kind, nSaveType | 0, versus));
    const d20 = Dice.roll(1, DiceType.d20);
    logSavingThrow(this.host, versus, { kind, against: nSaveType | 0, roll: d20, base, modifier: effectBonus, dc: nDC });
    if(rollSavingThrow(combineSavingThrow(base, effectBonus), nDC, d20)){
      return 1;
    }

    const spellId = this.host.combatData?.lastForcePowerUsed?.id
      ?? (this.host as any).lastSpellId;
    let spellSchool: number | undefined;
    if(typeof spellId === 'number' && spellId >= 0){
      const spellRow = (GameState as any).SWRuleSet?.spells?.[spellId]
        ?? (GameState as any).TwoDAManager?.datatables?.get?.('spells')?.rows?.[spellId];
      const school = spellRow?.school ?? spellRow?.School;
      if(school !== undefined && school !== ''){
        spellSchool = parseInt(school, 10);
      }
    }
    const immunityType = savingThrowTypeToImmunity(nSaveType, spellSchool);
    if(immunityType && hasImmunityType(this.host, immunityType, versus)){
      return 2;
    }
    return 0;
  }

  getINT(calculateBonuses = true){
    return calculateBonuses ? this.getAbilityScore(3, this.host.int) : this.host.int;
  }

  /** The number a target must reach to resist this creature's power `spellId`. */
  getSpellSaveDC(spellId = -1){
    const tsl = GameState.GameKey === GameEngineType.TSL;
    const wisMod = Math.floor((this.host.getWIS() - 10) / 2);
    const chaMod = Math.floor((this.host.getCHA() - 10) / 2);
    let dc = 5 + this.host.getTotalClassLevel() + wisMod + chaMod;
    if(tsl && FORCE_SCREAM_POWERS.includes(spellId)) dc += 5;
    if(this.host.getHasFeat(CombatFeatType.FORCE_FOCUS_MASTERY)) return dc + 4;
    if(this.host.getHasFeat(CombatFeatType.FORCE_FOCUS_ADVANCED)) return dc + (tsl ? 3 : 2);
    if(this.host.getHasFeat(CombatFeatType.FORCE_FOCUS)) return dc + (tsl ? 2 : 1);
    return dc;
  }

  getSpellCasterLevel(){
    let level = 0;
    for(let i = 0; i < this.host.classes.length; i++){
      if(this.host.classes[i].spellcaster){
        level += this.host.classes[i].level;
      }
    }
    return level;
  }

  getIsPC(){
    return this.host.isPC;
  }

  getPortraitId(){
    return this.host.portraitId;
  }

  /** The portrait as it is without any pull to the dark side. */
  getPlainPortraitResRef(): string {
    if(this.host.portraitId >= CUSTOM_PORTRAIT_ID && this.host.portraitResRef) return this.host.portraitResRef;
    return this.host.portrait?.baseresref || '';
  }

  getPortraitResRef(){
    if(this.host.portraitId >= CUSTOM_PORTRAIT_ID && this.host.portraitResRef) return this.host.portraitResRef;
    if(!this.host.portrait) return '';
    return this.host.portrait.getPortraitGoodEvil(this.host.goodEvil);
  }

  getWalkRateId(){
    return this.host.walkRate;
  }

  getMovementRate(){
    return this.host.getWalkRateId() | 0;
  }

  /** The name shown on screen: the full name in K1, the first name alone in TSL. */
  getName(){
    return GameState.GameKey === GameEngineType.TSL ? readName(this.host.firstName) : this.getFullName();
  }

  /** First and last name, or whichever one is set. Scripts get this one in both games. */
  getFullName(){
    return [readName(this.host.firstName), readName(this.host.lastName)].filter((part) => part.length).join(' ');
  }

  getAppearance(): SWCreatureAppearance | undefined {
    return this.host.creatureAppearance;
  }

  getHitDistance(){
    return this.host.creatureAppearance?.hitdist ?? 1;
  }

  getHitRadius(){
    return this.host.creatureAppearance?.hitradius ?? 1;
  }

  getCreaturePersonalSpace(){
    return this.host.creatureAppearance?.creperspace ?? 1;
  }

  getPathPersonalSpace(){
    return this.host.creatureAppearance?.perspace ?? 1;
  }

  getMainClass(){
    if(!this.host.classes.length)
      return false;

    return this.host.classes[this.host.classes.length - 1];
  }

  getTotalClassLevel(subtractNegatives = false){
    let total = 0;
    for(let i = 0, len = this.host.classes.length; i < len; i++){
      const cls = this.host.classes[i];
      let lv = cls.level || 0;
      if(subtractNegatives){
        lv = Math.max(0, lv - (cls.negativeLevels || 0));
      }
      total += lv;
    }
    return autoBalancedLevel(this.host, total);
  }

  getForceItemMask(): number {
    let mask = 0;
    const slots = this.host.equipment;
    if(!slots) return 0;
    const items = [
      slots.HEAD, slots.ARMOR, slots.ARMS, slots.RIGHTHAND, slots.LEFTHAND,
      slots.LEFTARMBAND, slots.RIGHTARMBAND, slots.IMPLANT, slots.BELT,
      slots.RIGHTHAND2, slots.LEFTHAND2,
    ];
    for(let i = 0; i < items.length; i++){
      const item = items[i];
      if(!item) continue;
      // baseitems.2da ItemType, not the row id: armor classes 4-9 are
      // 31-36 and the lightsabers 39-41. Robes and clothing add nothing.
      const t = item.baseItem?.itemType | 0;
      switch(t){
        case 0x1f: mask |= 0x01; break;
        case 0x20: mask |= 0x02; break;
        case 0x21: mask |= 0x04; break;
        case 0x22: mask |= 0x08; break;
        case 0x23: mask |= 0x10; break;
        case 0x24: mask |= 0x20; break;
        case 0x27:
        case 0x28:
        case 0x29: mask |= 0x40; break;
      }
    }
    return mask;
  }

  getClassLevel(nClass = 0, subtractNegatives = false){
    for(let i = 0, len = this.host.classes.length; i < len; i++){
      if(this.host.classes[i].id == nClass){
        let lv = this.host.classes[i].level || 0;
        if(subtractNegatives){
          lv = Math.max(0, lv - (this.host.classes[i].negativeLevels || 0));
        }
        return lv;
      }
    }
    return 0;
  }

  canLevelUp(){
    if(this.host.isDead()) return false;
    let level = this.host.getTotalClassLevel();
    const xp = this.runtime.getSWRuleSet?.()?.expTable?.expList?.[level];
    if(typeof xp === 'number'){
      return this.host.getXP() >= xp;
    }
    return false;
  }

  /** The level the creature's experience is worth (exptable row i is the experience for level i + 1). */
  getEffectiveLevel(){
    let level = 0;
    const expList = this.runtime.getSWRuleSet?.()?.expTable?.expList;
    if(expList?.length){
      const xp = this.host.getXP();
      for(let i = 0; i < expList.length; i++){
        // The last row is an unreachable 0xFFFFFFFF: compare unsigned.
        if(xp >= (Number(expList[i]) >>> 0)){
          level = i + 1;
        }
      }
    }
    return level;
  }

  getBaseAttackBonus(){
    // Class BAB only; ability mods are applied in the attack-roll resolver
    let bab = 0;
    for(let i = 0, len = this.host.classes.length; i < len; i++){
      bab += this.host.classes[i].getBaseAttackBonus();
    }
    return bab + autoBalanceAttackBonus(this.host);
  }

  getFeats(){
    return this.host.feats || [];
  }

  getFeat(id = 0){
    let feats = this.host.getFeats();
    for(let i = 0, len = feats.length; i < len; i++){
      if(feats[i].id == id){
        return feats[i];
      }
    }
    return null;
  }

  addFeat(feat: number|TalentFeat = 0){
    if(feat instanceof TalentFeat){
      if(!this.host.getFeat(feat.id)){
        this.host.feats.push(feat);
      }
    }else{
      if(!this.host.getFeat(feat)){
        this.host.feats.push(new TalentFeat(feat));
      }
    }
  }

  getHasFeat(id: number = 0){
    let feats = this.host.getFeats();
    for(let i = 0, len = feats.length; i < len; i++){
      if(feats[i].id == id){
        return true;
      }
    }
    // bonus_feats list from EffectBonusFeat
    if(this.host.effects?.length){
      for(let i = 0; i < this.host.effects.length; i++){
        const e = this.host.effects[i];
        if(e?.type === GameEffectType.EffectBonusFeat && e.getInt(0) === id){
          return true;
        }
      }
    }
    return false;
  }

  getFeatRemainingUses(id: number = 0): number {
    if(!this.host.getHasFeat(id)){
      return 0;
    }
    return 100;
  }

  getHasSkill(value: number){
    return this.host.skills[value].rank > 0;
  }

  getCanUseSkill(value: number): boolean {
    // aliases the mine subskills 100–102 to Demolitions.
    const skillId = value === 100 || value === 101 || value === 102
      ? 1
      : value;
    const skill = this.host.skills[skillId];
    if(!skill) return false;
    if(skillId === SkillType.STEALTH && this.canAlwaysSneak()) return true;
    if(!skill.isUntrained()){
      // stores ranks as signed bytes; 0xff is -1, not 255 ranks.
      return ((skill.rank << 24) >> 24) > 0;
    }
    if(skill.canAllClassesUse()){
      return true;
    }
    for(let i = 0; i < this.host.classes.length; i++){
      const classSkill = skill.classData.get(this.host.classes[i].skillstable);
      if(classSkill?.isClassSkill){
        return true;
      }
    }
    return false;
  }

  /** TSL: Force Camouflage and the Personal Cloaking Shield open Stealth to anyone. */
  canAlwaysSneak(): boolean {
    if(GameState.GameKey !== GameEngineType.TSL) return false;
    return FORCE_CAMOUFLAGE.some((id) => this.host.getHasSpell?.(id))
      || !!this.host.getHasFeat?.(CombatFeatType.PERSONAL_CLOAKING_SHIELD);
  }

  /** TSL: what the better ranks of Force Camouflage add to Stealth. */
  private getForceCamouflageBonus(): number {
    if(GameState.GameKey !== GameEngineType.TSL) return 0;
    const [, improved, master] = FORCE_CAMOUFLAGE;
    if(this.host.getHasSpell?.(master)) return 8;
    return this.host.getHasSpell?.(improved) ? 4 : 0;
  }

  getSkillRank(value: number, raw: boolean = false){
    const skills = this.host.skills;
    if(!skills || value < 0 || value >= skills.length){
      return 0;
    }

    const skill = skills[value] as TalentSkill;
    let rank = ((skill.rank << 24) >> 24);

    if(raw){
      return CreatureStatsService.clampSkillRank(rank);
    }

    if(value === SkillType.STEALTH && rank === 0 && GameState.GameKey === GameEngineType.TSL
      && this.host.getHasSpell?.(FORCE_CAMOUFLAGE[0])){
      rank = 1;
    }

    // Trained-only skills with no ranks contribute nothing.
    if(!skill.isUntrained?.() && rank === 0){
      return 0;
    }

    // Effect skill increase / decrease
    rank += getSkillEffectBonus(this.host, value);

    const keyRaw = skill.getKeyAbility?.() || skill.keyAbility || '';
    const keyNum = parseInt(String(keyRaw), 10);
    const key = Number.isNaN(keyNum) ? String(keyRaw).toLowerCase() : keyNum;

    switch(key){
      case 0:
      case 'str':
        rank += getAbilityModifier(this.host.getSTR());
        if(isCreatureBlind(this.host)) rank -= 4;
        break;
      case 1:
      case 'dex': {
        const dexMod = getAbilityModifier(this.host.getDEX());
        if(this.host.isDebilitated?.()){
          rank += dexMod < 0 ? dexMod : 0;
        }else{
          rank += dexMod;
        }
        if(isCreatureBlind(this.host)) rank -= 4;
        break;
      }
      case 2:
      case 'con':
        rank += getAbilityModifier(this.host.getCON());
        break;
      case 3:
      case 'int':
        rank += getAbilityModifier(this.host.getINT());
        break;
      case 4:
      case 'wis':
        rank += getAbilityModifier(this.host.getWIS());
        break;
      case 5:
      case 'cha':
        rank += getAbilityModifier(this.host.getCHA());
        break;
      default:
        break;
    }

    if(skill.hasArmorCheckPenalty?.() || skill.armorCheckPenalty){
      rank += (this.host.combatInformation?.armorCheckPen | 0);
    }

    rank += this.getSkillFeatBonus(value);
    if(value === SkillType.STEALTH) rank += this.getForceCamouflageBonus();

    return CreatureStatsService.clampSkillRank(rank);
  }

  private static clampSkillRank(rank: number): number {
    if(rank > 0x7e) return 0x7f;
    if(rank < -0x7e) return -0x7f;
    return rank | 0;
  }

  private getSkillFeatBonus(skillId: number): number {
    const has = (id: number) => !!this.host.getHasFeat?.(id);

    switch(skillId){
      case SkillType.COMPUTER_USE:
        if(has(CombatFeatType.GEAR_HEAD_MASTER)) return 3;
        if(has(CombatFeatType.GEAR_HEAD_ADEPT)) return 2;
        if(has(CombatFeatType.GEAR_HEAD)) return 1;
        return 0;
      case SkillType.DEMOLITIONS:
      case SkillType.STEALTH:
        if(has(CombatFeatType.MASTER_CAUTION)) return 3;
        if(has(CombatFeatType.IMPROVED_CAUTION)) return 2;
        if(has(CombatFeatType.CAUTIOUS)) return 1;
        return 0;
      case SkillType.AWARENESS:
      case SkillType.PERSUADE:
      case SkillType.TREAT_INJURY:
        if(has(CombatFeatType.MASTER__EMPATHY)) return 3;
        if(has(CombatFeatType.IMPROVED_EMPATHY)) return 2;
        if(has(CombatFeatType.EMPATHY)) return 1;
        return 0;
      case SkillType.REPAIR:
      case SkillType.SECURITY:
        if(has(CombatFeatType.GEAR_HEAD_MASTER)) return 3;
        if(has(CombatFeatType.GEAR_HEAD_ADEPT)) return 2;
        if(has(CombatFeatType.GEAR_HEAD)) return 1;
        return 0;
      default:
        return 0;
    }
  }

  getSkillLevel(value: number){
    return this.host.getSkillRank(value, false);
  }

  getHasSpell(id = 0){
    return (this.host.getSpell(id) instanceof TalentSpell) ? true : false;
  }

  setCurrentForm(formId = 0){
    if(formId && !this.host.getHasSpell(formId)) return;
    this.host.currentForm = formId || 0;
  }

  getCurrentForm(){
    return this.host.currentForm || 0;
  }

  isFormActive(formId = 0){
    if(!formId || this.host.currentForm != formId) return false;
    if(formId >= 258 && formId <= 264){
      const right = this.host.equipment?.RIGHTHAND;
      const left = this.host.equipment?.LEFTHAND;
      return !!(right?.isLightsaber?.() || left?.isLightsaber?.());
    }
    return true;
  }

  getSpell(id = 0){
    for(let i = 0; i < this.host.classes.length; i++){
      let cls = this.host.classes[i];
      let spells = cls.getSpells();
      for(let j = 0, len = spells.length; j < len; j++){
        let spell = spells[j];
        if(spell.id == id)
          return spell;
      }
    }

    if(typeof this.host.equipment.RIGHTARMBAND != 'undefined'){
      let spells = this.host.equipment.RIGHTARMBAND.getSpells();
      for(let i = 0, len = spells.length; i < len; i++){
        if(spells[i].id == id){
          return spells[i];
        }
      }
    }

    if(typeof this.host.equipment.LEFTARMBAND != 'undefined'){
      let spells = this.host.equipment.LEFTARMBAND.getSpells();
      for(let i = 0, len = spells.length; i < len; i++){
        if(spells[i].id == id){
          return spells[i];
        }
      }
    }

    return undefined;
  }

  hasTalent(talent: TalentObject){
    if(typeof talent == 'undefined' || this.host.isDead()) return false;
    if((talent.objectType & TalentObjectType.TalentSpell) !== 0){
      return this.hasPowerTalent(talent.id);
    }
    if((talent.objectType & TalentObjectType.TalentFeat) !== 0){
      return this.host.getFeatRemainingUses(talent.id) !== 0;
    }
    if((talent.objectType & TalentObjectType.TalentSkill) !== 0){
      if(this.host.getSkillRank(talent.id) > 0) return true;
      return !!this.host.skills[talent.id]?.isUntrained() && this.getCanUseSkill(talent.id);
    }
    return false;
  }

  /**
   * A power the creature can use now: known to one of its classes with the
   * Force points to pay, or, through a class that isn't a Jedi one, a special
   * ability or an item. None while its AI state rules powers out.
   */
  private hasPowerTalent(spellId: number): boolean {
    if(!canUseForcePowersByAIState(this.host)) return false;
    return this.host.classes.some((cls) => {
      const spell = cls.getSpells().find((known: TalentSpell) => known.id === spellId);
      if(spell && this.hasForcePointsFor(spell)) return true;
      if(isTSLJediClass(cls.id)) return false;
      return !!this.getReadySpecialAbility(spellId) || !!findItemForPower(this.host, spellId);
    });
  }

  getTalents(){

    let talents: TalentObject[] = [];

    //Merge Spell Talents from all classs
    for(let i = 0; i < this.host.classes.length; i++){
      talents = talents.concat(this.host.classes[i].getSpells());
    }

    //Merge Feat Talents
    talents = talents.concat(this.host.feats);
    //Merge Skill Talents
    talents = talents.concat(this.host.skills);

    return talents;

  }

  getSpells(): TalentSpell[] {
    const spells: TalentSpell[] = [];

    for(let i = 0, len = this.host.classes.length; i < len; i++){
      spells.push(...this.host.classes[i].getSpells());
    }

    if(typeof this.host.equipment.RIGHTARMBAND != 'undefined'){
      spells.push(...this.host.equipment.RIGHTARMBAND.getSpells());
    }

    if(typeof this.host.equipment.LEFTARMBAND != 'undefined'){
      spells.push(...this.host.equipment.LEFTARMBAND.getSpells());
    }

    return spells;
  }

  getClassSpells(){
    const spells = [];

    for(let i = 0, len = this.host.classes.length; i < len; i++){
      spells.push(...this.host.classes[i].getSpells());
    }

    return spells;
  }

  /**
   * A random feat or Force power whose category fits `category`. Skills are
   * never returned: AI scripts hand the result straight to
   * ActionUseTalentOnObject, and a skill there does nothing, so the creature
   * stood idle instead of attacking.
   */
  getRandomTalent(category = 0, _inclusion = 0){
    return this.pickTalent(category, false);
  }

  /**
   * The best feat or Force power whose category fits. The scripts' challenge
   * rating limit is no real limit in either game: anything but -1 only turns
   * on picking the best instead of a random one.
   */
  getTalentBest(nCategory = 0, nCRMax = 0, _nInclusion = 0, nExcludeType = -1, nExcludeId = -1){
    return this.pickTalent(nCategory, (nCRMax | 0) !== -1, nExcludeType | 0, nExcludeId | 0);
  }

  /**
   * A coin flip picks whether powers or feats are tried first; the other kind
   * is the fallback. Special abilities come before known powers, and those
   * before the powers of items.
   */
  private pickTalent(
    category: number, best: boolean, excludeType = -1, excludeId = -1
  ): TalentObject | undefined {
    if(this.host.isDead()) return undefined;
    const fits = (talent: TalentObject) =>
      typeof talent?.category === 'number' && talent.category >= 0 &&
      CreatureStatsService.talentCategoryFits(talent.category, category);
    const isExcluded = (type: number, id: number) => excludeType === type && excludeId === id;

    const powers = () => {
      const suitable = (spells: TalentSpell[]) => spells.filter((spell) =>
        fits(spell) && !isExcluded(EXCLUDE_POWER, spell.id) && this.canPickSpell(spell));
      const abilities = (this.host.specialAbilities ?? [])
        .filter((ability) => ability?.spellFlags === 1 && !isExcluded(EXCLUDE_POWER, ability.spell))
        .map((ability) => new TalentSpell(ability.spell))
        .filter((spell) => fits(spell) && !spell.exclusion && this.hasPowerTalent(spell.id));
      if(abilities.length) return pickOne(best ? highestRated(abilities) : abilities);
      // The first class with a match decides, and its best is simply the last
      // one learned.
      for(const cls of this.host.classes){
        const known = suitable(cls.getSpells());
        if(known.length) return best ? known[known.length - 1] : pickOne(known);
      }
      // What is left out only goes for worn items, not for the ones carried.
      const items = listItemPowers(this.host)
        .map(({ item, propertyIndex, spellId, equipped }) => {
          const spell = new TalentSpell(spellId);
          spell.setItem(item);
          spell.setItemPropertyIndex(propertyIndex);
          return { spell, equipped };
        })
        .filter(({ spell, equipped }) =>
          fits(spell) && (!equipped || (!spell.exclusion && !isExcluded(EXCLUDE_POWER, spell.id))))
        .map(({ spell }) => spell);
      return pickOne(best ? highestRated(items) : items);
    };
    const feats = () => {
      const usable = this.host.feats.filter((feat) =>
        fits(feat) && !feat.exclusion && !isExcluded(EXCLUDE_FEAT, feat.id) &&
        this.host.getFeatRemainingUses(feat.id) !== 0);
      return pickOne(best ? highestRated(usable) : usable);
    };

    if(Math.random() < 0.5) return powers() ?? feats();
    // Excluding every feat (id -1) leaves the feats in but drops the fallback.
    return feats() ?? (isExcluded(EXCLUDE_FEAT, -1) ? undefined : powers());
  }

  /**
   * Talent category match, one hex digit at a time: an F digit in the wanted
   * category accepts any value there, every other digit must be equal.
   */
  static talentCategoryFits(talentCategory: number, wanted: number): boolean {
    for(let shift = 0; shift < 16; shift += 4){
      const want = (wanted >>> shift) & 0xf;
      if(want !== 0xf && want !== ((talentCategory >>> shift) & 0xf)) return false;
    }
    return true;
  }

  isSimpleCreature(){
    if(!this.host.creatureAppearance) return false;
    return this.host.creatureAppearance.modeltype === 'S' || this.host.creatureAppearance.modeltype === 'L';
  }

  getRace(){
    return this.host.race;
  }

  getSubRace(){
    return this.host.subraceIndex | 0;
  }

  getGender(){
    return this.host.gender;
  }
}
