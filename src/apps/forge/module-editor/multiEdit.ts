/**
 * Helpers for editing several selected objects in one inspector: which fields
 * they share, and whether a field holds one value or several.
 *
 * @file multiEdit.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** A field's value across a selection: the first object's value, and whether others differ. */
export interface SharedValue<T> {
  value: T | undefined;
  mixed: boolean;
}

/** Numbers this close count as equal (GFF floats are single precision). */
export function nearlyEqual(a: number, b: number): boolean {
  return Math.abs(a - b) <= 1e-5 * Math.max(1, Math.abs(a), Math.abs(b));
}

/** The value of `read` across `objects`, and whether it differs between them. */
export function sharedValue<O, T>(
  objects: readonly O[],
  read: (object: O) => T,
  equal: (a: T, b: T) => boolean = (a, b) => a === b,
): SharedValue<T> {
  if(!objects.length){
    return { value: undefined, mixed: false };
  }
  const value = read(objects[0]);
  for(let i = 1; i < objects.length; i++){
    if(!equal(value, read(objects[i]))){
      return { value, mixed: true };
    }
  }
  return { value, mixed: false };
}

/**
 * The definitions present in every list (matched by `key`), in the first
 * list's order: the fields a mixed selection has in common.
 */
export function sharedDefinitions<D>(lists: readonly (readonly D[])[], key: (definition: D) => string): D[] {
  if(!lists.length){
    return [];
  }
  const rest = lists.slice(1).map((list) => new Set(list.map(key)));
  return lists[0].filter((definition) => {
    const k = key(definition);
    return rest.every((keys) => keys.has(k));
  });
}

/**
 * Moves each value by the change in the first one, for scrubbing a field
 * across a selection: a spread-out group moves together and keeps its spacing.
 * Returns the new values.
 */
export function offsetAll(values: readonly number[], firstNext: number): number[] {
  if(!values.length){
    return [];
  }
  const delta = firstNext - values[0];
  return values.map((value) => value + delta);
}
