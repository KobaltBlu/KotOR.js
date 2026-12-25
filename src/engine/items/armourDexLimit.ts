import { ModuleItemProperty } from '@core/enums/module/ModuleItemProperty';

interface DexLimitItem {
  baseItem?: { dexBonus?: number; baseAC?: number; modelType?: number };
  properties?: { propertyName?: number; costValue?: number; isUseable?: () => boolean }[];
}

/** TSL: how far an item's "maximum Dexterity bonus" properties raise its limit. */
function dexLimitRaise(item: DexLimitItem): number {
  let raise = 0;
  for(const property of item.properties || []){
    if(property?.propertyName !== ModuleItemProperty.DexBonusMax || !property.isUseable?.()) continue;
    raise += property.costValue | 0;
  }
  return raise;
}

const baseLimit = (item: DexLimitItem): number | undefined => {
  const limit = item.baseItem?.dexBonus;
  return typeof limit === 'number' && limit >= 0 && limit !== 0xff ? limit : undefined;
};

/**
 * The most Dexterity bonus the worn body item allows, or undefined when it sets
 * no limit. Only armour with a Defense of its own does: robes, clothes and
 * droid plating never limit Dexterity.
 */
export function armourDexLimit(item: DexLimitItem | null | undefined): number | undefined {
  const base = item?.baseItem;
  if(!base || base.modelType !== 1 || !(base.baseAC > 0)) return undefined;
  const limit = baseLimit(item);
  return limit === undefined ? undefined : limit + dexLimitRaise(item);
}

/** The limit an item's description states; it is listed even where it has no effect. */
export function describedDexLimit(item: DexLimitItem): number | undefined {
  return baseLimit(item) === undefined ? (dexLimitRaise(item) || undefined) : baseLimit(item) + dexLimitRaise(item);
}
