import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { ModuleTriggerType } from '@core/enums/module/ModuleTriggerType';
import { ScriptHook } from '@core/enums/module/ScriptHook';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { FIRST_HERO_NUMBER, isHeroArriving, inTalk, isOutOfShot, namedInTalk, ownHero, storyParty, walkerSeenBy } from '@engine/multiplayer/hero/storyParty';
import { setMultiplayerRole } from '@engine/multiplayer/multiplayerRole';
import { GameState } from '@engine/runtime/GameState';

const player: any = { id: 1, npcId: -1, isPM: true };
const trask: any = { id: 2, npcId: 0, isPM: true };
const mine: any = { id: 3, npcId: FIRST_HERO_NUMBER, isPM: true };
const other: any = { id: 4, npcId: FIRST_HERO_NUMBER + 1, isPM: true };
const sith: any = { id: 5 };

const lead = (...party: any[]) => { (GameState as any).PartyManager = { party, Player: player }; };

beforeEach(() => {
  lead(player, mine, other, trask);
  (GameState as any).CutsceneManager = {};
  GameState.Mode = EngineMode.DIALOG;
  setMultiplayerRole('host');
});
afterEach(() => {
  setMultiplayerRole('single');
  GameState.Mode = EngineMode.INGAME;
});

describe('guests\' heroes', () => {
  it('are not in the party the story counts', () => {
    expect(storyParty()).toEqual([player, trask]);
  });

  it('count as the leader where they walk in, but set off traps themselves', () => {
    expect(walkerSeenBy({ caller: { type: ModuleTriggerType.GENERIC } }, mine)).toBe(player);
    expect(walkerSeenBy({ caller: { type: ModuleTriggerType.TRAP } }, mine)).toBe(mine);
    expect(walkerSeenBy({ caller: {} }, trask)).toBe(trask);
    expect(walkerSeenBy({ caller: {} }, sith)).toBe(sith);
  });

  it('count as players in their own arrival script, so they bring no random loot', () => {
    const arriving = (scriptKey: string, caller: any, asked = caller) => isHeroArriving({ scriptKey, caller }, asked);
    expect(arriving(ScriptHook.CreatureOnSpawn, mine)).toBe(true);
    expect(arriving(ScriptHook.CreatureOnHeartbeat, mine)).toBe(false);
    expect(arriving(ScriptHook.CreatureOnSpawn, sith)).toBe(false);
    expect(arriving(ScriptHook.CreatureOnSpawn, sith, mine)).toBe(false);
  });

  it('are left out of the host\'s view of a conversation', () => {
    expect([player, trask, mine, other, sith].map(isOutOfShot)).toEqual([false, false, true, true, false]);
    expect(inTalk(player)).toBe(player);
  });

  it('take the player\'s part on their own guest\'s machine', () => {
    setMultiplayerRole('guest');
    lead(mine, player, other, trask);
    expect(ownHero()).toBe(mine);
    expect(inTalk(player)).toBe(mine);
    expect(inTalk(trask)).toBe(trask);
    expect([player, trask, mine, other].map(isOutOfShot)).toEqual([true, false, false, true]);
  });

  it('are seen in their own private conversation, by everyone', () => {
    (GameState as any).CutsceneManager = { privateOwner: mine };
    const seen = () => [player, trask, mine, other, sith].map((one) => !isOutOfShot(one));
    expect(seen()).toEqual([false, true, true, false, true]);
    expect(namedInTalk()).toBe(mine);
    setMultiplayerRole('guest');
    lead(other, player, mine, trask);
    expect(seen()).toEqual([false, true, true, false, true]);
    (GameState as any).CutsceneManager = { privateOwner: player };
    expect(seen()).toEqual([true, true, false, false, true]);
    expect(namedInTalk()).toBe(player);
  });

  it('leave the player in view for a guest who plays a companion', () => {
    setMultiplayerRole('guest');
    lead(trask, player, mine);
    expect(inTalk(player)).toBe(player);
    expect([player, trask, mine].map(isOutOfShot)).toEqual([false, false, true]);
  });

  it('are all seen outside of conversations', () => {
    GameState.Mode = EngineMode.INGAME;
    expect([player, mine, other].some(isOutOfShot)).toBe(false);
  });
});
