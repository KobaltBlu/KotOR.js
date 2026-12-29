/**
 * Status Summary state: what changed since the summary was last shown
 * (journal, credits, XP, alignment, items, influence, Force points) and which
 * notification sounds are waiting to play.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file StatusSummary.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { GFFField } from "@core/resource/GFFField";
import type { GFFStruct } from "@core/resource/GFFStruct";

/** UpdateStatus ids. */
export enum StatusUpdate {
  JOURNAL = 0,
  CREDITS = 1,
  XP = 2,
  STEALTH_XP = 3,
  DARK_SIDE = 4,
  LIGHT_SIDE = 5,
  ITEM_RECEIVED = 7,
  ITEM_LOST = 8,
  INFLUENCE_GAINED = 9,
  INFLUENCE_LOST = 10,
  MAX_FP_GAINED = 11,
  MAX_FP_LOST = 12,
  LEVEL_UP_SOUND = 100,
  NEW_QUEST_SOUND = 101,
  QUEST_COMPLETE_SOUND = 102,
}

/** Panel rows, top to bottom. */
export enum StatusRow {
  JOURNAL = 0,
  CREDITS = 1,
  XP = 2,
  STEALTH_XP = 3,
  DARK_SIDE = 4,
  LIGHT_SIDE = 5,
  NET_SHIFT = 6,
  ITEM_RECEIVED = 7,
  ITEM_LOST = 8,
  INFLUENCE_GAINED = 9,
  INFLUENCE_LOST = 10,
  MAX_FP_GAINED = 11,
  MAX_FP_LOST = 12,
}

export const STATUS_ROW_COUNT = 13;

/** Flag bits. */
export const SS_DISPLAY_PENDING = 0x001;
export const SS_SOUND_PENDING = 0x002;
export const SS_ITEM_RECEIVED = 0x004;
export const SS_ITEM_LOST = 0x008;
export const SS_JOURNAL = 0x010;
export const SS_LEVEL_UP_SOUND = 0x020;
export const SS_NEW_QUEST_SOUND = 0x040;
export const SS_COMPLETE_SOUND = 0x080;
export const SS_DARK_ALIGN_SOUND = 0x100;
export const SS_LIGHT_ALIGN_SOUND = 0x200;
export const SS_CREDITS_NET = 0x400;
/** Bits cleared when the summary has been shown. */
const SS_RESET_MASK = 0x7ff;

/** The saved flags, one field each; the marked ones are only TSL's. */
const SAVED_FLAGS: readonly (readonly [string, number, boolean?])[] = [
  ['DISPLAYSPENDING', SS_DISPLAY_PENDING],
  ['ITEMRECEIVED', SS_ITEM_RECEIVED],
  ['ITEMLOST', SS_ITEM_LOST],
  ['JOURNAL', SS_JOURNAL],
  ['CREDITSNET', SS_CREDITS_NET],
  ['SOUNDPENDING', SS_SOUND_PENDING],
  ['LEVELUPSOUND', SS_LEVEL_UP_SOUND],
  ['NEWQUESTSOUND', SS_NEW_QUEST_SOUND],
  ['COMPLETESOUND', SS_COMPLETE_SOUND],
  ['DARKALIGNSOUND', SS_DARK_ALIGN_SOUND, true],
  ['LIGHTALIGNSOUND', SS_LIGHT_ALIGN_SOUND, true],
];

/** guisounds.2da rows. */
export const GUI_SOUND_LEVEL_UP = 12;
export const GUI_SOUND_NEW_QUEST = 13;
export const GUI_SOUND_QUEST_COMPLETE = 14;
export const GUI_SOUND_DARK_SIDE = 17;
export const GUI_SOUND_LIGHT_SIDE = 18;

/** visualeffects.2da rows played on the player with an alignment shift. */
export const VFX_IMP_DARK_SIDE = 9014;
export const VFX_IMP_LIGHT_SIDE = 9015;

