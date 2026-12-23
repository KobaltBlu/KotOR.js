import { afterEach, describe, expect, it } from '@jest/globals';
import { actorKey, cueLaneId, cueLanes, cueTypesOn, duplicateCue, retimeCue, stackRows } from '@engine/machinima/cueLanes';
import { cueSummary, defaultCue } from '@engine/machinima/cueEdit';
import { CUE_TYPES, newTrack, type MachinimaCue } from '@engine/machinima/MachinimaTrack';
import { MACHINIMA_PRESETS } from '@engine/machinima/presets';
import { MachinimaDirector } from '@engine/machinima/MachinimaDirector';

const anim = (t: number, tag: string): MachinimaCue => ({ t, type: 'anim', tag, anim: 106 });

describe('cueLanes', () => {
  it('has a lane for every cue type, each cue in exactly one', () => {
    const cues = CUE_TYPES.map((type, i) => defaultCue(type, i));
    const placed = cueLanes(cues).flatMap((l) => l.cues).sort((a, b) => a - b);
    expect(placed).toEqual(cues.map((_, i) => i));
  });

  it('places every cue of every preset', () => {
    for (const { track } of MACHINIMA_PRESETS) {
      expect(cueLanes(track.cues).reduce((n, l) => n + l.cues.length, 0)).toBe(track.cues?.length ?? 0);
    }
  });

  it('gives each actor one lane however its tag is spelled', () => {
    const lanes = cueLanes([anim(0, 'n_Bastila'), anim(1, 'N_BASTILA '), anim(2, 'player'), anim(3, 'pc'), anim(4, 'guard#1'), anim(5, 'guard#0')]);
    expect(lanes.map((l) => [l.id, l.cues])).toEqual([
      ['actor:pc', [2, 3]], ['actor:guard#0', [5]], ['actor:guard#1', [4]], ['actor:n_bastila', [0, 1]],
    ]);
    expect(lanes[3].tag).toBe('n_Bastila');
    expect(actorKey('')).toBe('pc');
  });

  it('orders lanes the same whatever the cue times', () => {
    const look = defaultCue('lookAtTag', 0), fade = defaultCue('fade', 0), scene = defaultCue('conversation', 0);
    const forward = [look, fade, scene, anim(0, 'pc'), anim(0, 'party2'), anim(0, 'zed')];
    const ids = ['look', 'actor:pc', 'actor:party2', 'actor:zed', 'picture', 'scene'];
    expect(cueLanes(forward).map((l) => l.id)).toEqual(ids);
    expect(cueLanes([...forward].reverse()).map((l) => l.id)).toEqual(ids);
  });

  it('has none without cues', () => {
    expect(cueLanes(undefined)).toEqual([]);
  });
});

describe('stackRows', () => {
  it('drops an item to the next clear row and reuses rows', () => {
    expect(stackRows([{ start: 0, width: 50 }, { start: 20, width: 50 }, { start: 60, width: 10 }, { start: 62, width: 10 }])).toEqual([0, 1, 0, 2]);
  });
});

describe('retimeCue', () => {
  it('re-sorts and follows the cue, never before 0', () => {
    const cues = [anim(1, 'a'), anim(2, 'b'), anim(3, 'c')];
    expect(retimeCue(cues, 0, 2.5)).toBe(1);
    expect(cues.map((c) => (c as { tag: string }).tag)).toEqual(['b', 'a', 'c']);
    expect(retimeCue(cues, 2, -4)).toBe(0);
    expect(cues[0].t).toBe(0);
  });
});

describe('duplicateCue', () => {
  it('adds a copy in time order and leaves the original alone', () => {
    const cues: MachinimaCue[] = [
      { t: 1, type: 'walkTo', tag: 'pc', pos: [1, 2, 3] }, { t: 2, type: 'attack', tag: 'pc', target: 'a' },
    ];
    expect(duplicateCue(cues, 0, 3)).toBe(2);
    expect(cues.map((c) => c.t)).toEqual([1, 2, 3]);
    (cues[2] as any).pos[0] = 9;
    expect((cues[0] as any).pos).toEqual([1, 2, 3]);
  });
});

describe('cueTypesOn', () => {
  it('offers every cue type on one kind of lane, the one its cues go to', () => {
    const kinds = ['actor', 'look', 'picture', 'scene'] as const;
    expect(kinds.flatMap((kind) => cueTypesOn(kind)).sort()).toEqual([...CUE_TYPES].sort());
    for (const type of cueTypesOn('actor')) expect(cueLaneId({ type, tag: 'pc' })).toBe('actor:pc');
    for (const kind of kinds.slice(1)) for (const type of cueTypesOn(kind)) expect(cueLaneId({ type })).toBe(kind);
  });
});

describe('cueSummary in a lane', () => {
  it('leaves the actor out', () => {
    expect(cueSummary(anim(0, 'n_bastila'))).toBe('n_bastila \u00b7 Greeting');
    expect(cueSummary(anim(0, 'n_bastila'), true)).toBe('Greeting');
    expect(cueSummary({ t: 0, type: 'attack', tag: 'pc', target: 'sith' }, true)).toBe('\u2192 sith');
  });
});

describe('MachinimaDirector.seek', () => {
  afterEach(() => { MachinimaDirector.stop(); MachinimaDirector.track = null; MachinimaDirector.t = 0; });

  it('only moves the time on a game-camera track, within its length', () => {
    MachinimaDirector.load({ version: 1, name: 'played', camera: 'game', duration: 8, cameraKeys: [] });
    MachinimaDirector.seek(3);
    expect([MachinimaDirector.t, MachinimaDirector.state]).toEqual([3, 'idle']);
    MachinimaDirector.seek(20);
    expect(MachinimaDirector.t).toBe(8);
  });

  it('lets cues be placed anywhere before there are keys', () => {
    MachinimaDirector.track = newTrack('draft');
    MachinimaDirector.seek(6);
    MachinimaDirector.addCue('anim');
    expect(MachinimaDirector.track.cues![0].t).toBe(6);
    expect(MachinimaDirector.status().duration).toBe(6);
  });
});
