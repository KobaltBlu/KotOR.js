import type { HeroBuild, HeroSlot } from "@engine/combat-sim/CombatScenario";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { ModuleCreatureArmorSlot } from "@core/enums/module/ModuleCreatureArmorSlot";
import { GFFField } from "@core/resource/GFFField";
import { GFFObject } from "@core/resource/GFFObject";
import { GFFStruct } from "@core/resource/GFFStruct";
import { LTRObject } from "@core/resource/LTRObject";
import { CExoLocString } from "@core/resource/CExoLocString";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { ResourceLoader } from "@engine/loaders";
import { CreatureClass } from "@engine/combat/CreatureClass";
import { CharGenManager, LevelUpManager } from "@engine/managers";
import type { PlayerCharacter } from "@engine/module/PlayerCharacter";
import { featPickSlots, featPicksFit, featRequirementsMet } from "@engine/rules/featChoice";
import { canChooseForcePower } from "@engine/rules/forcePowerChart";
import {
  addFeatToDraft, addSpellToDraft, autoSpendSkillPoints, beginLevelUpDraft, getBonusFeatPicksForLevel, getFeatPicksForLevel,
  LevelUpAbilityIndex, type LevelUpDraft,
} from "@engine/rules/levelUp";
import { GameState } from "@engine/runtime/GameState";
import { TalentFeat } from "@engine/talents/TalentFeat";

export interface BuiltHero {
  template: GFFObject;
  /** What the build asked for and the game's rules did not allow. */
  notes: string[];
}

/** Highest level the experience table reaches. */
const LEVEL_CAP = { k1: 20, k2: 50 };

const ABILITY_INDEX: Record<string, LevelUpAbilityIndex> = {
  str: LevelUpAbilityIndex.STR, dex: LevelUpAbilityIndex.DEX, con: LevelUpAbilityIndex.CON,
  int: LevelUpAbilityIndex.INT, wis: LevelUpAbilityIndex.WIS, cha: LevelUpAbilityIndex.CHA,
};

const SLOTS: Record<HeroSlot, ModuleCreatureArmorSlot> = {
  head: ModuleCreatureArmorSlot.HEAD,
  armor: ModuleCreatureArmorSlot.ARMOR,
  gloves: ModuleCreatureArmorSlot.ARMS,
  righthand: ModuleCreatureArmorSlot.RIGHTHAND,
  lefthand: ModuleCreatureArmorSlot.LEFTHAND,
  leftarm: ModuleCreatureArmorSlot.LEFTARMBAND,
  rightarm: ModuleCreatureArmorSlot.RIGHTARMBAND,
  implant: ModuleCreatureArmorSlot.IMPLANT,
  belt: ModuleCreatureArmorSlot.BELT,
};

