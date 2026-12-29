import { Vector3 } from "@math";
import { GameObject } from "@engine/module/game-object/GameObject";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import type { Creature } from "@engine/module/creature/Creature";
import { BaseItem } from "@engine/items/BaseItem";
import { EffectDisguise } from "@engine/effects/EffectDisguise";
import { WeaponWield } from "@core/enums/combat/WeaponWield";
import { WeaponType } from "@core/enums/combat/WeaponType";
import { WeaponSize } from "@core/enums/combat/WeaponSize";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { ModuleItemProperty } from "@core/enums/module/ModuleItemProperty";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { GFFField } from "@core/resource/GFFField";
import { GFFObject } from "@core/resource/GFFObject";
import { GFFStruct } from "@core/resource/GFFStruct";
import { CExoLocString } from "@core/resource/CExoLocString";
import { MDLLoader, ResourceLoader } from "@engine/loaders";
import type { OdysseyModel } from "@engine/odyssey";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { TalentSpell } from "@engine/talents";
import { GameModels } from "@engine/render/gpu/GameModels";
import { GameObjectType } from "@core/enums/module/GameObjectType";
import { Dice } from "@core/utility/Dice";
import { ItemProperty, isActiveProperty } from "@engine/items/ItemProperty";
import { PoweredItemSound } from "@engine/items/PoweredItemSound";
import { getWeaponFocusBonus } from "@engine/combat/weaponTraining";
import { GameState } from "@engine/runtime/GameState";
import { ModuleCreatureArmorSlot } from "@core/enums/module/ModuleCreatureArmorSlot";
import { getDefaultRuntimeContext } from "@engine/runtime/context";
import { GameObjectLoadPipeline } from "@engine/module/serialization/GameObjectLoadPipeline";
import { itemSerializer } from "@engine/module/serialization/ItemSerializer";
import { ItemPropertySerializer } from "@engine/module/serialization/ItemPropertySerializer";
import { ItemInstanceOverlay } from "@engine/module/serialization/ItemInstanceOverlay";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { ActionParameterType, ActionType, GameEffectDurationType, ModuleCreatureAnimState, SkillType } from "@core/enums";
import { createEquippedItemEffects } from "@engine/items/equippedItemEffects";
import { CombatActionType } from "@core/enums/combat/CombatActionType";
import { CombatRoundAction, SpellCastInstance } from "@engine/combat";
import { castAmmunitionProjectile } from "@engine/combat/CombatProjectile";
import { hasWristLauncher, isGrenadeItemType, isThrownOrLaunchedItemType } from "@engine/combat/itemCastGrenade";
import { checkForfeitOnItemUse } from "@engine/combat/battleCircle";
import { resolveItemCastTiming } from "@engine/combat/itemCastTiming";
import { setClientCombatMode } from "@engine/combat/combatEngagement";
import {
  calculateLastSpellProjectileTimeMs,
  resolveSpellProjectilePathType,
  shouldDelaySpellImpactToLanding,
} from "@engine/combat/spellProjectileTime";
import {
  applyDecrementUses,
  settleChargePowers,
  takesCharges,
  getUsedActivePropertyUsesLeft,
  canTargetItemCastByPerception,
} from "@engine/combat/itemPropertyUses";
import type { SWWeaponSound } from "@engine/rules/SWWeaponSound";

import { isCreature } from "@engine/module/guards/isCreature";
import { bagHolding, withBagOf } from "@engine/multiplayer/bags/guestBags";
import { describedDexLimit } from "@engine/items/armourDexLimit";
import { notifyModuleItemLost } from "@engine/actions/itemTransfer";

interface ItemPropertyDescriptionProperty {
  propertyName: number;
  subType: number;
  costValue: number;
  param1Value: number;
  /** upgrade.2da row the property belongs to (255 / -1 = always on). */
  upgradeType?: number;
  isUseable?: () => boolean;
  getValue?: () => number;
}

interface ItemPropertyDescriptionHost {
  properties: ItemPropertyDescriptionProperty[];
  baseItem: BaseItem;
  baseItemId?: number;
  upgrades?: number;
  maxCharges?: number;
  getUsedActivePropertyUsesLeft?: (propertyIndex: number) => number;
  getDescription?: () => string;
}

const STR_ON_HIT = 38583;
const STR_CHANCE = 38574;
const STR_SECONDS = 47878;
const STR_DC_K1 = 49135;
const STR_DC_TSL = 48756;
const STR_SINGLE_USE = 783;
const STR_USES = 41899;
const STR_UNLIMITED = 41900;
const STR_SAVES = 41935;
const STR_SKILLS = 41936;
const STR_VULNERABILITY = 41898;
const STR_FORCE_RESIST = 41930;
const STR_RESTRICTED_TO = 41934;
const STR_REQUIRED_FEATS = 38536;
const STR_REQUIRED_ATTRIBUTES = 117597;
/** "Minimum Strength" to "Minimum Charisma". */
const STR_MINIMUM_ATTRIBUTE = [117591, 117592, 117593, 117594, 117595, 117596];
const STR_REQUIRED_GENDER = 47995;
const STR_REQUIRED_RACE = 48013;
const STR_USABLE_BY = 48026;
const STR_CANNOT_EQUIP = 130590;
const STR_BAO_DUR = 102045;
const STR_WHEN_UNARMED = 114160;
/** TLK: Damage (0x7a99) */
const STR_DAMAGE = 31385;
/** TLK: Range (0x96a5) */
const STR_RANGE = 38565;
/** TLK: Attack Bonus (0x96a6) */
const STR_ATTACK_BONUS = 38566;
/** TLK: Defense (0x96c1) */
const STR_DEFENSE = 38593;
/** TLK: Critical Threat (0x96ab) */
const STR_CRITICAL_THREAT = 38571;
/** TLK: Max Dexterity Bonus (0xa4a0) */
const STR_MAX_DEX = 42144;
/** TLK: Small weapon offhand note (0xa4a1) */
const STR_WEAPON_SIZE_SMALL = 42145;
/** TLK: vs (0x573) */
const STR_VS = 1395;
/** TLK: empty DescIdentified fallback (0x7dac) */
const STR_NO_DESCRIPTION = 32172;
/** TLK: Physical (0x9698) — damageflags & 7 */
const STR_DMG_PHYSICAL = 38552;
/** TLK damage type names for flags 0x8.. */
const STR_DMG_TYPE_FLAGS: { flag: number; strRef: number }[] = [
  { flag: 0x8, strRef: 38553 },
  { flag: 0x10, strRef: 38554 },
  { flag: 0x20, strRef: 38555 },
  { flag: 0x40, strRef: 38556 },
  { flag: 0x80, strRef: 38557 },
  { flag: 0x100, strRef: 38558 },
  { flag: 0x200, strRef: 38559 },
  { flag: 0x400, strRef: 38560 },
  { flag: 0x800, strRef: 38561 },
  { flag: 0x1000, strRef: 38562 },
  { flag: 0x2000, strRef: 41903 },
];

function tlk(strRef: number): string {
  if(strRef < 0) return '';
  return GameState.TLKManager.GetStringById(strRef)?.Value ?? '';
}

function append(buf: string[], text: string) {
  if(text) buf.push(text);
}

function usableProperties(item: ItemPropertyDescriptionHost): ItemPropertyDescriptionProperty[] {
  return (item.properties || []).filter(p => p?.isUseable?.());
}

function hasProperty(item: ItemPropertyDescriptionHost, propertyName: number): boolean {
  return usableProperties(item).some(p => p.propertyName === propertyName);
}

function propsOfType(item: ItemPropertyDescriptionHost, propertyName: number): ItemPropertyDescriptionProperty[] {
  return usableProperties(item).filter(p => p.propertyName === propertyName);
}

/** GetPropertyDamageRange — iprp_damagecost NumDice/Die. */
function getPropertyDamageRange(costValue: number): { min: number; max: number } {
  const row = costValue | 0;
  const table = GameState.TwoDAManager?.datatables?.get('iprp_damagecost');
  const data = table?.rows?.[row];
  if(!data){
    return { min: row, max: row };
  }
  const numDice = parseInt(String(data.numdice ?? ''), 10);
  if(isNaN(numDice)){
    return { min: row, max: row };
  }
  if(numDice === 0){
    return { min: 1, max: row };
  }
  const die = parseInt(String(data.die ?? ''), 10) || 0;
  return { min: numDice, max: numDice * die };
}

/** GetDamageTypeString */
function getDamageTypeString(flags: number): string {
  const parts: string[] = [];
  if((flags & 7) !== 0){
    parts.push(tlk(STR_DMG_PHYSICAL));
  }
  for(const { flag, strRef } of STR_DMG_TYPE_FLAGS){
    if((flags & flag) !== 0){
      parts.push(tlk(strRef));
    }
  }
  return parts.filter(Boolean).join(', ');
}

/**
 * GetPropertyStrings
 * returns [propertyName, subtypeName, costValueName, param1Name].
 */
function getPropertyStrings(
  propertyId: number,
  subtype: number,
  costValue: number,
  param1Value: number,
): { name: string; subtype: string; cost: string; param1: string } {
  const def = GameState.SWRuleSet?.itemPropsDef?.[propertyId];
  const name = def?.name > -1 ? tlk(def.name) : (def?.getName?.() || '');
  let subtypeName = '';
  let costName = '';
  let param1Name = '';

  if(def?.hasSubType?.() && def.subtyperesref){
    const table = GameState.TwoDAManager?.datatables?.get(def.subtyperesref.toLowerCase());
    const row = table?.rows?.[subtype];
    const nameRef = row ? parseInt(String(row.name ?? ''), 10) : -1;
    if(!isNaN(nameRef) && nameRef >= 0){
      subtypeName = tlk(nameRef);
    }
  }

  if(costValue !== 0xffff && def && def.costtableresref >= 0){
    const costLookup = GameState.SWRuleSet?.costTables?.[def.costtableresref];
    if(costLookup?.name){
      const costTable = GameState.TwoDAManager?.datatables?.get(costLookup.name.toLowerCase());
      const row = costTable?.rows?.[costValue];
      const nameRef = row ? parseInt(String(row.name ?? ''), 10) : -1;
      if(!isNaN(nameRef) && nameRef >= 0){
        costName = tlk(nameRef);
      }
    }
  }

  // On-hit effects each name their own parameter table in their subtype row.
  const subtypeRow = def?.subtyperesref
    ? GameState.TwoDAManager?.datatables?.get(def.subtyperesref.toLowerCase())?.rows?.[subtype]
    : undefined;
  const paramRef = def?.param1resref >= 0 ? def.param1resref : parseInt(String(subtypeRow?.param1resref ?? ''), 10);
  if(param1Value !== 0xff && paramRef >= 0){
    // iprp_paramtable: name is the label's text number, tableresref the table itself
    const paramLookup = GameState.TwoDAManager?.datatables?.get('iprp_paramtable');
    const paramRow = paramLookup?.rows?.[paramRef];
    const paramTableName = paramRow ? String(paramRow.tableresref || '').toLowerCase() : '';
    if(paramTableName){
      const paramTable = GameState.TwoDAManager?.datatables?.get(paramTableName);
      const row = paramTable?.rows?.[param1Value];
      const nameRef = row ? parseInt(String(row.name ?? ''), 10) : -1;
      if(!isNaN(nameRef) && nameRef >= 0){
        param1Name = tlk(nameRef);
      }
    }
  }

  return { name, subtype: subtypeName, cost: costName, param1: param1Name };
}

