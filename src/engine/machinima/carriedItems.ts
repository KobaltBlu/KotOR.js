import { ModuleItemProperty } from "@core/enums/module/ModuleItemProperty";

/**
 * The items someone carries that they can use: a grenade, a medpac, a mine.
 * Party members share the party's inventory.
 *
 * @file carriedItems.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** What an item can do when it is used, rather than worn or wielded. */
const USES = [
  ModuleItemProperty.CastSpell, ModuleItemProperty.ThievesTools, ModuleItemProperty.Trap,
  ModuleItemProperty.Droid_Repair_Kit, ModuleItemProperty.Computer_Spike,
];

const carried = (creature: any): any[] => creature?.getInventory?.() ?? creature?.inventory ?? [];
const lower = (value: unknown) => String(value ?? '').trim().toLowerCase();

export function canUseItem(item: any): boolean {
  return (item?.properties ?? []).some((p: any) => p?.isUseable?.() && USES.some((use) => p.is(use)));
}

/** An item `creature` carries, by tag or resref; one that can be used comes first. */
export function findCarriedItem(creature: any, name: string): any {
  const key = lower(name);
  if (!key) return undefined;
  const found = carried(creature).filter((item) =>
    [item?.getTag?.(), item?.getInventoryRes?.(), item?.getEquippedRes?.(), item?.getTemplateResRef?.()].some((n) => lower(n) === key));
  return found.find(canUseItem) ?? found[0];
}

export interface CarriedItem { tag: string; name: string; count: number }

/** What `creature` carries and can use, by name. */
export function usableItems(creature: any): CarriedItem[] {
  const items = new Map<string, CarriedItem>();
  for (const item of carried(creature)) {
    const tag = String(item?.getTag?.() ?? '');
    if (!tag || !canUseItem(item)) continue;
    const count = item.getStackSize?.() || 1;
    const known = items.get(lower(tag));
    if (known) known.count += count;
    else items.set(lower(tag), { tag, name: item.getName?.() || tag, count });
  }
  return [...items.values()].sort((a, b) => a.name.localeCompare(b.name));
}
