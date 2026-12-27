import { CombatRound } from "@engine/combat/CombatRound";
import { type CreatureClass } from "@engine/combat/CreatureClass";
import { EffectACDecrease, EffectSetState } from "@engine/effects";
import { isLinkImmune } from "@engine/effects/linkImmunity";
import { CombatFeatType } from "@core/enums/combat/CombatFeatType";
import { TalentObjectType } from "@engine/enums/engine";
import { GameEffectDurationType } from "@core/enums/effects";
import { GameEffectSetStateType } from "@core/enums/effects/GameEffectSetStateType";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { ModuleItemProperty } from "@core/enums/module/ModuleItemProperty";
import type { Item } from "@engine/module/Item";
import { GameState } from "@engine/runtime/GameState";
import { TwoDAManager } from "@core/managers/TwoDAManager";
import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { GFFField } from "@core/resource/GFFField";
import { GFFStruct } from "@core/resource/GFFStruct";
import { TwoDAObject } from "@core/resource/TwoDAObject";
import { TalentObject } from "@engine/talents/TalentObject";
import type { GameEffect } from "@engine/effects/GameEffect";

import { isCreature } from "@engine/module/guards/isCreature";

/** Resolve*SpecialAttack ACDECREASE duration (seconds). */
const FEAT_PENALTY_DURATION_SEC = 3;
/** Crit Strike / Sniper SETSTATE stun duration (seconds). */
const FEAT_STUN_DURATION_SEC = 6;

