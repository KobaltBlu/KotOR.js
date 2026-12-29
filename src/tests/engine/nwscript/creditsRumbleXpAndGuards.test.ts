/**
 * The credits a script starts, rumble that stops by name, plot experience, an
 * item kind's price, a body let go, and commands that only answer creatures.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { Vector3 } from '@math';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { AudioEngine } from '@engine/audio/AudioEngine';
import { ResourceLoader } from '@core/loaders/ResourceLoader';
import { NWScriptDefK1 } from '@engine/nwscript/NWScriptDefK1';
import { NWScriptDefK2 } from '@engine/nwscript/NWScriptDefK2';
import { GameMenu } from '@engine/gui';
import { MenuCredits } from '@engine/games/kotor/menu/MenuCredits';
import { MenuManager } from '@engine/managers/MenuManager';
import { CameraShakeManager } from '@engine/managers/CameraShakeManager';
import { TwoDAManager } from '@core/managers/TwoDAManager';
import { Creature } from '@engine/module/creature/Creature';
import { Door } from '@engine/module/door/Door';
import { StatusUpdate } from '@engine/rules/StatusSummary';
import { GameState } from '@engine/runtime/GameState';
import { TalentFeat } from '@engine/talents/TalentFeat';
import { TalentSkill } from '@engine/talents/TalentSkill';
import { TalentSpell } from '@engine/talents/TalentSpell';

const K1 = (NWScriptDefK1 as any).Actions;
const K2 = (NWScriptDefK2 as any).Actions;
const state: any = GameState;
const KEYS = ['CameraShakeManager', 'FeedbackMessageManager', 'GameKey', 'MenuManager', 'Mode', 'Module', 'PartyManager', 'StatusSummaryManager', 'SWRuleSet', 'module'];
let before: any;

beforeEach(() => {
  for(const method of ['error', 'log', 'warn'] as const) jest.spyOn(console, method).mockImplementation(() => undefined);
  before = Object.fromEntries(KEYS.map((key) => [key, state[key]]));
  state.CameraShakeManager = CameraShakeManager;
});
afterEach(() => {
  jest.restoreAllMocks();
  for(const key of KEYS) state[key] = before[key];
});

let nextId = 0x4f0;
const creature = (): any => {
  const it: any = new Creature();
  it.id = nextId++;
  it.hitPoints = it.currentHitPoints = 50;
  return it;
};
const door = (): any => Object.assign(new Door() as any, { id: nextId++ });
const run = (actions: any, id: number, caller: any, ...args: any[]) =>
  (actions[id].action ?? K1[id].action).call({ caller }, args);

describe.each([['K1', K1, GameEngineType.KOTOR], ['TSL', K2, GameEngineType.TSL]] as const)('%s', (_name, actions, key) => {
  beforeEach(() => { state.GameKey = key; });

  it('SetIsDestroyable works for any object and lets a kept body go', () => {
    const box = door();
    run(actions, 323, box, 0, 0, 1);
    expect([box.isDestroyable, box.isRaisable, box.isDeadSelectable]).toEqual([false, false, true]);

    const it = creature();
    const goes = jest.spyOn(it, 'scheduleDestroyAsCorpse').mockImplementation(() => undefined);
    run(actions, 323, it, 1, 1, 0);
    expect(goes).not.toHaveBeenCalled();
    it.isDead = () => true;
    run(actions, 323, it, 0, 1, 0);
    expect(goes).not.toHaveBeenCalled();
    run(actions, 323, it, 1, 1, 0);
    expect(goes).toHaveBeenCalledTimes(1);
  });

  it('StopRumblePattern stops only the rumble it names and says whether it did', () => {
    const row = { lsamples: '1', rsamples: '0', lmagnitude1: '1', ltime1: '5' };
    jest.spyOn(TwoDAManager.datatables, 'get').mockReturnValue({ rows: { 1: row, 2: row } } as any);
    // The script's own rumble does not move the camera.
    expect(run(actions, 370, creature(), 1)).toBe(1);
    expect(CameraShakeManager.active).toBe(false);
    CameraShakeManager.playRumblePattern(1);
    expect(run(actions, 371, creature(), 2)).toBe(0);
    expect(CameraShakeManager.active).toBe(true);
    expect(run(actions, 371, creature(), 1)).toBe(1);
    expect(CameraShakeManager.active).toBe(false);
    expect(run(actions, 371, creature(), 1)).toBe(0);
  });

  it('GivePlotXP rounds up, shows the award, and gives nothing for nothing', () => {
    const GiveXP = jest.fn(), UpdateStatus = jest.fn();
    Object.assign(state, { PartyManager: { GiveXP }, StatusSummaryManager: { UpdateStatus }, SWRuleSet: { GetPlotByLabel: () => ({ xp: 75 }) } });
    run(actions, 714, creature(), 'plot', 50);
    expect(GiveXP).toHaveBeenCalledWith(38);
    expect(UpdateStatus).toHaveBeenCalledWith(StatusUpdate.XP, 38);
    run(actions, 714, creature(), 'plot', 0);
    expect(GiveXP).toHaveBeenCalledTimes(1);
    expect(UpdateStatus).toHaveBeenCalledTimes(1);
  });

  it('ChangeItemCost changes the price of the whole kind of item', () => {
    const kind = { costMultiplier: 1 };
    jest.spyOn(ResourceLoader, 'loadCachedResource').mockImplementation((_type: any, name: any) => name === 'g_i_medeqpmnt01' ? new Uint8Array(0) as any : undefined);
    state.Module = { Area: { Item: class { baseItem = kind; load(){} } } };
    run(actions, 747, creature(), 'nothing', 3);
    expect(kind.costMultiplier).toBe(1);
    run(actions, 747, creature(), 'g_i_medeqpmnt01', 3);
    expect(kind.costMultiplier).toBe(3);
  });

  it('GetMinOneHP answers for any object', () => {
    const box = door();
    box.min1HP = true;
    expect(run(actions, 715, box, box)).toBe(1);
    expect(run(actions, 715, box, creature())).toBe(0);
    expect(run(actions, 715, box, undefined)).toBe(0);
  });

  it('GetCategoryFromTalent is 0 for anything but a power or feat with a category', () => {
    const talent = (it: any, category: number) => Object.assign(it, { category });
    expect(run(actions, 735, creature(), talent(new TalentSpell(1), 0x1181))).toBe(0x1181);
    expect(run(actions, 735, creature(), talent(new TalentFeat(1), 0x1104))).toBe(0x1104);
    expect(run(actions, 735, creature(), talent(new TalentFeat(1), -1))).toBe(0);
    expect(run(actions, 735, creature(), talent(new TalentSkill(1), 5))).toBe(0);
    expect(run(actions, 735, creature(), undefined)).toBe(0);
  });

  it('SetXP ignores less than none and anything but a creature', () => {
    const it = creature();
    const setXP = jest.spyOn(it, 'setXP').mockImplementation(() => undefined);
    run(actions, 394, it, it, -5);
    run(actions, 394, it, door(), 5);
    run(actions, 394, it, undefined, 5);
    expect(setXP).not.toHaveBeenCalled();
    run(actions, 394, it, it, 500);
    expect(setXP).toHaveBeenCalledWith(500);
  });

  it.each([[108, 'fortitudeSave'], [109, 'reflexSave'], [110, 'willSave']] as const)('command %i rolls %s for creatures only', (id, roll) => {
    const it = creature(), box = door();
    it[roll] = () => 1;
    box[roll] = () => 1;
    expect(run(actions, id, it, it, 10, 0, undefined)).toBe(1);
    expect(run(actions, id, it, box, 10, 0, undefined)).toBe(0);
  });

  it('SetLockHeadFollowInDialog holds the head in conversations and leaves the creature its own setting', () => {
    const it = creature();
    it.lookAtObject = creature();
    run(actions, 506, it, it, 2);
    expect(it.headLockedInDialog).toBe(false);
    expect(it.lookAtObject).toBeDefined();
    run(actions, 506, it, it, 1);
    expect([it.headLockedInDialog, it.headTrackingEnabled, it.lookAtObject]).toEqual([true, true, undefined]);

    const partner = creature();
    partner.position.set(3, 3, 0);
    it.faceInDialog(partner);
    expect(it.lookAtObject).toBeUndefined();
    run(actions, 506, it, it, 0);
    it.faceInDialog(partner);
    expect(it.lookAtObject).toBe(partner);
  });

  it('FaceObjectAwayFromObject needs both in one area and apart', () => {
    const area = {}, it = creature(), other = creature();
    it.area = other.area = area;
    const turn = jest.spyOn(it, 'setFacing').mockImplementation(() => undefined);
    run(actions, 553, it, it, other);
    other.position.copy(new Vector3(0, -2, 0));
    other.area = {};
    run(actions, 553, it, it, other);
    expect(turn).not.toHaveBeenCalled();
    other.area = area;
    run(actions, 553, it, it, other);
    expect(turn).toHaveBeenCalledWith(Math.PI / 2, false);
  });

  it('RemoveFromParty leaves companions in the party faction', () => {
    const it = creature();
    it.faction = { removeMember: jest.fn() };
    run(actions, 573, it, it);
    expect(it.faction.removeMember).not.toHaveBeenCalled();
    it.isPC = 1;
    run(actions, 573, it, it);
    expect(it.faction.removeMember).toHaveBeenCalledWith(it);
  });

  it('SendMessageToPC needs a creature to send to', () => {
    const AddMessage = jest.fn();
    state.FeedbackMessageManager = { AddMessage };
    run(actions, 374, creature(), door(), 'hello');
    expect(AddMessage).not.toHaveBeenCalled();
    run(actions, 374, creature(), creature(), 'hello');
    expect(AddMessage).toHaveBeenCalledTimes(1);
  });
});

describe('credits a script starts', () => {
  const setup = () => {
    const ambience = { stop: jest.fn() };
    jest.spyOn(AudioEngine, 'GetAudioEngine').mockReturnValue({ ambientAudioDayEmitter: ambience, ambientAudioNightEmitter: ambience } as any);
    jest.spyOn(GameMenu.prototype, 'open').mockImplementation(() => undefined);
    jest.spyOn(GameMenu.prototype, 'close').mockImplementation(() => undefined);
    const menu = new MenuCredits() as any;
    Object.assign(state, { MenuManager: { MenuCredits: menu }, module: { creditSequenceInProgress: false } });
    return { menu, ambience };
  };

  it('are in progress until they close, and start only once', () => {
    const { menu, ambience } = setup();
    expect(run(K1, 519, undefined)).toBe(0);
    run(K1, 518, undefined, 0, '');
    expect(run(K1, 519, undefined)).toBe(1);
    expect(menu.blackBackdrop.visible).toBe(true);
    expect(menu.musicResRef).toBe('');
    expect(ambience.stop).toHaveBeenCalled();
    run(K1, 518, undefined, 1, 'other');
    expect(GameMenu.prototype.open).toHaveBeenCalledTimes(1);
    expect(menu.musicResRef).toBe('');

    menu.close();
    expect(run(K1, 519, undefined)).toBe(0);
    expect(menu.blackBackdrop.visible).toBe(false);
    expect([menu.keepsGameSound, menu.musicResRef]).toEqual([false, 'credits']);
  });

  it('leave the game showing when asked to', () => {
    const { menu } = setup();
    run(K1, 518, undefined, 1);
    expect(menu.blackBackdrop).toBeUndefined();
  });

  it('let the area music play on, as other menus do not', () => {
    const { menu } = setup();
    jest.spyOn(MenuManager, 'Resize').mockImplementation(() => undefined);
    const mode = jest.spyOn(AudioEngine, 'SetSoundMode').mockImplementation(() => undefined);
    const active = MenuManager.activeMenus, tip = MenuManager.MenuToolTip;
    MenuManager.MenuToolTip = { hide(){}, setRenderOrderBias(){} } as any;
    try{
      state.Mode = EngineMode.INGAME;
      MenuManager.activeMenus = [];
      menu.keepsGameSound = true;
      MenuManager.Add(menu);
      expect(mode).not.toHaveBeenCalled();
      MenuManager.activeMenus = [];
      menu.keepsGameSound = false;
      MenuManager.Add(menu);
      expect(mode).toHaveBeenCalledTimes(1);
    }finally{
      MenuManager.activeMenus = active;
      MenuManager.MenuToolTip = tip;
    }
  });

  it('take the music name from the stack even though most scripts leave it out', () => {
    for(const actions of [K1, K2]){
      expect(actions[518].args).toHaveLength(2);
      expect(actions[518].defaults).toEqual([null, '']);
    }
  });
});
