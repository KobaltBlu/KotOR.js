import { isMultiplayerGuest, mustPickPath, sendOrder } from "@engine/multiplayer/multiplayerRole";
import { makeOrder, OrderKind } from "@engine/multiplayer/orders/Order";
import { LEVEL_CHOICES, packWork } from "@engine/multiplayer/orders/workOrders";
import type { LevelChoices } from "@engine/multiplayer/orders/workOrders";
import { GameEngineType } from "@core/enums/engine";
import { GameState } from "@engine/runtime/GameState";
import type { Creature } from "@engine/module/creature/Creature";
import {
  beginLevelUpDraft,
  validateLevelUpDraft,
  type LevelUpDraft,
  LevelUpAbilityIndex,
  levelStatRecordFromDraft,
  autoSpendSkillPoints,
  useClassLevelForAutoLevelUp,
  addFeatToDraft,
  addSpellToDraft,
} from "@engine/rules/levelUp";
import { CharGenAttribute } from "@core/enums/chargen/CharGenAttribute";
import { TalentFeat } from "@engine/talents/TalentFeat";
import { TalentSpell } from "@engine/talents/TalentSpell";
import type { CreatureClass } from "@engine/combat/CreatureClass";
import { floatLevel } from "@engine/combat/floatingNumbers";
import { recommendedForcePowers } from "@engine/rules/forcePowerChart";
import { takeRecommendedFeats } from "@engine/rules/recommendedPicks";
import { isFeatBarredForCompanion, isFeatGrantedAt } from "@engine/rules/grantedFeats";
import { type FeatChooser, featPickSlots, featPicksFit, featRequirementsMet } from "@engine/rules/featChoice";

/**
 * Session state for the in-game level-up wizard (GUI).
 */
export class LevelUpManager {
  static creature: Creature | null = null;
  static draft: LevelUpDraft | null = null;
  static active = false;
  static abilityStepDone = false;
  static skillsStepDone = false;
  static featsStepDone = false;
  static powersStepDone = false;
  /** Opened from the character screen in TSL: the first step's Back, and Cancel, leave without levelling. */
  static canCancel = false;
  /** Set while a multiplayer player builds a character anew: the levels are taken on a copy, and nothing in the game changes. */
  static rebuild?: { taken(level: LevelChoices): void; left(): void };

  static clear() {
    LevelUpManager.creature = null;
    LevelUpManager.draft = null;
    LevelUpManager.active = false;
    LevelUpManager.abilityStepDone = false;
    LevelUpManager.skillsStepDone = false;
    LevelUpManager.featsStepDone = false;
    LevelUpManager.powersStepDone = false;
    LevelUpManager.canCancel = false;
  }

  static begin(creature: Creature): boolean {
    if(!creature?.canLevelUp?.()) return false;
    const draft = beginLevelUpDraft(creature, GameState.GameKey);
    if(!draft) return false;
    LevelUpManager.creature = creature;
    LevelUpManager.draft = draft;
    LevelUpManager.active = true;
    LevelUpManager.abilityStepDone = !draft.hasAbilityStep;
    LevelUpManager.skillsStepDone = !draft.hasSkillsStep;
    LevelUpManager.featsStepDone = !draft.hasFeatsStep;
    LevelUpManager.powersStepDone = !draft.hasPowersStep;
    return true;
  }

  static charGenAttrToLevelUpIndex(attr: CharGenAttribute): LevelUpAbilityIndex {
    switch(attr){
      case CharGenAttribute.STR: return LevelUpAbilityIndex.STR;
      case CharGenAttribute.DEX: return LevelUpAbilityIndex.DEX;
      case CharGenAttribute.CON: return LevelUpAbilityIndex.CON;
      case CharGenAttribute.INT: return LevelUpAbilityIndex.INT;
      case CharGenAttribute.WIS: return LevelUpAbilityIndex.WIS;
      case CharGenAttribute.CHA: return LevelUpAbilityIndex.CHA;
      default: return LevelUpAbilityIndex.NONE;
    }
  }