function formatFeatDisplayName(raw: string): string {
  const idx = raw.indexOf(':');
  if(idx < 0) return raw;
  const left = raw.slice(0, idx).trim();
  const right = raw.slice(idx + 1).trim();
  return right ? `${left} - ${right}` : left;
}

function getFeatName(featId: number): string {
  const table = GameState.TwoDAManager?.datatables?.get('feat');
  const row = table?.rows?.[featId];
  if(!row) return '';
  const nameRef = parseInt(String(row.name ?? ''), 10);
  if(isNaN(nameRef) || nameRef < 0) return '';
  return formatFeatDisplayName(tlk(nameRef));
}

/** AddFeatRequirements */
function addFeatRequirements(item: ItemPropertyDescriptionHost, out: string[]) {
  const base = item.baseItem;
  if(!base) return;

  const reqFeats = [
    base.requiredFeat0, base.requiredFeat1, base.requiredFeat2,
    base.requiredFeat3, base.requiredFeat4,
  ].filter(id => typeof id === 'number' && id > 0);

  // Prefer a single weapon-proficiency family member (4/5/6 filter).
  let preferredProf = 5;
  for(const id of reqFeats){
    if(id === 6 && preferredProf === 5) preferredProf = 6;
    if(id === 4 && (preferredProf === 5 || preferredProf === 6)) preferredProf = 4;
  }

  const lines: string[] = [];
  for(const id of reqFeats){
    if((id === 5 || id === 6 || id === 4) && id !== preferredProf) continue;
    const name = getFeatName(id);
    if(name) lines.push(name);
  }

  for(const prop of propsOfType(item, ModuleItemProperty.Use_Limitation_Feat)){
    const featId = prop.subType | 0;
    if(featId > 0){
      const name = getFeatName(featId);
      if(name) lines.push(name);
    }
  }

  if(!lines.length) return;
  append(out, `${tlk(STR_REQUIRED_FEATS)}:\n`);
  for(const line of lines){
    append(out, `${line}\n`);
  }
  append(out, '\n');
}

const GAUNTLETS = 45;
const NPC_BAO_DUR = 1;
/** Robes and body armour that leave no room for Bao-Dur's arm. */
const NOT_FOR_BAO_DUR = [35, 36, 37, 97, 98, 99, 102];

/** A heading and one line for each limit of a kind; nothing without one. */
function addRequirementLines(out: string[], heading: number, lines: string[]) {
  if(!lines.length) return;
  append(out, `${tlk(heading)}:\n`);
  for(const line of lines) append(out, `${line}\n`);
  append(out, '\n');
}

function addAttributeRequirements(item: ItemPropertyDescriptionHost, out: string[]) {
  const costs = GameState.TwoDAManager?.datatables?.get('iprp_attribcost');
  addRequirementLines(out, STR_REQUIRED_ATTRIBUTES, propsOfType(item, ModuleItemProperty.UseLimitationAttribute).map((prop) => {
    const label = STR_MINIMUM_ATTRIBUTE[prop.subType | 0];
    const minimum = parseInt(String(costs?.rows?.[prop.costValue | 0]?.value ?? ''), 10) || 0;
    return label ? `${tlk(label)}: ${minimum}` : String(minimum);
  }));
}

/** Who may use the item: gender, race, and the player or a companion. */
function addWearerRequirements(item: ItemPropertyDescriptionHost, out: string[]) {
  const names = (property: number) => propsOfType(item, property)
    .map((prop) => getPropertyStrings(property, prop.subType | 0, 0xffff, 0xff).subtype);
  addRequirementLines(out, STR_REQUIRED_GENDER, names(ModuleItemProperty.UseLimitationGender));
  addRequirementLines(out, STR_REQUIRED_RACE, names(ModuleItemProperty.UseLimitationSubrace));
  addRequirementLines(out, STR_USABLE_BY, propsOfType(item, ModuleItemProperty.UseLimitationCharacter).map((prop) =>
    (prop.subType | 0) === 0
      ? GameState.PartyManager?.Player?.getName?.() || ''
      : getPropertyStrings(prop.propertyName, prop.subType | 0, 0xffff, 0xff).subtype));
}

/** Once he has joined, robes and some armour say that Bao-Dur can't wear them. */
function addBaoDurRestriction(item: ItemPropertyDescriptionHost, out: string[]) {
  if(!NOT_FOR_BAO_DUR.includes(item.baseItemId ?? -1)) return;
  if((GameState.PartyManager?.getInfluence?.(NPC_BAO_DUR) ?? -1) === -1) return;
  addRequirementLines(out, STR_CANNOT_EQUIP, [tlk(STR_BAO_DUR)]);
}

/** TSL's gauntlets add to bare-handed blows, so they read like a weapon. */
function isTSLGauntlets(item: ItemPropertyDescriptionHost): boolean {
  return GameState.GameKey === GameEngineType.TSL && item.baseItemId === GAUNTLETS;
}

/** AddDamageProperties — base damage line + bonus damage summaries. */
function addDamageProperties(item: ItemPropertyDescriptionHost, out: string[]) {
  const isTSL = GameState.GameKey === GameEngineType.TSL;
  const heading = `${tlk(STR_DAMAGE)}: `;

  const base = item.baseItem;
  const numDice = base?.numDice || 0;
  const die = base?.dieToRoll || 0;
  let min = numDice;
  let max = numDice * die;
  const flags = (base?.damageFlags || 0) || (isTSL ? 1 : 8);
  const typeStr = getDamageTypeString(flags);

  for(const prop of usableProperties(item)){
    const id = prop.propertyName;
    const cv = prop.costValue | 0;
    if(id === ModuleItemProperty.Enhancement){
      min += cv;
      max += cv;
    }else if(id === ModuleItemProperty.DamagePenalty){
      min -= cv;
      max -= cv;
    }else if(id === ModuleItemProperty.Damage){
      const bit = 1 << (prop.subType & 31);
      if((flags & bit) !== 0){
        const range = getPropertyDamageRange(cv);
        min += range.min;
        max += range.max;
      }
    }
  }

  if(hasProperty(item, ModuleItemProperty.DamageNone)){
    append(out, `${heading}${isTSL ? 1 : 0}\n`);
  }else if(!isTSL){
    append(out, `${heading}${typeStr ? `${typeStr}, ` : ''}${min}-${max}\n\n`);
  }else if(max !== 0){
    // Gauntlets show what they add; anything without damage shows no line.
    append(out, isTSLGauntlets(item)
      ? `${heading}${typeStr ? `${typeStr} ` : ''}+${max}\n\n`
      : `${heading}${typeStr ? `${typeStr}, ` : ''}${Math.max(min, 1)}-${max}\n\n`);
  }

  // Extra damage (Damage / alignment / racial) not folded into base type.
  addExtraDamageLine(item, out, ModuleItemProperty.DamageAlignmentGroup, isTSL ? '\n' : '\n\n');
  addExtraDamageLine(item, out, ModuleItemProperty.DamageRacialGroup);
  addDamageReductionLines(item, out);
  addOffTypeDamageBonuses(item, out, flags);
}

function addExtraDamageLine(item: ItemPropertyDescriptionHost, out: string[], propertyId: number, end = '\n\n') {
  const props = propsOfType(item, propertyId);
  if(!props.length) return;
  let min = 0;
  let max = 0;
  let last = props[props.length - 1];
  for(const prop of props){
    const range = getPropertyDamageRange(prop.costValue | 0);
    min += range.min;
    max += range.max;
    last = prop;
  }
  const strings = getPropertyStrings(
    last.propertyName,
    last.subType | 0,
    0xffff,
    last.param1Value | 0,
  );
  const amount = min === max ? `+${min}` : `+${min}-${max}`;
  append(out, `${strings.param1 || strings.name}: ${amount} ${tlk(STR_VS)} ${strings.subtype}${end}`);
}

/** How strong a blow has to be ("+2") and how much of a weaker one is taken off. */
function addDamageReductionLines(item: ItemPropertyDescriptionHost, out: string[]) {
  const present = presentProperties(item);
  for(const prop of present){
    if(prop.propertyName !== ModuleItemProperty.DamageReduced || hasHigherValued(present, prop)) continue;
    const strings = getPropertyStrings(prop.propertyName, prop.subType | 0, prop.costValue | 0, 0xff);
    append(out, `${strings.name}: +${numberIn(strings.subtype)} (${strings.cost})\n\n`);
  }
}

/** Bludgeoning, piercing and slashing are shown together as physical damage. */
const isPhysical = (subtype: number) => subtype >= 0 && subtype <= 2;

function addOffTypeDamageBonuses(item: ItemPropertyDescriptionHost, out: string[], baseFlags: number) {
  const bonuses = propsOfType(item, ModuleItemProperty.Damage);
  const amounts: string[] = [];
  let name = '';
  for(const prop of bonuses){
    const subtype = prop.subType | 0;
    if((baseFlags & (1 << (subtype & 31))) !== 0) continue;
    // The first of a kind speaks for all of them, those of the weapon's own type included.
    const alike = bonuses.filter((other) => {
      const otherType = other.subType | 0;
      return otherType === subtype || (isPhysical(otherType) && isPhysical(subtype));
    });
    if(alike[0] !== prop) continue;
    let min = 0;
    let max = 0;
    for(const other of alike){
      const range = getPropertyDamageRange(other.costValue | 0);
      min += range.min;
      max += range.max;
    }
    const strings = getPropertyStrings(prop.propertyName, subtype, prop.costValue | 0, 0xff);
    const typeLabel = isPhysical(subtype)
      ? tlk(STR_DMG_PHYSICAL)
      : (strings.subtype || getDamageTypeString(1 << (subtype & 31)));
    name = strings.name;
    amounts.push(`${min === max ? `+${min}` : `+${min}-${max}`} ${typeLabel}`);
  }
  if(amounts.length) append(out, `${name}: ${amounts.join(', ')}\n\n`);
}

/** AddRangeProperties */
function addRangeProperties(item: ItemPropertyDescriptionHost, out: string[]) {
  const base = item.baseItem;
  if(!base?.rangedWeapon) return;
  const rangeM = Math.floor(base.maxAttackRange || 0);
  append(out, `${tlk(STR_RANGE)}: ${rangeM}m\n\n`);
}

