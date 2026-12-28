import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { Action } from '@engine/actions/Action';
import { ActionQueue } from '@engine/actions/ActionQueue';
import { EventTimedEvent } from '@engine/events/EventTimedEvent';
import { GlobalVariableManager as Globals } from '@engine/managers/GlobalVariableManager';
import { PartyManager } from '@engine/managers/PartyManager';
import { setMultiplayerRole } from '@engine/multiplayer/multiplayerRole';
import { openBag, stoodInFor } from '@engine/multiplayer/bags/guestBags';
import { FIRST_HERO_NUMBER } from '@engine/multiplayer/hero/storyParty';
import { askInTalk, privateSpeaker, rememberGlobals, setGlobalOwners, withPrivateSpeaker, withTalk } from '@engine/multiplayer/private-talks/privateTalk';
import type { OwnGlobals } from '@engine/multiplayer/private-talks/privateTalk';
import { isPrivateGlobal, isPrivateItem, setPrivateThings } from '@engine/multiplayer/private-talks/privateThings';
import { GameState } from '@engine/runtime/GameState';

const host: any = { id: 1, npcId: -1 };
const guest: any = { id: 7, npcId: FIRST_HERO_NUMBER };
let own: OwnGlobals;

beforeEach(() => {
  Globals.Globals.Number.clear();
  Globals.Globals.Boolean.clear();
  for(const name of ['PATH', 'PLOT']) Globals.Globals.Number.set(name.toLowerCase(), { name, value: 0 });
  Globals.Globals.Boolean.set('done', { name: 'DONE', value: true });
  setPrivateThings(['global PATH // the class they picked\nglobal DONE', 'item dan13_plotcrys']);
  own = new Map();
  setGlobalOwners(new Map([[guest.id, own]]));
});
afterEach(() => { setGlobalOwners(new Map()); setPrivateThings([]); setMultiplayerRole('single'); jest.restoreAllMocks(); });

const pathOf = (creature?: any) => withPrivateSpeaker(creature, () => Globals.GetGlobalNumber('path'));

describe('a mod\'s list of private things', () => {
  it('names globals and items in any case', () => {
    expect([isPrivateGlobal('path'), isPrivateGlobal('PLOT'), isPrivateItem('DAN13_PLOTCRYS')]).toEqual([true, false, true]);
  });

  it('leaves out lines that make no sense', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    setPrivateThings(['// a remark\n\nglobal\nconstructor x\nglobal A B\r\nglobal GOOD\r\n']);
    expect(warn).toHaveBeenCalledTimes(3);
    expect(isPrivateGlobal('good')).toBe(true);
  });
});

describe('globals in a private talk', () => {
  it('that a guest sets are theirs alone', () => {
    withPrivateSpeaker(guest, () => { Globals.SetGlobalNumber('PATH', 2); Globals.SetGlobalBoolean('DONE', false); });
    expect([pathOf(guest), pathOf(host), pathOf()]).toEqual([2, 0, 0]);
    expect(Globals.GetGlobalBoolean('DONE')).toBe(true);
    expect(withPrivateSpeaker(guest, () => Globals.GetGlobalBoolean('DONE'))).toBe(false);
  });

  it('that no mod lists are everyone\'s', () => {
    withPrivateSpeaker(guest, () => Globals.SetGlobalNumber('PLOT', 3));
    expect(Globals.GetGlobalNumber('PLOT')).toBe(3);
  });

  it('that the host sets are the game\'s, and leave a guest\'s own as they are', () => {
    withPrivateSpeaker(guest, () => Globals.SetGlobalNumber('PATH', 2));
    withPrivateSpeaker(host, () => Globals.SetGlobalNumber('PATH', 1));
    expect([pathOf(guest), pathOf()]).toEqual([2, 1]);
  });

  it('that the story sets anew are the same for everyone again', () => {
    withPrivateSpeaker(guest, () => Globals.SetGlobalNumber('PATH', 2));
    Globals.SetGlobalNumber('PATH', 3);
    expect(pathOf(guest)).toBe(3);
  });

  it('are as before when the talk was broken off', () => {
    withPrivateSpeaker(guest, () => Globals.SetGlobalNumber('PATH', 2));
    const undo = rememberGlobals(guest);
    withPrivateSpeaker(guest, () => { Globals.SetGlobalNumber('PATH', 3); Globals.SetGlobalBoolean('DONE', false); });
    undo();
    expect(pathOf(guest)).toBe(2);
    expect([...own.keys()]).toEqual(['path']);
  });

  it('are as before for the host too', () => {
    (GameState as any).GlobalVariableManager = Globals;
    withPrivateSpeaker(guest, () => Globals.SetGlobalNumber('PATH', 2));
    const undo = rememberGlobals(host);
    withPrivateSpeaker(host, () => { Globals.SetGlobalNumber('PATH', 3); Globals.SetGlobalNumber('PLOT', 5); Globals.SetGlobalBoolean('DONE', false); });
    undo();
    expect([pathOf(), pathOf(guest), Globals.GetGlobalNumber('PLOT'), Globals.GetGlobalBoolean('DONE')]).toEqual([0, 2, 5, true]);
  });
});

