/**
 * Every room of the layout is built, in its order, also one the area file
 * says nothing about.
 * @jest-environment node
 */
import '@engine/module';
import { describe, expect, it, jest } from '@jest/globals';
import { Vector3 } from '@math';
import { ResourceLoader } from '@engine/loaders';
import { AreaResourceBootstrap } from '@engine/module/area/AreaResourceBootstrap';
import { AreaRoom } from '@engine/module/area/AreaRoom';

describe('rooms of the layout', () => {
  it('missing from the area file are added in place', async () => {
    const layout = ['beginlayout', '  roomcount 2', '    roomb 5.0 6.0 7.0', '    rooma 1.0 2.0 3.0', '  trackcount 0', '  obstaclecount 0', '  doorhookcount 0', 'donelayout', ''].join('\r\n');
    jest.spyOn(ResourceLoader, 'loadResource').mockResolvedValue(new TextEncoder().encode(layout) as any);
    const area: any = { name: 'test', doorhooks: [], rooms: [] };
    const known = new AreaRoom('rooma', area);
    known.envAudio = 3;
    area.rooms.push(known, new AreaRoom('nowhere', area));
    await AreaResourceBootstrap.loadLayout(area);
    expect(area.rooms.map((r: AreaRoom) => [r.roomName, r.envAudio])).toEqual([['roomb', 0], ['rooma', 3]]);
    expect(area.rooms[0].position.equals(new Vector3(5, 6, 7))).toBe(true);
  });
});
