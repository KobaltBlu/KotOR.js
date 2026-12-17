/**
 * Tell Knights of the Old Republic and The Sith Lords apart from an install's
 * chitin.key, before the folder is used.
 *
 * Every BioWare KEY file has the same header, and archive names and build
 * dates change between platforms and releases, so the answer comes from the
 * resources the KEY lists: each game's companion dialogs and scripts, which
 * every release has to carry.
 *
 * @file gameDetection.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** A game by its profile key, as in `?key=kotor` / `?key=tsl`. */
export type KotorGame = 'kotor' | 'tsl';

export type GameDetection =
  /** Markers from this game and none from the other. */
  | { game: KotorGame; hits: number }
  /** A valid KEY with no markers from either game (Jade Empire, Neverwinter Nights…). */
  | { game: 'neither' }
  /** Markers from both games, e.g. a hand-merged KEY. Never blocks the folder. */
  | { game: 'unsure' }
  /** Not a KEY V1 file, or cut short. */
  | { game: 'unreadable'; reason: string };

const RES_DLG = 2029;
const RES_NCS = 2010;
const RES_2DA = 2017;

/** Five per game; two hits are enough, so a release missing one still detects. */
const MARKERS: Record<KotorGame, [string, number][]> = {
  kotor: [
    ['k_hcar_dialog', RES_DLG],
    ['k_hbas_dialog', RES_DLG],
    ['k_hjol_dialog', RES_DLG],
    ['k_hmis_dialog', RES_DLG],
    ['k_act_carthadd', RES_NCS],
  ],
  tsl: [
    ['kreia', RES_DLG],
    ['atton', RES_DLG],
    ['hanharr', RES_DLG],
    ['a_addkreia', RES_NCS],
    ['influence', RES_2DA],
  ],
};

const MIN_HITS = 2;
const HEADER_SIZE = 64;
const KEY_ENTRY_SIZE = 22;
const RESREF_SIZE = 16;

const MARKER_LOOKUP = new Map<string, KotorGame>();
for(const game of Object.keys(MARKERS) as KotorGame[]){
  for(const [resref, type] of MARKERS[game]) MARKER_LOOKUP.set(`${resref}|${type}`, game);
}

function ascii(bytes: Uint8Array, start: number, end: number): string {
  let out = '';
  for(let i = start; i < end; i++){
    const c = bytes[i];
    if(c === 0) break;
    out += String.fromCharCode(c);
  }
  return out;
}

/** Which game a chitin.key belongs to. Reads only the KEY's own tables. */
export function detectGameFromKey(bytes: Uint8Array): GameDetection {
  if(bytes.length < HEADER_SIZE) return { game: 'unreadable', reason: 'too short' };
  if(ascii(bytes, 0, 8) !== 'KEY V1  ') return { game: 'unreadable', reason: 'not a KEY V1 file' };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const keyCount = view.getUint32(12, true);
  const keyTable = view.getUint32(20, true);
  if(keyTable < HEADER_SIZE || keyTable + keyCount * KEY_ENTRY_SIZE > bytes.length){
    return { game: 'unreadable', reason: 'key table runs past the end of the file' };
  }

  const hits: Record<KotorGame, Set<string>> = { kotor: new Set(), tsl: new Set() };
  for(let i = 0; i < keyCount; i++){
    const offset = keyTable + i * KEY_ENTRY_SIZE;
    const type = view.getUint16(offset + RESREF_SIZE, true);
    if(type !== RES_DLG && type !== RES_NCS && type !== RES_2DA) continue;
    const resref = ascii(bytes, offset, offset + RESREF_SIZE).toLowerCase();
    const game = MARKER_LOOKUP.get(`${resref}|${type}`);
    if(game) hits[game].add(`${resref}|${type}`);
  }

  const k1 = hits.kotor.size;
  const tsl = hits.tsl.size;
  if(k1 >= MIN_HITS && tsl === 0) return { game: 'kotor', hits: k1 };
  if(tsl >= MIN_HITS && k1 === 0) return { game: 'tsl', hits: tsl };
  if(k1 === 0 && tsl === 0) return { game: 'neither' };
  return { game: 'unsure' };
}

/** A folder that can hand over its chitin.key: native handles and KotOR.js's own handles all fit. */
export interface KeyReadableDirectory {
  values(): AsyncIterable<{ kind: 'file' | 'directory'; name: string }>;
  getFileHandle(name: string): Promise<{ getFile(): Promise<Blob> }>;
}

/** The bytes of the folder's chitin.key, whatever its letter case. Undefined when there is none. */
export async function readChitinKey(dir: KeyReadableDirectory): Promise<Uint8Array | undefined> {
  let name: string | undefined;
  for await (const entry of dir.values()){
    if(entry.kind === 'file' && entry.name.toLowerCase() === 'chitin.key'){
      name = entry.name;
      break;
    }
  }
  if(!name) return undefined;
  const file = await (await dir.getFileHandle(name)).getFile();
  return new Uint8Array(await file.arrayBuffer());
}

/** Detection for a folder; a read failure counts as unreadable. */
export async function detectGameInFolder(dir: KeyReadableDirectory): Promise<GameDetection> {
  try{
    const bytes = await readChitinKey(dir);
    if(!bytes) return { game: 'unreadable', reason: 'no chitin.key' };
    return detectGameFromKey(bytes);
  }catch(e){
    return { game: 'unreadable', reason: String((e as Error)?.message || e) };
  }
}

/** The profile key for a game engine type or profile key ('TSL' / 'tsl' → 'tsl'). */
export function kotorGameFromKey(key: unknown): KotorGame {
  return String(key || '').toLowerCase() === 'tsl' ? 'tsl' : 'kotor';
}

export const otherKotorGame = (game: KotorGame): KotorGame => (game === 'tsl' ? 'kotor' : 'tsl');

export const KOTOR_GAME_NAMES: Record<KotorGame, { full: string; short: string }> = {
  kotor: { full: 'Knights of the Old Republic', short: 'KotOR' },
  tsl: { full: 'Knights of the Old Republic II', short: 'KotOR II' },
};