/** Talk-table strings. */
export const TLK_CREDITS_RECEIVED = 0xa5c5;
export const TLK_CREDITS_LOST = 0xa683;
export const TLK_NET_CHANGE = 0xbb3d;
export const TLK_XP_RECEIVED = 0xa5c6;
export const TLK_STEALTH_XP_RECEIVED = 0xa5c7;
export const TLK_NET_DARK_SHIFT = 0xbb3e;
export const TLK_NET_LIGHT_SHIFT = 0xbb3f;
export const TLK_ITEMS_RECEIVED = 0xa5ca;
export const TLK_INFLUENCE_GAINED = 0xbddf;
export const TLK_INFLUENCE_LOST = 0xbde0;
/** Companion names for the influence rows, by NPC slot. */
export const TLK_INFLUENCE_NAMES = [
  0xbd07, 0x18e9d, 0xc130, 0xbd08, 0x18e9e, 0x6c76,
  0x18ea0, 0x18ea1, 0x564f, 0xbd00, 0x18e9f, 0xbd09,
];

/** A row to show: `text` replaces the layout's text when set. */
export interface StatusSummaryRow {
  row: StatusRow;
  text?: string;
}

export type StatusText = (strRef: number, token?: string) => string;

export class StatusSummaryState {
  flags = 0;
  /** Accumulated light and dark shift points (each wraps at a byte). */
  lightShift = 0;
  darkShift = 0;
  credits = 0;
  xp = 0;
  stealthXp = 0;
  /** Further updates to ignore (SuppressStatusSummaryEntry). */
  suppressed = 0;
  influenceGained = 0;
  influenceLost = 0;
  maxFpGained = 0;
  maxFpLost = 0;
  /** Names of the items the party received. */
  itemsReceived: string[] = [];

  /** Something waits to be shown or played. */
  get pending(): boolean {
    return (this.flags & (SS_DISPLAY_PENDING | SS_SOUND_PENDING)) !== 0;
  }

  /** There is something for the panel itself. */
  get displayPending(): boolean {
    return (this.flags & SS_DISPLAY_PENDING) !== 0;
  }

  update(type: number, value: number = 0){
    if(this.suppressed > 0){
      this.suppressed--;
      return;
    }
    value = value | 0;
    switch(type){
      case StatusUpdate.JOURNAL:
        this.flags |= SS_JOURNAL | SS_DISPLAY_PENDING;
        break;
      case StatusUpdate.CREDITS:
        if(!value) return;
        // A gain after a loss (or a loss after a gain) is a net change.
        if((this.credits > 0 && value < 0) || (this.credits < 0 && value > 0)){
          this.flags |= SS_CREDITS_NET;
        }
        this.credits += value;
        this.flags |= SS_DISPLAY_PENDING;
        break;
      case StatusUpdate.XP:
        if(!value) return;
        this.xp += value;
        this.flags |= SS_DISPLAY_PENDING;
        break;
      case StatusUpdate.STEALTH_XP:
        if(!value) return;
        this.stealthXp += value;
        this.flags |= SS_DISPLAY_PENDING;
        break;
      case StatusUpdate.DARK_SIDE:
      case StatusUpdate.LIGHT_SIDE:
        this.shiftAlignment(value);
        break;
      case StatusUpdate.ITEM_RECEIVED:
        this.flags |= SS_ITEM_RECEIVED | SS_DISPLAY_PENDING;
        break;
      case StatusUpdate.ITEM_LOST:
        this.flags |= SS_ITEM_LOST | SS_DISPLAY_PENDING;
        break;
      case StatusUpdate.INFLUENCE_GAINED:
        this.influenceGained |= 1 << (value & 31);
        this.flags |= SS_DISPLAY_PENDING;
        break;
      case StatusUpdate.INFLUENCE_LOST:
        this.influenceLost |= 1 << (value & 31);
        this.flags |= SS_DISPLAY_PENDING;
        break;
      case StatusUpdate.MAX_FP_GAINED:
        this.maxFpGained += value;
        this.flags |= SS_DISPLAY_PENDING;
        break;
      case StatusUpdate.MAX_FP_LOST:
        this.maxFpLost += value;
        this.flags |= SS_DISPLAY_PENDING;
        break;
      case StatusUpdate.LEVEL_UP_SOUND:
        this.flags |= SS_LEVEL_UP_SOUND | SS_SOUND_PENDING;
        break;
      case StatusUpdate.NEW_QUEST_SOUND:
        this.flags |= SS_NEW_QUEST_SOUND | SS_SOUND_PENDING;
        break;
      case StatusUpdate.QUEST_COMPLETE_SOUND:
        this.flags |= SS_COMPLETE_SOUND | SS_SOUND_PENDING;
        break;
    }
  }

