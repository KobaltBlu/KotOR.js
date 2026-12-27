/** Longest resource name the games keep; the rest is cut off. */
export const RESREF_LENGTH = 16;

/** A resource name as the games hold it: lower case and at most 16 characters. */
export function toResRef(name: string | undefined | null): string {
  return String(name ?? '').replace(/\0[\s\S]*$/, '').toLowerCase().slice(0, RESREF_LENGTH);
}

/**
 * Name and type of a loose file: the name ends at the first dot, and the three
 * characters after that dot are the type. `.tga.bak` is still a .tga.
 */
export function splitResourceFileName(fileName: string): { resRef: string, ext: string } {
  const dot = fileName.indexOf('.');
  if(dot < 1) return { resRef: '', ext: '' };
  return {
    resRef: toResRef(fileName.slice(0, dot)),
    ext: fileName.slice(dot + 1, dot + 4).toLowerCase(),
  };
}
