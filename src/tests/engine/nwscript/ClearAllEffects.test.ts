/**
 * @jest-environment node
 *
 * ClearAllEffects strips every effect on the caller except equipped and
 * innate ones (and the internal set-state effect). The Taris Sith base
 * assault droid relies on it: its shield, resistances and skill bonuses are
 * permanent effects, and the "disable shield" computer option drops them by
 * running ClearAllEffects on the droid. A creature's racial type is innate,
 * so it survives the clear.
 */
import { describe, expect, it, jest } from '@jest/globals';
import * as fs from 'fs';
import { srcPath } from '@/tests/helpers/paths';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    GameObjectManager: { RemoveObject: jest.fn() },
    module: undefined as any,
  },
}));
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));

import { GameObject } from '@engine/module/game-object/GameObject';
import { GameEffect } from '@engine/effects/GameEffect';
import { GameEffectDurationType } from '@core/enums/effects/GameEffectDurationType';

const src = fs.readFileSync(srcPath('engine', 'nwscript', 'NWScriptDefK1.ts'), 'utf8');

function clearAllEffectsAction(): (this: any, args: any[]) => void {
  const match = src.match(/name: "ClearAllEffects",[\s\S]*?action: function\([^)]*\)\{([\s\S]*?)\r?\n    \}\r?\n  \},/);
  if(!match) throw new Error('ClearAllEffects not found');
  const body = new Function('isGameObject', 'args', match[1]);
  return function(this: any, args: any[]){ return body.call(this, (o: any) => o instanceof GameObject, args); };
}

function effect(type: number, duration: number): GameEffect {
  const e = new GameEffect();
  e.type = type;
  e.setDurationType(duration);
  return e;
}

describe('ClearAllEffects', () => {
  it('removes permanent effects but keeps equipped and innate ones', () => {
    const droid = new GameObject();
    const shield = effect(0x5A, GameEffectDurationType.PERMANENT);
    const resistance = effect(0x02, GameEffectDurationType.PERMANENT);
    const buff = effect(0x1E, GameEffectDurationType.TEMPORARY);
    const equipped = effect(0x0B, GameEffectDurationType.EQUIPPED);
    const racial = effect(0x47, GameEffectDurationType.INNATE);
    for(const e of [shield, resistance, buff, equipped, racial]) droid.effects.push(e);

    clearAllEffectsAction().call({ caller: droid }, []);

    expect(droid.effects).toEqual([equipped, racial]);
  });

  it('a sub type is not a duration: setSubType ignores the innate duration value', () => {
    const e = new GameEffect();
    e.setSubType(GameEffectDurationType.INNATE);
    expect(e.getDurationType()).toBe(GameEffectDurationType.INSTANT);
    e.setDurationType(GameEffectDurationType.INNATE);
    expect(e.getDurationType()).toBe(GameEffectDurationType.INNATE);
  });

  it('Creature gives its racial type effect the innate duration', () => {
    const creature = fs.readFileSync(srcPath('engine', 'module', 'creature', 'Creature.ts'), 'utf8');
    expect(creature).toMatch(/eRacialType\.setDurationType\(GameEffectDurationType\.INNATE\)/);
  });
});
