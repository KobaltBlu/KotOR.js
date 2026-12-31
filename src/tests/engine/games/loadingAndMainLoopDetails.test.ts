/**
 * Details of loading and the main loop: option defaults, cursors,
 * fog, reverb, Pazaak sounds, stealth in conversations, screenshots and haks.
 * @jest-environment node
 */
import '@engine/module';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));

import { DLGConversationType } from '@core/enums/dialog/DLGConversationType';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { ResourceLoader } from '@core/loaders/ResourceLoader';
import { ERFObject } from '@core/resource/ERFObject';
import { AudioEngine } from '@engine/audio/AudioEngine';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { MenuGraphicsAdvanced } from '@engine/games/kotor/menu/MenuGraphicsAdvanced';
import { MenuSound } from '@engine/games/kotor/menu/MenuSound';
import { MainMenu as TSLMainMenu } from '@engine/games/tsl/menu/MainMenu';
import { MenuGraphics as TSLMenuGraphics } from '@engine/games/tsl/menu/MenuGraphics';
import { MenuGraphicsAdvanced as TSLMenuGraphicsAdvanced } from '@engine/games/tsl/menu/MenuGraphicsAdvanced';
import { MenuSound as TSLMenuSound } from '@engine/games/tsl/menu/MenuSound';
import { GameMenu } from '@engine/gui';
import { CursorManager } from '@engine/managers/CursorManager';
import { CutsceneManager } from '@engine/managers/CutsceneManager';
import { GameObjectManager } from '@engine/managers/GameObjectManager';
import { PazaakManager } from '@engine/managers/PazaakManager';
import { Module } from '@engine/module/Module';
import { Area } from '@engine/module/area/Area';
import { Creature } from '@engine/module/creature/Creature';
import { GameplayCapture } from '@engine/render/GameplayCapture';
import { GpuAreaView } from '@engine/render/gpu/GpuAreaView';
import { GameState } from '@engine/runtime/GameState';

const G = GameState as any;
let ini: Record<string, any>;

const bare = (Type: any, over: any = {}): any => {
  const made = Object.create(Type.prototype);
  for(const [key, value] of Object.entries(over)) Object.defineProperty(made, key, { value, writable: true, configurable: true });
  return made;
};
const control = (): any => ({
  handlers: {} as Record<string, ((e?: any) => void)[]>, border: {}, widget: { add(){} },
  addEventListener(name: string, handler: any){ (this.handlers[name] ??= []).push(handler); },
  fire(name: string){ for(const handler of this.handlers[name] ?? []) handler({ stopPropagation(){} }); },
  setText(){}, setItem(){}, createControl(){ return {}; }, attachINIProperty(){}, growToText(){}, hide(){}, setFillTarget(){}, setFillOpaque(){},
  setValue(value: any){ this.value = value; },
});
const withControls = (menu: any): any => new Proxy(menu, {
  get(target, key){
    if(typeof key === 'string' && /^(BTN|LBL|LB|CB|SLI)_/.test(key) && !target[key]) target[key] = control();
    return target[key as string];
  },
});

beforeEach(() => {
  jest.restoreAllMocks();
  ini = {};
  G.GameKey = GameEngineType.KOTOR;
  G.iniConfig = { getProperty: (key: string) => ini[key], setProperty: (key: string, value: any) => { ini[key] = value; }, save(){} };
  jest.spyOn(GameMenu.prototype, 'menuControlInitializer').mockImplementation(async () => {});
  jest.spyOn(GameMenu.prototype, 'show').mockImplementation(() => {});
});

describe('Default buttons', () => {
  it.each([[MenuSound, 1], [TSLMenuSound, 0.85]])('puts the volumes at 85 (%#)', async (Type: any, movie) => {
    const gains = ['GAIN_MUSIC', 'GAIN_VO', 'GAIN_SFX', 'GAIN_GUI', 'GAIN_MOVIE'];
    const set: Record<string, number> = {};
    for(const gain of gains) jest.spyOn(AudioEngine as any, gain as any, 'set').mockImplementation((value: any) => { set[gain] = value; });
    const menu = withControls(bare(Type));
    await menu.menuControlInitializer();
    menu.BTN_DEFAULT.fire('click');
    expect(gains.map((gain) => set[gain])).toEqual([0.85, 0.85, 0.85, 0.85, movie]);
  });

  it.each([
    [MenuGraphicsAdvanced, [1, 1, 0, 0, 0, 1]],
    [TSLMenuGraphicsAdvanced, [1, 4, 2, 1, 4, 1]],
  ])('restores each game\'s advanced graphics (%#)', (Type: any, expected) => {
    const menu = withControls(bare(Type, { updateTextureQualityLabel(){}, updateAntiAliasLabel(){}, updateAnisotropyLabel(){} }));
    menu.resetToDefaults();
    expect([menu.draftFrameBuffer, menu.draftAnisotropy, menu.draftTextureQuality, menu.draftVSync, menu.draftAntiAlias, menu.draftSoftShadows]).toEqual(expected);
  });
});

