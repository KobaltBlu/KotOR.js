/**
 * A command a creature still has to carry out can name something that loads
 * after the creature does: a door, the player or a companion.
 * @jest-environment node
 */
import '@engine/module';
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import { ActionStatus } from '@core/enums/actions/ActionStatus';
import { GameEngineType } from '@core/enums/engine';
import { NWScriptDataType } from '@core/enums/nwscript/NWScriptDataType';
import { GFFObject } from '@core/resource/GFFObject';
import { ActionDoCommand } from '@engine/actions/ActionDoCommand';
import { ActionFactory } from '@engine/actions/ActionFactory';
import { GameObjectManager } from '@engine/managers/GameObjectManager';
import { Placeable } from '@engine/module/Placeable';
import { NWScript } from '@engine/nwscript/NWScript';
import { ActionParameterType } from '@core/enums/actions/ActionParameterType';
import { GameState } from '@engine/runtime/GameState';

const state = GameState as any;
const kept = { GameKey: state.GameKey, NWScript: state.NWScript, GameObjectManager: state.GameObjectManager, module: state.module };

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  Object.assign(state, { NWScript, GameObjectManager, module: undefined });
  GameObjectManager.Reset();
});
afterEach(() => {
  GameObjectManager.Reset();
  Object.assign(state, kept);
  jest.restoreAllMocks();
});

/** SetLocalNumber(oTarget, 3, 9), with oTarget at the top of the stack that was kept. */
const code = new Uint8Array([
  0x4e, 0x43, 0x53, 0x20, 0x56, 0x31, 0x2e, 0x30, 0x42, 0, 0, 0, 40,
  0x04, 0x03, 0, 0, 0, 9,
  0x04, 0x03, 0, 0, 0, 3,
  0x03, 0x01, 0xff, 0xff, 0xff, 0xf4, 0, 4,
  0x05, 0x00, 0x02, 0xaa, 3,
  0x20, 0x00,
]);

/** The command as a save holds it, for a placeable with this id. */
function savedCommand(target: Placeable){
  const script = new NWScript();
  script.name = 'k_open';
  script.init(code, code.length);
  const instance = script.newInstance();
  instance.address = instance.offset = 13;
  instance.stack.push(target, NWScriptDataType.OBJECT);
  const action = new ActionDoCommand();
  action.setParameter(0, ActionParameterType.SCRIPT_SITUATION, instance);
  const gff = new GFFObject();
  const struct = action.toStruct();
  for(const field of struct.getFields()) gff.RootNode.addField(field);
  return new GFFObject(gff.getExportBuffer()).RootNode;
}

function chest(id: number): Placeable {
  const placeable = new Placeable();
  placeable.id = id;
  GameObjectManager.AddObjectById(placeable);
  return placeable;
}

it.each([GameEngineType.KOTOR, GameEngineType.TSL])('%s: reaches an object that was loaded after it', (key) => {
  state.GameKey = key;
  const saved = savedCommand(chest(58));
  GameObjectManager.Reset();

  const action = ActionFactory.FromStruct(saved);
  const loaded = chest(58);
  const owner = chest(59);
  owner.plot = true;
  action.setOwner(owner);

  expect(action.update()).toBe(ActionStatus.COMPLETE);
  expect(loaded.getLocalNumber(3)).toBe(9);
});

it('still names the object when it is saved again before it runs', () => {
  state.GameKey = GameEngineType.KOTOR;
  const saved = savedCommand(chest(58));
  GameObjectManager.Reset();

  const again = ActionFactory.FromStruct(saved).toStruct();
  const situation = again.getFieldByLabel('Paramaters').getChildStructs()[0].getFieldByLabel('Value').getChildStructs()[0];
  const stack = situation.getFieldByLabel('Stack').getChildStructs()[0];
  expect(stack.getFieldByLabel('Stack').getChildStructs()[0].getFieldByLabel('Value').getValue()).toBe(58);
});
