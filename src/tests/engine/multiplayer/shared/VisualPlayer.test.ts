import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import type { GameEffect } from '@engine/effects/GameEffect';
import { FIRST_HERO_NUMBER } from '@engine/multiplayer/hero/storyParty';
import { Floats, HeardAs, setMultiplayerRole } from '@engine/multiplayer/multiplayerRole';
import { VisualPlayer } from '@engine/multiplayer/shared/VisualPlayer';
import { TextSprite3D } from '@engine/render/TextSprite3D';
import { GameState } from '@engine/runtime/GameState';

const HOST_LOOKS = 165;
const OWN_LOOKS = 665;
const UNIFORM = 30;

class FakeEffect {
  ints = [0, 0, 0];
  id = 0;
  type = GameEffectType.EffectDisguise;
  setInt(i: number, value: number){ this.ints[i] = value; }
  getInt(i: number){ return this.ints[i]; }
  setId(id: number){ this.id = id; }
  setCreator(){}
  setObject(){}
  setDurationType(){}
  isOneShot(){ return false; }
}

const body = (id: number) => ({
  id, npcId: -1, appearance: 0, loads: 0, movementRate: 1, effects: [] as GameEffect[],
  setAppearance(row: number){ this.appearance = row; },
  async loadModel(){ this.loads++; },
  addEffect(effect: GameEffect){ this.effects.push(effect); },
  removeEffect(effect: GameEffect){ this.effects.splice(this.effects.indexOf(effect), 1); },
});

let hero: any;
let player: any;
let standIn: any;

beforeEach(() => {
  hero = Object.assign(body(1), { npcId: FIRST_HERO_NUMBER, appearance: OWN_LOOKS });
  player = body(2);
  standIn = body(3);
  const G = GameState as any;
  G.GameObjectManager = { GetClientObjectById: (id: number) => [hero, player, standIn].find((o) => o.id === id) };
  G.GameEffectFactory = { EffectVisualEffect: class extends FakeEffect {}, EffectBeam: class extends FakeEffect {}, EffectDisguise: FakeEffect };
  G.PartyManager = {
    party: [hero, player], Player: player,
    ActualPlayerTemplate: { getFieldByLabel: () => ({ getValue: () => HOST_LOOKS }) },
  };
  setMultiplayerRole('guest');
});

afterEach(() => setMultiplayerRole('single'));

const wear = (object: number, row: number) => new VisualPlayer().looks({
  object, speed: 1, lasting: [{ id: 9, type: GameEffectType.EffectDisguise, row, node: 0, missed: false, hook: '', caster: 0 }],
});
const worn = (creature: any) => creature.effects.map((e: GameEffect) => e.getInt(0));

describe('a disguise a guest is shown', () => {
  it('makes a stand-in for the player look like the guest\'s own hero', () => {
    wear(3, HOST_LOOKS);
    expect(worn(standIn)).toEqual([OWN_LOOKS]);
  });

  it('stays on when it is sent again', () => {
    wear(3, HOST_LOOKS);
    const [first] = standIn.effects;
    wear(3, HOST_LOOKS);
    expect(standIn.effects).toEqual([first]);
    expect(standIn.effects[0]).toBe(first);
  });

  it('replaces the host\'s looks that came with the area', () => {
    const old = new FakeEffect();
    old.setInt(0, HOST_LOOKS);
    old.setId(9);
    standIn.effects.push(old);
    wear(3, HOST_LOOKS);
    expect(worn(standIn)).toEqual([OWN_LOOKS]);
  });

  it('is changed on a stand-in that was dressed before the guest came in', () => {
    const [old, other] = [new FakeEffect(), new FakeEffect()];
    old.setInt(0, HOST_LOOKS);
    old.setId(9);
    other.type = GameEffectType.EffectVisualEffect;
    other.setInt(0, HOST_LOOKS);
    standIn.effects.push(old, other);
    const visuals = new VisualPlayer();
    visuals.dressStandIns([standIn]);
    expect(worn(standIn)).toEqual([OWN_LOOKS, HOST_LOOKS]);
    expect([standIn.appearance, standIn.loads]).toEqual([OWN_LOOKS, 1]);
    wear(3, HOST_LOOKS);
    expect(standIn.effects[0]).toBe(old);
  });

  it('uses the hero\'s own looks while the hero is disguised too', () => {
    Object.assign(hero, { pm_IsDisguised: true, pm_Appearance: OWN_LOOKS, appearance: UNIFORM });
    wear(3, HOST_LOOKS);
    expect(worn(standIn)).toEqual([OWN_LOOKS]);
  });

  it('is left alone on the party and for any other disguise', () => {
    wear(2, HOST_LOOKS);
    wear(3, UNIFORM);
    expect([worn(player), worn(standIn)]).toEqual([[HOST_LOOKS], [UNIFORM]]);
  });
});

describe('a sound a guest is told of', () => {
  it('is played the way the host played it', () => {
    const played: string[] = [];
    player.sayVoiceLine = (resref: string) => played.push(`voice ${resref}`);
    player.audioEmitter = {
      setPriorityGroupId(){},
      playSound: (resref: string) => played.push(`script ${resref}`),
      playSoundFireAndForget: (resref: string) => played.push(`blow ${resref}`),
    };
    const visuals = new VisualPlayer();
    visuals.sound({ object: 2, heardAs: HeardAs.Voice, resref: 'a' });
    visuals.sound({ object: 2, heardAs: HeardAs.Blow, resref: 'b' });
    visuals.sound({ object: 2, heardAs: HeardAs.Script, resref: 'c' });
    visuals.sound({ object: 99, heardAs: HeardAs.Script, resref: 'd' });
    expect(played).toEqual(['voice a', 'blow b', 'script c']);
  });
});

describe('what floats over a fight', () => {
  it('is for the character this guest plays, not for the host\'s', () => {
    const shown: string[] = [];
    const show = jest.spyOn(TextSprite3D, 'CreateOnObject').mockImplementation(((_o: unknown, words: string) => { shown.push(words); }) as any);
    const G = GameState as any;
    G.FeedbackMessageManager = { GetFeedbackTypeEnabled: () => true };
    G.TLKManager = { GetStringById: () => ({ Value: 'Miss' }) };
    G.PartyManager.getCurrentPlayer = () => hero;
    const visuals = new VisualPlayer();
    visuals.float({ target: 3, what: Floats.Done, source: 1, amount: 11 });
    visuals.float({ target: 3, what: Floats.Done, source: 2, amount: 12 });
    visuals.float({ target: 1, what: Floats.Taken, source: 3, amount: 13 });
    visuals.float({ target: 2, what: Floats.Taken, source: 3, amount: 14 });
    visuals.float({ target: 2, what: Floats.Healed, source: 0, amount: 15 });
    visuals.float({ target: 3, what: Floats.Word, source: 1, amount: 100 });
    visuals.float({ target: 3, what: Floats.Word, source: 2, amount: 100 });
    show.mockRestore();
    expect(shown).toEqual(['11', '13', '15', 'Miss']);
  });
});
