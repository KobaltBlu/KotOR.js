/** GetPersonalActions / IsLeaderUsableItem item_type constants. */
export const ItemTypeCategory = {
  OTHER: 0x19,
  STEALTH_DEVICE: 0x2c,
  MEDICAL_A: 0x2d,
  MEDICAL_B: 0x2f,
  MEDICAL_C: 0x1a,
  MINE: 0x1c,
  /** Security / programming spikes (baseitems ItemType). */
  SECURITY_SPIKES: 0x1b,
  GRENADE: 6,
  /** Droid utility / shield / forearm bands — CastSpell under OTHER mask. */
  DROID_UTILITY: 0x0c,
  DROID_SHIELD: 0x0d,
  FOREARM_BANDS: 0x14,
} as const;

/** Racialtypes.2da rows used by CheckItemRaceRestrictions droid_or_human. */
export const RACE_DROID = 5;
export const RACE_HUMAN = 6;

/**
 * CheckItemRaceRestrictions droid_or_human:
 * 1 = human (race 6), 2 = droid (race 5).
 */
export function passesDroidOrHumanRestriction(race: number, droidOrHuman: number): boolean {
  const doh = droidOrHuman | 0;
  if(!doh) return true;
  if(doh === 1) return race === RACE_HUMAN;
  if(doh === 2) return race === RACE_DROID;
  return true;
}

/** CreateUsableItemEntry: medpac / droid repair — caster HP only. */
export function isSelfMedicalItemType(itemType: number): boolean {
  return itemType === ItemTypeCategory.MEDICAL_A || itemType === ItemTypeCategory.MEDICAL_C;
}

/** CreateUsableItemEntry: squad kit — any party member injured. */
export function isSquadMedicalItemType(itemType: number): boolean {
  return itemType === ItemTypeCategory.MEDICAL_B;
}

/** CastSpell item types that also require spells.ItemTargeting == 1. */
export function isSpecialOtherCastSpellItemType(itemType: number): boolean {
  return (
    itemType === ItemTypeCategory.DROID_UTILITY ||
    itemType === ItemTypeCategory.DROID_SHIELD ||
    itemType === ItemTypeCategory.FOREARM_BANDS
  );
}

/** @deprecated use isSpecialOtherCastSpellItemType + ItemTypeCategory.OTHER */
export function isOtherCastSpellItemType(itemType: number): boolean {
  return (
    itemType === ItemTypeCategory.OTHER ||
    isSpecialOtherCastSpellItemType(itemType)
  );
}

export function isMedicalItemType(itemType: number): boolean {
  return (
    itemType === ItemTypeCategory.MEDICAL_A ||
    itemType === ItemTypeCategory.MEDICAL_B ||
    itemType === ItemTypeCategory.MEDICAL_C
  );
}

/**
 * CheckItemRaceRestrictions denysubrace:
 * item denied when (denySubrace & (1 << subraceIndex)) != 0.
 */
export function passesDenySubraceMask(subraceIndex: number, denySubrace: number): boolean {
  const deny = denySubrace | 0;
  if(!deny) return true;
  return (deny & (1 << (subraceIndex & 31))) === 0;
}

/**
 * GetSimpleAlignmentGoodEvil
 * adjustAlignment labels: 1 = NEUTRAL, 2 = LIGHT, 3 = DARK.
 */
export const SimpleAlignment = {
  NEUTRAL: 1,
  LIGHT: 2,
  DARK: 3,
} as const;

export function getSimpleAlignmentGoodEvil(goodEvil: number): number {
  const ge = goodEvil | 0;
  if(ge < 0x29) return SimpleAlignment.DARK;
  return ge > 0x3b ? SimpleAlignment.LIGHT : SimpleAlignment.NEUTRAL;
}

/** Property snapshot used by CanUseItem UseLimitation helpers. */
export type UseLimitationProp = {
  propertyName: number;
  subType: number;
  useable: boolean;
  /** Number the property's cost table row holds (the score an ability limit asks for). */
  costValueAmount?: number;
};

const IPRP_USE_LIMIT_SUBRACE = 0x3d;
const IPRP_USE_LIMIT_GENDER = 0x3c;
const IPRP_USE_LIMIT_CHARACTER = 0x3e;
const IPRP_USE_LIMIT_ABILITY = 0x45;
const IPRP_USE_LIMIT_ALIGN = 0x2b; // ModuleItemProperty.UseLimitationAlignmentGroup
const IPRP_USE_LIMIT_CLASS = 0x2c;
const IPRP_USE_LIMIT_RACIAL = 0x2d;
const IPRP_USE_LIMIT_FEAT = 0x39;
const IPRP_CAST_SPELL = 10;
/** CastSpell subtype that skips droid_or_human in CheckItemRaceRestrictions. */
export const CAST_SPELL_SKIP_DROID_OR_HUMAN = 0x81;

