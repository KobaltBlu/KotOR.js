import { isTrapModelShown } from "@engine/render/gpu/trapModelVisibility";

describe('isTrapModelShown', () => {
  const model = {};
  const pc: any = { id: 1, factionId: 0 };
  const enemy: any = { id: 2 };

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

  it('shows a mine that is flagged, on the leader\'s own side or of friends', () => {
    expect(isTrapModelShown({ trapModel: model, trapFlagged: true }, [pc])).toBe(true);
    expect(isTrapModelShown({ trapModel: model, factionId: 0 }, [pc])).toBe(true);
    expect(isTrapModelShown({ trapModel: model, factionId: 2, getReputation: () => 90 }, [pc])).toBe(true);
    expect(isTrapModelShown({ trapModel: model, factionId: 1, getReputation: () => 89 }, [pc])).toBe(false);
  });

  it('draws nothing before the model has loaded', () => {
    expect(isTrapModelShown({ trapDetected: true }, [pc])).toBe(false);
  });
});
