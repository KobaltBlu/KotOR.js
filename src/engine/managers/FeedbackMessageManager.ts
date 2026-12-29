import { shareLog } from "@engine/multiplayer/multiplayerRole";
import { LogList } from "@engine/multiplayer/shared/sharedLog";
import type { INIConfig } from "@engine/runtime/INIConfig";
import { FeedbackMessageEntry } from "@engine/world/FeedbackMessageEntry";
import { FeedbackOption } from "@engine/enums/engine/FeedbackOption";
import { FeebackMessageColor } from "@engine/enums/engine/FeedbackMessageColor";
import { TextSprite3DType } from "@engine/enums/engine/TextSprite3DType";
import { TextSprite3D } from "@engine/render/TextSprite3D";
import { GameState } from "@engine/runtime/GameState";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { formatTlkWithCustoms, tlkText } from "@engine/world/tlkTokens";
import { postLogLine, skillCheckLine } from "@engine/combat/combatLog";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { SkillCheckName, SkillCheckResult } from "@engine/enums/engine/SkillCheck";

const FEEDBACK_JOURNAL_UPDATED = 0xb8;
/** A longer text drops the skill's name. */
const SKILL_FLOATY_MAX_LENGTH = 20;
/** How long a text takes the place of its object's name in the target menu. */
const TARGET_TEXT_SECONDS = 5;

