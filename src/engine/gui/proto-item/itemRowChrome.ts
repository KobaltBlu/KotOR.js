/**
 * Border / highlight colours of an inventory or equip list row.
 *
 * Equip list rows the creature can't use (canUse 2 = can't equip, 3 = weapon
 * style conflict) are red, border and highlight alike. Inventory rows holding
 * a newly acquired item are purple, the border at half alpha. TSL's store rows
 * have a dark brown border and a pale highlight. Everything else keeps the
 * row's default (blue border, yellow highlight).
 */

import { GameState } from "@engine/runtime/GameState";
import { GameEngineType } from "@core/enums/engine/GameEngineType";

export type RgbColor = { r: number; g: number; b: number };

export interface ItemRowChrome {
  border: RgbColor;
  highlight: RgbColor;
  /** Unselected border alpha. */
  borderAlpha: number;
}

export type ItemRowList = 'equip' | 'inventory' | 'store' | 'other';

export const ITEM_ROW_COLOR_RED: RgbColor = { r: 1, g: 0, b: 0 };
export const ITEM_ROW_COLOR_RED_TSL: RgbColor = { r: 0.74, g: 0.11, b: 0 };
const STORE_ROW_TSL: ItemRowChrome = {
  border: { r: 0.31, g: 0.25, b: 0.09 }, highlight: { r: 0.7, g: 0.7, b: 0.6 }, borderAlpha: 1,
};
export const ITEM_ROW_COLOR_PURPLE: RgbColor = { r: 0.95, g: 0, b: 0.85 };
/** Border alpha of a new item's row. */
export const ITEM_ROW_NEW_BORDER_ALPHA = 0.5;

type RowNode = {
  equipCanUse?: number;
  newItem?: unknown;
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
  return 'other';
}

/** The row's colours, or null to keep its defaults. */
export function getItemRowChrome(row: RowNode, list: ItemRowList): ItemRowChrome | null {
  if (!row) return null;
  const isTsl = GameState.GameKey == GameEngineType.TSL;
  if (list === 'store') return isTsl ? STORE_ROW_TSL : null;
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
      return { border: ITEM_ROW_COLOR_PURPLE, highlight: ITEM_ROW_COLOR_PURPLE, borderAlpha: ITEM_ROW_NEW_BORDER_ALPHA };
    }
  }
  return null;
}
