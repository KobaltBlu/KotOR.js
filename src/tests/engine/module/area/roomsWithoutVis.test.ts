/**
 * An area without a .vis file draws every room.
 * @jest-environment node
 */
import '@engine/module';
import { describe, expect, it, jest } from '@jest/globals';
import { ResourceLoader } from '@engine/loaders';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { Area } from '@engine/module/area/Area';
import { AreaResourceBootstrap } from '@engine/module/area/AreaResourceBootstrap';
import { startsWithRoom } from '@engine/module/area/roomLoopClips';
import { GameState } from '@engine/runtime/GameState';

function area(): any {
  const made = Object.create(Area.prototype);
  const rooms = [0, 1, 2].map(() => ({ model: { userData: {} } }));
  return Object.assign(made, { name: 'test', rooms, updateVisRooms: () => {}, attachRooms: () => {} });
}
const shown = (made: any) => {
  (GameState as any).Mode = EngineMode.INGAME;
  made.updateRoomVisibility(0);
  return made.rooms.filter((room: any) => room.model.userData.visActive).length;
};

describe('an area', () => {
  it('shows every room when it has no .vis file', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(ResourceLoader, 'loadResource').mockRejectedValue(new Error('missing'));
    const made = area();
    await AreaResourceBootstrap.loadVis(made);
    expect(shown(made)).toBe(3);
  });

  it('leaves rooms to the file when it has one', async () => {
    jest.spyOn(ResourceLoader, 'loadResource').mockResolvedValue(new Uint8Array());
    const made = area();
    await AreaResourceBootstrap.loadVis(made);
    expect(shown(made)).toBe(0);
  });
});

describe('the clips a room plays by itself', () => {
  it('are the first three loops only', () => {
    const clips = ['animloop', 'animloop1', 'ANIMLOOP2', 'animloop3', 'animloop4', 'animloop10', 'scriptloop01'];
    expect(clips.filter(startsWithRoom)).toEqual(['animloop1', 'ANIMLOOP2', 'animloop3']);
  });
});
