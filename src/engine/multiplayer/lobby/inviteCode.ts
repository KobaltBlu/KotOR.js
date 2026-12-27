/** No letters or digits that look or sound like another. */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const LENGTH = 8;

/** The code as typed, without dashes and spaces; undefined when it can't be one. */
export function readInviteCode(text: string): string | undefined {
  const code = text.toUpperCase().replace(/[\s-]/g, '');
  return code.length === LENGTH && [...code].every((c) => ALPHABET.includes(c)) ? code : undefined;
}

/** A code somewhere in a longer text, as `showInviteCode` writes it. */
export function findInviteCode(text: string): string | undefined {
  for(const [word] of text.toUpperCase().matchAll(/(?<![A-Z0-9-])[A-Z0-9]{4}-[A-Z0-9]{4}(?![A-Z0-9-])/g)){
    const code = readInviteCode(word);
    if(code) return showInviteCode(code);
  }
  return undefined;
}

export function showInviteCode(code: string): string {
  return `${code.slice(0, LENGTH / 2)}-${code.slice(LENGTH / 2)}`;
}
