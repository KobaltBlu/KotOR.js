/**
 * @jest-environment node
 *
 * Using a placeable: only containers lock, open and show their contents, and
 * only to the character the player controls.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
jest.mock('@engine/actions/useRange', () => ({
  ...(jest.requireActual('@engine/actions/useRange') as object),
  queueMoveIntoUseRange: (): boolean => false,
}));

import '@engine/module';
import { ActionUseObject } from '@engine/actions/ActionUseObject';
import { ActionStatus } from '@core/enums/actions/ActionStatus';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { ModulePlaceableState } from '@core/enums/module/ModulePlaceableState';
import { ScriptHook } from '@core/enums/module/ScriptHook';
import { Placeable } from '@engine/module/Placeable';
import { GameState } from '@engine/runtime/GameState';

const G = GameState as any;
const leader: any = { playSoundSet: jest.fn() };
const stranger: any = { playSoundSet: jest.fn() };
let menu: any, order: string[];

function makePlaceable(over: any = {}){
  const p: any = Object.create(Placeable.prototype);
  const script = (name: string) => ({ run: jest.fn(() => { order.push(name); }) });
  return Object.assign(p, {
    objectType: GameObjectType.GameObject | GameObjectType.Placeable,
    hasInventory: true, isCorpse: false, isBodyBag: false, inventory: [], locked: false, keyName: '', useable: true,
    state: ModulePlaceableState.CLOSED,
    scripts: { [ScriptHook.PlaceableOnUsed]: script('used'), [ScriptHook.PlaceableOnOpen]: script('open') },
    playObjectSound: jest.fn(), setAnimationState: jest.fn(), setOpenState: jest.fn(),
    isOpen(){ return this.state === ModulePlaceableState.OPEN; },
  }, over);
}
const finishOpening = (p: any) => p.triggerEvent(1);

beforeEach(() => {
  order = [];
  menu = { container: undefined, open: jest.fn(), AttachContainer(o: any){ this.container = o; }, isVisible: () => menu.open.mock.calls.length > 0 };
  G.MenuManager = { MenuContainer: menu };
  G.PartyManager = { getCurrentPlayer: () => leader };
});

describe('using a placeable', () => {
  it('only runs the OnUsed script of one that holds nothing, locked or not', () => {
    const lever = makePlaceable({ hasInventory: false, locked: true });
    lever.use(leader);
    expect(order).toEqual(['used']);
    expect(lever.lastUsedBy).toBe(leader);
    expect(lever.setAnimationState).not.toHaveBeenCalled();
    expect(lever.playObjectSound).not.toHaveBeenCalled();
    expect(menu.open).not.toHaveBeenCalled();
  });

  it('opens a container, then runs OnOpen and OnUsed', () => {
    const box = makePlaceable();
    box.use(leader);
    expect(order).toEqual([]);
    finishOpening(box);
    expect(menu.container).toBe(box);
    expect(order).toEqual(['open', 'used']);
  });

  it('does nothing for a container already on show', () => {
    const box = makePlaceable();
    box.use(leader);
    finishOpening(box);
    box.use(leader);
    expect(order).toEqual(['open', 'used']);
  });

  it('keeps a locked container shut but still runs OnUsed', () => {
    const box = makePlaceable({ locked: true });
    box.use(leader);
    expect(order).toEqual(['used']);
    expect(box.setAnimationState).not.toHaveBeenCalled();
  });

  it('shows nothing when someone else uses the container', () => {
    const box = makePlaceable();
    box.use(stranger);
    expect(order).toEqual(['used']);
    expect(box.lastUsedBy).toBe(stranger);
    expect(menu.open).not.toHaveBeenCalled();
    expect(box.setAnimationState).not.toHaveBeenCalled();
  });
});

describe('the use order', () => {
  const run = (target: any) => {
    const action: any = Object.create(ActionUseObject.prototype);
    const owner = {
      objectType: GameObjectType.GameObject | GameObjectType.Creature, position: target.position,
      setAnimationState: jest.fn(), setFacingObject: jest.fn(),
    };
    Object.assign(action, { owner, groupId: 1, resolveUseTarget: () => target });
    return action.update();
  };
  it('fails on a placeable that cannot be used', () => {
    const p = makePlaceable({ useable: false, use: jest.fn() });
    expect(run(p)).toBe(ActionStatus.FAILED);
    expect(p.use).not.toHaveBeenCalled();
  });
  it('leaves doors and the living alone', () => {
    for(const kind of [GameObjectType.Door, GameObjectType.Creature]){
      const target = { objectType: GameObjectType.GameObject | kind, use: jest.fn(), isDead: () => false };
      expect(run(target)).toBe(ActionStatus.COMPLETE);
      expect(target.use).not.toHaveBeenCalled();
    }
  });
});
