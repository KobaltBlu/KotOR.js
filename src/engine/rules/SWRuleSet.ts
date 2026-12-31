import { GameState } from "@engine/runtime/GameState";
import type { INIConfig } from "@engine/runtime/INIConfig";
import { CreatureClass } from "@engine/combat/CreatureClass";
import { TalentFeat } from "@engine/talents/TalentFeat";
import { TalentSpell } from "@engine/talents/TalentSpell";
import { TalentSkill } from "@engine/talents/TalentSkill";
import { SWRace } from "@engine/rules/SWRace";
import { SWEffectIcon } from "@engine/rules/SWEffectIcon";
import { SWItemPropsDef } from "@engine/rules/SWItemPropsDef";
import { PazaakDeck } from "@engine/minigames/PazaakDeck";
import { SWXPTableEntry } from "@engine/rules/SWXPTableEntry";
import { SWPortrait } from "@engine/rules/SWPortrait";
import { SWFeatGain } from "@engine/rules/SWFeatGain";
import { SWSpellGain } from "@engine/rules/SWSpellGain";
import { SWEXPTable } from "@engine/rules/SWEXPTable";
import { SWDifficulty } from "@engine/rules/SWDifficulty";
import { SWBodyBag } from "@engine/rules/SWBodyBag";
import { SWHead } from "@engine/rules/SWHead";
import { SWPriorityGroup } from "@engine/rules/SWPriorityGroup";
import { SWInfluence } from "@engine/rules/SWInfluence";
import { SWEncounterDifficulty } from "@engine/rules/SWEncounterDifficulty";
import { SWGender } from "@engine/rules/SWGender";
import { SWPhenotype } from "@engine/rules/SWPhenotype";
import { SWSubRace } from "@engine/rules/SWSubRace";
import { SWSoundSet } from "@engine/rules/SWSoundSet";
import { SWCreatureSize } from "@engine/rules/SWCreatureSize";
import { SWCreatureSpeed } from "@engine/rules/SWCreatureSpeed";
import { SWRange } from "@engine/rules/SWRange";
import { SWFaction } from "@engine/rules/SWFaction";
import { SWBaseItem } from "@engine/rules/SWBaseItem";
import { SWCreatureAppearance } from "@engine/rules/SWCreatureAppearance";
import { SWDoorAppearance } from "@engine/rules/SWDoorAppearance";
import { SWPlaceableAppearance } from "@engine/rules/SWPlaceableAppearance";
import { SWCostTable } from "@engine/rules/SWCostTable";
import { SWFootStep } from "@engine/rules/SWFootStep";
import { SWWeaponSound } from "@engine/rules/SWWeaponSound";
import { SWGrenadeSound } from "@engine/rules/SWGrenadeSound";
import { SWAnimation } from "@engine/rules/SWAnimation";
import { AudioPriorityGroup } from "@core/enums/audio/AudioPriorityGroup";
import { SWCombatAnimation } from "./SWCombatAnimation";
import { SWTrap } from "@engine/rules/SWTrap";
import { SWForceAdjust } from "@engine/rules/SWForceAdjust";
import { SWForceShield } from "@engine/rules/SWForceShield";
import { SWPoison } from "@engine/rules/SWPoison";
import { SWRegeneration } from "@engine/rules/SWRegeneration";
import { SWACBonus } from "@engine/rules/SWACBonus";
import { SWFormation } from "@engine/rules/SWFormation";
import { SWPlot } from "@engine/rules/SWPlot";
import { SWAttackBonus } from "@engine/rules/SWAttackBonus";
import { SWSavingThrow } from "@engine/rules/SWSavingThrow";

