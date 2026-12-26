import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const emitters: any[] = [];
let decoding: Promise<void> = Promise.resolve();

jest.mock('@engine/audio/AudioEngine', () => ({ AudioEngine: { GetAudioEngine: () => ({}) } }));
jest.mock('@engine/audio/AudioEmitter', () => ({
  AudioEmitter: class {
    sounds: string[] = [];
    volume = 127;
    isActive = true;
    isLooping = false;
    isDestroyed = false;
    pendingResume = false;
    humming = false;
    at: number[] = [];
    oneShots: string[] = [];
    group = -1;
    constructor(){ emitters.push(this); }
    setPriorityGroupId(group: number){ this.group = group; }
    setPosition(x: number, y: number, z: number){ this.at = [x, y, z]; }
    setVolume(){ return this; }
    load(){ return decoding; }
    start(){ this.humming = true; }
    stop(){ this.humming = false; }
    destroy(){ this.isDestroyed = true; this.humming = false; }
    async playSoundFireAndForget(name: string){ this.oneShots.push(name); }
  },
}));

import { PoweredItemSound } from '@engine/items/PoweredItemSound';

const SABER = { powerUpSound: 'up', powerDownSound: 'down', poweredSound: 'hum' };
const HERE = { x: 1, y: 2, z: 3 };
const THERE = { x: 9, y: 9, z: 9 };

beforeEach(() => {
  emitters.length = 0;
  decoding = Promise.resolve();
});

describe('PoweredItemSound', () => {
  it('plays the power up sound and hums until it is turned off', async () => {
    const sound = new PoweredItemSound(SABER);
    await sound.setOn(true, HERE);
    const [emitter] = emitters;
    expect(emitter).toMatchObject({ sounds: ['hum'], isLooping: true, humming: true, oneShots: ['up'], at: [1, 2, 3], group: 21 });
    await sound.setOn(false, THERE);
    expect(emitter).toMatchObject({ humming: false, isActive: false, oneShots: ['up', 'down'], at: [9, 9, 9] });
  });

  it('does nothing when it is already on or already off', async () => {
    const sound = new PoweredItemSound(SABER);
    await sound.setOn(false, HERE);
    expect(emitters).toHaveLength(0);
    await sound.setOn(true, HERE);
    await sound.setOn(true, THERE);
    expect(emitters[0]).toMatchObject({ oneShots: ['up'], at: [1, 2, 3] });
  });

  it('only starts and stops the hum without a transition', async () => {
    const sound = new PoweredItemSound(SABER);
    await sound.setOn(true, HERE, false);
    expect(emitters[0]).toMatchObject({ humming: true, oneShots: [] });
    await sound.setOn(false, HERE, false);
    expect(emitters[0]).toMatchObject({ humming: false, oneShots: [] });
  });

  it('stays quiet when it is turned off before its sounds are ready', async () => {
    let ready = () => {};
    decoding = new Promise<void>((resolve) => { ready = resolve; });
    const sound = new PoweredItemSound(SABER);
    const on = sound.setOn(true, HERE);
    const off = sound.setOn(false, HERE);
    ready();
    await Promise.all([on, off]);
    expect(emitters[0].humming).toBe(false);
  });

  it('starts afresh after a module change ended every sound', async () => {
    const sound = new PoweredItemSound(SABER);
    await sound.setOn(true, HERE);
    emitters[0].destroy();
    expect(sound.isOn).toBe(false);
    await sound.setOn(true, HERE);
    expect(emitters[1].humming).toBe(true);
  });

  it('ends with the item', async () => {
    const sound = new PoweredItemSound(SABER);
    await sound.setOn(true, HERE);
    sound.dispose();
    expect(emitters[0].isDestroyed).toBe(true);
    expect(sound.isOn).toBe(false);
  });
});
