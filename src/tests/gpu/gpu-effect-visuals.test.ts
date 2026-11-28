import { collectEffectVisuals, effectAttachNode, type EffectVisual } from "@engine/render/gpu/GpuEffectVisuals";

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
});
