import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { SILENT_MS, TIMEOUT_MS } from '@engine/multiplayer/session/Connection';
import { GuestSession, LEFT_GAME } from '@engine/multiplayer/session/GuestSession';
import type { GuestEvents } from '@engine/multiplayer/session/GuestSession';
import { HostSession } from '@engine/multiplayer/session/HostSession';
import type { HostEvents, JoinRequest } from '@engine/multiplayer/session/HostSession';
import { CampaignKind, NO_HERO } from '@engine/multiplayer/session/campaignInfo';
import { HostStage } from '@engine/multiplayer/session/HostStage';
import { RefusalReason } from '@engine/multiplayer/session/RefusalReason';
import { MemoryTransport } from '@engine/multiplayer/transport/MemoryTransport';
import { sealEnvelope } from '@engine/multiplayer/wire/envelope';
import { MessageKind } from '@engine/multiplayer/wire/MessageKind';
import { encodeBody } from '@engine/multiplayer/wire/messages';

const IDENTITY = { gameKey: 'KOTOR', files: ['modules/danm13.rim'] };
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function setup(events: HostEvents = {}){
  const clock = { now: 0 };
  const requests: JoinRequest[] = [];
  const host = new HostSession(IDENTITY, 'Bastila', { joinRequest: (r) => requests.push(r), ...events }, () => clock.now);
  const join = (guestEvents: GuestEvents = {}, options: { identity?: typeof IDENTITY; token?: string; name?: string; key?: string } = {}) => {
    const [hostEnd, guestEnd] = MemoryTransport.pair();
    host.accept(hostEnd);
    const guest = new GuestSession(guestEnd, options.identity ?? IDENTITY, { name: options.name ?? 'Carth', key: options.key ?? 'carth' }, guestEvents, options.token, () => clock.now);
    return { guest, guestEnd };
  };
  const admit = async (guestEvents: GuestEvents = {}) => {
    const joined = join(guestEvents);
    await settle();
    requests.shift()!.approve();
    await settle();
    return joined;
  };
  return { clock, host, requests, join, admit };
}

afterEach(() => jest.restoreAllMocks());

