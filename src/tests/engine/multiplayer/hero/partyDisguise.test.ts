import { beforeEach, describe, expect, it } from '@jest/globals';
import { GameEffectDurationType } from '@core/enums/effects/GameEffectDurationType';
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { suitUp } from '@engine/multiplayer/hero/partyDisguise';
import { GameState } from '@engine/runtime/GameState';

class FakeDisguise {
  type = GameEffectType.EffectDisguise;
  look = 0;
  duration = GameEffectDurationType.INSTANT;
  getInt(){ return this.look; }
  setInt(_index: number, look: number){ this.look = look; }
  getDurationType(){ return this.duration; }
  setDurationType(duration: GameEffectDurationType){ this.duration = duration; }
}

const SPACE_SUIT = 181;
const someone = (): any => ({
  effects: [] as any[],
  addEffect(effect: any){ this.effects.push(effect); },
  removeEffect(effect: any){ this.effects.splice(this.effects.indexOf(effect), 1); },
});
const suit = (id: number, duration = GameEffectDurationType.PERMANENT) => {
  const effect = new FakeDisguise();
  effect.setInt(0, id);
  effect.setDurationType(duration);
  return effect;
};
const looks = (creature: any) => creature.effects.map((effect: any) => effect.getInt(0));
let player: any;
let hero: any;

beforeEach(() => {
  player = someone();
  hero = someone();
  (GameState as any).PartyManager = { Player: player };
  (GameState as any).GameEffectFactory = { EffectDisguise: FakeDisguise };
});

describe('a suit a script puts on the player', () => {
  it('goes on the hero once, and comes off with the player\'s', () => {
    player.addEffect(suit(SPACE_SUIT));
    suitUp(hero);
    suitUp(hero);
    expect(looks(hero)).toEqual([SPACE_SUIT]);
    player.effects.length = 0;
    suitUp(hero);
    expect(looks(hero)).toEqual([]);
  });

  it('is changed when the player\'s is', () => {
    player.addEffect(suit(SPACE_SUIT));
    suitUp(hero);
    player.effects = [suit(279)];
    suitUp(hero);
    expect(looks(hero)).toEqual([279]);
  });

  it('is not one that comes with what either wears', () => {
    player.addEffect(suit(11, GameEffectDurationType.EQUIPPED));
    hero.addEffect(suit(12, GameEffectDurationType.EQUIPPED));
    suitUp(hero);
    expect(looks(hero)).toEqual([12]);
  });
});
