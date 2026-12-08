/** Tags are CExoStrings the game reads up to 32 characters of. */
export const TAG_MAX_LENGTH = 32;

/** What the duplicate-tag check needs to know about an object. */
export interface TaggedObject {
  tag: string;
  /** The blueprint it was placed from ("" when none). */
  templateResRef: string;
  /** The object's type (e.g. "ForgeCreature"). */
  kind: string;
  /** True when its tag is kept in the GIT (doors and waypoints), so a new tag is saved. */
  renamable: boolean;
}

/**
 * True when every object is the same type placed from the same blueprint and
 * takes its tag from it: several creatures of one template sharing its tag is
 * how the game's own modules are built (scripts reach each with
 * GetObjectByTag's index). Doors and waypoints set their tag per instance,
 * so a shared one there is a clash.
 */
export function sharesBlueprint(objects: TaggedObject[]): boolean {
  if (objects.length < 2) return false;
  const first = objects[0];
  const template = first.templateResRef.trim().toLowerCase();
  return !!template && objects.every((object) =>
    !object.renamable && object.kind === first.kind && object.templateResRef.trim().toLowerCase() === template);
}

/**
 * New tags that make a group sharing one tag unique: the first object keeps
 * it (the first that can't be renamed, if any), and each other renamable one
 * gets "<tag>_02", "<tag>_03", ... skipping tags in `taken` (lower case),
 * which gains each new tag.
 */
export function uniqueTagRenames<T extends TaggedObject>(objects: T[], taken: Set<string>): Map<T, string> {
  const renames = new Map<T, string>();
  if (objects.length < 2) return renames;
  const keeper = objects.find((object) => !object.renamable) ?? objects[0];
  const base = keeper.tag.trim();
  let n = 2;
  for (const object of objects) {
    if (object === keeper || !object.renamable) continue;
    let tag: string;
    do {
      const suffix = `_${String(n++).padStart(2, '0')}`;
      tag = base.slice(0, TAG_MAX_LENGTH - suffix.length) + suffix;
    } while (taken.has(tag.toLowerCase()));
    taken.add(tag.toLowerCase());
    renames.set(object, tag);
  }
  return renames;
}