/** AddCriticalThreatProperties */
function addCriticalThreatProperties(item: ItemPropertyDescriptionHost, out: string[]) {
  const base = item.baseItem;
  if(!base) return;
  let threat = base.criticalThreat || 0;
  const mult = base.criticalHitMultiplier || 0;
  if(hasProperty(item, ModuleItemProperty.Keen)){
    threat *= 2;
  }
  const low = 21 - threat;

  let critMin = 0;
  let critMax = 0;
  const present = presentProperties(item);
  for(const prop of propsOfType(item, ModuleItemProperty.Massive_Criticals)){
    // K1 leaves out a weaker one; TSL adds them all up.
    if(GameState.GameKey !== GameEngineType.TSL && hasHigherValued(present, prop)) continue;
    const range = getPropertyDamageRange(prop.costValue | 0);
    critMin += range.min;
    critMax += range.max;
  }

  append(out, `${tlk(STR_CRITICAL_THREAT)}:\n`);
  if(critMin || critMax){
    append(out, `${low}-20,x${mult} +${critMin}-${critMax}\n\n`);
  }else{
    append(out, `${low}-20,x${mult}\n\n`);
  }
}

/** AddWeaponSizeProperties — weapon_size == 2 (SMALL). */
function addWeaponSizeProperties(item: ItemPropertyDescriptionHost, out: string[]) {
  if(item.baseItem?.weaponSize === WeaponSize.SMALL){
    const note = tlk(STR_WEAPON_SIZE_SMALL);
    if(note) append(out, `${note}\n\n`);
  }
}

/** AddAttackModifierProperties */
function addAttackModifierProperties(item: ItemPropertyDescriptionHost, out: string[]) {
  let bonus = 0;
  for(const prop of usableProperties(item)){
    const id = prop.propertyName;
    const cv = prop.costValue | 0;
    if(id === ModuleItemProperty.Enhancement || id === ModuleItemProperty.AttackBonus){
      bonus += cv;
    }else if(id === ModuleItemProperty.AttackPenalty || id === ModuleItemProperty.ToHitPenalty){
      bonus -= cv;
    }
  }

  const label = tlk(STR_ATTACK_BONUS);
  const unarmed = isTSLGauntlets(item) ? tlk(STR_WHEN_UNARMED) : '';
  if(bonus < 0){
    append(out, `${label}: -${Math.abs(bonus)}${unarmed}\n`);
  }else if(bonus > 0){
    append(out, `${label}: +${bonus}${unarmed}\n`);
  }

  const hasTyped =
    hasProperty(item, ModuleItemProperty.EnhancementAlignmentGroup) ||
    hasProperty(item, ModuleItemProperty.EnhancementRacialGroup) ||
    hasProperty(item, ModuleItemProperty.AttackBonusAlignmentGroup) ||
    hasProperty(item, ModuleItemProperty.AttackBonusRacialGroup);

  if(hasTyped){
    if(bonus === 0){
      append(out, `${label}: `);
    }
    addAttackBonusStrings(item, out, ModuleItemProperty.EnhancementAlignmentGroup);
    addAttackBonusStrings(item, out, ModuleItemProperty.EnhancementRacialGroup);
    addAttackBonusStrings(item, out, ModuleItemProperty.AttackBonusAlignmentGroup);
    addAttackBonusStrings(item, out, ModuleItemProperty.AttackBonusRacialGroup);
  }

  append(out, '\n');
}

/** One line for each group, with everything the item gives against it. */
function addAttackBonusStrings(item: ItemPropertyDescriptionHost, out: string[], propertyId: number) {
  const totals = new Map<number, number>();
  for(const prop of propsOfType(item, propertyId)){
    const subtype = prop.subType | 0;
    totals.set(subtype, (totals.get(subtype) ?? 0) + (prop.costValue | 0));
  }
  for(const [subtype, total] of totals){
    append(out, `+${total} ${tlk(STR_VS)} ${getPropertyStrings(propertyId, subtype, 0xffff, 0xff).subtype}\n`);
  }
}

/** AddDefenceProperties */
function addDefenceProperties(item: ItemPropertyDescriptionHost, out: string[]) {
  const base = item.baseItem;
  let ac = base?.baseAC || 0;
  for(const prop of propsOfType(item, ModuleItemProperty.Armor)){
    if(base?.acEnchant){
      // When ac_enchant is set, only the highest Armor bonus applies (GetExistsHigherValuedProperty).
      continue;
    }
    ac += prop.costValue | 0;
  }
  if(base?.acEnchant){
    let best = 0;
    for(const prop of propsOfType(item, ModuleItemProperty.Armor)){
      best = Math.max(best, prop.costValue | 0);
    }
    ac += best;
  }
  // Only the first penalty counts, and only when none like it is worse.
  const present = presentProperties(item);
  const penalty = present.find((prop) => prop.propertyName === ModuleItemProperty.DecreaseAC);
  if(penalty && !hasHigherValued(present, penalty)){
    ac -= penalty.costValue | 0;
  }

  if(ac !== 0){
    append(out, `${tlk(STR_DEFENSE)}: ${ac}\n\n`);
  }

  const dex = describedDexLimit(item);
  if(base && base.itemType !== 0xf && dex !== undefined){
    append(out, `${tlk(STR_MAX_DEX)}: +${dex}\n\n`);
  }

  // AC vs type / damage immunity / resist style lines
  for(const prop of usableProperties(item)){
    const id = prop.propertyName;
    if(
      id !== ModuleItemProperty.ArmorAlignmentGroup &&
      id !== ModuleItemProperty.ArmorDamageType &&
      id !== ModuleItemProperty.ArmorRacialGroup &&
      id !== ModuleItemProperty.DamageImmunity &&
      id !== ModuleItemProperty.DamageResist
    ){
      continue;
    }
    if(hasHigherValued(present, prop)) continue;
    const strings = getPropertyStrings(id, prop.subType | 0, prop.costValue | 0, 0xff);
    if(
      id === ModuleItemProperty.ArmorAlignmentGroup ||
      id === ModuleItemProperty.ArmorDamageType ||
      id === ModuleItemProperty.ArmorRacialGroup
    ){
      append(out, `+${strings.cost} ${tlk(STR_VS)} ${strings.subtype}\n\n`);
    }else{
      append(out, `${strings.name}: ${strings.cost} ${tlk(STR_VS)} ${strings.subtype}\n\n`);
    }
  }
}

/** Properties whose upgrade is fitted (or that need none), whatever their Useable flag. */
function presentProperties(item: ItemPropertyDescriptionHost): ItemPropertyDescriptionProperty[] {
  const upgrades = item.upgrades || 0;
  return (item.properties || []).filter((prop) => {
    if(!prop) return false;
    const row = prop.upgradeType;
    return row == null || row < 0 || row === 255 || (upgrades & (1 << row)) !== 0;
  });
}

/** The same kind and subtype is on the item again with a higher value. */
function hasHigherValued(present: ItemPropertyDescriptionProperty[], prop: ItemPropertyDescriptionProperty): boolean {
  return present.some((other) =>
    other.propertyName === prop.propertyName &&
    (other.subType | 0) === (prop.subType | 0) &&
    (other.costValue | 0) > (prop.costValue | 0)
  );
}

function tableNumber(table: string, row: number, column: string): number {
  const value = parseInt(String(GameState.TwoDAManager?.datatables?.get(table)?.rows?.[row]?.[column] ?? ''), 10);
  return isNaN(value) ? 0 : value;
}

/** Chance in percent, duration in seconds and save DC of an on-hit effect. */
function getChanceDurationDC(prop: ItemPropertyDescriptionProperty): { chance: number; seconds: number; dc: number } {
  const row = prop.param1Value | 0;
  return {
    chance: tableNumber('iprp_onhitdur', row, 'effectchance'),
    seconds: tableNumber('iprp_onhitdur', row, 'durationrounds') * 3,
    dc: tableNumber('iprp_onhitdc', prop.costValue | 0, 'value'),
  };
}

function propertyStringsOf(prop: ItemPropertyDescriptionProperty) {
  return getPropertyStrings(
    prop.propertyName, prop.subType | 0, prop.costValue | 0, prop.param1Value === undefined ? 0xff : (prop.param1Value & 0xff)
  );
}

/** AddOnHitProperties */
function addOnHitProperties(item: ItemPropertyDescriptionHost, out: string[]) {
  const label = tlk(STR_ON_HIT);
  const dcLabel = tlk(GameState.GameKey === GameEngineType.TSL ? STR_DC_TSL : STR_DC_K1);
  for(const prop of presentProperties(item)){
    if(prop.propertyName !== ModuleItemProperty.OnHit) continue;
    const strings = propertyStringsOf(prop);
    const { chance, seconds, dc } = getChanceDurationDC(prop);
    switch(prop.subType | 0){
      case 0: case 1: case 2: case 3: case 4: case 5:
        append(out, `${label}: ${strings.subtype} ${chance}% ${tlk(STR_CHANCE)}, ${seconds} ${tlk(STR_SECONDS)}, ${dcLabel} ${dc}\n\n`);
        break;
      case 6: case 8: case 9:
        append(out, `${label}: ${strings.subtype} ${strings.param1} ${strings.cost}\n\n`);
        break;
      case 7:
        append(out, `${label}: ${strings.param1} ${dcLabel} ${tableNumber('poison', prop.param1Value | 0, 'dc_save')}\n\n`);
        break;
      case 10:
        append(out, `${label}: ${strings.subtype} , ${strings.cost}\n\n`);
        break;
      case 11:
        if(GameState.GameKey === GameEngineType.TSL){
          append(out, `${label}: ${strings.subtype} ${dcLabel} ${dc}\n\n`);
        }
        break;
    }
  }
}

/** Most uses a cast-spell property allows; 0 = unlimited. */
function getMaxUses(costValue: number, maxCharges: number): number {
  switch(costValue){
    case 2: return Math.trunc(maxCharges / 5);
    case 3: return Math.trunc(maxCharges / 4);
    case 4: return Math.trunc(maxCharges / 3);
    case 5: case 6: return maxCharges;
    case 8: case 0xe: case 0xf: case 0x10: case 0x11: case 0x12: return 1;
    case 9: return 2;
    case 10: return 3;
    case 0xb: return 4;
    case 0xc: return 5;
  }
  return 0;
}

/** The number in a cost name such as "Penalty -2" or "Bonus 12". */
function numberIn(text: string): string {
  return /\d+/.exec(text)?.[0] ?? '0';
}

