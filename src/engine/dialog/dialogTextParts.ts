const PART_BREAK = '##';
const MAX_PARTS = 8;

/**
 * Cut a dialogue line at each "##". One character on either side of the mark
 * goes with it (the texts are written "one ## two"). Returns undefined for a
 * line that is shown whole: no mark, a part that starts with the mark, or more
 * than eight parts.
 */
export function splitDialogText(text: string): string[] | undefined {
  if(!text.includes(PART_BREAK)) return undefined;

  const parts: string[] = [];
  let rest = text;
  while(rest.length){
    const mark = rest.indexOf(PART_BREAK);
    if(mark === 0) return undefined;
    if(parts.length === MAX_PARTS) return undefined;
    if(mark === -1){
      parts.push(rest);
      break;
    }
    parts.push(rest.substring(0, mark - 1));
    rest = rest.substring(mark + 3);
  }
  return parts;
}