  static levelUpIndexToCharGenAttr(index: LevelUpAbilityIndex): CharGenAttribute {
    switch(index){
      case LevelUpAbilityIndex.STR: return CharGenAttribute.STR;
      case LevelUpAbilityIndex.DEX: return CharGenAttribute.DEX;
      case LevelUpAbilityIndex.CON: return CharGenAttribute.CON;
      case LevelUpAbilityIndex.INT: return CharGenAttribute.INT;
      case LevelUpAbilityIndex.WIS: return CharGenAttribute.WIS;
      case LevelUpAbilityIndex.CHA: return CharGenAttribute.CHA;
      default: return CharGenAttribute.STR;
    }
  }

  static canAccept(): boolean {
    const d = LevelUpManager.draft;
    if(!d) return false;
    if(d.hasAbilityStep && !LevelUpManager.abilityStepDone) return false;
    if(d.hasSkillsStep && !LevelUpManager.skillsStepDone) return false;
    if(d.hasFeatsStep && !LevelUpManager.featsStepDone) return false;
    if(d.hasPowersStep && !LevelUpManager.powersStepDone) return false;
    return validateLevelUpDraft(d);
  }

  static commit(): boolean {
    const creature = LevelUpManager.creature;
    const draft = LevelUpManager.draft;
    if(!creature || !draft) return false;
    if(!LevelUpManager.canAccept()) return false;
    const choices = { ability: draft.attributeIndex, skills: [...draft.skillRankChanges], feats: [...draft.feats], powers: [...draft.spellsAdded] };
    if(isMultiplayerGuest() && !LevelUpManager.rebuild){
      // The host raises the level and sends the character back.
      sendOrder(makeOrder(OrderKind.LevelUp, { target: creature.id, data: packWork(LEVEL_CHOICES, choices) }));
      LevelUpManager.clear();
      return true;
    }
    const ok = LevelUpManager.applyLevelUp(creature, draft);
    LevelUpManager.clear();
    if(ok) LevelUpManager.rebuild?.taken(choices);
    return ok;
  }

  /**
   * Open the level-up wizard. Returns TRUE if shown (NWScript ShowLevelUpGUI).
   * ShowLevelUpGUI → ShowLevelUpGUI
   * creates GUI (MAINCG / CharGenMain) hosting LEVELUPPNL.
   */
  static async showLevelUpGUIAsync(creature?: Creature, canCancel: boolean = false): Promise<boolean> {
    const target = creature || GameState.PartyManager.getCurrentPlayer?.() || GameState.PartyManager?.party?.[0];
    if(!target || !target.canLevelUp()) return false;
    await GameState.MenuManager.EnsureLevelUpMenus();
    if(!LevelUpManager.begin(target)) return false;
    LevelUpManager.canCancel = canCancel;
    const main = GameState.MenuManager?.CharGenMain;
    const panel = GameState.MenuManager?.MenuLevelUp;
    if(!main || !panel){
      LevelUpManager.clear();
      return false;
    }
    panel.prepareFor?.(target);
    main.openForLevelUp?.(target);
    return true;
  }

  static showLevelUpGUI(creature?: Creature, canCancel: boolean = false): boolean {
    const target = creature || GameState.PartyManager.getCurrentPlayer?.() || GameState.PartyManager?.party?.[0];
    if(!target || !target.canLevelUp()) return false;
    if(mustPickPath(target)) return true;
    // Fire-and-forget ensure + open; NWScript gets optimistic TRUE if canLevelUp
    void LevelUpManager.showLevelUpGUIAsync(target, canCancel);
    return true;
  }

  /**
   * Read the creature as this level-up leaves it so far: the new class level,
   * its vitality, and the ability point once it is spent. The creature itself
   * is put back before this returns.
   */
  static withDraftApplied<T>(creature: Creature, read: () => T): T {
    const draft = LevelUpManager.draft;
    const cls = draft && creature === LevelUpManager.creature ? LevelUpManager.draftClass(creature, draft) : undefined;
    if(!draft || !cls) return read();
    const { str, dex, con, int, wis, cha, hitPoints, levelStats } = creature;
    const level = cls.level;
    const spent = LevelUpManager.abilityStepDone ? draft.attributeIndex : LevelUpAbilityIndex.NONE;
    try{
      cls.level = draft.newClassLevel;
      creature.levelStats = [...(levelStats || []), levelStatRecordFromDraft(draft)];
      creature.hitPoints = (hitPoints | 0) + (draft.hpChange | 0);
      LevelUpManager.spendAbilityPoint(creature, spent);
      return read();
    }finally{
      cls.level = level;
      Object.assign(creature, { str, dex, con, int, wis, cha, hitPoints, levelStats });
    }
  }

