/**
 * Border / highlight colours of an inventory or equip list row.
 *
 * Equip list rows the creature can't use (canUse 2 = can't equip, 3 = weapon
 * style conflict) are red, border and highlight alike. Inventory rows holding
 * a newly acquired item are purple (orange in TSL), the border at half alpha.
 * TSL gives its other inventory, equip, container and skill rows a dark teal
 * border, its store rows a dark brown one and a pale highlight, and its
 * workbench and lab station rows blue ones and blue text, or olive where they
 * can't be used. Everything else keeps the row's default (blue border, yellow
 * highlight).
 */

import { GameState } from "@engine/runtime/GameState";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { TSL_CHANGED_COLOR, TSL_TEXT_PALETTE } from "@engine/gui/guiTextPalette";

export type RgbColor = { r: number; g: number; b: number };

export interface ItemRowChrome {
  border: RgbColor;
  highlight: RgbColor;
  /** Unselected border alpha. */
  borderAlpha: number;
  /** Text of a row that isn't picked, where it differs from the usual colour. */
  text?: RgbColor;
}

export type ItemRowList = 'equip' | 'inventory' | 'store' | 'upgrade' | 'container' | 'craft' | 'other';

export const ITEM_ROW_COLOR_RED: RgbColor = { r: 1, g: 0, b: 0 };
export const ITEM_ROW_COLOR_RED_TSL: RgbColor = { r: 0.74, g: 0.11, b: 0 };
const STORE_ROW_TSL: ItemRowChrome = {
  border: { r: 0.31, g: 0.25, b: 0.09 }, highlight: { r: 0.7, g: 0.7, b: 0.6 }, borderAlpha: 1,
};
const PLAIN_ROW_TSL: ItemRowChrome = {
  border: TSL_TEXT_PALETTE.selectBorder, highlight: TSL_TEXT_PALETTE.highlight, borderAlpha: 1,
};
const BLUE_TSL: RgbColor = { r: 0, g: 0.66, b: 0.98 };
const UPGRADE_ROW_TSL: ItemRowChrome = {
  border: { r: 0, g: 0.33, b: 0.5 }, highlight: BLUE_TSL, borderAlpha: 1, text: BLUE_TSL,
};
/** The party's own items in the lab station and the workbench. */
const CRAFT_OWN_ROW_TSL: ItemRowChrome = { ...UPGRADE_ROW_TSL, highlight: TSL_TEXT_PALETTE.highlight };
const UNUSABLE_UPGRADE_ROW_TSL: ItemRowChrome = {
  border: TSL_TEXT_PALETTE.disabled, highlight: TSL_TEXT_PALETTE.highlight, borderAlpha: 1,
};
export const ITEM_ROW_COLOR_PURPLE: RgbColor = { r: 0.95, g: 0, b: 0.85 };
/** Border alpha of a new item's row. */
export const ITEM_ROW_NEW_BORDER_ALPHA = 0.5;

type RowNode = {
  equipCanUse?: number;
  newItem?: unknown;
  /** A workbench upgrade that can't be fitted. */
  __upgradeLocked?: boolean;
  /** A recipe: whether the character lacks the skill for it. */
  __unusable?: boolean;
  /** GUIItemEquipped wraps the equipped item. */
  equipped?: boolean;
  node?: { newItem?: unknown };
} | null | undefined;

/** Which list a menu's LB_ITEMS is, from its GUI resref. */
export function getItemRowList(guiResRef: string | undefined): ItemRowList {
  const ref = String(guiResRef ?? '').toLowerCase();
  if (ref === 'equip' || ref === 'equip_p') return 'equip';
  if (ref === 'inventory' || ref === 'inventory_p') return 'inventory';
  if (ref === 'store' || ref === 'store_p') return 'store';
  if (/^upgrade(items|sel)?(_p)?$/.test(ref)) return 'upgrade';
  if (ref === 'container' || ref === 'container_p') return 'container';
  if (ref === 'chemical_p' || ref === 'component_p') return 'craft';
  return 'other';
}

/** Colours of a TSL row with nothing special about it; null in K1. */
export function getPlainRowChrome(): ItemRowChrome | null {
  return GameState.GameKey == GameEngineType.TSL ? PLAIN_ROW_TSL : null;
}

/** The row's colours, or null to keep its defaults. */
export function getItemRowChrome(row: RowNode, list: ItemRowList): ItemRowChrome | null {
  if (!row) return null;
  const isTsl = GameState.GameKey == GameEngineType.TSL;
  if (list === 'store') return isTsl ? STORE_ROW_TSL : null;
  if (list === 'upgrade') {
    if (!isTsl) return null;
    return row.__upgradeLocked ? UNUSABLE_UPGRADE_ROW_TSL : UPGRADE_ROW_TSL;
  }
  if (list === 'craft') {
    if (!isTsl) return null;
    if (row.__unusable === undefined) return CRAFT_OWN_ROW_TSL;
    return row.__unusable ? UNUSABLE_UPGRADE_ROW_TSL : UPGRADE_ROW_TSL;
  }
  if (list === 'equip') {
    const canUse = row.equipCanUse;
    if (canUse === 2 || canUse === 3) {
      const red = isTsl ? ITEM_ROW_COLOR_RED_TSL : ITEM_ROW_COLOR_RED;
      return { border: red, highlight: red, borderAlpha: 1 };
    }
    return getPlainRowChrome();
  }
  if (list === 'inventory') {
    const item = row.equipped && row.node ? row.node : row;
    if (item.newItem) {
      const changed = isTsl ? TSL_CHANGED_COLOR : ITEM_ROW_COLOR_PURPLE;
      return { border: changed, highlight: changed, borderAlpha: ITEM_ROW_NEW_BORDER_ALPHA };
    }
    return getPlainRowChrome();
  }
  return list === 'container' ? getPlainRowChrome() : null;
}
