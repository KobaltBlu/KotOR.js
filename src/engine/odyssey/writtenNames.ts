/**
 * Names are looked up in lower case, and "NULL" means no name. A file's own
 * spelling is kept beside each one, so that saving a model writes its names
 * the way they came.
 */

/** Something with names, and how its file spelled them, by field. */
export interface NamesAsWritten {
  written?: Record<string, string>;
}

/** The name a file holds: what comes before the first zero. */
function spelledName(raw: string | undefined): string {
  return (raw ?? '').replace(/\0[\s\S]*$/, '');
}

/** A file's name as the engine looks it up: lower case, and empty for "NULL". */
export function lookupName(raw: string | undefined): string {
  const name = spelledName(raw).trim().toLowerCase();
  return name === 'null' ? '' : name;
}

/** `name` as its file spelled it, or as it is when it has been changed since. */
export function asWritten(name: string | undefined, written: string | undefined): string {
  const now = name ?? '';
  return written !== undefined && lookupName(written) === lookupName(now) && now === now.toLowerCase() ? written : now;
}

/** Keep how the file spelled one of `owner`'s names. */
export function keepWritten(owner: NamesAsWritten, field: string, raw: string): void {
  (owner.written ??= {})[field] = spelledName(raw);
}

/** One of `owner`'s names, for writing to a file. */
export function writtenName<T extends NamesAsWritten>(owner: T, field: keyof T & string): string {
  return asWritten(owner[field] as string | undefined, owner.written?.[field]);
}