  /** Positive points are light side, negative dark side; the larger total picks the sound. */
  private shiftAlignment(value: number){
    if(!value) return;
    if(value > 0){
      this.lightShift = (this.lightShift + value) & 0xff;
    }else{
      this.darkShift = (this.darkShift - value) & 0xff;
    }
    let flags = this.flags & ~(SS_DARK_ALIGN_SOUND | SS_LIGHT_ALIGN_SOUND);
    if(this.lightShift === this.darkShift){
      // Even: no alignment sound, and no sound left pending unless another one is.
      if(!(this.flags & (SS_LEVEL_UP_SOUND | SS_NEW_QUEST_SOUND | SS_COMPLETE_SOUND))){
        flags &= ~SS_SOUND_PENDING;
      }
    }else{
      flags &= ~SS_SOUND_PENDING;
      flags |= SS_SOUND_PENDING | (this.darkShift < this.lightShift ? SS_LIGHT_ALIGN_SOUND : SS_DARK_ALIGN_SOUND);
    }
    this.flags = flags | SS_DISPLAY_PENDING;
  }

  /** The sounds waiting to play, as guisounds.2da rows. */
  pendingSounds(): number[] {
    const sounds: number[] = [];
    if(this.flags & SS_LEVEL_UP_SOUND) sounds.push(GUI_SOUND_LEVEL_UP);
    if(this.flags & SS_NEW_QUEST_SOUND) sounds.push(GUI_SOUND_NEW_QUEST);
    if(this.flags & SS_COMPLETE_SOUND) sounds.push(GUI_SOUND_QUEST_COMPLETE);
    if(this.flags & SS_DARK_ALIGN_SOUND) sounds.push(GUI_SOUND_DARK_SIDE);
    if(this.flags & SS_LIGHT_ALIGN_SOUND) sounds.push(GUI_SOUND_LIGHT_SIDE);
    return sounds;
  }

  /** The alignment visual for the player, if a shift is waiting. */
  pendingAlignmentVfx(): number | undefined {
    if(this.flags & SS_DARK_ALIGN_SOUND) return VFX_IMP_DARK_SIDE;
    if(this.flags & SS_LIGHT_ALIGN_SOUND) return VFX_IMP_LIGHT_SIDE;
    return undefined;
  }

  /** Alignment sounds play once. */
  clearAlignmentSounds(){
    this.flags &= ~(SS_DARK_ALIGN_SOUND | SS_LIGHT_ALIGN_SOUND);
  }

