import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { AudioEngine } from '@engine/audio/AudioEngine';
import { GameState } from '@engine/runtime/GameState';
import { MenuManager } from '@engine/managers/MenuManager';
import { MenuCredits } from '@engine/games/kotor/menu/MenuCredits';
import { GUINode } from '@engine/gui/GUINode';
import { setMultiplayerRole } from '@engine/multiplayer/multiplayerRole';
import { decodeShared, encodeShared, SharedEvent } from '@engine/multiplayer/shared/sharedEvents';
import { SharedReceiver } from '@engine/multiplayer/shared/SharedReceiver';
import { NWScriptDefK1 } from '@engine/nwscript/NWScriptDefK1';

const START = 518;
const IN_PROGRESS = 519;
const run = (id: number, args: unknown[] = []) => (NWScriptDefK1.Actions as any)[id].action.call({}, args);

let credits: MenuCredits;

beforeEach(() => {
  jest.spyOn(AudioEngine, 'GetAudioEngine').mockReturnValue({} as AudioEngine);
  jest.spyOn(AudioEngine, 'Mute').mockImplementation(() => {});
  jest.spyOn(AudioEngine, 'Unmute').mockImplementation(() => {});
  MenuManager.Init();
  (MenuManager as any).MenuToolTip = { hide: () => {}, setRenderOrderBias: () => {} };
  Object.assign(GameState as any, { MenuManager, module: { creditSequenceInProgress: false, area: {} }, scene_gui: new GUINode(), InventoryManager: { inventory: [] }, PartyManager: { party: [] } });
  credits = new MenuCredits();
  (credits as any).manager = MenuManager;
  (credits as any).startCreditsMusic = jest.fn();
  (credits as any).setNextText = jest.fn();
  (credits as any).loadCreditSections = () => { credits.sectionStrRefs = [1, 2, 3]; };
  jest.spyOn(credits, 'applyViewportScale').mockReturnValue(false);
  (MenuManager as any).MenuCredits = credits;
});

afterEach(() => {
  setMultiplayerRole('single');
  jest.restoreAllMocks();
});

describe('the credits a script starts', () => {
  it('open as a screen that keeps running, and are over once it closes', () => {
    run(START, [0]);
    expect(MenuManager.activeMenus).toContain(credits);
    expect(run(IN_PROGRESS)).toBe(1);
    credits.triggerControllerAPress();
    expect(MenuManager.activeMenus).not.toContain(credits);
    expect(run(IN_PROGRESS)).toBe(0);
  });

  it('do not begin again while they run', () => {
    run(START, [0]);
    credits.currentIndex = 5;
    run(START, [0]);
    expect(credits.currentIndex).toBe(5);
  });

  it('are black behind the text unless the scene is to show through', () => {
    run(START, [0]);
    const backdrop = (credits as any).blackBackdrop as GUINode;
    expect([backdrop.parent, backdrop.visible]).toEqual([(credits as any).menuGroup, true]);
    credits.close();
    run(START, [1]);
    expect(backdrop.visible).toBe(false);
  });

  it('run for the guests too', () => {
    const tell = jest.fn();
    setMultiplayerRole('host', { credits: tell });
    run(START, [1, 'mus_theme']);
    expect(tell.mock.calls).toEqual([[true, 'mus_theme']]);

    const data = encodeShared(SharedEvent.Credits, { isTransparent: true, music: 'mus_theme' });
    expect(decodeShared(SharedEvent.Credits, data)).toEqual({ isTransparent: true, music: 'mus_theme' });
    const start = jest.spyOn(credits, 'startSequence').mockImplementation(() => {});
    new SharedReceiver({} as any, {} as any).apply(SharedEvent.Credits, data);
    expect(start).toHaveBeenCalledWith(true, 'mus_theme');
  });
});
