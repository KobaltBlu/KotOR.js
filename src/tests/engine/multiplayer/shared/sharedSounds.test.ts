import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { AudioEngine } from '@engine/audio/AudioEngine';
import { decodeShared, SharedEvent } from '@engine/multiplayer/shared/sharedEvents';
import { areaSoundTopic, SoundFollower, soundObjectsTopic } from '@engine/multiplayer/shared/sharedSounds';
import { GameState } from '@engine/runtime/GameState';

const makeSound = (id: number, isOn: boolean) => ({
  id, active: isOn, plays: 0, volume: 100, position: { x: 1, y: 2, z: 3 }, heard: 0,
  start(){ this.plays++; this.active = true; this.heard++; },
  stop(){ this.active = false; },
  setVolume(volume: number){ this.volume = volume; },
  setPosition(x: number, y: number, z: number){ this.position = { x, y, z }; },
});

const makeGame = () => {
  const track = { musicWanted: true, battleWanted: false, ambientWanted: true };
  const area = {
    audio: { music: { day: 1, night: 1, battle: 2 }, ambient: { day: 3, night: 3 } },
    sounds: [makeSound(7, true), makeSound(8, false)],
    playBattleMusic: jest.fn((isOn: boolean) => {
      track.battleWanted = isOn;
      if(!isOn) track.musicWanted = true;
    }),
    musicBackgroundPlay: jest.fn(() => { track.musicWanted = true; }),
    musicBackgroundStop: jest.fn(() => { track.musicWanted = false; }),
    ambientSoundPlay: jest.fn(() => { track.ambientWanted = true; }),
    ambientSoundStop: jest.fn(() => { track.ambientWanted = false; }),
    // As in the game, a new track starts by itself once it has loaded.
    async musicBackgroundDaySet(index: number){ this.audio.music.day = index; await Promise.resolve(); track.musicWanted = true; },
    async musicBackgroundNightSet(){},
    async musicBattleSet(){},
    async ambientSoundDaySet(){},
    async ambientSoundNightSet(){},
  };
  return { track, module: { area } };
};

let host: ReturnType<typeof makeGame>;
let guest: ReturnType<typeof makeGame>;
let follower: SoundFollower;

const play = ({ track, module }: ReturnType<typeof makeGame>) => {
  (GameState as any).module = module;
  jest.spyOn(AudioEngine, 'GetAudioEngine').mockReturnValue({ areaSoundtrack: track } as any);
};

const tell = async () => {
  play(host);
  const music = decodeShared(SharedEvent.AreaSound, areaSoundTopic()[0].encode(new Map(), new Set()));
  const objects = decodeShared(SharedEvent.SoundObjects, soundObjectsTopic()[0].encode(new Map(), new Set()));
  play(guest);
  follower.showObjects(objects);
  await follower.showArea(music);
};

beforeEach(() => {
  host = makeGame();
  guest = makeGame();
  follower = new SoundFollower();
});

describe('the sound of an area', () => {
  it('stays stopped on the guest when a script changes the track and stops it', async () => {
    host.module.area.audio.music.day = 9;
    host.track.musicWanted = false;
    host.track.ambientWanted = false;
    await tell();
    expect(guest.module.area.audio.music.day).toBe(9);
    expect(guest.track).toEqual(host.track);
  });

  it('goes into battle and back, and the area\'s own music is not touched meanwhile', async () => {
    host.track.battleWanted = true;
    host.track.musicWanted = false;
    await tell();
    expect(guest.track.battleWanted).toBe(true);
    expect(guest.module.area.musicBackgroundStop).not.toHaveBeenCalled();
    Object.assign(host.track, { battleWanted: false, musicWanted: true });
    await tell();
    expect(guest.track).toEqual(host.track);
  });

  it('switches sound objects on and off, and leaves the rest be', async () => {
    await tell();
    const [first, second] = guest.module.area.sounds;
    expect([first.heard, second.heard]).toEqual([0, 0]);
    host.module.area.sounds[0].stop();
    host.module.area.sounds[1].start();
    Object.assign(host.module.area.sounds[1], { volume: 33, position: { x: 5, y: 5, z: 5 } });
    await tell();
    expect(first.active).toBe(false);
    expect(second).toMatchObject({ active: true, heard: 1, volume: 33, position: { x: 5, y: 5, z: 5 } });
  });

  it('plays a short sound again each time the host does', async () => {
    host.module.area.sounds[0].start();
    await tell();
    const [bang] = guest.module.area.sounds;
    expect(bang.heard).toBe(0);
    host.module.area.sounds[0].start();
    await tell();
    await tell();
    expect(bang.heard).toBe(1);
  });
});
