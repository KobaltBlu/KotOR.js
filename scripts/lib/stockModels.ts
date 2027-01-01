/** Every model a game ships, for scripts that check the model code against them. */
import * as fs from 'fs';
import * as path from 'path';
import { ApplicationEnvironment } from '@core/enums/ApplicationEnvironment';
import { ApplicationProfile } from '@core/utility/ApplicationProfile';
import { KEYManager } from '@core/managers/KEYManager';
import { ResourceTypes } from '@core/resource/ResourceTypes';
import { TwoDAObject } from '@core/resource/TwoDAObject';

export interface StockModel { name: string; from: string; mdl: Uint8Array; mdx: Uint8Array }

export async function openGame(directory: string): Promise<void> {
  ApplicationProfile.ENV = ApplicationEnvironment.ELECTRON;
  ApplicationProfile.directory = directory;
  await KEYManager.Load('chitin.key');
}

export const load = async (name: string, type: number): Promise<Uint8Array> => {
  const key = KEYManager.Key.getFileKey(name, type);
  return new Uint8Array((key && (await KEYManager.Key.getFileBuffer(key))) || 0);
};

/** The models in the main archives that fall to this part of the work. */
export async function* mainModels(part: number, parts: number): AsyncGenerator<StockModel> {
  const keys = KEYManager.Key.keys.filter((key) => key.resType === ResourceTypes.mdl);
  for (let i = part; i < keys.length; i += parts) {
    const name = keys[i].resRef;
    yield { name: name.toLowerCase(), from: 'main', mdl: new Uint8Array((await KEYManager.Key.getFileBuffer(keys[i]))!), mdx: await load(name, ResourceTypes.mdx) };
  }
}

/** The copies of models in the other archives. K1's `.rim` files hold no MDX, so those use the main archive's, as the game does. */
export async function* archiveModels(directory: string, part: number, parts: number): AsyncGenerator<StockModel> {
  let n = 0;
  for (const folder of ['.', 'rims', 'modules', 'Modules', 'TexturePacks']) {
    const at = path.join(directory, folder);
    if (!fs.existsSync(at) || (folder === 'Modules' && process.platform === 'win32')) continue;
    for (const file of fs.readdirSync(at).filter((each) => /\.(rim|erf|mod)$/i.test(each))) {
      const handle = fs.openSync(path.join(at, file), 'r');
      const read = (from: number, size: number) => { const out = Buffer.alloc(size); fs.readSync(handle, out, 0, size, from); return out; };
      try {
        const head = read(0, 160), isRim = head.toString('latin1', 0, 3) === 'RIM';
        const count = head.readUInt32LE(isRim ? 12 : 16), table = head.readUInt32LE(isRim ? 16 : 24), row = isRim ? 32 : 24;
        const entries = read(table, count * row), places = isRim ? undefined : read(head.readUInt32LE(28), count * 8);
        const found = new Map<string, [number, number]>();
        for (let i = 0; i < count; i++) {
          const name = entries.toString('latin1', i * row, i * row + 16).split('\0')[0].toLowerCase(), type = entries.readUInt16LE(i * row + (isRim ? 16 : 20));
          if (type !== ResourceTypes.mdl && type !== ResourceTypes.mdx) continue;
          found.set(`${name}.${type}`, places ? [places.readUInt32LE(i * 8), places.readUInt32LE(i * 8 + 4)] : [entries.readUInt32LE(i * row + 24), entries.readUInt32LE(i * row + 28)]);
        }
        for (const [key, [from, size]] of found) {
          const [name, type] = key.split('.');
          if (Number(type) !== ResourceTypes.mdl || n++ % parts !== part) continue;
          const rows = found.get(`${name}.${ResourceTypes.mdx}`);
          yield { name, from: file.toLowerCase(), mdl: new Uint8Array(read(from, size)), mdx: rows ? new Uint8Array(read(rows[0], rows[1])) : await load(name, ResourceTypes.mdx) };
        }
      } finally { fs.closeSync(handle); }
    }
  }
}

/** What each model is used as, from the games' tables and layouts. The first use that fits counts. */
export async function modelUses(): Promise<Map<string, string>> {
  const uses = new Map<string, string>();
  const add = (name: string | undefined, use: string) => { const key = String(name ?? '').toLowerCase().trim(); if (key && key !== '****' && !uses.has(key)) uses.set(key, use); };
  for (const key of KEYManager.Key.keys.filter((each) => each.resType === ResourceTypes.lyt)) {
    const text = Buffer.from((await KEYManager.Key.getFileBuffer(key))!).toString('latin1');
    let part = '';
    for (const line of text.split(/\r?\n/)) {
      const words = line.trim().split(/\s+/);
      if (/count$/i.test(words[0])) { part = words[0].toLowerCase(); continue; }
      if (words.length < 4) continue;
      if (part === 'roomcount') add(words[0], 'room');
      else if (part === 'trackcount' || part === 'obstaclecount') add(words[0], 'minigame');
    }
  }
  const table = async (name: string): Promise<Record<string, string>[]> => {
    const data = await load(name, ResourceTypes['2da']);
    return data.length ? Object.values(new TwoDAObject(data).rows) as Record<string, string>[] : [];
  };
  const columns = async (name: string, use: string, fits: RegExp) => {
    for (const row of await table(name)) for (const [column, cell] of Object.entries(row)) if (fits.test(column)) add(cell, use);
  };
  await columns('heads', 'head', /^head$/i);
  await columns('appearance', 'body', /^(model[a-z]|race)$/i);
  await columns('placeables', 'placeable', /^modelname$/i);
  await columns('genericdoors', 'door', /^modelname$/i);
  await columns('doortypes', 'door', /^model$/i);
  await columns('visualeffects', 'effect', /node$|_model$|^imp_|^prog|cessation|duration/i);
  await columns('spells', 'effect', /model|visual/i);
  await columns('ammunitiontypes', 'effect', /^model/i);
  const items = (await table('baseitems')).map((row) => String(row.itemclass ?? '').toLowerCase()).filter((name) => name && name !== '****');
  for (const key of KEYManager.Key.keys) {
    if (key.resType !== ResourceTypes.mdl) continue;
    const name = key.resRef.toLowerCase(), stem = name.replace(/_\d{3}$/, '');
    if (stem !== name && items.includes(stem)) add(name, 'item');
  }
  return uses;
}
