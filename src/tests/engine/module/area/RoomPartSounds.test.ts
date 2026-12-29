/**
 * Sounds a room model's parts make (Taris's swoop bikes, a Harbinger droid).
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockEmitters: any[] = [];
jest.mock('@engine/audio', () => ({
  AudioEngine: { GetAudioEngine: () => ({}) },
  AudioEmitter: class {
    isActive = true;
    isLooping = false;
    at: number[] = [];
    playing = 0;
    destroyed = false;
    distances: number[] = [];
    constructor(){ mockEmitters.push(this); }
    setPriorityGroupId(){ this.distances = [5, 10]; }
    setMinDistance(v: number){ this.distances[0] = v; }
    setMaxDistance(v: number){ this.distances[1] = v; }
    setPosition(...at: number[]){ this.at = at; }
    async load(){ await Promise.resolve(); if(this.isActive) this.start(); }
    start(){ this.playing++; }
    destroy(){ this.destroyed = true; }
  },
}));

import { GFFField } from '@core/resource/GFFField';
import { GFFStruct } from '@core/resource/GFFStruct';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { readRoomPartSounds, restingPartLocator, RoomPartSounds } from '@engine/module/area/RoomPartSounds';
import { Vector3 } from '@math';

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const swoop = { part: 'SWBk_Main01', event: 'Omenevent01', sound: 'al_me_swoopbike' };

beforeEach(() => { mockEmitters.length = 0; });

describe('RoomPartSounds', () => {
  it("reads the area file's list", () => {
    const part = new GFFStruct();
    part.addField(new GFFField(GFFDataType.CEXOSTRING, 'ModelPart', swoop.part));
    part.addField(new GFFField(GFFDataType.CEXOSTRING, 'OmenEvent', swoop.event));
    part.addField(new GFFField(GFFDataType.RESREF, 'Sound', swoop.sound));
    part.addField(new GFFField(GFFDataType.BYTE, 'Looping', 1));
    const room = new GFFStruct();
    expect(readRoomPartSounds(room)).toEqual([]);
    const list = new GFFField(GFFDataType.LIST, 'PartSounds');
    list.addChildStruct(part);
    room.addField(list);
    expect(readRoomPartSounds(room)).toEqual([swoop]);
  });

  it('waits for the event, whatever its case, and is not restarted by the next one', async () => {
    const sounds = new RoomPartSounds([swoop], () => true);
    await settle();
    const [emitter] = mockEmitters;
    expect(emitter.playing).toBe(0);
    sounds.onEvent('OmenEvent02');
    expect(emitter.playing).toBe(0);
    sounds.onEvent('OmenEvent01');
    sounds.onEvent('OmenEvent01');
    expect(emitter.playing).toBe(1);
    expect(emitter.isLooping).toBe(true);
    expect(emitter.distances).toEqual([20, 150]);
  });

  it('starts once when the event comes before the sound has loaded', async () => {
    const sounds = new RoomPartSounds([swoop], () => true);
    sounds.onEvent('OmenEvent01');
    await settle();
    expect(mockEmitters[0].playing).toBe(1);
  });

  it('plays at once without an event, follows its part, and stops with the room', async () => {
    let x = 1;
    const sounds = new RoomPartSounds([{ ...swoop, event: '' }], (_part, out) => { out.set(x, 2, 3); return true; });
    await settle();
    expect(mockEmitters[0].playing).toBe(1);
    expect(mockEmitters[0].at).toEqual([1, 2, 3]);
    x = 9;
    sounds.update();
    expect(mockEmitters[0].at).toEqual([9, 2, 3]);
    sounds.destroy();
    expect(mockEmitters[0].destroyed).toBe(true);
  });

  it('has nothing to play for a part the room lacks', () => {
    new RoomPartSounds([swoop], () => false);
    expect(mockEmitters).toHaveLength(0);
  });

  it("finds a still room's part where the room stands", () => {
    const upright = { x: 0, y: 0, z: 0, w: 1 };
    const child = { name: 'Speaker', position: { x: 1, y: 0, z: 2 }, quaternion: upright, children: [] as any[] };
    const model: any = { rootNode: { name: '152har17', position: { x: 0, y: 0, z: 0 }, quaternion: upright, children: [child] } };
    const locate = restingPartLocator(model, new Vector3(10, 20, 0));
    const at = new Vector3();
    expect(locate('152HAR17', at) && at.toArray()).toEqual([10, 20, 0]);
    expect(locate('speaker', at) && at.toArray()).toEqual([11, 20, 2]);
    expect(locate('gone', at)).toBe(false);
  });
});