describe('a private talk\'s scripts', () => {
  it('stop being for that player when one of them fails', () => {
    expect(() => withPrivateSpeaker(guest, () => { throw new Error('broken'); })).toThrow('broken');
    expect(privateSpeaker()).toBeUndefined();
  });

  it('see that player first, then the others', () => {
    (GameState as any).PartyManager = PartyManager;
    PartyManager.party = [host, guest] as any;
    PartyManager.Player = host;
    setMultiplayerRole('host');
    const list = () => PartyManager.getPCIteratorList().map((c) => c.id);
    expect(withPrivateSpeaker(guest, list)).toEqual([7, 1]);
    expect(list()).toEqual([1, 7]);
    PartyManager.party = [host] as any;
    expect(withPrivateSpeaker(guest, list)).toEqual([1]);
  });

  it('are still for that player when they finish later', () => {
    const seen: any[] = [];
    const [timer, action] = withPrivateSpeaker(guest, () => [new EventTimedEvent(), new Action()]);
    timer.script = { setCaller(){}, seekTo(){}, runScript: () => seen.push(privateSpeaker()) } as any;
    timer.getCaller = () => undefined as any;
    timer.execute();
    action.update = () => { seen.push(privateSpeaker()); return 1 as any; };
    const queue = new ActionQueue();
    queue.setOwner(host);
    queue.push(action);
    queue.process(0);
    expect(seen).toEqual([guest, guest]);
    expect(privateSpeaker()).toBeUndefined();
  });
});

describe('a shared talk that a guest started', () => {
  const payer = { items: [] as any[], credits: 20 };
  const calling = (action: number): any => ({ instructions: new Map([[0, { action }]]) });

  it('has the guest pay and be paid, also by what its scripts leave for later', () => {
    const seen = withTalk({ payer }, calling(444), () => [stoodInFor(), new EventTimedEvent().stoodInFor, new Action(1).stoodInFor]);
    expect(seen).toEqual([payer, payer, payer]);
    expect(askInTalk({ payer }, calling(418), () => stoodInFor() === payer)).toBe(true);
    expect(stoodInFor()).toBeUndefined();
  });

  it('means the host by the host in scripts that go through all players', () => {
    expect(withTalk({ payer }, calling(549), stoodInFor)).toBeUndefined();
  });

  it('gives new items to the host in scripts that go through all players, and to the guest in others', () => {
    (GameState as any).InventoryManager = { inventory: [] };
    (GameState as any).PartyManager = PartyManager;
    const talk = { bag: payer, payer };
    expect(withTalk(talk, calling(549), () => [openBag(), new EventTimedEvent().bag])).toEqual([undefined, undefined]);
    expect(withTalk(talk, calling(31), openBag)).toBe(payer);
  });

  it('keeps the bag of whoever a private talk is with, whatever its scripts call', () => {
    (GameState as any).InventoryManager = { inventory: [] };
    (GameState as any).PartyManager = PartyManager;
    expect(withTalk({ privateOwner: guest, bag: payer }, calling(549), openBag)).toBe(payer);
  });
});