describe('joining', () => {
  it('lets a player in only once the host approves', async () => {
    const { host, requests, join } = setup();
    const { guest } = join();
    await settle();
    expect(host.guests).toHaveLength(0);
    expect(guest.playerId).toBe(-1);
    expect(requests[0].name).toBe('Carth');
    requests[0].approve();
    await settle();
    expect(guest.playerId).toBe(1);
    expect(guest.lobby!.players.map((p) => [p.name, p.isHost, p.connected])).toEqual([['Bastila', true, true], ['Carth', false, true]]);
  });

  it.each([
    [{ ...IDENTITY, gameKey: 'TSL' }, RefusalReason.WrongGame],
    [{ ...IDENTITY, files: ['modules/danm13.mod', 'modules/danm13.rim'] }, RefusalReason.WrongContent],
  ])('refuses a mismatched install without asking the host', async (identity, reason) => {
    const turnedAway = jest.fn();
    const { requests, join } = setup({ turnedAway });
    const refused = jest.fn();
    join({ refused }, { identity });
    await settle();
    expect(requests).toHaveLength(0);
    expect(turnedAway).toHaveBeenCalledWith('Carth', expect.any(String));
    expect(refused).toHaveBeenCalledWith(reason, expect.any(String));
  });

  it('keeps a blocked player out under any name, without asking, until they are unblocked', async () => {
    const turnedAway = jest.fn();
    const { host, requests, join } = setup({ turnedAway });
    join();
    await settle();
    requests.shift()!.block();
    const refused = jest.fn();
    join({ refused }, { name: 'Trask', identity: { ...IDENTITY, files: [] } });
    await settle();
    expect(requests).toHaveLength(0);
    expect(turnedAway).not.toHaveBeenCalled();
    expect(refused).toHaveBeenCalledWith(RefusalReason.Declined, '');
    join({}, { key: 'someone else' });
    await settle();
    expect(requests).toHaveLength(1);
    host.unblock('carth');
    join();
    await settle();
    expect(requests).toHaveLength(2);
  });

  it('removes a player who is blocked during the game, and their way back', async () => {
    const { host, requests, join, admit } = setup();
    const { guest } = await admit();
    host.block(host.guests[0].key, 'Carth');
    expect(host.guests).toHaveLength(0);
    join({}, { token: guest.rejoinToken });
    await settle();
    expect(host.guests).toHaveLength(0);
    expect(requests).toHaveLength(0);
  });

  it('lets a declined player ask again', async () => {
    const { requests, join } = setup();
    join();
    await settle();
    requests.shift()!.decline();
    join();
    await settle();
    expect(requests).toHaveLength(1);
  });

  it('tells those who are in when the invite code changes', async () => {
    const { host, admit } = setup();
    host.setInvite('ABCD2345');
    const { guest } = await admit();
    expect(guest.lobby!.invite).toBe('ABCD2345');
    host.setInvite('WXYZ6789');
    await settle();
    expect(guest.lobby!.invite).toBe('WXYZ6789');
  });

  it('tells a guest that the host is being asked', async () => {
    const asking = jest.fn();
    const { join } = setup();
    join({ asking });
    await settle();
    expect(asking.mock.calls).toEqual([['Bastila']]);
  });

  it.each([[1, /newer/], [-1, /older/]])('tells both sides whose program is out of date', async (step, expected) => {
    const turnedAway = jest.fn<(name: string, why: string) => void>();
    const { host } = setup({ turnedAway });
    const [hostEnd, guestEnd] = MemoryTransport.pair();
    host.accept(hostEnd);
    const hello = sealEnvelope(MessageKind.Hello, 0, new Uint8Array(4));
    hello[2] += step;
    guestEnd.send(hello);
    await settle();
    expect(turnedAway).toHaveBeenCalledWith('', expect.stringMatching(expected));
  });

  it('tells guests why it ended', async () => {
    const { host, admit } = setup();
    const closed = jest.fn();
    await admit({ closed });
    host.close('The host went home');
    await settle();
    expect(closed.mock.calls).toEqual([['The host went home', false]]);
  });

  it('tells a declined player so, and forgets one who gives up waiting', async () => {
    const gone = jest.fn();
    const { host, requests, join } = setup({ joinRequestGone: gone });
    const refused = jest.fn();
    join({ refused });
    const second = join();
    await settle();
    requests[0].decline();
    second.guest.close();
    await settle();
    expect(refused).toHaveBeenCalledWith(RefusalReason.Declined, '');
    expect(gone.mock.calls).toEqual([[1], [2]]);
    requests[1].approve();
    expect(host.guests).toHaveLength(0);
  });

  it('is full with one guest', async () => {
    const { requests, join, admit } = setup();
    await admit();
    const refused = jest.fn();
    join({ refused });
    await settle();
    expect(requests).toHaveLength(0);
    expect(refused).toHaveBeenCalledWith(RefusalReason.Full, '');
  });
});

describe('the campaign', () => {
  const save = { kind: CampaignKind.Save, place: 'Dantooine - Courtyard', title: 'Before the trial', secondsPlayed: 22320, savedAt: 1700000000, art: 'load_danm13' };
  const send = async (host: HostSession) => {
    for(let i = 0; i < 3; i++){ host.update(); await settle(); }
  };

  it('is shown to whoever is in the lobby, with its picture', async () => {
    const { host, admit } = setup();
    const picture = jest.fn();
    const { guest } = await admit({ picture });
    host.setCampaign(save, new Uint8Array(100000).fill(7));
    await send(host);
    expect(guest.lobby!.campaign).toEqual({ ...save, picture: 1 });
    expect(picture.mock.calls).toEqual([[1, new Uint8Array(100000).fill(7)]]);
    host.setCampaign({ ...save, kind: CampaignKind.NewGame });
    await send(host);
    expect(guest.lobby!.campaign).toMatchObject({ kind: CampaignKind.NewGame, picture: 0 });
    expect(picture).toHaveBeenCalledTimes(1);
  });

  it('reaches someone who comes in later', async () => {
    const { host, admit } = setup();
    host.lookOf = (id) => ({ ...NO_HERO, name: id ? 'Ren' : 'Dace', level: 4, isReturning: !!id });
    host.setCampaign(save, new Uint8Array([1, 2, 3]));
    const picture = jest.fn();
    const { guest } = await admit({ picture });
    await send(host);
    expect(picture.mock.calls).toEqual([[1, new Uint8Array([1, 2, 3])]]);
    expect(guest.lobby!.players.map((p) => p.hero.name)).toEqual(['Dace', 'Ren']);
    expect(guest.self!.hero.isReturning).toBe(true);
  });
});