  private static spendAbilityPoint(creature: Creature, index: LevelUpAbilityIndex) {
    switch(index){
      case LevelUpAbilityIndex.STR: creature.str = (creature.str | 0) + 1; break;
      case LevelUpAbilityIndex.DEX: creature.dex = (creature.dex | 0) + 1; break;
      case LevelUpAbilityIndex.CON: creature.con = (creature.con | 0) + 1; break;
      case LevelUpAbilityIndex.INT: creature.int = (creature.int | 0) + 1; break;
      case LevelUpAbilityIndex.WIS: creature.wis = (creature.wis | 0) + 1; break;
      case LevelUpAbilityIndex.CHA: creature.cha = (creature.cha | 0) + 1; break;
      default: break;
    }
  }

  /**
   * Apply a pending level draft (LevelUp).
   */
  public static applyLevelUp(creature: Creature, draft: LevelUpDraft): boolean {
    if(!draft || !validateLevelUpDraft(draft)){
      return false;
    }

    let classIdx = -1;
    for(let i = 0; i < creature.classes.length; i++){
      if(creature.classes[i].id === draft.classId){
        classIdx = i;
        break;
      }
    }
    if(classIdx < 0){
      return false;
    }

    const forceBefore = creature.getFP();
    const maxForceBefore = creature.getMaxFP();

    const cls = creature.classes[classIdx];
    cls.level = draft.newClassLevel;

    creature.levelStats.push(levelStatRecordFromDraft(draft));
    creature.hitPoints = (creature.hitPoints | 0) + (draft.hpChange | 0);
    creature.forcePoints = (creature.forcePoints | 0) + (draft.fpChange | 0);

    LevelUpManager.spendAbilityPoint(creature, draft.attributeIndex);

    for(let i = 0; i < draft.skillRankChanges.length; i++){
      const delta = draft.skillRankChanges[i] | 0;
      if(delta && creature.skills?.[i]){
        creature.skills[i].rank = (creature.skills[i].rank | 0) + delta;
      }
    }
    creature.skillPoints = draft.skillPointsRemaining | 0;

    // Feats the class grants by this level (the class level is already raised).
    for(const featId of LevelUpManager.grantedFeatIds(creature, cls, cls.level)){
      creature.addFeat(new TalentFeat(featId));
    }

    for(let i = 0; i < draft.feats.length; i++){
      creature.addFeat(draft.feats[i]);
    }

    for(let i = 0; i < draft.spellsRemoved.length; i++){
      const id = draft.spellsRemoved[i];
      const list = cls.spells || [];
      for(let j = list.length - 1; j >= 0; j--){
        if(list[j].id === id){
          list.splice(j, 1);
        }
      }
    }
    for(let i = 0; i < draft.spellsAdded.length; i++){
      const id = draft.spellsAdded[i];
      if(!creature.getHasSpell(id)){
        cls.addSpell(new TalentSpell(id));
      }
    }
    for(const id of draft.grantedSpells || []){
      if(!creature.getHasSpell(id)){
        cls.addSpell(new TalentSpell(id));
      }
    }

    // Vitality is refilled. Current Force points only grow by as much as the
    // maximum did.
    creature.setHP(creature.getMaxHP());
    creature.setFP(forceBefore + Math.max(0, creature.getMaxFP() - maxForceBefore));

    // The player's Charisma and prestige level sway the companions.
    if(creature.isPlayerCharacter?.()){
      GameState.PartyManager.fanoutAlignmentInfluenceFromPC?.();
    }
    LevelUpManager.fireOnPlayerLevelUp(creature);
    return true;
  }