/** AddMiscellaneousProperties */
function addMiscellaneousProperties(item: ItemPropertyDescriptionHost, out: string[]) {
  const isTSL = GameState.GameKey === GameEngineType.TSL;
  const present = presentProperties(item);
  const ofTypes = (...types: number[]) => present.filter((prop) => types.includes(prop.propertyName));
  const highest = (props: ItemPropertyDescriptionProperty[]) => props.filter((prop) => !hasHigherValued(present, prop));

  for(const prop of ofTypes(ModuleItemProperty.CastSpell)){
    const cost = prop.costValue | 0;
    if(cost === 1){
      append(out, `${tlk(STR_SINGLE_USE)}\n\n`);
      continue;
    }
    const max = getMaxUses(cost, item.maxCharges | 0);
    append(out, max === 0
      ? `${tlk(STR_USES)}: ${tlk(STR_UNLIMITED)}\n\n`
      : `${tlk(STR_USES)}: ${item.getUsedActivePropertyUsesLeft?.(item.properties.indexOf(prop)) ?? 0}/${max}\n\n`);
  }

  const immunities = ofTypes(ModuleItemProperty.Immunity).map(propertyStringsOf);
  if(immunities.length){
    append(out, `${immunities[0].name}: ${immunities.map((strings) => strings.subtype).join(', ')}\n\n`);
  }

  const saves = highest(ofTypes(
    ModuleItemProperty.ImprovedSavingThrows, ModuleItemProperty.ImprovedSavingThrowsSpecific,
    ModuleItemProperty.ReducedSavingThrows, ModuleItemProperty.ReducedSpecificSavingThrow,
  ));
  if(saves.length){
    append(out, `${tlk(STR_SAVES)}: ${saves.map((prop) => {
      const strings = propertyStringsOf(prop);
      const reduced = prop.propertyName === ModuleItemProperty.ReducedSavingThrows ||
        prop.propertyName === ModuleItemProperty.ReducedSpecificSavingThrow;
      return reduced ? `${strings.subtype} -${numberIn(strings.cost)}` : `${strings.subtype} +${strings.cost}`;
    }).join(', ')}\n\n`);
  }

  // K1's penalty names read "Penalty -2", TSL's just "-2".
  const penalty = (cost: string) => isTSL ? cost : `-${numberIn(cost)}`;

  const skills = highest(ofTypes(ModuleItemProperty.Skill, ModuleItemProperty.DecreasedSkill));
  if(skills.length){
    append(out, `${tlk(STR_SKILLS)}: ${skills.map((prop) => {
      const strings = propertyStringsOf(prop);
      return `${strings.subtype} ${prop.propertyName === ModuleItemProperty.Skill ? strings.cost : penalty(strings.cost)}`;
    }).join(', ')}\n\n`);
  }

  // The name is stored as "Blaster Bolt Deflection: Increase"; only the first part is shown.
  const deflectName = (name: string) => name.includes(':') ? `${name.slice(0, name.indexOf(':'))}: ` : name;
  if(isTSL){
    const deflect = ofTypes(ModuleItemProperty.Blaster_Bolt_Deflect_Increase, ModuleItemProperty.Blaster_Bolt_Defect_Decrease);
    if(deflect.length){
      const total = deflect.reduce((sum, prop) => sum +
        (prop.propertyName === ModuleItemProperty.Blaster_Bolt_Deflect_Increase ? 1 : -1) * (prop.costValue | 0), 0);
      append(out, `${deflectName(propertyStringsOf(deflect[0]).name)} ${total > 0 ? '+' : ''}${total}\n\n`);
    }
  }

  for(const prop of present){
    const strings = propertyStringsOf(prop);
    switch(prop.propertyName){
      case ModuleItemProperty.UseLimitationAlignmentGroup:
      case ModuleItemProperty.UseLimitationClass:
        append(out, `${tlk(STR_RESTRICTED_TO)}: ${strings.subtype}\n\n`);
        continue;
      case ModuleItemProperty.BonusFeats:
        append(out, `${strings.name}: ${strings.subtype}\n\n`);
        continue;
      case ModuleItemProperty.Light:
      case ModuleItemProperty.True_Seeing:
      case ModuleItemProperty.Freedom_of_Movement:
        append(out, `${strings.name}\n\n`);
        continue;
    }
    if(hasHigherValued(present, prop)) continue;
    switch(prop.propertyName){
      case ModuleItemProperty.Ability:
        append(out, `${strings.subtype}: ${strings.cost}\n\n`);
        break;
      case ModuleItemProperty.DecreaseAbilityScore:
        append(out, `${strings.subtype}: ${penalty(strings.cost)}\n\n`);
        break;
      case ModuleItemProperty.Damage_Vulnerability: {
        const { chance, seconds } = getChanceDurationDC(prop);
        append(out, `${tlk(STR_VULNERABILITY)}: ${chance}% ${tlk(STR_CHANCE)}, ${seconds}${tlk(STR_SECONDS)} ${tlk(STR_VS)} ${strings.subtype}\n\n`);
        break;
      }
      case ModuleItemProperty.ImprovedMagicResist:
        append(out, `${tlk(STR_FORCE_RESIST)}: +${numberIn(strings.cost)}\n\n`);
        break;
      case ModuleItemProperty.Regeneration:
      case ModuleItemProperty.Regeneration_Force_Points:
        append(out, `${strings.name}: ${strings.cost}\n\n`);
        break;
      case ModuleItemProperty.Blaster_Bolt_Deflect_Increase:
        if(!isTSL) append(out, `${deflectName(strings.name)}+${prop.costValue | 0}\n\n`);
        break;
      case ModuleItemProperty.Blaster_Bolt_Defect_Decrease:
        if(!isTSL) append(out, `${deflectName(strings.name)} -${numberIn(strings.cost)}\n\n`);
        break;
    }
  }
}

/**
 * GetPropertyDescription.
 */
function getItemPropertyDescription(item: ItemPropertyDescriptionHost): string {
  if(!item) return '';

  const parts: string[] = [];
  const itemType = item.baseItem?.itemType ?? -1;

  const isTSL = GameState.GameKey === GameEngineType.TSL;
  const gauntlets = isTSLGauntlets(item);

  // Crystals, grenades and (TSL) rockets show their text alone.
  if(itemType !== 0x2e && itemType !== 6 && !(isTSL && itemType === 0x31)){
    if(isTSL) addAttributeRequirements(item, parts);
    addFeatRequirements(item, parts);
    if(isTSL){
      addWearerRequirements(item, parts);
      addBaoDurRestriction(item, parts);
    }
    if((item.baseItem?.weaponType || 0) !== 0 || gauntlets){
      addDamageProperties(item, parts);
      addRangeProperties(item, parts);
      if(!gauntlets) addCriticalThreatProperties(item, parts);
      addOnHitProperties(item, parts);
      addWeaponSizeProperties(item, parts);
    }
    addAttackModifierProperties(item, parts);
    addDefenceProperties(item, parts);
    addMiscellaneousProperties(item, parts);
  }

  let identified = '';
  if(typeof item.getDescription === 'function'){
    identified = item.getDescription() || '';
  }
  if(!identified){
    identified = tlk(STR_NO_DESCRIPTION);
  }

  return parts.join('') + identified;
}

/** Shorter wording for a component's lines: property names, and subtype names. Empty = left out. */
const SHORT_NAMES = new Map<number, number | undefined>([
  [672, 129931], [659, undefined], [662, 129935], [700, 129930], [673, 129933], [675, 686],
  [678, undefined], [680, undefined], [705, undefined], [48014, undefined],
]);
const SHORT_SUBTYPES = new Map<number, number | undefined>([
  [727, undefined], [728, undefined], [0, undefined], [731, STR_DMG_PHYSICAL], [798, STR_DMG_PHYSICAL],
]);
/** Bludgeoning and piercing: a bonus against all three physical kinds is told by its slashing part. */
const UNTOLD_SUBTYPES = new Set([729, 730, 796, 797]);

/** The wording of one property in a component's summary, or undefined when it isn't told. */
function componentStrings(prop: ItemPropertyDescriptionProperty) {
  const strings = getPropertyStrings(prop.propertyName, prop.subType | 0, prop.costValue | 0, 0xff);
  const def = GameState.SWRuleSet?.itemPropsDef?.[prop.propertyName];
  const nameRef = def?.name ?? -1;
  const subtypeRef = def?.hasSubType?.() && def.subtyperesref
    ? parseInt(String(GameState.TwoDAManager?.datatables?.get(def.subtyperesref.toLowerCase())?.rows?.[prop.subType | 0]?.name ?? ''), 10)
    : NaN;
  if(UNTOLD_SUBTYPES.has(subtypeRef)) return undefined;
  const reword = (words: Map<number, number | undefined>, ref: number, text: string) => {
    if(!words.has(ref)) return text;
    const shorter = words.get(ref);
    return shorter === undefined ? '' : tlk(shorter);
  };
  return {
    name: reword(SHORT_NAMES, nameRef, strings.name),
    subtype: reword(SHORT_SUBTYPES, subtypeRef, strings.subtype),
    cost: strings.cost,
  };
}

/**
 * GetPropertiesOnlyDescription — up to five property lines, no description
 * text: "Name: Cost, Subtype" (no colon after a name ending in "+").
 */
function getItemPropertiesOnlyDescription(item: ItemPropertyDescriptionHost): string {
  let out = '';
  let lines = 0;
  for(const prop of item.properties || []){
    if(lines > 4) break;
    if(!prop || isActiveProperty(prop.propertyName)) continue;
    const strings = componentStrings(prop);
    if(!strings) continue;
    const { name, subtype, cost } = strings;
    let line = name;
    if(cost) line += name && !name.endsWith('+') ? `: ${cost}` : cost;
    if(subtype) line += name ? (cost ? `, ${subtype}` : `: ${subtype}`) : (cost ? ` ${subtype}` : subtype);
    if(!line) continue;
    out += `${line}\n`;
    lines++;
  }
  return out;
}

/** TLK: Attack (property 5 line). */
const STR_ATTACK = 0x177;
/** TLK: Properties (keyed property header). */
const STR_PROPERTIES = 0x609;

/** AddProperty — "Name: Subtype, Cost, Param" for one property. */
function keyedPropertyLine(prop: ItemPropertyDescriptionProperty): string {
  const id = prop.propertyName;
  const strings = getPropertyStrings(
    id,
    prop.subType | 0,
    prop.costValue | 0,
    prop.param1Value !== undefined ? (prop.param1Value | 0) : 0xff,
  );
  // Attack bonus 1-2 subtypes read as the generic "Attack" label.
  const subtype = id === 0xb && (prop.subType | 0) <= 2 ? tlk(0x9698) : strings.subtype;
  const details = [subtype, strings.cost, strings.param1].filter(Boolean);
  return details.length ? `${strings.name}: ${details.join(', ')}` : strings.name;
}

/**
 * GetKeyedPropertyString — the properties an upgrade row adds to the item,
 * whether or not the upgrade is installed: a "Properties:" header, then the
 * lines in ascending order. Empty when the row adds nothing.
 */
function getItemKeyedPropertyString(item: ItemPropertyDescriptionHost, upgradeRow: number): string {
  const lines: string[] = [];
  for(const prop of item?.properties || []){
    if(!prop || (prop.upgradeType ?? -1) !== upgradeRow) continue;
    if(prop.propertyName === 5){
      const value = prop.costValue | 0;
      lines.push(value ? `${tlk(STR_ATTACK)} +${value}, ${tlk(STR_DAMAGE)} +${value}` : '');
    }else{
      lines.push(keyedPropertyLine(prop));
    }
  }
  if(!lines.length) return '';
  lines.sort();
  return `${tlk(STR_PROPERTIES)}:\n` + lines.map((line) => `${line}\n`).join('');
}

