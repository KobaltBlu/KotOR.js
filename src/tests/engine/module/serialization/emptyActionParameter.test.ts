/**
 * A creature saved while using an item in a fight: the last parameters of that
 * action hold no value, as both games write them.
 * @jest-environment node
 */
import '@engine/module';
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';

jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));

import { ActionParameterType } from '@core/enums/actions/ActionParameterType';
import { ActionType } from '@core/enums/actions/ActionType';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GFFField } from '@core/resource/GFFField';
import { GFFObject } from '@core/resource/GFFObject';
import { GFFStruct } from '@core/resource/GFFStruct';
import { ActionFactory } from '@engine/actions/ActionFactory';
import { ActionItemCastSpell } from '@engine/actions/ActionItemCastSpell';
import { Creature } from '@engine/module/creature/Creature';
import { creatureSerializer } from '@engine/module/serialization/CreatureSerializer';

beforeEach(() => { jest.spyOn(console, 'log').mockImplementation(() => {}); });
afterEach(() => { jest.restoreAllMocks(); });

const { DWORD, WORD, INT, FLOAT, LIST, CEXOSTRING } = GFFDataType;

/** The action list of a Kandon guard in a KotOR save made during the fight in the Vulkar garage. */
function savedInAFight(): GFFObject {
  const gff = new GFFObject();
  const action = new GFFStruct(0);
  action.addField(new GFFField(DWORD, 'ActionId')).setValue(ActionType.ActionItemCastSpell);
  action.addField(new GFFField(WORD, 'GroupActionId')).setValue(82);
  action.addField(new GFFField(WORD, 'NumParams')).setValue(9);
  const params = action.addField(new GFFField(LIST, 'Paramaters'));
  const values: [number, number, number?][] = [
    [3, DWORD, 36], [1, INT, 0], [1, INT, 0], [3, DWORD, 32], [2, FLOAT, 105.5], [2, FLOAT, 54.5], [2, FLOAT, 0.75], [0, 0], [0, 0],
  ];
  for(const [type, field, value] of values){
    const param = new GFFStruct(1);
    param.addField(new GFFField(DWORD, 'Type')).setValue(type);
    if(type) param.addField(new GFFField(field, 'Value')).setValue(value);
    params.addChildStruct(param);
  }
  gff.RootNode.addField(new GFFField(LIST, 'ActionList')).addChildStruct(action);
  gff.RootNode.addField(new GFFField(CEXOSTRING, 'Tag')).setValue('kandonark102');
  const item = new GFFStruct(2);
  item.addField(new GFFField(DWORD, 'ObjectId')).setValue(33);
  gff.RootNode.addField(new GFFField(LIST, 'Equip_ItemList')).addChildStruct(item);
  return new GFFObject(gff.getExportBuffer());
}

it('is read whole, its equipment included', () => {
  const gff = savedInAFight();
  const guard = new Creature(gff) as any;
  creatureSerializer.deserialize(guard, gff, { actionFromStruct: (struct) => ActionFactory.FromStruct(struct) });
  expect(guard.actionQueue).toHaveLength(1);
  expect(guard.actionQueue[0].parameters.map((param: any) => param?.value)).toEqual([36, 0, 0, 32, 105.5, 54.5, 0.75, undefined, undefined]);
  expect(guard._pendingEquipmentEntries).toHaveLength(1);
});

it('a gap in the parameters keeps the ones behind it in their place', () => {
  const action = new ActionItemCastSpell();
  action.setParameter(0, ActionParameterType.INT, 5);
  action.setParameter(3, ActionParameterType.INT, 8);
  const restored = ActionFactory.FromStruct(action.toStruct());
  expect([0, 1, 2, 3].map((i) => restored.getParameter(i))).toEqual([5, undefined, undefined, 8]);
});