  /** The rows that have something to report, with their text. */
  rows(text: StatusText): StatusSummaryRow[] {
    const rows: StatusSummaryRow[] = [];

    if(this.flags & SS_JOURNAL) rows.push({ row: StatusRow.JOURNAL });

    if(this.credits !== 0 || (this.flags & SS_CREDITS_NET)){
      let credits = this.credits >= 0
        ? text(TLK_CREDITS_RECEIVED, String(this.credits))
        : text(TLK_CREDITS_LOST, String(-this.credits));
      if(this.flags & SS_CREDITS_NET) credits = text(TLK_NET_CHANGE) + credits;
      rows.push({ row: StatusRow.CREDITS, text: credits });
    }

    if(this.xp) rows.push({ row: StatusRow.XP, text: text(TLK_XP_RECEIVED, String(this.xp)) });
    if(this.stealthXp) rows.push({ row: StatusRow.STEALTH_XP, text: text(TLK_STEALTH_XP_RECEIVED, String(this.stealthXp)) });
    if(this.darkShift) rows.push({ row: StatusRow.DARK_SIDE });
    if(this.lightShift) rows.push({ row: StatusRow.LIGHT_SIDE });
    if(this.lightShift && this.darkShift && this.lightShift !== this.darkShift){
      rows.push({
        row: StatusRow.NET_SHIFT,
        text: text(this.darkShift < this.lightShift ? TLK_NET_LIGHT_SHIFT : TLK_NET_DARK_SHIFT),
      });
    }

    if(this.itemsReceived.length){
      const list = this.itemsReceived.map((name) => `${name}\n`).join('');
      rows.push({ row: StatusRow.ITEM_RECEIVED, text: text(TLK_ITEMS_RECEIVED, list) });
    }else if(this.flags & SS_ITEM_RECEIVED){
      rows.push({ row: StatusRow.ITEM_RECEIVED });
    }
    if(this.flags & SS_ITEM_LOST) rows.push({ row: StatusRow.ITEM_LOST });

    const influence = (mask: number, strRef: number) => {
      const names: string[] = [];
      for(let i = 0; i < TLK_INFLUENCE_NAMES.length; i++){
        if(mask & (1 << i)) names.push(text(TLK_INFLUENCE_NAMES[i]));
      }
      return text(strRef, names.join(', '));
    };
    if(this.influenceGained) rows.push({ row: StatusRow.INFLUENCE_GAINED, text: influence(this.influenceGained, TLK_INFLUENCE_GAINED) });
    if(this.influenceLost) rows.push({ row: StatusRow.INFLUENCE_LOST, text: influence(this.influenceLost, TLK_INFLUENCE_LOST) });
    if(this.maxFpGained) rows.push({ row: StatusRow.MAX_FP_GAINED });
    if(this.maxFpLost) rows.push({ row: StatusRow.MAX_FP_LOST });

    return rows;
  }

  /**
   * Write what is waiting to be shown. The names of items received are not
   * kept, and K1 has no alignment sounds, influence or Force point rows.
   */
  save(struct: GFFStruct, isTSL = true){
    const add = (type: GFFDataType, label: string, value: number) => {
      struct.addField(new GFFField(type, label)).setValue(value);
    };
    for(const [label, flag, onlyTSL] of SAVED_FLAGS){
      if(onlyTSL && !isTSL) continue;
      add(GFFDataType.BYTE, label, this.flags & flag ? 1 : 0);
    }
    add(GFFDataType.BYTE, 'LIGHTSHIFT', this.lightShift);
    add(GFFDataType.BYTE, 'DARKSHIFT', this.darkShift);
    add(GFFDataType.INT, 'CREDITS', this.credits);
    add(GFFDataType.INT, 'XP', this.xp);
    add(GFFDataType.INT, 'STEALTHXP', this.stealthXp);
    add(GFFDataType.INT, 'SUPPRESSED', this.suppressed);
    if(!isTSL) return;
    add(GFFDataType.INT, 'INFGAIN', this.influenceGained);
    add(GFFDataType.INT, 'INFLOST', this.influenceLost);
    add(GFFDataType.INT, 'MAXFPGAIN', this.maxFpGained);
    add(GFFDataType.INT, 'MAXFPLOST', this.maxFpLost);
  }

  /** Read back what was waiting to be shown; fields a save lacks read as nothing. */
  load(struct: GFFStruct){
    const read = (label: string) => struct.hasField(label) ? Number(struct.getFieldByLabel(label).getValue()) | 0 : 0;
    this.flags = 0;
    for(const [label, flag] of SAVED_FLAGS){
      if(read(label)) this.flags |= flag;
    }
    this.lightShift = read('LIGHTSHIFT');
    this.darkShift = read('DARKSHIFT');
    this.credits = read('CREDITS');
    this.xp = read('XP');
    this.stealthXp = read('STEALTHXP');
    this.suppressed = read('SUPPRESSED');
    this.influenceGained = read('INFGAIN');
    this.influenceLost = read('INFLOST');
    this.maxFpGained = read('MAXFPGAIN');
    this.maxFpLost = read('MAXFPLOST');
    this.itemsReceived = [];
  }

  /** Everything has been shown: start over (the suppression count carries on). */
  reset(){
    this.flags &= ~SS_RESET_MASK;
    this.lightShift = 0;
    this.darkShift = 0;
    this.credits = 0;
    this.xp = 0;
    this.stealthXp = 0;
    this.influenceGained = 0;
    this.influenceLost = 0;
    this.maxFpGained = 0;
    this.maxFpLost = 0;
    this.itemsReceived = [];
  }
}
