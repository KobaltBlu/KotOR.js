/**
 * @jest-environment node
 */
import { describe, expect, it, afterEach } from '@jest/globals';
import { TwoDAObject } from '@core/resource/TwoDAObject';
import { LazyTwoDAMap } from '@core/managers/TwoDAManager';
import { ResourceLoader } from '@core/loaders/ResourceLoader';
import { ResourceTypes } from '@core/resource/ResourceTypes';
import { CacheScope } from '@core/enums/resource/CacheScope';

function tableBytes(label: string): Uint8Array {
  return TwoDAObject.fromCSV(`__rowlabel,label\n0,${label}\n`).toExportBuffer();
}

describe('LazyTwoDAMap', () => {
  afterEach(() => {
    ResourceLoader.CacheScopes[CacheScope.OVERRIDE].delete(ResourceTypes['2da']);
  });

  it('parses a table on first get and keeps the parsed object', () => {
    const map = new LazyTwoDAMap();
    map.setRaw('appearance', tableBytes('a'));
    expect(map.has('appearance')).toBe(true);
    expect(map.size).toBe(1);

    const first = map.get('appearance');
    expect(first?.rows[0].label).toBe('a');
    expect(map.get('appearance')).toBe(first);
    expect(map.size).toBe(1);
  });

  it('returns undefined for unknown tables', () => {
    const map = new LazyTwoDAMap();
    expect(map.get('nope')).toBeUndefined();
    expect(map.has('nope')).toBe(false);
  });

  it('parses everything when iterated', () => {
    const map = new LazyTwoDAMap();
    map.setRaw('a', tableBytes('x'));
    map.setRaw('b', tableBytes('y'));
    map.set('c', TwoDAObject.fromCSV('__rowlabel,label\n0,z\n'));

    const labels = [...map.values()].map((t) => t.rows[0].label).sort();
    expect(labels).toEqual(['x', 'y', 'z']);
    expect([...map.keys()].sort()).toEqual(['a', 'b', 'c']);

    const seen: string[] = [];
    map.forEach((_t, k) => seen.push(k));
    expect(seen.sort()).toEqual(['a', 'b', 'c']);
    expect(map.size).toBe(3);
  });

  it('prefers an override copy over the key table bytes', () => {
    ResourceLoader.CacheScopes[CacheScope.OVERRIDE].set(
      ResourceTypes['2da'],
      new Map([['feat', tableBytes('override')]])
    );
    const map = new LazyTwoDAMap();
    map.setRaw('feat', tableBytes('chitin'));
    expect(map.get('feat')?.rows[0].label).toBe('override');
  });

  it('finds a table that only the override folder has, even one read later', () => {
    const map = new LazyTwoDAMap();
    map.setRaw('feat', tableBytes('chitin'));
    expect(map.get('iprp_new')).toBeUndefined();
    ResourceLoader.CacheScopes[CacheScope.OVERRIDE].set(
      ResourceTypes['2da'],
      new Map([['iprp_new', tableBytes('mod')]])
    );
    expect(map.has('iprp_new')).toBe(true);
    expect(map.size).toBe(2);
    expect([...map.keys()].sort()).toEqual(['feat', 'iprp_new']);
    expect(map.get('iprp_new')?.rows[0].label).toBe('mod');
    expect(map.size).toBe(2);
  });

  it('set and delete replace raw entries', () => {
    const map = new LazyTwoDAMap();
    map.setRaw('a', tableBytes('raw'));
    const replacement = TwoDAObject.fromCSV('__rowlabel,label\n0,set\n');
    map.set('a', replacement);
    expect(map.get('a')).toBe(replacement);
    expect(map.size).toBe(1);

    map.setRaw('b', tableBytes('b'));
    expect(map.delete('b')).toBe(true);
    expect(map.has('b')).toBe(false);
    expect(map.size).toBe(1);
  });
});
