import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { ScriptHook } from '@core/enums/module/ScriptHook';
import { partySeenBy } from '@engine/multiplayer/hero/storyParty';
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
afterEach(() => setMultiplayerRole('single'));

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
});