/** InstantUseItem combat lockout (= 3000). */
export const INSTANT_ITEM_USE_COOLDOWN_MS = 3000;
/** TLK: one item per combat round (inventory InstantUseItem gate). */
export const TLK_ITEM_USE_COMBAT_ROUND = 42409;

/** A name from a table, without what follows its end. */
const cleanResRef = (name = ''): string => name.replace(/\0[\s\S]*$/, '').trim().toLowerCase();

/**
* Item class.
*
* Class representing an item found in module areas, placeable, creatures, etc...
*
* KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
*
* @file Item.ts
* @author KobaltBlu <https://github.com/KobaltBlu>
* @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
* @memberof KotOR
*/
export class Item extends GameObject {
  equippedRes: any;
  baseItemId: number;
  baseItem: BaseItem;
  addCost: number;
  cost: number;
  modelVariation: number;
  /** item BodyVariation BYTE (A=1, B=2, …); used when baseItem.modelType == 1. */
  bodyVariation: number;
  textureVariation: number;
  palleteID: number;
  loaded: boolean;
  properties: ItemProperty[];
  possessor: any;
  descIdentified: any;
  stolen: any;
  infinite: any;
  inventoryRes: any;
  stackSize: any;
  /** 50 unless the item says otherwise. */
  charges: any = 50;
  deleting: any;
  dropable: any;
  identified: any = 1;
  maxCharges: any;
  newItem: any;
  nonEquippable: any;
  pickpocketable: any;

  upgradeItems: any = {};
  upgrades: number = 0;
  upgradeLevel: number = 0;
  upgradeSlot0: number = -1;
  upgradeSlot1: number = -1;
  upgradeSlot2: number = -1;
  upgradeSlot3: number = -1;
  upgradeSlot4: number = -1;
  upgradeSlot5: number = -1;
  weaponSound: SWWeaponSound;

  constructor ( gff: GFFObject | string = new GFFObject(), deferInit = false ) {
    super();
    this.objectType |= GameObjectType.Item;

    if(typeof gff === 'string'){
      this.equippedRes = gff;
      this.template = new GFFObject();
      this.template.RootNode.addField(new GFFField(GFFDataType.RESREF, 'EquippedRes')).setValue(gff);
    }else{
      this.template = gff;
    }

    this.baseItemId = 0;
    this.addCost = 0;
    this.cost = 0;
    this.modelVariation = 0;
    this.bodyVariation = 0;
    this.textureVariation = 1;
    this.palleteID = 0;
    this.loaded = false;
    this.properties = [];
    this.upgradeItems = {};
    this.placedInWorld = false;
    this.possessor = undefined;

    // GIT ground items defer until loadItems → load (LoadItems + AddToArea).
    if(!deferInit){
      this.initProperties();
    }

  }

  /** Take nCount off this stack as an item of its own. */
  split(nCount = 1): Item {
    const taken = this.clone();
    taken.setStackSize(nCount);
    this.setStackSize(this.getStackSize() - nCount);
    return taken;
  }

  /** A single item in the state this one is in now. */
  clone(): Item {
    // The copy gets its own template, and stays loaded so that adding it to an
    // inventory can't re-read its state from there.
    const template = this.template instanceof GFFObject
      ? new GFFObject(this.template.getExportBuffer())
      : this.template;
    const nItem = new Item(template);
    nItem.initProperties();
    nItem.copyStateFrom(this);
    nItem.stackSize = 1;
    nItem.loaded = true;
    return nItem;
  }

  update(delta = 0){
    if(this.model instanceof GpuOdysseyModel)
      this.model.update(delta);
  }

  // TypeScript follows ItemProperty.owner back to Item while checking this owner-local helper.
  getDescription(): string {
    if(this.descIdentified instanceof CExoLocString){
      return this.descIdentified.getValue();
    }
    return this.descIdentified;
  }

  /**
   * GetPropertyDescription — stats/properties + DescIdentified
   * for equip / inventory / store description panes.
   */
  getPropertyDescription(): string {
    return getItemPropertyDescription(this);
  }

  /** AddUpgrade (TSL): the component's properties join this item's, tagged with the slot. */
  addUpgradeProperties(component: Item, slot: number): void {
    if(!component) return;
    for(const prop of component.properties || []){
      // Only what works by itself carries over, not what has to be used.
      if(!prop || isActiveProperty(prop.propertyName)) continue;
      const copy = ItemPropertySerializer.deserialize(ItemPropertySerializer.serialize(prop), this);
      copy.propUpgrade = slot + 1;
      this.properties.push(copy);
    }
  }

  /** RemoveUpgrade (TSL): drops the properties the slot's component added. */
  removeUpgradeProperties(slot: number): void {
    this.properties = (this.properties || []).filter((prop) => prop?.propUpgrade !== slot + 1);
  }

  /** GetPropertiesOnlyDescription — the property lines without the description text. */
  getPropertiesOnlyDescription(): string {
    return getItemPropertiesOnlyDescription(this);
  }

  /** GetKeyedPropertyString — the properties upgrade.2da row `upgradeRow` adds. */
  getKeyedPropertyString(upgradeRow: number): string {
    return getItemKeyedPropertyString(this, upgradeRow);
  }

  getBaseItemId(): number {
    return this.baseItemId;
  }

  getBaseItem(): BaseItem {
    return this.baseItem;
  }

  /** Appearance body letter from baseitems.2da (e.g. 'B'). */
  getBodyVariation(){
    return this.baseItem?.bodyVar;
  }

  /**
   * SaveItem BodyVariation BYTE when modeltype == 1.
   * Falls back to bodyVar letter → A=1, B=2, …
   */
  getBodyVariationByte(): number {
    if(this.bodyVariation > 0) return this.bodyVariation | 0;
    const letter = this.baseItem?.bodyVar;
    if(typeof letter === 'string' && letter.length){
      return Math.max(0, letter.toUpperCase().charCodeAt(0) - 64);
    }
    return 0;
  }

  getModelVariation(){
    return this.modelVariation || 1;
  }

  getTextureVariation(){
    return this.textureVariation || 1;
  }

  getIcon(): string {
    // Robes, armour and clothing differ by texture, everything else by model.
    const variation = this.baseItem.modelType ? this.getTextureVariation() : this.getModelVariation();
    return 'i'+this.baseItem.itemClass+'_'+("000" + variation).slice(-3);
  }

  getWeaponWield(): WeaponWield{
    return this.baseItem.weaponWield;
  }

  getWeaponType(): WeaponType {
    return this.baseItem.weaponType;
  }

  isRangedWeapon(){
    // grenade baseitems set RangedWeapon=1 but they are UseItem casts,
    // never equipped weapons — exclude ItemType 6 so inventory classifiers
    // cannot treat a grenade as a blaster.
    if(isGrenadeItemType(this.baseItem?.itemType)) return false;
    return this.baseItem.rangedWeapon;
  }

  /** baseitems ItemType 6 — inventory CastSpell grenades. */
  isGrenade(){
    return isGrenadeItemType(this.baseItem?.itemType);
  }

  isLightsaber(): boolean {
    // Base rows 8/9/10, or TSL ItemType 0x27/0x28/0x29 (short/double/standard).
    if(this.baseItemId == 8 || this.baseItemId == 9 || this.baseItemId == 10){
      return true;
    }
    const itemType = this.baseItem?.itemType | 0;
    return itemType === 0x27 || itemType === 0x28 || itemType === 0x29;
  }

  /**
   * Whether this item should be transferred into a body bag.
   * Dropable bit (flags & 8): LoadDataFromGff defaults missing to 0;
   * LoadItem keeps UTI value when the instance struct omits Dropable.
   */
  isDropable(): boolean {
    return !!this.dropable;
  }

  /** Whether the item has a working property of this kind; upgrades count once fitted. */
  hasProperty(propertyName: ModuleItemProperty): boolean {
    return this.properties.some((property) => property.isUseable() && property.is(propertyName));
  }

  hasKeen(): boolean {
    return this.hasProperty(ModuleItemProperty.Keen);
  }

  isStolen(){
    return this.stolen;
  }

  isInfinite(){
    return !!(this.infinite | 0);
  }

  /** item bit 2 (0x4) — store Infinite stock only; player copies clear this. */
  setInfinite(value: number = 0){
    this.infinite = value ? 1 : 0;
  }

  /**
   * What the item is worth: plot items nothing, anything else its AddCost
   * times the cost multiplier of its base item (1 unless a script changed it),
   * and never less than 1. The template's own Cost field and the
   * itemmultiplier column are not used by either game.
   */
  getGoldPieceValue(): number {
    if(this.plot){
      return 0;
    }
    const multiplier = this.baseItem?.costMultiplier ?? 1;
    const value = Math.trunc((this.addCost | 0) * multiplier);
    return value < 2 ? 1 : value;
  }

  getPropertiesList(){
    return this.properties;
  }

  isDisguise(){
    for(let i = 0, len = this.properties.length; i < len; i++){
      let property = this.properties[i];
      if(property.isUseable() && property.is(ModuleItemProperty.Disguise)){
        return true;
      }
    }
    return false;
  }

  getDisguiseAppearance(){
    for(let i = 0, len = this.properties.length; i < len; i++){
      let property = this.properties[i];
      if(property.isUseable() && property.is(ModuleItemProperty.Disguise)){
        return property.getValue();
      }
    }
    return 0;
  }

  getDisguiseAppearanceId(){
    for(let i = 0, len = this.properties.length; i < len; i++){
      let property = this.properties[i];
      if(property.isUseable() && property.is(ModuleItemProperty.Disguise)){
        return property.subType;
      }
    }
    return -1;
  }

  getName(){
    return this.getLocalizedName();
  }

  getEquippedRes(){
    return this.equippedRes;
  }

  getInventoryRes(){
    return this.inventoryRes;
  }

  getStackSize(): number {
    return this.stackSize;
  }

  /**
   * GetUsedActivePropertyUsesLeft.
   */
  getUsedActivePropertyUsesLeft(propertyIndex: number = 0): number {
    const prop = this.properties?.[propertyIndex | 0];
    return getUsedActivePropertyUsesLeft(prop, this.charges | 0, this.getStackSize() | 0);
  }

  /**
   * Active CastSpell property used by a combat-round item cast.
   */
  getActiveCastSpellProperty(propertyIndex: number = 0){
    const prop = this.properties?.[propertyIndex | 0];
    if(prop && prop.is?.(ModuleItemProperty.CastSpell)){
      return prop;
    }
    for(let i = 0; i < (this.properties?.length || 0); i++){
      if(this.properties[i]?.is?.(ModuleItemProperty.CastSpell)){
        return this.properties[i];
      }
    }
    return undefined;
  }

  setStackSize(value: number){
    return this.stackSize = value;
  }

  getLocalizedName(){
    return this.localizedName.getValue().replace(/\0[\s\S]*$/g,'');
  }

