import type { CExoLocString } from "@core/resource/CExoLocString";
import type { CExoLocSubString } from "@core/resource/CExoLocSubString";

/**
 * Edits to a localized text. Each returns a new text and leaves the one it was
 * given alone, so an undo step that holds the old one keeps it.
 *
 * @file locStringEdits.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

interface OwnString { id: number; text: string }

const parts = (loc: CExoLocString): OwnString[] => ownStrings(loc).map((sub) => ({ id: sub.GetStringID(), text: sub.str }));

/** A text of the same class as `like`, which the caller may check for. */
const rebuilt = (like: CExoLocString, resref: number, strings: OwnString[]): CExoLocString => {
  const loc = new (like.constructor as new (resref: number) => CExoLocString)(resref);
  strings.forEach(({ id, text }, i) => {
    loc.addSubString(text, i);
    loc.strings[i].setStringID(id);
  });
  return loc;
};

/** The text's own strings, in file order. */
export const ownStrings = (loc: CExoLocString): CExoLocSubString[] => loc.getStrings().filter(Boolean);

/** Which of its own strings the text box shows: the one in the user's language, or else the first. -1 when it has none. */
export function mainStringIndex(loc: CExoLocString, stringId: number): number {
  const strings = ownStrings(loc);
  const mine = strings.findIndex((sub) => sub.GetStringID() === stringId);
  return mine >= 0 ? mine : strings.length ? 0 : -1;
}

/** Type into the text box: this is what the text says now, not the talk table's string. */
export function withMainText(loc: CExoLocString, stringId: number, text: string): CExoLocString {
  const strings = parts(loc);
  const at = mainStringIndex(loc, stringId);
  if (at < 0) return text ? rebuilt(loc, -1, [{ id: stringId, text }]) : rebuilt(loc, loc.RESREF, []);
  // An emptied text is no text, as in a line that was never given one.
  if (!text && strings.length === 1) return rebuilt(loc, -1, []);
  return withString(loc, at, { str: text });
}

/** Change one of its own strings. */
export function withString(loc: CExoLocString, index: number, change: { language?: number; gender?: number; str?: string }): CExoLocString {
  const next = rebuilt(loc, loc.RESREF, parts(loc));
  const sub = next.strings[index];
  if (!sub) return next;
  if (change.language !== undefined) sub.setLanguage(change.language);
  if (change.gender !== undefined) sub.setGender(change.gender);
  if (change.str !== undefined) sub.setString(change.str);
  return next;
}

export function withStringAdded(loc: CExoLocString, stringId: number): CExoLocString {
  return rebuilt(loc, -1, parts(loc).concat({ id: stringId, text: "" }));
}

export function withStringRemoved(loc: CExoLocString, index: number): CExoLocString {
  return rebuilt(loc, loc.RESREF, parts(loc).filter((_, i) => i !== index));
}

/** Use a talk table string, which takes the place of the text's own, or with -1 none. */
export function withTalkString(loc: CExoLocString, resref: number): CExoLocString {
  return rebuilt(loc, resref, resref > -1 ? [] : parts(loc));
}
