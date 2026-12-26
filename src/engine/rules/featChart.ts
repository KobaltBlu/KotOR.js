/**
 * The rows of the feat selection chart: a first feat and the two that build on it.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file featChart.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
import type { CreatureClass } from "@engine/combat/CreatureClass";
import type { TalentFeat } from "@engine/talents/TalentFeat";
import { featPickSlots } from "@engine/rules/featChoice";
import { companionFeatLevel, isFeatBarredForCompanion, isHiddenFeat } from "@engine/rules/grantedFeats";

export interface FeatChartReader {
  /** The class whose feat list is read. */
  cls: Pick<CreatureClass, 'isFeatAvailable' | 'getFeatStatus'>;
  tag: string;
  /** Owned, granted at this level or already picked. */
  hasFeat: (featId: number) => boolean;
  /** Only bonus picks are being made. */
  bonusPicksOnly: boolean;
  isTSL: boolean;
}

const GRANTED = 3;

/** The feat id a prerequisite column names, -1 for none. */
function prerequisite(feat: TalentFeat, value: unknown): number {
  const id = Number(value);
  return value === '****' || value === null || value === undefined || value === '' || Number.isNaN(id) || id < 0 || id > 0xFFFE ? -1 : id;
}

/**
 * Rows in feat.2da order. A row shows when its first feat is a granted one the
 * character has, or is on the class's list for the picks being made; the two
 * after it only when owned or open to the class.
 */
export function buildFeatChart(feats: TalentFeat[], reader: FeatChartReader): (TalentFeat | undefined)[][] {
  const { cls, tag, hasFeat, isTSL } = reader;
  const listed = (id: number) => !!feats[id] && feats[id].constant != '****' && !(isTSL && isHiddenFeat(id));
  const usable = (id: number) => hasFeat(id) || cls.isFeatAvailable(feats[id]);
  const barred = (id: number) => isTSL && isFeatBarredForCompanion(feats[id], tag);

  const rows: (TalentFeat | undefined)[][] = [];
  // A companion's own feat opens its row, and from there on TSL no longer asks
  // whether the class can take the feats that follow in a row.
  let companionRows = false;
  for(let id = 0; id < feats.length; id++){
    if(!listed(id) || prerequisite(feats[id], feats[id].prereqFeat1) >= 0 || !usable(id)) continue;
    const status = cls.getFeatStatus(feats[id]);
    const slots = featPickSlots(status);
    let shown = (status === GRANTED && hasFeat(id)) || (reader.bonusPicksOnly ? slots.bonus : slots.normal);
    if(isTSL && companionFeatLevel(feats[id], tag) > 0){
      shown = true;
      companionRows = true;
    }
    if(!shown || barred(id)) continue;

    let second: TalentFeat | undefined;
    const thirds: TalentFeat[] = [];
    for(let next = 0; next < feats.length; next++){
      if(!listed(next) || prerequisite(feats[next], feats[next].prereqFeat1) !== id || barred(next)) continue;
      if(!companionRows && !usable(next)) continue;
      if(prerequisite(feats[next], feats[next].prereqFeat2) < 0) second = feats[next];
      else thirds.push(feats[next]);
    }
    const row: (TalentFeat | undefined)[] = [feats[id]];
    if(second) row[1] = second;
    // Two feats may claim the last place: the first gets it, or the last when
    // the middle place is empty.
    if(thirds.length) row[2] = second ? thirds[0] : thirds[thirds.length - 1];
    rows.push(row);
  }
  return rows;
}
