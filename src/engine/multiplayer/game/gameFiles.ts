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
  const missing = lacking(host, guest);
  const extra = lacking(guest, host);
  return [missing.length && `You don't have ${show(missing)}.`, extra.length && `The host doesn't have ${show(extra)}.`].filter(Boolean).join(' ');
}
