/**
 * Switching Enhanced Grass while an area is up grows every room's grass again.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
import { Box3 } from '@math';
import { GameState } from '@engine/runtime/GameState';
import { AreaRoomModel } from '@engine/module/area/AreaRoomModel';
import { GpuAreaView } from '@engine/render/gpu/GpuAreaView';
import { INI_ENHANCED_GRASS } from '@engine/render/gpu/enhancedGraphicsOptions';

const roomModel = () => new AreaRoomModel({ animations: [], rootNode: null } as any, new Box3());

function setup(){
  let option = 0;
  GameState.iniConfig = { getProperty: (key: string) => (key === INI_ENHANCED_GRASS ? option : undefined) } as any;
  const view: any = Object.create(GpuAreaView.prototype);
  view.grownEnhanced = false;
  // Rooms already drawn; one still being built grows its grass once it is.
  view.rooms = new Map([['a', {}], ['b', {}]]);
  const events: string[] = [];
  view.dropGrass = jest.fn((name: string) => { events.push(`drop ${name}`); });
  view.buildGrass = jest.fn(async (_room: any, name: string) => { events.push(`grow ${name} ${view.grownEnhanced ? 'enhanced' : 'original'}`); });
  const area = { rooms: [{ roomName: 'a', model: roomModel() }, { roomName: 'b', model: roomModel() }, { roomName: 'building', model: roomModel() }, { roomName: 'loading' }, { roomName: '', model: roomModel() }] };
  return { events, switchTo: (value: number) => { option = value; view.regrowGrass(area); } };
}

describe('GpuAreaView: the Enhanced Grass switch', () => {
  it('grows the grass of every room that is up again, both ways, and only when it changes', () => {
    const { events, switchTo } = setup();
    switchTo(0);
    expect(events).toEqual([]);
    switchTo(1);
    expect(events).toEqual(['drop a', 'grow a enhanced', 'drop b', 'grow b enhanced']);
    switchTo(1);
    expect(events).toHaveLength(4);
    switchTo(0);
    expect(events.slice(4)).toEqual(['drop a', 'grow a original', 'drop b', 'grow b original']);
  });
});
