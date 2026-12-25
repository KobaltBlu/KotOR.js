/**
 * Feats a character is given without a pick: by class, by companion (TSL) and
 * by being the player character (TSL).
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file grantedFeats.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
import type { CreatureClass } from "@engine/combat/CreatureClass";
import type { TalentFeat } from "@engine/talents/TalentFeat";

/** TSL feats that only steer the engine: given silently and never offered. */
const HIDDEN_FEATS = [207, 238];

/** Unarmed Specialist I to VIII: given by total Jedi level, not by class level. */
const FEAT_UNARMED_SPECIALIST_FIRST = 212;
const FEAT_UNARMED_SPECIALIST_LAST = 219;

/** Companions whose feat.2da column lists the character level they learn a feat at. */
const COMPANION_FEAT_COLUMNS = ['handmaiden', 'baodur', 'hanharr', 'hk47', 'g0t0', 'atton'] as const;

/** Companions whose feat.2da column can bar them from a feat. */
const COMPANION_BARRED_COLUMNS = ['baodur', 'kreia'] as const;

/** -1 in the table's byte columns. */
const BARRED = 255;

type ClassColumns = 'isFeatAvailable' | 'getFeatStatus' | 'getFeatGrantedLevel' | 'isJedi';

export interface GrantedFeatLevels {
  /** Level in the class being levelled. */
  classLevel: number;
  /** Level over all classes. */
  characterLevel: number;
  /** Level over all Jedi classes. */
  jediLevel: number;
}

/** Whether the "feats granted" notice leaves this feat out. */
export function isHiddenFeat(featId: number): boolean {
  return HIDDEN_FEATS.includes(featId);
}

/** The character level a companion learns this feat at, 0 when they never do. */
export function companionFeatLevel(feat: Partial<TalentFeat>, tag: string): number {
  const column = COMPANION_FEAT_COLUMNS.find((name) => name === tag?.toLowerCase());
  const level = column ? Number(feat[column]) : 0;
  return level > 0 && level !== BARRED ? level : 0;
}

/** Whether this companion may neither be given nor choose the feat. */
export function isFeatBarredForCompanion(feat: Partial<TalentFeat>, tag: string): boolean {
  const column = COMPANION_BARRED_COLUMNS.find((name) => name === tag?.toLowerCase());
  if(!column) return false;
  const value = Number(feat[column]);
  return value === BARRED || value === -1;
}

/** Whether a creature with this tag is given the feat on reaching these levels. */
export function isFeatGrantedAt(
  featId: number,
  feat: TalentFeat,
  cls: Pick<CreatureClass, ClassColumns>,
  tag: string,
  levels: GrantedFeatLevels
): boolean {
  if(cls.isFeatAvailable?.(feat) && cls.getFeatStatus(feat) === 3){
    const granted = cls.getFeatGrantedLevel(feat);
    if(featId >= FEAT_UNARMED_SPECIALIST_FIRST && featId <= FEAT_UNARMED_SPECIALIST_LAST){
      return !!cls.isJedi?.() && granted === levels.jediLevel;
    }
    return granted === levels.classLevel && !isFeatBarredForCompanion(feat, tag);
  }
  const companionLevel = companionFeatLevel(feat, tag);
  return companionLevel > 0 && companionLevel === levels.characterLevel;
}
