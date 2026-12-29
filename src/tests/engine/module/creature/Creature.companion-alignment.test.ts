/**
 * TSL companions: how the player's alignment and influence sway theirs.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameState } from '@engine/runtime/GameState';
import { Creature } from '@engine/module/creature/Creature';

const globals = new Map<string, number>();
let influence: Map<number, number>;
let player: any;
let party: any[];

function make(o: any = {}): any {
  return Object.assign(Object.create(Creature.prototype), {
    tag: o.tag ?? '', getTag: () => o.tag ?? '', npcId: o.npcId ?? -1, isPM: true, playerCreated: !!o.playerCreated,
    goodEvil: o.align ?? 50, baseGoodEvil: o.align ?? 50, classes: o.classes ?? [],
    getCHA: () => o.cha ?? 10, getHasFeat: (id: number) => (o.feats ?? []).includes(id),
    refreshAppearanceAlignment: jest.fn(), updateAlignmentMastery: jest.fn(),
  });
}

describe('TSL companion alignment', () => {
  beforeEach(() => {
    globals.clear();
    influence = new Map([[0, 100], [6, 100]]);
    player = make({ playerCreated: true, align: 100 });
    party = [];
    Object.defineProperty(GameState, 'GameKey', { value: GameEngineType.TSL, writable: true, configurable: true });
    (GameState as any).UINotificationManager = { EnableUINotificationIconType: jest.fn() };
    (GameState as any).SWRuleSet = { GetInfluenceByTag: (tag: string) => tag === 'nobody' ? undefined : { baseInfluence: 50 } };
    (GameState as any).GlobalVariableManager = {
      GetGlobalNumber: (name: string) => globals.get(name) ?? 0,
      SetGlobalNumber: (name: string, value: number) => { globals.set(name, value); },
    };
    (GameState as any).PartyManager = {
      Player: player, SwitchedPlayerNPC: -1, InfluenceMap: influence,
      getInfluence: (id: number) => influence.get(id) ?? -1, npcIdFromTag: () => -1,
      fanoutAlignmentInfluenceFromPC: () => party.forEach((member) => member.handleAlignmentInfluence()),
    };
    globals.set('G_PC_Align_Val', 100);
  });

  it('draws a companion with influence to the player\'s side, and one without away from it', () => {
    const atton = make({ tag: 'atton', npcId: 0, align: 50 });
    atton.handleAlignmentInfluence();
    expect(atton.goodEvil).toBe(100);
    influence.set(0, 75);
    atton.handleAlignmentInfluence();
    expect(atton.goodEvil).toBe(75);
    influence.set(0, 0);
    atton.handleAlignmentInfluence();
    expect(atton.goodEvil).toBe(0);
    influence.set(0, 50);
    atton.handleAlignmentInfluence();
    expect(atton.goodEvil).toBe(50);
    globals.set('G_PC_Align_Val', 0);
    influence.set(0, 100);
    atton.handleAlignmentInfluence();
    expect(atton.goodEvil).toBe(0);
    expect(atton.baseGoodEvil).toBe(50);
  });

  it('leaves Kreia at her own alignment', () => {
    const kreia = make({ tag: 'Kreia', npcId: 6, align: 50 });
    kreia.goodEvil = 80;
    kreia.handleAlignmentInfluence();
    expect(kreia.goodEvil).toBe(50);
  });

  it('counts three times the player\'s Charisma modifier and cuts fractions off', () => {
    player.getCHA = () => 16;
    influence.set(0, 60);
    const atton = make({ tag: 'atton', npcId: 0, align: 45 });
    atton.handleAlignmentInfluence();
    // 60 + 9 = 69: 38% of the way from 45 to 100 is 65.9
    expect(atton.goodEvil).toBe(65);
  });

  it('leans harder with a prestige level', () => {
    influence.set(0, 75);
    player.getHasFeat = (id: number) => id === 167;
    player.classes = [{ id: 3, level: 15 }, { id: 12, level: 7 }];
    const atton = make({ tag: 'atton', npcId: 0, align: 50 });
    atton.handleAlignmentInfluence();
    expect(atton.goodEvil).toBe(85);
  });

  it('starts an unset influence at the table\'s value', () => {
    influence.delete(0);
    make({ tag: 'atton', npcId: 0 }).handleAlignmentInfluence();
    expect(influence.get(0)).toBe(50);
  });

  it('keeps a companion\'s own shift through later refreshes', () => {
    influence.set(0, 50);
    const atton = make({ tag: 'atton', npcId: 0, align: 50 });
    atton.adjustAlignment(10, 3);
    expect(atton.baseGoodEvil).toBe(40);
    expect(atton.goodEvil).toBe(40);
    atton.handleAlignmentInfluence();
    expect(atton.goodEvil).toBe(40);
  });

  it('moves the alignment of another player\'s hero, and leaves the story\'s alone', () => {
    const hero = make({ tag: 'nobody', npcId: 1000, align: 50 });
    hero.adjustAlignment(10, 3);
    expect(hero.goodEvil).toBe(40);
    expect(globals.get('G_PC_Align_Val')).toBe(100);
  });

  it('notes the player\'s shift for the story and passes it on, unless told not to', () => {
    const atton = make({ tag: 'atton', npcId: 0, align: 50 });
    party = [atton];
    player.goodEvil = 50;
    player.adjustAlignment(20, 3);
    expect(globals.get('G_PC_Align_Val')).toBe(30);
    expect(globals.get('G_PC_Dark_Total')).toBe(20);
    expect(atton.goodEvil).toBe(30);
    player.adjustAlignment(10, 2, true);
    expect(player.goodEvil).toBe(40);
    expect(globals.get('G_PC_Align_Val')).toBe(30);
    expect(globals.get('G_PC_Light_Total')).toBeUndefined();
    globals.set('G_PC_Light_Total', 120);
    player.adjustAlignment(30, 1);
    expect(player.goodEvil).toBe(50);
    expect(globals.get('G_PC_Light_Total')).toBe(127);
  });

  it('only moves the one character in K1', () => {
    (GameState as any).GameKey = GameEngineType.KOTOR;
    const carth = make({ tag: 'carth', npcId: 2, align: 50 });
    carth.adjustAlignment(10, 2);
    expect(carth.goodEvil).toBe(60);
    player.adjustAlignment(20, 3);
    expect(player.goodEvil).toBe(80);
    expect(globals.get('G_PC_Align_Val')).toBe(100);
  });
});
