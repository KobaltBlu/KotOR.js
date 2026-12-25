/**
 * Feats given without a pick: a class's own, a TSL companion's own, and the
 * ones a companion may never have.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { companionFeatLevel, isFeatBarredForCompanion, isFeatGrantedAt } from '@engine/rules/grantedFeats';

/** A class whose list grants a feat at `classGranted` (none: the feat is off the list). */
const classWith = (jedi = false): any => ({
  isFeatAvailable: (feat: any) => feat.classGranted != null,
  getFeatStatus: (feat: any) => (feat.classGranted != null ? 3 : 4),
  getFeatGrantedLevel: (feat: any) => feat.classGranted,
  isJedi: () => jedi,
});
const at = (classLevel: number, characterLevel = classLevel, jediLevel = 0) => ({ classLevel, characterLevel, jediLevel });

describe('companion feat columns', () => {
  it('reads the column named after the companion, whatever the case of the tag', () => {
    expect(companionFeatLevel({ handmaiden: 11 }, 'Handmaiden')).toBe(11);
    expect(companionFeatLevel({ handmaiden: 11 }, 'atton')).toBe(0);
    expect(companionFeatLevel({ handmaiden: 11 }, '')).toBe(0);
  });

  it('treats 255 as barred, not as a level', () => {
    expect(companionFeatLevel({ baodur: 255 }, 'baodur')).toBe(0);
    expect(isFeatBarredForCompanion({ baodur: 255 }, 'baodur')).toBe(true);
    expect(isFeatBarredForCompanion({ kreia: 255 }, 'kreia')).toBe(true);
    expect(isFeatBarredForCompanion({ kreia: 255 }, 'baodur')).toBe(false);
    expect(isFeatBarredForCompanion({}, 'kreia')).toBe(false);
  });
});

describe('isFeatGrantedAt', () => {
  it('gives a companion feat at that character level only', () => {
    const echaniStrike2: any = { handmaiden: 11 };
    expect(isFeatGrantedAt(210, echaniStrike2, classWith(), 'handmaiden', at(11))).toBe(true);
    expect(isFeatGrantedAt(210, echaniStrike2, classWith(), 'handmaiden', at(12))).toBe(false);
    // Soldier 7 / Guardian 4 is character level 11.
    expect(isFeatGrantedAt(210, echaniStrike2, classWith(true), 'handmaiden', at(4, 11, 4))).toBe(true);
    expect(isFeatGrantedAt(210, echaniStrike2, classWith(), '', at(11))).toBe(false);
  });

  it('gives a class feat at the class level, unless the companion is barred', () => {
    const heavyArmour: any = { classGranted: 3, baodur: 255 };
    expect(isFeatGrantedAt(4, heavyArmour, classWith(), 'atton', at(3, 8))).toBe(true);
    expect(isFeatGrantedAt(4, heavyArmour, classWith(), 'atton', at(4, 3))).toBe(false);
    expect(isFeatGrantedAt(4, heavyArmour, classWith(), 'baodur', at(3))).toBe(false);
  });

  it('gives Unarmed Specialist by total Jedi level', () => {
    const unarmed3: any = { classGranted: 10 };
    // Guardian 7 / Weapon Master 3.
    expect(isFeatGrantedAt(214, unarmed3, classWith(true), '', at(3, 10, 10))).toBe(true);
    expect(isFeatGrantedAt(214, unarmed3, classWith(true), '', at(10, 17, 17))).toBe(false);
    expect(isFeatGrantedAt(214, unarmed3, classWith(false), '', at(10, 10, 0))).toBe(false);
  });
});