describe('the host\'s mods', () => {
  it('reach the guest whole, before the first snapshot', async () => {
    const { host, admit } = setup();
    host.mods = new Uint8Array(1500000).map((_, i) => i % 251);
    const seen: string[] = [];
    const mods = jest.fn<(data: Uint8Array) => void>(() => { seen.push('mods'); });
    await admit({ mods, snapshot: () => { seen.push('snapshot'); } });
    host.beginSnapshot();
    host.sendSnapshot(host.guests[0], new Uint8Array([1, 2, 3]));
    for(let i = 0; i < 20; i++){ host.update(); await settle(); }
    expect(seen).toEqual(['mods', 'snapshot']);
    expect(Buffer.compare(Buffer.from(mods.mock.calls[0][0]), Buffer.from(host.mods))).toBe(0);
  });
});

describe('a dropped link', () => {
  it('keeps the place, which the rejoin token takes back without approval', async () => {
    const left = jest.fn();
    const { host, requests, join, admit } = setup({ guestLeft: left });
    const { guest } = await admit();
    host.assign(1, 0x105);
    guest.close();
    await settle();
    expect(left).toHaveBeenCalledTimes(1);
    expect(host.players()[1]).toMatchObject({ connected: false, creatureId: 0x105 });
    const { guest: again } = join({}, { token: guest.rejoinToken });
    await settle();
    expect(requests).toHaveLength(0);
    expect(again.playerId).toBe(1);
    expect(again.self).toMatchObject({ connected: true, creatureId: 0x105 });
  });

  it('gives the place to the next player let in, but only then', async () => {
    const guestRemoved = jest.fn();
    const { host, requests, join, admit } = setup({ guestRemoved });
    const { guest } = await admit();
    guest.close();
    await settle();
    const { guest: next } = join({}, { name: 'Mission' });
    await settle();
    expect(requests).toHaveLength(1);
    expect(host.guests.map((g) => g.name)).toEqual(['Carth']);
    requests[0].approve();
    await settle();
    expect(guestRemoved).toHaveBeenCalledTimes(1);
    expect(host.guests.map((g) => [g.name, !!g.connection])).toEqual([['Mission', true]]);
    expect(next.self).toMatchObject({ name: 'Mission', connected: true });
    const refused = jest.fn();
    join({ refused }, { token: guest.rejoinToken });
    await settle();
    expect(refused).toHaveBeenCalledWith(RefusalReason.Full, '');
  });

  it('lets in only one of two who asked at once', async () => {
    const { host, requests, join } = setup();
    const refused = jest.fn();
    join();
    join({ refused });
    await settle();
    requests[0].approve();
    requests[1].approve();
    await settle();
    expect(host.guests).toHaveLength(1);
    expect(refused).toHaveBeenCalledWith(RefusalReason.Full, '');
  });

  it('gives a removed player no way back but asking', async () => {
    const { host, requests, join, admit } = setup();
    const refused = jest.fn();
    const { guest } = await admit({ refused });
    host.remove(1);
    await settle();
    expect(refused).toHaveBeenCalledWith(RefusalReason.Removed, '');
    join({}, { token: guest.rejoinToken });
    await settle();
    expect(requests).toHaveLength(1);
    expect(host.guests).toHaveLength(0);
  });

  it('is told apart from a goodbye', async () => {
    const closed = jest.fn();
    const { guestEnd } = await setup().admit({ closed });
    guestEnd.close('The connection was lost');
    await settle();
    expect(closed.mock.calls).toEqual([['The connection was lost', true]]);
  });

  it('shows as silence first, unless this machine was the one that stood still', async () => {
    const { clock, admit } = setup();
    const { guest } = await admit();
    clock.now = SILENT_MS * 2;
    guest.update();
    expect(guest.connection.isSilent).toBe(false);
    for(let passed = 0; passed <= SILENT_MS; passed += 1000){
      clock.now += 1000;
      guest.update();
    }
    expect(guest.connection.isSilent).toBe(true);
  });

  it('is noticed when the other side goes silent', async () => {
    const left = jest.fn();
    const { clock, host, admit } = setup({ guestLeft: left });
    const { guest } = await admit();
    clock.now = TIMEOUT_MS / 2;
    host.update();
    await settle();
    clock.now = TIMEOUT_MS + 1;
    host.update();
    expect(left).not.toHaveBeenCalled();
    guest.connection.onMessage = undefined;
    clock.now = TIMEOUT_MS * 2;
    host.update();
    expect(left).toHaveBeenCalled();
  });
});

