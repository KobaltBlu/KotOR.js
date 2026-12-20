import { isTrapModelShown } from "@engine/render/gpu/trap-model-visibility";

describe('isTrapModelShown', () => {
  const model = {};
  const pc = { id: 1 };
  const enemy = { id: 2 };

  it('keeps a hidden mine invisible', () => {
    expect(isTrapModelShown({ trapModel: model, trapDetected: false }, [pc])).toBe(false);
  });

  it('shows a mine once it has been detected', () => {
    expect(isTrapModelShown({ trapModel: model, trapDetected: true }, [pc])).toBe(true);
  });

  it('shows a mine the party set, even undetected', () => {
    expect(isTrapModelShown({ trapModel: model, trapDetected: false, trapCreator: pc }, [pc])).toBe(true);
  });

  it('hides an undetected mine an enemy set', () => {
    expect(isTrapModelShown({ trapModel: model, trapDetected: false, trapCreator: enemy }, [pc])).toBe(false);
  });

  it('draws nothing before the model has loaded', () => {
    expect(isTrapModelShown({ trapDetected: true }, [pc])).toBe(false);
  });
});
