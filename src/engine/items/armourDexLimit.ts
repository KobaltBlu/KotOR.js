import { ModuleItemProperty } from '@core/enums/module/ModuleItemProperty';

interface DexLimitItem {
  baseItem?: { dexBonus?: number };
  properties?: { propertyName?: number; costValue?: number; isUseable?: () => boolean }[];
}

/**
 * The most Dexterity bonus an item lets its wearer use, or undefined when it
 * sets no limit. TSL's "maximum Dexterity bonus" properties raise the limit.
 */
export function armourDexLimit(item: DexLimitItem | null | undefined): number | undefined {
  const base = item?.baseItem?.dexBonus;
  if(typeof base !== 'number' || base < 0 || base === 0xff) return undefined;
  let limit = base;
  for(const property of item!.properties || []){
    if(property?.propertyName !== ModuleItemProperty.DexBonusMax || !property.isUseable?.()) continue;
    limit += property.costValue | 0;
  }
  return limit;
}
