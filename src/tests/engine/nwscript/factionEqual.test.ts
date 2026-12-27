/**
 * GetFactionEqual, both games: any two objects that have a faction, not just creatures.
 * @jest-environment node
 */
import '@engine/module';
import { expect, it } from '@jest/globals';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { NWScriptDefK1 } from '@engine/nwscript/NWScriptDefK1';

const equal = (NWScriptDefK1 as any).Actions[172].action;
const obj = (objectType: number, id: number) => ({ objectType, faction: { id }, factionId: id });

it('compares creatures, doors and placeables, and is false without a faction', () => {
  const creature = obj(GameObjectType.Creature, 1);
  expect(!!equal.call({}, [creature, obj(GameObjectType.Door, 1)])).toBe(true);
  expect(!!equal.call({}, [creature, obj(GameObjectType.Placeable, 2)])).toBe(false);
  expect(!!equal.call({}, [creature, undefined])).toBe(false);
  expect(!!equal.call({}, [undefined, undefined])).toBe(false);
  expect(!!equal.call({}, [obj(GameObjectType.Waypoint, 1), obj(GameObjectType.Waypoint, 1)])).toBe(false);
});