describe('what a guest may send', () => {
  it('signs chat with the link it came over and limits how much', async () => {
    const chat = jest.fn();
    const { admit } = setup({ chat });
    const { guest } = await admit();
    guest.connection.send(MessageKind.Chat, { playerId: 0, text: 'I am the host' });
    for(let i = 0; i < 20; i++) guest.chat(`line ${i}`);
    await settle();
    expect(chat.mock.calls[0]).toEqual([1, 'I am the host']);
    expect(chat).toHaveBeenCalledTimes(8);
  });

  it.each<[string, (joined: { guest: GuestSession; guestEnd: MemoryTransport }) => void]>([
    ['host messages', ({ guest }) => guest.connection.send(MessageKind.Pause, { paused: true, reason: 0 })],
    ['rubbish', ({ guestEnd }) => guestEnd.send(new Uint8Array([1, 2, 3]))],
  ])('cuts off a guest who sends %s', async (_what, misbehave) => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    const { host, admit } = setup();
    misbehave(await admit());
    await settle();
    expect(host.guests.map((g) => !!g.connection)).toEqual([false]);
  });

  it('rejects a message out of sequence', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    const { host, admit } = setup();
    const { guestEnd } = await admit();
    guestEnd.send(sealEnvelope(MessageKind.SetReady, 50, encodeBody(MessageKind.SetReady, { ready: true })));
    await settle();
    expect(host.guests[0].connection).toBeUndefined();
    expect(host.guests[0].ready).toBe(false);
  });

  it('honours the host turning guest pausing off', async () => {
    const pauseRequest = jest.fn();
    const { host, admit } = setup({ pauseRequest });
    const { guest } = await admit();
    guest.requestPause(true);
    await settle();
    host.guestsMayPause = false;
    guest.requestPause(false);
    await settle();
    expect(pauseRequest).toHaveBeenCalledTimes(1);
  });
});