  /**
   * Feats given at exactly this level that the creature does not have yet:
   * those `cls` grants at `classLevel`, and in TSL the companion's own. Feats
   * from earlier levels are never back-filled: a companion whose template leaves
   * out a low-level class feat (Zaalbar's armor proficiencies) does not pick it
   * up on a later level-up.
   */
  static grantedFeatIds(creature: Creature, cls: CreatureClass, classLevel: number): number[] {
    const out: number[] = [];
    const feats = GameState.SWRuleSet?.feats;
    if(!feats || !cls) return out;
    let characterLevel = 0;
    let jediLevel = 0;
    for(const owned of creature.classes || [cls]){
      const level = owned === cls ? classLevel : (owned.level | 0);
      characterLevel += level;
      if(owned.isJedi?.()) jediLevel += level;
    }
    const tag = creature.getTag?.() || '';
    for(let i = 0; i < feats.length; i++){
      const feat = feats[i];
      if(!feat || feat.constant == '****') continue;
      if(!isFeatGrantedAt(i, feat, cls, tag, { classLevel, characterLevel, jediLevel })) continue;
      if(creature.getHasFeat(i)) continue;
      out.push(i);
    }
    return out;
  }

  /** Whether feat `featId` can join the draft's picks: requirements met and a pick of the right kind left. */
  static canPickFeat(creature: Creature, draft: LevelUpDraft, cls: CreatureClass, featId: number): boolean {
    const feat = GameState.SWRuleSet?.feats?.[featId];
    if(!feat) return false;
    if(isFeatBarredForCompanion(feat, creature.getTag?.() || '')) return false;
    const chooser = LevelUpManager.featChooser(creature, draft);
    if(chooser.hasFeat(featId)) return false;
    if(!featRequirementsMet(feat, chooser)) return false;
    const slots = [...draft.feats, featId].map((id) => featPickSlots(cls.getFeatStatus(GameState.SWRuleSet.feats[id])));
    return featPicksFit(slots, draft.normalFeatPicks | 0, draft.bonusFeatPicks | 0);
  }

  /** The character being played, not a companion. */
  static isPlayersCharacter(creature: Creature): boolean {
    return !!(creature as { isPlayer?: boolean }).isPlayer || creature === GameState.PartyManager.Player;
  }

  /** The class a draft levels. */
  static draftClass(creature: Creature, draft: LevelUpDraft): CreatureClass | undefined {
    return creature.classes.find((c) => c.id === draft.classId);
  }

  /** Feats this level-up grants without a pick. */
  static draftGrantedFeats(creature: Creature, draft: LevelUpDraft): number[] {
    const cls = LevelUpManager.draftClass(creature, draft);
    return cls ? LevelUpManager.grantedFeatIds(creature, cls, draft.newClassLevel) : [];
  }

  /**
   * The character as the feat chart judges it: after this level-up when a
   * draft is given (new level, attack bonus and ability bump, the skills and
   * feats taken this level), as it stands otherwise.
   */
  static featChooser(creature: Creature, draft: LevelUpDraft | null, chosen: number[] = []): FeatChooser {
    let bab = creature.getBaseAttackBonus?.() | 0;
    let granted: number[] = [];
    if(draft){
      const cls = LevelUpManager.draftClass(creature, draft);
      if(cls){
        bab += (cls.attackBonuses?.[draft.newClassLevel - 1]?.bab ?? 0) - cls.getBaseAttackBonus();
      }
      granted = LevelUpManager.draftGrantedFeats(creature, draft);
    }
    const bump = (index: LevelUpAbilityIndex) => (draft && draft.attributeIndex === index ? 1 : 0);
    return {
      level: draft ? draft.newTotalLevel : Math.max(1, creature.getTotalClassLevel?.() | 0),
      baseAttackBonus: bab,
      str: (creature.str | 0) + bump(LevelUpAbilityIndex.STR),
      dex: (creature.dex | 0) + bump(LevelUpAbilityIndex.DEX),
      int: (creature.int | 0) + bump(LevelUpAbilityIndex.INT),
      wis: (creature.wis | 0) + bump(LevelUpAbilityIndex.WIS),
      hasFeat: (id) => !!creature.getHasFeat(id) || chosen.indexOf(id) >= 0 || granted.indexOf(id) >= 0
        || (!!draft && draft.feats.indexOf(id) >= 0),
      canUseSkill: (id) => ((draft?.skillRankChanges?.[id] | 0) > 0) || !!creature.getCanUseSkill?.(id),
    };
  }

