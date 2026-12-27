import type { Item } from '@engine/module/Item';
import type { ItemProperty } from '@engine/items/ItemProperty';
import { isActiveProperty } from '@engine/items/ItemProperty';

const tagOf = (item: Item) => (item.getTag?.() || '').toLowerCase();

/** -1 and the stored byte 255 both mean "none". */
const orNone = (value: number) => value == null || value === -1 ? 255 : value;

function sameProperties(a: ItemProperty[], b: ItemProperty[]): boolean {
  if(a.length !== b.length) return false;
  return a.every((prop, i) => {
    const other = b[i];
    return prop.propertyName === other.propertyName &&
      orNone(prop.subType) === orNone(other.subType) &&
      orNone(prop.costTable) === orNone(other.costTable) &&
      orNone(prop.costValue) === orNone(other.costValue) &&
      orNone(prop.param1) === orNone(other.param1) &&
      orNone(prop.param1Value) === orNone(other.param1Value) &&
      orNone(prop.usesPerDay) === orNone(other.usesPerDay) &&
      orNone(prop.upgradeType) === orNone(other.upgradeType);
  });
}

function sameName(a: any, b: any): boolean {
  if(a === b) return true;
  return a?.getRESREF?.() === b?.getRESREF?.() && a?.getValue?.() === b?.getValue?.();
}

/** Whether two items are alike in everything that lets them share a stack. */
export function isSameItem(a: Item, b: Item): boolean {
  if(!a || !b) return false;
  if(a.getBaseItemId?.() !== b.getBaseItemId?.() || tagOf(a) !== tagOf(b)) return false;
  if((a.upgrades | 0) !== (b.upgrades | 0) || (a.charges | 0) !== (b.charges | 0)) return false;
  if(!!a.plot !== !!b.plot || !!a.stolen !== !!b.stolen) return false;
  if(
    a.getModelVariation?.() !== b.getModelVariation?.() ||
    a.getBodyVariationByte?.() !== b.getBodyVariationByte?.() ||
    a.getTextureVariation?.() !== b.getTextureVariation?.()
  ) return false;
  if(!sameName(a.localizedName, b.localizedName)) return false;
  const list = (item: Item, active: boolean) =>
    (item.properties || []).filter((prop) => isActiveProperty(prop.propertyName) === active);
  return sameProperties(list(a, true), list(b, true)) && sameProperties(list(a, false), list(b, false));
}

/** An item that was taken off into a bag: itself, or the stack it joined there. */
export function findInBag(bag: Item[], item: Item): Item | undefined {
  return bag.includes(item) ? item : bag.find((held) => isSameItem(held, item));
}

/**
 * Put an item in the party's bag, which is kept in order of base item, then name.
 */
export function placeInOrder(inventory: Item[], item: Item): void {
  const kind = item.getBaseItemId();
  const nameOf = (one: Item): string => one.localizedName?.getValue?.() ?? '';
  const name = nameOf(item);
  const at = inventory.findIndex((held) => {
    const heldKind = held.getBaseItemId();
    return kind < heldKind || (kind === heldKind && name < nameOf(held));
  });
  inventory.splice(at < 0 ? inventory.length : at, 0, item);
}

/** A store's stock as it opens: dearest first, equal prices as listed. */
export function sortStock(stock: Item[]): void {
  stock.sort((a, b) => b.getGoldPieceValue() - a.getGoldPieceValue());
}

/**
 * Put a newly arrived item on a store's shelf. One at least as dear as the
 * first goes in front. Any other goes just ahead of the last item that costs
 * more, which is where both games put it.
 */
export function placeInStock(stock: Item[], item: Item): void {
  const cost = item.getGoldPieceValue();
  let at = 0;
  if(stock.length && cost < stock[0].getGoldPieceValue()){
    at = stock.length - 1;
    while(at > 0 && stock[at].getGoldPieceValue() <= cost) at--;
  }
  stock.splice(at, 0, item);
}

/**
 * Put as much of `item` as fits onto the stacks in `inventory` that match it.
 * Returns the stack that took the last of it, or undefined when some is left
 * over, still counted by `item`, and needs a place of its own.
 */
export function stackOnto(inventory: Item[], item: Item): Item | undefined {
  const maxStack = (item.baseItem?.stacking | 0) || 1;
  for(const held of inventory){
    if(held === item || !isSameItem(held, item)) continue;
    const total = (held.getStackSize() | 0) + (item.getStackSize() | 0);
    if(total <= maxStack){
      held.setStackSize(total);
      return held;
    }
    held.setStackSize(maxStack);
    item.setStackSize(total - maxStack);
  }
  return undefined;
}
