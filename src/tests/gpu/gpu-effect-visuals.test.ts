import { describe, expect, it } from '@jest/globals';
import { collectCastVisuals, collectEffectVisuals, collectWorldEffectVisuals, effectAttachNode, type EffectVisual, type WorldEffectVisual } from "@engine/render/gpu/GpuEffectVisuals";

describe('GpuEffectVisuals', () => {
  const mdl = {} as any;
  const casterModel = { name: 'caster' };
  const caster = { model: casterModel, effects: [] } as any;

  it('collects impact models on the object and beams on their caster', () => {
    const hand = { name: 'HandConjure' };
    const impact = { sourceModel: mdl, parent: { name: 'impact' } };
    const beam = { sourceModel: mdl, parent: hand };
    const target = { model: {}, effects: [
      { impact_model: impact, impact_root_model: undefined },
      { model: beam, getCaster: () => caster },
      { model: { sourceModel: mdl, parent: null }, getCaster: () => caster },
    ] } as any;
    const out: EffectVisual[] = [];
    collectEffectVisuals(target, out);
    expect(out).toEqual([
      { source: impact, host: target },
      { source: beam, host: caster, target },
    ]);
    expect(effectAttachNode(beam, casterModel)).toBe('handconjure');
  });

  it('hangs root-attached models on the root', () => {
    const source = { sourceModel: mdl, parent: casterModel };
    expect(effectAttachNode(source, casterModel)).toBe('');
    expect(effectAttachNode({ sourceModel: mdl, parent: null }, casterModel)).toBe('');
  });

  it('collects world models and models under placeholders', () => {
    const bolt = { sourceModel: mdl };
    const impact = { sourceModel: mdl };
    const holder = { children: [impact, { name: 'empty' }] };
    const out: WorldEffectVisual[] = [];
    collectWorldEffectVisuals({ children: [bolt, holder as any, { children: [] }] }, out);
    expect(out).toEqual([{ source: bolt, holder: null }, { source: impact, holder }]);
    collectWorldEffectVisuals(undefined, out);
    expect(out.length).toBe(2);
  });

  it('collects cast visuals hung on the caster', () => {
    const hand = { sourceModel: mdl, parent: { name: 'handconjure' } };
    const loading = { sourceModel: mdl, parent: null as null };
    const out: EffectVisual[] = [];
    collectCastVisuals([{ owner: caster, casthandmodel: hand, castgrndmodel: loading }, { casthandmodel: hand }], out);
    expect(out).toEqual([{ source: hand, host: caster }]);
  });
});
