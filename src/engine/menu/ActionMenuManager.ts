import { actOnPlayer, isMultiplayerGuest, playerActionsOn, sendOrder } from "@engine/multiplayer/multiplayerRole";
import { makeOrder, OrderKind } from "@engine/multiplayer/orders/Order";
import { checkForfeitOnForcePower } from "@engine/combat/battleCircle";
import { startCombatMessage } from "@engine/combat/combatMessages";
import { setClientCombatMode } from "@engine/combat/combatEngagement";
import { isDoor } from "@engine/module/guards/isDoor";
import { isPlaceable } from "@engine/module/guards/isPlaceable";
import { GameState } from "@engine/runtime/GameState";
import { ActionMenuPanel } from "@engine/menu/ActionMenuPanel";
import { AutoPauseState } from "@engine/enums/engine/AutoPauseState";
import { ActionMenuItem, ActionMenuDisabledReason, ACTION_MENU_DISABLED_REASON_STRREF } from "@engine/menu/ActionMenuItem";
import type { GameObject } from "@engine/module/game-object/GameObject";
import type { Creature } from "@engine/module/creature/Creature";
import type { Item } from "@engine/module/Item";
import { IActionPanelLists } from "@engine/interface/gui/IActionPanelLists";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { ModuleItemProperty } from "@core/enums/module/ModuleItemProperty";
import { CombatFeatType } from "@core/enums/combat/CombatFeatType";
import { isUnlimitedCastSpellCostValue } from "@engine/combat/itemPropertyUses";
import { ActionType } from "@core/enums/actions/ActionType";
import { SkillType } from "@core/enums/nwscript/SkillType";
import { ActionParameterType, GameObjectConstant, ModuleTriggerType } from "@core/enums";
import { TalentFeat } from "@engine/talents/TalentFeat";
import { TalentObject } from "@engine/talents/TalentObject";
import { TalentSpell } from "@engine/talents/TalentSpell";
import {
  ItemTypeCategory,
  UsableItemMask,
  canUseItemForMenu,
  getMineStrengthLevel,
  getUsableItemDisabledReason,
  getUsableItemMenuName,
  isDoorOrPlaceableMineItem,
  isGrenadeHostileItem,
  isLeaderUsableItem,
  isPlaceableTargetUseItem,
  isSecuritySpikeItem,
  isUsableItemActive,
} from "@engine/menu/actionMenuUsable";
import { shouldShowCounterSpellAction } from "@engine/combat/spellCastGates";
import { confusionFitsTarget, droidConfusionFor } from "@engine/menu/confusionPowers";
import { isCreature } from "@engine/module/guards/isCreature";

const STRREF_TOO_MANY_MINES = 47861;
const RACE_DROID = 5;
const RACE_HUMAN = 6;

/** Spell exclusion flags passed into GetMenuInfo (GetHostileForcePowers). */
const ForceMenuExclusion = {
  NONE: 0,
  HUMAN: 1,
  DROID: 2,
  /** Target is not a creature */
  NON_CREATURE: 4,
} as const;

/**
 * K1 ranges.2da secondary values used by GetMinSpellRange.
 * P/T share Touch (row 1); W uses Throw row 19.
 */
const FORCE_MENU_MIN_RANGE_FALLBACK: Record<string, number> = {
  P: 0,
  T: 0,
  S: 0,
  M: 0,
  L: 0,
  W: 5,
};

type ForceMenuMode = 'hostile' | 'friendly';

interface ForceMenuSpellEntry {
  spell: TalentSpell;
  /** Equipped item that owns this power (droid GetEquipmentForcePowers). */
  item?: Item;
  sortIndex: number;
  priority: number;
}

const MELEE_FEAT_CHAINS = [
  [81, 19, 8],   // Master / Improved / Critical Strike
  [53, 91, 11],  // Master / Improved / Flurry
  [83, 17, 28],  // Master / Improved / Power Attack
];

const RANGED_FEAT_CHAINS = [
  [82, 18, 29],  // Master / Improved / Power Blast
  [26, 92, 30],  // Master / Improved / Rapid Shot
  [77, 20, 31],  // Master / Improved / Sniper Shot
];

const EQUIP_FORCE_SLOTS: (keyof Creature['equipment'])[] = [
  'HEAD', 'ARMOR', 'ARMS', 'RIGHTHAND', 'LEFTHAND',
  'LEFTARMBAND', 'RIGHTARMBAND', 'IMPLANT', 'BELT',
  'RIGHTHAND2', 'LEFTHAND2', 'CLAW1', 'CLAW2', 'CLAW3',
];

/** tutorial.2da rows shown the first time an action is used. */
const TUTORIAL_COMBAT_FEAT = 0;
const TUTORIAL_GRENADE = 1;
const TUTORIAL_SET_MINE = 2;
const TUTORIAL_FRIENDLY_POWER = 3;
const TUTORIAL_HOSTILE_POWER = 4;
const TUTORIAL_BASH = 33;
/** Classes that use the Force. */
const FORCE_CLASS_IDS = new Set([3, 4, 5, 11, 12, 13, 14, 15, 16]);
/** TSL abilities listed among the powers that have no tutorial (Wookiee Rage, droid confusion). */
const TUTORIAL_EXEMPT_POWERS = new Set([0xc9, 0x10d, 0x10f, 0x110, 0x111]);

/** TSL: Crush Opposition needs alignment 40 or lower, Inspire Followers 60 or higher. */
const CRUSH_OPPOSITION = [144, 149];
const INSPIRE_FOLLOWERS = [167, 172];
/** TSL menu places whose power takes over from the one in an earlier place (levels IV-VI of the powers above). */
const REPLACES_PLACE: Readonly<Record<number, number>> = { 17: 16, 21: 20 };

/** TSL: lines shown on choosing a behavior, and their tutorials. */
const BEHAVIOR_FEEDBACK: Readonly<Record<number, { strRef: number; tutorial: number }>> = {
  9: { strRef: 123708, tutorial: 61 },
  11: { strRef: 123710, tutorial: 63 },
  12: { strRef: 123711, tutorial: 64 },
  13: { strRef: 126014, tutorial: 65 },
};
/** Support, for someone who is no Jedi. */
const GRENADIER_FEEDBACK = { strRef: 126054, tutorial: 66 };
/** "Determination Initiated": the first form's line, the others follow in order. */
const TLK_FIRST_FORM = 124098;
const MODE_FEEDBACK_SECONDS = 4;

/** TSL GetStances / GetMenuInfo form spell id range (0x102–0x10C). */
const STANCE_FORM_SPELL_MIN = 0x102;
const STANCE_FORM_SPELL_MAX = 0x10c;

/** Entry id tags (keep feat, power, item and fixed ids apart). */
const ENTRY_ID_FEAT = 0x10000000;
const ENTRY_ID_SPELL = 0x20000000;
const ENTRY_ID_ITEM = 0x40000000;
/** Fixed ids of the target slots' own actions. */
const ENTRY_ID_ATTACK = 0x3eb;
const ENTRY_ID_SECURITY = 0x3f3;
const ENTRY_ID_DISABLE_MINE = 0x3f4;
const ENTRY_ID_BASH = 0x3f5;
const ENTRY_ID_RECOVER_MINE = 0x402;
const ENTRY_ID_DOOR_SABER = 0x407;
const ENTRY_ID_COUNTER_SPELL = 0x4ff;

/** Each target slot remembers one choice for each of these. */
enum TargetKind {
  LOCKABLE = 0,
  MINE = 1,
  OTHER = 2,
  HOSTILE = 3,
}

/** Behavior ids: base + (AISTATE - 9) for AISTATE 9–13. */
const ENTRY_ID_BEHAVIOR_BASE = 0x410;
/** Swappable implant ids: base + implant number (1–4). */
const ENTRY_ID_IMPLANT_BASE = 0x407;

/** TSL Mandalore swappable implants: feat, global, and the four choices in menu order. */
const FEAT_SWAPPABLE_IMPLANTS = 203;
const GLOBAL_CUR_IMPLANT = 'CANDEROUS_CUR_IMPLANT';
const GLOBAL_PREV_IMPLANT = 'CANDEROUS_P_IMPLANT';
const SWAP_IMPLANT_SCRIPT = 'a_swapimplant';
const SWAPPABLE_IMPLANTS = [
  { implant: 1, nameStrRef: 48429, icon: 'ii_implant1_001', swappedStrRef: 48438 },
  { implant: 2, nameStrRef: 48430, icon: 'ii_implant3_003', swappedStrRef: 48439 },
  { implant: 4, nameStrRef: 48431, icon: 'ii_implant2_002', swappedStrRef: 48441 },
  { implant: 3, nameStrRef: 48432, icon: 'ii_implant3_004', swappedStrRef: 48440 },
];
const IMPLANT_SWAP_FEEDBACK_SECONDS = 4;

/** TSL Wookiee Rage I–III feats and the spells they cast, best first. */
const WOOKIEE_RAGE = [
  { feat: 233, spell: 0x111 },
  { feat: 232, spell: 0x110 },
  { feat: 231, spell: 0x10f },
];

/** How long a greyed-entry message stays up. */
const DISABLED_FEEDBACK_SECONDS = 5;

/** A used slot's icon takes this long to fade out, and as long again to come back. */
const SLOT_BLINK_SECONDS = 0.1;

