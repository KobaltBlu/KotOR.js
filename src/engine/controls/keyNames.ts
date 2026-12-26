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
  94: '-', 96: 'Backspace', 97: ']', 98: '\\', 99: ';', 103: ',', 104: '.', 105: '/',
  106: 'Num *', 108: 'Num /',
};
for(let i = 0; i < 10; i++){
  KEY_NAMES[11 + i] = `Num ${(i + 1) % 10}`;
  KEY_NAMES[77 + i] = String((i + 1) % 10);
}
for(let i = 0; i < 12; i++) KEY_NAMES[39 + i] = `F${i + 1}`;
for(let i = 0; i < 26; i++) KEY_NAMES[51 + i] = String.fromCharCode(65 + i);

/** TSL has its own words for these. */
const KEY_NAMES_TSL: Record<number, string> = { 31: 'Escape', 87: 'Spacebar', 89: 'Caps Lock' };

/** What the game calls the key with this keymap.2da number, on the key mapping screen and in its texts. */
export function keyDisplayName(language0: number): string {
  const isTSL = ApplicationProfile.GameKey === GameEngineType.TSL;
  if(!(language0 >= FIRST_KEY && language0 <= LAST_KEY)){
    return TLKManager.GetStringById(isTSL ? TLK_NONE_SET_TSL : TLK_NONE_SET)?.Value ?? '';
  }
  return (isTSL && KEY_NAMES_TSL[language0]) || KEY_NAMES[language0] || 'N/A';
}