/**
 * SWRuleSet class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file SWRuleSet.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class SWRuleSet {

  static baseItems: SWBaseItem[] = [];
  static baseItemCount: number = 0;

  static classes: CreatureClass[] = [];
  static classCount: number = 0;

  static racialtypes: SWRace[] = [];
  static racialTypeCount: number = 0;

  static effectIcons: SWEffectIcon[] = [];
  static effectIconCount: number = 0;

  static itemPropsDef: SWItemPropsDef[] = [];
  static costTables: SWCostTable[] = [];
  static costTableCount: number = 0;

  static pazaakDecks: PazaakDeck[] = [];
  static pazaakDeckCount: number = 0;

  static xpTable: SWXPTableEntry[] = [];
  static portraits: SWPortrait[] = [];
  static heads: SWHead[] = [];

  static feats: TalentFeat[] = [];
  static featCount: number = 0;
  static featGains: SWFeatGain;
  static featGainCount: number = 0;

  static spells: TalentSpell[] = [];
  static spellCount: number = 0;
  static spellGains: SWSpellGain;
  static spellGainCount: number = 0;
  static expTable: SWEXPTable;
  static difficulty: SWDifficulty[] = [];
  static currentDifficulty: number = 0;
  static bodyBags: SWBodyBag[] = [];
  static influences: SWInfluence[] = [];
  static influenceCount: number = 0;
  static priorityGroups: SWPriorityGroup[] = [];
  static factions: SWFaction[] = [];
  static factionCount: number = 0;

  static encounterDifficulties: SWEncounterDifficulty[] = [];
  static encounterDifficultyCount: number = 0;

  static traps: SWTrap[] = [];
  static trapCount: number = 0;
  static forceAdjustments: SWForceAdjust[] = [];
  static forceAdjustmentCount: number = 0;
  static forceShields: SWForceShield[] = [];
  static forceShieldCount: number = 0;
  static poisons: SWPoison[] = [];
  static poisonCount: number = 0;
  static regenerations: SWRegeneration[] = [];
  static regenerationCount: number = 0;
  /** TSL's regeneration.2da: one value per named row. */
  static regenerationValues: Map<string, number> = new Map();
  static acBonuses: SWACBonus[] = [];
  static acBonusCount: number = 0;
  static formations: SWFormation[] = [];
  static formationCount: number = 0;
  static plots: SWPlot[] = [];
  static plotCount: number = 0;
  static attackBonusTables: Map<string, SWAttackBonus[]> = new Map();
  static savingThrowTables: Map<string, SWSavingThrow[]> = new Map();

  static genders: SWGender[] = [];
  static genderCount: number = 0;

  static phenotypes: SWPhenotype[] = [];
  static phenotypeCount: number = 0;

  static subRaces: SWSubRace[] = [];
  static subRaceCount: number = 0;

  static soundSets: SWSoundSet[] = [];
  static soundSetCount: number = 0;

  static creatureSizes: SWCreatureSize[] = [];
  static creatureSizeCount: number = 0;

  static creatureSpeeds: SWCreatureSpeed[] = [];
  static creatureSpeedCount: number = 0;

  static ranges: SWRange[] = [];
  static rangeCount: number = 0;

  static skills: TalentSkill[] = [];
  static skillCount: number = 0;

  static creatureAppearances: SWCreatureAppearance[] = [];
  static creatureAppearanceCount: number = 0;

  static doorAppearances: SWDoorAppearance[] = [];
  static doorAppearanceCount: number = 0;

  static placeableAppearances: SWPlaceableAppearance[] = [];
  static placeableAppearanceCount: number = 0;

  static footSteps: SWFootStep[] = [];
  static footStepCount: number = 0;

  static weaponSounds: SWWeaponSound[] = [];
  static weaponSoundCount: number = 0;

  static grenadeSounds: SWGrenadeSound[] = [];
  static grenadeSoundCount: number = 0;

  static animations: SWAnimation[] = [];
  static animationNameMap: Map<string, SWAnimation> = new Map();
  static animationIdMap: Map<number, SWAnimation> = new Map();

  static animationCount: number = 0;

  static combatAnimations: SWCombatAnimation[] = [];
  static combatAnimationCount: number = 0;
  static combatAnimationIdMap: Map<number, SWCombatAnimation> = new Map();

  static getPriorityGroupById(id: number = AudioPriorityGroup.DEFAULT): SWPriorityGroup {
    if(Number.isFinite(id) && SWRuleSet.priorityGroups[id]){
      return SWRuleSet.priorityGroups[id];
    }

    if(SWRuleSet.priorityGroups[AudioPriorityGroup.DEFAULT]){
      return SWRuleSet.priorityGroups[AudioPriorityGroup.DEFAULT];
    }

    return SWRuleSet.priorityGroups[0];
  }

  /** Read the powers from their table as it is now. */
  static loadSpells(): void {
    const spells = GameState.TwoDAManager.datatables.get('spells');
    if(spells){
      SWRuleSet.spellCount = spells.RowCount;
      SWRuleSet.spells = new Array(SWRuleSet.spellCount);
      for(let i = 0; i < spells.RowCount; i++){
        SWRuleSet.spells[i] = TalentSpell.From2DA(spells.rows[i]);
      }
      for(let i = 0; i < SWRuleSet.spellCount; i++){
        const spell = SWRuleSet.spells[i];
        if(spell.prerequisites.length > 0){
          const parentSpellId = spell.prerequisites[spell.prerequisites.length - 1];
          const parentSpell = SWRuleSet.spells[parentSpellId];
          if(parentSpell){
            parentSpell.nextSpell = spell;
          }
        }
      }
    }
  }

  static Init(){

    /**
     * Initialize Base Items
     */
    const baseItems = GameState.TwoDAManager.datatables.get('baseitems');
    if(baseItems){
      SWRuleSet.baseItemCount = baseItems.RowCount;
      SWRuleSet.baseItems = new Array(SWRuleSet.baseItemCount);
      for(let i = 0; i < baseItems.RowCount; i++){
        SWRuleSet.baseItems[i] = SWBaseItem.From2DA(baseItems.rows[i]);
      }
    }
    /**
     * Initialize Difficulty
     */
    const difficulty = GameState.TwoDAManager.datatables.get('difficultyopt');
    if(difficulty){
      for(let i = 0; i < difficulty.RowCount; i++){
        SWRuleSet.difficulty[i] = SWDifficulty.From2DA(difficulty.rows[i]);
        if(SWRuleSet.difficulty[i].desc == 'Default'){
          SWRuleSet.currentDifficulty = i;
        }
      }
    }

    /**
     * Initialize EXP Table
     * - Used to calculate the level of a creature based on the amount of experience they have
     */
    const expTable = GameState.TwoDAManager.datatables.get('exptable');
    if(expTable){
      SWRuleSet.expTable = SWEXPTable.From2DA(expTable);
    }

    /**
     * Initialize XP Table
     * - Used to calculate the amount of experience to grant to a creature when they defeat an enemy
     */
    const xpTable = GameState.TwoDAManager.datatables.get('xptable'); 
    if(xpTable){
      SWRuleSet.xpTable = new Array(xpTable.RowCount);
      for(let i = 0; i < xpTable.RowCount; i++){
        SWRuleSet.xpTable[i] = SWXPTableEntry.From2DA(xpTable.rows[i]);
      }
    }

    /**
     * Initialize Feat Gains
     * - required by CreatureClass.apply2DA
     */
    const featGains = GameState.TwoDAManager.datatables.get('featgain');
    if(featGains){
      SWRuleSet.featGainCount = featGains.RowCount;
      SWRuleSet.featGains = SWFeatGain.From2DA(featGains);
    }

    /**
     * Initialize Spells
     */
    SWRuleSet.loadSpells();

    /**
     * Initialize Spell Gains
     */
    const spellGains = GameState.TwoDAManager.datatables.get('classpowergain');
    if(spellGains){
      SWRuleSet.spellGainCount = spellGains.RowCount;
      SWRuleSet.spellGains = SWSpellGain.From2DA(spellGains);
    }

    /**
     * Initialize Classes
     */
    const classes = GameState.TwoDAManager.datatables.get('classes');
    if(classes){
      SWRuleSet.classCount = classes.RowCount;
      SWRuleSet.classes = new Array(SWRuleSet.classCount);
      for(let i = 0; i < classes.RowCount; i++){
        SWRuleSet.classes[i] = CreatureClass.From2DA(classes.rows[i]);
      }
    }

    /**
     * Initialize rules tables used by gameplay and class-derived values.
     */
    const traps = GameState.TwoDAManager.datatables.get('traps');
    SWRuleSet.trapCount = traps?.RowCount || 0;
    SWRuleSet.traps = traps
      ? Object.values(traps.rows).map((row: any) => SWTrap.From2DA(row))
      : [];

    const forceAdjust = GameState.TwoDAManager.datatables.get('forceadjust');
    SWRuleSet.forceAdjustmentCount = forceAdjust?.RowCount || 0;
    SWRuleSet.forceAdjustments = forceAdjust
      ? Object.values(forceAdjust.rows).map((row: any) => SWForceAdjust.From2DA(row))
      : [];

    const forceShields = GameState.TwoDAManager.datatables.get('forceshields');
    SWRuleSet.forceShieldCount = forceShields?.RowCount || 0;
    SWRuleSet.forceShields = forceShields
      ? Object.values(forceShields.rows).map((row: any) => SWForceShield.From2DA(row))
      : [];

    const poisons = GameState.TwoDAManager.datatables.get('poison');
    SWRuleSet.poisonCount = poisons?.RowCount || 0;
    SWRuleSet.poisons = poisons
      ? Object.values(poisons.rows).map((row: any) => SWPoison.From2DA(row))
      : [];

    const regenerations = GameState.TwoDAManager.datatables.get('regeneration');
    SWRuleSet.regenerationCount = regenerations?.RowCount || 0;
    SWRuleSet.regenerations = regenerations
      ? Object.values(regenerations.rows).map((row: any) => SWRegeneration.From2DA(row))
      : [];
    SWRuleSet.regenerationValues = new Map();
    for(const row of Object.values(regenerations?.rows ?? {}) as any[]){
      const value = parseFloat(row?.value);
      if(!isNaN(value)) SWRuleSet.regenerationValues.set(String(row.__rowlabel).toLowerCase(), value);
    }

    const acBonuses = GameState.TwoDAManager.datatables.get('acbonus');
    SWRuleSet.acBonusCount = acBonuses?.RowCount || 0;
    SWRuleSet.acBonuses = acBonuses
      ? Object.values(acBonuses.rows).map((row: any) => SWACBonus.From2DA(row))
      : [];

    const formations = GameState.TwoDAManager.datatables.get('formations');
    SWRuleSet.formationCount = formations?.RowCount || 0;
    SWRuleSet.formations = formations
      ? Object.values(formations.rows).map((row: any) => SWFormation.From2DA(row))
      : [];

    const plots = GameState.TwoDAManager.datatables.get('plot');
    SWRuleSet.plotCount = plots?.RowCount || 0;
    SWRuleSet.plots = plots
      ? Object.values(plots.rows).map((row: any) => SWPlot.From2DA(row))
      : [];

    SWRuleSet.attackBonusTables.clear();
    SWRuleSet.savingThrowTables.clear();
    for(let i = 0; i < SWRuleSet.classes.length; i++){
      const cls = SWRuleSet.classes[i];
      const attackTableName = cls.attackbonustable?.toLowerCase();
      if(attackTableName && !SWRuleSet.attackBonusTables.has(attackTableName)){
        const table = GameState.TwoDAManager.datatables.get(attackTableName);
        if(table){
          SWRuleSet.attackBonusTables.set(
            attackTableName,
            Object.values(table.rows).map((row: any) => SWAttackBonus.From2DA(row))
          );
        }
      }
      const saveTableName = cls.savingthrowtable?.toLowerCase();
      if(saveTableName && !SWRuleSet.savingThrowTables.has(saveTableName)){
        const table = GameState.TwoDAManager.datatables.get(saveTableName);
        if(table){
          SWRuleSet.savingThrowTables.set(
            saveTableName,
            Object.values(table.rows).map((row: any) => SWSavingThrow.From2DA(row))
          );
        }
      }
      cls.attackBonuses = SWRuleSet.attackBonusTables.get(attackTableName)?.slice() || cls.attackBonuses;
      cls.savingThrows = SWRuleSet.savingThrowTables.get(saveTableName)?.slice() || cls.savingThrows;
      cls.acbonuses = SWRuleSet.acBonuses.map((row) => row.getBonus(cls.armorclasscolumn));
    }

    /**
     * Initialize Racial Types
     */
    const racialtypes = GameState.TwoDAManager.datatables.get('racialtypes');
    if(racialtypes){
      SWRuleSet.racialTypeCount = racialtypes.RowCount;
      SWRuleSet.racialtypes = new Array(SWRuleSet.racialTypeCount);
      for(let i = 0; i < racialtypes.RowCount; i++){
        SWRuleSet.racialtypes[i] = SWRace.From2DA(racialtypes.rows[i]);
      }
    }

    /**
     * Initialize Effect Icons
     */
    const effectIcons = GameState.TwoDAManager.datatables.get('effecticon');
    if(effectIcons){
      SWRuleSet.effectIconCount = effectIcons.RowCount;
      SWRuleSet.effectIcons = new Array(SWRuleSet.effectIconCount);
      for(let i = 0; i < effectIcons.RowCount; i++){
        SWRuleSet.effectIcons[i] = SWEffectIcon.From2DA(effectIcons.rows[i]);
      }
    }

    /**
     * Initialize Feats
     */
    const feats = GameState.TwoDAManager.datatables.get('feat');
    if(feats){
      SWRuleSet.featCount = feats.RowCount;
      SWRuleSet.feats = new Array(SWRuleSet.featCount);
      for(let i = 0; i < feats.RowCount; i++){
        SWRuleSet.feats[i] = TalentFeat.From2DA(feats.rows[i]);
        SWRuleSet.feats[i].id = i;
      }

      //post-process feats
      for(let i = 0; i < SWRuleSet.featCount; i++){
        const feat = SWRuleSet.feats[i];
        const isLevel3 = feat.prereqFeat2 >=  0 && feat.prereqFeat1 >=  0;
        const isLevel2 = feat.prereqFeat2 == -1 && feat.prereqFeat1 >=  0;
        const isLevel1 = feat.prereqFeat2 == -1 && feat.prereqFeat1 == -1;
        const parentFeatId = isLevel3 ? feat.prereqFeat2 : isLevel2 ? feat.prereqFeat1 : -1;
        if(parentFeatId >= 0){
          const parentFeat = SWRuleSet.feats[parentFeatId];
          if(parentFeat){
            parentFeat.nextFeat = feat;
          }
        }
      }
    }

    /**
     * Initialize Item Properties
     */
    const itemProps = GameState.TwoDAManager.datatables.get('itempropdef');
    if(itemProps){
      SWRuleSet.itemPropsDef = new Array(itemProps.RowCount);
      for(let i = 0; i < itemProps.RowCount; i++){
        SWRuleSet.itemPropsDef[i] = SWItemPropsDef.From2DA(itemProps.rows[i]);
      }
    }

    /**
     * Initialize Cost Tables
     */
    const costTables = GameState.TwoDAManager.datatables.get('iprp_costtable');
    if(costTables){
      SWRuleSet.costTableCount = costTables.RowCount;
      SWRuleSet.costTables = new Array(SWRuleSet.costTableCount);
      for(let i = 0; i < costTables.RowCount; i++){
        SWRuleSet.costTables[i] = SWCostTable.From2DA(costTables.rows[i]);
      }
    }

    /**
     * Initialize Pazaak Decks
     */
    const pazaakdecks = GameState.TwoDAManager.datatables.get('pazaakdecks');
    if(pazaakdecks){
      SWRuleSet.pazaakDecks = new Array(pazaakdecks.RowCount);
      for(let i = 0; i < pazaakdecks.RowCount; i++){
        SWRuleSet.pazaakDecks[i] = PazaakDeck.From2DA(pazaakdecks.rows[i]);
      }
      SWRuleSet.pazaakDeckCount = pazaakdecks.RowCount;
    }

    /**
     * Initialize Portraits
     */
    const portraits = GameState.TwoDAManager.datatables.get('portraits');
    if(portraits){
      SWRuleSet.portraits = new Array(portraits.RowCount);
      for(let i = 0; i < portraits.RowCount; i++){
        SWRuleSet.portraits[i] = SWPortrait.From2DA(portraits.rows[i]);
      }
    }

    /**
     * Initialize Heads
     */
    const heads = GameState.TwoDAManager.datatables.get('heads');
    if(heads){
      SWRuleSet.heads = new Array(heads.RowCount);
      for(let i = 0; i < heads.RowCount; i++){
        SWRuleSet.heads[i] = SWHead.From2DA(heads.rows[i]);
      }
    }
    
    const bodyBags = GameState.TwoDAManager.datatables.get('bodybag');
    if(bodyBags){
      SWRuleSet.bodyBags = new Array(bodyBags.RowCount);
      for(let i = 0; i < bodyBags.RowCount; i++){
        SWRuleSet.bodyBags[i] = SWBodyBag.From2DA(bodyBags.rows[i]);
      }
    }

    /**
     * Initialize Influence (TSL influence.2da — Tag / BaseInfluence)
     */
    const influences = GameState.TwoDAManager.datatables.get('influence');
    if(influences){
      SWRuleSet.influenceCount = influences.RowCount;
      SWRuleSet.influences = new Array(SWRuleSet.influenceCount);
      for(let i = 0; i < influences.RowCount; i++){
        SWRuleSet.influences[i] = SWInfluence.From2DA(influences.rows[i]);
        SWRuleSet.influences[i].id = i;
      }
    }else{
      SWRuleSet.influences = [];
      SWRuleSet.influenceCount = 0;
    }

    /**
     * Initialize Priority Groups
     */
    const priorityGroups = GameState.TwoDAManager.datatables.get('prioritygroups');
    if(priorityGroups){
      SWRuleSet.priorityGroups = new Array(priorityGroups.RowCount);
      for(let i = 0; i < priorityGroups.RowCount; i++){
        SWRuleSet.priorityGroups[i] = SWPriorityGroup.From2DA(priorityGroups.rows[i]);
      }
    }

    /**
     * Initialize Factions
     */
    const factions = GameState.TwoDAManager.datatables.get('repute');
    if(factions){
      SWRuleSet.factionCount = factions.RowCount;
      SWRuleSet.factions = new Array(SWRuleSet.factionCount);
      for(let i = 0; i < factions.RowCount; i++){
        SWRuleSet.factions[i] = SWFaction.From2DA(factions.rows[i], factions.columns);
      }
    }

    /**
     * Initialize Encounter Difficulties
     */
    const encounterDifficulties = GameState.TwoDAManager.datatables.get('encdifficulty');
    SWRuleSet.encounterDifficultyCount = encounterDifficulties?.RowCount || 0;
    SWRuleSet.encounterDifficulties = encounterDifficulties
      ? Object.values(encounterDifficulties.rows).map((row: any) => SWEncounterDifficulty.From2DA(row))
      : [];

    /**
     * Initialize Genders
     */
    const genders = GameState.TwoDAManager.datatables.get('gender');
    if(genders){
      SWRuleSet.genderCount = genders.RowCount;
      SWRuleSet.genders = new Array(SWRuleSet.genderCount);
      for(let i = 0; i < genders.RowCount; i++){
        SWRuleSet.genders[i] = SWGender.From2DA(genders.rows[i]);
      }
    }

    /**
     * Initialize Phenotypes
     */
    const phenotypes = GameState.TwoDAManager.datatables.get('phenotype');
    if(phenotypes){
      SWRuleSet.phenotypeCount = phenotypes.RowCount;
      SWRuleSet.phenotypes = new Array(SWRuleSet.phenotypeCount);
      for(let i = 0; i < phenotypes.RowCount; i++){
        SWRuleSet.phenotypes[i] = SWPhenotype.From2DA(phenotypes.rows[i]);
      }
    }

    /**
     * Initialize Sub Races
     */
    const subRaces = GameState.TwoDAManager.datatables.get('subrace');
    if(subRaces){
      SWRuleSet.subRaceCount = subRaces.RowCount;
      SWRuleSet.subRaces = new Array(SWRuleSet.subRaceCount);
      for(let i = 0; i < subRaces.RowCount; i++){
        SWRuleSet.subRaces[i] = SWSubRace.From2DA(subRaces.rows[i]);
      }
    }

    /**
     * Initialize Sound Sets
     */
    const soundSets = GameState.TwoDAManager.datatables.get('soundset');
    if(soundSets){
      SWRuleSet.soundSetCount = soundSets.RowCount;
      SWRuleSet.soundSets = new Array(SWRuleSet.soundSetCount);
      for(let i = 0; i < soundSets.RowCount; i++){
        SWRuleSet.soundSets[i] = SWSoundSet.From2DA(soundSets.rows[i]);
      }
    }

    /**
     * Initialize Creature Sizes
     */
    const creatureSizes = GameState.TwoDAManager.datatables.get('creaturesize');
    if(creatureSizes){
      SWRuleSet.creatureSizeCount = creatureSizes.RowCount;
      SWRuleSet.creatureSizes = new Array(SWRuleSet.creatureSizeCount);
      for(let i = 0; i < creatureSizes.RowCount; i++){
        SWRuleSet.creatureSizes[i] = SWCreatureSize.From2DA(creatureSizes.rows[i]);
      }
    }

    /**
     * Initialize Creature Speeds
     */
    const creatureSpeeds = GameState.TwoDAManager.datatables.get('creaturespeed');
    if(creatureSpeeds){
      SWRuleSet.creatureSpeedCount = creatureSpeeds.RowCount;
      SWRuleSet.creatureSpeeds = new Array(SWRuleSet.creatureSpeedCount);
      for(let i = 0; i < creatureSpeeds.RowCount; i++){
        SWRuleSet.creatureSpeeds[i] = SWCreatureSpeed.From2DA(creatureSpeeds.rows[i]);
      }
    }

    /**
     * Initialize Ranges
     */
    const ranges = GameState.TwoDAManager.datatables.get('ranges');
    if(ranges){
      SWRuleSet.rangeCount = ranges.RowCount;
      SWRuleSet.ranges = new Array(SWRuleSet.rangeCount);
      for(let i = 0; i < ranges.RowCount; i++){
        SWRuleSet.ranges[i] = SWRange.From2DA(ranges.rows[i]);
      }
    }

    /**
     * Initialize Skills
     */
    const skills = GameState.TwoDAManager.datatables.get('skills');
    if(skills){
      SWRuleSet.skillCount = skills.RowCount;
      SWRuleSet.skills = new Array(SWRuleSet.skillCount);
      for(let i = 0; i < skills.RowCount; i++){
        SWRuleSet.skills[i] = TalentSkill.From2DA(skills.rows[i]);
      }
    }

    /**
     * Initialize Foot Steps
     */
    const footSteps = GameState.TwoDAManager.datatables.get('footstepsounds');
    if(footSteps){
      SWRuleSet.footStepCount = footSteps.RowCount;
      SWRuleSet.footSteps = new Array(SWRuleSet.footStepCount);
      for(let i = 0; i < footSteps.RowCount; i++){
        SWRuleSet.footSteps[i] = SWFootStep.From2DA(footSteps.rows[i]);
      }
    }

    /**
     * Initialize Weapon Sounds
     */
    const weaponSounds = GameState.TwoDAManager.datatables.get('weaponsounds');
    if(weaponSounds){
      SWRuleSet.weaponSoundCount = weaponSounds.RowCount;
      SWRuleSet.weaponSounds = new Array(SWRuleSet.weaponSoundCount);
      for(let i = 0; i < weaponSounds.RowCount; i++){
        SWRuleSet.weaponSounds[i] = SWWeaponSound.From2DA(weaponSounds.rows[i]);
      }
    }

    /**
     * Initialize Grenade Sounds (surface → bounce/impact; GrenadeSND.2da)
     */
    const grenadeSounds = GameState.TwoDAManager.datatables.get('grenadesnd');
    if(grenadeSounds){
      SWRuleSet.grenadeSoundCount = grenadeSounds.RowCount;
      SWRuleSet.grenadeSounds = new Array(SWRuleSet.grenadeSoundCount);
      for(let i = 0; i < grenadeSounds.RowCount; i++){
        SWRuleSet.grenadeSounds[i] = SWGrenadeSound.From2DA(grenadeSounds.rows[i]);
      }
    }

    /**
     * Initialize Creature Appearances
     */
    const creatureAppearances = GameState.TwoDAManager.datatables.get('appearance');
    if(creatureAppearances){
      SWRuleSet.creatureAppearanceCount = creatureAppearances.RowCount;
      SWRuleSet.creatureAppearances = new Array(SWRuleSet.creatureAppearanceCount);
      for(let i = 0; i < creatureAppearances.RowCount; i++){
        SWRuleSet.creatureAppearances[i] = SWCreatureAppearance.From2DA(creatureAppearances.rows[i]);
      }
    }

    /**
     * Initialize Door Appearances
     */
    const doorAppearances = GameState.TwoDAManager.datatables.get('genericdoors');
    if(doorAppearances){
      SWRuleSet.doorAppearanceCount = doorAppearances.RowCount;
      SWRuleSet.doorAppearances = new Array(SWRuleSet.doorAppearanceCount);
      for(let i = 0; i < doorAppearances.RowCount; i++){
        SWRuleSet.doorAppearances[i] = SWDoorAppearance.From2DA(doorAppearances.rows[i]);
      }
    }

    /**
     * Initialize Placeable Appearances
     */
    const placeableAppearances = GameState.TwoDAManager.datatables.get('placeables');
    if(placeableAppearances){
      SWRuleSet.placeableAppearanceCount = placeableAppearances.RowCount;
      SWRuleSet.placeableAppearances = new Array(SWRuleSet.placeableAppearanceCount);
      for(let i = 0; i < placeableAppearances.RowCount; i++){
        SWRuleSet.placeableAppearances[i] = SWPlaceableAppearance.From2DA(placeableAppearances.rows[i]);
      }
    }

    /**
     * Initialize Animations
     */
    const animations = GameState.TwoDAManager.datatables.get('animations');
    if(animations){
      SWRuleSet.animationCount = animations.RowCount;
      SWRuleSet.animations = new Array(SWRuleSet.animationCount);
      for(let i = 0; i < animations.RowCount; i++){
        const animation = SWAnimation.From2DA(animations.rows[i]);
        SWRuleSet.animations[i] = animation;
        SWRuleSet.animationIdMap.set(animation.animationId, animation);
        SWRuleSet.animationNameMap.set(animation.name.toLowerCase(), animation);
      }
    }

    /**
     * Initialize Combat Animations
     */
    const combatAnimations = GameState.TwoDAManager.datatables.get('combatanimations');
    if(combatAnimations){
      SWRuleSet.combatAnimationCount = combatAnimations.RowCount;
      SWRuleSet.combatAnimations = new Array(SWRuleSet.combatAnimationCount);
      for(let i = 0; i < combatAnimations.RowCount; i++){
        const combatAnimation = SWCombatAnimation.From2DA(combatAnimations.rows[i]);
        SWRuleSet.combatAnimations[i] = combatAnimation;
        const animation = SWRuleSet.animationIdMap.get(combatAnimation.animationId);
        if(animation){
          animation.combatAnimation = combatAnimation;
        }
      }
    }
  }

  /**
   * Loads values from the INIConfig
   * @param iniConfig - The INIConfig
   */
  static setIniConfig(iniConfig: INIConfig) {
    if(iniConfig.getProperty('Game Options.Difficulty Level')){
      // The file holds text; everything that compares the setting expects a number.
      const difficulty = Number(iniConfig.getProperty('Game Options.Difficulty Level'));
      if(SWRuleSet.difficulty[difficulty]){
        SWRuleSet.currentDifficulty = difficulty;
      }
    }
  }

  /** Case-insensitive lookup in influence.2da rows (TSL). */
  static GetInfluenceByTag(tag: string): SWInfluence | undefined {
    const want = (tag || '').toLowerCase();
    if(!want) return undefined;
    for(let i = 0; i < SWRuleSet.influences.length; i++){
      const row = SWRuleSet.influences[i];
      if(row && (row.tag || '').toLowerCase() === want){
        return row;
      }
    }
    return undefined;
  }

  static GetPlotByLabel(label: string = ''): SWPlot | undefined {
    return SWPlot.GetByLabel(SWRuleSet.plots, label);
  }

  static GetPlotByIndex(index: number): SWPlot | undefined {
    return SWPlot.GetByIndex(SWRuleSet.plots, index);
  }

}