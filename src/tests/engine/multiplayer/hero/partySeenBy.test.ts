import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { ScriptHook } from '@core/enums/module/ScriptHook';
import { setFollowers } from '@engine/multiplayer/hero/followers';
import { FIRST_HERO_NUMBER, partySeenBy } from '@engine/multiplayer/hero/storyParty';
import { setMultiplayerRole, setRemoteCreatures } from '@engine/multiplayer/multiplayerRole';
import { GameState } from '@engine/runtime/GameState';

const host = { id: 1 };
const carth = { id: 2 };
const trask = { id: 3 };
const locked = (lastUsedBy: unknown, scriptKey: string = ScriptHook.DoorOnFailToOpen) => ({ scriptKey, caller: { lastUsedBy } });

beforeEach(() => {
  (GameState as any).PartyManager = { party: [host, carth, trask] };
  setMultiplayerRole('host');
  setRemoteCreatures([trask.id]);
});
afterEach(() => {
  setMultiplayerRole('single');
  setFollowers(new Map());
});

describe('partySeenBy', () => {
  it('has a guest lead for the door their character uses', () => {
    expect(partySeenBy(locked(trask))).toEqual([trask, host, carth]);
    expect(GameState.PartyManager.party).toEqual([host, carth, trask]);
  });

  it('keeps the real leader when the host or a companion nobody plays uses it', () => {
    expect(partySeenBy(locked(host))).toEqual([host, carth, trask]);
    expect(partySeenBy(locked(carth))).toEqual([host, carth, trask]);
  });

  it('keeps the real leader for scripts nobody set off by using something', () => {
    expect(partySeenBy(locked(trask, ScriptHook.DoorOnHeartbeat))).toEqual([host, carth, trask]);
    expect(partySeenBy({})).toEqual([host, carth, trask]);
  });

  it('changes nothing in single player', () => {
    setMultiplayerRole('single');
    expect(partySeenBy(locked(trask))).toEqual([host, carth, trask]);
  });

  describe('for how a guest\'s characters behave', () => {
    const hero = { id: 4, npcId: FIRST_HERO_NUMBER };
    const event = (caller: unknown, scriptKey: string = ScriptHook.CreatureOnNotice) => ({ scriptKey, caller });
    beforeEach(() => {
      (GameState as any).PartyManager = { party: [host, carth, trask, hero] };
      setFollowers(new Map([[hero.id, trask as any]]));
    });

    it('has the one their guest plays lead the one left behind', () => {
      expect(partySeenBy(event(hero))).toEqual([trask, host, carth]);
      setRemoteCreatures([hero.id]);
      setFollowers(new Map([[trask.id, hero as any]]));
      expect(partySeenBy(event(trask))).toEqual([hero, host, carth, trask]);
    });

    it('has the one a guest plays lead themselves, so that calls for help don\'t take them over', () => {
      expect(partySeenBy(event(trask, ScriptHook.CreatureOnDialog))[0]).toBe(trask);
    });

    it('leaves the host\'s companions and story scripts with the real leader', () => {
      expect(partySeenBy(event(carth))[0]).toBe(host);
      expect(partySeenBy(event(hero, ''))[0]).toBe(host);
    });
  });
});