/** The feedback line stays solid until this many seconds are left, then fades away. */
const FEEDBACK_FADE_SECONDS = 2.5;

/** TSL trap Force counters: Destroy Droid / Disable Droid / Shock (by mine strength). */
const MINE_FORCE_SPELL_DESTROY = 0xd;
const MINE_FORCE_SPELL_DISABLE = 0xc;
const MINE_FORCE_SPELL_SHOCK = 0x2f;

/** "Security": the unlock entry's name. */
const TLK_SECURITY = 0x149;
const TLK_BASH = 368;
const TLK_DISABLE_MINE = 370;
const TLK_ATTACK = 375;
const TLK_RECOVER_MINE = 1531;

/**
 * ActionMenuManager class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * Populates mipc personal/target action slots like 
 * {GetPersonalActions,GetTargetActions}.
 *
 * @file ActionMenuManager.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class ActionMenuManager {

  static ActionMenuPanel: typeof ActionMenuPanel = ActionMenuPanel;
  static ActionMenuItem: typeof ActionMenuItem = ActionMenuItem;

  static TARGET_MENU_COUNT = 3;
  static SELF_MENU_COUNT = 4;

  static oPC: Creature;
  static oTarget: GameObject;
  static #lastPC: Creature | undefined = undefined;

  /** Personal slot the player last used; its entry is described on hover. */
  static lastPersonalSlot: number = -1;
  /** Feedback line (TLK id) shown in the action description, and seconds left. */
  static feedbackStrRef: number = -1;
  static feedbackTimer: number = 0;
  /** Line (TLK id) shown over the target instead of its name, and seconds left. */
  static targetFeedbackStrRef: number = -1;
  static targetFeedbackTimer: number = 0;
  /** TSL: a healing item waiting for the player to click who gets it. */
  static partyItem: Item | undefined = undefined;

  /** Slots whose action was just used, and the icon and seconds each has been blinking. */
  static slotBlinks = new Map<string, { icon: string; elapsed: number }>();

  static ActionPanels: IActionPanelLists = {
    targetPanels: [],
    selfPanels: [],
  };

  static SetPC(oPC: Creature){
    ActionMenuManager.oPC = oPC;
  }

  static SetTarget(oTarget: GameObject){
    ActionMenuManager.oTarget = oTarget;
  }

  static InitActionMenuPanels(){
    ActionMenuManager.TARGET_MENU_COUNT = 3;
    ActionMenuManager.SELF_MENU_COUNT = (GameState.GameKey == GameEngineType.KOTOR ? 4 : 6);
    ActionMenuManager.ActionPanels = {
      targetPanels: [],
      selfPanels: [],
    };

    for(let i = 0; i < ActionMenuManager.TARGET_MENU_COUNT; i++){
      ActionMenuManager.ActionPanels.targetPanels[i] = new GameState.ActionMenuManager.ActionMenuPanel();
    }

    for(let i = 0; i < ActionMenuManager.SELF_MENU_COUNT; i++){
      ActionMenuManager.ActionPanels.selfPanels[i] = new GameState.ActionMenuManager.ActionMenuPanel();
    }
  }

  static areaIsRestricted(): boolean {
    return !!ActionMenuManager.oPC?.area?.restrictMode;
  }

  /** TSL: the main-hand weapon cuts doors open, being a lightsaber or made for it. */
  static oPCCanCutDoors(): boolean {
    const weapon = ActionMenuManager.oPC?.equipment?.RIGHTHAND;
    return !!weapon && (weapon.isLightsaber() || weapon.hasProperty(ModuleItemProperty.DoorSabering));
  }

  static tlkName(strRef: number, fallback: string = ''): string {
    return GameState.TLKManager?.GetStringById?.(strRef)?.Value || fallback;
  }

  /** A spell's or feat's menu name: its name string reference, else its 2DA label. */
  static talentName(talent: { name?: number | string; label?: string } | null | undefined): string {
    if(!talent) return '';
    const label = String(talent.label || '');
    if(typeof talent.name === 'string') return talent.name || label;
    return typeof talent.name === 'number' && talent.name >= 0 ? ActionMenuManager.tlkName(talent.name, label) : label;
  }

  /**
   * GetCombatFeatsSkills → CheckFeat: one highest-owned feat per chain,
   * in the fixed menu order used by K1.
   */
  static getCombatMenuFeatIds(
    hasFeat: (id: number) => boolean,
    ranged: boolean
  ): number[] {
    const chains = ranged ? RANGED_FEAT_CHAINS
      : GameState.GameKey === GameEngineType.TSL ? [...MELEE_FEAT_CHAINS, [CombatFeatType.SHIELD_BREAKER]]
      : MELEE_FEAT_CHAINS;
    const result: number[] = [];
    for(let i = 0; i < chains.length; i++){
      const chain = chains[i];
      for(let j = 0; j < chain.length; j++){
        if(hasFeat(chain[j])){
          result.push(chain[j]);
          break;
        }
      }
    }
    return result;
  }

  static #isCreatureLike(target: GameObject | undefined): target is Creature {
    return isCreature(target);
  }

  /** GetHostileForcePowers tmp14 — exclusion bits for the current target. */
  static getHostileTargetExclusionFlags(target: GameObject | undefined): number {
    if(!ActionMenuManager.#isCreatureLike(target)){
      return ForceMenuExclusion.NON_CREATURE;
    }
    if(target.getRace() === RACE_DROID) return ForceMenuExclusion.DROID;
    if(target.getRace() === RACE_HUMAN) return ForceMenuExclusion.HUMAN;
    return ForceMenuExclusion.NONE;
  }

  /** : include when `(spell.exclusion & flags) == 0`. */
  static spellPassesForceMenuExclusion(spell: TalentSpell, flags: number): boolean {
    return ((spell.exclusion | 0) & (flags | 0)) === 0;
  }

  /** secondary_ranges used by GetMinSpellRange. */
  static resolveForceMenuMinRange(rangeLetter: string): number {
    const key = (rangeLetter || '').toUpperCase();
    if(Object.prototype.hasOwnProperty.call(FORCE_MENU_MIN_RANGE_FALLBACK, key)){
      return FORCE_MENU_MIN_RANGE_FALLBACK[key];
    }
    return 0;
  }

  /**
   * GetMenuInfo range gate: disable when secondary > 0 and
   * distanceSq <= secondary² (too close). Max/primary range is not checked here.
   */
  static isWithinForceMenuMinRange(rangeLetter: string, distanceSq: number): boolean {
    const minRange = ActionMenuManager.resolveForceMenuMinRange(rangeLetter);
    if(!(minRange > 0)) return true;
    return distanceSq > minRange * minRange;
  }

  /** forbid/require item-mask checks from GetMenuInfo. */
  static passesForceItemMask(spell: TalentSpell, forceItemMask: number): boolean {
    const forbid = spell.forbiditemmask | 0;
    const require = spell.requireitemmask | 0;
    if((forbid & forceItemMask) !== 0) return false;
    if((require & forceItemMask) !== require) return false;
    return true;
  }

  static isForceMenuSpellEnabled(
    spell: TalentSpell,
    opts: {
      resource: number;
      cost: number;
      distanceSq: number;
      forceItemMask: number;
      /** False when Force Body's share is more than the character can lose. */
      vitality?: boolean;
    }
  ): boolean {
    return ActionMenuManager.getForceMenuDisabledReason(spell, opts) === ActionMenuDisabledReason.NONE;
  }

  /**
   * Why a power is greyed out, or NONE. When several apply, a forbidden worn
   * item wins, then too-close, then Force points; a missing required item is
   * only reported when nothing else is wrong.
   */
  static getForceMenuDisabledReason(
    spell: TalentSpell,
    opts: {
      resource: number;
      cost: number;
      distanceSq: number;
      forceItemMask: number;
      vitality?: boolean;
    }
  ): number {
    if(((spell.forbiditemmask | 0) & (opts.forceItemMask | 0)) !== 0){
      return ActionMenuDisabledReason.FORBIDDEN_ITEM;
    }
    if(!ActionMenuManager.isWithinForceMenuMinRange(spell.range, opts.distanceSq)){
      return ActionMenuDisabledReason.TOO_CLOSE;
    }
    if(opts.cost > opts.resource){
      return ActionMenuDisabledReason.FORCE_POINTS;
    }
    if(opts.vitality === false){
      return ActionMenuDisabledReason.VITALITY;
    }
    const require = spell.requireitemmask | 0;
    if((require & ~(opts.forceItemMask | 0)) !== 0){
      return ActionMenuDisabledReason.REQUIRED_ITEM;
    }
    return ActionMenuDisabledReason.NONE;
  }

  static #sortKeyForMode(spell: TalentSpell, mode: ForceMenuMode): number {
    const raw = mode === 'hostile' ? spell.forcehostile : spell.forcefriendly;
    const n = typeof raw === 'number' ? raw : parseInt(String(raw), 10);
    return Number.isFinite(n) ? n : -1;
  }

  static #priorityOf(spell: TalentSpell): number {
    const p = spell.forcepriority;
    if(typeof p !== 'number' || !Number.isFinite(p) || p < 0) return 0;
    return p | 0;
  }

  /**
   * GetMenuInfo known-spell pass: filter by menu column + exclusion,
   * keep highest FORCEPRIORITY per sort index, ascending sort order.
   */
  static buildForceMenuSpellList(
    spells: TalentSpell[],
    mode: ForceMenuMode,
    exclusionFlags: number = ForceMenuExclusion.NONE,
    options: { goodEvil?: number; forms?: boolean } = {}
  ): ForceMenuSpellEntry[] {
    const isTSL = GameState.GameKey === GameEngineType.TSL;
    const goodEvil = options.goodEvil ?? 50;
    const between = (id: number, [first, last]: number[]) => id >= first && id <= last;
    const bySort = new Map<number, ForceMenuSpellEntry>();

    for(let i = 0; i < spells.length; i++){
      const spell = spells[i];
      if(!spell) continue;
      const sortIndex = ActionMenuManager.#sortKeyForMode(spell, mode);
      if(sortIndex < 0) continue;
      if(!ActionMenuManager.spellPassesForceMenuExclusion(spell, exclusionFlags)) continue;
      if(isTSL){
        if(between(spell.id, CRUSH_OPPOSITION) && goodEvil > 40) continue;
        if(between(spell.id, INSPIRE_FOLLOWERS) && goodEvil < 60) continue;
        if(between(spell.id, [STANCE_FORM_SPELL_MIN, STANCE_FORM_SPELL_MAX]) !== !!options.forms) continue;
        bySort.delete(REPLACES_PLACE[sortIndex]);
      }

      const priority = ActionMenuManager.#priorityOf(spell);
      const existing = bySort.get(sortIndex);
      if(!existing || existing.priority < priority){
        bySort.set(sortIndex, { spell, sortIndex, priority });
      }
    }

    return Array.from(bySort.values()).sort((a, b) => a.sortIndex - b.sortIndex);
  }

  /** Droids have no Force: their hostile powers come from what they wear. */
  static isDroidForceMenuCaster(creature: Creature | undefined): boolean {
    if(!creature) return false;
    return creature.getRace() === RACE_DROID;
  }

  /**
   * GetEquipmentForcePowers — hostile (category 1) powers from equipped items.
   */
  static buildEquipmentForceMenuSpellList(
    creature: Creature,
    exclusionFlags: number
  ): ForceMenuSpellEntry[] {
    const collected: TalentSpell[] = [];
    const itemBySpellId = new Map<number, Item>();

    for(let i = 0; i < EQUIP_FORCE_SLOTS.length; i++){
      const item = creature.equipment[EQUIP_FORCE_SLOTS[i]] as Item | undefined;
      if(!item?.getSpells) continue;
      const spells = item.getSpells() || [];
      for(let j = 0; j < spells.length; j++){
        const spell = spells[j];
        if(!spell || ActionMenuManager.#sortKeyForMode(spell, 'hostile') < 0) continue;
        if(!ActionMenuManager.spellPassesForceMenuExclusion(spell, exclusionFlags)) continue;
        collected.push(spell);
        // The same power on two items comes from the first of them.
        if(!itemBySpellId.has(spell.id)) itemBySpellId.set(spell.id, item);
      }
    }

    const list = ActionMenuManager.buildForceMenuSpellList(collected, 'hostile', exclusionFlags);
    for(let i = 0; i < list.length; i++){
      list[i].item = itemBySpellId.get(list[i].spell.id);
    }
    return list;
  }

  /** GetSelfForcePowers → personal slot 0 (TSL: implants and Wookiee Rage first). */
  static populateSelfForcePowers(){
    if(!ActionMenuManager.oPC) return;
    if(GameState.GameKey === GameEngineType.TSL){
      ActionMenuManager.populateSwappableImplants();
      ActionMenuManager.populateWookieeRage();
    }
    // Known powers are hidden while area restrict_mode != 0.
    if(ActionMenuManager.areaIsRestricted()) return;

    // Self uses known class spells only (not armband CastSpell props).
    const entries = ActionMenuManager.buildForceMenuSpellList(
      ActionMenuManager.oPC.getClassSpells(),
      'friendly',
      ForceMenuExclusion.NONE,
      { goodEvil: ActionMenuManager.oPC.getGoodEvil() }
    );
    if(!entries.length) return;
    const resource = ActionMenuManager.oPC.getForceMenuResource();
    const forceItemMask = ActionMenuManager.oPC.getForceItemMask();

    for(let i = 0; i < entries.length; i++){
      const { spell } = entries[i];
      const { fp: cost, vitality } = ActionMenuManager.oPC.getForcePowerNeeds(spell);
      // Self powers are checked at a near-zero distance.
      const disabledReason = ActionMenuManager.getForceMenuDisabledReason(spell, {
        resource,
        cost,
        vitality,
        distanceSq: 0.0001,
        forceItemMask,
      });
      ActionMenuManager.ActionPanels.selfPanels[0].addAction(new GameState.ActionMenuManager.ActionMenuItem({
        talent: spell,
        target: ActionMenuManager.oPC,
        icon: spell.iconresref,
        enabled: disabledReason === ActionMenuDisabledReason.NONE,
        disabledReason,
        id: (spell.id | 0) | ENTRY_ID_SPELL,
        name: ActionMenuManager.talentName(spell),
      }));
    }
  }

  /** TSL Mandalore: four implant choices that swap via a_swapimplant. */
  static populateSwappableImplants(){
    const pc = ActionMenuManager.oPC;
    if(!pc?.getHasFeat?.(FEAT_SWAPPABLE_IMPLANTS)) return;
    const globals = GameState.GlobalVariableManager;
    const current = globals?.GetGlobalNumber?.(GLOBAL_CUR_IMPLANT) | 0;
    if(current < 1 || current > 4){
      globals?.SetGlobalNumber?.(GLOBAL_CUR_IMPLANT, 1);
    }
    const panel = ActionMenuManager.ActionPanels.selfPanels[0];
    for(let i = 0; i < SWAPPABLE_IMPLANTS.length; i++){
      const entry = SWAPPABLE_IMPLANTS[i];
      panel.addAction(new GameState.ActionMenuManager.ActionMenuItem({
        target: pc,
        icon: entry.icon,
        name: ActionMenuManager.tlkName(entry.nameStrRef),
        id: ENTRY_ID_IMPLANT_BASE + entry.implant,
        implant: entry.implant,
        isState: true,
      }));
    }
  }

  /** TSL Hanharr: the best Wookiee Rage feat known, cast on self, never greyed. */
  static populateWookieeRage(){
    const pc = ActionMenuManager.oPC;
    if(!pc?.getHasFeat) return;
    const rage = WOOKIEE_RAGE.find((r) => pc.getHasFeat(r.feat));
    if(!rage) return;
    const feat = pc.getFeat?.(rage.feat) || new GameState.TalentFeat(rage.feat);
    const spell = new GameState.TalentSpell(rage.spell);
    ActionMenuManager.ActionPanels.selfPanels[0].addAction(new GameState.ActionMenuManager.ActionMenuItem({
      talent: spell,
      target: pc,
      icon: feat?.icon || spell.iconresref || '',
      name: ActionMenuManager.talentName(feat) || ActionMenuManager.talentName(spell),
      id: rage.spell | ENTRY_ID_SPELL,
    }));
  }

  /** TSL: a droid can be confused through a feat, listed before the powers and never greyed. */
  static populateDroidConfusion(){
    const pc = ActionMenuManager.oPC;
    const choice = droidConfusionFor(pc);
    if(!choice) return;
    const feat = pc.getFeat(choice.feat) || new GameState.TalentFeat(choice.feat);
    ActionMenuManager.ActionPanels.targetPanels[1].addAction(new GameState.ActionMenuManager.ActionMenuItem({
      talent: new GameState.TalentSpell(choice.spell),
      target: ActionMenuManager.oTarget,
      icon: feat.icon || '',
      name: ActionMenuManager.talentName(feat),
      id: choice.spell | ENTRY_ID_SPELL,
    }));
  }

  /** GetHostileForcePowers → target slot 1. */
  static populateHostileForcePowers(){
    if(!ActionMenuManager.oPC || !ActionMenuManager.oTarget) return;
    if(ActionMenuManager.areaIsRestricted()) return;

    const exclusionFlags = ActionMenuManager.getHostileTargetExclusionFlags(ActionMenuManager.oTarget);
    const resource = ActionMenuManager.oPC.getForceMenuResource();
    const forceItemMask = ActionMenuManager.oPC.getForceItemMask();
    const dx = ActionMenuManager.oTarget.position.x - ActionMenuManager.oPC.position.x;
    const dy = ActionMenuManager.oTarget.position.y - ActionMenuManager.oPC.position.y;
    const dz = ActionMenuManager.oTarget.position.z - ActionMenuManager.oPC.position.z;
    const distanceSq = dx * dx + dy * dy + dz * dz;

    if(exclusionFlags === ForceMenuExclusion.DROID){
      ActionMenuManager.populateDroidConfusion();
    }

    const targetCreature = isCreature(ActionMenuManager.oTarget) ? ActionMenuManager.oTarget : undefined;
    const entries = ActionMenuManager.isDroidForceMenuCaster(ActionMenuManager.oPC)
      ? ActionMenuManager.buildEquipmentForceMenuSpellList(ActionMenuManager.oPC, exclusionFlags)
      : ActionMenuManager.buildForceMenuSpellList(
          ActionMenuManager.oPC.getClassSpells()
            .filter((spell) => confusionFitsTarget(spell.id, targetCreature)),
          'hostile',
          exclusionFlags,
          { goodEvil: ActionMenuManager.oPC.getGoodEvil() }
        );

    for(let i = 0; i < entries.length; i++){
      const entry = entries[i];
      const spell = entry.spell;
      let disabledReason: number;
      if(entry.item){
        disabledReason = ActionMenuManager.getDeviceDisabledReason(spell, entry.item, forceItemMask);
      }else{
        const { fp: cost, vitality } = ActionMenuManager.oPC.getForcePowerNeeds(spell);
        disabledReason = ActionMenuManager.getForceMenuDisabledReason(spell, {
          resource,
          cost,
          vitality,
          distanceSq,
          forceItemMask,
        });
      }
      ActionMenuManager.ActionPanels.targetPanels[1].addAction(new GameState.ActionMenuManager.ActionMenuItem({
        talent: spell,
        item: entry.item,
        target: ActionMenuManager.oTarget,
        icon: spell.iconresref || entry.item?.getIcon?.() || '',
        enabled: disabledReason === ActionMenuDisabledReason.NONE,
        disabledReason,
        id: ((entry.item ? entry.item.id : spell.id) | 0) | ENTRY_ID_SPELL,
        name: ActionMenuManager.talentName(spell),
      }));
    }
  }

  /**
   * Why a droid's worn device is greyed out, or NONE: a missing required item
   * wins, then a forbidden one, then having no uses left. Distance doesn't matter.
   */
  static getDeviceDisabledReason(spell: TalentSpell, item: Item, forceItemMask: number): number {
    const require = spell.requireitemmask | 0;
    if((require & forceItemMask) !== require) return ActionMenuDisabledReason.REQUIRED_ITEM;
    if((spell.forbiditemmask | 0) & forceItemMask) return ActionMenuDisabledReason.FORBIDDEN_ITEM;
    const property = item.getActiveCastSpellProperty(0);
    if(property && !isUnlimitedCastSpellCostValue(property.costValue) && item.getUsedActivePropertyUsesLeft(0) === 0){
      return ActionMenuDisabledReason.FORCE_POINTS;
    }
    return ActionMenuDisabledReason.NONE;
  }

  /** GetUsableItems(mask) for a personal slot. */
  static populateUsableItems(panelIndex: number, mask: number){
    if(!ActionMenuManager.oPC) return;
    const panel = ActionMenuManager.ActionPanels.selfPanels[panelIndex];
    if(!panel) return;

    // skips equipped bands/belt in restricted areas, but still scans
    // inventory so plot items can pass IsLeaderUsableItem.
    if(!ActionMenuManager.areaIsRestricted()){
      const equipSlots: (keyof Creature['equipment'])[] = ['LEFTARMBAND', 'RIGHTARMBAND', 'BELT'];
      for(let i = 0; i < equipSlots.length; i++){
        const item = ActionMenuManager.oPC.equipment[equipSlots[i]] as Item;
        if(!item) continue;
        if(!isLeaderUsableItem(ActionMenuManager.oPC, item, true, mask)) continue;
        panel.addAction(ActionMenuManager.createUsableItemEntry(item, true, mask));
      }
    }

    const inventory = ActionMenuManager.oPC.getInventory() || [];
    for(let i = 0; i < inventory.length; i++){
      const item = inventory[i];
      if(!item) continue;
      if(!isLeaderUsableItem(ActionMenuManager.oPC, item, false, mask)) continue;
      panel.addAction(ActionMenuManager.createUsableItemEntry(item, false, mask));
    }
  }

  static createUsableItemEntry(item: Item, fromEquipment: boolean, mask: number): ActionMenuItem {
    const pc = ActionMenuManager.oPC;
    const reason = getUsableItemDisabledReason(pc, item, fromEquipment);
    return new GameState.ActionMenuManager.ActionMenuItem({
      item,
      target: pc,
      icon: item.getIcon(),
      enabled: reason < 0 ? false : reason === ActionMenuDisabledReason.NONE,
      disabledReason: Math.max(0, reason),
      id: (item.id | 0) | ENTRY_ID_ITEM,
      stackSize: item.getStackSize?.() ?? item.stackSize ?? 1,
      name: getUsableItemMenuName(item, fromEquipment),
      partyUse: mask === UsableItemMask.MEDICAL && GameState.GameKey === GameEngineType.TSL,
    });
  }

  /** GetHostileItems — grenades and rockets on hostile creature/placeable target slot 2. */
  static populateHostileItems(){
    if(!ActionMenuManager.oPC || !ActionMenuManager.oTarget || ActionMenuManager.areaIsRestricted()) return;
    const inventory = ActionMenuManager.oPC.getInventory() || [];
    for(let i = 0; i < inventory.length; i++){
      const item = inventory[i];
      if(!isGrenadeHostileItem(item, ActionMenuManager.oPC)) continue;
      ActionMenuManager.ActionPanels.targetPanels[2].addAction(new GameState.ActionMenuManager.ActionMenuItem({
        item,
        target: ActionMenuManager.oTarget,
        icon: item.getIcon(),
        enabled: isUsableItemActive(ActionMenuManager.oPC, item),
        id: (item.id | 0) | ENTRY_ID_ITEM,
        stackSize: item.getStackSize?.() ?? item.stackSize ?? 1,
        name: item.getName(),
      }));
    }
  }

  /**
   * GetTargetActions CounterSpell when the hostile target is mid-cast
   * (SpellCastRound / live SpellCastInstance). Slot 1 (hostile Force panel).
   */
  static populateCounterSpell(){
    if(!ActionMenuManager.oPC || !ActionMenuManager.oTarget) return;
    if(!(ActionMenuManager.oTarget instanceof GameState.Module.Area.Creature)) return;
    const target = ActionMenuManager.oTarget as Creature;
    if(!shouldShowCounterSpellAction({
      restricted: ActionMenuManager.areaIsRestricted(),
      isSelf: target === ActionMenuManager.oPC,
      targetDead: !!target.isDead?.(),
      hasActiveSpellCast: !!target.hasActiveSpellCast?.(),
      spellCastRound: !!target.combatRound?.spellCastRound,
    })){
      return;
    }

    ActionMenuManager.ActionPanels.targetPanels[1].addAction(new GameState.ActionMenuManager.ActionMenuItem({
      action: {
        type: ActionType.ActionCounterSpell,
        object: target,
        talent: undefined,
      },
      target,
      icon: 'ir_counter',
      id: ENTRY_ID_COUNTER_SPELL,
      name: 'Counter Spell',
      enabled: true,
    }));
  }

  /**
   * door/placeable GetUseItems → GetSpikeDetails(1):
   * security spikes after Security on locked targets (TSL).
   */
  static populateSecuritySpikes(target: GameObject){
    if(!ActionMenuManager.oPC || !target) return;
    const inventory = ActionMenuManager.oPC.getInventory() || [];
    for(let i = 0; i < inventory.length; i++){
      const item = inventory[i];
      if(!isSecuritySpikeItem(item)) continue;
      ActionMenuManager.ActionPanels.targetPanels[1].addAction(new GameState.ActionMenuManager.ActionMenuItem({
        item,
        target,
        icon: item.getIcon(),
        enabled: isUsableItemActive(ActionMenuManager.oPC, item),
        id: (item.id | 0) | ENTRY_ID_ITEM,
        stackSize: Math.max(item.getStackSize?.() ?? item.stackSize ?? 1, item.charges | 0),
        name: item.getName(),
      }));
    }
  }

  /**
   * placeable GetUseItems: CastSpell + ItemTargeting == 2 (TSL).
   */
  static populatePlaceableUseItems(target: GameObject){
    if(!ActionMenuManager.oPC || !target) return;
    const inventory = ActionMenuManager.oPC.getInventory() || [];
    for(let i = 0; i < inventory.length; i++){
      const item = inventory[i];
      if(!isPlaceableTargetUseItem(item)) continue;
      ActionMenuManager.ActionPanels.targetPanels[1].addAction(new GameState.ActionMenuManager.ActionMenuItem({
        item,
        target,
        icon: item.getIcon(),
        enabled: isUsableItemActive(ActionMenuManager.oPC, item),
        id: (item.id | 0) | ENTRY_ID_ITEM,
        stackSize: item.getStackSize?.() ?? item.stackSize ?? 1,
        name: item.getName(),
      }));
    }
  }

  /**
   * GetDoorInterfaceMines / GetPlaceableInterfaceMines → target slot 2.
   * Client pre-gate: trapFlag clear (door / placeable).
   */
  static populateDoorOrPlaceableMines(target: GameObject, plantStrRef: number = 0xbbd9){
    if(!ActionMenuManager.oPC || !target) return;
    if(ActionMenuManager.areaIsRestricted()) return;
    if(target.trapFlag) return;
    if(!ActionMenuManager.oPC.getCanUseSkill(SkillType.DEMOLITIONS)) return;

    const inventory = ActionMenuManager.oPC.getInventory() || [];
    const plantLabel = ActionMenuManager.tlkName(plantStrRef, 'Plant');
    for(let i = 0; i < inventory.length; i++){
      const item = inventory[i];
      if(!isDoorOrPlaceableMineItem(item)) continue;

      const action = new GameState.ActionFactory.ActionSetMine();
      action.setOwner(ActionMenuManager.oPC as GameObject);
      action.setParameter(0, ActionParameterType.DWORD, item);
      action.setParameter(1, ActionParameterType.DWORD, target);
      action.setParameter(2, ActionParameterType.FLOAT, target.position.x);
      action.setParameter(3, ActionParameterType.FLOAT, target.position.y);
      action.setParameter(4, ActionParameterType.FLOAT, target.position.z);

      const stack = item.getStackSize?.() | 0;
      const stackSuffix = stack > 1 ? ` (${stack})` : '';
      ActionMenuManager.ActionPanels.targetPanels[2].addAction(new GameState.ActionMenuManager.ActionMenuItem({
        action,
        item,
        target,
        icon: item.getIcon(),
        id: (item.id | 0) | ENTRY_ID_ITEM,
        name: `${item.getName()} (${plantLabel})${stackSuffix}`,
      }));
    }
  }

  /**
   * GetTargetActions slot 2 — one best mine-counter Force power.
   */
  static populateTrapMineForcePowers(trapType: number){
    if(!ActionMenuManager.oPC || !ActionMenuManager.oTarget) return;

    const strength = getMineStrengthLevel(trapType);
    if(strength < 0) return;

    let spellId = -1;
    if(strength < 3 && ActionMenuManager.oPC.getHasSpell(MINE_FORCE_SPELL_DESTROY)){
      spellId = MINE_FORCE_SPELL_DESTROY;
    }else if(strength < 2 && ActionMenuManager.oPC.getHasSpell(MINE_FORCE_SPELL_DISABLE)){
      spellId = MINE_FORCE_SPELL_DISABLE;
    }else if(strength === 0 && ActionMenuManager.oPC.getHasSpell(MINE_FORCE_SPELL_SHOCK)){
      spellId = MINE_FORCE_SPELL_SHOCK;
    }
    if(spellId < 0) return;

    const spell = ActionMenuManager.oPC.getSpell(spellId);
    if(!spell) return;

    const resource = ActionMenuManager.oPC.getForceMenuResource();
    const forceItemMask = ActionMenuManager.oPC.getForceItemMask();
    const dx = ActionMenuManager.oTarget.position.x - ActionMenuManager.oPC.position.x;
    const dy = ActionMenuManager.oTarget.position.y - ActionMenuManager.oPC.position.y;
    const dz = ActionMenuManager.oTarget.position.z - ActionMenuManager.oPC.position.z;
    const distanceSq = dx * dx + dy * dy + dz * dz;
    const { fp: cost, vitality } = ActionMenuManager.oPC.getForcePowerNeeds(spell);
    const enabled = ActionMenuManager.isForceMenuSpellEnabled(spell, {
      resource,
      cost,
      vitality,
      distanceSq,
      forceItemMask,
    });

    ActionMenuManager.ActionPanels.targetPanels[2].addAction(new GameState.ActionMenuManager.ActionMenuItem({
      talent: spell,
      target: ActionMenuManager.oTarget,
      icon: spell.iconresref,
      enabled,
      id: (spell.id | 0) | ENTRY_ID_SPELL,
      name: ActionMenuManager.talentName(spell),
    }));
  }

  /** GetBehaviors → personal slot 4 (TSL). */
  static populateBehaviors(){
    if(!ActionMenuManager.oPC || GameState.GameKey !== GameEngineType.TSL) return;
    const table = GameState.TwoDAManager?.datatables?.get?.('aiscripts');
    if(!table?.rows) return;

    const panel = ActionMenuManager.ActionPanels.selfPanels[4];
    if(!panel) return;

    // An invalid AIState is clamped to Aggressive (9).
    const current = ActionMenuManager.oPC.aiState | 0;
    if(current !== 9 && current !== 0xb && current !== 0xc && current !== 0xd){
      ActionMenuManager.oPC.aiState = 9;
    }

    const lastClass = ActionMenuManager.oPC.classes?.[ActionMenuManager.oPC.classes.length - 1];
    const isJedi = !!lastClass?.isJedi?.();
    const keys = Object.keys(table.rows);

    for(let i = 0; i < keys.length; i++){
      const row = table.rows[keys[i]];
      if(!row) continue;
      const aiState = parseInt(String(row.aistate ?? row.AISTATE ?? '0'), 10) | 0;
      // Skip Defensive (AISTATE 10).
      if(aiState === 10) continue;

      let nameStrRef = parseInt(String(row.name_strref ?? row.NAME_STRREF ?? '0'), 10) | 0;
      // Support (AISTATE 13): non-Jedi uses grenadier TLK 0x1ec65.
      if(aiState === 0xd && !isJedi){
        nameStrRef = 0x1ec65;
      }

      let icon = 'ib_aggressive';
      if(aiState === 0xb) icon = 'ib_ranged';
      else if(aiState === 0xc) icon = 'ib_stationary';
      else if(aiState === 0xd) icon = isJedi ? 'ib_jedisupport' : 'ib_grenadier';

      panel.addAction(new GameState.ActionMenuManager.ActionMenuItem({
        target: ActionMenuManager.oPC,
        icon,
        name: ActionMenuManager.tlkName(nameStrRef, String(row.label || '')),
        aiState,
        id: ENTRY_ID_BEHAVIOR_BASE + (aiState - 9),
        isState: true,
        enabled: true,
      }));
    }
  }

  /** GetStances → personal slot 5 (TSL Jedi Forms via GetMenuInfo). */
  static populateStances(){
    if(!ActionMenuManager.oPC || GameState.GameKey !== GameEngineType.TSL) return;
    // GetMenuInfo returns empty while restrict_mode != 0.
    if(ActionMenuManager.areaIsRestricted()) return;

    const panel = ActionMenuManager.ActionPanels.selfPanels[5];
    if(!panel) return;

    const entries = ActionMenuManager.buildForceMenuSpellList(
      ActionMenuManager.oPC.getClassSpells() || [],
      'friendly',
      ForceMenuExclusion.NONE,
      { forms: true }
    );
    const resource = ActionMenuManager.oPC.getForceMenuResource();
    const forceItemMask = ActionMenuManager.oPC.getForceItemMask();

    for(const { spell } of entries){
      const id = spell.id | 0;

      const { fp: cost, vitality } = ActionMenuManager.oPC.getForcePowerNeeds(spell);
      const disabledReason = ActionMenuManager.getForceMenuDisabledReason(spell, {
        resource,
        cost,
        vitality,
        distanceSq: 0.0001,
        forceItemMask,
      });

      panel.addAction(new GameState.ActionMenuManager.ActionMenuItem({
        talent: spell,
        target: ActionMenuManager.oPC,
        icon: spell.iconresref,
        enabled: disabledReason === ActionMenuDisabledReason.NONE,
        disabledReason,
        name: ActionMenuManager.talentName(spell),
        formId: id,
        id,
        isState: true,
      }));
    }
  }

  /**
   * Point the mode slots (implant, behavior, form) back at what is active
   * now, dropping any scrolled-but-unclicked preview. Runs when the
   * controlled character changes and when the mouse leaves a mode slot.
   */
  static revertActionBarStates(){
    const pc = ActionMenuManager.oPC;
    if(!pc || GameState.GameKey !== GameEngineType.TSL) return;
    const panels = ActionMenuManager.ActionPanels.selfPanels;

    if(pc.getHasFeat?.(FEAT_SWAPPABLE_IMPLANTS)){
      const implant = GameState.GlobalVariableManager?.GetGlobalNumber?.(GLOBAL_CUR_IMPLANT) | 0;
      if(implant >= 1 && implant <= 4){
        panels[0]?.selectId(ENTRY_ID_IMPLANT_BASE + implant);
      }
    }

    const aiState = pc.aiState | 0;
    if(aiState >= 9 && aiState <= 13){
      panels[4]?.selectId(ENTRY_ID_BEHAVIOR_BASE + (aiState - 9));
    }

    const form = pc.getCurrentForm?.() | 0;
    if(form > 0){
      panels[5]?.selectId(form);
    }
  }

  /** Which of the remembered choices goes with a target. */
  static targetKind(target: GameObject): TargetKind {
    if(isDoor(target)) return TargetKind.LOCKABLE;
    if(isPlaceable(target)) return target.isLocked() ? TargetKind.LOCKABLE : TargetKind.OTHER;
    if(isCreature(target)) return target.isHostile(ActionMenuManager.oPC as GameObject) ? TargetKind.HOSTILE : TargetKind.OTHER;
    return target instanceof GameState.Module.Area.Trigger ? TargetKind.MINE : TargetKind.OTHER;
  }

  static UpdateMenuActions(){
    // A new controlled character starts on its active modes.
    const pcChanged = ActionMenuManager.oPC !== ActionMenuManager.#lastPC;
    ActionMenuManager.#lastPC = ActionMenuManager.oPC;

    for(let i = 0; i < ActionMenuManager.TARGET_MENU_COUNT; i++){
      ActionMenuManager.ActionPanels.targetPanels[i].clearActions();
    }

    for(let i = 0; i < ActionMenuManager.SELF_MENU_COUNT; i++){
      ActionMenuManager.ActionPanels.selfPanels[i].clearActions();
    }

    if(!ActionMenuManager.oPC){
      return ActionMenuManager.ActionPanels;
    }

    if(ActionMenuManager.oTarget){
      const kind = ActionMenuManager.targetKind(ActionMenuManager.oTarget);
      for(const panel of ActionMenuManager.ActionPanels.targetPanels) panel.useChoiceFor(kind);
    }

    const securityTalent = ActionMenuManager.oPC.skills[SkillType.SECURITY];
    const bCanUseSecurity = ActionMenuManager.oPC.getCanUseSkill(SkillType.SECURITY);
    const bCanUseDemolitions = ActionMenuManager.oPC.getCanUseSkill(SkillType.DEMOLITIONS);
    const restricted = ActionMenuManager.areaIsRestricted();
    const isTSL = GameState.GameKey === GameEngineType.TSL;

    const playerActions = ActionMenuManager.oTarget instanceof GameState.Module.Area.Creature ? playerActionsOn(ActionMenuManager.oTarget) : undefined;
    if(playerActions){
      // One to a slot, then behind the arrows of the first again.
      playerActions.forEach(({ id, name, icon, obstacle }, i) => {
        ActionMenuManager.ActionPanels.targetPanels[i % ActionMenuManager.TARGET_MENU_COUNT].addAction(new GameState.ActionMenuManager.ActionMenuItem({
          target: ActionMenuManager.oTarget, icon, name: obstacle ? `${name}: ${obstacle}` : name, enabled: !obstacle, playerAction: id,
        }));
      });
    }else if(ActionMenuManager.oTarget instanceof GameState.Module.Area.GameObject){

      if(ActionMenuManager.oTarget instanceof GameState.Module.Area.Placeable){
        const placeable = ActionMenuManager.oTarget;
        // Object-update 0x10 client bits: Locked + Plot (not Useable/NotBlastable).
        // Without an inventory a hostile one takes powers (and items in TSL) in place of lock work.
        const hostile = !placeable.hasInventory &&
          !!placeable.getAppearance()?.hostile &&
          placeable.isHostile(ActionMenuManager.oPC as GameObject);
        if(placeable.isLocked()){
          // Slot 0 Bash: Locked && !Plot && !restrict. Grey only companion/PartyInteract.
          if(!restricted && !placeable.plot){
            const player = GameState.PartyManager.Player;
            const bashEnabled = (
              !player ||
              ActionMenuManager.oPC === player ||
              !player.isPartyMember() ||
              !player.isDead() ||
              !!placeable.partyInteract
            );
            ActionMenuManager.ActionPanels.targetPanels[0].addAction(new GameState.ActionMenuManager.ActionMenuItem({
              action: {
                type: ActionType.ActionPhysicalAttacks,
                object: placeable,
                talent: undefined
              },
              target: placeable,
              icon: 'i_attack',
              name: ActionMenuManager.tlkName(TLK_BASH, 'Bash'),
              id: ENTRY_ID_BASH,
              enabled: bashEnabled,
            }));
          }

          // Slot 1 Security (+ TSL spikes / ItemTargeting==2 use-items).
          if(bCanUseSecurity && placeable.hasInventory){
            const action = new GameState.ActionFactory.ActionUnlockObject();
            action.setOwner(ActionMenuManager.oPC as GameObject);
            action.setParameter(0, ActionParameterType.DWORD, placeable);
            action.setParameter(1, ActionParameterType.DWORD, GameObjectConstant.OBJECT_INVALID);
            ActionMenuManager.ActionPanels.targetPanels[1].addAction(new GameState.ActionMenuManager.ActionMenuItem({
              action: action,
              icon: securityTalent.getIcon(),
              name: ActionMenuManager.tlkName(TLK_SECURITY, 'Security'),
              id: ENTRY_ID_SECURITY,
            }));
            if(isTSL){
              ActionMenuManager.populateSecuritySpikes(placeable);
              ActionMenuManager.populatePlaceableUseItems(placeable);
            }
          }

          // Slot 2 TSL plant mines.
          if(isTSL && !hostile){
            ActionMenuManager.populateDoorOrPlaceableMines(placeable, 0xbc34);
          }
        }
        if(hostile){
          // Hostile placeable (placeables.2da Hostile): slot 1 Force; TSL slot 2 hostile items.
          ActionMenuManager.populateHostileForcePowers();
          if(isTSL){
            ActionMenuManager.populateHostileItems();
          }
        }
      }else if(ActionMenuManager.oTarget instanceof GameState.Module.Area.Door){
        const door = ActionMenuManager.oTarget;
        // Early open/anim gate for Bash/DoorSaber (OPENED1/OPENED2 or open flag).
        const doorOpen = door.isOpen();

        if(door.isLocked() && !doorOpen){
          // Slot 0: TSL DoorSaber (main hand) else Bash. DoorSaber omits Bash.
          let doorSaberAdded = false;
          if(
            isTSL &&
            !door.plot &&
            ActionMenuManager.oPCCanCutDoors()
          ){
            const saber = new GameState.ActionFactory.ActionDoorSaber();
            saber.setOwner(ActionMenuManager.oPC as GameObject);
            saber.setParameter(0, ActionParameterType.DWORD, door);
            ActionMenuManager.ActionPanels.targetPanels[0].addAction(new GameState.ActionMenuManager.ActionMenuItem({
              action: saber,
              icon: 'i_doorsaber',
              name: ActionMenuManager.tlkName(0xbc50, 'Cut Open'),
              id: ENTRY_ID_DOOR_SABER,
            }));
            doorSaberAdded = true;
          }

          if(!restricted && !door.plot && !doorSaberAdded){
            ActionMenuManager.ActionPanels.targetPanels[0].addAction(new GameState.ActionMenuManager.ActionMenuItem({
              action: {
                type: ActionType.ActionPhysicalAttacks,
                object: door,
                talent: undefined
              },
              target: door,
              icon: 'i_attack',
              name: ActionMenuManager.tlkName(TLK_BASH, 'Bash'),
              id: ENTRY_ID_BASH,
            }));
          }
        }

        if(door.isLocked() && !door.keyRequired && bCanUseSecurity){
          const action = new GameState.ActionFactory.ActionUnlockObject();
          action.setOwner(ActionMenuManager.oPC as GameObject);
          action.setParameter(0, ActionParameterType.DWORD, door);
          action.setParameter(1, ActionParameterType.DWORD, GameObjectConstant.OBJECT_INVALID);
          ActionMenuManager.ActionPanels.targetPanels[1].addAction(new GameState.ActionMenuManager.ActionMenuItem({
            action: action,
            icon: securityTalent.getIcon(),
            name: ActionMenuManager.tlkName(TLK_SECURITY, 'Security'),
            id: ENTRY_ID_SECURITY,
          }));
          if(isTSL){
            ActionMenuManager.populateSecuritySpikes(door);
          }
        }

        if(isTSL && door.isLocked()){
          ActionMenuManager.populateDoorOrPlaceableMines(door);
        }
      }else if(
        ActionMenuManager.oTarget instanceof GameState.Module.Area.Creature &&
        ActionMenuManager.oTarget.isHostile(ActionMenuManager.oPC as GameObject)
      ){
        // GetTargetActions slot 0: GetCombatFeatsSkills then Attack.
        if(!restricted){
          const featIds = ActionMenuManager.getCombatMenuFeatIds(
            id => ActionMenuManager.oPC.getHasFeat(id),
            ActionMenuManager.oPC.isRangedEquipped()
          );
          for(let i = 0; i < featIds.length; i++){
            const feat = ActionMenuManager.oPC.getFeat(featIds[i])
              || new GameState.TalentFeat(featIds[i]);
            ActionMenuManager.ActionPanels.targetPanels[0].addAction(new GameState.ActionMenuManager.ActionMenuItem({
              talent: feat,
              target: ActionMenuManager.oTarget,
              icon: feat.icon,
              id: (feat.id | 0) | ENTRY_ID_FEAT,
              name: ActionMenuManager.talentName(feat),
            }));
          }

          ActionMenuManager.ActionPanels.targetPanels[0].addAction(new GameState.ActionMenuManager.ActionMenuItem({
            action: {
              type: ActionType.ActionPhysicalAttacks,
              object: ActionMenuManager.oTarget,
              talent: undefined
            },
            icon: 'i_attack',
            name: ActionMenuManager.tlkName(TLK_ATTACK, 'Attack'),
            id: ENTRY_ID_ATTACK,
          }));

          ActionMenuManager.populateHostileForcePowers();
          ActionMenuManager.populateCounterSpell();
          ActionMenuManager.populateHostileItems();
        }

      }else if(ActionMenuManager.oTarget instanceof GameState.Module.Area.Trigger){
        if(ActionMenuManager.oTarget.type == ModuleTriggerType.TRAP){
          // Offered for any hostile mine; one that can't be disarmed says so when tried.
          if(bCanUseDemolitions && ActionMenuManager.oTarget.isHostile(ActionMenuManager.oPC as GameObject)){
            const action = new GameState.ActionFactory.ActionDisarmMine();
            action.setOwner(ActionMenuManager.oPC as GameObject);
            action.setParameter(0, ActionParameterType.DWORD, this.oTarget);
            ActionMenuManager.ActionPanels.targetPanels[0].addAction(new GameState.ActionMenuManager.ActionMenuItem({
              action: action,
              target: ActionMenuManager.oTarget,
              icon: 'i_disablemine',
              name: ActionMenuManager.tlkName(TLK_DISABLE_MINE, 'Disable Mine'),
              id: ENTRY_ID_DISABLE_MINE,
            }));
          }

          if(bCanUseDemolitions){
            const action = new GameState.ActionFactory.ActionRecoverMine();
            action.setOwner(ActionMenuManager.oPC as GameObject);
            action.setParameter(0, ActionParameterType.DWORD, this.oTarget);
            ActionMenuManager.ActionPanels.targetPanels[1].addAction(new GameState.ActionMenuManager.ActionMenuItem({
              action: action,
              target: ActionMenuManager.oTarget,
              icon: 'i_recovermine',
              name: ActionMenuManager.tlkName(TLK_RECOVER_MINE, 'Recover Mine'),
              id: ENTRY_ID_RECOVER_MINE,
            }));
          }

          if(isTSL){
            ActionMenuManager.populateTrapMineForcePowers(
              ActionMenuManager.oTarget.trapType | 0
            );
          }
        }
      }

    }

    // GetPersonalActions slots 0–3 (+ TSL 4–5 Behaviors/Stances)
    ActionMenuManager.populateSelfForcePowers();
    ActionMenuManager.populateUsableItems(1, UsableItemMask.MEDICAL);
    ActionMenuManager.populateUsableItems(2, UsableItemMask.OTHER);
    ActionMenuManager.populateUsableItems(3, UsableItemMask.MINES);
    if(isTSL){
      ActionMenuManager.populateBehaviors();
      ActionMenuManager.populateStances();
    }
    if(pcChanged){
      ActionMenuManager.revertActionBarStates();
    }

    return ActionMenuManager.ActionPanels;
  }

  static targetActionCount(){
    return ActionMenuManager.ActionPanels.targetPanels.reduce(
      (previousValue, currentValue) => {
        return previousValue += currentValue.actions.length;
      }, 0
    );
  }

  static selfActionCount(){
    return ActionMenuManager.ActionPanels.selfPanels.reduce(
      (previousValue, currentValue) => {
        return previousValue += currentValue.actions.length;
      }, 0
    );
  }

  /** Setting a sixteenth mine in an area is refused. Only TSL says why, and only for containers. */
  static tooManyMines(menuItem: ActionMenuItem, target: GameObject | undefined, pc: Creature): boolean {
    const settingMine = menuItem.action?.type === ActionType.ActionSetMine
      || (!menuItem.action && !menuItem.talent && !!menuItem.item?.properties?.some((property) => property.is(ModuleItemProperty.Trap)));
    if(!settingMine || pc.area?.canPartySetMines() !== false) return false;
    if(GameState.GameKey === GameEngineType.TSL && isPlaceable(target)){
      GameState.MenuManager.InGameConfirm.fromStringRef(STRREF_TOO_MANY_MINES);
    }
    return true;
  }

  /**
   * The first use of a kind of action brings up its tutorial instead; the action
   * goes ahead when the box closes.
   */
  static tutorialInterrupts(menuItem: ActionMenuItem, target: GameObject | undefined, pc: Creature): boolean {
    const tutorials = GameState.TutorialManager;
    if(!tutorials) return false;
    const perform = () => ActionMenuManager.activateMenuItem(menuItem, target);

    if(menuItem.talent instanceof TalentFeat) return tutorials.showWindow(TUTORIAL_COMBAT_FEAT, perform);

    if(menuItem.action?.type === ActionType.ActionPhysicalAttacks){
      return isCreature(target) ? tutorials.interruptAttack(perform) : tutorials.showWindow(TUTORIAL_BASH, perform);
    }

    if(menuItem.action){
      // KotOR has no such tutorial. TSL's box does not go on to set the mine; it has to be chosen again.
      return menuItem.action.type === ActionType.ActionSetMine && GameState.GameKey === GameEngineType.TSL
        && tutorials.showWindow(TUTORIAL_SET_MINE);
    }

    if(menuItem.talent instanceof TalentSpell){
      if(menuItem.item || TUTORIAL_EXEMPT_POWERS.has(menuItem.talent.id)) return false;
      if(!pc.classes?.some((c) => FORCE_CLASS_IDS.has(c.id))) return false;
      const hostile = menuItem.talent.forcehostile >= 0;
      return tutorials.showWindow(hostile ? TUTORIAL_HOSTILE_POWER : TUTORIAL_FRIENDLY_POWER, perform);
    }

    return !!menuItem.item && isGrenadeHostileItem(menuItem.item) && tutorials.showWindow(TUTORIAL_GRENADE, perform);
  }

  /**
   * player input: ActionManager(1) only when **not** already in combat
   * (HandlePlayerToServerInputMessage UseItem case 9 / CastSpell case 0x12).
   * Attack case 2 calls AddAttackActions with clear=0 so the combat-round
   * schedule appends — never wipe it here.
   * Feat attacks: SendPlayerToServerInput_Attack(target, featId).
   */
  static activateMenuItem(menuItem: ActionMenuItem, defaultTarget?: GameObject){
    if(!ActionMenuManager.oPC || !menuItem) return;
    if(menuItem.playerAction !== undefined){
      actOnPlayer(menuItem.target, menuItem.playerAction);
      return;
    }
    if(menuItem.enabled === false) return;

    const target = menuItem.target || defaultTarget || ActionMenuManager.oTarget;
    const pc = ActionMenuManager.oPC;

    // TSL GetBehaviors / ActionMenuSelectBehavior — set AIState, no action queue.
    if(typeof menuItem.aiState === 'number'){
      pc.aiState = menuItem.aiState | 0;
      const support = pc.aiState === 13 && !pc.classes?.[pc.classes.length - 1]?.isJedi?.();
      const feedback = support ? GRENADIER_FEEDBACK : BEHAVIOR_FEEDBACK[pc.aiState];
      if(feedback){
        GameState.TutorialManager?.showWindow(feedback.tutorial);
        ActionMenuManager.showFeedback(feedback.strRef, MODE_FEEDBACK_SECONDS);
      }
      return;
    }

    // TSL swappable implant — record it, run the swap script, announce it.
    if(typeof menuItem.implant === 'number'){
      ActionMenuManager.swapImplant(menuItem.implant, pc);
      return;
    }

    // TSL GetStances / ActionMenuForm — set current Jedi Form.
    if(typeof menuItem.formId === 'number'){
      if(isMultiplayerGuest()) sendOrder(makeOrder(OrderKind.Form, { value: menuItem.formId | 0 }));
      else pc.setCurrentForm(menuItem.formId | 0);
      ActionMenuManager.showFeedback(TLK_FIRST_FORM + menuItem.formId - STANCE_FORM_SPELL_MIN, MODE_FEEDBACK_SECONDS);
      return;
    }

    // A leader that can't be commanded only keeps orders to attack.
    if(pc.getCommadable?.() === false && menuItem.action?.type !== ActionType.ActionPhysicalAttacks && !(menuItem.talent instanceof TalentFeat)){
      return;
    }

    if(menuItem.action?.type === ActionType.ActionCounterSpell){
      GameState.ActionFactory.AddCounterSpellActions(
        pc as any,
        target as any,
        { clear: true }
      );
      return;
    }

    if(ActionMenuManager.tooManyMines(menuItem, target, pc)) return;
    if(ActionMenuManager.tutorialInterrupts(menuItem, target, pc)) return;

    if(isDoor(target) && (menuItem.action?.type === ActionType.ActionUnlockObject || menuItem.action?.type === ActionType.ActionPhysicalAttacks)){
      GameState.AutoPauseManager?.NoteDoorUsed?.();
    }

    // Picking a door's lock interrupts a fight; a container's lock, attacks, powers and items join the running round.
    if(!pc.combatData?.combatState || (menuItem.action?.type === ActionType.ActionUnlockObject && isDoor(target))){
      pc.clearAllActions(true);
    }

    // Combat feats (Power Attack, Flurry, …) before basic Attack — 
    // SendPlayerToServerInput_Attack(targetId, featId).
    if(menuItem.talent instanceof TalentFeat){
      pc.playerAttackCreature(target as Creature, menuItem.talent);
      return;
    }

    if(menuItem.action && menuItem.action.type == ActionType.ActionPhysicalAttacks){
      pc.playerAttackCreature(target as Creature, undefined);
      return;
    }

    // Explicit target actions (security, disable/recover mine, set-mine, DoorSaber)
    // take precedence over their optional item metadata.
    if(menuItem.action){
      pc.actionQueue.addFront(menuItem.action);
      return;
    }

    // Force-menu entries (incl. droid equipment powers) carry talent; prefer
    // CastSpell / ForceMenuAction over UseItem when both item + talent are set.
    if(menuItem.talent instanceof TalentSpell){
      // Self-panel stamps oPC; still pass caster as both args so look-at cannot win.
      const castTarget = (defaultTarget === pc || menuItem.target === pc)
        ? pc
        : (target || pc);
      const payable = pc.canAffordSpell(menuItem.talent);
      menuItem.talent.useTalentOnObject(castTarget, pc, { isUserAction: true });
      if(payable) checkForfeitOnForcePower(pc);
      return;
    }

    if(menuItem.item && menuItem.partyUse && !ActionMenuManager.usePartyItemAtOnce(menuItem.item, pc)) return;

    if(menuItem.item){
      // Self-panel / inventory personal use — PartyMenuUseItem stamps caster;
      // never fall through to look-at (oTarget).
      const useTarget =
        (defaultTarget === pc || menuItem.target === pc) ? pc : (target || pc);
      menuItem.item.useItemOnObject(pc, useTarget as GameObject, { isUserAction: true });
      return;
    }

    if(menuItem.talent instanceof TalentObject){
      menuItem.talent.useTalentOnObject(target || pc, pc);
    }
  }

  /**
   * TSL's healing items: with company along the click only readies the item, and
   * the portrait clicked next says who gets it. Squad kits and armbands work at once.
   * @returns whether the controlled character uses the item now
   */
  private static usePartyItemAtOnce(item: Item, pc: Creature): boolean {
    const itemType = item.baseItem?.itemType;
    // A controller has no cursor to click a portrait with.
    const canChoose = !GameState.controls?.controllerHidesCursor && !GameState.MenuManager?.InGameOverlay?.xboxHud?.active;
    if(canChoose && GameState.PartyManager.party.length !== 1 && itemType !== ItemTypeCategory.MEDICAL_B){
      if(itemType === ItemTypeCategory.FOREARM_BANDS) return true;
      ActionMenuManager.partyItem = item;
      return false;
    }
    return canUseItemForMenu(pc, item);
  }

  /**
   * A party portrait was clicked while an item was ready to be given.
   * @returns whether the click was for the item
   */
  static givePartyItem(index: number): boolean {
    const item = ActionMenuManager.partyItem;
    if(!item) return false;
    ActionMenuManager.partyItem = undefined;
    const party = GameState.PartyManager.party;
    const member = party[index === 2 && party.length !== 3 ? 1 : index];
    const pc = party[0];
    if(!member || !pc.getInventory().includes(item) || !canUseItemForMenu(member, item)) return true;
    if(!pc.combatData?.combatState) pc.clearAllActions(true);
    item.useItemOnObject(pc, member, { isUserAction: true });
    return true;
  }

  /** Forget an item that was ready to be given to someone in the party. */
  static cancelPartyItem(){
    ActionMenuManager.partyItem = undefined;
  }

  /** Any action on an enemy, or bashing a door or container, opens the combat status line. */
  private static startsCombatMessage(index: number): boolean {
    const target = ActionMenuManager.oTarget;
    if(isCreature(target)) return target.isHostile(ActionMenuManager.oPC as GameObject);
    return index === 0 && (isDoor(target) || isPlaceable(target));
  }

  static onTargetMenuAction(index: number = 0){
    if(!ActionMenuManager.oPC){ return; }
    ActionMenuManager.cancelPartyItem();

    const action = ActionMenuManager.ActionPanels.targetPanels[index].getSelectedAction();
    if(!action){ return; }
    if(action.enabled === false){
      const strRef = ACTION_MENU_DISABLED_REASON_STRREF[action.disabledReason | 0];
      if(strRef !== undefined){
        ActionMenuManager.targetFeedbackStrRef = strRef;
        ActionMenuManager.targetFeedbackTimer = DISABLED_FEEDBACK_SECONDS;
      }
      ActionMenuManager.playSound('gui_error');
      return;
    }
    ActionMenuManager.playSound('gui_actuse');
    ActionMenuManager.blinkSlot(true, index, action.icon);
    const pc = ActionMenuManager.oPC;
    const target = ActionMenuManager.oTarget;
    const wasFighting = pc.clientCombatMode;
    if(!wasFighting && ActionMenuManager.startsCombatMessage(index)){
      startCombatMessage();
    }
    ActionMenuManager.activateMenuItem(action, target);
    // Any action on an enemy, a power or an item too, is the start of a fight.
    if(!wasFighting && isCreature(target) && target.isHostile(pc as GameObject)){
      setClientCombatMode(pc, true);
    }
    ActionMenuManager.notePausedOrder();
  }

  private static playSound(name: string){
    GameState.guiAudioEmitter?.playSoundFireAndForget?.(name);
  }

  /**
   * Step a slot's action, as its arrows and the mouse wheel do. It counts as
   * using the action menu even when there is nothing else to pick.
   */
  static stepSlot(isTarget: boolean, index: number, direction: number): boolean {
    const panels = isTarget ? ActionMenuManager.ActionPanels.targetPanels : ActionMenuManager.ActionPanels.selfPanels;
    const panel = panels[index];
    ActionMenuManager.cancelPartyItem();
    if(!panel?.actions.length){ return false; }
    GameState.AutoPauseManager?.SignalAutoPauseEvent(AutoPauseState.ActionMenuUsed);
    const moved = direction < 0 ? panel.previousAction() : panel.nextAction();
    if(moved){ ActionMenuManager.playSound('gui_actscroll'); }
    return moved;
  }

  private static blinkSlot(isTarget: boolean, index: number, icon: string){
    ActionMenuManager.slotBlinks.set((isTarget ? 'target' : 'self') + index, { icon, elapsed: 0 });
  }

  /** How visible a blinking slot's icon is, or undefined when it isn't blinking. */
  static getSlotBlinkOpacity(isTarget: boolean, index: number, icon: string): number | undefined {
    const key = (isTarget ? 'target' : 'self') + index;
    const blink = ActionMenuManager.slotBlinks.get(key);
    if(!blink){ return undefined; }
    if(blink.icon !== icon){
      ActionMenuManager.slotBlinks.delete(key);
      return undefined;
    }
    const t = blink.elapsed / SLOT_BLINK_SECONDS;
    return t < 1 ? 1 - t : Math.min(1, t - 1);
  }

  static updateSlotBlinks(delta: number){
    for(const [key, blink] of ActionMenuManager.slotBlinks){
      blink.elapsed += delta;
      if(blink.elapsed >= SLOT_BLINK_SECONDS * 2){ ActionMenuManager.slotBlinks.delete(key); }
    }
  }

  static getFeedbackOpacity(): number {
    return Math.min(1, ActionMenuManager.feedbackTimer / FEEDBACK_FADE_SECONDS);
  }

  static clearFeedback(){
    ActionMenuManager.feedbackStrRef = -1;
    ActionMenuManager.feedbackTimer = 0;
  }

  static showFeedback(strRef: number, seconds: number){
    ActionMenuManager.feedbackStrRef = strRef;
    ActionMenuManager.feedbackTimer = seconds;
  }

  static updateFeedback(delta: number){
    if(ActionMenuManager.feedbackTimer > 0){
      ActionMenuManager.feedbackTimer = Math.max(0, ActionMenuManager.feedbackTimer - delta);
    }
    if(ActionMenuManager.targetFeedbackTimer > 0){
      ActionMenuManager.targetFeedbackTimer = Math.max(0, ActionMenuManager.targetFeedbackTimer - delta);
    }
  }

  static swapImplant(implant: number, pc: Creature){
    const entry = SWAPPABLE_IMPLANTS.find((e) => e.implant === implant);
    if(!entry) return;
    const globals = GameState.GlobalVariableManager;
    globals?.SetGlobalNumber?.(GLOBAL_PREV_IMPLANT, globals?.GetGlobalNumber?.(GLOBAL_CUR_IMPLANT) | 0);
    globals?.SetGlobalNumber?.(GLOBAL_CUR_IMPLANT, implant);
    const script = GameState.NWScript?.Load?.(SWAP_IMPLANT_SCRIPT);
    script?.run?.(pc, 0);
    ActionMenuManager.showFeedback(entry.swappedStrRef, IMPLANT_SWAP_FEEDBACK_SECONDS);
  }

  static onSelfMenuAction(index: number = 0){
    if(!ActionMenuManager.oPC){ return; }
    ActionMenuManager.lastPersonalSlot = index;
    ActionMenuManager.cancelPartyItem();

    const action = ActionMenuManager.ActionPanels.selfPanels[index].getSelectedAction();
    if(!action){ return; }

    // Greyed entry: say why instead of acting.
    if(action.enabled === false){
      ActionMenuManager.playSound('gui_error');
      const strRef = ACTION_MENU_DISABLED_REASON_STRREF[action.disabledReason | 0];
      if(strRef !== undefined){
        ActionMenuManager.showFeedback(strRef, DISABLED_FEEDBACK_SECONDS);
      }
      return;
    }

    // In combat the order just joins the queue, without a sound.
    if(!ActionMenuManager.oPC.clientCombatMode){ ActionMenuManager.playSound('gui_actuse'); }
    ActionMenuManager.blinkSlot(false, index, action.icon);

    // GetSelfForcePowers stamps the controlled creature's object id onto
    // every entry; ForceMenuAction casts at that id — never the look-at target.
    action.target = ActionMenuManager.oPC;
    ActionMenuManager.activateMenuItem(action, ActionMenuManager.oPC);
    ActionMenuManager.notePausedOrder();
  }

  /** An order given in combat while the game has paused itself changes the banner to say it joined the queue. */
  private static notePausedOrder(){
    const autoPause = GameState.AutoPauseManager;
    if(autoPause?.AutoPaused && ActionMenuManager.oPC?.clientCombatMode){
      autoPause.CurrentReason = AutoPauseState.ActionAddedToQueue;
    }
  }

  /**
   * Inventory BTN_USEITEM — InstantUseItem (not animated UseItem).
   * Target is ignored; impact applies on the controlled PC.
   */
  static useInventoryItem(item: Item, _target?: GameObject){
    if(!ActionMenuManager.oPC || !item) return;
    if(isMultiplayerGuest()){
      sendOrder(makeOrder(OrderKind.UseItemNow, { item: item.id }));
      return;
    }
    item.instantUseItem(ActionMenuManager.oPC);
  }

}
