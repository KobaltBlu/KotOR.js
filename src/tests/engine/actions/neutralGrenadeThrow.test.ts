/**
 * A grenade leaves the hand whoever throws it. Neutral creatures never count
 * as fighting, and a cutscene makes one neutral just before its throw.
 * @jest-environment node
 */
import '@engine/module';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { Vector3 } from '@math';
import { ActionParameterType } from '@core/enums/actions/ActionParameterType';
import { ActionStatus } from '@core/enums/actions/ActionStatus';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { ModuleItemProperty } from '@core/enums/module/ModuleItemProperty';
import { StandardFaction } from '@core/enums/nwscript/StandardFaction';
import { ActionItemCastSpell } from '@engine/actions/ActionItemCastSpell';
import { Creature } from '@engine/module/creature/Creature';
import { GameState } from '@engine/runtime/GameState';

const G = GameState as any;
const saved = { key: G.GameKey, party: G.PartyManager, spell: G.TalentSpell, objects: G.GameObjectManager };
const SOMEWHERE = 0x7f000000;
const GRENADE_ID = 100;
const FRAME = 0.05;

beforeEach(() => {
  G.PartyManager = { party: [], getCurrentPlayer: (): any => undefined };
  G.TalentSpell = class {
    hostilesetting = 1;
    range = 'L';
    constructor(public id: number){}
    getCastTime(){ return 1330; }
  };
});
afterEach(() => {
  G.GameKey = saved.key;
  G.PartyManager = saved.party;
  G.TalentSpell = saved.spell;
  G.GameObjectManager = saved.objects;
});

/** Throw a grenade eighteen metres and see when it goes, and what is left of the combat state. */
function throwGrenade(game: GameEngineType, faction: number){
  G.GameKey = game;
  const thrower: any = new Creature();
  thrower.faction = { id: faction, creatures: [thrower] };
  thrower.setAnimationState = jest.fn();
  thrower.isDead = () => false;
  thrower.getReputation = () => 100;
  thrower.setFacing = jest.fn();
  thrower.getAppearance = () => ({ modeltype: 'B', creperspace: 0.6 });
  const grenade: any = {
    id: GRENADE_ID, baseItem: { itemType: 6 },
    properties: [{ propertyName: ModuleItemProperty.CastSpell, subType: 87, costValue: 1, isUseable: () => true }],
    getTag: () => 'grenade', getStackSize: () => 1, decrementUses: jest.fn(),
  };
  const find = (id: number) => (id === GRENADE_ID ? grenade : undefined);
  G.GameObjectManager = { GetObjectById: find, GetClientObjectById: find };

  const action: any = new ActionItemCastSpell();
  action.owner = thrower;
  const spot = new Vector3(18, 0, 0);
  [SOMEWHERE, 0].forEach((value, i) => action.setParameter(i, ActionParameterType.DWORD, value));
  [spot.x, spot.y, spot.z].forEach((value, i) => action.setParameter(i + 2, ActionParameterType.FLOAT, value));
  action.setParameter(5, ActionParameterType.INT, 87);
  action.setParameter(10, ActionParameterType.DWORD, GRENADE_ID);
  action.setParameter(12, ActionParameterType.INT, 0);
  action.beginGrenadeHandHold = jest.fn();
  action.releaseGrenadeIntoFlight = jest.fn(() => (action.castStarted = true));

  let leftAt = 0;
  let status = ActionStatus.IN_PROGRESS;
  for(let time = FRAME; time < 3 && status === ActionStatus.IN_PROGRESS; time += FRAME){
    thrower.combatRound.update(FRAME);
    status = action.update(FRAME);
    if(!leftAt && action.castStarted) leftAt = time;
  }
  return { leftAt, status, used: grenade.decrementUses.mock.calls.length, fighting: !!thrower.combatData.combatState };
}

describe.each([['K1', GameEngineType.KOTOR], ['TSL', GameEngineType.TSL]])('throwing a grenade in %s', (_name, game) => {
  it.each([
    ['a neutral creature', StandardFaction.NEUTRAL, false],
    ['an enemy', StandardFaction.HOSTILE_1, true],
  ])('works for %s', (_who, faction, fighting) => {
    const thrown = throwGrenade(game, faction);
    expect(thrown.leftAt).toBeCloseTo(0.8, 1);
    expect(thrown).toMatchObject({ status: ActionStatus.COMPLETE, used: 1, fighting });
  });
});
