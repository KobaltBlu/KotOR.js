/**
 * The names game files can have.
 *
 * @file resRefName.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export const RESREF_MAX_LENGTH = 16;

/** The characters names can have, as said to the user. */
export const RESREF_CHARACTERS = "letters, digits, _, -, + and !";

/**
 * A name as the games write it: lower case, 16 characters at most. The games'
 * own files use -, + and ! as well (p_hk-47, k_con_cred50-, k_pkor_las36!plt),
 * so a name that refers to a file has to keep them.
 */
export function sanitizeResRef(value: string): string {
  return value.substring(0, RESREF_MAX_LENGTH).toLowerCase().replace(/[^a-z0-9_+!-]/g, "");
}

/** What is wrong with a typed name, or undefined when it can be used. */
export function resRefProblem(value: string): string | undefined {
  return /^[a-z0-9_+!-]+$/i.test(value.trim()) ? undefined : `Use only ${RESREF_CHARACTERS}.`;
}
