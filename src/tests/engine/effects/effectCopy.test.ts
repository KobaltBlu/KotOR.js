/**
 * Effects are values in nwscript: one effect applied to several targets gives
 * each target its own copy (own countdown, own model), and a beam aimed with
 * BODY_NODE_HEAD leaves from the caster's headconjure node.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
import * as fs from 'fs';
import { srcPath } from '@/tests/helpers/paths';

jest.mock('@engine/runtime/GameState', () => ({ GameState: { GameObjectManager: { GetObjectById: (): undefined => undefined } } }));
jest.mock('@engine/loaders', () => ({ MDLLoader: { loader: { load: jest.fn() } } }));
jest.mock('@engine/render/gpu/GameModels', () => ({ GameModels: { create: jest.fn() } }));
jest.mock('@engine/render/gpu/GpuOdysseyModel', () => ({
  GpuOdysseyModel: class {
    nodes: string[];
    constructor(nodes: string[] = []) { this.nodes = nodes; }
    hasNode(name: string) { return this.nodes.includes(name); }
  },
}));

import { GameEffect } from '@engine/effects/GameEffect';
import { EffectLink } from '@engine/effects/EffectLink';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { EffectBeam } from '@engine/effects/EffectBeam';
import { GameEffectDurationType } from '@core/enums/effects/GameEffectDurationType';
import { GameObjectEffectService } from '@engine/module/game-object/GameObjectEffectService';
import { GpuOdysseyModel } from '@engine/render/gpu/GpuOdysseyModel';

function makeHost() {
  const host: any = { effects: [] as GameEffect[] };
  const service = new GameObjectEffectService(host, { getModule: (): undefined => undefined, nextEffectId: () => 1 } as any);
  host.addEffect = (e: GameEffect, t?: number, d?: number) => service.addEffect(e, t, d);
  host.removeEffect = (e: GameEffect) => service.removeEffect(e);
  return host;
}

describe('GameEffect.copy', () => {
  it('gives an unapplied copy with lists of its own', () => {
    const beam = new EffectBeam();
    beam.setNumIntegers(4);
    beam.intList[0] = 2061;
    beam.applied = true;
    beam.durationEnded = true;
    beam.id = 7;

    const copy = beam.copy();
    expect(copy).toBeInstanceOf(EffectBeam);
    expect(copy).not.toBe(beam);
    expect(copy.intList).toEqual(beam.intList);
    expect(copy.intList).not.toBe(beam.intList);
    expect(copy.applied).toBe(false);
    expect(copy.durationEnded).toBe(false);
    expect(copy.id).toBe(0);
    expect(copy.copiedFrom).toBe(beam);

    copy.intList[0] = 1;
    expect(beam.intList[0]).toBe(2061);
  });

  it('copies of copies still point at the script value', () => {
    const value = new GameEffect();
    expect(value.copy().copy().copiedFrom).toBe(value);
  });

  it('copies the effects inside a link', () => {
    const a = new GameEffect();
    const b = new GameEffect();
    const link = new EffectLink(a, b);
    const copy = link.copy();
    expect(copy.effect1).not.toBe(a);
    expect(copy.effect2).not.toBe(b);
    expect(copy.effect1.copiedFrom).toBe(a);
    expect(copy.effect2.copiedFrom).toBe(b);
  });

  it('keeps two targets\' countdowns apart', () => {
    const value = new GameEffect();
    value.setDurationType(GameEffectDurationType.TEMPORARY);
    const one = value.copy(); const two = value.copy();
    for (const e of [one, two]) { e.setDuration(1); e.setExpireTime(1); }
    one.update(0.4);
    expect(one.duration).toBeCloseTo(0.6);
    expect(two.duration).toBe(1);
  });
});

describe('RemoveEffect with the script\'s own value', () => {
  it('finds the copy the target holds', () => {
    const host = makeHost();
    const value = new GameEffect();
    const applied = value.copy();
    host.effects.push(applied);
    host.removeEffect(value);
    expect(host.effects).toHaveLength(0);
  });

  it('removing an applied copy twice leaves its sibling alone', () => {
    const host = makeHost();
    const value = new GameEffect();
    const first = value.copy(); const second = value.copy();
    host.effects.push(first, second);
    host.removeEffect(first);
    host.removeEffect(first);
    expect(host.effects).toEqual([second]);
  });
});

describe('ApplyEffectToObject / ApplyEffectAtLocation', () => {
  it('apply a copy, never the script value', () => {
    const src = fs.readFileSync(srcPath('engine', 'nwscript', 'NWScriptDefK1.ts'), 'utf8');
    const toObject = src.slice(src.indexOf('name: "ApplyEffectToObject"'), src.indexOf('name: "ApplyEffectToObject"') + 1200);
    const atLocation = src.slice(src.indexOf('name: "ApplyEffectAtLocation"'), src.indexOf('name: "ApplyEffectAtLocation"') + 900);
    expect(toObject).toMatch(/const effect = args\[1\]\.copy\(\)/);
    expect(toObject).toMatch(/args\[2\]\.addEffect\(effect,/);
    expect(atLocation).toMatch(/const effect = args\[1\]\.copy\(\)/);
    expect(atLocation).toMatch(/GameState\.module\.addEffect\(effect,/);
  });
});

describe('EffectBeam body nodes', () => {
  const resolve = (nodes: string[], bodyNode: number) =>
    (new EffectBeam() as any).bodyNode({ objectType: GameObjectType.Creature, model: new (GpuOdysseyModel as any)(nodes) }, bodyNode);

  it('BODY_NODE_HEAD leaves from headconjure, the raised hand of the casting loops', () => {
    expect(resolve(['headhook', 'headconjure', 'handconjure'], 2)).toBe('headconjure');
  });

  it('never leaves from headhook, down at the neck', () => {
    expect(resolve(['headhook'], 2)).toBe('headconjure');
  });

  it('BODY_NODE_HAND leaves from handconjure', () => {
    expect(resolve(['rhand', 'handconjure'], 0)).toBe('handconjure');
  });
});
