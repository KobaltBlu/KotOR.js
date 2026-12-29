import { askToPlay, isMultiplayerGuest, isMultiplayerHost, isRemotelyPlayed, shareInfluenceChange, shareLog } from "@engine/multiplayer/multiplayerRole";
import { LogList } from "@engine/multiplayer/shared/sharedLog";
import { isGuestHero, ownHero, storyParty } from "@engine/multiplayer/hero/storyParty";
import { privateSpeaker } from "@engine/multiplayer/private-talks/privateTalk";
import { openBag } from "@engine/multiplayer/bags/guestBags";
import { forgetGuestHeroes } from "@engine/multiplayer/hero/guestHeroes";
import { GameState } from "@engine/runtime/GameState";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import { GFFObject } from "@core/resource/GFFObject";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import * as path from "path";
import { Box3, Vector3 } from "@math";
import EngineLocation from "@engine/runtime/EngineLocation";
import { CurrentGame } from "@engine/save/CurrentGame";
import { Creature, createDefaultPartyFollowInfo } from "@engine/module/creature/Creature";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { GFFField } from "@core/resource/GFFField";
import { GFFStruct } from "@core/resource/GFFStruct";
import { ModuleCreatureArmorSlot } from "@core/enums/module/ModuleCreatureArmorSlot";
import { ResourceLoader } from "@engine/loaders";
import { GameEngineType } from "@core/enums/engine";
import { SSFType } from "@core/enums/resource/SSFType";
import { EngineMode, UIIconTimerType } from "@engine/enums/engine";
import { CombatFeatType } from "@core/enums/combat/CombatFeatType";
import { PartyManagerEvent } from "@core/types/PartyManagerEvent";
import { PlayerCharacter } from "@engine/module/PlayerCharacter";
import { GameFileSystem } from "@core/filesystem/GameFileSystem";
import type { Area } from "@engine/module/area/Area";
import { JournalEntry } from "@engine/world/JournalEntry";
import { DialogMessageEntry } from "@engine/world/DialogMessageEntry";
import { FeedbackMessageEntry } from "@engine/world/FeedbackMessageEntry";
import { FeebackMessageColor } from "@engine/enums/engine/FeedbackMessageColor";
import { PazaakCards } from "@core/enums/minigames/PazaakCards";
import { PazaakSideDeckSlots } from "@core/enums/minigames/PazaakSideDeckSlots";
import { type SWPortrait } from "@engine/rules/SWPortrait";
import { resolveCharGenAppearanceHead } from "@engine/rules/chargenAppearance";
import { GameObjectConstant } from "@core/enums/module/GameObjectConstant";
import { AILevel } from "@core/enums/module/AILevel";
import { ActionType } from "@core/enums/actions/ActionType";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { getFormerLeaderTarget, rememberFormerLeaderTarget } from "@engine/combat/combatEngagement";
import { getPathPersonalSpace } from "@engine/combat/attackRange";
import { partyFollowPath } from "@engine/pathfinding/PartyFollowPath";
import { trailOf, trailSlotOf, updateGuestTrails } from "@engine/pathfinding/followTrail";
import { guestLeaderOf } from "@engine/multiplayer/hero/followers";
import { PartyFollowState } from "@engine/pathfinding/partyFollow";
import { moveToSafeSpotNear } from "@engine/pathfinding/safeStanding";
import { findOpenWalkLocation } from "@engine/pathfinding/openWalkLocation";
import { WALK_RATE_PLAYER, WALK_RATE_VERY_FAST } from "@engine/pathfinding/movementRate";
import { getRoomAtPoint, hasWalkLineClear } from "@engine/pathfinding/walkLineClear";
import { isSafeWalkPoint } from "@engine/pathfinding/safeWalkPoint";
import { computeJoinPosition } from "@engine/managers/partyJoinPlacement";
import { replaceUnwearableArmor } from "@engine/managers/partyClothes";
import { SaveLoadAudit } from "@engine/save/SaveLoadAudit";
import { CreatureClass } from "@engine/combat/CreatureClass";
import { TalentFeat } from "@engine/talents/TalentFeat";
import { TalentSkill } from "@engine/talents/TalentSkill";
import { TalentSpell } from "@engine/talents/TalentSpell";
import { CreatureClassSerializer } from "@engine/module/serialization/CreatureClassSerializer";
import { readInt } from "@engine/module/serialization/gffFields";
import { TalentFeatSerializer } from "@engine/module/serialization/TalentFeatSerializer";
import { TalentSkillSerializer } from "@engine/module/serialization/TalentSkillSerializer";

import { isCreature } from "@engine/module/guards/isCreature";
import { GameEffectDurationType } from "@core/enums/effects/GameEffectDurationType";
import { isAutoLevelUpNPCs } from "@engine/controls/gameplayOptions";
import { StatusUpdate } from "@engine/rules/StatusSummary";
import { availableCatchUp, experienceMultiplier, FEAT_MENTOR, GENERAL_XP_ROW_TAG, joiningExperience, mentorBonusRate, readPercentXP, scaledExperience, spawnCatchUp } from "@engine/rules/partyExperience";

/** The most credits the party can hold. */
const MAX_GOLD = 999999999;
/** How far a member standing in a bad spot is moved at most when the trail starts over. */
const UNSAFE_MEMBER_RADIUS = 5;

/** Force-power labels resolved against spells.2da for the combat-test PC. */
const GENERATE_PLAYER_SPELL_LABELS: readonly string[] = [
  'FORCE_PUSH',
  'FORCE_WHIRLWIND',
  'FORCE_WAVE',
  'FORCE_LIGHTNING',
  'FORCE_HEAL',
  'FORCE_CURE',
  'HEAL',
  'FORCE_AURA',
  'FORCE_SHIELD',
  'FORCE_ARMOR',
  'FORCE_SPEED',
  'FORCE_VALOR',
  'LIGHT_SABER_THROW',
  'LIGHTSABER_THROW',
];

/** ranges.2da rows. */
const RANGE_PERCEPTION_DEFAULT = 11;
const RANGE_PERCEPTION_PLAYER = 12;
const RANGE_PARTY_ESCAPE = 16;
/** How close a companion counts as being with the leader, in metres. */
const COMPANION_NEAR_RANGE = 5;
/** Seconds outside every room before a companion counts as lost. */
const STRAY_SECONDS = 0.5;

/** Combat feats granted to the generated test PC (Guardian L20). */
const GENERATE_PLAYER_FEATS: readonly CombatFeatType[] = [
  CombatFeatType.WEAPON_PROF_LIGHTSABER,
  CombatFeatType.WEAPON_FOCUS_LIGHTSABER,
  CombatFeatType.WEAPON_SPEC_LIGHTSABER,
  CombatFeatType.FLURRY,
  CombatFeatType.IMPROVED_FLURRY,
  CombatFeatType.MASTER_FLURRY,
  CombatFeatType.POWER_ATTACK,
  CombatFeatType.IMPROVED_POWER_ATTACK,
  CombatFeatType.MASTER_POWER_ATTACK,
  CombatFeatType.CRITICAL_STRIKE,
  CombatFeatType.IMPROVED_CRITICAL_STRIKE,
  CombatFeatType.MASTER_CRITICAL_STRIKE,
  CombatFeatType.JEDI_DEFENSE,
  CombatFeatType.ADVANCED_JEDI_DEFENSE,
  CombatFeatType.MASTER_JEDI_DEFENSE,
  CombatFeatType.JEDI_SENSE,
  CombatFeatType.KNIGHT_SENSE,
  CombatFeatType.MASTER_SENSE,
  CombatFeatType.FORCE_FOCUS,
  CombatFeatType.FORCE_FOCUS_ADVANCED,
  CombatFeatType.FORCE_FOCUS_MASTERY,
  CombatFeatType.FORCE_JUMP,
  CombatFeatType.FORCE_JUMP_ADVANCED,
  CombatFeatType.FORCE_JUMP_MASTERY,
  CombatFeatType.TOUGHNESS,
  CombatFeatType.IMPROVED_TOUGHNESS,
  CombatFeatType.MASTER_TOUGHNESS,
  CombatFeatType.CONDITIONING,
  CombatFeatType.IMPROVED_CONDITIONING,
  CombatFeatType.MASTER_CONDITIONING,
  CombatFeatType.FORCE_SENSITIVE,
  CombatFeatType.DUELING,
  CombatFeatType.ADVANCED_DUELING,
  CombatFeatType.MASTER_DUELING,
];

/** Skill ranks: Computer Use, Demolitions, Stealth, Awareness, Persuade, Repair, Security, Treat Injury */
const GENERATE_PLAYER_SKILL_RANKS: readonly number[] = [20, 10, 10, 20, 20, 10, 10, 20];

/** How close (metres) KotOR's party keeps to the character in control to count as together. */
const PARTY_TOGETHER_RANGE = 30;

export interface CurrentMember {
  isLeader: boolean,
  memberID: number
}

export interface PartyNPC {
  available: boolean;
  canSelect: boolean;
  spawned: boolean;
  template?: GFFObject;
  gameObject?: Creature;
}

export interface PartyNPCList {
  [key: string]: PartyNPC;
}

export interface PartyPuppet {
  available: boolean;
  select: boolean;
  /** UTC template (AVAILPUP{n}.utc), same pattern as PartyNPC */
  template?: GFFObject;
  /** Spawned creature when present in the area (party table object id cache) */
  gameObject?: Creature;
}

export interface PartyPuppetList {
  [key: string]: PartyPuppet;
}

export interface CurrentPuppet {
  puppetID: number;
}

