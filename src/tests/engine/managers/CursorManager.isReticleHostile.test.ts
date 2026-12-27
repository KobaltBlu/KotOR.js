/**
 * @jest-environment node
 *
 * Door reticle hostility: sticky-target dual-flag
 * (is_hostile + hasTrap), not Locked/Plot.
 */
import { describe, expect, test, jest, beforeEach } from '@jest/globals';

const getReputation = jest.fn<(a: unknown, b: unknown) => number>();

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    PartyManager: {
      getCurrentPlayer: jest.fn(),
    },
    FactionManager: {
      GetReputation: (...args: unknown[]) => getReputation(...(args as Parameters<typeof getReputation>)),
    },
  },
}));

jest.mock('@engine/combat/combatEngagement', () => ({
  getClientCombatMode: () => false,
}));

jest.mock('@engine/module/guards/isCreature', () => ({
  isCreature: () => false,
}));
jest.mock('@engine/module/guards/isPlaceable', () => ({
  isPlaceable: (o: { __placeable?: boolean } | undefined) => !!o?.__placeable,
}));
jest.mock('@engine/module/guards/isTrigger', () => ({
  isTrigger: (o: { __trigger?: boolean } | undefined) => !!o?.__trigger,
}));
jest.mock('@engine/module/guards/isDoor', () => ({
  isDoor: (o: { __door?: boolean } | undefined) => !!o?.__door,
}));

jest.mock('@engine/loaders', () => ({ TextureLoader: { enQueue: jest.fn() } }));
jest.mock('@engine/controls/Mouse', () => ({ Mouse: {} }));
jest.mock('@core/utility/ApplicationProfile', () => ({ ApplicationProfile: {} }));
import { CursorManager } from '@engine/managers/CursorManager';
import { GameState } from '@engine/runtime/GameState';

function makeViewer(factionId = 1) {
  return {
    id: 100,
    factionId,
    faction: { id: factionId },
  } as any;
}

function makeDoor(opts: {
  locked?: boolean;
  open?: boolean;
  trapFlag?: boolean;
  trapDetected?: boolean;
  detectedByViewer?: boolean;
  factionId?: number;
}) {
  const viewerId = 100;
  const door: any = {
    __door: true,
    locked: !!opts.locked,
    trapFlag: !!opts.trapFlag,
    trapDetected: !!opts.trapDetected,
    factionId: opts.factionId ?? 2,
    faction: { id: opts.factionId ?? 2 },
    isLocked: () => !!opts.locked,
    isOpen: () => !!opts.open,
    isTrapDetectedBy: (cre: { id?: number }) =>
      !!opts.detectedByViewer && cre?.id === viewerId,
  };
  return door;
}

describe('CursorManager.isReticleHostile mines', () => {
  const mine = (factionId: number, type = 2) => ({ __trigger: true, type, factionId, faction: { id: factionId } }) as any;

  test('a mine that is neither friendly nor of the viewer\'s side is hostile', () => {
    getReputation.mockReturnValue(50);
    expect(CursorManager.isReticleHostile(mine(5), makeViewer(1))).toBe(true);
    expect(CursorManager.isReticleHostile(mine(1), makeViewer(1))).toBe(false);
    getReputation.mockReturnValue(90);
    expect(CursorManager.isReticleHostile(mine(5), makeViewer(1))).toBe(false);
  });

  test('a trigger that is no mine never is', () => {
    getReputation.mockReturnValue(0);
    expect(CursorManager.isReticleHostile(mine(5, 1), makeViewer(1))).toBe(false);
  });
});

describe('CursorManager.isReticleHostile doors', () => {
  beforeEach(() => {
    getReputation.mockReset();
    (GameState.PartyManager.getCurrentPlayer as jest.Mock).mockReturnValue(makeViewer(1));
  });

  test('locked closed non-trap door is not hostile', () => {
    getReputation.mockReturnValue(50);
    const door = makeDoor({ locked: true, open: false, trapFlag: false });
    expect(CursorManager.isReticleHostile(door, makeViewer(1))).toBe(false);
  });

  test('trap + detected + rep < 90 + different faction is hostile', () => {
    getReputation.mockReturnValue(50);
    const door = makeDoor({
      trapFlag: true,
      trapDetected: true,
      factionId: 2,
    });
    expect(CursorManager.isReticleHostile(door, makeViewer(1))).toBe(true);
  });

  test('trap on DetectedBy list (not global latch) is hostile when factions differ', () => {
    getReputation.mockReturnValue(40);
    const door = makeDoor({
      trapFlag: true,
      trapDetected: false,
      detectedByViewer: true,
      factionId: 5,
    });
    expect(CursorManager.isReticleHostile(door, makeViewer(1))).toBe(true);
  });

  test('trap but not detected is not hostile', () => {
    getReputation.mockReturnValue(50);
    const door = makeDoor({
      trapFlag: true,
      trapDetected: false,
      detectedByViewer: false,
      factionId: 2,
    });
    expect(CursorManager.isReticleHostile(door, makeViewer(1))).toBe(false);
  });

  test('friendly reputation (>= 90) is not hostile', () => {
    getReputation.mockReturnValue(95);
    const door = makeDoor({
      trapFlag: true,
      trapDetected: true,
      factionId: 2,
    });
    expect(CursorManager.isReticleHostile(door, makeViewer(1))).toBe(false);
  });

  test('same faction is not hostile', () => {
    getReputation.mockReturnValue(50);
    const door = makeDoor({
      trapFlag: true,
      trapDetected: true,
      factionId: 1,
    });
    expect(CursorManager.isReticleHostile(door, makeViewer(1))).toBe(false);
  });
});

describe('CursorManager.isReticleHostile placeables', () => {
  const makePlaceable = (opts: Record<string, unknown> = {}) => {
    const { __door: _door, ...rest } = makeDoor({ locked: true, factionId: 2 });
    return { ...rest, __placeable: true, isUseable: () => true, ...opts } as any;
  };

  test('a locked container is friendly', () => {
    getReputation.mockReturnValue(50);
    expect(CursorManager.isReticleHostile(makePlaceable(), makeViewer(1))).toBe(false);
  });

  test('a trapped one is hostile once the trap is seen', () => {
    getReputation.mockReturnValue(50);
    const trapped = makePlaceable({ locked: false, trapFlag: true });
    expect(CursorManager.isReticleHostile(trapped, makeViewer(1))).toBe(false);
    trapped.trapDetected = true;
    expect(CursorManager.isReticleHostile(trapped, makeViewer(1))).toBe(true);
  });

  test('one with a hostile appearance follows its reputation', () => {
    const conductor = makePlaceable({ placeableAppearance: { hostile: true } });
    getReputation.mockReturnValue(0);
    expect(CursorManager.isReticleHostile(conductor, makeViewer(1))).toBe(true);
    getReputation.mockReturnValue(50);
    expect(CursorManager.isReticleHostile(conductor, makeViewer(1))).toBe(false);
  });
});