describe('snapshots', () => {
  const data = new Uint8Array(100000).map((_, i) => i * 7);

  it('arrive whole, and only then does the guest take part', async () => {
    const command = jest.fn();
    const { host, admit } = setup({ command });
    const received: Uint8Array[] = [];
    const { guest } = await admit({ snapshot: (_id, whole) => received.push(whole) });
    const id = host.beginSnapshot();
    host.sendSnapshot(host.guests[0], data);
    host.update();
    await settle();
    expect(Buffer.compare(received[0], data)).toBe(0);
    expect(host.playing()).toHaveLength(0);
    guest.command(1, new Uint8Array(0));
    guest.snapshotLoaded(id);
    guest.command(1, new Uint8Array(0));
    await settle();
    expect(host.playing()).toHaveLength(1);
    expect(command).toHaveBeenCalledTimes(1);
  });

  it('are not counted as loaded when a newer one has begun', async () => {
    const { host, admit } = setup();
    const { guest } = await admit();
    const first = host.beginSnapshot();
    host.sendSnapshot(host.guests[0], data);
    host.update();
    await settle();
    host.beginSnapshot();
    host.sendSnapshot(host.guests[0], data);
    host.update();
    await settle();
    guest.snapshotLoaded(first);
    await settle();
    expect(host.playing()).toHaveLength(0);
    guest.snapshotLoaded(host.snapshotId);
    await settle();
    expect(host.playing()).toHaveLength(1);
  });

  it('sends saves one after the other while the game goes on', async () => {
    const saves: Uint8Array[] = [];
    const { host, admit } = setup();
    await admit({ save: (data) => saves.push(data) });
    const [first, second] = [40000, 70].map((size, i) => new Uint8Array(size).fill(i + 1));
    host.sendSave(host.guests[0], first);
    host.sendSave(host.guests[0], second);
    for(let i = 0; i < 4; i++){ host.update(); await settle(); }
    expect(saves.map((data) => [data.length, data[0], data[data.length - 1]])).toEqual([[40000, 1, 1], [70, 2, 2]]);
  });
});

describe('making a character', () => {
  const choices = { slot: 4, portrait: 12, name: 'Anna', abilities: [14, 14, 14, 14, 12, 10], skills: [4, 2, 0, 0, 0, 0, 0, 0], feats: [5, 8] };

  it('takes the guest out of the game until it is done', async () => {
    const heroMade = jest.fn();
    const { host, admit } = setup({ heroMade });
    const heroAsked = jest.fn();
    const { guest } = await admit({ heroAsked });
    host.guests[0].loadedSnapshot = guest.loadedSnapshot = 1;
    host.askHero(host.guests[0], 'Too many feats were taken');
    await settle();
    expect(heroAsked.mock.calls).toEqual([['Too many feats were taken']]);
    expect([host.guests[0].loadedSnapshot, guest.loadedSnapshot]).toEqual([0, 0]);
    guest.sendHero(choices);
    await settle();
    expect(heroMade.mock.calls).toEqual([[host.guests[0], choices]]);
  });

  it('tells the host when the screens are opened and left', async () => {
    const makingHero = jest.fn();
    const { host, admit } = setup({ makingHero });
    const { guest } = await admit();
    guest.tellMakingHero(true);
    guest.tellMakingHero(false);
    await settle();
    expect(makingHero.mock.calls).toEqual([[host.guests[0], true], [host.guests[0], false]]);
  });
});

describe('waiting for the host', () => {
  it('tells guests what the host is doing, once for each change', async () => {
    const { host, admit } = setup();
    const lobbyChanged = jest.fn();
    const { guest } = await admit({ lobbyChanged });
    expect(guest.lobby!.stage).toBe(HostStage.Idle);
    lobbyChanged.mockClear();
    host.setStage(HostStage.Loading, 'end_m01aa');
    host.setStage(HostStage.Loading, 'end_m01aa');
    await settle();
    expect(guest.lobby).toMatchObject({ stage: HostStage.Loading, area: 'end_m01aa' });
    expect(guest.hostName).toBe('Bastila');
    expect(lobbyChanged).toHaveBeenCalledTimes(1);
  });

  it('knows a guest who left from one who lost the connection', async () => {
    const guestLeft = jest.fn();
    const { admit } = setup({ guestLeft });
    const { guest } = await admit();
    guest.close();
    await settle();
    expect(guestLeft).toHaveBeenLastCalledWith(expect.anything(), LEFT_GAME);
    const { guestEnd } = await admit();
    guestEnd.close('gone');
    await settle();
    expect(guestLeft).toHaveBeenCalledTimes(2);
    expect(guestLeft.mock.calls[1][1]).not.toBe(LEFT_GAME);
  });
});