  getPalleteID(){
    return this.palleteID;
  }

  getTag(){
    return this.tag;
  }

  getACBonus(){
    let bonus = 0;
    for(let i = 0, len = this.properties.length; i < len; i++){
      let property = this.properties[i];
      if(property.isUseable() && property.is(ModuleItemProperty.Armor)){
        bonus += property.getValue();
      }
    }
    return this.baseItem.baseAC + bonus;
  }

  getDexBonus(){
    if(this.baseItemId){
      return this.baseItem.dexBonus || 0;
    }
    return 0;
  }

  /** To-hit bonus the holder's weapon feats give with this item. Its own properties work as effects on the wearer. */
  getAttackBonus(): number {
    return isCreature(this.possessor) ? getWeaponFocusBonus(this.possessor, this) : 0;
  }

  getBaseDamage(){
    if(this.baseItem.numDice){
      return Dice.roll(this.baseItem.numDice, this.baseItem.die);
    }
    return 0;
  }

  getBaseDamageType(): number {
    if(this.baseItem){
      return Math.log2(this.getDamageFlags()) & 0xFF;
    }
    return 0;
  }

  getMonsterDamage(){
    for(let i = 0, len = this.properties.length; i < len; i++){
      let property = this.properties[i];
      if(property.isUseable() && property.is(ModuleItemProperty.Monster_Damage)){
        return property.getValue();
      }
    }
    return 0;
  }

  /** Highest roll of the creature weapon damage property. */
  getMonsterMaxDamage(): number {
    const property = this.properties.find((p) => p.isUseable() && p.is(ModuleItemProperty.Monster_Damage));
    const row = property?.getCostTableRow();
    return (parseInt(row?.numdice, 10) || 0) * (parseInt(row?.die, 10) || 0);
  }

  /** An item with no damage type of its own, such as gloves, does universal damage in K1 and bludgeons in TSL. */
  getDamageFlags(): number {
    return this.baseItem.damageFlags || (GameState.GameKey === GameEngineType.TSL ? 1 : 8);
  }

  getCriticalThreatRangeMin(){
    return 21 - this.baseItem.criticalThreat;
  }

  getCriticalThreatRangeMax(){
    return 20;
  }

  /**
   * Bonus this item gives to an attribute (0 = Strength ... 5 = Charisma).
   * Several bonuses to one attribute on the same item don't add up: the highest counts.
   */
  getAbilityBonus(ability: number): number {
    let bonus = 0;
    for(let i = 0, len = this.properties.length; i < len; i++){
      const property = this.properties[i];
      if(property.is(ModuleItemProperty.Ability, ability) && property.isUseable()){
        bonus = Math.max(bonus, property.getValue() || 0);
      }
    }
    return bonus;
  }

  /** What the item takes off an ability score, as a positive number. */
  getAbilityPenalty(ability: number): number {
    let penalty = 0;
    for(const property of this.properties){
      if(property.isUseable() && property.is(ModuleItemProperty.DecreaseAbilityScore, ability)){
        penalty -= property.getValue() || 0;
      }
    }
    return penalty;
  }

  getSTRBonus(): number {
    return this.getAbilityBonus(0);
  }

  getDEXBonus(): number {
    return this.getAbilityBonus(1);
  }

  getCONBonus(): number {
    return this.getAbilityBonus(2);
  }

  getINTBonus(): number {
    return this.getAbilityBonus(3);
  }

  getWISBonus(): number {
    return this.getAbilityBonus(4);
  }

  getCHABonus(): number {
    return this.getAbilityBonus(5);
  }

  isUpgradable(){
    for(let i = 0, len = this.properties.length; i < len; i++){
      let property = this.properties[i];
      if(property.upgradeType >= 0 && property.upgradeType !== 255){
        return true;
      }
    }
    return this.upgradeLevel > 0;
  }

  getUpgradeSlot(index: number): number {
    switch(index){
      case 0: return this.upgradeSlot0;
      case 1: return this.upgradeSlot1;
      case 2: return this.upgradeSlot2;
      case 3: return this.upgradeSlot3;
      case 4: return this.upgradeSlot4;
      case 5: return this.upgradeSlot5;
      default: return -1;
    }
  }

  setUpgradeSlot(index: number, value: number): void {
    const slotValue = (typeof value === 'number' ? value : -1);
    switch(index){
      case 0: this.upgradeSlot0 = slotValue; break;
      case 1: this.upgradeSlot1 = slotValue; break;
      case 2: this.upgradeSlot2 = slotValue; break;
      case 3: this.upgradeSlot3 = slotValue; break;
      case 4: this.upgradeSlot4 = slotValue; break;
      case 5: this.upgradeSlot5 = slotValue; break;
    }
  }

  hasUpgradeBit(rowIndex: number): boolean {
    if(rowIndex < 0 || rowIndex > 31) return false;
    const flag = 1 << rowIndex;
    return ((this.upgrades || 0) & flag) === flag;
  }

  /**
   * Everything a copy of an item takes over. Whether it is a plot item, stolen
   * or new stays behind, and the copy can always be dropped or pickpocketed.
   */
  private copyStateFrom(source: Item): void {
    this.baseItemId = source.baseItemId;
    this.baseItem = source.baseItem;
    this.weaponSound = source.weaponSound;
    this.tag = source.tag;
    this.localizedName = source.localizedName;
    this.description = source.description;
    this.descIdentified = source.descIdentified;
    this.identified = source.identified;
    this.infinite = source.infinite;
    this.nonEquippable = source.nonEquippable;
    this.addCost = source.addCost;
    this.cost = source.cost;
    this.charges = source.charges;
    this.maxCharges = source.maxCharges;
    this.modelVariation = source.modelVariation;
    this.bodyVariation = source.bodyVariation;
    this.textureVariation = source.textureVariation;
    this.plot = false;
    this.stolen = 0;
    this.newItem = 0;
    this.dropable = 1;
    this.pickpocketable = 1;
    this.copyUpgradeStateFrom(source);
    this.properties = source.properties.map((prop) =>
      Object.assign(Object.create(Object.getPrototypeOf(prop)) as ItemProperty, prop, { item: this })
    );
  }

  copyUpgradeStateFrom(source: Item): void {
    if(!source) return;
    this.upgrades = source.upgrades || 0;
    this.upgradeLevel = source.upgradeLevel || 0;
    for(let i = 0; i < 6; i++){
      this.setUpgradeSlot(i, source.getUpgradeSlot(i));
    }
  }

  castAmmunitionAtTarget(oCaster: GameObject, oTarget: GameObject){
    if(typeof oTarget == 'undefined') return;
    const ammunitiontype = this.baseItem?.ammunitionType;
    if(!(ammunitiontype >= 1)) return;
    castAmmunitionProjectile(oCaster, oTarget, this);
  }

  /**
   * UseItem → AddItemCastSpellActions (mipc / PartyMenuUseItem).
   * Schedules ITEM_CAST_SPELL on the combat round, then ensures ActionCombat.
   */
  scheduleItemCastSpell(oCaster: Creature, oTarget: GameObject, spellId: number, options: { isUserAction?: boolean; activePropertyIndex?: number; spot?: { x: number; y: number; z: number } } = {}){
    if(!oCaster?.combatRound) return;

    // AddItemCastSpellActions visibility (non-party ==0)
    if(oTarget && oTarget !== oCaster){
      const isPartyUI = !!(oCaster.isPartyMember?.() || oCaster.isPlayer || oCaster.isPM);
      const entry = oCaster.perceptionList?.find((o) => o.object === oTarget || o.objectId === oTarget.id);
      if(!canTargetItemCastByPerception(entry?.data, {
        isPartyOrPlayerUI: isPartyUI,
        isSelf: false,
      })){
        return;
      }
    }

    const hadPending = oCaster.combatRound.getActionPending();
    const combatAction = new CombatRoundAction();
    combatAction.actionType = CombatActionType.ITEM_CAST_SPELL;
    combatAction.target = oTarget;
    // In K1 a grenade ordered by the player goes where the target stood at that moment.
    if(
      options.isUserAction && GameState.GameKey !== GameEngineType.TSL &&
      oTarget && oTarget !== oCaster && isThrownOrLaunchedItemType(this.baseItem?.itemType)
    ){
      const { x, y, z } = oTarget.position;
      combatAction.targetPosition = { x, y, z };
    }else if(options.spot && !oTarget){
      const { x, y, z } = options.spot;
      combatAction.targetPosition = { x, y, z };
    }
    combatAction.item = this;
    combatAction.activePropertyIndex = options.activePropertyIndex ?? 0;
    combatAction.domainLevel = 1;
    combatAction.isUserAction = !!options.isUserAction;
    combatAction.setSpell(new TalentSpell(spellId));
    // Grenade / medpac spells often have **** iconresref — use inventory icon
    const spellIcon = String(combatAction.spell?.iconresref || '').trim();
    if(!spellIcon || spellIcon === '****'){
      combatAction.iconResRef = this.getIcon?.() || combatAction.iconResRef;
    }

    const modeltype = oCaster.creatureAppearance?.modeltype;
    const aim = oTarget?.position ?? options.spot;
    const distanceSq = aim ? oCaster.position.distanceToSquared(aim as Vector3) : 0;
    const timing = resolveItemCastTiming(
      this.baseItem?.itemType,
      modeltype,
      distanceSq,
      1500,
      hasWristLauncher(oCaster),
      GameState.GameKey === GameEngineType.TSL && isCreature(oTarget) && oTarget !== oCaster
    );
    combatAction.animation = timing.animation;
    combatAction.animationTime = timing.pauseMs;

    oCaster.combatRound.addAction(combatAction);
    // GetSpellCastItem — stamp caster for spell scripts
    oCaster.spellCastItem = this;

    // Hostile grenade use enables client combat mode so the action-queue UI
    // (ShowActionQueue) paints scheduled ITEM_CAST_SPELL entries.
    if(isThrownOrLaunchedItemType(this.baseItem?.itemType)){
      setClientCombatMode(oCaster, true);
    }

    // AddItemCastSpellActions (arg9==0): player with pending combat
    // action → ClearAllActions(1) — queue cleared, combat-round schedule kept.
    if(hadPending && oCaster === GameState.PartyManager.getCurrentPlayer?.()){
      oCaster.clearAllActions(true);
    }

    if(!oCaster.actionQueue.actionTypeExists(ActionType.ActionCombat)){
      const action = new GameState.ActionFactory.ActionCombat(0xFFFF);
      oCaster.actionQueue.add(action);
    }
  }