function hasUseableProp(props: UseLimitationProp[], propertyName: number): boolean {
  for(let i = 0; i < props.length; i++){
    if(props[i].useable && props[i].propertyName === propertyName) return true;
  }
  return false;
}

/**
 * CheckProficiencies: the item must have an equipable slot, and the creature
 * must own every baseitems reqfeat0..4 the item lists (AND, not OR).
 * Bypass when HasFeat(PROFICIENCY_ALL / 0x5d).
 */
export function checkProficienciesPure(
  equipableSlots: number,
  requiredFeats: number[],
  hasFeat: (featId: number) => boolean,
  hasProficiencyAll: boolean
): boolean {
  if(!(equipableSlots | 0)) return false;
  if(hasProficiencyAll) return true;
  for(let i = 0; i < requiredFeats.length; i++){
    const featId = requiredFeats[i];
    if(typeof featId !== 'number' || featId < 0) continue;
    if(!hasFeat(featId)) return false;
  }
  return true;
}

/**
 * CheckItemAlignmentRestrictions.
 * Bypass when HasFeat(PROFICIENCY_ALL / 0x5d).
 */
export function checkItemAlignmentRestrictions(
  props: UseLimitationProp[],
  simpleAlignment: number,
  hasProficiencyAll: boolean
): boolean {
  if(!hasUseableProp(props, IPRP_USE_LIMIT_ALIGN)) return true;
  if(hasProficiencyAll) return true;
  const align = simpleAlignment & 0xff;
  for(let i = 0; i < props.length; i++){
    const p = props[i];
    if(!p.useable || p.propertyName !== IPRP_USE_LIMIT_ALIGN) continue;
    if((p.subType & 0xff) !== align) return false;
  }
  return true;
}

/**
 * TSL alignment limits: any one that matches is enough, and they read the
 * alignment value itself. 0 = anyone, 1 = neutral, 2 = light, 3 = dark,
 * 4 = fully dark, 5 = fully light.
 */
export function checkItemAlignmentRestrictionsTSL(
  props: UseLimitationProp[],
  goodEvil: number,
  hasProficiencyAll: boolean
): boolean {
  if(!hasUseableProp(props, IPRP_USE_LIMIT_ALIGN)) return true;
  if(hasProficiencyAll) return true;
  return props.some((p) => {
    if(!p.useable || p.propertyName !== IPRP_USE_LIMIT_ALIGN) return false;
    switch(p.subType){
      case 0: return true;
      case 1: return goodEvil > 40 && goodEvil < 60;
      case 2: return goodEvil >= 60;
      case 3: return goodEvil <= 40;
      case 4: return goodEvil === 0;
      case 5: return goodEvil === 100;
      default: return false;
    }
  });
}

/**
 * TSL gender limits: every one has to match. A limit to men or women also
 * accepts creatures of the "both" gender (2).
 */
export function checkItemGenderRestrictions(props: UseLimitationProp[], gender: number): boolean {
  return props.every((p) => {
    if(!p.useable || p.propertyName !== IPRP_USE_LIMIT_GENDER) return true;
    return p.subType === gender || ((p.subType === 0 || p.subType === 1) && gender === 2);
  });
}

/**
 * TSL limits to named characters: any one that matches is enough. Row 0 is the
 * player's own character, the other rows of iprp_pc.2da name a creature tag.
 */
export function checkItemCharacterRestrictions(
  props: UseLimitationProp[],
  isPlayerCharacter: boolean,
  tag: string,
  expectedTag: (row: number) => string
): boolean {
  if(!hasUseableProp(props, IPRP_USE_LIMIT_CHARACTER)) return true;
  return props.some((p) => {
    if(!p.useable || p.propertyName !== IPRP_USE_LIMIT_CHARACTER) return false;
    if(p.subType === 0) return isPlayerCharacter;
    return expectedTag(p.subType).toLowerCase() === tag.toLowerCase();
  });
}

/**
 * TSL minimum ability scores, against the score without bonuses. Every one has
 * to be met. A limit on Intelligence reads Constitution, as in the game.
 */
