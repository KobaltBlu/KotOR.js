import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { GuestMovie } from '@engine/multiplayer/movies/GuestMovie';
import { HostMovie } from '@engine/multiplayer/movies/HostMovie';
import { GameState } from '@engine/runtime/GameState';

const NAMES = ['Ben', 'Anna', 'Cleo'];

/** Everyone runs in one process here, so each machine's player stands in when it is that machine's turn. */
class Machine {
  playing = '';
  endMovie = jest.fn(() => { this.playing = ''; });
  passMovie = this.endMovie;
  playHeld = jest.fn(() => true);
  dropHeld = jest.fn();
  isMoviePlaying = () => !!this.playing;
  playMovie = jest.fn(async (name: string, _skippable?: boolean) => { this.playing = name; });
  use<T>(work: () => T): T {
    const before = GameState.VideoManager;
    (GameState as any).VideoManager = this;
    try{ return work(); }finally{ (GameState as any).VideoManager = before; }
  }
}

let present: number[];
let isGathering: boolean;
let machines: Machine[];
let guests: Map<number, GuestMovie>;
let host: HostMovie;
const over = jest.fn();

const start = (name = '01a', skippable = true) => {
  machines[0].playing = name;
  machines[0].use(() => host.started(name, skippable));
};
/** The movie reaches its end on this player's machine. Tells when that machine goes on. */
const ends = (player: number) => {
  let wentOn = false;
  const machine = machines[player];
  void machine.use(() => (player ? guests.get(player)! : host).ended())?.then(() => { wentOn = true; machine.playing = ''; });
  return async () => { await Promise.resolve(); await Promise.resolve(); return wentOn; };
};
const skips = (player: number) => machines[player].use(() => (player ? guests.get(player)! : host).skip());
const playing = () => machines.slice(0, present.length).map((m) => m.playing);

beforeEach(() => {
  jest.useFakeTimers();
  over.mockClear();
  present = [0, 1, 2];
  isGathering = false;
  machines = NAMES.map(() => new Machine());
  (GameState as any).module = {};
  host = new HostMovie({
    self: 0, players: () => present, nameOf: (id) => NAMES[id], over, isGathering: () => isGathering,
    tell: (movie) => { for(const [id, guest] of guests) if(present.includes(id)) machines[id].use(() => guest.receive(movie)); },
  });
  guests = new Map([1, 2].map((id) => [id, new GuestMovie({
    self: () => id, nameOf: (player) => NAMES[player],
    answer: (serial, skip) => machines[0].use(() => skip ? host.wantsToSkip(id, serial) : host.finished(id, serial)),
  })]));
});
afterEach(() => { jest.useRealTimers(); });

describe('a movie that a script plays on arrival', () => {
  const release = () => machines[0].use(() => host.release());

  it('waits until everyone is there', () => {
    isGathering = true;
    expect(host.holds()).toBe(true);
    isGathering = false;
    // Another one from the same script still belongs behind the first.
    expect(host.holds()).toBe(true);
    expect(release()).toBe(true);
    expect(machines[0].playHeld).toHaveBeenCalledTimes(1);
    expect(release()).toBe(false);
  });

  it('plays at once when nobody is on the way', () => {
    expect(host.holds()).toBe(false);
  });

  it('is forgotten when the host is elsewhere by then', () => {
    isGathering = true;
    host.holds();
    (GameState as any).module = {};
    expect(release()).toBe(false);
    expect(machines[0].dropHeld).toHaveBeenCalled();
  });

  it('plays for the host alone when the shared game ends', () => {
    isGathering = true;
    host.holds();
    machines[0].use(() => host.close());
    expect(machines[0].playHeld).toHaveBeenCalled();
  });
});

describe('a movie in multiplayer', () => {
  it('plays for everyone, and nobody goes on before the last has seen it', async () => {
    start();
    expect(playing()).toEqual(['01a', '01a', '01a']);
    const wentOn = [ends(0), ends(1)];
    expect(host.notice()).toBe('Waiting for Cleo.');
    expect(guests.get(1)!.notice()).toBe('Waiting for Cleo.');
    expect(guests.get(2)!.notice()).toBe('');
    expect(await Promise.all(wentOn.map((ask) => ask()))).toEqual([false, false]);
    const last = ends(2);
    expect(await Promise.all([...wentOn, last].map((ask) => ask()))).toEqual([true, true, true]);
    expect(over).toHaveBeenCalledTimes(1);
  });

  it('is skipped once everyone wants that', () => {
    start();
    skips(1);
    expect(host.notice()).toBe('Anna wants to skip the movie.');
    expect(guests.get(1)!.notice()).toBe('Waiting for Ben and Cleo to skip the movie.');
    skips(0);
    expect(playing()).toEqual(['01a', '01a', '01a']);
    skips(2);
    expect(playing()).toEqual(['', '', '']);
  });

  it('is skipped when those who are left have already seen it', async () => {
    start();
    const seen = ends(1);
    skips(0);
    skips(2);
    expect(await seen()).toBe(true);
    expect(playing()).toEqual(['', '', '']);
  });

  it('can\'t be skipped when the game doesn\'t allow it', () => {
    start('01a', false);
    for(const player of present) skips(player);
    expect(playing()).toEqual(['01a', '01a', '01a']);
  });

  it('does not wait for someone who left', async () => {
    start();
    const seen = [ends(0), ends(1)];
    present = [0, 1];
    host.playersChanged();
    expect(await Promise.all(seen.map((ask) => ask()))).toEqual([true, true]);
  });

  it('does not wait for someone whose machine can\'t play it', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    machines[2].playMovie.mockRejectedValueOnce(new Error('no such file') as never);
    start();
    await Promise.resolve();
    await Promise.resolve();
    const seen = [ends(0), ends(1)];
    expect(await Promise.all(seen.map((ask) => ask()))).toEqual([true, true]);
  });

  it('waits only so long for a machine that stands still', async () => {
    start();
    const seen = [ends(0), ends(1)];
    jest.advanceTimersByTime(19_000);
    expect(await seen[0]()).toBe(false);
    jest.advanceTimersByTime(2_000);
    expect(await seen[0]()).toBe(true);
    expect(machines[2].playing).toBe('');
  });

  it('is followed by the next one', () => {
    start();
    machines[0].endMovie.mockImplementation(() => { start('01b'); });
    for(const player of present) skips(player);
    expect(playing()).toEqual(['01b', '01b', '01b']);
  });

  it('goes on for the host alone when the shared game ends', async () => {
    start();
    host.close();
    expect(machines[0].playing).toBe('01a');
    expect(host.ended()).toBeUndefined();
    expect(host.skip()).toBe(false);
  });
});

describe('a movie that only the host sees', () => {
  it('is left alone when nobody else is there', () => {
    present = [0];
    start();
    expect(host.skip()).toBe(false);
    expect(host.ended()).toBeUndefined();
  });

  it('is left alone in the main menu', () => {
    (GameState as any).module = undefined;
    (GameState as any).loadingModule = false;
    start();
    expect(machines[1].playing).toBe('');
    expect(host.skip()).toBe(false);
  });
});
