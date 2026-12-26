import { GFFObject } from "@core/resource/GFFObject";
import { GFFStruct } from "@core/resource/GFFStruct";
import { setText, structsIn, textOf } from "@engine/multiplayer/guest-saves/multiplayerFile";
import type { GlobalType, GlobalValue, OwnGlobals } from "@engine/multiplayer/private-talks/privateTalk";

/** In a hero's entry: the globals that are different for them. */
export const GLOBALS_FIELD = 'Globals';
const TYPES: readonly GlobalType[] = ['Boolean', 'Number', 'String'];

const parsers: Record<GlobalType, (text: string) => GlobalValue | undefined> = {
  Boolean: (text) => text === '1' ? true : text === '0' ? false : undefined,
  Number: (text) => /^-?\d+$/.test(text) ? Number(text) : undefined,
  String: (text) => text,
};

export function describeGlobals(own: OwnGlobals): GFFStruct[] {
  return [...own.values()].map(({ type, name, value }) => {
    const entry = new GFFStruct();
    setText(entry, 'Name', name);
    setText(entry, 'Type', type);
    setText(entry, 'Value', typeof value === 'boolean' ? String(Number(value)) : String(value));
    return entry;
  });
}

/** What does not make sense is left out, so that the game's own value counts. */
export function readGlobals(hero: GFFStruct): OwnGlobals {
  const own: OwnGlobals = new Map();
  for(const entry of structsIn(hero, GLOBALS_FIELD)){
    const name = textOf(entry, 'Name');
    const type = TYPES.find((t) => t === textOf(entry, 'Type'));
    const value = type && parsers[type](textOf(entry, 'Value'));
    if(name && type && value !== undefined) own.set(name.toLowerCase(), { type, name, value });
    else console.warn('A player\'s own value in the save can\'t be read', name);
  }
  return own;
}

/** Puts these values into a save's globals. Returns the new file and the values that were there. */
export function swapGlobals(data: Uint8Array, own: OwnGlobals): { data: Uint8Array; before: OwnGlobals } {
  const file = new GFFObject(data);
  const { RootNode } = file;
  const before: OwnGlobals = new Map();
  const bytesOf = (label: string) => new Uint8Array(RootNode.getFieldByLabel(label).getVoid());
  const bits = bytesOf('ValBoolean');
  const numbers = bytesOf('ValNumber');
  const texts = structsIn(RootNode, 'ValString');
  for(const [key, { type, name, value }] of own){
    const at = structsIn(RootNode, `Cat${type}`).findIndex((entry) => textOf(entry, 'Name').toLowerCase() === key);
    if(at < 0) continue;
    if(type === 'Boolean'){
      const bit = 0x80 >> (at & 7);
      before.set(key, { type, name, value: !!(bits[at >> 3] & bit) });
      bits[at >> 3] = value ? bits[at >> 3] | bit : bits[at >> 3] & ~bit;
    }else if(type === 'Number'){
      // The game keeps them as whole numbers from -128 to 127.
      before.set(key, { type, name, value: (numbers[at] << 24) >> 24 });
      numbers[at] = Number(value) & 0xff;
    }else{
      before.set(key, { type, name, value: textOf(texts[at], 'String') });
      setText(texts[at], 'String', String(value));
    }
  }
  RootNode.getFieldByLabel('ValBoolean').setData(bits);
  RootNode.getFieldByLabel('ValNumber').setData(numbers);
  return { data: file.getExportBuffer(), before };
}