export function checkItemAbilityRestrictions(
  props: UseLimitationProp[],
  scores: { str: number, dex: number, con: number, wis: number, cha: number }
): boolean {
  const byRow = [scores.str, scores.dex, scores.con, scores.con, scores.wis, scores.cha];
  return props.every((p) => {
    if(!p.useable || p.propertyName !== IPRP_USE_LIMIT_ABILITY) return true;
    const score = byRow[p.subType];
    return score === undefined || score >= (p.costValueAmount ?? 0);
  });
}

/** Robes and light suits Bao-Dur's arm doesn't fit in (TSL). */
const BAO_DUR_REFUSED_BASE_ITEMS = new Set([0x23, 0x24, 0x25, 0x61, 0x62, 0x63, 0x64, 0x66]);

export function passesBaoDurRestriction(tag: string, baseItemId: number): boolean {
  return tag.toLowerCase() !== 'baodur' || !BAO_DUR_REFUSED_BASE_ITEMS.has(baseItemId);
}

/**
 * CheckItemClassRestrictions.
 * OR across UseLimitationClass props — any matching class passes.
 */
export function checkItemClassRestrictions(
  props: UseLimitationProp[],
  classIds: number[],
  hasProficiencyAll: boolean
): boolean {
  if(!hasUseableProp(props, IPRP_USE_LIMIT_CLASS)) return true;
  if(hasProficiencyAll) return true;
  for(let i = 0; i < props.length; i++){
    const p = props[i];
    if(!p.useable || p.propertyName !== IPRP_USE_LIMIT_CLASS) continue;
    for(let c = 0; c < classIds.length; c++){
      if((classIds[c] & 0xff) === (p.subType & 0xff)) return true;
    }
  }
  return false;
}

/**
 * CheckItemFeatRestrictions.
 * Fail when any UseLimitationFeat has zero remaining uses.
 * Menu uses hasFeat as remaining-uses proxy (non-zero if owned).
 */
export function checkItemFeatRestrictions(
  props: UseLimitationProp[],
  hasFeat: (featId: number) => boolean,
  hasProficiencyAll: boolean
): boolean {
  if(!hasUseableProp(props, IPRP_USE_LIMIT_FEAT)) return true;
  if(hasProficiencyAll) return true;
  for(let i = 0; i < props.length; i++){
    const p = props[i];
    if(!p.useable || p.propertyName !== IPRP_USE_LIMIT_FEAT) continue;
    if(!hasFeat(p.subType | 0)) return false;
  }
  return true;
}

/**
 * CheckItemRaceRestrictions UseLimitationRacial branch
 * (after denysubrace clear): if prop exists, creature race must match a subtype.
 */
export function checkItemUseLimitationRacial(
  props: UseLimitationProp[],
  race: number,
  subraceIndex: number = 0,
  checkSubrace: boolean = false
): boolean {
  // TSL: a limit to a subrace counts beside the race ones, and never for droids
  const limited = hasUseableProp(props, IPRP_USE_LIMIT_RACIAL) ||
    (checkSubrace && hasUseableProp(props, IPRP_USE_LIMIT_SUBRACE));
  if(!limited) return true;
  for(let i = 0; i < props.length; i++){
    const p = props[i];
    if(!p.useable) continue;
    if(p.propertyName === IPRP_USE_LIMIT_RACIAL && (p.subType & 0xff) === (race & 0xff)) return true;
    if(
      checkSubrace && p.propertyName === IPRP_USE_LIMIT_SUBRACE &&
      race !== RACE_DROID && p.subType === subraceIndex
    ) return true;
  }
  return false;
}

/**
 * Whether CastSpell subtype 0x81 is present (skips droid_or_human).
 */
export function hasCastSpellSkipDroidOrHuman(props: UseLimitationProp[]): boolean {
  for(let i = 0; i < props.length; i++){
    const p = props[i];
    if(
      p.useable &&
      p.propertyName === IPRP_CAST_SPELL &&
      (p.subType & 0xff) === CAST_SPELL_SKIP_DROID_OR_HUMAN
    ){
      return true;
    }
  }
  return false;
}

/**
 * CheckItemRaceRestrictions core (droid_or_human + deny + UseLimitationRacial).
 */
export function checkItemRaceRestrictionsPure(
  race: number,
  subraceIndex: number,
  droidOrHuman: number,
  denySubrace: number,
  props: UseLimitationProp[],
  checkSubrace: boolean = false
): boolean {
  const skipDoh = hasCastSpellSkipDroidOrHuman(props);
  if(!skipDoh && !passesDroidOrHumanRestriction(race, droidOrHuman)){
    return false;
  }
  if(!passesDenySubraceMask(subraceIndex, denySubrace)){
    return false;
  }
  return checkItemUseLimitationRacial(props, race, subraceIndex, checkSubrace);
}