describe('Force Speed Effects (TSL)', () => {
  const FORCE_SPEED = 'Graphics Options.ForceSpeed', FRAME_BUFFER = 'Graphics Options.Frame Buffer';

  it('turns Frame Buffer Effects on with it, and off again with a change of those', async () => {
    const menu = withControls(bare(TSLMenuGraphics));
    await menu.menuControlInitializer();
    ini[FRAME_BUFFER] = 0;
    menu.CB_FORCESPEED.value = 0;
    menu.CB_FORCESPEED.fire('click');
    expect(ini[FRAME_BUFFER]).toBe(0);
    menu.CB_FORCESPEED.value = 1;
    menu.CB_FORCESPEED.fire('click');
    expect(ini[FRAME_BUFFER]).toBe(1);

    ini[FORCE_SPEED] = 1;
    const advanced = withControls(bare(TSLMenuGraphicsAdvanced, { tGuiPanel: { widget: { add(){} } } }));
    await advanced.menuControlInitializer();
    advanced.CB_FRAMEBUFF.fire('click');
    expect(ini[FORCE_SPEED]).toBe(0);
  });

  it('allows the blur in TSL only while it is on', () => {
    const allowed = () => bare(GpuAreaView).forceSpeedAllowed();
    ini[FORCE_SPEED] = '0';
    expect(allowed()).toBe(true);
    G.GameKey = GameEngineType.TSL;
    expect(allowed()).toBe(false);
    ini[FORCE_SPEED] = undefined;
    expect(allowed()).toBe(true);
  });
});

it('fades the TSL title theme before Movies and Music open', async () => {
  const menu = withControls(bare(TSLMainMenu, {
    fadeThemeThen: jest.fn(async (open: () => void) => open()), tGuiPanel: { hideFill(){} },
    manager: { MainMovies: { open: jest.fn() }, MainMusic: { open: jest.fn() } },
  }));
  void menu.menuControlInitializer().catch(() => {});
  await Promise.resolve(); await Promise.resolve();
  menu.BTN_MOVIES.fire('click');
  menu.BTN_MUSIC.fire('click');
  expect(menu.fadeThemeThen).toHaveBeenCalledTimes(2);
  expect(menu.manager.MainMovies.open).toHaveBeenCalledTimes(1);
  expect(menu.manager.MainMusic.open).toHaveBeenCalledTimes(1);
});

describe('screenshots in KotOR', () => {
  it('leave out only the in-game interface, and only when asked to', () => {
    const overlay = {}, other = {};
    const shows = (option: any, menu: any) => {
      ini['Game Options.GUIsInScreenShot'] = option;
      G.MenuManager = { InGameOverlay: overlay, GetCurrentMenu: () => menu };
      return GameplayCapture.screenshotShowsGUI();
    };
    expect([shows(undefined, overlay), shows('1', overlay), shows('0', overlay), shows('0', other)]).toEqual([true, true, false, true]);
  });
});

describe('cursor over the current target', () => {
  const look = (object: any, area: any = {}) => {
    G.PartyManager = { getCurrentPlayer: () => ({ area }) };
    return CursorManager.getActionCursor(object);
  };
  const mine = (skilled: boolean, hostile: boolean) => ({ objectType: GameObjectType.Trigger, canBeWorkedOnBy: () => skilled, isHostile: () => hostile });

  it('tells what a click would do', () => {
    const creature = (hostile: boolean, dead = false) => {
      jest.spyOn(CursorManager, 'getHoverReticleStyle').mockReturnValue({ hostile, material: '' } as any);
      return { objectType: GameObjectType.Creature, isDead: () => dead };
    };
    expect(look(mine(true, true))).toBe('trap');
    expect(look(mine(true, false))).toBe('recover');
    expect(look(mine(false, true))).toBe('default');
    expect(look({ objectType: GameObjectType.Door, isOpen: () => false })).toBe('door');
    expect(look({ objectType: GameObjectType.Door, isOpen: () => true })).toBe('default');
    expect(look({ objectType: GameObjectType.Placeable })).toBe('use');
    expect(look(creature(true))).toBe('attack');
    expect(look(creature(true), { restrictMode: 1 })).toBe('default');
    expect(look(creature(false))).toBe('talk');
    expect(look(creature(false, true))).toBe('use');
  });
});

