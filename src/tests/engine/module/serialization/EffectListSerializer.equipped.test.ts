/**
 * A saved EffectList does not restore effects from equipped items: the worn
 * item puts them back on load, tied to itself. Other effects load as saved.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { EffectListSerializer } from '@engine/module/serialization/EffectListSerializer';
import { GameEffectDurationType } from '@core/enums/effects/GameEffectDurationType';

function fakeEffect(durationType: number): any {
  return { durationType, getDurationType: () => durationType };
}

describe('EffectListSerializer.deserialize', () => {
  it('drops equipped effects and keeps the rest', () => {
    const structs = [
      fakeEffect(GameEffectDurationType.PERMANENT),
      fakeEffect(GameEffectDurationType.EQUIPPED),
      fakeEffect(GameEffectDurationType.TEMPORARY),
    ];
    const root: any = {
      hasField: (label: string) => label === 'EffectList',
      getFieldByLabel: () => ({ getChildStructs: () => structs }),
    };
    const target = { effects: [] as any[] };

    EffectListSerializer.deserialize(target, root, (struct: any) => struct);

    expect(target.effects.map((e) => e.durationType)).toEqual([
      GameEffectDurationType.PERMANENT,
      GameEffectDurationType.TEMPORARY,
    ]);
  });
});
