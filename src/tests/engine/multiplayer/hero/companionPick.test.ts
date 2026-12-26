/**
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { checkPick, hasOpenPlace, isHostsCompanion, isPartyTaken, mostCompanions, NO_COMPANION, ownCompanion, setHostsCompanions } from '@engine/multiplayer/hero/companionPick';
import { FIRST_HERO_NUMBER } from '@engine/multiplayer/hero/storyParty';
import { setMultiplayerRole } from '@engine/multiplayer/multiplayerRole';
import { GameState } from '@engine/runtime/GameState';

const BASTILA = 0;
const CARTH = 2;
const MISSION = 5;
const JUHANI = 4;

const host = { id: 1, npcId: -1 };
const hero = { id: 2, npcId: FIRST_HERO_NUMBER };
const carth = { id: 3, npcId: CARTH };
const bastila = { id: 4, npcId: BASTILA };

const before = { party: GameState.PartyManager, module: GameState.module, cutscene: GameState.CutsceneManager };
let party: any;

beforeEach(() => {
  const selectable = new Set([BASTILA, CARTH, MISSION]);
  party = {
    party: [host, hero],
    MaxNPCCount: 2,
    MaxPartyCount: 9,
    SwitchedPlayerNPC: -1,
    IsAvailable: (id: number) => selectable.has(id) || id === JUHANI,
    IsSelectable: (id: number) => selectable.has(id),
    IsNPCInParty: (id: number) => party.party.some((c: any) => c.npcId === id),
  };
  (GameState as any).PartyManager = party;
  (GameState as any).module = { area: { unescapable: false } };
  (GameState as any).CutsceneManager = { active: false };
});

afterEach(() => {
  setHostsCompanions(undefined);
  setMultiplayerRole('single');
  (GameState as any).PartyManager = before.party;
  (GameState as any).module = before.module;
  (GameState as any).CutsceneManager = before.cutscene;
});

describe('a guest on the party screen', () => {
  const asGuest = (characters: number[]) => setMultiplayerRole('guest', { characters: () => characters } as any);

  it('may pick one companion beside the one the host has', () => {
    party.party = [hero, host, carth];
    asGuest([hero.id]);
    expect(ownCompanion()).toBeUndefined();
    expect(isHostsCompanion(CARTH)).toBe(true);
    expect(mostCompanions()).toBe(2);
    expect(isPartyTaken()).toBe(false);
  });

  it('may pick only one when the host has none', () => {
    party.party = [hero, host];
    asGuest([hero.id]);
    expect(mostCompanions()).toBe(1);
  });

  it('may change their own companion but not the host\'s', () => {
    party.party = [carth, host, hero, bastila];
    asGuest([hero.id, carth.id]);
    expect(ownCompanion()).toBe(CARTH);
    expect(isHostsCompanion(CARTH)).toBe(false);
    expect(isHostsCompanion(BASTILA)).toBe(true);
    expect(isPartyTaken()).toBe(false);
  });

  it('goes by what the host said when the story waits for a choice', () => {
    party.party = [hero, host];
    asGuest([hero.id]);
    setHostsCompanions([CARTH]);
    expect(isHostsCompanion(CARTH)).toBe(true);
    expect(mostCompanions()).toBe(2);
    expect(isPartyTaken()).toBe(false);
    setHostsCompanions([CARTH, BASTILA]);
    expect(isPartyTaken()).toBe(true);
  });

  it('has nobody to pick when the host filled both places', () => {
    party.party = [hero, host, carth, bastila];
    asGuest([hero.id]);
    expect(isPartyTaken()).toBe(true);
  });
});

describe('outside multiplayer', () => {
  it('leaves the party screen as it was', () => {
    party.party = [host, carth];
    expect(mostCompanions()).toBe(2);
    expect(isHostsCompanion(CARTH)).toBe(false);
  });
});

describe('the host, asked for a companion', () => {
  beforeEach(() => setMultiplayerRole('host'));

  it('allows a free companion into an open place', () => {
    party.party.push(carth);
    expect(() => checkPick(MISSION, undefined)).not.toThrow();
  });

  it('allows a swap when the party is full', () => {
    party.party.push(carth, bastila);
    expect(() => checkPick(MISSION, CARTH)).not.toThrow();
    expect(() => checkPick(NO_COMPANION, CARTH)).not.toThrow();
  });

  it('refuses a third companion, one in the party, and ones who can\'t come', () => {
    party.party.push(carth);
    expect(() => checkPick(CARTH, undefined)).toThrow('with the host');
    expect(() => checkPick(JUHANI, undefined)).toThrow('can\'t come');
    expect(() => checkPick(7, undefined)).toThrow('can\'t come');
    party.party.push(bastila);
    expect(() => checkPick(MISSION, undefined)).toThrow('every place');
  });

  it('refuses where the party can\'t change, and during conversations', () => {
    (GameState as any).module.area.unescapable = true;
    expect(() => checkPick(MISSION, undefined)).toThrow('can\'t change here');
    (GameState as any).module.area.unescapable = false;
    (GameState as any).CutsceneManager.active = true;
    expect(() => checkPick(MISSION, undefined)).toThrow('conversation');
  });

  it('allows a choice anywhere when the story asks for a party', () => {
    (GameState as any).module.area.unescapable = true;
    expect(hasOpenPlace()).toBe(false);
    expect(hasOpenPlace(true)).toBe(true);
    expect(() => checkPick(MISSION, undefined, true)).not.toThrow();
  });

  it('offers a place only when there is one and someone to fill it', () => {
    party.party.push(carth);
    expect(hasOpenPlace()).toBe(true);
    party.IsSelectable = (id: number) => id === CARTH;
    expect(hasOpenPlace()).toBe(false);
    party.IsSelectable = () => true;
    party.party.push(bastila);
    expect(hasOpenPlace()).toBe(false);
  });
});