  /**
   * DecrementUses — cost_value drives stack
   * charge / uses-per-day burn; may mark the property unusable and destroy.
   */
  decrementUses(oCaster?: Creature, propertyIndex: number = 0): void {
    if(GameState.infiniteUses) return;
    const prop =
      this.getActiveCastSpellProperty?.(propertyIndex) ||
      this.properties?.[propertyIndex | 0];
    if(!prop){
      // Fallback: legacy charges→stack when property missing
      if(this.charges > 1){
        this.charges -= 1;
        return;
      }
      if(this.charges === 1){
        this.removeFromCasterInventory(oCaster, 1);
        return;
      }
      const stack = this.getStackSize();
      if(stack <= 1){
        this.removeFromCasterInventory(oCaster, 1);
      }else{
        this.setStackSize(stack - 1);
      }
      return;
    }

    const result = applyDecrementUses({
      costValue: prop.costValue | 0,
      charges: this.charges | 0,
      stackSize: this.getStackSize() | 0,
      usesPerDay: prop.usesPerDay | 0,
      useable: prop.useable,
      itemType: this.baseItem?.itemType,
    });
    this.charges = result.charges;
    this.setStackSize(result.stackSize);
    prop.usesPerDay = result.usesPerDay;
    prop.useable = result.useable;
    const usedUp = !takesCharges(prop.costValue) ||
      settleChargePowers(this.properties ?? [prop], this.charges | 0, this.baseItem?.itemType ?? -1);
    if(result.destroyItem && usedUp){
      this.removeFromCasterInventory(oCaster, 1);
    }
  }

  /**
   * Party inventory lives in InventoryManager; creature inventory on GameObject.
   */
  private removeFromCasterInventory(oCaster: Creature | undefined, nCount: number = 1): void {
    if(!oCaster) return;
    const usedUp = this.getStackSize() <= nCount;
    if(oCaster.isPartyMember?.() || oCaster.isPlayer || oCaster.isPM){
      GameState.InventoryManager.removeItem(this, nCount);
    }else{
      oCaster.removeItem?.(this, nCount);
    }
    if(usedUp) notifyModuleItemLost(this, oCaster);
  }

  /**
   * InstantUseItem — inventory Use Item (immediate SpellCastAndImpact).
   * During combat sets a 3s lockout (TLK 42409 / one item per round).
   */
  instantUseItem(oCaster: Creature): boolean {
    if(!oCaster) return false;

    if(
      oCaster.isHostileCombatEngaged?.() &&
      (oCaster.instantItemCooldownMs || 0) > 0
    ){
      GameState.FeedbackMessageManager?.AddStrRef?.(TLK_ITEM_USE_COMBAT_ROUND);
      return false;
    }

    checkForfeitOnItemUse(oCaster, this, true);

    for(let i = 0, len = this.properties.length; i < len; i++){
      const property = this.properties[i];
      if(!property.isUseable() || !property.is(ModuleItemProperty.CastSpell) || property.subType == null){
        continue;
      }

      const spell = new TalentSpell(property.subType);
      oCaster.spellCastItem = this;
      const cast = new SpellCastInstance(oCaster, oCaster, spell);
      cast.applySpellData();
      cast.castItem = this;
      cast.conjureTime = 0;
      cast.allowCounterSpell = false;
      // InstantUseItem still SpellCastAndImpact — stamp caster level
      // GetSpellCastItem; delay impact when the spell is a throw / projectile.
      const lastClass = oCaster.classes?.[oCaster.classes.length - 1];
      oCaster.baseClassLevel = (lastClass?.level | 0);
      oCaster.itemSpellCastActive = true;
      spell.setCasterLevel?.(oCaster.baseClassLevel);

      if(shouldDelaySpellImpactToLanding(spell, false)){
        cast.impactAtProjectileLanding = true;
        const pathType = resolveSpellProjectilePathType(spell.projtype) || 6;
        // Self-target InstantUse — flight distance ~0; still honor path-6 hang
        const flightMs = calculateLastSpellProjectileTimeMs(0.01, pathType);
        cast.castTime = Math.max(1, flightMs);
        oCaster.area?.attachSpellInstance?.(cast);
        cast.init();
      }else{
        cast.castTime = 0;
        oCaster.area?.attachSpellInstance?.(cast);
        cast.init();
        cast.impact();
        cast.completed = true;
        oCaster.itemSpellCastActive = false;
      }

      this.decrementUses(oCaster);

      if(oCaster.combatData?.combatState){
        oCaster.instantItemCooldownMs = INSTANT_ITEM_USE_COOLDOWN_MS;
      }
      return true;
    }
    return false;
  }

  /**
   * Use item on a target. HUD / scripted UseItem uses combat-round cast;
   * non-CastSpell props keep direct action enqueue.
   */
  useItemOnObject(oCaster: Creature, oTarget: GameObject, options: { isUserAction?: boolean } = {}){
    if(oCaster?.getCommadable?.() === false) return;
    if(this.properties.some((property) => property.isUseable())){
      checkForfeitOnItemUse(oCaster, this, false);
    }
    for(let i = 0, len = this.properties.length; i < len; i++){
      let property = this.properties[i];
      if(!property.isUseable()){ continue; }

      if(property.is(ModuleItemProperty.CastSpell)){
        // UseItem → AddItemCastSpellActions (combat round path)
        this.scheduleItemCastSpell(oCaster, oTarget, property.subType, {
          isUserAction: options.isUserAction,
          activePropertyIndex: i,
        });
      }else if(property.is(ModuleItemProperty.ThievesTools)){
        const action = new GameState.ActionFactory.ActionUnlockObject();
        action.setParameter(0, ActionParameterType.DWORD, oTarget);
        action.setParameter(1, ActionParameterType.DWORD, this);
        oCaster.actionQueue.add(action);
      }else if(property.is(ModuleItemProperty.Trap)){
        if(oCaster.area?.canPartySetMines() === false) return;
        const action = new GameState.ActionFactory.ActionSetMine();
        action.setParameter(0, ActionParameterType.DWORD, this);
        action.setParameter(1, ActionParameterType.DWORD, oTarget);
        action.setParameter(2, ActionParameterType.FLOAT, oTarget.position.x);
        action.setParameter(3, ActionParameterType.FLOAT, oTarget.position.y);
        action.setParameter(4, ActionParameterType.FLOAT, oTarget.position.z);
        oCaster.actionQueue.add(action);
      }else if(property.is(ModuleItemProperty.Droid_Repair_Kit)){
        const skill = new GameState.TalentSkill(SkillType.REPAIR);
        skill.useTalentOnObject(oTarget, oCaster, 0, this);
      }else if(property.is(ModuleItemProperty.Computer_Spike)){
        // Consume spike and grant temporary Computer Use bonus (costValue from property table)
        const bonus = Math.max(1, property.getValue?.() || property.costValue || 1);
        const effect = new GameState.GameEffectFactory.EffectSkillIncrease();
        effect.setCreator(oCaster);
        effect.setInt(0, SkillType.COMPUTER_USE);
        effect.setInt(1, bonus);
        effect.setInt(2, GameState.SWRuleSet.racialTypeCount);
        effect.setDurationType(GameEffectDurationType.TEMPORARY);
        effect.setDuration(120); // seconds — lasts through typical computer use
        oCaster.addEffect(effect);

        if(!GameState.infiniteUses){
          const inventory = oCaster.getInventory();
          if(inventory.includes(this)){
            const stack = this.getStackSize();
            if(stack <= 1){
              const idx = inventory.indexOf(this);
              if(idx >= 0) inventory.splice(idx, 1);
              this.destroy();
            }else{
              this.setStackSize(stack - 1);
            }
          }
        }
      }
    }
  }

  load(){
    // An item a module lays out only names its template; a saved one holds everything.
    const root = this.template.RootNode;
    if(!this.loaded && this.placedInWorld && root.hasField('TemplateResRef') && !root.hasField('BaseItem')){
      const merged = GameObjectLoadPipeline.mergeBlueprint(this.template, {
        refField: 'TemplateResRef',
        resourceKey: 'uti',
      });
      if(!merged) return false;
    }

    const instanceOverlay = ItemInstanceOverlay.capture(this.template.RootNode);

    if(!this.loaded && this.getEquippedRes()){
      const merged = GameObjectLoadPipeline.mergeBlueprint(this.template, {
        refField: 'EquippedRes',
        resourceKey: 'uti',
        runtimeResRef: this.getEquippedRes(),
      });
      if(merged){
        this.initProperties();
        ItemInstanceOverlay.apply(this, instanceOverlay);
        this.loaded = true;
        return true;
      }else{
        console.error('Failed to load Item template');
        if(this.template instanceof GFFObject){
          this.initProperties();
          ItemInstanceOverlay.apply(this, instanceOverlay);
          this.loaded = true;
        }
        return false;
      }
    }else if(!this.loaded && this.getInventoryRes()){
      const merged = GameObjectLoadPipeline.mergeBlueprint(this.template, {
        refField: 'InventoryRes',
        resourceKey: 'uti',
        runtimeResRef: this.getInventoryRes(),
      });
      if(merged){
        this.initProperties();
        ItemInstanceOverlay.apply(this, instanceOverlay);
        this.loaded = true;
        return true;
      }else{
        console.error('Failed to load Item template');
        if(this.template instanceof GFFObject){
          this.initProperties();
          ItemInstanceOverlay.apply(this, instanceOverlay);
          this.loaded = true;
        }
        return false;
      }
    }else{
      //We already have the template (From SAVEGAME)
      this.initProperties();
      this.loaded = true;
      // this.loadScripts;
      return true;
    }
  }

  /** The item's model resref: the base item's default model with this item's model variation. */
  /** The item's own model. */
  getModelResRef(): string {
    if(!this.baseItem) return '';
    return cleanResRef(this.baseItem.itemClass)+'_'+(('000'+this.getModelVariation()).slice(-3));
  }

  /** The item's own model or, when there is none, its kind's default exactly as the table names it. */
  async loadModelData(): Promise<OdysseyModel> {
    try{
      return await MDLLoader.loader.load(this.getModelResRef());
    }catch(e){
      return await MDLLoader.loader.load(cleanResRef(this.baseItem?.defaultModel));
    }
  }

  async loadModel(): Promise<GpuOdysseyModel> {
    if(!this.baseItem){ 
      this.model = GameModels.empty();
      return this.model;
    }

    try{
      const mdl = await this.loadModelData();
      const model = await GameModels.create(mdl, {
        context: this.context,
        lighting: true,
        castShadow: true,
        hologram: !!this.possessor?.isHologram,
        // envmap assign — baseitems.2da PartEnvMap flags item parts to receive the
        // area envmap ("DEFAULT" resolves to the area's DefaultEnvMap, if it has one).
        envMapOverride: this.baseItem.partEnvMap ? 'DEFAULT' : undefined,
      });
      this.model = model;
      return this.model;
    }catch(e){
      this.model = GameModels.empty();
      return this.model;
    }
  }

  /** Desired PowerItem state — true while combat-powered. */
  poweredDesired: boolean = false;
  /** Queue looping `powered` after non-looping `powerup` finishes (PowerItem). */
  pendingPoweredAnim: boolean = false;

