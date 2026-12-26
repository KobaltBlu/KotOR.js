/**
 * A dialog line whose speaker is not present is skipped even when its
 * condition passes. The Eastern Dune Sea Star Map ends with an unconditional
 * Mission line that must not play while Mission is back on the Ebon Hawk.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

const objects: any[] = [];
jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/managers/PartyManager', () => ({ PartyManager: {} }));
jest.mock('@engine/render/FollowerCamera', () => ({ FollowerCamera: {} }));
jest.mock('@engine/managers/ResolutionManager', () => ({ ResolutionManager: { addResolution: () => {} } }));
jest.mock('@engine/pathfinding/visualLos', () => ({ hasVisualLos: () => true }));

import { GameState } from '@engine/runtime/GameState';
import { GameObjectManager } from '@engine/managers/GameObjectManager';
import { DLGObject } from '@engine/dialog/DLGObject';

(GameState as any).GameObjectManager = GameObjectManager;

function at(x: number, y: number){
  return { x, y, z: 0, distanceToSquared(o: any){ return (o.x - x) ** 2 + (o.y - y) ** 2; } };
}

const area = {
  ensureGameObjectsSorted(){},
  get gameObjects(){ return objects.filter(o => o.area === area); },
} as any;
const otherArea = {} as any;
const owner = { getTag: () => 'tat18_starspeak', area, position: at(0, 0) };

function dialog(speakers: string[]){
  const dlg = Object.create(DLGObject.prototype) as DLGObject;
  (dlg as any).owner = owner;
  dlg.speakers = new Map();
  (dlg as any).entryList = speakers.map(speakerTag => ({ speakerTag }));
  return dlg;
}

function link(index: number, active = true){
  return { index, runActiveScripts: jest.fn(() => active) } as any;
}

function place(tag: string, where = area, x = 5){
  objects.push({ tag, area: where, position: at(x, 0), getTag: () => tag });
}

describe('DLGObject entry speakers', () => {
  it('skips a line whose speaker is not here', () => {
    objects.length = 0;
    place('Bastila');
    const dlg = dialog(['Mission', 'Bastila']);
    const mission = link(0);
    expect(dlg.getNextEntryIndex([mission, link(1)])).toBe(1);
    expect(mission.runActiveScripts).not.toHaveBeenCalled();
  });

  it('ends when no remaining line has a speaker present', () => {
    objects.length = 0;
    const dlg = dialog(['Mission']);
    expect(dlg.getNextEntryIndex([link(0)])).toBeUndefined();
  });

  it('accepts a blank speaker or the owner itself', () => {
    objects.length = 0;
    const dlg = dialog(['', 'TAT18_STARSPEAK']);
    expect(dlg.getNextEntryIndex([link(0)])).toBe(0);
    expect(dlg.getNextEntryIndex([link(1)])).toBe(1);
  });

  it('ignores a speaker in another area or out of range', () => {
    objects.length = 0;
    place('Mission', otherArea);
    place('Carth', area, 2000);
    const dlg = dialog(['Mission', 'Carth']);
    expect(dlg.getNextEntryIndex([link(0), link(1)])).toBeUndefined();
  });

  it('still honours the condition of a present speaker', () => {
    objects.length = 0;
    place('Bastila');
    const dlg = dialog(['Bastila']);
    expect(dlg.getNextEntryIndex([link(0, false)])).toBeUndefined();
  });
});