  /** The module's level-up script runs for the player's own character only. */
  public static fireOnPlayerLevelUp(creature: Creature){
    if(creature.isPlayerCharacter()) GameState.module?.notifyPlayerLevelUp();
  }

  /**
   * AutoLevelup — build recommended draft and apply.
   * Loops while XP remains sufficient for another level. The new level floats
   * over the creature, except when asked for on the character screen.
   */
  public static autoLevelUp(creature: Creature, showLevel = true){
    if(isMultiplayerGuest()){
      if(creature.canLevelUp() && !mustPickPath(creature)) sendOrder(makeOrder(OrderKind.AutoLevelUp, { target: creature.id }));
      return false;
    }
    let leveled = false;
    while(creature.canLevelUp()){
      const draft = LevelUpManager.buildAutoLevelUpDraft(creature);
      if(!draft) break;
      if(!LevelUpManager.applyLevelUp(creature, draft)) break;
      leveled = true;
    }
    if(leveled && showLevel) floatLevel(creature, creature.getTotalClassLevel());
    return leveled;
  }

  /**
   * Build one auto-level draft for the last class (AutoLevelup).
   */
  public static buildAutoLevelUpDraft(creature: Creature): LevelUpDraft | null {
    const draft = beginLevelUpDraft(creature, GameState.GameKey);
    if(!draft) return null;
    const cls = creature.getMainClass();
    if(!cls) return null;

    // Ability bump already set to primary in beginLevelUpDraft when due.

    const byClassLevel = GameState.GameKey !== GameEngineType.TSL;
    if(byClassLevel) useClassLevelForAutoLevelUp(creature, draft, cls);
    autoSpendSkillPoints(creature, draft, GameState.CharGenManager.getRecommendedOrder(creature), GameState.GameKey);

    // Recommended feats
    const feats = GameState.SWRuleSet?.feats;
    if(feats && draft.featPicksRemaining > 0){
      takeRecommendedFeats(feats, cls, draft.featPicksRemaining, (id) => {
        if(byClassLevel && (feats[id].minCharLevel | 0) > draft.newClassLevel) return false;
        return LevelUpManager.canPickFeat(creature, draft, cls, id) && addFeatToDraft(draft, id);
      });
    }
    // If still remaining picks, clear hasFeatsStep requirement by accepting leftover as 0 picks needed
    // ValidateLevelUp would fail — spend by forcing remaining to 0 only if no feats available
    if(draft.featPicksRemaining > 0 && draft.hasFeatsStep){
      draft.featPicksRemaining = 0;
    }

    // Recommended powers (light / dark recommendation for the creature's alignment).
    // K1 judges them by the level the character had before. A power only counts as a
    // prerequisite here while there are Force points enough to use it.
    if(draft.powerPicksRemaining > 0 && cls.spellcaster){
      const spells = GameState.SWRuleSet?.spells;
      if(spells){
        const picks = recommendedForcePowers(spells, {
          classId: draft.classId,
          totalLevel: byClassLevel ? draft.newTotalLevel - 1 : draft.newTotalLevel,
          isPlayer: LevelUpManager.isPlayersCharacter(creature),
          picksRemaining: draft.powerPicksRemaining,
          owns: (id) => !!creature.getHasSpell(id),
          countsAsKnown: (id) => creature.statsService.canCastKnownSpell(id),
          chosen: (id) => draft.spellsAdded.indexOf(id) >= 0,
        }, (creature as { goodEvil?: number }).goodEvil ?? 50);
        for(const spell of picks) addSpellToDraft(draft, spell.id);
      }
      if(draft.powerPicksRemaining > 0){
        draft.powerPicksRemaining = 0;
      }
    }

    return draft;
  }
}
