/**
 * @jest-environment node
 */
import { describe, expect, test, beforeEach, jest } from '@jest/globals';
import { AreaSoundtrack, AREA_MUSIC_FADE_MS, AMBIENT_SOUND_FADE_MS } from '@engine/audio/AreaSoundtrack';

const buffer = () => new ArrayBuffer(8);

/** A stream that plays until told to end, and is busy until its fade is over. */
class FakeStream {
  data: ArrayBuffer | undefined;
  busy = false;
  log: string[] = [];
  constructor(public name: string, private shared: string[]){ this.data = buffer(); }
  setData(data: ArrayBuffer){ this.data = data; return this; }
  play = jest.fn(async (loop: boolean) => {
    this.busy = true;
    this.shared.push(`play ${this.name}${loop ? ' looped' : ''}`);
    return this;
  });
  fadeOutAndStop = jest.fn(async (_seconds: number) => {
    if(!this.fading) this.shared.push(`fade ${this.name}`);
    this.fading = true;
  });
  fading = false;
  end(){ this.busy = false; this.fading = false; }
}

describe('area music and background sound', () => {
  let log: string[];
  let day: FakeStream, night: FakeStream, battle: FakeStream, ambDay: FakeStream, ambNight: FakeStream;
  let sound: AreaSoundtrack;
  const load = async () => buffer();
  const endFades = () => { for(const s of [day, night, battle, ambDay, ambNight]) if(s.fading) s.end(); };

  beforeEach(() => {
    log = [];
    day = new FakeStream('mus_day', log);
    night = new FakeStream('mus_night', log);
    battle = new FakeStream('mus_bat', log);
    ambDay = new FakeStream('amb_day', log);
    ambNight = new FakeStream('amb_night', log);
    sound = new AreaSoundtrack({
      musicDay: day, musicNight: night, battle, ambientDay: ambDay, ambientNight: ambNight,
      playStinger: () => log.push('stinger'),
    } as any);
    sound.reset(20000);
    sound.start();
  });

  test('music plays through once and the background sound loops', () => {
    expect(log).toEqual(['play mus_day', 'play amb_day looped']);
  });

  test('music comes back after the area\'s delay', () => {
    log.length = 0;
    day.end();
    sound.update(16);
    sound.update(19999);
    expect(log).toEqual([]);
    sound.update(1);
    expect(log).toEqual(['play mus_day']);
  });

  test('the delay stands still while a movie has the sound', () => {
    log.length = 0;
    day.end();
    sound.update(16, true);
    sound.update(60000, true);
    sound.update(16);
    sound.update(19999);
    expect(log).toEqual([]);
  });

  test('a background sound that stops is started again at once', () => {
    log.length = 0;
    ambDay.end();
    sound.update(16);
    expect(log).toEqual(['play amb_day looped']);
  });

  test('stopping the music keeps it stopped', () => {
    sound.playMusic(false);
    expect(day.fadeOutAndStop).toHaveBeenCalledWith(AREA_MUSIC_FADE_MS / 1000);
    endFades();
    log.length = 0;
    for(let i = 0; i < 5; i++) sound.update(60000);
    expect(log).toEqual([]);
  });

  test('another background sound starts when the old one has faded', async () => {
    log.length = 0;
    await sound.changeAmbient(false, 'amb_new', load);
    expect(ambDay.fadeOutAndStop).toHaveBeenCalledWith(AMBIENT_SOUND_FADE_MS / 1000);
    sound.update(16);
    expect(log).toEqual(['fade amb_day']);
    endFades();
    sound.update(16);
    expect(log).toEqual(['fade amb_day', 'play amb_new looped']);
  });

  test('changing the night sound by day leaves the day sound alone', async () => {
    log.length = 0;
    await sound.changeAmbient(true, 'amb_new', load);
    expect(log).toEqual([]);
  });

  test('another track follows the fade without the delay', async () => {
    log.length = 0;
    await sound.changeMusic(false, 'mus_new', load);
    expect(log).toEqual(['fade mus_day']);
    endFades();
    sound.update(16);
    expect(log).toEqual(['fade mus_day', 'play mus_new']);
  });

  test('a new track plays even when the music had been stopped', async () => {
    sound.playMusic(false);
    endFades();
    log.length = 0;
    await sound.changeMusic(false, 'mus_new', load);
    expect(log).toEqual(['play mus_new']);
  });

  test('an empty track silences the music', async () => {
    log.length = 0;
    await sound.changeMusic(false, '', load);
    endFades();
    for(let i = 0; i < 5; i++) sound.update(60000);
    expect(log).toEqual(['fade mus_day']);
  });

  test('when two changes overlap the later one wins', async () => {
    log.length = 0;
    let finish: (data: ArrayBuffer) => void = () => {};
    const slow = sound.changeMusic(false, 'mus_slow', () => new Promise<ArrayBuffer>((r) => { finish = r; }));
    const quick = sound.changeMusic(false, 'mus_quick', load);
    await quick;
    finish(buffer());
    await slow;
    endFades();
    sound.update(16);
    expect(log).toEqual(['fade mus_day', 'play mus_quick']);
  });

  test('battle music waits for the area music, and repeats a second after it ends', () => {
    log.length = 0;
    sound.playBattle(true);
    sound.update(16);
    expect(log).toEqual(['fade mus_day']);
    endFades();
    sound.update(16);
    expect(log).toEqual(['fade mus_day', 'play mus_bat']);
    battle.end();
    sound.update(16);
    sound.update(999);
    expect(log).toHaveLength(2);
    sound.update(1);
    expect(log[2]).toBe('play mus_bat');
  });

  test('a new area track does not start over battle music', async () => {
    sound.playBattle(true);
    endFades();
    sound.update(16);
    log.length = 0;
    await sound.changeMusic(false, 'mus_new', load);
    sound.update(16);
    expect(log).toEqual([]);
  });

  test('after a fight the stinger plays and the area music returns after its delay', () => {
    sound.playBattle(true);
    endFades();
    sound.update(16);
    log.length = 0;
    sound.playBattle(false);
    expect(log).toEqual(['fade mus_bat', 'stinger']);
    endFades();
    sound.update(16);
    sound.update(19999);
    expect(log).toHaveLength(2);
    sound.update(1);
    expect(log[2]).toBe('play mus_day');
  });

  test('changing the battle track in a fight swaps it', async () => {
    sound.playBattle(true);
    endFades();
    sound.update(16);
    log.length = 0;
    await sound.changeBattle('mus_bat2', load);
    endFades();
    sound.update(16);
    expect(log).toEqual(['fade mus_bat', 'stinger', 'play mus_bat2']);
  });

  test('a delay of 0 or less is ignored', () => {
    sound.setMusicDelay(0);
    sound.setMusicDelay(-5);
    expect(sound.musicDelayMs).toBe(20000);
    sound.setMusicDelay(500);
    expect(sound.musicDelayMs).toBe(500);
  });

  test('what a script asks for while the area loads is heard once it is ready', () => {
    sound.reset(20000);
    for(const s of [day, ambDay]) s.end();
    log.length = 0;
    sound.playMusic(false);
    expect(log).toEqual([]);
    sound.start();
    expect(log).toEqual(['play amb_day looped']);
  });
});
