export interface CreatureListEntry {
  appearance: number;
  resref: string;
  cr: number;
  singleSpawn: boolean;
  /** TSL only. */
  guaranteedCount?: number;
}