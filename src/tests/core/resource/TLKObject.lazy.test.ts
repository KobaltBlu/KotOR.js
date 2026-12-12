/**
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { TLKStringFlags } from '@core/enums/resource/TLKStringFlags';
import { TLKObject } from '@core/resource/TLKObject';
import { TLKString } from '@core/resource/TLKString';
import { searchTLKStrings } from '@core/managers/TLKManager';

function buildTalkTable(): Uint8Array {
  const tlk = new TLKObject();
  tlk.FileType = 'TLK ';
  tlk.FileVersion = 'V3.0';
  tlk.LanguageID = 0;
  const values = ['Hello', '', 'Bad feeling', 'Blaster'];
  values.forEach((value, i) => {
    const entry = TLKString.createEmpty();
    entry.Value = value;
    entry.flags = value ? TLKStringFlags.TEXT_PRESENT : 0;
    if(i == 3){
      entry.SoundResRef = 'n_blaster01';
      entry.SoundLength = 0x3f800000;
      entry.flags |= TLKStringFlags.SND_PRESENT | TLKStringFlags.SNDLENGTH_PRESENT;
    }
    tlk.appendString(entry);
  });
  return tlk.toExportBuffer();
}

function load(lazy: boolean): TLKObject {
  const tlk = new TLKObject();
  tlk.loadFromBuffer(buildTalkTable(), { lazy });
  return tlk;
}

describe('TLKObject lazy load', () => {
  it('builds the same entries as an eager load', () => {
    const eager = load(false);
    const lazy = load(true);
    expect(lazy.StringCount).toBe(eager.StringCount);
    expect(lazy.TLKStrings.length).toBe(eager.TLKStrings.length);
    for(let i = 0; i < eager.TLKStrings.length; i++){
      expect({ ...lazy.TLKStrings[i] }).toEqual({ ...eager.TLKStrings[i] });
    }
    expect(lazy.TLKStrings[3].getDisplaySoundResRef()).toBe('n_blaster01');
    expect(lazy.TLKStrings[3].getDisplaySoundLength()).toBe(1);
  });

  it('returns the same object on repeat reads and undefined past the end', () => {
    const lazy = load(true);
    expect(lazy.TLKStrings[2]).toBe(lazy.TLKStrings[2]);
    expect(lazy.TLKStrings[99]?.Value).toBeUndefined();
    expect(2 in lazy.TLKStrings).toBe(true);
    expect(99 in lazy.TLKStrings).toBe(false);
    expect(lazy.GetStringById(2)).toBe('Bad feeling');
  });

  it('iterates and searches like a plain array', () => {
    const lazy = load(true);
    expect(lazy.TLKStrings.map((s) => s.Value)).toEqual(['Hello', '', 'Bad feeling', 'Blaster']);
    expect([...lazy.TLKStrings].length).toBe(4);
    expect(searchTLKStrings(lazy.TLKStrings, 'bla').map((r) => r.index)).toEqual([3]);
  });

  it('edits work on a complete array', () => {
    const lazy = load(true);
    lazy.insertStringAt(1, TLKString.createEmpty());
    expect(lazy.TLKStrings.length).toBe(5);
    expect(lazy.TLKStrings[3].Value).toBe('Bad feeling');
    lazy.deleteStringAt(0);
    expect(lazy.TLKStrings[0].Value).toBe('');
    lazy.TLKStrings.push(TLKString.createEmpty());
    expect(lazy.TLKStrings.length).toBe(5);

    const reloaded = new TLKObject();
    reloaded.loadFromBuffer(lazy.toExportBuffer());
    expect(reloaded.TLKStrings.map((s) => s.Value)).toEqual(['', '', 'Bad feeling', 'Blaster', '']);
  });
});
