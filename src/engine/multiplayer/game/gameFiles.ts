/** Folders whose files change what an area holds or how it plays. */
export const FILE_FOLDERS = ['modules', 'override'];

/**
 * What a guest reads from their own install. The host alone runs scripts, and
 * pictures, models and sounds only change what one player sees and hears.
 */
const IN_OVERRIDE = /\.(2da|dlg|are|git|ifo|jrl|utc|utd|ute|uti|utm|utp|utt|utw|lyt|wok|pwk|dwk)$/;
/** These only matter where they stand in for one of the game's own; others belong to areas nobody here goes to. */
const REPLACES = /\.(2da|lyt|wok|pwk|dwk)$/;
const MODULE = /^modules\/(.+?)(?:_s|_dlg|_adx|_loc)?\.(?:rim|mod|erf)$/;
/** As much as goes in one message, with room to spare. */
const MOST_BYTES = 200 * 1024;
const SHOWN = 3;

/** The files that players have to agree on. `isOurs` tells whether the game itself has one of this name. */
export function filesThatMatter(names: readonly string[], isOurs: (name: string) => boolean): string[] {
  return names.map((name) => name.replace(/\\/g, '/').toLowerCase()).filter((name) => {
    if(name.startsWith('modules/')) return MODULE.test(name) && !name.endsWith('_mp.mod');
    return IN_OVERRIDE.test(name) && (!REPLACES.test(name) || isOurs(name.split('/').pop()!));
  }).sort();
}

/** Mods bring these, so two players can have different ones of the same name. The game's own archives differ by language alone. */
export const isFromMod = (name: string): boolean => name.startsWith('override/') || name.endsWith('.mod');

/** Short stand-in for what a file holds. */
export function markOf(data: Uint8Array): string {
  let hash = 0x811c9dc5;
  for(const byte of data) hash = Math.imul(hash ^ byte, 0x01000193);
  return (hash >>> 0).toString(16);
}

/** A name with the mark of what is in the file. */
export const withMark = (name: string, mark: string): string => `${name}|${mark}`;
const nameOf = (entry: string): string => entry.split('|')[0];
const markIn = (entry: string): string => entry.split('|')[1] ?? '';

export function packNames(names: readonly string[]): Uint8Array {
  const all = new TextEncoder().encode(names.join('\n'));
  if(all.length <= MOST_BYTES) return all;
  // Too many to name: enough to tell whether they are the same.
  let hash = 0n;
  for(const byte of all) hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n + 1n);
  return new TextEncoder().encode(`#${names.length}-${hash.toString(16)}`);
}

export const unpackNames = (packed: Uint8Array): string[] => new TextDecoder().decode(packed).split('\n').filter(Boolean);

const moduleOf = (name: string): string | undefined => MODULE.exec(name)?.[1];

/** Files of `from` that `other` lacks, but for modules that `other` doesn't have at all. */
function lacking(from: readonly string[], other: readonly string[]): string[] {
  const names = new Set(other);
  const modules = new Set(other.map(moduleOf));
  return from.filter((name) => {
    const module = moduleOf(name);
    return !names.has(name) && (module === undefined || modules.has(module));
  });
}

function show(names: readonly string[]): string {
  const short = names.slice(0, SHOWN).map((name) => name.split('/').pop()).join(', ');
  return names.length > SHOWN ? `${short} and ${names.length - SHOWN} more` : short;
}

/** What keeps two players apart, told to the guest; empty when nothing does. */
export function describeDifference(host: readonly string[], guest: readonly string[]): string {
  const sent = unpackNames(packNames(host));
  if([sent, guest].some(([first]) => first?.startsWith('#'))) return sent.join() === guest.join() ? '' : 'You have different mods.';
  const [hosts, guests] = [host, guest].map((entries) => entries.map(nameOf));
  const missing = lacking(hosts, guests);
  const extra = lacking(guests, hosts);
  const marks = new Map(guest.map((entry) => [nameOf(entry), markIn(entry)]));
  const changed = host.filter((entry) => markIn(entry) && marks.get(nameOf(entry)) && marks.get(nameOf(entry)) !== markIn(entry)).map(nameOf);
  return [
    missing.length && `You don't have ${show(missing)}.`, extra.length && `The host doesn't have ${show(extra)}.`,
    changed.length && `You have another version of ${show(changed)}.`,
  ].filter(Boolean).join(' ');
}