/**
 * PartyManager class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file PartyManager.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class PartyManager {

  static partyTableTemplate: GFFObject;

  static party: Creature[] = [];
  /** A companion outside the party whose equipment is being changed from the party's items. */
  static equippingCrew: Creature | undefined;
  static aiStyle = 0;

  /**
   * SetSoloMode + TogglePartyFollow (runs k_sup_solo).
   * @param enabled - solo mode on/off
   * @param options.unstealthOnDisable - with solo off, take the party out of stealth, even if it was off already
   * @param options.runScript - run k_sup_solo after the flag changes (TogglePartyFollow)
   */
  static setSoloMode(enabled: boolean, options: { unstealthOnDisable?: boolean; runScript?: boolean } = {}){
    const unstealthOnDisable = options.unstealthOnDisable !== false;
    const runScript = options.runScript !== false;
    const next = !!enabled;
    const wasSolo = !!GameState.SOLOMODE;

    if(!next && unstealthOnDisable){
      for(let i = 0; i < PartyManager.party.length; i++){
        const member = PartyManager.party[i];
        if(member?.stealthMode){
          member.setStealthMode(false);
        }
      }
    }

    GameState.SOLOMODE = next;

    if(runScript && wasSolo !== next){
      try{
        const script = GameState.NWScript.Load('k_sup_solo');
        if(script){
          // runs on OBJECT_INVALID (0x7f000000)
          script.run(PartyManager.party[0] || GameState.module?.area);
        }
      }catch(e){
        // Script may be missing outside a full install
      }
    }
  }

  /**
   * Current Player Creature (Can be overridden by with an NPC)
   * This object will be stored in the Module's PlayList on Save
   */
  static Player: Creature;
  static PlayerTemplate: GFFObject;

  /**
   * GetFirstPC / GetNextPC iterator (server player list).
   * Single-player: Player when set, else party[0] for minigame edges.
   */
  static pcIteratorIndex: number = -1;

  /**
   * Actual Player Creature (This is the player create that was created by the player)
   * If Player is not Equal to ActualPlayer export pc.utc on Save
   */
  // static ActualPlayer: PlayerCharacter;
  static ActualPlayerTemplate: GFFObject;

  static PortraitOrder: any[] = [];
  static MaxSize = 3;
  static MaxNPCCount = 2;
  static MaxPartyCount = 12;
  static NPCS: PartyNPCList = {};

  static Puppets: PartyPuppetList = {};

  static PuppetCount: number = 0;
  static MaxPuppetCount = 3;

  static Gold = 0;
  static CurrentMembers: CurrentMember[] = [];
  /** Active party puppet slot IDs (TSL PT_PUPPETS / PT_PUPPET_ID). */
  static CurrentPuppets: CurrentPuppet[] = [];

  static InfluenceMap: Map<number, number> = new Map<number, number>();
  /** UpdateStatus 9/10 pending bitmasks (TSL). */
  static influenceGainedMask: number = 0;
  static influenceLostMask: number = 0;
  /** Dirty flag for a future MenuStatusSummary (+0x68). */
  static influenceStatusPending: boolean = false;

  /**
   * TSL companion tags in NPC_* slot order (RebuildPartyTable / influence resolve).
   */
  static readonly TSL_NPC_TAGS: readonly string[] = [
    'atton', 'baodur', 'mand', 'g0t0', 'handmaiden', 'hk47',
    'kreia', 'mira', 't3m4', 'visasmarr', 'hanharr', 'disciple',
  ];
  static ChemicalCount: number = 0;
  static ComponentCount: number = 0;
  /** Party XP pool (PT_XP_POOL). */
  static XPPool: number = 0;
  /**
   * PT_CONTROLLED_NPC as last read from a save, until
   * ResolveSwitchedPlayerFromSave decides whether it means a switch.
   */
  static ControlledNPC: number = -1;
  /**
   * NPC the player character was switched to (SwitchPlayerCharacter);
   * -1 = the player's own character. It stays the player across modules.
   */
  static SwitchedPlayerNPC: number = -1;
  /** Party AI / follow state (PT_AISTATE / PT_FOLLOWSTATE). */
  static AIState: number = 0;
  static FollowState: number = 0;
  /** TSL: DisableMap / DisableHealthRegen (PT_DISABLEMAP / PT_DISABLEREGEN). */
  static DisableMap: boolean = false;
  static DisableHealthRegen: boolean = false;
  /** TSL: battle-circle forfeit (FORFEITCONDS / FORFEITVIOL). */
  static ForfeitConditions: number = 0;
  static LastForfeitViolation: number = 0;
  /** Seconds played up to the start of this sitting. */
  private static storedPlayedSeconds = 0;
  /** When this sitting began (wall clock, ms). */
  private static playSessionStart = Date.now();

  /** Whole seconds played: real time, menus, pauses and movies included. */
  static GetPlayedSeconds(): number {
    const sitting = (Date.now() - PartyManager.playSessionStart) / 1000;
    return Math.max(0, Math.round(PartyManager.storedPlayedSeconds + sitting));
  }

  /** Count on from here (new game, loaded save). */
  static SetPlayedSeconds(seconds: number){
    PartyManager.storedPlayedSeconds = Number(seconds) || 0;
    PartyManager.playSessionStart = Date.now();
  }

  /** CHEATUSED / PT_CHEAT_USED — set when cheat console is used */
  static CheatUsed: boolean = false;
  /** NFO GAMEPLAYHINT (BYTE) */
  static GameplayHint: number = 0;
  /** K1 NFO STORYHINT (BYTE) */
  static StoryHint: number = 0;
  /** TSL NFO STORYHINT0..9 */
  static StoryHints: number[] = [0,0,0,0,0,0,0,0,0,0];
  /** PT_LAST_GUI_PNL */
  static LastGuiPanel: number = 0;
  /** TSL's combat log (PT_COM_MSG_LIST), shown in the Messages screen's Combat list. */
  static CombatMessages: { msg: string; type: number; color: number }[] = [];
  /** Whether the map offers to return to the Ebon Hawk (SetReturnStrref), its button text and its question. */
  static ShowReturnToEbonHawk: boolean = true;
  static ReturnStrRef: number = 32179;
  static ReturnQueryStrRef: number = 42120;
  /** The combat log keeps the newest 64 lines. */
  static readonly MAX_COMBAT_MESSAGES = 64;

  static AddCombatMessage(msg: string, color: number = 0, type: number = 0){
    if(!msg) return;
    shareLog({ list: LogList.Combat, words: msg, color, type });
    const log = GameState.PartyManager.CombatMessages;
    log.push({ msg, type, color });
    if(log.length > PartyManager.MAX_COMBAT_MESSAGES){
      log.splice(0, log.length - PartyManager.MAX_COMBAT_MESSAGES);
    }
  }

  /** TSL partytable PT_SWOOP1..3 (SaveTableInfo / LoadTableInfo). */
  static SwoopUpgrade1: number = 0;
  static SwoopUpgrade2: number = 0;
  static SwoopUpgrade3: number = 0;

  /**
   * True when creature is a living party PC (isPlayer / npcId < 0).
   * Dead, destroyed, or missing creatures fail.
   */
  static isLivingPartyPC(creature: Creature | undefined | null): boolean {
    if(!creature){ return false; }
    if((creature as { destroyed?: boolean }).destroyed){ return false; }
    if(typeof creature.isDead === 'function' && creature.isDead()){ return false; }
    if(creature.isPlayer){ return true; }
    if(typeof creature.npcId === 'number' && creature.npcId < 0){ return true; }
    return false;
  }

  /**
   * Controlled playable creature: minigame player while in MINIGAME mode,
   * otherwise party[0] or Player.
   */
  static getCurrentPlayer(): Creature {
    if(GameState.Mode == EngineMode.MINIGAME){
      return GameState.module.area.miniGame.player as any;
    }
    const p = PartyManager.party[0];
    return p ? p : PartyManager.Player;
  }

  /**
   * Living PC for dialog camera / GetFirstPC when PartyManager.Player can
   * desync from party[0] (orphaned corpse, mid SwitchPlayerCharacter).
   * Prefer living party[0] PC, then living Player in party, then any living
   * PC in party; fall back to party[0] or Player.
   */
  static getActivePlayer(): Creature | undefined {
    const hero = ownHero();
    if(hero){
      return hero;
    }
    const party0 = PartyManager.party[0];
    if(PartyManager.isLivingPartyPC(party0)){
      return party0;
    }
    const player = PartyManager.Player;
    if(
      player &&
      PartyManager.party.indexOf(player) >= 0 &&
      PartyManager.isLivingPartyPC(player)
    ){
      return player;
    }
    for(let i = 0; i < PartyManager.party.length; i++){
      const pm = PartyManager.party[i];
      if(PartyManager.isLivingPartyPC(pm)){
        return pm;
      }
    }
    return party0 || player || undefined;
  }

  /**
   * If Player is dead/orphaned and party[0] is a living PC, point Player at
   * party[0] so MakePlayerLeader / GetFirstPC stay coherent.
   * No-op when party[0] is a CNPC leader.
   */
  static syncPlayerToActivePartyPC(): void {
    const party0 = PartyManager.party[0];
    if(!PartyManager.isLivingPartyPC(party0)){ return; }
    const player = PartyManager.Player;
    const playerOk =
      !!player &&
      PartyManager.party.indexOf(player) >= 0 &&
      !(player as { destroyed?: boolean }).destroyed &&
      !(typeof player.isDead === 'function' && player.isDead());
    if(!playerOk){
      PartyManager.Player = party0;
    }
  }

  /**
   * player list for GetFirstPC / GetNextPC.
   * Prefer living active PC; fall back to party[0]/Player when unset
   * (minigame loads can leave party empty but keep Player).
   * In a hosted game the guests' heroes come after the host's. For the scripts
   * of a private talk the player whose talk it is comes first.
   */
  static getPCIteratorList(): Creature[] {
    const active = PartyManager.getActivePlayer();
    if(active){
      if(!isMultiplayerHost()) return [active];
      const players = [active, ...PartyManager.party.filter((member) => member !== active && isGuestHero(member))];
      const speaker = privateSpeaker();
      return speaker && players.includes(speaker) ? [speaker, ...players.filter((player) => player !== speaker)] : players;
    }
    if(PartyManager.Player){
      return [PartyManager.Player];
    }
    if(PartyManager.party[0]){
      return [PartyManager.party[0]];
    }
    return [];
  }

  /** Reset PC iterator and return the first PC (or undefined). */
  static getFirstPC(): Creature | undefined {
    const list = PartyManager.getPCIteratorList();
    PartyManager.pcIteratorIndex = 0;
    return list[0];
  }

  /**
   * Continue PC iterator after GetFirstPC / GetNextPC. KotOR only has the one
   * player, and finds nobody before the first GetFirstPC; TSL goes on with the
   * companions, in the order they joined.
   */
  static getNextPC(): Creature | undefined {
    if(PartyManager.pcIteratorIndex < 0){
      if(GameState.GameKey != GameEngineType.TSL) return undefined;
      PartyManager.pcIteratorIndex = 0;
    }
    const list = PartyManager.getPCIteratorList();
    if(GameState.GameKey == GameEngineType.TSL){
      list.push(...PartyManager.#companionsInJoinOrder(list[0]));
    }
    PartyManager.pcIteratorIndex += 1;
    if(PartyManager.pcIteratorIndex >= list.length){
      return undefined;
    }
    return list[PartyManager.pcIteratorIndex];
  }

  static #companionsInJoinOrder(player: Creature | undefined): Creature[] {
    return PartyManager.CurrentMembers
      .filter((member) => PartyManager.IsAvailable(member.memberID))
      .map((member) =>
        PartyManager.GetPartyMemberByNPCId(member.memberID) ?? PartyManager.GetLiveNPCObject(member.memberID)
      )
      .filter((creature) => !!creature && creature !== player && creature !== PartyManager.Player);
  }

  /**
   * Get the influence for the given NPC.
   * @param nNPC The NPC to get the influence for.
   * @returns The influence for the given NPC.
   */
  static getInfluence(nNPC: number): number {
    const id = nNPC | 0;
    if(id < 0 || id >= PartyManager.MaxPartyCount){
      return 0;
    }
    if(!PartyManager.InfluenceMap.has(id)){
      return -1;
    }
    return PartyManager.InfluenceMap.get(id) | 0;
  }

  /**
   * Set the influence for the given NPC.
   * @param nNPC The NPC to set the influence for.
   * @param value The value to set the influence to.
   * @param opts The options to use for the influence.
   * @returns True if the influence was set successfully, false otherwise.
   * Clamps 0..100 by default. Returns true when the stored value changed.
   */
  static setInfluence(
    nNPC: number,
    value: number,
    opts: { clamp?: boolean; quiet?: boolean } = {},
  ): boolean {
    const id = nNPC | 0;
    if(id < 0 || id >= PartyManager.MaxPartyCount){
      return false;
    }
    const clamp = opts.clamp !== false;
    let next = value | 0;
    if(clamp){
      if(next < 0) next = 0;
      if(next > 100) next = 100;
    }
    const prev = PartyManager.getInfluence(id);
    if(prev === next){
      return false;
    }
    PartyManager.InfluenceMap.set(id, next);
    if(!opts.quiet){
      PartyManager.onInfluenceChanged(id, prev, next);
    }
    return true;
  }

  /**
   * Modify the influence for the given NPC.
   * @param nNPC The NPC to modify the influence for.
   * @param delta The amount to modify the influence by.
   * @returns True if the influence was modified successfully, false otherwise.
   */
  static modifyInfluence(nNPC: number, delta: number): boolean {
    const id = nNPC | 0;
    if(id < 0 || id >= PartyManager.MaxPartyCount){
      return false;
    }
    const prevStored = PartyManager.InfluenceMap.has(id)
      ? (PartyManager.InfluenceMap.get(id) | 0)
      : -1;
    let current = prevStored;
    if(current === -1){
      current = 50;
    }
    let next = current + (delta | 0);
    if(next < 0) next = 0;
    if(next > 100) next = 100;
    PartyManager.InfluenceMap.set(id, next);
    if(current === next){
      return false;
    }
    // A first change counts from 50, so a drop below that is a loss.
    PartyManager.onInfluenceChanged(id, current, next);
    return true;
  }

  /** NPC_* slot for a companion tag, or -1. */
  static npcIdFromTag(tag: string): number {
    const want = (tag || '').toLowerCase();
    if(!want) return -1;
    return PartyManager.TSL_NPC_TAGS.indexOf(want);
  }

  /**
   * Notify the influence changed for the given NPC.
   * @param npcId The ID of the NPC to notify the influence changed for.
   * @param gained Whether the influence gained or lost.
   */
  static notifyInfluenceChange(npcId: number, gained: boolean){
    const bit = 1 << ((npcId | 0) & 31);
    if(gained){
      PartyManager.influenceGainedMask |= bit;
    }else{
      PartyManager.influenceLostMask |= bit;
    }
    PartyManager.influenceStatusPending = true;
    // A script can keep the next change out of the summary, for everyone.
    if(!GameState.StatusSummaryManager?.state?.suppressed) shareInfluenceChange(npcId | 0, gained);
    GameState.StatusSummaryManager?.UpdateStatus(
      gained ? StatusUpdate.INFLUENCE_GAINED : StatusUpdate.INFLUENCE_LOST, npcId | 0,
    );

    const cre =
      PartyManager.GetPartyMemberByNPCId(npcId) ||
      PartyManager.NPCS[npcId]?.gameObject;
    const name = cre?.getName?.() || `NPC_${npcId | 0}`;
    const text = gained
      ? `Influence gained: ${name}`
      : `Influence lost: ${name}`;
    try{
      GameState.FeedbackMessageManager?.AddMessage?.(
        text,
        FeebackMessageColor.INFO,
      );
    }catch(_e){
      // Feedback may be unavailable outside a running game
    }
  }

  /** Status feedback + HandleAlignmentInfluence after a real change. */
  static onInfluenceChanged(nNPC: number, prev: number, next: number){
    // UpdateStatus 9 = gained, 10 = lost (-1 counts as below any set value)
    const gained = next > prev;
    PartyManager.notifyInfluenceChange(nNPC, gained);

    const cre =
      PartyManager.GetPartyMemberByNPCId(nNPC) ||
      PartyManager.NPCS[nNPC]?.gameObject;
    if(cre){
      cre.handleAlignmentInfluence();
    }
  }

  /**
   * Fanout the alignment influence from the PC.
   */
  static fanoutAlignmentInfluenceFromPC(){
    if(GameState.GameKey !== GameEngineType.TSL){
      return;
    }
    const max = PartyManager.MaxPartyCount || 12;
    for(let i = 0; i < max; i++){
      const cre =
        PartyManager.GetPartyMemberByNPCId(i) ||
        PartyManager.NPCS[i]?.gameObject;
      if(cre){
        cre.handleAlignmentInfluence();
      }
    }
  }

  /**
   * TSL's story keeps the player's alignment in G_PC_Align_Val. It is set when
   * the character enters the game, and here also for saves made without it.
   */
  static NotePlayerAlignment(player: Creature){
    if(GameState.GameKey !== GameEngineType.TSL) return;
    const globals = GameState.GlobalVariableManager;
    if(player.isPlayerCharacter() && !globals.GetGlobalNumber('G_PC_Align_Val')){
      globals.SetGlobalNumber('G_PC_Align_Val', player.getGoodEvil());
    }
  }

  static #eventListeners: Map<PartyManagerEvent, Function[]> = new Map();

  /**
   * Initialize the party manager
   * @returns void
   */
  static Initialize(){
    partyFollowPath.reset();
    PartyManager.ResetTable();
  }

  /**
   * Set the party table back to how a new game starts: no credits, companions,
   * journal, planets or experience. Both games do this for every new game and
   * before reading a save's table, so nothing carries over from the game that
   * was running. The creatures already in the area are left alone.
   */
  static ResetTable(){
    const isTSL = GameState.GameKey == GameEngineType.TSL;
    PartyManager.MaxPartyCount = isTSL ? 12 : 9;
    PartyManager.MaxPuppetCount = isTSL ? 3 : 0;

    PartyManager.Gold = 0;
    PartyManager.XPPool = 0;
    PartyManager.ChemicalCount = 0;
    PartyManager.ComponentCount = 0;
    PartyManager.CheatUsed = false;
    GameState.SOLOMODE = false;

    PartyManager.CurrentMembers = [];
    PartyManager.ControlledNPC = -1;
    PartyManager.SwitchedPlayerNPC = -1;
    for(let i = 0; i < PartyManager.MaxPartyCount; i++){
      PartyManager.InfluenceMap.set(i, -1);
      PartyManager.NPCS[i] = {
        available: false,
        canSelect: true,
        spawned: false
      };
    }
    PartyManager.influenceGainedMask = 0;
    PartyManager.influenceLostMask = 0;
    PartyManager.influenceStatusPending = false;
    GameState.StatusSummaryManager?.Reset();

    for(let i = 0; i < PartyManager.MaxPuppetCount; i++){
      PartyManager.Puppets[i] = {
        available: false,
        select: true
      };
    }
    PartyManager.CurrentPuppets = [];
    PartyManager.PuppetCount = 0;

    PartyManager.AIState = 0;
    PartyManager.FollowState = 0;
    PartyManager.formation = 0;
    PartyManager.formationInvert = false;
    PartyManager.DisableMap = false;
    PartyManager.DisableHealthRegen = false;
    PartyManager.ForfeitConditions = 0;
    PartyManager.LastForfeitViolation = 0;
    PartyManager.SwoopUpgrade1 = 0;
    PartyManager.SwoopUpgrade2 = 0;
    PartyManager.SwoopUpgrade3 = 0;
    PartyManager.ShowReturnToEbonHawk = true;
    PartyManager.ReturnStrRef = 32179;
    PartyManager.ReturnQueryStrRef = 42120;

    GameState.JournalManager?.ClearEntries?.();
    GameState.Planetary?.Reset?.();
    GameState.PazaakManager?.ResetCollection?.();
  }

  /** The name of the player's own character, also while a companion is played in their place. */
  static GetPlayerName(): string {
    const template = PartyManager.ActualPlayerTemplate?.RootNode;
    const part = (label: string) => String(template?.getFieldByLabel(label)?.getValue() || '');
    const first = part('FirstName');
    const last = part('LastName');
    if(first || last) return last ? `${first} ${last}` : first;
    const pc = PartyManager.Player || PartyManager.getCurrentPlayer();
    return pc?.getName?.() || '';
  }

  /**
   * Forget the game that was running, on quitting to the main menu and before
   * a new game starts. Call it once the module is gone.
   */
  static ResetForNewGame(){
    PartyManager.Initialize();
    forgetGuestHeroes();
    PartyManager.party = [];
    PartyManager.Player = undefined;
    PartyManager.PlayerTemplate = undefined;
    PartyManager.ActualPlayerTemplate = undefined;
    PartyManager.partyTableTemplate = undefined;
    GameState.SaveGame = undefined;
    PartyManager.PortraitOrder = [];
    GameState.InventoryManager.clearInventory();
    GameState.time = 0;
    PartyManager.SetPlayedSeconds(0);
  }

  /**
   * Load the party manager from a GFF object.
   * @param gff - The GFF object to load
   * @returns void
   */
  static async Load(gff: GFFObject){
    if(!(gff instanceof GFFObject)){
      console.error('PartyManager.Load', gff);
      throw 'PartyManager expected gff to be of type GFFObject';
    }

    PartyManager.partyTableTemplate = gff;

    PartyManager.ResetTable();
    GameState.PartyManager.GameplayHint = 0;
    GameState.PartyManager.StoryHint = 0;
    GameState.PartyManager.StoryHints = [0,0,0,0,0,0,0,0,0,0];
    GameState.PartyManager.LastGuiPanel = 0;
    GameState.PartyManager.CombatMessages = [];

    if(gff.RootNode.hasField('GlxyMap')){
      let GlxyMap = gff.getFieldByLabel('GlxyMap').getChildStructs()[0];
      
      let planetCount = GlxyMap.getFieldByLabel('GlxyMapNumPnts').getValue();
      let planetBits = GlxyMap.getFieldByLabel('GlxyMapPlntMsk').getValue(); //Max 32?
      let currentPlanet = GlxyMap.getFieldByLabel('GlxyMapSelPnt').getValue();

      // Which planets are open counts only for a map of all sixteen.
      for(let i = 0; planetCount === 16 && i < planetCount; i++){
        GameState.Planetary.SetPlanetAvailable(i,  !!((planetBits >> i) & 0x01));
        GameState.Planetary.SetPlanetSelectable(i, !!((planetBits >> (i + 16)) & 0x01));
      }

      GameState.Planetary.SetSelectedPlanet(currentPlanet);
    }

    //Init the TutorialWindowTracker
    const tutorial2DA = GameState.TwoDAManager.datatables.get('tutorial');
    let bitCount = 0;
    if(tutorial2DA){
      bitCount = Math.ceil(tutorial2DA.RowCount / 8) * 8;
      for(let i = 0; i < bitCount; i++){
        GameState.TutorialWindowTracker[i] = 0;
      }
    }

    if(gff.RootNode.hasField('PT_TUT_WND_SHOWN')){
      let tutWindBytes = gff.RootNode.getFieldByLabel('PT_TUT_WND_SHOWN').getVoid();
      let maxBits = tutWindBytes.length * 8;
      for(let i = 0; i < maxBits; i++){
        for(let j = 0; j < 8; j++){
          let bit = (tutWindBytes[i] >> j) & 1;
          GameState.TutorialWindowTracker[ (i * 8) + j ] = bit;
        }
      }
    }

    if(gff.RootNode.hasField('PT_SOLOMODE')){
      GameState.SOLOMODE = !!gff.RootNode.getFieldByLabel('PT_SOLOMODE').getValue();
    }
  
    if(gff.RootNode.hasField('PT_AVAIL_NPCS')){
      let avail = gff.getFieldByLabel('PT_AVAIL_NPCS').getChildStructs();
      for(let i = 0; i < avail.length; i++){
        //console.log(PartyManager.NPCS[i]);
        GameState.PartyManager.NPCS[i].available = avail[i].getFieldByLabel('PT_NPC_AVAIL').getValue();
        GameState.PartyManager.NPCS[i].canSelect = avail[i].getFieldByLabel('PT_NPC_SELECT').getValue();
      }
      // This engine used to clear the selection of a companion who was removed,
      // which would keep them off the party screen when they come back. A TSL
      // save made that way holds PT_DISABLEMAP at the top; K1 saves show no
      // difference, and nothing in K1 brings back a companion it left cleared.
      if(GameState.GameKey != GameEngineType.TSL || gff.RootNode.hasField('PT_DISABLEMAP')){
        for(let i = 0; i < PartyManager.MaxPartyCount; i++){
          if(!PartyManager.NPCS[i].available) PartyManager.NPCS[i].canSelect = true;
        }
      }
    }
  
    //TSL: PT_AVAIL_PUPS
    if(gff.RootNode.hasField('PT_AVAIL_PUPS')){
      let avail = gff.getFieldByLabel('PT_AVAIL_PUPS').getChildStructs();
      for(let i = 0; i < avail.length; i++){
        GameState.PartyManager.Puppets[i].available = !!avail[i].getFieldByLabel('PT_PUP_AVAIL').getValue();
        GameState.PartyManager.Puppets[i].select = !!avail[i].getFieldByLabel('PT_PUP_SELECT').getValue();
      }
    }

    //TSL: PT_ITEM_CHEMICAL / PT_ITEM_COMPONENT (SaveTableInfo)
    if(gff.RootNode.hasField('PT_ITEM_CHEMICAL')){
      GameState.PartyManager.ChemicalCount = gff.RootNode.getFieldByLabel('PT_ITEM_CHEMICAL').getValue();
    }

    if(gff.RootNode.hasField('PT_ITEM_COMPONENT')){
      GameState.PartyManager.ComponentCount = gff.RootNode.getFieldByLabel('PT_ITEM_COMPONENT').getValue();
    }else if(gff.RootNode.hasField('PT_ITEM_COMPONEN')){
      // Legacy truncated field name
      GameState.PartyManager.ComponentCount = gff.RootNode.getFieldByLabel('PT_ITEM_COMPONEN').getValue();
    }
  
    //TSL: PT_INFLUENCE
    if(gff.RootNode.hasField('PT_INFLUENCE')){
      const list = gff.getFieldByLabel('PT_INFLUENCE').getChildStructs();
      for(let i = 0; i < list.length; i++){
        GameState.PartyManager.InfluenceMap.set(i, list[i].getFieldByLabel('PT_NPC_INFLUENCE').getValue());
      }
    }
  
    //TSL: PT_PUPPETS — active puppet slot IDs in the party
    GameState.PartyManager.CurrentPuppets = [];
    if(gff.RootNode.hasField('PT_PUPPETS')){
      const list = gff.getFieldByLabel('PT_PUPPETS').getChildStructs();
      for(let i = 0; i < list.length; i++){
        const idField = list[i].getFieldByLabel('PT_PUPPET_ID');
        if(!idField) continue;
        GameState.PartyManager.CurrentPuppets.push({ puppetID: idField.getValue() | 0 });
      }
    }
    if(gff.RootNode.hasField('PT_NUM_PUPPETS')){
      GameState.PartyManager.PuppetCount = gff.RootNode.getFieldByLabel('PT_NUM_PUPPETS').getValue() | 0;
    }else{
      GameState.PartyManager.PuppetCount = GameState.PartyManager.CurrentPuppets.length;
    }

    GameState.PartyManager.Gold = gff.RootNode.getFieldByLabel('PT_GOLD').getValue();

    // label is PT_CONTROLLED_NPC (16 chars); accept legacy truncated PT_CONTROLLED_NP
    const controlledField =
      gff.RootNode.getFieldByLabel('PT_CONTROLLED_NPC') ||
      gff.RootNode.getFieldByLabel('PT_CONTROLLED_NP');
    if(controlledField){
      GameState.PartyManager.ControlledNPC = controlledField.getValue() | 0;
    }

    if(gff.RootNode.hasField('PT_XP_POOL')){
      GameState.PartyManager.XPPool = gff.RootNode.getFieldByLabel('PT_XP_POOL').getValue() | 0;
    }

    if(gff.RootNode.hasField('PT_CHEAT_USED')){
      GameState.PartyManager.CheatUsed = !!gff.RootNode.getFieldByLabel('PT_CHEAT_USED').getValue();
    }

    if(gff.RootNode.hasField('PT_AISTATE')){
      GameState.PartyManager.AIState = gff.RootNode.getFieldByLabel('PT_AISTATE').getValue() | 0;
    }

    if(gff.RootNode.hasField('PT_FOLLOWSTATE')){
      GameState.PartyManager.FollowState = gff.RootNode.getFieldByLabel('PT_FOLLOWSTATE').getValue() | 0;
    }

    if(gff.RootNode.hasField('PT_PLAYEDSECONDS')){
      GameState.time = gff.RootNode.getFieldByLabel('PT_PLAYEDSECONDS').getValue() | 0;
    }else{
      GameState.time = readInt(gff.RootNode, 'PT_PLAYEDMINUTES') * 60;
    }
    PartyManager.SetPlayedSeconds(GameState.time);

    // TSL LoadTableInfo — PT_SWOOP1..3 only (no PT_SWOOP4..6 in).
    if(gff.RootNode.hasField('PT_SWOOP1')){
      GameState.PartyManager.SwoopUpgrade1 = gff.RootNode.getFieldByLabel('PT_SWOOP1').getValue() | 0;
    }
    if(gff.RootNode.hasField('PT_SWOOP2')){
      GameState.PartyManager.SwoopUpgrade2 = gff.RootNode.getFieldByLabel('PT_SWOOP2').getValue() | 0;
    }
    if(gff.RootNode.hasField('PT_SWOOP3')){
      GameState.PartyManager.SwoopUpgrade3 = gff.RootNode.getFieldByLabel('PT_SWOOP3').getValue() | 0;
    }
    // TSL keeps these in the last entry of two lists. Older saves of this
    // engine have them at the top.
    const lastEntry = (label: string): GFFStruct | undefined =>
      gff.RootNode.hasField(label) ? gff.RootNode.getFieldByLabel(label).getChildStructs().slice(-1)[0] : undefined;
    const readTableInt = (holder: GFFStruct | undefined, label: string): number => {
      const struct = holder?.hasField(label) ? holder : gff.RootNode;
      return struct.hasField(label) ? struct.getFieldByLabel(label).getValue() | 0 : 0;
    };
    const lastSideCard = lastEntry('PT_PAZSIDELIST');
    GameState.PartyManager.ForfeitConditions = readTableInt(lastSideCard, 'FORFEITCONDS');
    GameState.PartyManager.LastForfeitViolation = readTableInt(lastSideCard, 'FORFEITVIOL');
    const lastCost = lastEntry('PT_COST_MULT_LIST');
    GameState.PartyManager.DisableMap = !!readTableInt(lastCost, 'PT_DISABLEMAP');
    GameState.PartyManager.DisableHealthRegen = !!readTableInt(lastCost, 'PT_DISABLEREGEN');
    if(lastCost && GameState.GameKey == GameEngineType.TSL){
      GameState.StatusSummaryManager?.state.load(lastCost);
    }

    if(gff.RootNode.hasField('PT_MEMBERS')){
      let pms = gff.getFieldByLabel('PT_MEMBERS').getChildStructs();
      const count = readInt(gff.RootNode, 'PT_NUM_MEMBERS', pms.length);
      GameState.PartyManager.CurrentMembers = [];
      for(let i = 0; i < Math.min(count, pms.length); i++){
        GameState.PartyManager.CurrentMembers.push({
          isLeader: pms[i].getFieldByLabel('PT_IS_LEADER').getValue() ? true : false,
          memberID: pms[i].getFieldByLabel('PT_MEMBER_ID').getValue()
        })
      }
    }

    if(gff.RootNode.hasField('JNL_Entries')){
      const entries = gff.RootNode.getFieldByLabel('JNL_Entries').getChildStructs();
      for(let i = 0; i < entries.length; i++){
        GameState.JournalManager.AddEntry(JournalEntry.FromStruct(entries[i]));
      }
    }

    if(gff.RootNode.hasField('JNL_SortOrder')){
      GameState.JournalManager.SortOrder = gff.RootNode.getFieldByLabel('JNL_SortOrder').getValue() | 0;
    }

    if(gff.RootNode.hasField('PT_DLG_MSG_LIST')){
      GameState.DialogMessageManager.ClearEntries();
      const entries = gff.RootNode.getFieldByLabel('PT_DLG_MSG_LIST').getChildStructs();
      for(let i = 0; i < entries.length; i++){
        GameState.DialogMessageManager.AddEntry(DialogMessageEntry.FromStruct(entries[i]));
      }
    }

    if(gff.RootNode.hasField('PT_FB_MSG_LIST')){
      GameState.FeedbackMessageManager.ClearEntries();
      const entries = gff.RootNode.getFieldByLabel('PT_FB_MSG_LIST').getChildStructs();
      for(let i = 0; i < entries.length; i++){
        GameState.FeedbackMessageManager.AddEntry(FeedbackMessageEntry.FromStruct(entries[i]));
      }
    }

    if(gff.RootNode.hasField('PT_LAST_GUI_PNL')){
      GameState.PartyManager.LastGuiPanel = gff.RootNode.getFieldByLabel('PT_LAST_GUI_PNL').getValue() | 0;
    }

    if(gff.RootNode.hasField('PT_COM_MSG_LIST')){
      GameState.PartyManager.CombatMessages = [];
      const entries = gff.RootNode.getFieldByLabel('PT_COM_MSG_LIST').getChildStructs();
      for(let i = 0; i < entries.length; i++){
        const s = entries[i];
        GameState.PartyManager.CombatMessages.push({
          msg: s.hasField('PT_COM_MSG_MSG') ? s.getFieldByLabel('PT_COM_MSG_MSG').getValue() : '',
          type: s.hasField('PT_COM_MSG_TYPE') ? (s.getFieldByLabel('PT_COM_MSG_TYPE').getValue() | 0) : 0,
          color: s.hasField('PT_COM_MSG_COOR') ? (s.getFieldByLabel('PT_COM_MSG_COOR').getValue() | 0) : 0,
        });
      }
    }

    // LoadTableInfo — restore per-baseitem cost multipliers,
    // independent of baseitems.itemmultiplier used by GetCost.
    const costMultField =
      gff.RootNode.getFieldByLabel('PT_COST_MULT_LIST') ||
      gff.RootNode.getFieldByLabel('PT_COST_MULT_LIS');
    if(costMultField){
      const list = costMultField.getChildStructs();
      const baseItems = GameState.SWRuleSet?.baseItems || [];
      for(let i = 0; i < list.length && i < baseItems.length; i++){
        const v =
          list[i].getFieldByLabel('PT_COST_MULT_VALUE')?.getValue() ??
          list[i].getFieldByLabel('PT_COST_MULT_VAL')?.getValue();
        if(typeof v === 'number' && Number.isFinite(v)){
          baseItems[i].costMultiplier = v;
        }else{
          baseItems[i].costMultiplier = 1;
        }
      }
    }

    for(let i = 0; i < PartyManager.MaxPartyCount; i++){
      const id = i;
      try{
        const buffer = await GameFileSystem.readFile( path.join( CurrentGame.gameinprogress_dir, 'availnpc'+id+'.utc') );
        GameState.PartyManager.NPCS[id].template = null;
        if(buffer.length){
          GameState.PartyManager.NPCS[id].template = new GFFObject(buffer);
        }
      }catch(e){
        console.log(e);
      }
    }

    // TSL: AVAILPUP{n}.utc beside AVAILNPC (GetPupFilename → "AVAILPUP%d")
    if(GameState.GameKey == GameEngineType.TSL){
      for(let i = 0; i < PartyManager.MaxPuppetCount; i++){
        try{
          const buffer = await GameFileSystem.readFile( path.join( CurrentGame.gameinprogress_dir, 'availpup'+i+'.utc') );
          if(buffer.length){
            const pup = GameState.PartyManager.Puppets[i] || { available: false, select: true };
            pup.template = new GFFObject(buffer);
            GameState.PartyManager.Puppets[i] = pup;
          }
        }catch(e){
          // Missing AVAILPUP is normal when slot never saved
        }
      }
    }

    /**
     * Pazaak Cards
     * PT_PAZAAKCARDS contains the cards that the player has in their deck
     * struct child index is the card enum value
     * PT_PAZAAKCOUNT is the number of that card in the deck
     * The entry after the last card holds the cheats-used flag, as a BYTE. It
     * is not a card and neither game reads it back.
     */
    if(gff.RootNode.hasField('PT_PAZAAKCARDS')){
      const list = gff.RootNode.getFieldByLabel('PT_PAZAAKCARDS').getChildStructs();
      const cardCount = Math.min(list.length, PartyManager.#pazaakCardCount());
      for(let i = 0; i < cardCount; i++){
        GameState.PazaakManager.Cards.set(i, {
          card: i,
          count: list[i].getFieldByLabel('PT_PAZAAKCOUNT').getValue()
        });
      }
    }

    /**
     * Pazaak Side Deck
     * PT_PAZSIDELIST contains the cards that the player has equipped in their side deck
     * struct child index is the card index in the side deck
     * PT_PAZSIDECARD is the card enum value
     * max index is 10
     */
    if(gff.RootNode.hasField('PT_PAZSIDELIST')){
      const list = gff.RootNode.getFieldByLabel('PT_PAZSIDELIST').getChildStructs();
      for(let i = 0; i < list.length; i++){
        GameState.PazaakManager.PlayerSideDeck.set(i, list[i].getFieldByLabel('PT_PAZSIDECARD').getValue());
      }
    }

    SaveLoadAudit.runRetailCompatChecklist('load');
  }

  /** Side deck cards the game has; TSL adds the gold ones. */
  static #pazaakCardCount(): number {
    return GameState.GameKey == GameEngineType.TSL ? PazaakCards.MAX_CARDS : PazaakCards.TIE_BREAKER;
  }

  /**
   * Export the party manager
   * @param directory - The directory to export to
   * @returns void
   */
  static async Export(directory = ''){
    return new Promise<void>( (resolve, reject) => {
      //Export PARTYTABLE.res
      let partytable = new GFFObject();
      partytable.FileType = 'PT  ';
      partytable.RootNode.addField(new GFFField(GFFDataType.STRUCT, 'GlxyMap')).addChildStruct( GameState.Planetary.SaveStruct() );
      const jnl_list = partytable.RootNode.addField(new GFFField(GFFDataType.LIST, 'JNL_Entries'));

      for(let i = 0; i <  GameState.JournalManager.Entries.length; i++){
        jnl_list.addChildStruct(
          GameState.JournalManager.Entries[i].toStruct()
        );
      }

      partytable.RootNode.addField(new GFFField(GFFDataType.INT, 'JNL_SortOrder')).setValue(GameState.JournalManager.SortOrder | 0);
      partytable.RootNode.addField(new GFFField(GFFDataType.INT, 'PT_AISTATE')).setValue(GameState.PartyManager.AIState | 0);
      let availNPCSList = partytable.RootNode.addField(new GFFField(GFFDataType.LIST, 'PT_AVAIL_NPCS'));

      let maxPartyMembers = (GameState.GameKey == GameEngineType.KOTOR) ? 9 : 12;
      for(let i = 0; i < maxPartyMembers; i++){
        let pm = GameState.PartyManager.NPCS[i];
        let availStruct = new GFFStruct();
        availStruct.addField( new GFFField(GFFDataType.BYTE, 'PT_NPC_AVAIL') ).setValue(pm.available ? 1 : 0);
        availStruct.addField( new GFFField(GFFDataType.BYTE, 'PT_NPC_SELECT') ).setValue(pm.canSelect ? 1 : 0);
        availNPCSList.addChildStruct(availStruct);
      }

      // SaveTableInfo WriteFieldBYTE PT_CHEAT_USED
      partytable.RootNode.addField(new GFFField(GFFDataType.BYTE, 'PT_CHEAT_USED')).setValue(GameState.PartyManager.CheatUsed ? 1 : 0);
      // While the player character is switched to an NPC the game stores that
      // NPC here, and the real player in pc.utc. A companion who only leads the
      // party is not a switch: PT_IS_LEADER holds that.
      const switchedNPC = GameState.PartyManager.SwitchedPlayerNPC;
      partytable.RootNode.addField(new GFFField(GFFDataType.INT, 'PT_CONTROLLED_NPC')).setValue(
        switchedNPC >= 0 ? switchedNPC : -1
      );

      // SaveTableInfo — one PT_COST_MULT_VALUE per baseitems row (default 1.0)
      const costMultList = partytable.RootNode.addField(new GFFField(GFFDataType.LIST, 'PT_COST_MULT_LIST'));
      const baseItems = GameState.SWRuleSet?.baseItems || [];
      for(let i = 0; i < baseItems.length; i++){
        const costStruct = new GFFStruct(0);
        const mult = Number(baseItems[i]?.costMultiplier);
        costStruct.addField(new GFFField(GFFDataType.FLOAT, 'PT_COST_MULT_VALUE')).setValue(
          Number.isFinite(mult) ? mult : 1
        );
        if(i === baseItems.length - 1 && GameState.GameKey == GameEngineType.TSL){
          costStruct.addField(new GFFField(GFFDataType.INT, 'PT_DISABLEMAP')).setValue(GameState.PartyManager.DisableMap ? 1 : 0);
          costStruct.addField(new GFFField(GFFDataType.INT, 'PT_DISABLEREGEN')).setValue(GameState.PartyManager.DisableHealthRegen ? 1 : 0);
          GameState.StatusSummaryManager?.state.save(costStruct);
        }
        costMultList.addChildStruct(costStruct);
      }
      const dlg_list = partytable.RootNode.addField(new GFFField(GFFDataType.LIST, 'PT_DLG_MSG_LIST'));

      for(let i = 0; i <  GameState.DialogMessageManager.Entries.length; i++){
        dlg_list.addChildStruct(
          GameState.DialogMessageManager.Entries[i].toStruct()
        );
      }

      const fb_list = partytable.RootNode.addField(new GFFField(GFFDataType.LIST, 'PT_FB_MSG_LIST'));

      for(let i = 0; i <  GameState.FeedbackMessageManager.Entries.length; i++){
        fb_list.addChildStruct(
          GameState.FeedbackMessageManager.Entries[i].toStruct()
        );
      }

      if(GameState.GameKey == GameEngineType.TSL){
        const com_list = partytable.RootNode.addField(new GFFField(GFFDataType.LIST, 'PT_COM_MSG_LIST'));
        for(let i = 0; i < GameState.PartyManager.CombatMessages.length; i++){
          const cm = GameState.PartyManager.CombatMessages[i];
          const comStruct = new GFFStruct(0);
          comStruct.addField(new GFFField(GFFDataType.CEXOSTRING, 'PT_COM_MSG_MSG')).setValue(cm.msg || '');
          comStruct.addField(new GFFField(GFFDataType.DWORD, 'PT_COM_MSG_TYPE')).setValue(cm.type | 0);
          comStruct.addField(new GFFField(GFFDataType.BYTE, 'PT_COM_MSG_COOR')).setValue(cm.color | 0);
          com_list.addChildStruct(comStruct);
        }
      }

      partytable.RootNode.addField(new GFFField(GFFDataType.INT, 'PT_FOLLOWSTATE')).setValue(GameState.PartyManager.FollowState | 0);
      partytable.RootNode.addField(new GFFField(GFFDataType.DWORD, 'PT_GOLD')).setValue(GameState.PartyManager.Gold);
      partytable.RootNode.addField(new GFFField(GFFDataType.INT, 'PT_LAST_GUI_PNL')).setValue(GameState.PartyManager.LastGuiPanel | 0);
      let ptMembersList = partytable.RootNode.addField(new GFFField(GFFDataType.LIST, 'PT_MEMBERS'));

      const members: CurrentMember[] = PartyManager.party.length
        // GetNPCObject: unavailable CNPCs are not active party members
        ? PartyManager.#inJoinOrder(PartyManager.party
          .filter((member) => member != PartyManager.Player && PartyManager.IsAvailable(member.npcId)))
          .map((member) => ({ isLeader: PartyManager.getCurrentPlayer() == member, memberID: member.npcId }))
        : PartyManager.#membersWaiting().filter((member) => member.memberID !== PartyManager.SwitchedPlayerNPC);
      for(const member of members){
        const memberStruct = new GFFStruct();
        memberStruct.addField( new GFFField(GFFDataType.BYTE, 'PT_IS_LEADER') ).setValue( member.isLeader ? 1 : 0 );
        memberStruct.addField( new GFFField(GFFDataType.INT, 'PT_MEMBER_ID') ).setValue( member.memberID );
        ptMembersList.addChildStruct( memberStruct );
      }

      partytable.RootNode.addField(new GFFField(GFFDataType.BYTE, 'PT_NUM_MEMBERS')).setValue(members.length);

      // TSL SaveTableInfo — puppets + components/chemicals + influence + swoops
      if(GameState.GameKey == GameEngineType.TSL){
        partytable.RootNode.addField(new GFFField(GFFDataType.CEXOSTRING, 'PT_PCNAME')).setValue(PartyManager.GetPlayerName());
        // SaveTableInfo — PT_SWOOP1..3 only.
        partytable.RootNode.addField(new GFFField(GFFDataType.DWORD, 'PT_SWOOP1')).setValue(
          (GameState.PartyManager.SwoopUpgrade1 | 0) >>> 0
        );
        partytable.RootNode.addField(new GFFField(GFFDataType.DWORD, 'PT_SWOOP2')).setValue(
          (GameState.PartyManager.SwoopUpgrade2 | 0) >>> 0
        );
        partytable.RootNode.addField(new GFFField(GFFDataType.DWORD, 'PT_SWOOP3')).setValue(
          (GameState.PartyManager.SwoopUpgrade3 | 0) >>> 0
        );

        const puppets = GameState.PartyManager.CurrentPuppets || [];
        partytable.RootNode.addField(new GFFField(GFFDataType.BYTE, 'PT_NUM_PUPPETS')).setValue(puppets.length);
        const puppetsList = partytable.RootNode.addField(new GFFField(GFFDataType.LIST, 'PT_PUPPETS'));
        for(let i = 0; i < puppets.length; i++){
          const pupStruct = new GFFStruct(0);
          pupStruct.addField(new GFFField(GFFDataType.INT, 'PT_PUPPET_ID')).setValue(puppets[i].puppetID | 0);
          puppetsList.addChildStruct(pupStruct);
        }

        const availPups = partytable.RootNode.addField(new GFFField(GFFDataType.LIST, 'PT_AVAIL_PUPS'));
        for(let i = 0; i < PartyManager.MaxPuppetCount; i++){
          const pm = GameState.PartyManager.Puppets[i] || { available: false, select: true };
          const availStruct = new GFFStruct(0);
          availStruct.addField(new GFFField(GFFDataType.BYTE, 'PT_PUP_AVAIL')).setValue(pm.available ? 1 : 0);
          availStruct.addField(new GFFField(GFFDataType.BYTE, 'PT_PUP_SELECT')).setValue(pm.select ? 1 : 0);
          availPups.addChildStruct(availStruct);
        }

        partytable.RootNode.addField(new GFFField(GFFDataType.DWORD, 'PT_ITEM_COMPONENT')).setValue(
          GameState.PartyManager.ComponentCount | 0
        );
        partytable.RootNode.addField(new GFFField(GFFDataType.DWORD, 'PT_ITEM_CHEMICAL')).setValue(
          GameState.PartyManager.ChemicalCount | 0
        );

        // SaveTableInfo — 12 influence entries
        const influenceList = partytable.RootNode.addField(new GFFField(GFFDataType.LIST, 'PT_INFLUENCE'));
        for(let i = 0; i < 12; i++){
          const inflStruct = new GFFStruct(0);
          const infl = GameState.PartyManager.InfluenceMap.has(i)
            ? GameState.PartyManager.InfluenceMap.get(i)
            : -1;
          inflStruct.addField(new GFFField(GFFDataType.INT, 'PT_NPC_INFLUENCE')).setValue(infl | 0);
          influenceList.addChildStruct(inflStruct);
        }
      }

      /**
       * Pazaak Cards
       * PT_PAZAAKCARDS — struct index = card enum.
       * One INT per card (K1 18, TSL 23), then the cheats-used flag as a BYTE.
       */
      const pazaakCardsList = partytable.RootNode.addField(new GFFField(GFFDataType.LIST, 'PT_PAZAAKCARDS'));
      const pazaakCardCount = PartyManager.#pazaakCardCount();
      for(let i = 0; i < pazaakCardCount; i++){
        let cardStruct = new GFFStruct(0);
        const card = GameState.PazaakManager.Cards.get(i);
        cardStruct.addField(new GFFField(GFFDataType.INT, 'PT_PAZAAKCOUNT')).setValue(card?.count ?? 0);
        pazaakCardsList.addChildStruct(cardStruct);
      }
      const cheatStruct = new GFFStruct(0);
      cheatStruct.addField(new GFFField(GFFDataType.BYTE, 'PT_PAZAAKCOUNT')).setValue(GameState.PartyManager.CheatUsed ? 1 : 0);
      pazaakCardsList.addChildStruct(cheatStruct);

      /**
       * Pazaak Side Deck
       */
      const pazaakSideDeckList = partytable.RootNode.addField(new GFFField(GFFDataType.LIST, 'PT_PAZSIDELIST'));
      for(let i = 0; i < PazaakSideDeckSlots.MAX_SLOTS; i++){
        let sideDeckStruct = new GFFStruct(0);
        const sideDeckCard = GameState.PazaakManager.PlayerSideDeck.get(i);
        sideDeckStruct.addField(new GFFField(GFFDataType.INT, 'PT_PAZSIDECARD'))
          .setValue(sideDeckCard);
        if(i === PazaakSideDeckSlots.MAX_SLOTS - 1 && GameState.GameKey == GameEngineType.TSL){
          sideDeckStruct.addField(new GFFField(GFFDataType.INT, 'FORFEITVIOL')).setValue(GameState.PartyManager.LastForfeitViolation | 0);
          sideDeckStruct.addField(new GFFField(GFFDataType.INT, 'FORFEITCONDS')).setValue(GameState.PartyManager.ForfeitConditions | 0);
        }
        pazaakSideDeckList.addChildStruct(sideDeckStruct);
      }

      const playedSeconds = PartyManager.GetPlayedSeconds();
      PartyManager.SetPlayedSeconds(playedSeconds);
      partytable.RootNode.addField(new GFFField(GFFDataType.DWORD, 'PT_PLAYEDSECONDS')).setValue(playedSeconds);
      partytable.RootNode.addField(new GFFField(GFFDataType.BYTE, 'PT_SOLOMODE')).setValue(GameState.SOLOMODE ? 1 : 0);

      const tutorial2DA = GameState.TwoDAManager.datatables.get('tutorial');
      // : K1 writes 6 bytes; TSL writes 0x21 (33) bytes from GUI tutorial bitarray
      const odysseyTutorialBytes = GameState.GameKey == GameEngineType.TSL ? 0x21 : 6;
      let byteCount = odysseyTutorialBytes;
      if(tutorial2DA){
        byteCount = Math.max(odysseyTutorialBytes, Math.ceil(tutorial2DA.RowCount / 8));
      }
      let buffer = new Uint8Array(byteCount);
      for(let i = 0; i < byteCount; i++){
        let byte = 0;
        for(let j = 0; j < 8; j++){
          let offset = (8 * i) + j;
          let bit = GameState.TutorialWindowTracker[offset];
          if(bit){
            byte |= 1 << j; // LSB packing (matches LoadTableInfo)
          }
        }
        buffer[i] = byte;
      }
      partytable.RootNode.addField(new GFFField(GFFDataType.VOID, 'PT_TUT_WND_SHOWN')).setData(buffer);

      partytable.RootNode.addField(new GFFField(GFFDataType.INT, 'PT_XP_POOL')).setValue(GameState.PartyManager.XPPool | 0);

      partytable.FileType = 'PT  ';
      partytable.export(path.join(directory, 'PARTYTABLE.res'), () => {
        resolve();
      }, () => {
        reject();
      });
    });
  }

  /**
   * Add gold to the party manager
   * @param amount - The amount of gold to add
   * @param showIcon - false for the console cheat, which gives them unannounced
   * @returns void
   */
  static AddGold(amount: number, showIcon = true){
    if(!amount) return;
    this.Gold = Math.min(MAX_GOLD, this.Gold + amount);
    
    if(this.Gold < 0){
      this.Gold = 0;
    }

    // Another player's credits are no news for this one.
    if(openBag()) return;
    if(showIcon) GameState.UINotificationManager.EnableUINotificationIconType(UIIconTimerType.CREDITS_RECEIVED);
  }

  /**
   * Switch the leader of the party at the index
   * @param index - The index of the party member to switch the leader of
   * @returns void
   */
  static SwitchLeaderAtIndex(index: number = 0){
    index = Math.abs(index);

    if(index >= PartyManager.party.length){
      console.warn(`Index out of range: ${index}/${PartyManager.party.length}`);
      return;
    }

    if(index == 0){
      console.warn(`Party Member at index 0 is already the party leader.`);
      return PartyManager.party[0];
    }

    const pm = PartyManager.party[index];
    if(isMultiplayerGuest() && isRemotelyPlayed(pm)) askToPlay(pm);
    if(PartyManager.#isPlayedElsewhere(pm) || (isMultiplayerHost() && isGuestHero(pm))) return PartyManager.party[0];

    // The party turns like a wheel: whoever led goes to the back. Guests' heroes stay behind it.
    const previous = PartyManager.party[0];
    const wheel = isMultiplayerHost() ? [...storyParty(PartyManager.party)] : PartyManager.party;
    while(wheel[0] !== pm){
      wheel.push(wheel.shift());
    }
    if(wheel !== PartyManager.party){
      PartyManager.party.splice(0, PartyManager.party.length, ...wheel, ...PartyManager.party.filter(isGuestHero));
    }
    rememberFormerLeaderTarget(previous);
    PartyManager.HandOverPerception(previous, pm);
    PartyManager.ProcessEventListener('change', [pm]);
    PartyManager.UpdateLeader();
    // Each member has its own target, which comes back with the lead.
    GameState.CursorManager?.setReticleSelectedObject?.(getFormerLeaderTarget(pm) as GameObject | undefined, { lookAt: false });
    PartyManager.resetFollowPath(pm);
    PartyManager.#OnLeaderChanged();
    return pm;
  }

  /** Someone else is playing this one, or is on their way back to it. */
  static #isPlayedElsewhere(member: Creature): boolean {
    return isRemotelyPlayed(member) || !!guestLeaderOf(member);
  }

  /** Another player answers for where this one goes: it is theirs, or follows theirs. */
  static #hasOtherPlayer(member: Creature): boolean {
    return PartyManager.#isPlayedElsewhere(member) || isGuestHero(member);
  }

  /** The new leader takes orders again, and the others let it get away before they follow. */
  static #OnLeaderChanged(){
    partyFollowPath.leaderChanged();
    GameState.FollowerCamera?.turnBehindNewLeader?.(PartyManager.party[0]);
    GameState.NWScript?.Run?.('k_hen_leadchng', PartyManager.party[0]);
  }

  /**
   * Members other than the leader have a standing order to follow it. It is
   * given when they join and when the party arrives in an area.
   */
  static QueueFollowLeader(creature: Creature | undefined){
    const index = creature ? PartyManager.party.indexOf(creature) : -1;
    if(index < 1) return;
    trailOf(creature).resetMember(trailSlotOf(creature));
    if(creature.actionQueue.some((action) => action.type === ActionType.ActionFollowLeader)) return;
    creature.actionQueue.add(new GameState.ActionFactory.ActionFollowLeader());
  }

  /** A follower that lost its way waits for the trail to pass by again. */
  static WaitForPath(creature: Creature){
    PartyManager.#setFollowState(creature, PartyFollowState.WaitingForPath);
  }

  /** A follower that was pushed off its spot has to find its way back. */
  static FindFollowPath(creature: Creature){
    PartyManager.#setFollowState(creature, PartyFollowState.FindPath);
  }

  static #setFollowState(creature: Creature, state: PartyFollowState){
    const member = trailOf(creature).member(trailSlotOf(creature));
    if(member) member.state = state;
  }

  /** A follower whose orders were cleared starts over once it follows again. */
  static OnActionsCleared(object: GameObject){
    const index = PartyManager.party.indexOf(object as Creature);
    if(index >= 1) trailOf(object as Creature).resetMember(trailSlotOf(object as Creature));
  }

  static #revive(creature: Creature){
    const effect = new GameState.GameEffectFactory.EffectResurrection();
    effect.setDurationType(GameEffectDurationType.INSTANT);
    creature.isRaisable = true;
    creature.addEffect(effect, GameEffectDurationType.INSTANT);
  }

  /**
   * Arriving in an area, other than by loading a save, ends sneaking and solo
   * mode. The solo mode script does not run for it.
   */
  static LeaveStealthAndSolo(){
    PartyManager.LeaveStealth();
    GameState.SOLOMODE = false;
  }

  /** The player and everyone in the party stop sneaking. */
  static LeaveStealth(){
    for(const creature of new Set([PartyManager.Player, ...PartyManager.party])){
      if(!creature) continue;
      creature.setActivity(1, false, 0);
      creature.setStealthMode(false);
    }
  }

  /** Everyone within 30m of the character in control. */
  static IsPartyTogether(): boolean {
    const leader = PartyManager.getCurrentPlayer();
    if(!leader) return false;
    return PartyManager.party.every((member) =>
      !member || PartyManager.#hasOtherPlayer(member) || member.position.distanceToSquared(leader.position) <= PARTY_TOGETHER_RANGE ** 2);
  }

  /** The player and everyone in the party still on their feet. */
  static IsPartyHealthy(): boolean {
    if(!PartyManager.Player) return false;
    return [PartyManager.Player, ...PartyManager.party].every((member) => !member || member.getHP() >= 1);
  }

  /** Anyone in the party fighting. */
  static IsPartyInCombat(): boolean {
    return PartyManager.party.some((member) => !!member?.isHostileCombatEngaged());
  }

  /**
   * Whether the party can leave for another module: KotOR wants it together,
   * TSL doesn't mind the distance but wants nobody down.
   */
  static CanPartyTravel(): boolean {
    return GameState.GameKey == GameEngineType.TSL ? PartyManager.IsPartyHealthy() : PartyManager.IsPartyTogether();
  }

  static async AddNPCById(npcId = 0){
    if(PartyManager.IsNPCInParty(npcId)){
      return;
    }

    const arrayLength = PartyManager.CurrentMembers.push({
      isLeader: false,
      memberID: npcId
    });
    PartyManager.RebuildPortraitOrder();

    await PartyManager.LoadPartyMember(arrayLength - 1);

    const joined = PartyManager.GetPartyMemberByNPCId(npcId);
    if(joined){
      PartyManager.PlaceJoinedMemberNearLeader(joined);
      PartyManager.BringPuppet(joined);
    }
  }

  static #joinPos = new Vector3();
  static #joinOpen = new Vector3();

  /**
   * A companion picked on the party selection screen, or left far behind when
   * a conversation starts, appears beside the leader (on the follow trail, or
   * in formation), facing the leader's way, with no leftover actions or path.
   */
  static PlaceJoinedMemberNearLeader(creature: Creature){
    const leader = PartyManager.party[0];
    if(!leader || leader === creature) return;
    const area = leader.area ?? GameState.module?.area;

    let index = PartyManager.party.indexOf(creature);
    if(index < 1) index = 1;
    if(index > 2) index = 2;

    computeJoinPosition(
      leader.position,
      leader.rotation.z,
      PartyManager.getFormationOffsets()[index],
      index,
      {
        followGoal: (i, out) => partyFollowPath.getFollowGoal(i, out),
        findOpen: (center, out) => {
          if(!findOpenWalkLocation(area, center, PartyManager.#joinOpen, { radius: 5, owner: creature })) return false;
          out.copy(PartyManager.#joinOpen);
          return true;
        },
        lineClear: (from, to) => !area || hasWalkLineClear(area, from, to, {
          owner: creature,
          allowPartyCreatures: true,
        }).ok,
      },
      PartyManager.#joinPos
    );

    creature.position.copy(PartyManager.#joinPos);
    creature.setFacing(leader.rotation.z, true);
    creature.clearAllActions(true);
    creature.setComputedPath?.(undefined);
    PartyManager.QueueFollowLeader(creature);
    creature.getCurrentRoom();
  }

  /**
   * A companion leaving the party loses temporary effects. TSL also stores them
   * as they are now; K1 relies on the save made when the party screen opened.
   */
  static #settleLeavingMember(creature: Creature){
    const npcId = creature.npcId;
    if(!PartyManager.IsAvailable(npcId)) return;
    creature.clearAllEffects();
    if(GameState.GameKey == GameEngineType.TSL){
      PartyManager.#dismissPuppet(creature.assignedPuppetId);
      void PartyManager.SavePartyMember(npcId);
    }
  }

  /** TSL: a companion's puppet leaves the party and the area with them. */
  static #dismissPuppet(pupId = -1){
    const index = PartyManager.CurrentPuppets.findIndex((p) => p.puppetID === pupId);
    if(index < 0) return;
    const puppet = PartyManager.GetLivePuppetObject(pupId);
    if(puppet){
      puppet.clearAllEffects();
      puppet.isPuppet = false;
      GameState.module?.aiScheduler?.setAILevel(puppet, AILevel.NORMAL);
      PartyManager.#storePuppet(pupId);
    }
    PartyManager.CurrentPuppets.splice(index, 1);
    PartyManager.PuppetCount = PartyManager.CurrentPuppets.length;
    PartyManager.Puppets[pupId].gameObject = undefined;
    if(puppet) PartyManager.#fadeAway(puppet);
  }

  /**
   * Scripts stop finding the creature at once; its model fades out and goes.
   * Not a death: someone knocked out leaves no body or loot behind.
   */
  static #fadeAway(creature: Creature){
    creature.setWillDestroy(true);
    creature.setNoFadeOnDestroy(false);
    creature.setFadeOutTime(0);
    creature.setDelayUntilFade(0);
    creature.setDelayUntilDestroy(0);
    creature.serverDestroyed = true;
    GameState.GameObjectManager.RemoveObject(creature);
  }

  /**
   * TSL RemoveNPCFromPartyToBase: store the companion as they are now, take
   * them out of the party if they are in it, and remove their creature from
   * the area. They stay available to pick again.
   * @returns whether a creature was removed
   */
  static SendNPCToBase(npcId = 0): boolean {
    if(npcId < 0 || npcId >= PartyManager.MaxPartyCount) return false;
    const member = PartyManager.GetPartyMemberByNPCId(npcId);
    if(member && !PartyManager.IsAvailable(npcId)) return false;
    if(member){
      PartyManager.RemoveNPCById(npcId, true);
    }else if(PartyManager.CurrentMembers.length){
      const spawned = PartyManager.GetLiveNPCObject(npcId);
      if(spawned) PartyManager.#settleLeavingMember(spawned);
    }
    const creature = member ?? PartyManager.GetLiveNPCObject(npcId);
    const npc = PartyManager.NPCS[npcId];
    if(npc) npc.gameObject = undefined;
    if(!creature) return false;
    PartyManager.#fadeAway(creature);
    return true;
  }

  /** Solo mode ends when the last companion leaves. */
  static #endSoloModeWhenAlone(){
    if(!PartyManager.CurrentMembers.length){
      GameState.SOLOMODE = false;
    }
  }

  /**
   * Remove the NPC by the ID.
   * RemovePartyMember updates the active party list; CurrentMembers (PT_MEMBERS)
   * must stay in sync or GetPartyMemberCount vs IsNPCPartyMember diverge (k_ptar_duelring).
   * @param npcId - The ID of the NPC to remove
   * @param leaveInWorld - Whether to leave the NPC in the world
   * @returns whether a party creature was removed
   */
  static RemoveNPCById(npcId = 0, leaveInWorld = false): boolean {
    const partyMember = PartyManager.GetPartyMemberByNPCId(npcId);
    if(!partyMember){
      // Keep CurrentMembers aligned even if the live creature was already gone
      PartyManager.RemoveCurrentMemberByNPCId(npcId);
      return false;
    }

    // The player is not a companion, not even while playing as one.
    if(partyMember === PartyManager.Player){
      return false;
    }

    // Nobody but the player takes over from a leader who leaves.
    if(partyMember === PartyManager.party[0]) PartyManager.HandLeadToPlayer();
    PartyManager.#settleLeavingMember(partyMember);
    partyMember.isPM = false;
    partyMember.partyFollowInfo = undefined;
    PartyManager.party.splice(PartyManager.party.indexOf(partyMember), 1);
    PartyManager.RemoveCurrentMemberByNPCId(npcId);
    PartyManager.RebuildPortraitOrder();
    PartyManager.#endSoloModeWhenAlone();

    // SetInParty(0) → AI level NORMAL when left in world
    if(leaveInWorld){
      GameState.module?.aiScheduler.setAILevel(partyMember, AILevel.NORMAL);
      if(partyMember.container){
        partyMember.container.removeFromParent();
      }
      GameState.group.creatures.add(partyMember.container);
      GameState.module.area.attachObject(partyMember);
    }else{
      partyMember.destroy();
    }

    return true;
  }

  /**
   * A script sends a companion away; they stay where they stand. Nobody leaves
   * an empty party, or in K1 while a companion is played instead of the player
   * character. An available companion who is out of the party but in the area
   * still loses their effects.
   * @returns whether they were in the party
   */
  static DismissMember(npcId: number): boolean {
    if(!PartyManager.CurrentMembers.length || !PartyManager.IsAvailable(npcId)) return false;
    if(GameState.GameKey != GameEngineType.TSL && PartyManager.SwitchedPlayerNPC !== -1) return false;
    if(!PartyManager.IsNPCInParty(npcId)){
      const present = PartyManager.GetLiveNPCObject(npcId);
      if(present) PartyManager.#settleLeavingMember(present);
    }
    return PartyManager.RemoveNPCById(npcId, true);
  }

  /**
   * Remove a specific party creature (when scripts pass an OBJECT into RemovePartyMember).
   */
  static RemovePartyMemberCreature(creature: Creature, leaveInWorld = false): boolean {
    if(!isCreature(creature)){
      return false;
    }
    if(creature === PartyManager.Player){
      return false;
    }

    const npcId = creature.npcId;
    const pmIndex = PartyManager.party.indexOf(creature);
    if(pmIndex >= 0){
      if(pmIndex === 0) PartyManager.HandLeadToPlayer();
      PartyManager.#settleLeavingMember(creature);
      creature.isPM = false;
      creature.partyFollowInfo = undefined;
      PartyManager.party.splice(PartyManager.party.indexOf(creature), 1);
      PartyManager.RebuildPortraitOrder();

      if(leaveInWorld){
        GameState.module?.aiScheduler.setAILevel(creature, AILevel.NORMAL);
        if(creature.container){
          creature.container.removeFromParent();
        }
        GameState.group.creatures.add(creature.container);
        GameState.module.area.attachObject(creature);
      }else{
        creature.destroy();
      }
    }

    if(typeof npcId === 'number' && npcId >= 0){
      PartyManager.RemoveCurrentMemberByNPCId(npcId);
      PartyManager.#endSoloModeWhenAlone();
      if(pmIndex < 0){
        // npcId known but reference wasn't in party — still try id-based party remove
        return PartyManager.RemoveNPCById(npcId, leaveInWorld);
      }
      return true;
    }

    return pmIndex >= 0;
  }

  static GetPartyMemberByNPCId(npcId = 0){
    for(let i = 0; i < PartyManager.party.length; i++){
      const pm = PartyManager.party[i];
      if(pm.npcId == npcId){
        return pm;
      }
    }
    return null;
  }

  static RemovePartyMemberByNPCId(npcId = 0){
    const pm = PartyManager.GetPartyMemberByNPCId(npcId);
    if(!pm){
      return;
    }
    PartyManager.party.splice(PartyManager.party.indexOf(pm), 1);
  }

  static GetCurrentMemberByNPCId(npcId = 0){
    for(let i = 0; i < PartyManager.CurrentMembers.length; i++){
      const mem = PartyManager.CurrentMembers[i];
      if(mem.memberID == npcId){
        return mem;
      }
    }
    return null;
  }

  static RemoveCurrentMemberByNPCId(npcId = 0){
    const mem = PartyManager.GetCurrentMemberByNPCId(npcId);
    if(!mem){
      return;
    }
    const cmIndex = PartyManager.CurrentMembers.indexOf(mem);
    if(cmIndex == -1){
      return;
    }
    PartyManager.CurrentMembers.splice(cmIndex, 1);
  }

  /**
   * Get the portrait by the index
   * @param nID - The index of the portrait to get
   * @returns string
   */
  static GetPortraitByIndex(nID = 0){

    let portraitId = 0;
    let goodEvil = 50;
    if(PartyManager.NPCS[nID].template instanceof GFFObject){
      const pm = PartyManager.NPCS[nID].template;
      if(pm.RootNode.hasField('PortraitId')){
        portraitId = pm.RootNode.getFieldByLabel('PortraitId').getValue();
        goodEvil = pm.RootNode.getFieldByLabel('GoodEvil').getValue();
      }
    }

    const portrait = GameState.SWRuleSet.portraits[portraitId];
    if(!portrait){
      return;
    }

    return portrait.getPortraitGoodEvil(goodEvil);
  }

  /**
   * Rebuild the portrait order
   * @returns void
   */
  static RebuildPortraitOrder(){
    PartyManager.PortraitOrder = [];
    const party = storyParty(PartyManager.party);
    for(let i = 0; i < party.length; i++){
      PartyManager.PortraitOrder[i] = party[i].getPortraitResRef().toLowerCase();
    }
  }

  /**
   * Get the portrait by the resref
   * @param resref - The resref of the portrait to get
   * @returns SWPortrait
   */
  static GetPortraitByResRef( resref = '' ): SWPortrait{
    const portrait2DA = GameState.SWRuleSet.portraits;
    if(!portrait2DA || !portrait2DA.length){
      return null;
    }
    for(let i = 0, len = portrait2DA.length; i < len; i++){
      if(portrait2DA[i].baseresref.toLowerCase() != resref.toLowerCase()){
        continue;
      }
      return portrait2DA[i];    
    }
    return null;
  }

  /**
   * Add the portrait to the order
   * @param resref - The resref of the portrait to add
   * @returns void
   */
  static AddPortraitToOrder( resref = '' ){
    if(PartyManager.PortraitOrder.indexOf(resref) == -1 )
      PartyManager.PortraitOrder.push( resref.toLowerCase() );
  }

  /**
   * Set the selectable state of the NPC. Ignored for one who is not available.
   * @param nID - The ID of the NPC to set the selectable state of
   * @param state - The state to set the selectable state to
   * @returns void
   */
  static SetSelectable(nID = 0, state = false){
    if(!PartyManager.IsAvailable(nID)) return;
    PartyManager.NPCS[nID].canSelect = state ? true : false;
  }

  /**
   * Check if the NPC is selectable
   * @param nID - The ID of the NPC to check if it is selectable
   * @returns boolean
   */
  static IsSelectable(nID = 0){
    return PartyManager.NPCS[nID]?.canSelect ? true : false;
  }

  /**
   * GetNPCSelectability: canSelect (0/1), or for an unavailable companion
   * -1 in TSL and 255 in KotOR.
   */
  static GetNPCSelectability(nID = 0): number {
    if(nID < 0 || nID >= PartyManager.MaxPartyCount || !PartyManager.IsAvailable(nID)){
      return GameState.GameKey == GameEngineType.TSL ? -1 : 255;
    }
    return PartyManager.IsSelectable(nID) ? 1 : 0;
  }
  
  /**
   * Check if the NPC is available
   * @param nID - The ID of the NPC to check if it is available
   * @returns boolean
   */
  static IsAvailable(nID = 0){
    return PartyManager.NPCS[nID]?.available ? true : false;
  }

  /**
   * Check if the NPC is in the live party.
   * Must use PartyManager.party (same source as GetPartyMemberCount) — not CurrentMembers
   * alone, or scripts like k_ptar_duelring desync and loop forever.
   * @param npcId - The ID of the NPC to check if it is in the party
   * @returns boolean
   */
  static IsNPCInParty(npcId: number){
    for(let i = 0; i < PartyManager.party.length; i++){
      const pm = PartyManager.party[i];
      if(pm && pm.npcId == npcId){
        return true;
      }
    }
    return false;
  }

  /**
   * Set the PartyMember to unavailable.
   * Whether they may be selected is kept for when they come back.
   * @param npcId - The ID of the NPC to set to unavailable
   * @returns whether the NPC was available
   */
  static RemoveAvailableNPC(npcId = 0): boolean {
    if(!PartyManager.IsAvailable(npcId)) return false;
    PartyManager.NPCS[npcId].available = false;
    return true;
  }

  /**
   * What a companion carries, and their credits, belong to the party from the
   * moment they are recruited or join. Equipped items stay on them.
   */
  static TransferInventory(creature: Creature){
    PartyManager.Gold += creature.gold | 0;
    creature.gold = 0;
    for(const item of (creature.inventory ?? []).splice(0)){
      GameState.InventoryManager.acquireItem(item);
    }
    PartyManager.#emptyTemplate(creature.template);
  }

  /** The stored companion no longer holds what the party took from them. */
  static #emptyTemplate(template: GFFObject | undefined){
    const root = template?.RootNode;
    if(root?.hasField('Gold')) root.getFieldByLabel('Gold').setValue(0);
    if(root?.hasField('ItemList')) root.getFieldByLabel('ItemList').setChildStructs([]);
  }

  /** The same for a recruit who only exists as a template so far. */
  static #recruitTemplate(template: GFFObject){
    const root = template.RootNode;
    if(root.hasField('Gold')) PartyManager.Gold += Number(root.getFieldByLabel('Gold').getValue()) | 0;
    if(root.hasField('ItemList')){
      for(const struct of root.getFieldByLabel('ItemList').getChildStructs()){
        GameState.InventoryManager.acquireItem(GFFObject.FromStruct(struct));
      }
    }
    PartyManager.#emptyTemplate(template);
    PartyManager.#templateJoinsPlayer(template, WALK_RATE_PLAYER);
  }

  /** A stored companion or puppet is on the player's side. */
  static #templateJoinsPlayer(template: GFFObject, walkRate: number){
    const root = template.RootNode;
    const set = (label: string, type: GFFDataType, value: number) => {
      const field = root.hasField(label) ? root.getFieldByLabel(label) : root.addField(new GFFField(type, label));
      field.setValue(value);
    };
    set('FactionID', GFFDataType.WORD, PartyManager.Player?.faction?.id ?? 0);
    set('MovementRate', GFFDataType.BYTE, walkRate);
  }

  static #joinPlayerFaction(creature: Creature){
    const faction = PartyManager.Player?.faction;
    if(!faction || creature.faction === faction) return;
    creature.faction?.removeMember(creature);
    creature.faction = faction;
    creature.factionId = faction.id;
    faction.addMember(creature);
  }

  /** Whether the slot exists and still has room for a recruit. */
  static #canRecruit(npcId: number): boolean {
    return npcId >= 0 && npcId < PartyManager.MaxPartyCount && !PartyManager.NPCS[npcId]?.available;
  }

  /**
   * Add a creature template to the list of available PartyMembers. A script
   * naming a companion who is already available changes nothing.
   * @param npcId - The ID of the NPC to add to the list of available PartyMembers
   * @param template - The template to add to the list of available PartyMembers
   * @returns boolean
   */
  static AddAvailableNPCByTemplate(npcId = 0, template: string|GFFObject = ''): boolean {
    if(typeof template === 'string'){
      if(!PartyManager.#canRecruit(npcId)) return false;
      //Load template and merge fields
      const buffer = ResourceLoader.loadCachedResource(ResourceTypes['utc'], template);
      if(buffer){
        PartyManager.NPCS[npcId].available = true;
        PartyManager.NPCS[npcId].template = new GFFObject(buffer);
        PartyManager.#recruitTemplate(PartyManager.NPCS[npcId].template);
        PartyManager.ApplyAvailableCatchUp(npcId, PartyManager.NPCS[npcId].template);
        return true;
      }else{
        console.error('Failed to load character template');
      }
    }else if(template instanceof GFFObject){
      //We already have the template (From SAVEGAME)
      PartyManager.NPCS[npcId].available = true;
      PartyManager.NPCS[npcId].template = template;
      return true;
    }else{
      console.error('Failed to load character template');
    }
    return false;
  }

  static AddAvailableNPCByObject(npcId = 0, object: Creature): boolean {
    if(!isCreature(object) || !PartyManager.#canRecruit(npcId)){
      return false;
    }
    PartyManager.NPCS[npcId].available = true;
    PartyManager.TransferInventory(object);
    PartyManager.#joinPlayerFaction(object);
    object.walkRate = WALK_RATE_PLAYER;
    object.handleAlignmentInfluence();
    PartyManager.NPCS[npcId].template = object.save();
    PartyManager.ApplyAvailableCatchUp(npcId, PartyManager.NPCS[npcId].template, object);
    return true;
  }

  /**
   * TSL AddAvailablePUPByTemplate (AddPUP by resref).
   * Marks slot available and stores UTC; does not spawn.
   */
  static AddAvailablePUPByTemplate(pupId = 0, template: string = ''): boolean {
    if(GameState.GameKey != GameEngineType.TSL) return false;
    if(pupId < 0 || pupId >= PartyManager.MaxPuppetCount) return false;
    if(PartyManager.Puppets[pupId]?.available) return false;
    const resref = (template || '').trim();
    if(!resref) return false;
    const buffer = ResourceLoader.loadCachedResource(ResourceTypes['utc'], resref);
    if(!buffer){
      console.error('Failed to load puppet template', resref);
      return false;
    }
    const pup = PartyManager.Puppets[pupId] || { available: false, select: true };
    pup.available = true;
    pup.select = true;
    pup.template = new GFFObject(buffer);
    PartyManager.#templateJoinsPlayer(pup.template, WALK_RATE_VERY_FAST);
    PartyManager.Puppets[pupId] = pup;
    void PartyManager.ExportPuppetTemplate(pupId, pup.template);
    return true;
  }

  /**
   * TSL AddAvailablePUPByObject (AddPUP).
   * Saves creature to AVAILPUP{n}.utc; does not spawn.
   */
  static AddAvailablePUPByObject(pupId = 0, object: Creature): boolean {
    if(GameState.GameKey != GameEngineType.TSL) return false;
    if(pupId < 0 || pupId >= PartyManager.MaxPuppetCount) return false;
    if(PartyManager.Puppets[pupId]?.available) return false;
    if(!isCreature(object)) return false;
    const pup = PartyManager.Puppets[pupId] || { available: false, select: true };
    pup.available = true;
    pup.select = true;
    PartyManager.#joinPlayerFaction(object);
    object.walkRate = WALK_RATE_VERY_FAST;
    pup.template = object.save();
    PartyManager.Puppets[pupId] = pup;
    void PartyManager.ExportPuppetTemplate(pupId, pup.template);
    return true;
  }

  /**
   * TSL AssignPUP — set owner NPC's assignedPuppetId (creature).
   * Both PUP and NPC must be available; NPC must already exist in-game.
   */
  static AssignPUP(pupId = 0, npcId = 0): boolean {
    if(GameState.GameKey != GameEngineType.TSL) return false;
    if(pupId < 0 || pupId >= PartyManager.MaxPuppetCount) return false;
    if(npcId < 0 || npcId >= PartyManager.MaxPartyCount) return false;
    if(!PartyManager.NPCS[npcId]?.available) return false;
    if(!PartyManager.Puppets[pupId]?.available) return false;
    const owner =
      PartyManager.GetPartyMemberByNPCId(npcId) ||
      PartyManager.NPCS[npcId]?.gameObject;
    if(!isCreature(owner)) return false;
    owner.assignedPuppetId = pupId;
    return true;
  }

  /**
   * TSL SpawnAvailablePUP / SpawnPUP — load from AVAILPUP if needed, place at location.
   * A puppet already in the area is moved there; a dead one comes back.
   * Does not add to the party puppet list (call AddPartyPuppet for that).
   */
  static SpawnAvailablePUP(pupId = 0, location?: EngineLocation): Creature | undefined {
    if(GameState.GameKey != GameEngineType.TSL) return undefined;
    if(pupId < 0 || pupId >= PartyManager.MaxPuppetCount) return undefined;
    const pup = PartyManager.Puppets[pupId];
    if(!pup?.available) return undefined;

    const area = location?.area || GameState.module?.area;
    const live = PartyManager.GetLivePuppetObject(pupId);
    const puppet = live ?? PartyManager.#buildPuppet(pupId, area);
    if(!puppet) return undefined;

    if(puppet.getHP() < 1) PartyManager.#revive(puppet);
    puppet.clearAllActions();
    if(live && area && live.area !== area) area.attachObject(live);
    PartyManager.#placePuppet(puppet, area, location);
    if(!live){
      void PartyManager.#showPuppet(puppet).then(() => puppet.onSpawn());
    }
    return puppet;
  }

  /** A puppet made from its stored template, as its slot's creature. */
  static #buildPuppet(pupId: number, area: Area | undefined): Creature | undefined {
    const pup = PartyManager.Puppets[pupId];
    if(!(pup?.template instanceof GFFObject)) return undefined;
    const puppet = new Creature(PartyManager.TemplateWithoutObjectIds(pup.template));
    area?.attachObject(puppet);
    puppet.load();
    pup.gameObject = puppet;
    return puppet;
  }

  static #placePuppet(puppet: Creature, area: Area | undefined, location: EngineLocation | undefined, radius = 20){
    if(!location) return;
    const spot = PartyManager.#spawnSpot(puppet, area, location, radius);
    if(spot) puppet.setPosition(spot);
    puppet.setFacing(location.getFacing?.() ?? puppet.getFacing(), true);
    puppet.getCurrentRoom();
  }

  static async #showPuppet(puppet: Creature){
    const model = await puppet.loadModel() ?? puppet.model;
    if(model){
      model.userData.gameObject = puppet;
      model.hasCollision = true;
    }
    puppet.box = new Box3().setFromObject(puppet.container);
    GameState.group.creatures.add( puppet.container );
    puppet.getCurrentRoom();
  }

  /** The puppet's creature in the current module, if it has one. */
  static GetLivePuppetObject(pupId: number): Creature | undefined {
    return PartyManager.#liveCreature(PartyManager.Puppets[pupId]?.gameObject);
  }

  /** Keep a puppet as it is now, for the next time it is spawned. */
  static #storePuppet(pupId: number){
    // Leaving for another module, objects can't be looked up by id any more.
    const puppet = PartyManager.Puppets[pupId]?.gameObject;
    if(!puppet || puppet.destroyed || puppet.willDestroy || puppet.serverDestroyed) return;
    if(!GameState.module?.area?.creatures.includes(puppet)) return;
    const saved = puppet.save();
    if(!(saved instanceof GFFObject)) return;
    PartyManager.Puppets[pupId].template = saved;
    void PartyManager.ExportPuppetTemplate(pupId, saved);
  }

  static #storePuppets(){
    if(GameState.GameKey != GameEngineType.TSL) return;
    for(let i = 0; i < PartyManager.MaxPuppetCount; i++){
      if(PartyManager.Puppets[i]?.available) PartyManager.#storePuppet(i);
    }
  }

  /** TSL: a companion who joins the party brings their puppet along (Bao-Dur's remote). */
  static BringPuppet(owner: Creature): Creature | undefined {
    if(GameState.GameKey != GameEngineType.TSL) return undefined;
    const pupId = owner.assignedPuppetId ?? -1;
    if(!PartyManager.Puppets[pupId]?.available) return undefined;
    const puppet = PartyManager.SpawnAvailablePUP(pupId, owner.getLocation());
    if(puppet) PartyManager.AddPartyPuppet(pupId, puppet);
    return puppet;
  }

  /**
   * TSL: the party's puppets come into the area with it. They arrive beside
   * their owner, or where they were when a save is loaded.
   */
  static async LoadPuppets(area: Area, isLoadingSave = false){
    if(GameState.GameKey != GameEngineType.TSL) return;
    // Older saves of ours have the owner in the party without the puppet.
    for(const member of PartyManager.party){
      const pupId = member?.assignedPuppetId ?? -1;
      if(PartyManager.Puppets[pupId]?.available && !PartyManager.CurrentPuppets.some((p) => p.puppetID === pupId)){
        PartyManager.AddPartyPuppet(pupId);
      }
    }
    for(const { puppetID } of PartyManager.CurrentPuppets.slice()){
      if(!PartyManager.Puppets[puppetID]?.available || PartyManager.GetLivePuppetObject(puppetID)) continue;
      try{
        const puppet = PartyManager.#buildPuppet(puppetID, area);
        if(!puppet) continue;
        puppet.isPuppet = true;
        GameState.module?.aiScheduler?.setAILevel(puppet, AILevel.VERY_HIGH);
        if(!isLoadingSave){
          if(puppet.getHP() < 1) PartyManager.#revive(puppet);
          puppet.clearAllActions();
          PartyManager.#placePuppet(puppet, area, PartyManager.GetPUPOwner(puppet)?.getLocation(), 10);
        }
        await PartyManager.#showPuppet(puppet);
      }catch(e){
        console.error(e);
      }
    }
  }

  /**
   * TSL GetPUPID — puppet slot index for a spawned puppet object, or -1.
   */
  static GetPUPID(object: Creature): number {
    if(!isCreature(object)) return -1;
    for(let i = 0; i < PartyManager.MaxPuppetCount; i++){
      if(PartyManager.Puppets[i]?.gameObject === object) return i;
    }
    return -1;
  }

  /**
   * TSL GetPUPOwner — party member / player whose assignedPuppetId matches.
   */
  static GetPUPOwner(object: Creature): Creature | undefined {
    if(GameState.GameKey != GameEngineType.TSL) return undefined;
    const pupId = PartyManager.GetPUPID(object);
    if(pupId < 0) return undefined;
    for(let i = 0; i < PartyManager.party.length; i++){
      const member = PartyManager.party[i];
      if(member?.assignedPuppetId === pupId) return member;
    }
    const player = PartyManager.Player;
    if(isCreature(player) && player.assignedPuppetId === pupId){
      return player;
    }
    return undefined;
  }

  /**
   * TSL SaveMemberByObject / SaveNPCByObject — write creature to AVAILNPC{n}.utc.
   */
  static SaveNPCByObject(npcId = 0, object: Creature): void {
    if(npcId < 0 || npcId >= PartyManager.MaxPartyCount) return;
    if(!isCreature(object)) return;
    object.clearAllActions();
    const npc = PartyManager.NPCS[npcId] || {
      available: false,
      canSelect: false,
      spawned: false,
    };
    npc.template = object.save();
    npc.gameObject = object;
    PartyManager.NPCS[npcId] = npc;
    void PartyManager.ExportPartyMemberTemplate(npcId, npc.template);
  }

  /**
   * TSL RebuildPartyTable @ RebuildPartyTable
   * rebind NPC/PUP object caches by companion tag when the NPC/PUP is available.
   */
  static RebuildPartyTable(): void {
    if(GameState.GameKey != GameEngineType.TSL) return;
    const tags = PartyManager.TSL_NPC_TAGS;
    for(let i = 0; i < tags.length; i++){
      if(!PartyManager.NPCS[i]?.available) continue;
      const obj = GameState.GameObjectManager.GetObjectByTag(tags[i], 0);
      if(isCreature(obj)){
        PartyManager.NPCS[i].gameObject = obj as Creature;
        (obj as Creature).npcId = i;
      }
    }
    if(PartyManager.Puppets[0]?.available){
      const remote = GameState.GameObjectManager.GetObjectByTag('remote', 0);
      if(isCreature(remote)){
        PartyManager.Puppets[0].gameObject = remote as Creature;
      }
    }
  }

  /**
   * TSL SavePuppetByObject — write creature to GAMEINPROGRESS:AVAILPUP{n}.utc.
   */
  static SavePUPByObject(pupId = 0, object: Creature): void {
    if(GameState.GameKey != GameEngineType.TSL) return;
    if(pupId < 0 || pupId >= PartyManager.MaxPuppetCount) return;
    if(!isCreature(object)) return;
    object.clearAllActions();
    const pup = PartyManager.Puppets[pupId] || { available: false, select: true };
    pup.template = object.save();
    pup.gameObject = object;
    PartyManager.Puppets[pupId] = pup;
    void PartyManager.ExportPuppetTemplate(pupId, pup.template);
  }

  /**
   * TSL AddPartyPuppet / AddPuppet — add available puppet to active party list + SetIsPuppet.
   * False when it was along already.
   */
  static AddPartyPuppet(pupId = 0, object?: Creature): boolean {
    if(GameState.GameKey != GameEngineType.TSL) return false;
    if(pupId < 0 || pupId >= PartyManager.MaxPuppetCount) return false;
    const pup = PartyManager.Puppets[pupId];
    if(!pup?.available) return false;
    if(PartyManager.CurrentPuppets.some((p) => p.puppetID === pupId)){
      // Already along: a creature spawned anew takes the old one's place.
      if(isCreature(object) && pup.gameObject === object){
        object.isPuppet = true;
        GameState.module?.aiScheduler?.setAILevel(object, AILevel.VERY_HIGH);
      }
      return false;
    }
    if(PartyManager.CurrentPuppets.length >= PartyManager.MaxNPCCount) return false;
    // : reject if another slot already caches this object id
    if(object && isCreature(object)){
      for(let i = 0; i < PartyManager.MaxPuppetCount; i++){
        if(i !== pupId && PartyManager.Puppets[i]?.gameObject === object) return false;
      }
      pup.gameObject = object;
      object.isPuppet = true;
    }else if(pup.gameObject){
      pup.gameObject.isPuppet = true;
    }
    if(pup.gameObject){
      GameState.module?.aiScheduler?.setAILevel(pup.gameObject, AILevel.VERY_HIGH);
    }
    PartyManager.CurrentPuppets.push({ puppetID: pupId });
    PartyManager.PuppetCount = PartyManager.CurrentPuppets.length;
    return true;
  }

  /**
   * TSL GetIsPuppet — reads creature isPuppet (SetIsPuppet), not mere spawn cache.
   */
  static GetIsPartyPuppet(object: Creature): boolean {
    if(!isCreature(object)) return false;
    return !!object.isPuppet;
  }

  /** Puts a member in the party. Guests' heroes stay behind everyone the story counts on. */
  static #seatMember(creature: Creature, index = storyParty(PartyManager.party).length): void {
    const heroes = PartyManager.party.filter(isGuestHero);
    if(!heroes.length){
      PartyManager.party[index] = creature;
      return;
    }
    const story = storyParty(PartyManager.party);
    story[index] = creature;
    PartyManager.party.splice(0, PartyManager.party.length, ...story, ...heroes);
  }

  /**
   * A script asks a creature to join as the companion in `slot`. Refused when
   * two companions are along already, when the companion has not been met or
   * is in the party, and when the creature is somebody else's companion. K1
   * also refuses while the player character is switched to a companion.
   */
  static JoinParty(slot: number, creature: Creature): boolean {
    const isTSL = GameState.GameKey == GameEngineType.TSL;
    if(!isTSL && PartyManager.SwitchedPlayerNPC !== -1) return false;
    const along = PartyManager.CurrentMembers.length;
    if(along >= 2 || !PartyManager.IsAvailable(slot) || PartyManager.GetCurrentMemberByNPCId(slot)) return false;
    for(let i = 0; i < PartyManager.MaxPartyCount; i++){
      if(i !== slot && PartyManager.NPCS[i]?.gameObject === creature) return false;
    }

    PartyManager.AddCreatureToParty(slot, creature);
    // The first to join a sneaking player waits behind.
    if(!along && PartyManager.Player?.stealthMode){
      GameState.SOLOMODE = true;
    }
    return true;
  }

  /**
   * Add a world creature to the list of Party Members and remove it from the creatures array
   * @param slot - The slot to add the creature to
   * @param creature - The creature to add to the list of Party Members
   * @returns void
   */
  static AddCreatureToParty(slot = 1, creature: Creature){
    if(!isCreature(creature)){
      return;
    }

    creature = creature as Creature;
    creature.isPM = true;
    creature.npcId = slot;
    creature.clearAllActions();
    PartyManager.NPCS[slot].available = true;
    //PartyManager.NPCS[nID].canSelect = true;
    PartyManager.NPCS[slot].template = creature.template;
    PartyManager.NPCS[slot].gameObject = creature;
    //Add the creature to the party array
    if(PartyManager.party.indexOf(creature) == -1){
      PartyManager.#seatMember(creature);
    }
    PartyManager.QueueFollowLeader(creature);
    // Keep PT_MEMBERS / CurrentMembers in sync with live party
    if(!PartyManager.GetCurrentMemberByNPCId(slot)){
      PartyManager.CurrentMembers.push({
        isLeader: false,
        memberID: slot,
      });
    }
    PartyManager.TransferInventory(creature);
    void replaceUnwearableArmor(creature);
    // SetInParty → AI level VERY_HIGH
    GameState.module?.aiScheduler.setAILevel(creature, AILevel.VERY_HIGH);
    //Check to see if the creature needs to be removed from the creatures array
    let cIdx = GameState.module.area.creatures.indexOf(creature);
    if(cIdx > -1){
      GameState.module.area.creatures.splice(cIdx, 1);
    }
    PartyManager.BringPuppet(creature);
  }

  /**
   * Keep the character being switched away from as it is right now. Leaving
   * the real player stores it as the player template (switching back rebuilds
   * it from that, so anything taken off it meanwhile stays off, e.g. the
   * Leviathan capture). Leaving an NPC stores it in its NPC slot.
   */
  static SaveSwitchedOutCharacter(current: Creature | undefined, controlledNPC: number){
    if(!current || typeof (current as any).save !== 'function'){ return; }
    const saved = current.save();
    if(!(saved instanceof GFFObject)){ return; }
    if(controlledNPC < 0){
      PartyManager.ActualPlayerTemplate = saved;
      CurrentGame.WriteFile?.('pc.utc', saved.getExportBuffer());
      return;
    }
    const npc = PartyManager.NPCS[controlledNPC];
    if(!npc){ return; }
    npc.template = saved;
    void PartyManager.ExportPartyMemberTemplate(controlledNPC, saved);
  }

  /**
   * Switch the player character. A companion already in the area takes over
   * where they stand, as they are; anyone else appears in the old character's
   * place. The rest of the party leaves.
   * @param npcId - The NPC to play, or -1 for the player's own character
   * @returns Creature, or undefined when that companion is not available
   */
  static SwitchPlayerCharacter(npcId = 0){
    const previousNPC = PartyManager.SwitchedPlayerNPC >= 0 ? PartyManager.SwitchedPlayerNPC : -1;
    const targetNPC = npcId >= 0 ? npcId : -1;
    // Already playing that character: both games leave everything as it is.
    if(targetNPC === previousNPC && PartyManager.Player){
      return PartyManager.Player;
    }
    if(npcId !== -1 && !PartyManager.IsAvailable(npcId)){
      return undefined;
    }
    PartyManager.SaveSwitchedOutCharacter(PartyManager.Player, previousNPC);

    const present = npcId === -1 ? undefined : PartyManager.GetLiveNPCObject(npcId);
    if(present){
      return PartyManager.#playPresentCompanion(present, npcId);
    }

    let partyMember: Creature;
    if(npcId == -1){
      partyMember = new PlayerCharacter(PartyManager.ActualPlayerTemplate);
      PartyManager.PlayerTemplate = PartyManager.ActualPlayerTemplate;
    }else{
      partyMember = new Creature(PartyManager.NPCS[npcId].template);
    }
     
    const oldPC = PartyManager.Player;
    PartyManager.Player = partyMember;
    PartyManager.SwitchedPlayerNPC = targetNPC;

    try{
      const spawn = oldPC.position.clone();
      const quaternion = oldPC.quaternion.clone();

      partyMember.isPM = true;
      partyMember.isPC = 1;
      partyMember.npcId = npcId;
      partyMember.load();
      partyMember.clearAllActions();
      partyMember.position.copy(spawn);
      partyMember.quaternion.copy(quaternion);
      // Takes the old character's place in its area, so it finds its room
      // (and the rooms around it stay visible) as it moves.
      const area = oldPC?.area ?? GameState.module?.area;
      if(area){
        area.assignArea(partyMember);
      }
      partyMember.loadScripts();
      // Both games make the new character the player at once, so the rest of
      // the calling script (GetFirstPC, jumps, item hand-offs) already acts on
      // it. The model finishes loading afterwards and keeps wherever the
      // character has been moved to by then.
      PartyManager.#dismissOthers(partyMember, oldPC);
      GameState.group.party.add( partyMember.container );
      if(oldPC && oldPC !== partyMember){
        oldPC.destroy();
      }
      partyMember.loadModel().then( (model: GpuOdysseyModel) => {
        // The same script may already have changed the new character's gear,
        // starting a newer model load; this one then resolves empty.
        const current = model ?? partyMember.model;
        if(current){
          current.userData.gameObject = partyMember;
          current.hasCollision = true;
        }
        partyMember.onSpawn();
        PartyManager.resetFollowPath(partyMember);
      });
      return partyMember;
    }catch(e){
      console.error(e);
      return undefined;
    }
  }

  /** A companion standing in the area becomes the player without moving. */
  static #playPresentCompanion(companion: Creature, npcId: number): Creature {
    const oldPC = PartyManager.Player;
    PartyManager.Player = companion;
    PartyManager.SwitchedPlayerNPC = npcId;
    companion.isPM = true;
    companion.isPC = 1;
    companion.npcId = npcId;
    PartyManager.#dismissOthers(companion, oldPC);

    const creatures = companion.area?.creatures;
    const index = creatures ? creatures.indexOf(companion) : -1;
    if(index >= 0) creatures.splice(index, 1);
    companion.container?.removeFromParent();
    GameState.group.party.add(companion.container);
    GameState.module?.aiScheduler?.setAILevel(companion, AILevel.VERY_HIGH);

    if(oldPC && oldPC !== companion) oldPC.destroy();
    PartyManager.resetFollowPath(companion);
    return companion;
  }

  /** Playing someone else leaves them alone in the party. */
  static #dismissOthers(player: Creature, oldPC: Creature | undefined){
    PartyManager.party = PartyManager.party.filter((pm) => pm !== oldPC && pm !== player);
    PartyManager.party.unshift(player);
    for(const pm of storyParty(PartyManager.party).slice(1)){
      PartyManager.RemovePartyMemberCreature(pm);
    }
    // The companion played until now was listed too, once the game had been saved or an area left.
    PartyManager.CurrentMembers = [];
    PartyManager.RebuildPortraitOrder();
  }

  /**
   * The companions along while nobody of the party stands in the area, as in a
   * swoop race or a turret fight. They are there again in the next one.
   */
  static #membersWaiting(): CurrentMember[] {
    return PartyManager.CurrentMembers.filter((member) => PartyManager.IsAvailable(member.memberID));
  }

  /** Members stay in the order they joined, whoever leads now. */
  static #inJoinOrder(members: Creature[]): Creature[] {
    const joined = PartyManager.CurrentMembers.map((member) => member.memberID);
    const order = (member: Creature) => {
      const index = joined.indexOf(member.npcId);
      return index < 0 ? joined.length : index;
    };
    return [...members].sort((a, b) => order(a) - order(b));
  }

  /**
   * Save the templates of the companions in the area, in the party or not.
   * GetNPCObject requires availability — unavailable CNPCs (e.g. prologue
   * 3CFD after RemoveAvailableNPC(NPC_MIRA)) must not remain in PT_MEMBERS
   * CurrentMembers or they will respawn on the next module load.
   * @returns void
   */
  static Save(){
    if(!PartyManager.party.length){
      PartyManager.CurrentMembers = PartyManager.#membersWaiting();
      void PartyManager.SaveSpawnedMembers().catch((e) => console.error(e));
      return;
    }
    const npcs = PartyManager.party.filter(
      (pm) => pm.npcId >= 0 && PartyManager.IsAvailable(pm.npcId)
    );
    PartyManager.CurrentMembers = PartyManager.#inJoinOrder(npcs).map((pm) => ({
      isLeader: pm === PartyManager.party[0],
      memberID: pm.npcId
    }));
    void PartyManager.SaveSpawnedMembers().catch((e) => console.error(e));
  }

  /**
   * After a save's pc.utc is read: a save made while the player character was
   * switched to an NPC keeps the real player in pc.utc and that NPC in
   * PT_CONTROLLED_NPC. Older saves only hold the NPC as the saved player, so
   * fall back to matching its tag against the NPC templates. Without this the
   * switch is forgotten, the next save leaves out pc.utc, and switching back
   * (TSL's prologue ending) rebuilds the NPC instead of the player.
   */
  static ResolveSwitchedPlayerFromSave(hasPC: boolean){
    const saved = PartyManager.ControlledNPC;
    PartyManager.SwitchedPlayerNPC = -1;
    PartyManager.ControlledNPC = -1;
    if(!hasPC){ return; }
    const tag = PartyManager.#templateTag(PartyManager.PlayerTemplate);
    if(saved >= 0 && saved < PartyManager.MaxPartyCount){
      // Older saves of ours put a number here when a companion merely led the
      // party; the saved player is then not that NPC.
      const npcTag = PartyManager.#templateTag(PartyManager.NPCS[saved]?.template);
      if(!npcTag || npcTag === tag){
        PartyManager.SwitchedPlayerNPC = saved;
        return;
      }
    }
    if(!tag){ return; }
    for(let i = 0; i < PartyManager.MaxPartyCount; i++){
      if(PartyManager.#templateTag(PartyManager.NPCS[i]?.template) === tag){
        PartyManager.SwitchedPlayerNPC = i;
        return;
      }
    }
  }

  static #templateTag(template: GFFObject | undefined): string {
    return String(template?.RootNode?.getFieldByLabel?.('Tag')?.getValue?.() || '').toLowerCase();
  }

  /** Hand control to the next member still standing, who speaks up. */
  static SwitchToNextLivingMember(): Creature | undefined {
    const index = PartyManager.party.findIndex((pm, i) => i > 0 && pm && !pm.isDead() && !isGuestHero(pm) && !PartyManager.#isPlayedElsewhere(pm));
    if(index < 1) return undefined;
    const leader = PartyManager.SwitchLeaderAtIndex(index);
    leader?.playSoundSet([SSFType.SELECT_1, SSFType.SELECT_2, SSFType.SELECT_3][Math.floor(Math.random() * 3)]);
    return leader;
  }

  /**
   * The new leader takes over what the old one had noticed, so nothing known
   * to the player is lost; the old leader starts afresh with its own senses.
   */
  static HandOverPerception(previous: Creature, next: Creature){
    if(!previous || !next || previous === next) return;
    // Everyone's list starts with themselves.
    const own = (creature: Creature) => (creature.perceptionList ?? []).filter((entry) => entry.object === creature);
    const noticed = (previous.perceptionList ?? []).filter((entry) => entry.object !== previous && entry.object !== next);
    next.perceptionList = [...own(next), ...noticed.map((entry) => ({ ...entry }))];
    const self = own(previous);
    previous.clearVisibleList();
    previous.perceptionList = [...self, ...(previous.perceptionList ?? []).filter((entry) => entry.object !== previous)];
    PartyManager.#sensingLeader = next;
  }

  /** Hand the lead to the next member; the current leader goes to the back. */
  static ShiftLeader(){
    if(isMultiplayerGuest()) return askToPlay();
    if(!isMultiplayerHost()){
      if(PartyManager.party.length > 1) PartyManager.SwitchLeaderAtIndex(1);
      return;
    }
    // Past those someone else is playing.
    const next = storyParty(PartyManager.party).findIndex((member, i) => i > 0 && !PartyManager.#isPlayedElsewhere(member));
    if(next > 0) PartyManager.SwitchLeaderAtIndex(next);
  }

  /** Turn the party order until the player's own character leads. */
  static HandLeadToPlayer(){
    if(isMultiplayerGuest()) return;
    const party = PartyManager.party;
    const isOwn = (pm: Creature) => pm === PartyManager.Player || pm.isPlayer || pm.npcId < 0;
    const index = party.findIndex(isOwn);
    if(index > 0) PartyManager.SwitchLeaderAtIndex(index);
    PartyManager.UpdateLeaderSenses();
  }

  /** Who led when the senses were last handed out. */
  static #sensingLeader: Creature | undefined;

  /**
   * Whoever leads sees as far as the player does, the others as far as anyone.
   */
  static UpdateLeaderSenses(){
    const party = PartyManager.party;
    const leader = party[0];
    if(!leader) return;

    const ranges = GameState.SWRuleSet?.ranges;
    party.forEach((member, i) => {
      const range = ranges?.[i === 0 || isRemotelyPlayed(member) ? RANGE_PERCEPTION_PLAYER : RANGE_PERCEPTION_DEFAULT];
      if(member && range) member.perceptionRange = range;
    });

    const previous = PartyManager.#sensingLeader;
    PartyManager.#sensingLeader = leader;
    if(previous && party.indexOf(previous) >= 0) PartyManager.HandOverPerception(previous, leader);
  }

  /** Seconds since a companion was last told to catch up. */
  static #retreatTimer = 0;

  /**
   * Once a frame: tell companions when they come within 5m of the leader, when
   * they leave it again, and, once a second, when they are 25m or more away.
   */
  static UpdateCompanionDistances(delta: number){
    const leader = PartyManager.party[0];
    if(!leader) return;

    const escape = GameState.SWRuleSet?.ranges?.[RANGE_PARTY_ESCAPE];
    PartyManager.#retreatTimer += delta;
    const retreatDue = !!escape && PartyManager.#retreatTimer >= escape.secondaryRange;
    let retreated = false;

    for(const member of storyParty(PartyManager.party).slice(1)){
      if(!member || isRemotelyPlayed(member)) continue;
      const follow = member.partyFollowInfo ??= createDefaultPartyFollowInfo();
      const distanceSq = member.position.distanceToSquared((guestLeaderOf(member) ?? leader).position);
      if(retreatDue && distanceSq >= escape.primaryRange ** 2){
        retreated = true;
        GameState.NWScript?.Run?.('k_hen_retreat', member);
      }
      const near = distanceSq <= COMPANION_NEAR_RANGE ** 2 ? 1 : 0;
      if(near !== follow.inSafetyRange){
        follow.inSafetyRange = near;
        GameState.NWScript?.Run?.(near ? 'k_hen_enter5m' : 'k_hen_exit5m', member);
      }
    }
    if(retreated) PartyManager.#retreatTimer = 0;
    PartyManager.RecoverStrayCompanions(delta);
  }

  static #strayTime = new WeakMap<Creature, number>();

  /** Asked every frame, so the area's index of its floor answers first. */
  static #isInRoom(member: Creature): boolean {
    const { area, position } = member;
    return !!area.findWalkFaceAt?.(position) || !!getRoomAtPoint(area, position);
  }

  /** A companion who has ended up outside every room is put back near where it should be following. */
  static RecoverStrayCompanions(delta: number){
    if(GameState.Mode !== EngineMode.INGAME) return;
    for(const member of PartyManager.party.slice(1)){
      if(!member?.area || isRemotelyPlayed(member)) continue;
      // A step over the seam between two rooms is not being lost.
      const strayed = PartyManager.#isInRoom(member) ? 0 : (PartyManager.#strayTime.get(member) ?? 0) + delta;
      PartyManager.#strayTime.set(member, strayed);
      if(strayed < STRAY_SECONDS) continue;
      PartyManager.#strayTime.set(member, 0);
      const spot = PartyManager.GetFollowPosition(member).clone();
      const lost = !getRoomAtPoint(member.area, spot);
      moveToSafeSpotNear(member, lost ? (guestLeaderOf(member) ?? PartyManager.party[0]).position : spot, UNSAFE_MEMBER_RADIUS);
    }
  }

  /**
   * Update the party members to see if any of them is the current party leader
   * @returns void
   */
  static UpdateLeader(){
    for(let i = 0; i < PartyManager.CurrentMembers.length; i++){
      const isLeader = (PartyManager.party[0].npcId == PartyManager.CurrentMembers[i].memberID);
      PartyManager.CurrentMembers[i].isLeader = isLeader;
    }

    PartyManager.RebuildPortraitOrder();
  }

  /**
   * Check to see if the current leader is a party member and not the player
   * @returns boolean
   */
  static IsPartyMemberLeader(){
    return (PartyManager.party[0].npcId >= 0);
  }

  /**
   * Check to see if the player character is the leader of the party
   * @returns boolean
   */
  static IsPlayerPartyLeader(){
    return !PartyManager.IsPartyMemberLeader();
  }

  /**
   * Get the party member by the NPC ID
   * @param npcId - The NPC ID
   * @returns PartyMember
   */
  static GetPMByNPCId(npcId: number = -1){
    return PartyManager.party.find( (obj) => obj.npcId == npcId);
  }

  /** A script puts the player character in the lead, back on their feet if they are down. */
  static LeadWithPlayer(){
    const party = PartyManager.party;
    let index = party.indexOf(PartyManager.Player);
    if(index < 0) index = party.findIndex((member) => member.isPlayer || member.npcId < 0);
    const player = party[index];
    if(!player) return;
    if(player.isDead()){
      const effect = new GameState.GameEffectFactory.EffectResurrection();
      effect.setDurationType(GameEffectDurationType.INSTANT);
      player.isRaisable = true;
      player.addEffect(effect, GameEffectDurationType.INSTANT);
    }
    if(index > 0) PartyManager.SwitchLeaderAtIndex(index);
  }

  /**
   * Make the player character the leader of the party
   * @param swapWorldPositions - Whether to swap the world positions of the player and the party leader
   * @returns void
   */
  static MakePlayerLeader(swapWorldPositions: boolean = true){
    // Dialog CNPC→PC fade switch: PartyManager.Player can be orphaned/dead and
    // missing from party — resolve the PC still in the party before promoting.
    let idx = PartyManager.party.indexOf(PartyManager.Player);
    if(idx < 0){
      let pcIdx = -1;
      for(let i = 0; i < PartyManager.party.length; i++){
        const pm = PartyManager.party[i];
        if(!pm){ continue; }
        if((pm as { destroyed?: boolean }).destroyed){ continue; }
        if(pm.isPlayer || (typeof pm.npcId === 'number' && pm.npcId < 0)){
          pcIdx = i;
          break;
        }
      }
      if(pcIdx < 0){ return; }
      PartyManager.Player = PartyManager.party[pcIdx];
      idx = pcIdx;
    }
    if(idx <= 0){ return; }

    const old_pm = PartyManager.party[0];
    const old_pm_pos = PartyManager.party[0].position.clone();
    const old_player_pos = PartyManager.Player.position.clone();
    PartyManager.SwitchLeaderAtIndex(idx);
    if(swapWorldPositions){
      PartyManager.Player.setPosition(old_pm_pos);
      old_pm.setPosition(old_player_pos);
    }
  }

  /**
   * True if orderResRef is this creature's current portrait or any Good/Evil
   * variant of the same portraits.2da row (NFO PORTRAIT* can lag live GoodEvil).
   */
  static portraitResRefMatches(creature: Creature, orderResRef: string = ''): boolean {
    if(!creature || !orderResRef){ return false; }
    const order = orderResRef.toLowerCase();
    const current = creature.getPortraitResRef()?.toLowerCase();
    if(current && current == order){ return true; }
    const portrait = creature.portrait;
    if(!portrait){ return false; }
    const variants = [
      portrait.baseresref,
      portrait.baseresrefe,
      portrait.baseresrefve,
      portrait.baseresrefvve,
      portrait.baseresrefvvve,
    ];
    for(let i = 0; i < variants.length; i++){
      if(variants[i] && variants[i].toLowerCase() == order){
        return true;
      }
    }
    return false;
  }

  /**
   * Get the index of the creature in the party array by the order of it's portrait resref in the PortraitOrder array
   * @param creature - The creature to get the index of
   * @returns number
   */
  static GetCreatureStartingPartyIndex(creature: Creature){
    if(!creature){
      return storyParty(PartyManager.party).length;
    }
    for(let i = 0; i < 3; i++){
      if(PartyManager.portraitResRefMatches(creature, PartyManager.PortraitOrder[i])){
        return i;
      }
    }
    return storyParty(PartyManager.party).length;
  }

  /** Gives a party member's template an object id that is free, its saved one if possible. */
  static ClaimObjectId(template: GFFObject){
    // Prefer saved ObjectId so CombatRound Target/MasterID refs still resolve after load.
    // Companions use the module id pool (not true PC),
    // not GetNextPlayerId / char pool.
    const MOM = GameState.GameObjectManager;
    const savedId = template.RootNode.hasField('ObjectId')
      ? template.getFieldByLabel('ObjectId').getValue()
      : 0;
    let assignId: number | undefined;
    if(!savedId || savedId === GameObjectConstant.OBJECT_INVALID){
      assignId = MOM.allocateFreeObjectId(false);
    }else if(MOM.ObjectList.has(savedId)){
      // Taken by another object: use a new id from the same pool as the saved one.
      assignId = MOM.allocateFreeObjectIdMatchingPool(savedId);
    }
    if(assignId != null){
      if(template.RootNode.hasField('ObjectId')){
        template.getFieldByLabel('ObjectId').setValue(assignId);
      }else{
        template.RootNode.addField( new GFFField(GFFDataType.DWORD, 'ObjectId') ).setValue(assignId);
      }
    }
  }

  /**
   * Load the PartyMember by it's index in the CurrentMembers array.
   * GetNPCObject — unavailable → OBJECT_INVALID
   * (SpawnNPC no-ops). Prologue skip uses RemoveAvailableNPC(7) for 3CFD.
   * @param nIdx - The index of the party member to load
   * @returns void
   */
  static async LoadPartyMember(nIdx: number = 0){
    const member = PartyManager.CurrentMembers[nIdx];
    if(!member){
      return;
    }
    const memberID = member.memberID;
    if(!PartyManager.IsAvailable(memberID)){
      return;
    }

    const npc = PartyManager.NPCS[memberID];
    // A companion that already stands in this module (e.g. waiting on the Ebon
    // Hawk) joins as that creature, so no second copy is left behind.
    const live = PartyManager.GetLiveNPCObject(memberID);
    if(live && PartyManager.party.indexOf(live) === -1){
      PartyManager.AddCreatureToParty(memberID, live);
      live.handleAlignmentInfluence();
      if(live.container){
        live.container.removeFromParent();
        GameState.group.party.add(live.container);
      }
      PartyManager.AddPortraitToOrder( live.getPortraitResRef() );
      return;
    }
    const template = npc?.template;
    if(!template){
      return;
    }
    PartyManager.ClaimObjectId(template);
    const partyMember = new Creature(template);

    if(nIdx < 0 || nIdx > 1){
      console.log('LoadPartyMember', 'Wrong index', nIdx, npc, partyMember);
      return;
    }

    let currentSlot: Creature;

    try{
      if(!(currentSlot instanceof Creature)){
        partyMember.isPM = true;
        partyMember.npcId = memberID;
        partyMember.load();
        PartyManager.TransferInventory(partyMember);
        await replaceUnwearableArmor(partyMember);
        npc.gameObject = partyMember;
        // Do not clearAllActions after load — that wipes restored ActionList
        // CombatRound SchedActionList / combat targets (mid-combat save resume).
        //PartyManager.party[nIdx+1] = partyMember;

        /*if(PartyManager.CurrentMembers[nIdx].isLeader){
          PartyManager.party.unshift(PartyManager.party.splice(nIdx+1, 1)[0]);
        }*/
        PartyManager.AddPortraitToOrder( partyMember.getPortraitResRef() );
        PartyManager.#seatMember(partyMember, PartyManager.GetCreatureStartingPartyIndex(partyMember));
        PartyManager.ApplySpawnCatchUp(partyMember, memberID);
        partyMember.handleAlignmentInfluence();
        const area = GameState.module?.area;
        if(area){
          area.assignArea(partyMember);
        }
        let spawn = PartyManager.GetSpawnLocation(partyMember);
        // PositionParty: companions share the leader/waypoint orientation (Yaw).
        const spawnFacing = -Math.atan2(spawn.rotation.x, spawn.rotation.y);
        partyMember.position.copy(spawn.position);
        partyMember.setFacing(spawnFacing, true);
        
        const model = await partyMember.loadModel();
        model.userData.gameObject = partyMember;

        partyMember.position.copy(spawn.position);
        partyMember.setFacing(spawnFacing, true);
  
        model.hasCollision = true;
        GameState.group.party.add( partyMember.container );

        partyMember.getCurrentRoom();
        partyMember.onSpawn();
      }else{
        const spawn = PartyManager.GetSpawnLocation(currentSlot);
        const spawnFacing = -Math.atan2(spawn.rotation.x, spawn.rotation.y);
        currentSlot.position.copy(spawn.position);
        currentSlot.setFacing(spawnFacing, true);
        if(!currentSlot.room){
          currentSlot.getCurrentRoom();
        }
      }
    }catch(e){
      console.error(e);
    }
  }

  /**
   * Copy of an NPC template with every object id removed, so a creature built
   * from it (and its items) gets fresh ids. The stored template keeps the ids
   * the companion had when it was saved; a creature built straight from it
   * takes over the ids of the companion's live creature and its gear, and
   * disposing it drops them from the object lookup.
   */
  static TemplateWithoutObjectIds(template: GFFObject): GFFObject {
    const copy = new GFFObject(template.getExportBuffer());
    const strip = (struct: GFFStruct) => {
      struct.removeFieldByLabel('ObjectId');
      for(const field of struct.getFields()){
        if(field.label === 'PerceptionList') continue;
        for(const child of field.getChildStructs?.() ?? []){
          strip(child);
        }
      }
    };
    strip(copy.RootNode);
    return copy;
  }

  /**
   * The companion's creature in the current module, if it has one. Each
   * companion has at most one: spawning it or picking it for the party uses
   * that creature instead of building another.
   */
  static GetLiveNPCObject(npcId: number): Creature | undefined {
    return PartyManager.#liveCreature(PartyManager.NPCS[npcId]?.gameObject);
  }

  static #liveCreature(obj: Creature | undefined): Creature | undefined {
    if(!isCreature(obj)) return undefined;
    const creature = obj as Creature;
    if(creature.destroyed || creature.willDestroy || creature.serverDestroyed) return undefined;
    if(GameState.GameObjectManager.GetObjectById(creature.id) !== creature) return undefined;
    return creature;
  }

  /**
   * SpawnAvailableNPC: put the companion at a location. Its live creature is
   * moved there if it has one; otherwise a new one is built from its template
   * (with fresh ids), brought back if dead, and becomes its live creature.
   * Someone or something in the way moves it to the nearest free spot.
   */
  static SpawnNPC(npcId: number, location: EngineLocation): Creature | undefined {
    const npc = PartyManager.NPCS[npcId];
    if(!npc?.available) return undefined;
    const area = location?.area || GameState.module?.area;

    const live = PartyManager.GetLiveNPCObject(npcId);
    // TSL puts a companion back on the player's side every time.
    const joins = GameState.GameKey == GameEngineType.TSL;
    if(live){
      if(joins) PartyManager.#joinPlayerFaction(live);
      live.clearAllActions();
      if(area && live.area !== area) area.attachObject(live);
      const spot = PartyManager.#spawnSpot(live, area, location);
      if(spot) live.setPosition(spot);
      live.setFacing(location?.getFacing?.() ?? live.getFacing(), true);
      live.getCurrentRoom();
      PartyManager.ApplySpawnCatchUp(live, npcId);
      live.handleAlignmentInfluence();
      return live;
    }

    if(!npc.template) return undefined;
    const partyMember = new Creature(PartyManager.TemplateWithoutObjectIds(npc.template));
    area?.attachObject(partyMember);
    partyMember.load();
    partyMember.npcId = npcId;
    npc.gameObject = partyMember;
    if(joins) PartyManager.#joinPlayerFaction(partyMember);
    if(partyMember.getHP() < 1) PartyManager.#revive(partyMember);
    PartyManager.ApplySpawnCatchUp(partyMember, npcId);
    partyMember.handleAlignmentInfluence();
    partyMember.clearAllActions();
    // In place at once: the rest of the script may already act on it, e.g. add
    // it to the party, which puts its puppet beside it.
    const spot = PartyManager.#spawnSpot(partyMember, area, location);
    if(spot) partyMember.setPosition(spot);
    partyMember.setFacing(location?.getFacing?.() ?? 0, true);
    partyMember.loadModel().then( (model: GpuOdysseyModel) => {
      partyMember.model.userData.gameObject = partyMember;
      partyMember.box = new Box3().setFromObject(partyMember.container);
      model.hasCollision = true;
      GameState.group.creatures.add( partyMember.container );
      partyMember.getCurrentRoom();
      partyMember.onSpawn();
    });
    return partyMember;
  }

  /** The free spot for a companion or puppet nearest to a location, up to 20 m away. */
  static #spawnSpot(creature: Creature, area: Area | undefined, location: EngineLocation, radius = 20): Vector3 | undefined {
    const wanted = location?.position;
    if(!wanted || !area || !getRoomAtPoint(area, wanted)) return wanted;
    const spot = new Vector3();
    // With nothing free, the location itself.
    return findOpenWalkLocation(area, wanted, spot, { radius, owner: creature }) ? spot : wanted;
  }

  /**
   * Used in the TSL PartySelection menu to load creature for the 3D preview of the selected party member
   * @param npcId - The NPC ID
   * @param onLoad - The function to call when the party member is loaded
   * @returns void
   */
  static LoadPartyMemberCreature(npcId = 0, onLoad?: Function){
    const npc = PartyManager.NPCS[npcId];
    if(!npc){
      if(typeof onLoad === 'function')
        onLoad(null);

      return;
    }

    if(!npc.template){
      if(typeof onLoad === 'function')
        onLoad(null);

      return;
    }
    
    const partyMember = new Creature(PartyManager.TemplateWithoutObjectIds(npc.template));
    partyMember.npcId = npcId;
    partyMember.isPM = true;
    partyMember.load();
    partyMember.handleAlignmentInfluence();
    if(!partyMember.partyFollowInfo){
      partyMember.partyFollowInfo = createDefaultPartyFollowInfo();
    }
    partyMember.clearAllActions();
    partyMember.loadModel().then( (model: GpuOdysseyModel) => {
      model.userData.gameObject = partyMember;
      partyMember.onSpawn();
      if(typeof onLoad === 'function')
        onLoad(partyMember);

    });
    
  }

  /**
   * formation local offsets (ctor →).
   * Each pattern stores companion slot1 then slot2 (+X right, +Y forward).
   * Leader is always (0,0). SetFormation selects pattern 0–2.
   */
  static readonly FORMATION_PATTERN_COMPANIONS: ReadonlyArray<
    ReadonlyArray<Readonly<{ x: number; y: number }>>
  > = [
    // Pattern 0
    [ { x: 1.5, y: -0.7 }, { x: -1.5, y: 0.8 } ],
    // Pattern 1 (ctor zeros for slots — companions stack on leader locally)
    [ { x: 0.0, y: 0.0 }, { x: 0.0, y: 0.0 } ],
    // Pattern 2
    [ { x: -2.0, y: 1.5 }, { x: 2.0, y: 4.5 } ],
  ];

  /**
   * Active party follow formation (.formation). Default 0 after ctor SetFormation(0).
   * −9999 cycles to next unlocked pattern.
   */
  static formation: number = 0;
  /** Mirrors the formation left to right. */
  static formationInvert: boolean = false;

  /**
   * Leader + companion offsets for the active formation pattern.
   * Index 0 = leader (0,0); 1/2 = companions from FORMATION_PATTERN_COMPANIONS.
   */
  static getFormationOffsets(): ReadonlyArray<Readonly<{ x: number; y: number }>> {
    const pattern = PartyManager.formation;
    const idx = (pattern >= 0 && pattern < 3) ? pattern : 0;
    const [c0, c1] = PartyManager.FORMATION_PATTERN_COMPANIONS[idx];
    if(PartyManager.formationInvert){
      return [ { x: 0, y: 0 }, { x: -c0.x, y: c0.y }, { x: -c1.x, y: c1.y } ];
    }
    return [ { x: 0, y: 0 }, c0, c1 ];
  }

  /** @deprecated Prefer getFormationOffsets; kept for callers expecting formation-0 shape. */
  static get FORMATION_OFFSETS(): ReadonlyArray<Readonly<{ x: number; y: number }>> {
    return PartyManager.getFormationOffsets();
  }

  /**
   * SetFormation.
   * @param pattern 0–2, or −9999 to cycle
   */
  static setFormation(pattern: number): void {
    if(pattern === -9999){
      let next = PartyManager.formation + 1;
      if(next >= 3) next = 0;
      PartyManager.setFormation(next);
      return;
    }
    if(pattern < 0 || pattern >= 3){
      return;
    }
    if(pattern === PartyManager.formation){
      return;
    }
    PartyManager.formation = pattern;
  }

  /**
   * Mirror the formation, or put it back.
   */
  static invertFormation(on?: boolean): void {
    if(typeof on === 'boolean'){
      PartyManager.formationInvert = on;
    }else{
      PartyManager.formationInvert = !PartyManager.formationInvert;
    }
  }

  /** Scratch vectors for GetSpawnLocation / PositionParty safe snap. */
  static #spawnPos = new Vector3();
  static #spawnSafe = new Vector3();

  /**
   * Get the spawn location of the creature when entering a module.
   * : MovePlayerToArea (waypoint/entry + find safe location r=20) then
   * PositionParty (formation offsets + find safe location r=10).
   * @param creature - The creature to get the spawn location of
   * @returns EngineLocation
   */
  static GetSpawnLocation( creature: Creature ){
    if( !isCreature(creature) ){
      return GameState.module.area.getSpawnLocation();
    }

    if( GameState.isLoadingSave ){
      return new EngineLocation(
        creature.position.x,
        creature.position.y,
        creature.position.z,
        creature.getXOrientation(),
        creature.getYOrientation(),
        creature.getZOrientation(),
        creature.area ?? GameState.module?.area
      );
    }

    const spawnLoc = GameState.module.area.getSpawnLocation();
    const ox = spawnLoc.rotation.x;
    const oy = spawnLoc.rotation.y;
    // Yaw: atan2(-x, y) in degrees → radians here.
    const yaw = -Math.atan2(ox, oy);

    let index = PartyManager.party.indexOf(creature);
    if(index < 0){
      index = PartyManager.PortraitOrder.indexOf(creature.getPortraitResRef().toLowerCase());
    }
    if(index < 0) index = 0;
    if(index > 2) index = 2;

    const offset = PartyManager.getFormationOffsets()[index];
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    // Rotate local formation offset around Z (Quaternion * Vector).
    PartyManager.#spawnPos.set(
      spawnLoc.position.x + (offset.x * cos - offset.y * sin),
      spawnLoc.position.y + (offset.x * sin + offset.y * cos),
      spawnLoc.position.z
    );

    // MovePlayerToArea uses r=20 for the PC; PositionParty uses r=10 for NPCs.
    const radius = index === 0 ? 20 : 10;
    const area = GameState.module?.area;
    if(findOpenWalkLocation(area, PartyManager.#spawnPos, PartyManager.#spawnSafe, {
      radius,
      owner: creature,
    })){
      PartyManager.#spawnPos.copy(PartyManager.#spawnSafe);
    }

    return new EngineLocation(
      PartyManager.#spawnPos.x,
      PartyManager.#spawnPos.y,
      PartyManager.#spawnPos.z,
      ox,
      oy,
      0,
      area ?? creature.area
    );
  }

  static #tmpFollowPositionTarget = new Vector3();
  static #tmpFollowPosition = new Vector3();
  /**
   * Record leader trail for party follow (ProcessPoint).
   * Call when the controlled party leader moves.
   */
  static processLeaderFollowPoint(leader: Creature){
    if(!leader || PartyManager.party[0] !== leader) return;
    partyFollowPath.processPoint(leader, leader.area);
  }

  /** Once a frame, before anyone moves: who has to catch up with the leader. */
  static updateFollow(delta: number){
    partyFollowPath.update(PartyManager.party[0], delta);
    updateGuestTrails(delta);
  }

  /**
   * Start the leader's trail over (new area, another leader, or the leader
   * was moved). A member standing where nobody can stand moves to the nearest
   * free spot.
   */
  static resetFollowPath(leader?: Creature){
    if(leader){
      const area = leader.area ?? GameState.module?.area;
      partyFollowPath.reset(leader.position, leader.rotation?.z ?? 0, area, leader);
      if(!area) return;
      for(const member of PartyManager.party){
        if(!member || isSafeWalkPoint(area, member.position, member)) continue;
        const spot = new Vector3();
        if(findOpenWalkLocation(area, member.position, spot, { radius: UNSAFE_MEMBER_RADIUS, owner: member, requireLineOfSight: true })){
          member.setPosition(spot);
        }
      }
    }else{
      partyFollowPath.reset();
    }
  }

  /**
   * Get the follow position of the creature
   * @param creature - The creature to get the follow position of
   * @returns Vector3
   */
  static GetFollowPosition(creature: Creature){
    return this.GetFollowPositionAtIndex(PartyManager.party.indexOf(creature));
  }

  /**
   * Get the follow position of the creature at the index.
   * Prefers formation-lateral approach goal on a warm ring (count > 4);
   * Recalc/Teleport still use center trail. Cold ring returns the companion's
   * current position so WaitingForPath does not chase a live ±1.5m lateral.
   */
  static GetFollowPositionAtIndex(idx: number = 1){
    const creature = PartyManager.party[idx];

    if(!creature)
      return new Vector3();

    const guestLeader = guestLeaderOf(creature);
    const leader = guestLeader ?? PartyManager.party[0];
    const trail = trailOf(creature);
    if(guestLeader) idx = 1;

    const area = creature.area ?? GameState.module?.area;
    const snapWalkable = (point: Vector3) => {
      if(!area || typeof area.isPointWalkable !== 'function'){
        return point;
      }
      return area.isPointWalkable(point)
        ? point
        : (typeof area.getNearestWalkablePoint === 'function'
          ? area.getNearestWalkablePoint(point, getPathPersonalSpace(creature))
          : point);
    };

    // WaitingForPath holds until count > 4 — keep cold goals at feet
    if(trail.count <= 4){
      return this.#tmpFollowPosition.copy(creature.position);
    }

    if(idx >= 1 && idx <= 2 && trail.getApproachGoal(idx, this.#tmpFollowPosition)){
      return snapWalkable(this.#tmpFollowPosition);
    }

    if(idx >= 1 && idx <= 2 && trail.getFollowGoal(idx, this.#tmpFollowPosition)){
      return snapWalkable(this.#tmpFollowPosition);
    }

    if(!leader){
      return this.#tmpFollowPosition.copy(creature.position);
    }

    // Warm-ring fallback only (should be rare): live formation lateral
    const offsets = PartyManager.getFormationOffsets();
    const targetOffset = (idx == 2) ? (offsets[2]?.x ?? -1.5) : (offsets[1]?.x ?? 1.5);
    const lateral = Math.abs(targetOffset) > 1e-4 ? targetOffset : (idx == 2 ? -1.5 : 1.5);

    this.#tmpFollowPositionTarget.set(
      lateral * Math.cos(leader.rotation.z),
      lateral * Math.sin(leader.rotation.z),
      0
    );
    this.#tmpFollowPosition.copy(leader.position).sub(this.#tmpFollowPositionTarget);

    return snapWalkable(this.#tmpFollowPosition);
  }

  /** npc.2da PercentXP for a party slot (undefined when the row has none). */
  static NPCPercentXP(npcId: number): number | undefined {
    if(!(npcId >= 0)) return undefined;
    return readPercentXP(GameState.TwoDAManager.datatables.get('npc')?.rows?.[npcId]);
  }

  /** npc.2da PercentXP of the general row that scales all experience. */
  static GeneralPercentXP(): number | undefined {
    const rows = GameState.TwoDAManager.datatables.get('npc')?.rows;
    if(!rows) return undefined;
    for(const key of Object.keys(rows)){
      const row = rows[key];
      if(String(row?.tag ?? '').toLowerCase() === GENERAL_XP_ROW_TAG.toLowerCase()){
        return readPercentXP(row);
      }
    }
    return undefined;
  }

  /** The party slot of a spawned party NPC, else -1. */
  static GetSpawnedNPCId(creature: Creature): number {
    if(!creature || creature === PartyManager.Player) return -1;
    if(!PartyManager.party.includes(creature)) return -1;
    return typeof creature.npcId === 'number' && creature.npcId >= 0 ? creature.npcId : -1;
  }

  /**
   * Award experience scaled by the creature's party share (npc.2da PercentXP)
   * and the general rate; the player character's level goes to G_PC_LEVEL.
   */
  static ReceiveExperience(creature: Creature, amount: number, spawnedNpcId?: number, plotNotice = true){
    if(!creature) return;
    const npcId = spawnedNpcId ?? PartyManager.GetSpawnedNPCId(creature);
    const multiplier = experienceMultiplier(
      creature.getTag?.() ?? creature.tag,
      npcId >= 0 ? (PartyManager.NPCPercentXP(npcId) ?? 100) : undefined,
      PartyManager.GeneralPercentXP()
    );
    const gained = scaledExperience(amount, multiplier);
    if(gained > 0){
      if(plotNotice && typeof creature.addXP === 'function'){
        creature.addXP(gained);
      }else{
        creature.experience = (creature.experience | 0) + gained;
      }
    }
    if(creature === PartyManager.Player){
      GameState.GlobalVariableManager.SetGlobalNumber('G_PC_LEVEL', creature.getEffectiveLevel());
    }
  }

  /**
   * An NPC newly made available: TSL has them catch up on the party's
   * experience at once, K1 when they spawn in.
   * @param creature the NPC, when they are in the area already
   */
  static ApplyAvailableCatchUp(npcId: number, template: GFFObject, creature?: Creature){
    if(!template?.RootNode) return;
    let level = 0;
    if(template.RootNode.hasField('ClassList')){
      for(const entry of template.getFieldByLabel('ClassList').getChildStructs?.() || []){
        if(entry.hasField('ClassLevel')) level += Number(entry.getFieldByLabel('ClassLevel').getValue()) | 0;
      }
    }
    const pool = PartyManager.XPPool | 0;
    const percent = PartyManager.NPCPercentXP(npcId);
    const isTSL = GameState.GameKey == GameEngineType.TSL;
    const joiningXP = isTSL ? 0 : joiningExperience(pool, percent, level);
    if(template.RootNode.hasField('JoiningXP')){
      template.getFieldByLabel('JoiningXP').setValue(joiningXP);
    }else{
      template.RootNode.addField(new GFFField(GFFDataType.INT, 'JoiningXP')).setValue(joiningXP);
    }
    if(creature) creature.joiningXP = joiningXP;
    if(!isTSL) return;

    const award = availableCatchUp(pool, percent, level);
    // Not yet a spawned party member: only the general rate applies.
    const tag = template.RootNode.hasField('Tag') ? String(template.getFieldByLabel('Tag').getValue()) : '';
    const gained = scaledExperience(award, experienceMultiplier(tag, undefined, PartyManager.GeneralPercentXP()));
    if(gained <= 0) return;
    const current = template.RootNode.hasField('Experience') ? Number(template.getFieldByLabel('Experience').getValue()) | 0 : 0;
    if(template.RootNode.hasField('Experience')){
      template.getFieldByLabel('Experience').setValue(current + gained);
    }else{
      template.RootNode.addField(new GFFField(GFFDataType.DWORD, 'Experience')).setValue(current + gained);
    }
    if(creature) creature.experience = current + gained;
  }

  /** A party NPC spawning in catches up to its share of the party's experience. */
  static ApplySpawnCatchUp(creature: Creature, npcId: number){
    // On a guest they come with the experience the host gave them.
    if(isMultiplayerGuest()) return;
    const award = spawnCatchUp(PartyManager.XPPool | 0, PartyManager.NPCPercentXP(npcId), creature.getXP(), creature.joiningXP | 0);
    if(award <= 0) return;
    PartyManager.ReceiveExperience(creature, award, npcId);
    if(isAutoLevelUpNPCs(GameState.iniConfig) && creature.canLevelUp()){
      GameState.LevelUpManager.autoLevelUp(creature);
    }
  }

  /** Every player spends the levels of their own character. */
  static #LevelsByItself(member: Creature): boolean {
    return member !== PartyManager.Player && !isGuestHero(member);
  }

  /**
   * Auto Level Up NPCs: level every party member but the player character who
   * has the experience for it (on XP, and when the option is turned on).
   */
  static AutoLevelUpNPCs(){
    for(const member of PartyManager.party){
      if(!member || !PartyManager.#LevelsByItself(member)) continue;
      if(member.canLevelUp?.()){
        GameState.LevelUpManager.autoLevelUp(member);
      }
    }
  }

  /**
   * Give XP to the party (DistributeExperience).
   * Adds to PT_XP_POOL and awards the full amount to each active party member + player.
   * Kill experience passes plotNotice false: it shows as floating text, not the plot XP icon.
   */
  static GiveXP(nXP = 0, plotNotice = true){
    const amount = nXP | 0;
    if(amount <= 0){ return; }

    // A guest replays the conversation that awards it, but the host sends everyone's totals.
    if(isMultiplayerGuest()){
      if(plotNotice) GameState.UINotificationManager.EnableUINotificationIconType(UIIconTimerType.PLOT_XP_RECEIVED);
      return;
    }

    PartyManager.XPPool = (PartyManager.XPPool | 0) + amount;

    // The first companion with the Mentor feat raises the award by their level.
    let award = amount;
    for(const member of PartyManager.party){
      if(!member || member === PartyManager.Player) continue;
      if(member.getHasFeat?.(FEAT_MENTOR)){
        award += Math.ceil(amount * mentorBonusRate(member.getTotalClassLevel()));
        break;
      }
    }

    const autoLevel = isAutoLevelUpNPCs(GameState.iniConfig);
    const awarded = new Set<Creature>();
    for(const member of PartyManager.party){
      if(!member || awarded.has(member)) continue;
      awarded.add(member);
      PartyManager.ReceiveExperience(member, award, undefined, plotNotice);
      if(autoLevel && PartyManager.#LevelsByItself(member) && member.canLevelUp?.()){
        GameState.LevelUpManager.autoLevelUp(member);
      }
    }
    if(PartyManager.Player && !awarded.has(PartyManager.Player as Creature)){
      PartyManager.ReceiveExperience(PartyManager.Player, award, undefined, plotNotice);
    }

    if(!plotNotice) return;
    GameState.UINotificationManager.EnableUINotificationIconType(UIIconTimerType.PLOT_XP_RECEIVED);
  }

  /**
   * Export the party member template
   * @param index - The index of the party member to export
   * @param template - The template to export
   * @returns void
   */
  static async ExportPartyMemberTemplate( index = 0, template: GFFObject ){
    if(!(template instanceof GFFObject)){ return; }
    template.removeFieldByLabel('TemplateResRef');
    await template.export( path.join( CurrentGame.gameinprogress_dir, 'AVAILNPC'+index+'.utc'));
  }

  /**
   * TSL GetPupFilename — export AVAILPUP{n}.utc into GAMEINPROGRESS.
   */
  static async ExportPuppetTemplate( index = 0, template: GFFObject ){
    if(!(template instanceof GFFObject)){ return; }
    template.removeFieldByLabel('TemplateResRef');
    await template.export( path.join( CurrentGame.gameinprogress_dir, 'AVAILPUP'+index+'.utc'));
  }

  /**
   * Export the party member templates
   * @returns void
   */
  static async ExportPartyMemberTemplates(){
    let maxPartyMembers = (GameState.GameKey == GameEngineType.KOTOR) ? 9 : 12;
    for(let i = 0; i < maxPartyMembers; i++){
      let pm = PartyManager.NPCS[i];
      if(!pm){
        console.warn(`ExportPartyMemberTemplates: Failed to export template for NPC at index [${i}]. pm was undefined.`);
        continue;
      }

      if(!(pm.template instanceof GFFObject)){
        // An NPC who has never joined has no template to save.
        if(pm.available){
          console.warn(`ExportPartyMemberTemplates: Failed to export template for NPC at index [${i}]. template was not an instance of GFFObject`);
        }
        continue;
      }

      await PartyManager.ExportPartyMemberTemplate(i, pm.template);
    }
    if(GameState.GameKey == GameEngineType.TSL){
      for(let i = 0; i < PartyManager.MaxPuppetCount; i++){
        const pup = PartyManager.Puppets[i];
        if(pup?.template instanceof GFFObject){
          await PartyManager.ExportPuppetTemplate(i, pup.template);
        }
      }
    }
    await PartyManager.ExportPlayerCharacter();
  }

  /**
   * Export the player character
   * @returns void
   */
  static async ExportPlayerCharacter(){
    // GAMEINPROGRESS:PC only while controlling an NPC (pt_controlled_npc != -1)
    const player = GameState.PartyManager.Player;
    if(!(GameState.PartyManager.SwitchedPlayerNPC >= 0) && !(player?.npcId >= 0)){ return; }
    if(!GameState.PartyManager.ActualPlayerTemplate){ return; }
    const gff = GameState.PartyManager.ActualPlayerTemplate;
    await gff.export( path.join( CurrentGame.gameinprogress_dir, 'pc.utc'));
  }

  /**
   * Save the party member
   * @param npcId - The NPC ID
   * @returns void
   */
  /** The live creature spawned for an NPC slot in the current area, if any. */
  static findSpawnedNPC(npcId: number): Creature | undefined {
    const creatures: Creature[] = GameState.module?.area?.creatures ?? [];
    return creatures.find((c) =>
      c?.npcId === npcId && !(c as { destroyed?: boolean }).destroyed
    );
  }

  public static async SavePartyMember(npcId: number = 0){
    // Both games save the creature spawned for that NPC slot, in the party or
    // not: the Ebon Hawk heals the crew it spawns, then saves them, so a
    // member picked later (the Leviathan rescuer) comes back healed.
    const pm = PartyManager.party.find( (pm) => pm.npcId == npcId )
      ?? PartyManager.findSpawnedNPC(npcId);
    // save() builds a fresh template; keep it, or the save holds the member as
    // they were when last loaded (old level, items, position).
    const saved = pm ? pm.save() : undefined;
    const npc = PartyManager.NPCS[npcId];
    if(!npc){ return; }
    if(saved instanceof GFFObject){
      npc.template = saved;
    }
    if(npc.template instanceof GFFObject){
      await PartyManager.ExportPartyMemberTemplate(npcId, npc.template);
    }
  }

  /**
   * Store every companion who is in the area as they are now. Saving, leaving
   * a module and opening the party screen do this, so someone who stands around
   * the Ebon Hawk or is sent away keeps their experience, health and equipment.
   */
  static async SaveSpawnedMembers(){
    const saves: Promise<void>[] = [];
    for(let i = 0; i < PartyManager.MaxPartyCount; i++){
      if(!PartyManager.IsAvailable(i)) continue;
      if(!PartyManager.GetPartyMemberByNPCId(i) && !PartyManager.findSpawnedNPC(i)) continue;
      saves.push(PartyManager.SavePartyMember(i));
    }
    PartyManager.#storePuppets();
    await Promise.all(saves);
  }

  /**
   * Resolve a spells.2da row id by label (exact / FORCE_POWER_ prefix / strip prefix).
   */
  private static findSpellIdByLabel(label: string): number | undefined {
    const spells = GameState.SWRuleSet?.spells;
    if(!spells?.length){ return undefined; }
    const want = String(label || '').toUpperCase();
    if(!want){ return undefined; }
    const wantBare = want.replace(/^FORCE_POWER_/, '');
    for(let i = 0; i < spells.length; i++){
      const sp = spells[i];
      if(!sp){ continue; }
      const got = String(sp.label || '').toUpperCase();
      if(!got){ continue; }
      const gotBare = got.replace(/^FORCE_POWER_/, '');
      if(got === want || gotBare === wantBare || got === `FORCE_POWER_${wantBare}`){
        return typeof sp.id === 'number' ? sp.id : i;
      }
    }
    return undefined;
  }

  /**
   * XP at level 20 without unlocking level 21 (quiet level-up UI).
   */
  private static getGeneratePlayerExperience(): number {
    const expList = GameState.SWRuleSet?.expTable?.expList;
    if(expList?.length){
      if(typeof expList[19] === 'number' && Number.isFinite(expList[19])){
        return expList[19] | 0;
      }
      if(typeof expList[20] === 'number' && Number.isFinite(expList[20])){
        return Math.max(0, (expList[20] | 0) - 1);
      }
    }
    return 190000;
  }

  /**
   * Feats a class grants by the given level (granted list status, granted
   * level 1..level), from feat.2da.
   */
  static getClassGrantedFeatIds(classData: CreatureClass, level: number): number[] {
    const feats = GameState.SWRuleSet?.feats;
    const ids: number[] = [];
    if(!feats || !classData?.featstable) return ids;
    for(let i = 0; i < feats.length; i++){
      const feat = feats[i];
      if(!feat || feat.constant == '****') continue;
      if(classData.getFeatStatus(feat) !== 3) continue;
      const granted = classData.getFeatGrantedLevel(feat);
      if(granted >= 1 && granted <= level) ids.push(i);
    }
    return ids;
  }

  /**
   * Generate a complete combat-test player template (Jedi Guardian L20).
   * @returns GFFObject
   */
  public static GeneratePlayerTemplate(): GFFObject {
    let pTPL = new GFFObject();
    pTPL.FileType = 'UTC ';

    const appearanceType = GameState.GameKey == GameEngineType.TSL ? 134 : 177;
    const appearanceHead = resolveCharGenAppearanceHead(
      GameState.SWRuleSet?.creatureAppearances,
      appearanceType
    );
    const hitPoints = 280;
    const forcePoints = 200;

    pTPL.RootNode.addField( new GFFField(GFFDataType.DWORD, 'ObjectId') ).setValue( GameState.GameObjectManager.GetNextPlayerId() );
    pTPL.RootNode.addField( new GFFField(GFFDataType.WORD, 'Appearance_Type') ).setValue(appearanceType);
    pTPL.RootNode.addField( new GFFField(GFFDataType.BYTE, 'Appearance_Head') ).setValue(appearanceHead);
    pTPL.RootNode.addField( new GFFField(GFFDataType.CEXOLOCSTRING, 'FirstName') ).setValue(GameState.GameKey == GameEngineType.TSL ? 'Leia Organa' : 'Luke Skywalker');
    pTPL.RootNode.addField( new GFFField(GFFDataType.CEXOLOCSTRING, 'LastName') );
    pTPL.RootNode.addField( new GFFField(GFFDataType.INT, 'Age') ).setValue(0);
    pTPL.RootNode.addField( new GFFField(GFFDataType.SHORT, 'ArmorClass') ).setValue(10);
    pTPL.RootNode.addField( new GFFField(GFFDataType.BYTE, 'BodyBag') ).setValue(0);
    pTPL.RootNode.addField( new GFFField(GFFDataType.FLOAT, 'ChallengeRating') ).setValue(0);
    pTPL.RootNode.addField( new GFFField(GFFDataType.WORD, 'FactionID') ).setValue(0);
    pTPL.RootNode.addField( new GFFField(GFFDataType.WORD, 'PortraitId') ).setValue(GameState.GameKey == GameEngineType.TSL ? 10 : 26);
    pTPL.RootNode.addField( new GFFField(GFFDataType.SHORT, 'HitPoints') ).setValue(hitPoints);
    pTPL.RootNode.addField( new GFFField(GFFDataType.SHORT, 'MaxHitPoints') ).setValue(hitPoints);
    pTPL.RootNode.addField( new GFFField(GFFDataType.SHORT, 'CurrentHitPoints') ).setValue(hitPoints);
    pTPL.RootNode.addField( new GFFField(GFFDataType.SHORT, 'ForcePoints') ).setValue(forcePoints);
    pTPL.RootNode.addField( new GFFField(GFFDataType.SHORT, 'MaxForcePoints') ).setValue(forcePoints);
    pTPL.RootNode.addField( new GFFField(GFFDataType.SHORT, 'CurrentForce') ).setValue(forcePoints);
    pTPL.RootNode.addField( new GFFField(GFFDataType.BYTE, 'Commandable') ).setValue(1);
    pTPL.RootNode.addField( new GFFField(GFFDataType.BYTE, 'DeadSelectable') ).setValue(1);
    pTPL.RootNode.addField( new GFFField(GFFDataType.BYTE, 'DetectMode') ).setValue(1);
    pTPL.RootNode.addField( new GFFField(GFFDataType.BYTE, 'Disarmable') ).setValue(1);
    pTPL.RootNode.addField( new GFFField(GFFDataType.BYTE, 'IsDestroyable') ).setValue(1);
    pTPL.RootNode.addField( new GFFField(GFFDataType.BYTE, 'IsPC') ).setValue(1);
    pTPL.RootNode.addField( new GFFField(GFFDataType.BYTE, 'IsRaiseable') ).setValue(1);
    pTPL.RootNode.addField( new GFFField(GFFDataType.BYTE, 'Gender') ).setValue(0);
    pTPL.RootNode.addField( new GFFField(GFFDataType.DWORD, 'Experience') ).setValue(PartyManager.getGeneratePlayerExperience());
    let equipment = pTPL.RootNode.addField( new GFFField(GFFDataType.LIST, 'Equip_ItemList') );
    pTPL.RootNode.addField( new GFFField(GFFDataType.RESREF, 'ScriptAttacked') ).setValue('k_hen_attacked01');
    pTPL.RootNode.addField( new GFFField(GFFDataType.RESREF, 'ScriptDamaged') ).setValue('k_def_damage01');
    pTPL.RootNode.addField( new GFFField(GFFDataType.RESREF, 'ScriptDeath') ).setValue('');
    pTPL.RootNode.addField( new GFFField(GFFDataType.RESREF, 'ScriptDialogue') ).setValue('k_hen_dialogue01');
    pTPL.RootNode.addField( new GFFField(GFFDataType.RESREF, 'ScriptDisturbed') ).setValue('');
    pTPL.RootNode.addField( new GFFField(GFFDataType.RESREF, 'ScriptEndDialogu') ).setValue('');
    pTPL.RootNode.addField( new GFFField(GFFDataType.RESREF, 'ScriptEndRound') ).setValue('k_hen_combend01');
    pTPL.RootNode.addField( new GFFField(GFFDataType.RESREF, 'ScriptHeartbeat') ).setValue('k_hen_heartbt01');
    pTPL.RootNode.addField( new GFFField(GFFDataType.RESREF, 'ScriptOnBlocked') ).setValue('k_def_blocked01');
    pTPL.RootNode.addField( new GFFField(GFFDataType.RESREF, 'ScriptOnNotice') ).setValue('k_hen_percept01');
    pTPL.RootNode.addField( new GFFField(GFFDataType.RESREF, 'ScriptRested') ).setValue('');
    pTPL.RootNode.addField( new GFFField(GFFDataType.RESREF, 'ScriptSpawn') ).setValue('k_hen_spawn01');
    pTPL.RootNode.addField( new GFFField(GFFDataType.RESREF, 'ScriptSpellAt') ).setValue('k_def_spellat01');
    pTPL.RootNode.addField( new GFFField(GFFDataType.RESREF, 'ScriptUserDefine') ).setValue('k_def_userdef01');

    pTPL.RootNode.addField( new GFFField(GFFDataType.BYTE, 'GoodEvil') ).setValue(50);

    pTPL.RootNode.addField( new GFFField(GFFDataType.BYTE, 'NaturalAC') ).setValue(5);

    pTPL.RootNode.addField( new GFFField(GFFDataType.BYTE, 'Con') ).setValue(16);
    pTPL.RootNode.addField( new GFFField(GFFDataType.BYTE, 'Dex') ).setValue(18);
    pTPL.RootNode.addField( new GFFField(GFFDataType.BYTE, 'Str') ).setValue(18);
    pTPL.RootNode.addField( new GFFField(GFFDataType.BYTE, 'Wis') ).setValue(18);
    pTPL.RootNode.addField( new GFFField(GFFDataType.BYTE, 'Cha') ).setValue(14);
    pTPL.RootNode.addField( new GFFField(GFFDataType.BYTE, 'Int') ).setValue(14);

    pTPL.RootNode.addField( new GFFField(GFFDataType.SHORT, 'fortbonus') ).setValue(0);
    pTPL.RootNode.addField( new GFFField(GFFDataType.SHORT, 'refbonus') ).setValue(0);
    pTPL.RootNode.addField( new GFFField(GFFDataType.SHORT, 'willbonus') ).setValue(0);

    pTPL.RootNode.addField( new GFFField(GFFDataType.BYTE, 'PerceptionRange') ).setValue(12);

    let classList = pTPL.RootNode.addField( new GFFField(GFFDataType.LIST, 'ClassList') );
    const playerClass = new CreatureClass(3);
    playerClass.level = 20;
    const seenSpellIds = new Set<number>();
    for(let i = 0; i < GENERATE_PLAYER_SPELL_LABELS.length; i++){
      const spellId = PartyManager.findSpellIdByLabel(GENERATE_PLAYER_SPELL_LABELS[i]);
      if(typeof spellId !== 'number' || seenSpellIds.has(spellId)){ continue; }
      seenSpellIds.add(spellId);
      playerClass.addSpell(new TalentSpell(spellId));
    }
    classList.addChildStruct(CreatureClassSerializer.serialize(playerClass));

    let featList = pTPL.RootNode.addField( new GFFField(GFFDataType.LIST, 'FeatList') );
    // The class's granted feats (proficiencies etc.) as character creation and
    // level up would have given them, plus the test build's picks.
    const featIds = new Set<number>([
      ...PartyManager.getClassGrantedFeatIds(playerClass, playerClass.level),
      ...GENERATE_PLAYER_FEATS,
    ]);
    for(const featId of featIds){
      featList.addChildStruct(
        TalentFeatSerializer.serialize(new TalentFeat(featId))
      );
    }

    let skillList = pTPL.RootNode.addField( new GFFField(GFFDataType.LIST, 'SkillList') );
    for(let i = 0; i < 8; i++){
      skillList.addChildStruct(
        TalentSkillSerializer.serialize(new TalentSkill(i, GENERATE_PLAYER_SKILL_RANKS[i] | 0))
      );
    }

    let armorStruct = new GFFStruct(ModuleCreatureArmorSlot.ARMOR);
    armorStruct.addField( new GFFField(GFFDataType.RESREF, 'EquippedRes') ).setValue('g_a_jedirobe01');
    let rhStruct = new GFFStruct(ModuleCreatureArmorSlot.RIGHTHAND);
    rhStruct.addField( new GFFField(GFFDataType.RESREF, 'EquippedRes') ).setValue('g_w_lghtsbr01');

    equipment.addChildStruct( armorStruct );
    equipment.addChildStruct( rhStruct );

    pTPL.RootNode.addField( new GFFField(GFFDataType.WORD, 'SoundSetFile') ).setValue(85);
    pTPL.RootNode.addField( new GFFField(GFFDataType.BYTE, 'Race') ).setValue(6);

    PartyManager.PlayerTemplate = pTPL;
    PartyManager.PlayerTemplate.json = PartyManager.PlayerTemplate.toJSON();
    return PartyManager.PlayerTemplate;
  }

  /**
   * Add an event listener
   * @param type - The type of event to add
   * @param cb - The function to call when the event is triggered
   * @returns void
   */
  static AddEventListener(type: PartyManagerEvent, cb: Function){
    if(typeof cb !== 'function'){ return; }

    const events: Function[] = PartyManager.#eventListeners.get(type) || [];
    if(events.indexOf(cb) === -1){
      events.push(cb);
    }

    if(!PartyManager.#eventListeners.has(type)){
      PartyManager.#eventListeners.set(type, events);
    }
  }

  /**
   * Remove an event listener
   * @param type - The type of event to remove
   * @param cb - The function to remove
   * @returns void
   */
  static RemoveEventListener(type: PartyManagerEvent, cb: Function){
    if(!PartyManager.#eventListeners.has(type)){ return; }

    const events: Function[] = PartyManager.#eventListeners.get(type) || [];
    const idx = events.indexOf(cb);
    if(idx >= -1){
      events.splice(idx, 1);
    }
  }

  /**
   * Process an event listener
   * @param type - The type of event to process
   * @param args - The arguments to pass to the event listener
   * @returns void
   */
  static ProcessEventListener(type: PartyManagerEvent, args: any[]){
    const events: Function[] = PartyManager.#eventListeners.get(type) || [];
    for(let i = 0; i < events.length; i++){
      events[i](...args);
    }
  }

}
