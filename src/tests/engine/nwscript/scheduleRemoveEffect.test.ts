/**
 * RemoveEffect takes the effect off the script's list at once but removes it
 * a moment later, so a loop that strips effects doesn't skip every other one.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import '@engine/module';
import { GameState } from '@engine/runtime/GameState';
import { NWScriptDefK1 } from '@engine/nwscript/NWScriptDefK1';
import { NWScriptDefK2 } from '@engine/nwscript/NWScriptDefK2';
import { EventRemoveEffect } from '@engine/events/EventRemoveEffect';
import { GameEffect } from '@engine/effects/GameEffect';
import { EffectLink } from '@engine/effects/EffectLink';
import { GameObjectEffectService } from '@engine/module/game-object/GameObjectEffectService';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { GameEffectDurationType } from '@core/enums/effects/GameEffectDurationType';

const G = GameState as any;
const actions = (NWScriptDefK1 as any).Actions;
const prev = { module: G.module, GameEventFactory: G.GameEventFactory };
let events: any[];

function makeTarget(type = GameObjectType.Creature): any {
  const target: any = { id: 9, objectType: GameObjectType.GameObject | type, effects: [] };
  let nextId = 1;
  const service = new GameObjectEffectService(target, { getModule: () => ({}), nextEffectId: () => nextId++ } as any);
  target.addEffect = (e: GameEffect, t: number, d: number) => service.addEffect(e, t, d);
  target.removeEffect = (e: GameEffect) => service.removeEffect(e);
  target.removeEffectsById = (id: number) => service.removeEffectsById(id);
  return target;
}

function addPermanent(target: any): GameEffect {
  const effect = new GameEffect();
  effect.setDurationType(GameEffectDurationType.PERMANENT);
  target.addEffect(effect);
  return effect;
}

const runEvents = () => events.splice(0).forEach((event) => event.execute());

beforeEach(() => {
  events = [];
  G.GameEventFactory = { EventRemoveEffect };
  G.module = {
    timeManager: { getFutureTimeFromSeconds: () => ({ pauseDay: 1, pauseTime: 2 }) },
    addEvent: (event: any) => events.push(event),
  };
});
afterEach(() => { Object.assign(G, prev); });

describe('RemoveEffect', () => {
  it('is the same command in both games', () => {
    expect((NWScriptDefK2 as any).Actions[87].action).toBe(actions[87].action);
  });

  it.each([GameObjectType.Creature, GameObjectType.Placeable])('strips every effect in a GetFirstEffect / GetNextEffect loop (type %i)', (type) => {
    const target = makeTarget(type);
    for(let i = 0; i < 4; i++) addPermanent(target);
    const script = { creatureEffectIndex: new Map() };
    let seen = 0;
    let effect = actions[85].action.call(script, [target]);
    while(effect){
      seen++;
      actions[87].action.call(script, [target, effect]);
      effect = actions[86].action.call(script, [target]);
    }
    expect(seen).toBe(4);
    expect(target.effects).toHaveLength(4);
    expect(actions[85].action.call(script, [target])).toBeUndefined();
    runEvents();
    expect(target.effects).toHaveLength(0);
  });

  it('takes linked effects together, and leaves the others', () => {
    const target = makeTarget();
    const link = new EffectLink(new GameEffect(), new GameEffect());
    target.addEffect(link, GameEffectDurationType.PERMANENT);
    const other = addPermanent(target);
    actions[87].action.call({}, [target, target.effects[0]]);
    expect(target.effects.map((e: GameEffect) => e.isExposed)).toEqual([false, false, true]);
    runEvents();
    expect(target.effects).toEqual([other]);
  });

  it('finds the copies made of a link the script still holds', () => {
    const target = makeTarget();
    const link = new EffectLink(new GameEffect(), new GameEffect());
    target.addEffect(link.copy(), GameEffectDurationType.PERMANENT);
    actions[87].action.call({}, [target, link]);
    expect(events).toHaveLength(1);
    runEvents();
    expect(target.effects).toHaveLength(0);
  });
});
