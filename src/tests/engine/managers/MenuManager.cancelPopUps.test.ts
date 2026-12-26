/**
 * The message box and container window close when the controlled character dies.
 * @jest-environment node
 */
import { beforeEach, expect, it, jest } from '@jest/globals';
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));
import '@engine/module';
import { GameState } from '@engine/runtime/GameState';
import { MenuManager } from '@engine/managers/MenuManager';
import { CreatureDeathCorpseService } from '@engine/module/creature/CreatureDeathCorpseService';

const popUp = (shown: boolean): any => ({ isVisible: () => shown, triggerEscapePress: jest.fn(), close: jest.fn() });
const menus = MenuManager as any;

beforeEach(() => {
  (GameState as any).MenuManager = MenuManager;
});

it('cancels only what is up', () => {
  menus.InGameConfirm = popUp(true);
  menus.MenuContainer = popUp(false);
  MenuManager.CancelPopUps();
  expect(menus.InGameConfirm.triggerEscapePress).toHaveBeenCalledTimes(1);
  expect(menus.MenuContainer.close).not.toHaveBeenCalled();
  menus.InGameConfirm = popUp(false);
  menus.MenuContainer = popUp(true);
  MenuManager.CancelPopUps();
  expect(menus.InGameConfirm.triggerEscapePress).not.toHaveBeenCalled();
  expect(menus.MenuContainer.close).toHaveBeenCalledTimes(1);
});

it('happens for the leader\'s death, before anything else, and not for a companion\'s', () => {
  const cancel = jest.spyOn(MenuManager, 'CancelPopUps').mockImplementation(() => {});
  const stop = new Error('stop here');
  const creature = (): any => ({ weaponPowered: () => { throw stop; } });
  const leader = creature();
  const companion = creature();
  const runtime: any = { getParty: () => [leader, companion] };
  expect(() => new CreatureDeathCorpseService(companion, runtime).onDeath()).toThrow(stop);
  expect(cancel).not.toHaveBeenCalled();
  expect(() => new CreatureDeathCorpseService(leader, runtime).onDeath()).toThrow(stop);
  expect(cancel).toHaveBeenCalledTimes(1);
});
