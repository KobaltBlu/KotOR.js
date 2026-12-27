/**
 * Which of the texts stored in a string is shown.
 * @jest-environment node
 */
import { afterEach, describe, expect, it } from '@jest/globals';
import { TLKManager } from '@core/managers/TLKManager';
import { CExoLocString } from '@core/resource/CExoLocString';
import { CExoLocSubString } from '@core/resource/CExoLocSubString';
import { JournalEntry } from '@engine/world/JournalEntry';

const FRENCH = 1, GERMAN = 2;
const string = (texts: [id: number, text: string][], strRef = -1) => {
  const value = new CExoLocString(strRef);
  for(const [id, text] of texts) value.addSubString(new CExoLocSubString(id, text));
  return value;
};
const before = { object: TLKManager.TLKObject, strings: TLKManager.TLKStrings };
const language = (id: number) => { TLKManager.TLKObject = { LanguageID: id } as any; };

afterEach(() => { TLKManager.TLKObject = before.object; TLKManager.TLKStrings = before.strings; });

describe('text stored in a string', () => {
  const texts: [number, string][] = [[GERMAN * 2, 'Hallo'], [0, 'Hello'], [FRENCH * 2, 'Pret'], [FRENCH * 2 + 1, 'Prete']];

  it('is taken in the game\'s language, then English, then whatever is there', () => {
    language(0);
    expect(string(texts).getValue()).toBe('Hello');
    expect(string(texts).getValue(1)).toBe('Hello');
    language(FRENCH);
    expect(string(texts).getValue()).toBe('Pret');
    expect(string(texts).getValue(1)).toBe('Prete');
    expect(string(texts.slice(0, 2)).getValue()).toBe('Hello');
    expect(string(texts.slice(0, 1)).getValue()).toBe('Hallo');
  });

  it('shows in the journal, in place of the talk table\'s, and a quest without either is blank', () => {
    TLKManager.TLKStrings = [{ getDisplayText: () => 'From the table' }] as any;
    const quest = new JournalEntry();
    quest.category = { name: string([[0, 'My quest']], 0) } as any;
    quest.entry = { text: string([], 0) } as any;
    expect([quest.getName(), quest.getEntryText()]).toEqual(['My quest', 'From the table']);
    quest.category = { name: string([]) } as any;
    expect(quest.getName()).toBe('');
  });
});