/** A name as typed or as a table spells it, without case, spaces or underscores. */
const plain = (name: unknown) => String(name ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * The row a build means: a number, or a name as the table labels it (with or
 * without its FEAT_ or FORCE_POWER_ start) or as the game shows it.
 */
export function findTalentRow(
  rows: readonly ({ label?: string; constant?: string; getName?: () => unknown } | null | undefined)[],
  wanted: string | number,
): number {
  if (typeof wanted === 'number') return rows[wanted] ? wanted : -1;
  const name = plain(wanted);
  const names = (row: NonNullable<(typeof rows)[number]>) => {
    const labels = [plain(row.constant), plain(row.label)];
    return [...labels, ...labels.map((label) => label.replace(/^(feat|forcepower|specialability)/, ''))];
  };
  const byLabel = rows.findIndex((row) => !!row && names(row).includes(name));
  if (byLabel >= 0) return byLabel;
  return rows.findIndex((row) => !!row && plain(row.getName?.()) === name);
}

/**
 * A level-up chosen by hand: the build's choices first, then what the auto
 * level-up recommends for the picks left over.
 */
function draftLevel(hero: PlayerCharacter, build: HeroBuild, wantedFeats: number[], wantedPowers: number[]): LevelUpDraft | null {
  const recommended = LevelUpManager.buildAutoLevelUpDraft(hero);
  const draft = beginLevelUpDraft(hero, GameState.GameKey);
  const cls = draft && LevelUpManager.draftClass(hero, draft);
  if (!recommended || !draft || !cls) return null;

  if (draft.hasAbilityStep && build.raise) draft.attributeIndex = ABILITY_INDEX[build.raise];
  autoSpendSkillPoints(hero, draft, CharGenManager.getRecommendedOrder(hero), GameState.GameKey);
  for (const id of [...wantedFeats, ...recommended.feats]) {
    if (draft.featPicksRemaining > 0 && LevelUpManager.canPickFeat(hero, draft, cls, id)) addFeatToDraft(draft, id);
  }
  const { spells } = GameState.SWRuleSet;
  for (const id of [...wantedPowers, ...recommended.spellsAdded]) {
    const allowed = canChooseForcePower(spells[id], {
      classId: draft.classId,
      totalLevel: draft.newTotalLevel,
      isPlayer: true,
      picksRemaining: draft.powerPicksRemaining,
      owns: (known) => !!hero.getHasSpell(known),
      chosen: (known) => draft.spellsAdded.includes(known),
    });
    if (allowed) addSpellToDraft(draft, id);
  }
  // Picks nothing is left for go unused, as with the auto level-up.
  draft.featPicksRemaining = 0;
  draft.powerPicksRemaining = 0;
  return draft;
}

/** First level, as character creation leaves it. */
function startHero(hero: PlayerCharacter, build: HeroBuild, rules: CreatureClass, wantedFeats: number[]): void {
  for (const ability of ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const) {
    hero[ability] = build.abilities?.[ability] ?? rules[ability];
  }
  hero.feats = [];
  CharGenManager.applyGrantedFeats(hero, rules);

  const normal = getFeatPicksForLevel(rules, 1);
  const bonus = getBonusFeatPicksForLevel(rules, 1);
  const feats = GameState.SWRuleSet.feats;
  const picked: number[] = [];
  for (const id of wantedFeats) {
    if (hero.getHasFeat(id) || !featRequirementsMet(feats[id], LevelUpManager.featChooser(hero, null, picked))) continue;
    const slots = [...picked, id].map((pick) => featPickSlots(rules.getFeatStatus(feats[pick])));
    if (!featPicksFit(slots, normal, bonus)) continue;
    hero.addFeat(new TalentFeat(id));
    picked.push(id);
  }
  if (!picked.length) CharGenManager.applyDefaultPackageFeats(hero, rules, 1);

  const { selectedCreature } = CharGenManager;
  const intelligence = CharGenManager.int;
  CharGenManager.selectedCreature = hero;
  CharGenManager.int = hero.int;
  try {
    CharGenManager.applyDefaultPackageSkills(hero);
  } finally {
    CharGenManager.selectedCreature = selectedCreature;
    CharGenManager.int = intelligence;
  }
  CharGenManager.seedInitialLevelStat(hero);
}

function wearItems(template: GFFObject, build: HeroBuild, notes: string[]): void {
  const root = template.RootNode;
  root.removeFieldByLabel('Equip_ItemList');
  const list = root.addField(new GFFField(GFFDataType.LIST, 'Equip_ItemList'));
  const worn: HeroBuild['equip'] = { armor: 'g_a_clothes01', ...build.equip };
  for (const [slot, resref] of Object.entries(worn)) {
    if (!ResourceLoader.loadCachedResource(ResourceTypes.uti, resref)) {
      notes.push(`There is no item "${resref}" for the hero to wear.`);
      continue;
    }
    const item = new GFFStruct(SLOTS[slot as HeroSlot]);
    item.addField(new GFFField(GFFDataType.RESREF, 'EquippedRes')).setValue(resref);
    list.addChildStruct(item);
  }
}

/** Grow a hero from level 1 by the game's own rules, taking the build's choices wherever they are allowed. */
export async function buildHero(build: HeroBuild): Promise<BuiltHero> {
  const notes: string[] = [];
  const { SWRuleSet } = GameState;
  CharGenManager.ltrMaleName ??= new LTRObject(await ResourceLoader.loadResource(ResourceTypes.ltr, 'humanm'));
  CharGenManager.ltrFemaleName ??= new LTRObject(await ResourceLoader.loadResource(ResourceTypes.ltr, 'humanf'));
  CharGenManager.ltrLastName ??= new LTRObject(await ResourceLoader.loadResource(ResourceTypes.ltr, 'humanl'));

  const classRows = SWRuleSet.classes;
  const taken = build.classes.map(({ class: name, levels }) => {
    const id = classRows.findIndex((row) => !!row?.playerclass && [row.label, row.getName()].map(plain).includes(plain(name)));
    if (id < 0) {
      const known = classRows.filter((row) => row?.playerclass).map((row) => row.getName());
      throw new Error(`There is no player class "${name}". Classes: ${known.join(', ')}.`);
    }
    return { id, levels };
  });
  const level = taken.reduce((sum, entry) => sum + entry.levels, 0);
  const cap = GameState.GameKey === GameEngineType.TSL ? LEVEL_CAP.k2 : LEVEL_CAP.k1;
  if (level > cap) throw new Error(`The hero is level ${level}, and this game stops at ${cap}.`);

  const rowsOf = (wanted: (string | number)[], rows: Parameters<typeof findTalentRow>[0], what: string) =>
    wanted.map((name) => {
      const id = findTalentRow(rows, name);
      if (id < 0) notes.push(`There is no ${what} "${name}".`);
      return { name, id };
    }).filter(({ id }) => id >= 0);
  const feats = rowsOf(build.feats, SWRuleSet.feats, 'feat');
  const powers = rowsOf(build.powers, SWRuleSet.spells, 'Force power');
  const featIds = feats.map(({ id }) => id);
  const powerIds = powers.map(({ id }) => id);

  // The six choices of character creation: three men, then three women.
  const start = CharGenManager.GetPlayerTemplate(build.gender === 'female' ? 3 : 0);
  const root = start.RootNode;
  root.getFieldByLabel('ClassList').getChildStructs()[0].getFieldByLabel('Class').setValue(taken[0].id);
  root.getFieldByLabel('GoodEvil').setValue(build.alignment ?? 50);
  if (build.name) {
    const name = new CExoLocString();
    name.addSubString(build.name, 0);
    root.getFieldByLabel('FirstName').setValue(name);
  }

  const { PlayerTemplate } = GameState.PartyManager;
  const hero = new GameState.Module.Area.PlayerCharacter(start) as PlayerCharacter;
  try {
    hero.load();
    startHero(hero, build, classRows[taken[0].id], featIds);
    taken.forEach(({ id, levels }, i) => {
      if (i > 0) hero.classes.push(new CreatureClass(id));
      for (let gained = i > 0 ? 0 : 1; gained < levels; gained++) {
        const draft = draftLevel(hero, build, featIds, powerIds);
        if (!draft || !LevelUpManager.applyLevelUp(hero, draft)) {
          throw new Error(`The hero can't be raised past level ${hero.getTotalClassLevel()}.`);
        }
      }
    });
    for (const { name, id } of feats) {
      if (!hero.getHasFeat(id)) notes.push(`The hero could not take the feat "${name}" by level ${level}.`);
    }
    for (const { name, id } of powers) {
      if (!hero.getHasSpell(id)) notes.push(`The hero could not learn "${name}" by level ${level}.`);
    }
    hero.experience = Number(SWRuleSet.expTable?.expList?.[level - 1]) || 0;
    const template = new GFFObject(hero.save().getExportBuffer());
    wearItems(template, build, notes);
    // Every load of the fight gives them ids of their own.
    template.RootNode.removeFieldByLabel('ObjectId');
    return { template, notes };
  } finally {
    hero.destroy?.();
    GameState.PartyManager.PlayerTemplate = PlayerTemplate;
  }
}
