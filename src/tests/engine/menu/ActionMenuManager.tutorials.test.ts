/**
 * The first use of a kind of action brings up its tutorial, and the action
 * follows when the box closes.
 * @jest-environment node
 */
import '@engine/module';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));

import { ActionType } from '@core/enums/actions/ActionType';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { ActionMenuManager } from '@engine/menu/ActionMenuManager';
import { GameState } from '@engine/runtime/GameState';
import { TalentFeat } from '@engine/talents/TalentFeat';
import { TalentSpell } from '@engine/talents/TalentSpell';
import { GameObjectType } from '@core/enums/module/GameObjectType';

const G = GameState as any;
let pc: any, seen: Set<number>, pending: (() => void) | undefined;
const target: any = { objectType: GameObjectType.Creature };
const spell = (id: number, forcehostile: number) => Object.assign(Object.create(TalentSpell.prototype), { id, forcehostile });

beforeEach(() => {
  seen = new Set();
  pending = undefined;
  G.GameKey = GameEngineType.KOTOR;
  const showWindow = (id: number, perform?: () => void) => {
    if(seen.has(id)) return false;
    seen.add(id);
    pending = perform;
    return true;
  };
  G.TutorialManager = { showWindow, interruptAttack: (perform: () => void) => showWindow(34, perform) };
  pc = { classes: [{ id: 0 }], combatData: { combatState: true }, playerAttackCreature: jest.fn(), actionQueue: { addFront: jest.fn() } };
  (ActionMenuManager as any).oPC = pc;
});

const shown = (item: any, at: any = target) => { ActionMenuManager.tutorialInterrupts(item, at, pc); return [...seen]; };

describe('action tutorials', () => {
  it('a combat feat waits for its tutorial, then goes ahead', () => {
    const talent = Object.create(TalentFeat.prototype);
    ActionMenuManager.activateMenuItem({ talent } as any, target);
    expect([...seen]).toEqual([0]);
    expect(pc.playerAttackCreature).not.toHaveBeenCalled();
    pending!();
    expect(pc.playerAttackCreature).toHaveBeenCalledWith(target, talent);
  });

  it('tells an attack from bashing a door', () => {
    const attack = { action: { type: ActionType.ActionPhysicalAttacks } };
    expect(shown(attack)).toEqual([34]);
    seen.clear();
    expect(shown(attack, {})).toEqual([33]);
  });

  it('shows the power tutorials to Force users only', () => {
    expect(shown({ talent: spell(8, 1) })).toEqual([]);
    pc.classes = [{ id: 0 }, { id: 3 }];
    expect(shown({ talent: spell(8, 1) })).toEqual([4]);
    expect(shown({ talent: spell(10, -1) })).toEqual([4, 3]);
  });

  it('TSL alone has a tutorial for mines, which does not go on to set one', () => {
    const mine = { action: { type: ActionType.ActionSetMine } };
    expect(shown(mine)).toEqual([]);
    G.GameKey = GameEngineType.TSL;
    expect(shown(mine)).toEqual([2]);
    expect(pending).toBeUndefined();
  });
});