/**
 * FeedbackMessageManager class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file FeedbackMessageManager.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class FeedbackMessageManager {

  static INIConfig: INIConfig;

  static FeedbackOptions = {
    HideUnequippable: false,
    TutorialPopups: true,
    Subtitles: true,
    MiniMap: true,
    FloatingNumbers: true,
    StatusSummary: true,
    HideQuickMenuButtons: false,
    UseSmallFonts: false,
    EnableToolTips: true,
  }

  static Entries: FeedbackMessageEntry[] = [];

  static Init(){
    console.log('FeedbackMessageManager.Init');
    this.FeedbackOptions.HideUnequippable = this.INIConfig.getProperty('Game Options.Hide Unequippable') == 1;
    this.FeedbackOptions.TutorialPopups = this.INIConfig.getProperty('Game Options.Tutorial Popups') == 1;
    this.FeedbackOptions.Subtitles = this.INIConfig.getProperty('Game Options.Subtitles') == 1;
    this.FeedbackOptions.MiniMap = this.INIConfig.getProperty('Game Options.Mini Map') == 1;
    this.FeedbackOptions.FloatingNumbers = this.INIConfig.getProperty('Game Options.Floating Numbers') == 1;
    this.FeedbackOptions.StatusSummary = this.INIConfig.getProperty('Game Options.Status Summary') == 1;
    this.FeedbackOptions.HideQuickMenuButtons = this.INIConfig.getProperty('Game Options.Hide InGame GUI') == 1;
    this.FeedbackOptions.UseSmallFonts = this.INIConfig.getProperty('Game Options.Use Small Fonts') == 1;
    this.FeedbackOptions.EnableToolTips = this.INIConfig.getProperty('Game Options.Enable Tooltips') == 1;
  }

  /** The log keeps the newest 64 lines. */
  static readonly MAX_ENTRIES = 64;

  static AddEntry(entry: FeedbackMessageEntry){
    if(!entry.message) return;
    const { Entries, MAX_ENTRIES } = FeedbackMessageManager;
    Entries.push(entry);
    if(Entries.length > MAX_ENTRIES) Entries.splice(0, Entries.length - MAX_ENTRIES);
  }

  /** Append a resolved string to the Messages feedback buffer. */
  static AddMessage(
    message: string,
    color: FeebackMessageColor = FeebackMessageColor.INFO,
    type: number = 0,
  ){
    if(message) shareLog({ list: LogList.Feedback, words: message, color, type });
    const entry = new FeedbackMessageEntry();
    entry.message = message;
    entry.color = color;
    entry.type = type;
    this.AddEntry(entry);
  }

  /**
   * Append a TLK string (with optional <CUSTOM*> tokens) to the Messages buffer.
   */
  static AddStrRef(strRef: number, customs: string[] = [], color: FeebackMessageColor = FeebackMessageColor.INFO){
    const message = formatTlkWithCustoms(strRef, customs);
    this.AddMessage(message, color);
  }

  /** Talk table text of each numbered message. */
  static readonly FEEDBACK_TLK: Readonly<Record<number, number>> = {
    0x00: 0x59b, 0x01: 0x59c, 0x06: 0x594, 0x07: 0x595, 0x0b: 0x59e, 0x0d: 0x59d, 0x0e: 0x596, 0x0f: 0x597,
    0x10: 0x598, 0x15: 0x599, 0x17: 0x59a, 0x1f: 0x592, 0x26: 0x591, 0x2c: 0x590,
    0x32: 0x5a9, 0x33: 0x5aa, 0x3a: 0x5ab, 0x3b: 0x593, 0x3c: 0x5ac, 0x3e: 0x5b2, 0x3f: 0x5ae,
    0x40: 0x5af, 0x42: 0x5b0, 0x43: 0x5b1, 0x44: 0x5b2, 0x52: 0x5b5, 0x60: 0x5bc, 0x62: 0x5be, 0x6c: 0x5bf,
    0x75: 0x5c1, 0x77: 0x5c3, 0x79: 0x5c5, 0x7a: 0x5c4, 0x7b: 0x5c6, 0x7d: 0x5c7, 0x7e: 0x5c8,
    0x80: 0x5c9, 0x81: 0x5ca, 0x82: 0x5cb, 0x83: 0x5cc, 0x84: 0x5cd, 0x85: 0x5ce, 0x86: 0x5cf, 0x87: 0x5d0,
    0x89: 0x5d1, 0x8a: 0x5d2, 0x8e: 0xa5a8, 0x8f: 0xa5c6, 0x90: 0x5d3, 0x92: 0x5d4, 0x94: 0x5d5, 0x95: 0x5d6,
    0x97: 0x5d7, 0xa0: 0x5d8, 0xa1: 0x5d9, 0xa2: 0x5da, 0xa3: 0x5db, 0xa4: 0x5dc, 0xa5: 0x5dd,
    0xb6: 0x600, 0xb7: 0x601, 0xb8: 0x7e28, 0xbd: 0x5de, 0xbe: 0x5df, 0xbf: 0x5e0, 0xc0: 0x5e1, 0xc1: 0x5e2,
    0xc2: 0x5e3, 0xc7: 0x5e6, 0xcd: 0x5e4, 0xce: 0x5e5, 0xcf: 0x5e8, 0xd0: 0x5e9, 0xd1: 0x5ea, 0xd4: 0x5eb,
    0xda: 0x5ec, 0xe3: 0xa623, 0xe4: 0x407,
  };

  /** Messages only TSL has. */
  static readonly FEEDBACK_TLK_TSL: Readonly<Record<number, number>> = {
    0xe5: 0xbb79, 0xe8: 0x1cb56, 0xeb: 0x1fe1f,
  };

  /** First and last of the numbers that read as string 0. Any other unknown number says nothing. */
  static readonly FEEDBACK_WITHOUT_TEXT: readonly (readonly [number, number])[] = [
    [0x02, 0x05], [0x08, 0x09], [0x0c, 0x0c], [0x11, 0x14], [0x16, 0x16], [0x20, 0x25], [0x27, 0x2b], [0x2d, 0x30],
    [0x34, 0x34], [0x36, 0x39], [0x3d, 0x3d], [0x41, 0x41], [0x45, 0x48], [0x4a, 0x51], [0x61, 0x61], [0x63, 0x67],
    [0x6a, 0x6b], [0x76, 0x76], [0x78, 0x78], [0x7c, 0x7c], [0x7f, 0x7f], [0x88, 0x88], [0x8b, 0x8d], [0x91, 0x91],
    [0x93, 0x93], [0x96, 0x96], [0x98, 0x98], [0xba, 0xbc], [0xc4, 0xc5], [0xc8, 0xca], [0xd2, 0xd3], [0xd5, 0xd9],
    [0xdb, 0xe2],
  ];

  /** Messages about fights, which TSL keeps in its combat list. */
  static isCombatFeedback(id: number): boolean {
    return id === 0x3e || id === 0x44 || (id >= 0x7d && id <= 0x8d) || (id >= 0x90 && id <= 0x92) ||
      id === 0xdf || id === 0xe3 || id === 0xe4;
  }

  /**
   * A skill check by the creature the player controls. Nobody else's is told.
   * `target` is the lock or mine it was made on: a check on one also shows
   * its outcome in place of its name.
   */
  static BroadcastSkillData(data: {
    creature?: GameObject;
    target?: GameObject;
    /** Talk table name of the skill behind the rank, when it is not the check's own. */
    rankName?: number;
    skillBroadcastId: number;
    roll: number;
    rank: number;
    dc: number;
    autoFlag: number;
    result: SkillCheckResult;
  }){
    if(!data.creature || data.creature !== GameState.PartyManager.getCurrentPlayer()) return;
    if(data.result !== SkillCheckResult.IMPOSSIBLE){
      postLogLine(skillCheckLine(data.creature, {
        skill: data.skillBroadcastId,
        rankName: data.rankName ?? data.skillBroadcastId,
        roll: data.roll,
        rank: data.rank,
        dc: data.dc,
        succeeded: data.result === SkillCheckResult.SUCCESS || data.result === SkillCheckResult.OWN_MINE,
      }));
    }
    const outcome = this.skillCheckFloaty(data.skillBroadcastId, data.result);
    if(!data.target || !outcome) return;
    const full = `${tlkText(data.skillBroadcastId)} *${outcome}*`;
    const text = full.length > SKILL_FLOATY_MAX_LENGTH ? `*${outcome}*` : full;
    this.setTargetText(data.target, text);
  }

  /** The word shown for a lock or a mine after a check on it, if any. */
  private static skillCheckFloaty(skill: number, result: SkillCheckResult): string {
    const mine = skill === SkillCheckName.DISABLE_MINE || skill === SkillCheckName.RECOVER_MINE;
    const setMine = skill === SkillCheckName.SET_MINE && GameState.GameKey === GameEngineType.TSL;
    const lock = skill === SkillCheckName.SECURITY;
    switch(result){
      case SkillCheckResult.FAILURE: return lock || mine || setMine ? tlkText(0x571) : '';
      case SkillCheckResult.SUCCESS: return mine ? tlkText(0x570) : '';
      case SkillCheckResult.SKILL_TOO_LOW: return lock || mine || setMine ? tlkText(0x5ef) : '';
      case SkillCheckResult.IMPOSSIBLE: return lock ? tlkText(0x55a) : '';
      default: return '';
    }
  }

  /**
   * Add one of the games' numbered messages.
   * @param customs what goes in the blanks of its text
   */
  static SendFeedbackMessage(feedbackId: number, customs: string[] = []){
    const isTSL = GameState.GameKey === GameEngineType.TSL;
    let strRef = this.FEEDBACK_TLK[feedbackId] ?? (isTSL ? this.FEEDBACK_TLK_TSL[feedbackId] : undefined);
    if(strRef === undefined){
      if(!this.FEEDBACK_WITHOUT_TEXT.some(([first, last]) => feedbackId >= first && feedbackId <= last)) return;
      strRef = 0;
    }
    let text = formatTlkWithCustoms(strRef, customs);
    // The quest's name follows the text, which has no blank for it.
    if(feedbackId === FEEDBACK_JOURNAL_UPDATED && customs[0]) text += ` ${customs[0]}`;
    postLogLine(text, { combat: this.isCombatFeedback(feedbackId) });
  }

  static readonly targetTexts = new Map<GameObject, { text: string; seconds: number }>();

  private static setTargetText(target: GameObject, text: string){
    if(text) this.targetTexts.set(target, { text, seconds: TARGET_TEXT_SECONDS });
  }

  /** The text shown in place of an object's name, if one is. */
  static getTargetText(target: GameObject): string | undefined {
    return this.targetTexts.get(target)?.text;
  }

  /** Runs with the game's own time, so a pause holds the texts. */
  static updateTargetTexts(delta: number){
    for(const [target, entry] of this.targetTexts){
      entry.seconds -= delta;
      if(entry.seconds <= 0 || target.destroyed) this.targetTexts.delete(target);
    }
  }

  /** "This object is locked." in the log, and "Locked" in place of its name. */
  static SendLockedMessage(target: GameObject){
    this.SendFeedbackMessage(0xd);
    this.setTargetText(target, tlkText(0x59f));
  }

  /**
   * Show a row of feedbacktext.2da in place of an object's name: 0 Resisted,
   * 1 Immune, 2 Saved. It shows even with floating numbers off, and is not logged.
   */
  static DisplayFeedBackText(target: GameObject | undefined, textConstant: number){
    if(!target) return;
    const row = GameState.TwoDAManager.datatables.get('feedbacktext')?.rows?.[textConstant];
    if(!row) return;
    const strRef = parseInt(String(row.strref ?? ''), 10) || 0;
    const text = strRef > 0 ? tlkText(strRef) : 'BAD STRREF';
    this.setTargetText(target, text);
  }

  /**
   * FloatingTextStrRefOnCreature / FloatingTextStringOnCreature (simplified).
   * Floaty above the creature and Messages-buffer line.
   */
  static FloatingTextOnCreature(
    text: string,
    creature: GameObject | undefined,
    _broadcastToFaction: boolean = false,
    color: FeebackMessageColor = FeebackMessageColor.INFO,
  ){
    if(!creature || !text) return;

    if(this.GetFeedbackTypeEnabled(FeedbackOption.FloatingNumbers)){
      TextSprite3D.CreateOnObject(creature, text, TextSprite3DType.INFORMATION, 1500);
    }
    this.AddMessage(text, color);
  }

  static FloatingTextStrRefOnCreature(
    strRef: number,
    creature: GameObject | undefined,
    broadcastToFaction: boolean = false,
    customs: string[] = [],
  ){
    const text = formatTlkWithCustoms(strRef, customs);
    this.FloatingTextOnCreature(text, creature, broadcastToFaction);
  }

  /** SuppressStatusSummaryEntry — replace, do not accumulate. */
  static SuppressStatusSummaryEntry(count: number){
    GameState.StatusSummaryManager?.Suppress(count);
  }

  static ClearEntries(){
    FeedbackMessageManager.Entries = [];
  }

  static GetFeedbackTypeEnabled(type: FeedbackOption){
    switch(type){
      case FeedbackOption.HideUnequippable:
        return this.FeedbackOptions.HideUnequippable;
      case FeedbackOption.TutorialPopups:
        return this.FeedbackOptions.TutorialPopups;
      case FeedbackOption.Subtitles:
        return this.FeedbackOptions.Subtitles;
      case FeedbackOption.MiniMap:
        return this.FeedbackOptions.MiniMap;
      case FeedbackOption.FloatingNumbers:
        return this.FeedbackOptions.FloatingNumbers;
      case FeedbackOption.StatusSummary:
        return this.FeedbackOptions.StatusSummary;
      case FeedbackOption.HideQuickMenuButtons:
        return this.FeedbackOptions.HideQuickMenuButtons;
      case FeedbackOption.UseSmallFonts:
        return this.FeedbackOptions.UseSmallFonts;
      case FeedbackOption.EnableToolTips:
        return this.FeedbackOptions.EnableToolTips;
    }
    return false;
  }

  static SetFeedbackTypeEnabled(type: FeedbackOption, value: boolean){
    switch(type){
      case FeedbackOption.HideUnequippable:
        this.FeedbackOptions.HideUnequippable = value;
      break;
      case FeedbackOption.TutorialPopups:
        this.FeedbackOptions.TutorialPopups = value;
      break;
      case FeedbackOption.Subtitles:
        this.FeedbackOptions.Subtitles = value;
      break;
      case FeedbackOption.MiniMap:
        this.FeedbackOptions.MiniMap = value;
        // OnMiniMap → InitializeMap
        GameState.MenuManager?.InGameOverlay?.updateMiniMapVisibility?.();
      break;
      case FeedbackOption.FloatingNumbers:
        this.FeedbackOptions.FloatingNumbers = value;
      break;
      case FeedbackOption.StatusSummary:
        this.FeedbackOptions.StatusSummary = value;
      break;
      case FeedbackOption.HideQuickMenuButtons:
        this.FeedbackOptions.HideQuickMenuButtons = value;
      break;
      case FeedbackOption.UseSmallFonts:
        this.FeedbackOptions.UseSmallFonts = value;
        GameState.MenuManager?.updateFontSizes?.();
      break;
      case FeedbackOption.EnableToolTips:
        this.FeedbackOptions.EnableToolTips = value;
      break;
    }
  }

}