/**
 * TalentFeat class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file TalentFeat.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class TalentFeat extends TalentObject {
  rowLabel: number;
  label: string;
  name: number; //TLK
  description: number; //TLK
  icon: string;
  minCharLevel: number;
  minAttackBonus: number;
  minStr: number;
  minDex: number;
  minInt: number;
  minWis: number;
  minSpellLvl: number;
  prereqFeat1: number;
  prereqFeat2: number;
  gainMultiple: number;
  effectsStack: number;
  allClassesCanUse: number;
  spellId: number;
  /** The next rank of this feat, -1 for the last. */
  successor: number;
  crValue: number;
  usesPerDay: number;
  masterFeat: number;
  targetSelf: number;
  orReqFeat0: number;
  orReqFeat1: number;
  orReqFeat2: number;
  orReqFeat3: number;
  orReqFeat4: number;
  reqSkill: number;
  constant: string;
  toolsCategories: number;
  hostileFeat: number;
  scdList: number;
  scdGranted: number;
  scdRecom: number;
  solList: number;
  solGranted: number;
  solRecom: number;
  sctList: number;
  sctGranted: number;
  sctRecom: number;
  jcnList: number;
  jcnGranted: number;
  jcnPcGranted: number;
  jcnRecom: number;
  jgdList: number;
  jgdGranted: number;
  jgdPcGranted: number;
  jgdRecom: number;
  jsnList: number;
  jsnGranted: number;
  jsnPcGranted: number;
  jsnRecom: number;
  sasList: number;
  sasGranted: number;
  sasRecom: number;
  sldList: number;
  sldGranted: number;
  sldRecom: number;
  smaList: number;
  smaGranted: number;
  smaRecom: number;
  jwaList: number;
  jwaGranted: number;
  jwaRecom: number;
  jmaList: number;
  jmaGranted: number;
  jmaRecom: number;
  jwmList: number;
  jwmGranted: number;
  jwmRecom: number;
  tecList: number;
  tecGranted: number;
  tecRecom: number;
  drxList: number;
  drxGranted: number;
  drxRecom: number;
  drcList: number;
  drcGranted: number;
  drcRecom: number;
  handmaiden: number;
  baodur: number;
  hanharr: number;
  hk47: number;
  g0t0: number;
  atton: number;
  kreia: number;
  exclusion: number;
  useType: number;
  pips: number;

  nextFeat: TalentFeat;

  constructor( id = 0, loadRules = true){
    super(id);
    this.objectType = TalentObjectType.TalentObject | TalentObjectType.TalentFeat;

    if(loadRules){
      this.loadRulesFromId(this.id);
    }
  }

  setId( value = 0 ){
    this.id = value;
    this.loadRulesFromId(this.id);
  }

  /** Copy rule fields from SWRuleSet cache or fall back to feat.2da. */
  loadRulesFromId(id: number = this.id){
    const cached = GameState.SWRuleSet?.feats?.[id];
    if(cached && cached !== this){
      this.copyRulesFrom(cached);
      this.id = id;
      return;
    }
    const row = TwoDAManager.datatables.get('feat')?.rows?.[id];
    if(row){
      this.apply2DA(row);
    }
  }

  copyRulesFrom(src: TalentFeat){
    const skip = new Set(['nextFeat', 'oCaster', 'oTarget', 'objectType']);
    for(const key of Object.keys(src)){
      if(skip.has(key)) continue;
      const v = (src as any)[key];
      if(typeof v === 'function') continue;
      (this as any)[key] = v;
    }
  }

  useTalentOnObject(oTarget: GameObject, oCaster: GameObject){
    super.useTalentOnObject(oTarget, oCaster);

    //MELEE
    if(this.category == 0x1104){
      oCaster.attackCreature(oTarget, this);
      return;
    }

    //RANGED
    if(this.category == 0x1111){
      oCaster.attackCreature(oTarget, this);
      return;
    }

  }

  inRange(oTarget: GameObject, oCaster: GameObject){
    if(oTarget == oCaster){
      return true;
    }
    let distance = oCaster.position.distanceTo(oTarget.position);
    let rangeTolerance = 0.25;

    //MELEE
    if(this.category == 0x1104){
      return distance <= 2.0 + rangeTolerance;
    }

    //RANGED
    if(this.category == 0x1111){
      return distance <= 15.0 + rangeTolerance;
    }

    return true;
  }

  getCastRange(){
    //MELEE
    if(this.category == 0x1104){
      return 2.0;
    }

    //RANGED
    if(this.category == 0x1111){
      return 15;
    }

    return 1;
  }

  getArmorClassPenalty(){
    // Flurry costs less Defense in TSL, and Master Flurry none.
    if(GameState.GameKey === GameEngineType.TSL){
      switch(this.id){
        case CombatFeatType.FLURRY: return 2;
        case CombatFeatType.IMPROVED_FLURRY: return 1;
        case CombatFeatType.MASTER_FLURRY: return 0;
      }
    }
    switch(this.id){
      case CombatFeatType.FLURRY:
      case CombatFeatType.RAPID_SHOT:
        return 4;
      case CombatFeatType.IMPROVED_FLURRY:
      case CombatFeatType.IMPROVED_RAPID_SHOT:
        return 2;
      case CombatFeatType.MASTER_FLURRY:
      case CombatFeatType.MASTER_RAPID_SHOT:
        return 1;
      case CombatFeatType.CRITICAL_STRIKE:
      case CombatFeatType.IMPROVED_CRITICAL_STRIKE:
      case CombatFeatType.MASTER_CRITICAL_STRIKE:
      case CombatFeatType.SNIPER_SHOT:
      case CombatFeatType.IMPROVED_SNIPER_SHOT:
      case CombatFeatType.MASTER_SNIPER_SHOT:
        return 5;
    }
    return 0;
  }

  /** What the move adds to or takes off the attack roll. */
  getAttackModifier(weapon?: Item): number {
    const isTSL = GameState.GameKey === GameEngineType.TSL;
    const rapidShot = isTSL && weapon?.hasProperty(ModuleItemProperty.RapidShotBonus) ? 1 : 0;
    switch(this.id){
      case CombatFeatType.FLURRY:
        return -4;
      case CombatFeatType.RAPID_SHOT:
        return -4 + rapidShot;
      case CombatFeatType.IMPROVED_FLURRY:
        return -2;
      case CombatFeatType.IMPROVED_RAPID_SHOT:
        return -2 + rapidShot;
      case CombatFeatType.MASTER_FLURRY:
        return isTSL ? 0 : -1;
      case CombatFeatType.MASTER_RAPID_SHOT:
        return -1 + rapidShot;
      case CombatFeatType.POWER_ATTACK:
      case CombatFeatType.IMPROVED_POWER_ATTACK:
      case CombatFeatType.MASTER_POWER_ATTACK:
      case CombatFeatType.POWER_BLAST:
      case CombatFeatType.IMPROVED_POWER_BLAST:
      case CombatFeatType.MASTER_POWER_BLAST:
        return -3;
      case CombatFeatType.SNIPER_SHOT:
      case CombatFeatType.IMPROVED_SNIPER_SHOT:
      case CombatFeatType.MASTER_SNIPER_SHOT:
        return isTSL && weapon?.hasProperty(ModuleItemProperty.SniperBonus) ? 4 : 0;
      case CombatFeatType.FORCE_JUMP_ADVANCED:
        return 2;
      case CombatFeatType.FORCE_JUMP_MASTERY:
        return 4;
    }
    return 0;
  }

  getDamageBonus(){
    const isTSL = GameState.GameKey === GameEngineType.TSL;
    switch(this.id){
      case CombatFeatType.POWER_ATTACK:
      case CombatFeatType.POWER_BLAST:
        return isTSL ? 3 : 5;
      case CombatFeatType.IMPROVED_POWER_ATTACK:
      case CombatFeatType.IMPROVED_POWER_BLAST:
        return isTSL ? 7 : 8;
      case CombatFeatType.MASTER_POWER_ATTACK:
      case CombatFeatType.MASTER_POWER_BLAST:
        return isTSL ? 12 : 10;
      case CombatFeatType.FORCE_JUMP_ADVANCED:
        return 2;
      case CombatFeatType.FORCE_JUMP_MASTERY:
        return 4;
    }
    return 0;
  }
  
  impactCaster(object: GameObject){
    if(!isCreature(object)) return;

    // AC penalties (Flurry / Crit Strike / Sniper / Rapid Shot) — 
    // ResolveMeleeSpecialAttack / ResolveRangedSpecialAttack.
    // Attack/damage modifiers stay in CombatRound (not EffectAttackDecrease).
    const armorClassPenalty = this.getArmorClassPenalty();
    if(armorClassPenalty > 0){
      const acDecreaseEffect = new EffectACDecrease();
      acDecreaseEffect.setDurationType(GameEffectDurationType.TEMPORARY);
      acDecreaseEffect.setDuration(FEAT_PENALTY_DURATION_SEC);
      acDecreaseEffect.setInt(0, 0);
      acDecreaseEffect.setInt(1, armorClassPenalty);
      acDecreaseEffect.setInt(2, GameState.SWRuleSet?.racialTypeCount ?? 0);
      acDecreaseEffect.setInt(5, 0x4007);
      this.applyTemporaryExpire(acDecreaseEffect, FEAT_PENALTY_DURATION_SEC);
      acDecreaseEffect.setCreator(object);
      object.addEffect(acDecreaseEffect);
    }
  }

  /**
   * on-hit SETSTATE stun from Crit Strike (STR DC) / Sniper Shot (INT DC).
   * ResolveMeleeSpecialAttack / ResolveRangedSpecialAttack —
   * Fort save DC = total level + ability mod; duration 6s; state = CUT_SCENE_STUNNED.
   * Caller queues the returned effect onto the first swing's CombatAttackData.
   */
  impactTarget(caster: GameObject, target: GameObject): GameEffect | undefined {
    if(!isCreature(caster)) return undefined;
    if(!isCreature(target)) return undefined;

    const meleeStun =
      this.id === CombatFeatType.CRITICAL_STRIKE ||
      this.id === CombatFeatType.IMPROVED_CRITICAL_STRIKE ||
      this.id === CombatFeatType.MASTER_CRITICAL_STRIKE;
    const rangedStun =
      this.id === CombatFeatType.SNIPER_SHOT ||
      this.id === CombatFeatType.IMPROVED_SNIPER_SHOT ||
      this.id === CombatFeatType.MASTER_SNIPER_SHOT;
    if(!meleeStun && !rangedStun) return undefined;

    const attacker = caster as Creature;
    const defender = target as Creature;
    const abilityMod = meleeStun
      ? CombatRound.GetMod(attacker.getSTR())
      : CombatRound.GetMod(attacker.getINT());
    const dc = (attacker.getTotalClassLevel() & 0xff) + abilityMod;

    const stun = new EffectSetState();
    stun.setInt(0, GameEffectSetStateType.CUT_SCENE_STUNNED);
    stun.setDurationType(GameEffectDurationType.TEMPORARY);
    stun.setDuration(FEAT_STUN_DURATION_SEC);
    stun.setCreator(attacker);
    this.applyTemporaryExpire(stun, FEAT_STUN_DURATION_SEC);

    if(isLinkImmune(defender, stun)){
      return undefined;
    }
    // FortitudeSave (SavingThrowRoll type 1) — apply only on failure
    if(defender.fortitudeSave(dc, 0, attacker)){
      return undefined;
    }
    return stun;
  }

  private applyTemporaryExpire(effect: GameEffect, durationSec: number){
    const timeManager = GameState.module?.timeManager;
    if(!timeManager || durationSec <= 0) return;
    const future = timeManager.getFutureTimeFromSeconds(durationSec);
    effect.setExpireDay(future.pauseDay);
    effect.setExpireTime(future.pauseTime);
  }

  /** Column prefix from classes.2da featstable (sol/scd/sct/...), not skillstable. */
  private getFeatTableKey(classData: CreatureClass): string {
    return (classData?.featstable || '').toLowerCase();
  }

  /** in-game skill entry SetSkill (feat branch) — icon resref. */
  getIcon(){
    return this.icon || '';
  }

  /** in-game skill entry SetSkill (feat branch) — name TLK. */
  getName(){
    return this.name != null && this.name != -1
      ? (GameState.TLKManager.GetStringById(this.name)?.Value ?? this.label ?? '')
      : (this.label || '');
  }

  /**
   * TSL: only the player character starts with this feat in this class. The
   * table also marks Force Chain, which is off every class list and so is not given.
   */
  isPlayerGranted(classData: CreatureClass): boolean {
    if(!classData.isFeatAvailable(this)) return false;
    switch(this.getFeatTableKey(classData)){
      case 'jcn': return this.jcnPcGranted === 1;
      case 'jgd': return this.jgdPcGranted === 1;
      case 'jsn': return this.jsnPcGranted === 1;
      default: return false;
    }
  }

  getGranted(classData: CreatureClass): number {
    switch(this.getFeatTableKey(classData)){
      case 'scd':
        return this.scdGranted;
      case 'sol':
        return this.solGranted;
      case 'sct':
        return this.sctGranted;
      case 'jcn':
        return this.jcnGranted;
      case 'jgd':
        return this.jgdGranted;
      case 'jsn':
        return this.jsnGranted; 
      case 'sas':
        return this.sasGranted;
      case 'sld':
        return this.sldGranted;
      case 'sma':
        return this.smaGranted;   
      case 'jwa':
        return this.jwaGranted;
      case 'jma':
        return this.jmaGranted;
      case 'jwm':
        return this.jwmGranted; 
      case 'tec':
        return this.tecGranted;
      case 'drx':
        return this.drxGranted;
      case 'drc':
        return this.drcGranted; 
      default:
        return -1;
    }
  }

  getRecom(classData: CreatureClass): number {
    switch(this.getFeatTableKey(classData)){
      case 'scd':
        return this.scdRecom;
      case 'sol':
        return this.solRecom; 
      case 'sct':
        return this.sctRecom;
      case 'jcn':
        return this.jcnRecom;
      case 'jgd':
        return this.jgdRecom; 
      case 'jsn':
        return this.jsnRecom;
      case 'sas':
        return this.sasRecom;
      case 'sld':
        return this.sldRecom;   
      case 'sma':
        return this.smaRecom;
      case 'jwa':
        return this.jwaRecom;
      case 'jma':
        return this.jmaRecom;
      case 'jwm':
        return this.jwmRecom;
      case 'tec':
        return this.tecRecom;
      case 'drx':
        return this.drxRecom;
      case 'drc':
        return this.drcRecom;
      default:
        return -1;
    }
  }

  getList(classData: CreatureClass): number {
    switch(this.getFeatTableKey(classData)){
      case 'scd':
        return this.scdList;
      case 'sol':
        return this.solList;
      case 'sct':
        return this.sctList;
      case 'jcn':
        return this.jcnList;
      case 'jgd':
        return this.jgdList;
      case 'jsn':
        return this.jsnList;
      case 'sas':
        return this.sasList;
      case 'sld':
        return this.sldList;
      case 'sma':
        return this.smaList;
      case 'jwa':
        return this.jwaList;
      case 'jma':
        return this.jmaList;  
      case 'jwm':
        return this.jwmList;
      case 'tec':
        return this.tecList;
      case 'drx':
        return this.drxList;
      case 'drc':
        return this.drcList;
      default:
        return -1;
    }
  }

  apply2DA(row: any = {}){
    if (row.hasOwnProperty('__rowlabel'))
      this.rowLabel = TwoDAObject.normalizeValue(row.__rowlabel, 'number', 0);

    if (row.hasOwnProperty('label'))
      this.label = TwoDAObject.normalizeValue(row.label, 'string', '');

    if (row.hasOwnProperty('name'))
      this.name = TwoDAObject.normalizeValue(row.name, 'number', -1);

    if (row.hasOwnProperty('description'))
      this.description = TwoDAObject.normalizeValue(row.description, 'number', -1);

    if (row.hasOwnProperty('icon'))
      this.icon = TwoDAObject.normalizeValue(row.icon, 'string', '');

    if (row.hasOwnProperty('mincharlevel'))
      this.minCharLevel = TwoDAObject.normalizeValue(row.mincharlevel, 'number', 0);

    if (row.hasOwnProperty('minattackbonus'))
      this.minAttackBonus = TwoDAObject.normalizeValue(row.minattackbonus, 'number', -1);

    if (row.hasOwnProperty('minstr'))
      this.minStr = TwoDAObject.normalizeValue(row.minstr, 'number', -1);

    if (row.hasOwnProperty('mindex'))
      this.minDex = TwoDAObject.normalizeValue(row.mindex, 'number', -1);

    if (row.hasOwnProperty('minint'))
      this.minInt = TwoDAObject.normalizeValue(row.minint, 'number', -1);

    if (row.hasOwnProperty('minwis'))
      this.minWis = TwoDAObject.normalizeValue(row.minwis, 'number', -1);

    if (row.hasOwnProperty('minspelllvl'))
      this.minSpellLvl = TwoDAObject.normalizeValue(row.minspelllvl, 'number', -1);

    if (row.hasOwnProperty('prereqfeat1'))
      this.prereqFeat1 = TwoDAObject.normalizeValue(row.prereqfeat1, 'number', -1);

    if (row.hasOwnProperty('prereqfeat2'))
      this.prereqFeat2 = TwoDAObject.normalizeValue(row.prereqfeat2, 'number', -1);

    if (row.hasOwnProperty('gainmultiple'))
      this.gainMultiple = TwoDAObject.normalizeValue(row.gainmultiple, 'number', 0);

    if (row.hasOwnProperty('effectsstack'))
      this.effectsStack = TwoDAObject.normalizeValue(row.effectsstack, 'number', 0);

    if (row.hasOwnProperty('allclassescanuse'))
      this.allClassesCanUse = TwoDAObject.normalizeValue(row.allclassescanuse, 'number', 0);

    if (row.hasOwnProperty('category'))
      this.category = TwoDAObject.normalizeValue(row.category, 'number', -1);

    if (row.hasOwnProperty('maxcr'))
      this.maxCR = TwoDAObject.normalizeValue(row.maxcr, 'number', -1);

    if (row.hasOwnProperty('spellid'))
      this.spellId = TwoDAObject.normalizeValue(row.spellid, 'number', -1);

    if (row.hasOwnProperty('successor'))
      this.successor = TwoDAObject.normalizeValue(row.successor, 'number', -1);

    if (row.hasOwnProperty('crvalue'))
      this.crValue = TwoDAObject.normalizeValue(row.crvalue, 'number', -1);

    if (row.hasOwnProperty('usesperday'))
      this.usesPerDay = TwoDAObject.normalizeValue(row.usesperday, 'number', -1);

    if (row.hasOwnProperty('masterfeat'))
      this.masterFeat = TwoDAObject.normalizeValue(row.masterfeat, 'number', -1);

    if (row.hasOwnProperty('targetself'))
      this.targetSelf = TwoDAObject.normalizeValue(row.targetself, 'number', -1);

    if (row.hasOwnProperty('orreqfeat0'))
      this.orReqFeat0 = TwoDAObject.normalizeValue(row.orreqfeat0, 'number', -1);

    if (row.hasOwnProperty('orreqfeat1'))
      this.orReqFeat1 = TwoDAObject.normalizeValue(row.orreqfeat1, 'number', -1);

    if (row.hasOwnProperty('orreqfeat2'))
      this.orReqFeat2 = TwoDAObject.normalizeValue(row.orreqfeat2, 'number', -1);

    if (row.hasOwnProperty('orreqfeat3'))
      this.orReqFeat3 = TwoDAObject.normalizeValue(row.orreqfeat3, 'number', -1);

    if (row.hasOwnProperty('orreqfeat4'))
      this.orReqFeat4 = TwoDAObject.normalizeValue(row.orreqfeat4, 'number', -1);

    if (row.hasOwnProperty('reqskill'))
      this.reqSkill = TwoDAObject.normalizeValue(row.reqskill, 'number', -1);

    if (row.hasOwnProperty('constant'))
      this.constant = TwoDAObject.normalizeValue(row.constant, 'string', '');

    if (row.hasOwnProperty('toolscategories'))
      this.toolsCategories = TwoDAObject.normalizeValue(row.toolscategories, 'number', 0);

    if (row.hasOwnProperty('hostilefeat'))
      this.hostileFeat = TwoDAObject.normalizeValue(row.hostilefeat, 'number', -1);

    // Add parsing for the new properties
    if (row.hasOwnProperty('scd_list'))
      this.scdList = TwoDAObject.normalizeValue(row.scd_list, 'number', -1);

    if (row.hasOwnProperty('scd_granted'))
      this.scdGranted = TwoDAObject.normalizeValue(row.scd_granted, 'number', -1);

    if (row.hasOwnProperty('scd_recom'))
      this.scdRecom = TwoDAObject.normalizeValue(row.scd_recom, 'number', -1);

    if (row.hasOwnProperty('sol_list'))
      this.solList = TwoDAObject.normalizeValue(row.sol_list, 'number', -1);

    if (row.hasOwnProperty('sol_granted'))
      this.solGranted = TwoDAObject.normalizeValue(row.sol_granted, 'number', -1);

    if (row.hasOwnProperty('sol_recom'))
      this.solRecom = TwoDAObject.normalizeValue(row.sol_recom, 'number', -1);

    if (row.hasOwnProperty('sct_list'))
      this.sctList = TwoDAObject.normalizeValue(row.sct_list, 'number', -1);

    if (row.hasOwnProperty('sct_granted'))
      this.sctGranted = TwoDAObject.normalizeValue(row.sct_granted, 'number', -1);

    if (row.hasOwnProperty('sct_recom'))
      this.sctRecom = TwoDAObject.normalizeValue(row.sct_recom, 'number', -1);

    if (row.hasOwnProperty('jcn_list'))
      this.jcnList = TwoDAObject.normalizeValue(row.jcn_list, 'number', -1);

    if (row.hasOwnProperty('jcn_granted'))
      this.jcnGranted = TwoDAObject.normalizeValue(row.jcn_granted, 'number', -1);

    if (row.hasOwnProperty('jcn_pc_granted'))
      this.jcnPcGranted = TwoDAObject.normalizeValue(row.jcn_pc_granted, 'number', -1);

    if (row.hasOwnProperty('jcn_recom'))
      this.jcnRecom = TwoDAObject.normalizeValue(row.jcn_recom, 'number', -1);

    if (row.hasOwnProperty('jgd_list'))
      this.jgdList = TwoDAObject.normalizeValue(row.jgd_list, 'number', -1);

    if (row.hasOwnProperty('jgd_granted'))
      this.jgdGranted = TwoDAObject.normalizeValue(row.jgd_granted, 'number', -1);

    if (row.hasOwnProperty('jgd_pc_granted'))
      this.jgdPcGranted = TwoDAObject.normalizeValue(row.jgd_pc_granted, 'number', -1);

    if (row.hasOwnProperty('jgd_recom'))
      this.jgdRecom = TwoDAObject.normalizeValue(row.jgd_recom, 'number', -1);

    if (row.hasOwnProperty('jsn_list'))
      this.jsnList = TwoDAObject.normalizeValue(row.jsn_list, 'number', -1);

    if (row.hasOwnProperty('jsn_granted'))
      this.jsnGranted = TwoDAObject.normalizeValue(row.jsn_granted, 'number', -1);

    if (row.hasOwnProperty('jsn_pc_granted'))
      this.jsnPcGranted = TwoDAObject.normalizeValue(row.jsn_pc_granted, 'number', -1);

    if (row.hasOwnProperty('jsn_recom'))
      this.jsnRecom = TwoDAObject.normalizeValue(row.jsn_recom, 'number', -1);

    if (row.hasOwnProperty('sas_list'))
      this.sasList = TwoDAObject.normalizeValue(row.sas_list, 'number', -1);

    if (row.hasOwnProperty('sas_granted'))
      this.sasGranted = TwoDAObject.normalizeValue(row.sas_granted, 'number', -1);

    if (row.hasOwnProperty('sas_recom'))
      this.sasRecom = TwoDAObject.normalizeValue(row.sas_recom, 'number', -1);

    if (row.hasOwnProperty('sld_list'))
      this.sldList = TwoDAObject.normalizeValue(row.sld_list, 'number', -1);

    if (row.hasOwnProperty('sld_granted'))
      this.sldGranted = TwoDAObject.normalizeValue(row.sld_granted, 'number', -1);

    if (row.hasOwnProperty('sld_recom'))
      this.sldRecom = TwoDAObject.normalizeValue(row.sld_recom, 'number', -1);

    if (row.hasOwnProperty('sma_list'))
      this.smaList = TwoDAObject.normalizeValue(row.sma_list, 'number', -1);

    if (row.hasOwnProperty('sma_granted'))
      this.smaGranted = TwoDAObject.normalizeValue(row.sma_granted, 'number', -1);

    if (row.hasOwnProperty('sma_recom'))
      this.smaRecom = TwoDAObject.normalizeValue(row.sma_recom, 'number', -1);

    if (row.hasOwnProperty('jwa_list'))
      this.jwaList = TwoDAObject.normalizeValue(row.jwa_list, 'number', -1);

    if (row.hasOwnProperty('jwa_granted'))
      this.jwaGranted = TwoDAObject.normalizeValue(row.jwa_granted, 'number', -1);

    if (row.hasOwnProperty('jwa_recom'))
      this.jwaRecom = TwoDAObject.normalizeValue(row.jwa_recom, 'number', -1);

    if (row.hasOwnProperty('jma_list'))
      this.jmaList = TwoDAObject.normalizeValue(row.jma_list, 'number', -1);

    if (row.hasOwnProperty('jma_granted'))
      this.jmaGranted = TwoDAObject.normalizeValue(row.jma_granted, 'number', -1);

    if (row.hasOwnProperty('jma_recom'))
      this.jmaRecom = TwoDAObject.normalizeValue(row.jma_recom, 'number', -1);

    if (row.hasOwnProperty('jwm_list'))
      this.jwmList = TwoDAObject.normalizeValue(row.jwm_list, 'number', -1);

    if (row.hasOwnProperty('jwm_granted'))
      this.jwmGranted = TwoDAObject.normalizeValue(row.jwm_granted, 'number', -1);

    if (row.hasOwnProperty('jwm_recom'))
      this.jwmRecom = TwoDAObject.normalizeValue(row.jwm_recom, 'number', -1);

    if (row.hasOwnProperty('tec_list'))
      this.tecList = TwoDAObject.normalizeValue(row.tec_list, 'number', -1);

    if (row.hasOwnProperty('tec_granted'))
      this.tecGranted = TwoDAObject.normalizeValue(row.tec_granted, 'number', -1);

    if (row.hasOwnProperty('tec_recom'))
      this.tecRecom = TwoDAObject.normalizeValue(row.tec_recom, 'number', -1);

    if (row.hasOwnProperty('drx_list'))
      this.drxList = TwoDAObject.normalizeValue(row.drx_list, 'number', -1);

    if (row.hasOwnProperty('drx_granted'))
      this.drxGranted = TwoDAObject.normalizeValue(row.drx_granted, 'number', -1);

    if (row.hasOwnProperty('drx_recom'))
      this.drxRecom = TwoDAObject.normalizeValue(row.drx_recom, 'number', -1);

    if (row.hasOwnProperty('drc_list'))
      this.drcList = TwoDAObject.normalizeValue(row.drc_list, 'number', -1);

    if (row.hasOwnProperty('drc_granted'))
      this.drcGranted = TwoDAObject.normalizeValue(row.drc_granted, 'number', -1);

    if (row.hasOwnProperty('drc_recom'))
      this.drcRecom = TwoDAObject.normalizeValue(row.drc_recom, 'number', -1);

    if (row.hasOwnProperty('handmaiden'))
      this.handmaiden = TwoDAObject.normalizeValue(row.handmaiden, 'number', 0);

    if (row.hasOwnProperty('baodur'))
      this.baodur = TwoDAObject.normalizeValue(row.baodur, 'number', 0);

    if (row.hasOwnProperty('hanharr'))
      this.hanharr = TwoDAObject.normalizeValue(row.hanharr, 'number', 0);

    if (row.hasOwnProperty('hk47'))
      this.hk47 = TwoDAObject.normalizeValue(row.hk47, 'number', 0);

    if (row.hasOwnProperty('g0t0'))
      this.g0t0 = TwoDAObject.normalizeValue(row.g0t0, 'number', 0);

    if (row.hasOwnProperty('atton'))
      this.atton = TwoDAObject.normalizeValue(row.atton, 'number', 0);

    if (row.hasOwnProperty('kreia'))
      this.kreia = TwoDAObject.normalizeValue(row.kreia, 'number', 0);

    if (row.hasOwnProperty('exclusion'))
      this.exclusion = TwoDAObject.normalizeValue(row.exclusion, 'number', 0);

    if (row.hasOwnProperty('usetype'))
      this.useType = TwoDAObject.normalizeValue(row.usetype, 'number', -1);

    if (row.hasOwnProperty('pips'))
      this.pips = TwoDAObject.normalizeValue(row.pips, 'number', -1);
  }

  static From2DA(row: any = {}) {
    const talentFeat = new TalentFeat(0, false);
    talentFeat.apply2DA(row);
    return talentFeat;
  }

  save(){
    let featStruct = new GFFStruct(1);
    featStruct.addField( new GFFField(GFFDataType.WORD, 'Feat') ).setValue(this.getId());
    return featStruct;
  }

}
