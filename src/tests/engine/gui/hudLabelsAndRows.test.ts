/**
 * Names over containers, target reticles, floating text, map notes, orders on
 * an enemy and buttons that grow with their text.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));
import '@engine/module';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { GUIButton } from '@engine/gui/GUIButton';
import { CursorManager } from '@engine/managers/CursorManager';
import { ActionMenuManager } from '@engine/menu/ActionMenuManager';
import { Area } from '@engine/module/area/Area';
import { AreaMap } from '@engine/module/area/AreaMap';
import { Placeable } from '@engine/module/Placeable';
import { TextSprite3D } from '@engine/render/TextSprite3D';
import { GameState } from '@engine/runtime/GameState';
import { Node } from '@gpu/scene/Node';
import { Vector3 } from '@math';

const state = GameState as any;

beforeEach(() => { state.GameKey = GameEngineType.TSL; });

it('TSL says over a container that it is empty, KotOR only its name', () => {
  state.TLKManager = { GetStringById: (id: number) => ({ Value: ({ 125550: 'Empty', 125551: 'Nothing' } as any)[id] }) };
  const box = Object.create(Placeable.prototype) as any;
  Object.assign(box, { name: 'Footlocker', hasInventory: true, getInventory: (): any[] => [], placeableAppearance: { usesearch: false } });
  expect([box.getName(), box.getTargetName()]).toEqual(['Footlocker', 'Footlocker (Empty)']);
  box.placeableAppearance.usesearch = true;
  expect(box.getTargetName()).toBe('Footlocker (Nothing)');
  box.getInventory = () => [{}];
  expect(box.getTargetName()).toBe('Footlocker');
  box.getInventory = (): any[] => [];
  state.GameKey = GameEngineType.KOTOR;
  expect(box.getTargetName()).toBe('Footlocker');
});

it("TSL's reticle on objects is at its smallest from 10 m", () => {
  const sizes = (kind: 'object' | 'creature') => [5, 7.5, 10, 20].map((d) => CursorManager.getReticlePixelSize(d * d, kind));
  expect(sizes('object')).toEqual([64, 48, 32, 32]);
  const creature = sizes('creature');
  state.GameKey = GameEngineType.KOTOR;
  expect(sizes('creature')).toEqual(creature);
  expect(sizes('object')).toEqual([64, 61, 58, 45]);
});

it('a new floating text pushes the older ones on that object up a line, and the fifth takes the first off', () => {
  state.group = { effects: { add(){} } };
  const area = Object.create(Area.prototype) as any;
  area.textSprites = [];
  const text = (owner: any): any => Object.assign(Object.create(TextSprite3D.prototype) as any, {
    owner, raises: 0, expired: false, position: new Vector3(0, 0, 1), container: new Node(),
    text: { rise: 42 }, guiFont: { height: 20 },
  });
  const a = {}, b = {};
  const first = text(a), other = text(b);
  area.attachTextSprite3D(first);
  area.attachTextSprite3D(other);
  for(let i = 0; i < 4; i++) area.attachTextSprite3D(text(a));
  expect([first.text.rise, first.expired]).toEqual([122, false]);
  expect([other.text.rise, other.expired]).toEqual([42, false]);
  area.attachTextSprite3D(text(a));
  expect(first.expired).toBe(true);
});

it('map notes go from east to west', () => {
  const map = Object.create(AreaMap.prototype) as any;
  map.mapNotes = [3, 9, 5].map((x) => ({ mapNoteEnabled: true, position: { x, y: 0 } }));
  expect(map.getRevealedMapNotes(true).map((note: any) => note.position.x)).toEqual([9, 5, 3]);
});

it('any action on an enemy starts the fight, one on a friend does not', () => {
  jest.spyOn(ActionMenuManager, 'activateMenuItem').mockImplementation(() => undefined);
  state.PartyManager = { getCurrentPlayer: (): any => undefined };
  state.ActionMenuManager = ActionMenuManager;
  const use = (hostile: boolean) => {
    const pc: any = { clientCombatMode: false };
    ActionMenuManager.InitActionMenuPanels();
    ActionMenuManager.oPC = pc;
    ActionMenuManager.oTarget = { objectType: GameObjectType.Creature, isHostile: () => hostile } as any;
    ActionMenuManager.ActionPanels.targetPanels[1].addAction({ id: 1, icon: 'a' } as any);
    ActionMenuManager.onTargetMenuAction(1);
    return pc.clientCombatMode;
  };
  expect([use(true), use(false)]).toEqual([true, false]);
});

describe('a button that grows with its text', () => {
  const grow = (textWidth: number) => {
    const button = Object.create(GUIButton.prototype) as any;
    Object.assign(button, {
      text: { text: 'Default' }, guiFont: { getWordWidth: () => textWidth }, extent: { left: 205, width: 120, height: 28 },
      setExtentWidth(width: number){ this.extent.width = width; }, resizeControl(){}, calculatePosition(){}, textRoom: 3,
    });
    button.fitWidthToText();
    return button.extent;
  };
  it('keeps its left edge and never shrinks', () => {
    expect(grow(60)).toEqual({ left: 205, width: 144, height: 28 });
    expect(grow(10)).toEqual({ left: 205, width: 120, height: 28 });
  });
});
