/**
 * Border / highlight colours of an inventory or equip list row.
 *
 * Equip list rows the creature can't use (canUse 2 = can't equip, 3 = weapon
 * style conflict) are red, border and highlight alike. Inventory rows holding
 * a newly acquired item are purple (orange in TSL), the border at half alpha.
 * TSL gives its other inventory rows a dark teal border, its store rows a dark
 * brown one and a pale highlight, and its workbench upgrades blue ones, or
 * olive where they don't fit. Everything else keeps the row's default (blue
 * border, yellow highlight).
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
}

export type ItemRowList = 'equip' | 'inventory' | 'store' | 'upgrade' | 'other';

export const ITEM_ROW_COLOR_RED: RgbColor = { r: 1, g: 0, b: 0 };
export const ITEM_ROW_COLOR_RED_TSL: RgbColor = { r: 0.74, g: 0.11, b: 0 };
const STORE_ROW_TSL: ItemRowChrome = {
  border: { r: 0.31, g: 0.25, b: 0.09 }, highlight: { r: 0.7, g: 0.7, b: 0.6 }, borderAlpha: 1,
};
const INVENTORY_ROW_TSL: ItemRowChrome = {
  border: TSL_TEXT_PALETTE.selectBorder, highlight: TSL_TEXT_PALETTE.highlight, borderAlpha: 1,
};
const UPGRADE_ROW_TSL: ItemRowChrome = {
  border: { r: 0, g: 0.33, b: 0.5 }, highlight: { r: 0, g: 0.66, b: 0.98 }, borderAlpha: 1,
};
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
  if (ref === 'upgrade' || ref === 'upgrade_p') return 'upgrade';
  return 'other';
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
  if (list === 'equip') {
    const canUse = row.equipCanUse;
    if (canUse === 2 || canUse === 3) {
      const red = isTsl ? ITEM_ROW_COLOR_RED_TSL : ITEM_ROW_COLOR_RED;
      return { border: red, highlight: red, borderAlpha: 1 };
    }
    return null;
  }
  if (list === 'inventory') {
    const item = row.equipped && row.node ? row.node : row;
    if (item.newItem) {
      const changed = isTsl ? TSL_CHANGED_COLOR : ITEM_ROW_COLOR_PURPLE;
      return { border: changed, highlight: changed, borderAlpha: ITEM_ROW_NEW_BORDER_ALPHA };
    }
    if (isTsl) return INVENTORY_ROW_TSL;
  }
  return null;
}