  /**
   * Set the weapon powered state and update the powered animation.
   * PowerItem plays powerup then queues powered (flag 0x20 follow-up).
   * @param powered - Whether the weapon should be powered
   * @param transition - false switches at once: no blade growing or shrinking,
   * and no sound for it
   */
  setPowered(powered: boolean, transition = true){
    this.poweredDesired = powered;
    this.updatePoweredSound(powered, transition);
    if(!(this.model instanceof GpuOdysseyModel)){ return; }
    const currentAnimL = this.model.animationManager.currentAnimation || this.model.odysseyAnimationMap.get('off');
    if(!currentAnimL){ return; }
    const name = (currentAnimL.name || '').toLowerCase();

    if(!transition){
      const alreadyThere = powered ? ['powerup', 'powered'] : ['powerdown', 'off'];
      if(alreadyThere.includes(name)){ return; }
      this.pendingPoweredAnim = false;
      this.model.playAnimation(powered ? 'powered' : 'off', true);
      return;
    }

    //power up
    if(powered){
      switch(name){
        case 'off':
        case 'powerdown':
          this.pendingPoweredAnim = true;
          this.model.playAnimation('powerup');
        break;
        case 'powerup':
          this.pendingPoweredAnim = true;
        break;
        case 'powered':
          this.pendingPoweredAnim = false;
        break;
        default:
          this.pendingPoweredAnim = false;
          this.model.playAnimation('powered', true);
        break;
      }
      return;
    }

    this.pendingPoweredAnim = false;
    //power down
    switch(name){
      case 'powered':
      case 'powerup':
        this.model.playAnimation('powerdown');
      break;
      case 'powerdown':
      break;
      default:
        this.model.playAnimation('off', true);
      break;
    }
  }

  private poweredSound?: PoweredItemSound;

  private updatePoweredSound(powered: boolean, transition: boolean){
    if(this.baseItem?.poweredItem !== 1){ return; }
    if(powered){
      // Nothing is heard while an area loads or in a minigame.
      if(!(this.model instanceof GpuOdysseyModel)){ return; }
      if(GameState.Mode === EngineMode.LOADING || GameState.module?.area?.miniGame){ return; }
      this.poweredSound ??= new PoweredItemSound(this.baseItem);
    }
    if(!this.poweredSound){ return; }
    const at = this.model instanceof GpuOdysseyModel
      ? this.model.getWorldPosition(new Vector3())
      : this.possessor?.position ?? this.position;
    void this.poweredSound.setOn(powered, at, transition);
  }

  /**
   * Advance powerup → powered chain after the item Gob updates.
   * Call each frame from creature updateItems while the model is ticking.
   */
  updatePoweredAnimation(){
    if(!this.pendingPoweredAnim || !(this.model instanceof GpuOdysseyModel)){ return; }
    const anim = this.model.animationManager.currentAnimation;
    const name = (anim?.name || '').toLowerCase();
    // powerup finished (cleared) or already past it
    if(!anim || name !== 'powerup'){
      this.pendingPoweredAnim = false;
      if(this.poweredDesired){
        this.model.playAnimation('powered', true);
      }
    }
  }

  /**
   * Play a fire-forget gesture clip on this item Gob (AnimBaseWield path).
   * Used for weapon flourish while body drive continues on the creature model.
   */
  playWeaponGesture(clipName: string): boolean {
    if(!(this.model instanceof GpuOdysseyModel) || !clipName){ return false; }
    const name = clipName.toLowerCase().trim();
    if(!this.model.odysseyAnimationMap?.has(name)){ return false; }
    this.model.playAnimation(name, false);
    return true;
  }

  /** The latest special attack's visual; it rides on the weapon until the next one. */
  private specialAttackModel: GpuOdysseyModel | undefined;
  private specialAttackCount = 0;

  /**
   * Play a special attack's visual on this weapon.
   * @param resRef - Model with an `impact` clip
   * @param node - Weapon node it hangs from, '' for the weapon itself
   */
  async playSpecialAttackVisual(resRef: string, node: string): Promise<void> {
    this.specialAttackModel?.dispose();
    this.specialAttackModel = undefined;
    const count = ++this.specialAttackCount;
    try{
      const mdl = await MDLLoader.loader.load(resRef);
      const visual = await GameModels.create(mdl, { animatedByOwner: true, context: this.context });
      const weapon = this.model;
      const superseded = count !== this.specialAttackCount;
      if(superseded || !(weapon instanceof GpuOdysseyModel) || (node && !weapon.hasNode(node))){
        visual.dispose();
        return;
      }
      weapon.mount(node, visual);
      visual.playAnimation('impact');
      this.specialAttackModel = visual;
    }catch(e){
      console.warn('Item.playSpecialAttackVisual', resRef, e);
    }
  }

  updateSpecialAttackVisual(delta = 0){
    this.specialAttackModel?.update(delta);
  }

  static FromResRef(resRef: string): Item {
    const buffer = ResourceLoader.loadCachedResource(ResourceTypes['uti'], resRef);
    if(buffer){
      const item = new Item(new GFFObject(buffer));
      item.initProperties();
      return item;
    }
    return undefined;
  }

  getSpells(){
    let spells = [];

    //propertyName, subType, costTable, costValue, param1, param1Value, chanceAppear, usesPerDay, useable, upgradeType
    for(let i = 0, len = this.properties.length; i < len; i++){
      let property = this.properties[i];
      //Activate Item
      if(property.propertyName == ModuleItemProperty.CastSpell){
        spells.push(new TalentSpell(property.subType));
      }
    }

    return spells;
  }

  initProperties(){
    if(this.loaded){
      return;
    }

    const needsRegister = !this.initialized;
    const runtime = getDefaultRuntimeContext();
    itemSerializer.deserialize(this, this.template);
    if(this.placedInWorld){
      itemSerializer.deserializeGroundState(this, this.template, runtime.toDeserializeContext());
      for(const effect of this.effects){
        effect.setAttachedObject(this);
        effect.loadModel();
      }
    }

    if(this.baseItemId !== undefined && this.baseItemId !== null){
      this.baseItem = BaseItem.From2DA(this.baseItemId);
    }
    if(!(this as any)._bodyVariationFromGff && this.baseItem?.modelType == 1){
      const letter = this.baseItem.bodyVar;
      if(typeof letter === 'string' && letter.length){
        this.bodyVariation = Math.max(0, letter.toUpperCase().charCodeAt(0) - 64);
      }
    }

    this.weaponSound = runtime.getSWRuleSet?.()?.weaponSounds?.[this.baseItem?.weaponMaterialType];

    if(needsRegister){
      runtime.register(this);
    }
    this.initialized = true;
  }

  setPossessor( oCreature: GameObject){
    // Whatever the player comes to hold can be put down again or stolen.
    if(oCreature && oCreature !== this.possessor && oCreature === GameState.PartyManager?.Player){
      this.dropable = 1;
      this.pickpocketable = 1;
    }
    this.possessor = oCreature;
  }

  getPossessor(){
    return this.possessor;
  }

  /** Whether the creature's equipment comes from the party's items and goes back to them. */
  private tradesWithParty(oCreature: Creature): boolean {
    const manager = GameState.PartyManager;
    return manager.party.indexOf(oCreature) >= 0 || (!!oCreature && manager.equippingCrew === oCreature);
  }

  /**
   * Takes this item out of the holder's inventory to equip it. From a stack,
   * one item splits off and that copy is what gets equipped, so every equipped
   * item is its own object. Returns the item that was equipped.
   */
  onEquip(oCreature: Creature, slot = 0): Item {
    console.log('Item.onEquip', oCreature, this);
    let equipped: Item = this;
    if((this.getStackSize?.() ?? 1) > 1){
      equipped = this.split(1);
    }else if(this.tradesWithParty(oCreature)){
      GameState.InventoryManager.removeItem(this);
    }else{
      oCreature.removeItem(this, 1);
    }
    equipped.applyEquippedEffects(oCreature, slot);
    equipped.setPossessor(oCreature);
    return equipped;
  }

  /**
   * Effects this item puts on whoever wears it in `slot`. They last while it
   * is equipped and belong to the item, so taking it off removes them. A save
   * drops them on load and the worn item puts them back.
   */
  applyEquippedEffects(oCreature: Creature, slot = 0){
    for(const effect of createEquippedItemEffects(this, slot)){
      oCreature.addEffect(effect, GameEffectDurationType.EQUIPPED);
    }
    if(!this.isDisguise()) return;
    oCreature.removeEffectsByType( GameEffectType.EffectDisguise ); //EFFECT_DISGUISE
    let eDisguise = new EffectDisguise();
    eDisguise.setInt(0, this.getDisguiseAppearanceId());
    eDisguise.setCreator(this);
    eDisguise.setDurationType(GameEffectDurationType.EQUIPPED);
    eDisguise.setAttachedObject(oCreature);
    oCreature.addEffect( eDisguise );
  }

  /** Set while a destroyed item is taken out of its equipment slot. */
  removingFromPossessor = false;

  onUnEquip(oCreature: Creature){
    console.log('Item.onUnEquip', oCreature, this);
    oCreature.removeEffectsByCreator(this);
    if(this.poweredDesired){ this.setPowered(false, false); }
    // A destroyed item only leaves its slot; it goes to no inventory.
    if(this.removingFromPossessor){
      this.setPossessor(undefined);
      return;
    }
    if(this.tradesWithParty(oCreature)){
      withBagOf(oCreature, () => GameState.InventoryManager.addItem(this));
    }else{
      oCreature.addItem(this);
    }
    this.setPossessor(undefined);
  }

  destroy(): void {
    this.removeFromPossessor();
    this.poweredSound?.dispose();
    this.poweredSound = undefined;
    this.specialAttackModel?.dispose();
    this.specialAttackModel = undefined;
    super.destroy();
    if(this.placedInWorld){
      if(this.area) this.area.detachObject(this);
    }
  }

  /**
   * A destroyed item leaves whatever held it: the party inventory, its owner's
   * inventory, or the slot it was equipped in. Scripts that use up spikes,
   * parts or quest items rely on this.
   */
  removeFromPossessor(): void {
    const bag = GameState.InventoryManager ? bagHolding(this) : undefined;
    if(bag) bag.splice(bag.indexOf(this), 1);

    const holder: any = this.possessor;
    if(holder){
      const list: Item[] | undefined = holder.inventory;
      const index = list ? list.indexOf(this) : -1;
      if(index >= 0) list.splice(index, 1);
      const equipment = holder.equipment;
      if(equipment){
        for(const key of Object.keys(equipment)){
          if(equipment[key] !== this) continue;
          const slot = (ModuleCreatureArmorSlot as any)[key];
          if(typeof holder.unequipSlot === 'function' && typeof slot === 'number'){
            this.removingFromPossessor = true;
            try{
              holder.unequipSlot(slot);
            }finally{
              this.removingFromPossessor = false;
            }
          }
          if(equipment[key] === this) equipment[key] = undefined;
        }
      }
    }
    this.possessor = undefined;
  }

  save(){
    return itemSerializer.serialize(this, {
      gameKey: GameState.GameKey == GameEngineType.TSL ? 'k2' : 'k1',
    });
  }

}