describe('area', () => {
  it('keeps the fog the area loaded with, day or night', () => {
    const fog: boolean[] = [];
    const area = bare(Area, {
      sun: { fogOn: true }, moon: { fogOn: false }, lightingIsNight: true, setAsNight(){ this.applyMoonLighting(); },
      applyLightingColors: (...args: any[]) => fog.push(args[5]),
    });
    area.applyMoonLighting();
    area.forceBrightSunAndMoon();
    area.applySunLighting();
    area.sun.fogOn = false;
    area.moon.fogOn = true;
    area.applyMoonLighting();
    expect(fog).toEqual([true, true, true, false]);
  });

  it('passes a room\'s negative reverb number on', () => {
    const set = jest.fn();
    jest.spyOn(AudioEngine, 'GetAudioEngine').mockReturnValue({ setDesiredEnvironment: set } as any);
    const room = { envAudio: -1, show(){}, hide(){} };
    G.Mode = EngineMode.INGAME;
    G.PartyManager = { getCurrentPlayer: () => ({ room }), party: [] };
    try { bare(Area, { rooms: [room], lastRoom: undefined }).updateRoomVisibility(0); } catch { /* the drawing that follows */ }
    expect(set).toHaveBeenCalledWith(-1);
  });
});

it('sounds the Pazaak table closing after its end script', () => {
  const heard: string[] = [];
  G.guiAudioEmitter = { playSoundFireAndForget: (name: string) => heard.push(name) };
  PazaakManager.EndScriptInstance = { run: () => heard.push('script') } as any;
  PazaakManager.runEndScript();
  PazaakManager.EndScriptInstance = undefined as any;
  expect(heard).toEqual(['script', 'gui_close']);
});

it('ends stealth for the user of a computer, and for everyone in a conversation', () => {
  const talk = (type: DLGConversationType, keep = false) => {
    const [user, friend] = [1, 2].map((id) => bare(Creature, {
      id, objectType: GameObjectType.Creature, stealthMode: true, setStealthMode(on: boolean){ this.stealthMode = on; },
    }));
    G.PartyManager = { party: [user, friend] };
    Object.assign(CutsceneManager, { owner: undefined, listener: user, keepStealthInDialog: keep });
    CutsceneManager.leaveStealthForDialog({ getConversationType: () => type } as any);
    CutsceneManager.keepStealthInDialog = false;
    return [user.stealthMode, friend.stealthMode];
  };
  expect(talk(DLGConversationType.COMPUTER)).toEqual([false, true]);
  expect(talk(DLGConversationType.CONVERSATION)).toEqual([false, false]);
  expect(talk(DLGConversationType.COMPUTER, true)).toEqual([true, true]);
});

it('in a fight, falls back to what lies ahead without checking for sight while enemies are near', () => {
  const enemy = { objectType: GameObjectType.Creature }, crate = { objectType: GameObjectType.Placeable };
  G.CursorManager = { selectedObject: undefined, isClientCombatMode: () => true };
  const manager = GameObjectManager as any;
  let around: any[] = [enemy, crate];
  jest.spyOn(manager, 'GetSelectableObjectsInRange').mockImplementation(() => { manager.playerSelectableObjects = around; return around; });
  jest.spyOn(manager, 'getNearestObjects').mockImplementation(() => ({ around, front: around }));
  jest.spyOn(manager, 'isNearestHostile').mockImplementation((object: any) => object === enemy);
  jest.spyOn(manager, 'canSeeObject').mockReturnValue(false);
  const show = jest.spyOn(manager, 'showObject').mockImplementation(() => {});
  (manager.GetSelectableObjectsInRange as any).mockRestore();
  manager.doPassiveSelection({} as any, 0);
  expect(show).toHaveBeenLastCalledWith(crate, true, false);
  around = [crate];
  manager.doPassiveSelection({} as any, 0);
  expect(show).toHaveBeenLastCalledWith(undefined, false, false);
});

describe('a module that names a hak', () => {
  const load = async (resources: any[]) => {
    G.isLoadingSave = false;
    G.InventoryManager = { inventory: [], everythingCarried: (): any[] => [], registerCarriedItems(){} };
    G.PartyManager = { Player: undefined, CurrentMembers: [], NPCS: {} };
    G.GameObjectManager = { Reset(){}, reserveObjectId(){} };
    const cached: any[][] = [];
    Module.openHaks = [];
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(ERFObject.prototype, 'load').mockImplementation(async function(this: any){ this.resources = resources; return this; });
    jest.spyOn(ResourceLoader, 'InitModuleCache').mockImplementation(async (archives: any) => { cached.push(archives); });
    jest.spyOn(ResourceLoader, 'loadResource').mockResolvedValue(new Uint8Array(0));
    jest.spyOn(Module.prototype, 'setFromIFO').mockImplementation(function(this: any){ this.hak = 'extras'; });
    const own = { name: 'own' } as any;
    const error = await Module.LoadFromArchives([own], undefined, 'mine').then(() => undefined as any, (e) => e);
    Module.openHaks = [];
    return { cached, own, error };
  };

  it('reads its files before the module\'s own', async () => {
    const { cached, own } = await load([{}]);
    expect(cached[1]?.length).toBe(2);
    expect(cached[1][0]).toBeInstanceOf(ERFObject);
    expect(cached[1][1]).toBe(own);
  });

  it('does not load without it', async () => {
    const { cached, error } = await load([]);
    expect(cached).toHaveLength(1);
    expect(String(error)).toContain('extras.hak');
  });
});
