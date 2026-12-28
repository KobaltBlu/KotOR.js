import { KeyWord, keyWord } from "@engine/controls/localWords";
import { GameEngineType } from "@core/enums/engine";
import { TLKManager } from "@core/managers/TLKManager";
import { ApplicationProfile } from "@core/utility/ApplicationProfile";

/** "None Set". */
const TLK_NONE_SET = 48144;
const TLK_NONE_SET_TSL = 48724;

const FIRST_KEY = 6;
const LAST_KEY = 109;

/** Key names by keymap.2da key number, as Windows gives them for a US keyboard. */
const KEY_NAMES: Record<number, string> = {
  6: 'Enter', 7: 'Left', 8: 'Right', 9: 'Up', 10: 'Down',
  21: 'Num Del', 22: 'Num -', 23: 'Num +',
  24: 'Shift', 25: 'Right Shift', 26: 'Alt', 27: 'Right Alt', 28: 'Ctrl', 29: 'Right Ctrl',
  30: 'Tab', 31: 'Esc', 32: 'Home', 33: 'End', 34: 'Page Up', 35: 'Page Down',
  36: 'Insert', 37: 'Delete', 38: 'Prnt Scrn',
  87: 'Space', 88: 'Num Enter', 89: 'Caps Lock', 90: 'Pause',
  91: 'F13', 92: 'F14', 93: 'F15',
  94: '-', 95: '=', 96: 'Backspace', 97: '[', 98: ']', 99: ';', 100: "'", 101: '`', 102: '\\',
  103: ',', 104: '.', 105: '/', 106: 'Num *', 107: 'Num ,', 108: 'Num /',
};
for(let i = 0; i < 10; i++){
  KEY_NAMES[11 + i] = `Num ${(i + 1) % 10}`;
  KEY_NAMES[77 + i] = String((i + 1) % 10);
}
for(let i = 0; i < 12; i++) KEY_NAMES[39 + i] = `F${i + 1}`;
for(let i = 0; i < 26; i++) KEY_NAMES[51 + i] = String.fromCharCode(65 + i);

/** TSL has its own words for these, in each language. */
const KEY_NAMES_TSL: Record<number, { word: KeyWord; english: string }> = {
  31: { word: KeyWord.ESCAPE, english: 'Escape' },
  87: { word: KeyWord.SPACE, english: 'Spacebar' },
  89: { word: KeyWord.CAPS_LOCK, english: 'Caps Lock' },
};

/** Whether a key with this keymap.2da number exists; an action without one is on no key. */
export function hasKeyName(language0: number): boolean {
  return language0 >= FIRST_KEY && language0 <= LAST_KEY;
}

/** What the game calls the key with this keymap.2da number, on the key mapping screen and in its texts. */
export function keyDisplayName(language0: number): string {
  const isTSL = ApplicationProfile.GameKey === GameEngineType.TSL;
  if(!hasKeyName(language0)){
    return TLKManager.GetStringById(isTSL ? TLK_NONE_SET_TSL : TLK_NONE_SET)?.Value ?? '';
  }
  const own = isTSL ? KEY_NAMES_TSL[language0] : undefined;
  if(own) return keyWord(own.word) ?? own.english;
  return KEY_NAMES[language0] || 'N/A';
}
