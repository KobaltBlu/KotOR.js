/** GFF files store field names in 16 characters; longer names are cut when written. */
export const GFF_LABEL_LENGTH = 16;

/** Whether two field names are the same name in a GFF file, which only keeps the first 16 characters. */
export function sameGFFLabel(a: string, b: string): boolean {
  if(a === b){ return true; }
  if(!a || !b || (a.length <= GFF_LABEL_LENGTH && b.length <= GFF_LABEL_LENGTH)){ return false; }
  return a.slice(0, GFF_LABEL_LENGTH) === b.slice(0, GFF_LABEL_LENGTH);
}
