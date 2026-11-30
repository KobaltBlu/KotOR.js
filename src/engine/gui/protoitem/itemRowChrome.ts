/**
 * Border / highlight colours of an inventory or equip list row.
 *
 * Equip list rows the creature can't use (canUse 2 = can't equip, 3 = weapon
 * style conflict) are red, border and highlight alike. Inventory rows holding
 * a newly acquired item are purple, the border at half alpha. Everything else
 * keeps the row's default (blue border, yellow highlight).
 */

export type RgbColor = { r: number; g: number; b: number };

export interface ItemRowChrome {
  border: RgbColor;
  highlight: RgbColor;
  /** Unselected border alpha. */
  borderAlpha: number;
}

export type ItemRowList = 'equip' | 'inventory' | 'other';

export const ITEM_ROW_COLOR_RED: RgbColor = { r: 1, g: 0, b: 0 };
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
  return 'other';
}

/** The row's colours, or null to keep its defaults. */
export function getItemRowChrome(row: RowNode, list: ItemRowList): ItemRowChrome | null {
  if (!row) return null;
  if (list === 'equip') {
    const canUse = row.equipCanUse;
    if (canUse === 2 || canUse === 3) {
      return { border: ITEM_ROW_COLOR_RED, highlight: ITEM_ROW_COLOR_RED, borderAlpha: 1 };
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
