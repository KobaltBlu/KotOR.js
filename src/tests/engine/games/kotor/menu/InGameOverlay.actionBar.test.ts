/**
 * The HUD's action slots, action queue, description box and party portraits.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));
import '@engine/module';
import { GameState } from '@engine/runtime/GameState';
import { GameMenu } from '@engine/gui/GameMenu';
import { TextureLoader } from '@engine/loaders';
import { Mouse } from '@engine/controls/Mouse';
import { ActionMenuManager } from '@engine/menu/ActionMenuManager';
import { CombatRound } from '@engine/combat/CombatRound';
import { CreatureStance } from '@engine/enums/engine/CreatureStance';
import { KeyMapAction } from '@core/enums/controls/KeyMapAction';
import { getQueuedOrders, partyPortraitFor } from '@engine/games/ingameOverlay';
import { CombatMessage, combatMessageLine } from '@engine/combat/combatMessages';
import { InGameOverlay } from '@engine/games/kotor/menu/InGameOverlay';
import { InGameOverlay as TSL_InGameOverlay } from '@engine/games/tsl/menu/InGameOverlay';

const gs = GameState as any;

const control = (over: any = {}): any => ({
  extent: { left: 0, top: 0, width: 30, height: 30 }, borderAlpha: 1, clickSound: 'gui_click', opacity: 1, fill: '', help: '',
  text: { text: '', material: { uniforms: { opacity: { value: 1 } } } },
  widget: { rotation: { z: 0 } }, listeners: [] as any[],
  show(){}, hide(){}, recalculate(){}, resizeControl(){}, updateTextGeometry(){}, setProgress(){}, setFillTexture(){},
  isVisible: () => true, hitCheckMouse: () => false,
  setText(text: string){ this.text.text = text; },
  getIdealHeight(){ return this.extent.height; },
  getFillTextureName(){ return this.fill; },
  setFillTextureName(name: string){ this.fill = name; },
  clearFillTexture(){ this.fill = ''; },
  setChromeOpacity(value: number){ this.opacity = value; },
  setKeymapAction(key: any){ this.key = key; return this; },
  setTooltipText(text: string){ this.help = text; return this; },
  setBorderColor(...c: number[]){ this.frame = c; },
  addEventListener(_: string, fn: any){ this.listeners.push(fn); },
  click(){ this.listeners.forEach((fn: any) => fn({ stopPropagation(){} })); },
  ...over,
});

let hud: any;
let controls: Record<string, any>;

const make = (Type: any) => {
  controls = {};
  for(const kind of ['TARGET', 'ACTION']) for(let i = 0; i < 6; i++){
    for(const name of [`BTN_${kind}${i}`, `LBL_${kind}${i}`, `BTN_${kind}UP${i}`, `BTN_${kind}DOWN${i}`]) controls[name] = control();
  }
  for(let i = 0; i < 4; i++) controls['LBL_QUEUE' + i] = control();
  hud = new Type();
  Object.assign(hud, controls, { mobileHud: undefined, getControlByName: (name: string) => controls[name] });
};

beforeEach(() => {
  gs.ActionMenuManager = ActionMenuManager;
  gs.FeedbackMessageManager = { getTargetText: (): string | undefined => undefined };
  gs.TLKManager = { GetStringById: (id: number) => ({ Value: 'text' + id }) };
  ActionMenuManager.InitActionMenuPanels();
  ActionMenuManager.slotBlinks.clear();
  ActionMenuManager.oPC = { isDead: () => false } as any;
  make(InGameOverlay);
});

describe('action slots', () => {
  it('dims the frame of a slot with nothing in it', () => {
    ActionMenuManager.ActionPanels.targetPanels[0].addAction({ id: 1, icon: 'a' } as any);
    hud.UpdateTargetUIIcon(0);
    hud.UpdateTargetUIIcon(1);
    hud.UpdateSelfUIIcon(0);
    expect([controls.BTN_TARGET0.borderAlpha, controls.BTN_TARGET1.borderAlpha, controls.BTN_ACTION0.borderAlpha]).toEqual([1, 0.5, 0.5]);
  });

  it('greys the target actions while the leader is down, and leaves them clickable', () => {
    ActionMenuManager.ActionPanels.targetPanels[0].addAction({ id: 1, icon: 'a' } as any);
    hud.UpdateTargetUIIcon(0);
    expect(controls.LBL_TARGET0.opacity).toBe(1);
    ActionMenuManager.oPC = { isDead: () => true } as any;
    hud.UpdateTargetUIIcon(0);
    expect(controls.LBL_TARGET0.opacity).toBe(0.25);
    expect(controls.LBL_TARGET0.disableSelection).toBe(false);
  });

  it('shows the blink of a used slot', () => {
    ActionMenuManager.ActionPanels.targetPanels[0].addAction({ id: 1, icon: 'a' } as any);
    ActionMenuManager.slotBlinks.set('target0', { icon: 'a', elapsed: 0.05 });
    hud.UpdateTargetUIIcon(0);
    expect(controls.LBL_TARGET0.opacity).toBeCloseTo(0.5);
  });

  it('puts hover help on the icons and arrows, which make their own sounds', () => {
    hud.setSlotTooltips({ up: 1, down: 2, self: [3, 4, 5, 6, 7], target: [8] });
    expect([controls.LBL_ACTION0.help, controls.LBL_ACTION0.key]).toEqual(['text3', KeyMapAction.PersonalPowerAct]);
    expect([controls.LBL_ACTION4.help, controls.LBL_ACTION4.key]).toEqual(['text7', undefined]);
    expect([controls.LBL_TARGET0.help, controls.LBL_TARGET0.key]).toEqual(['text8', KeyMapAction.TargetLeftAct]);
    expect([controls.BTN_TARGETUP0.help, controls.BTN_ACTIONDOWN4.help]).toEqual(['text1', 'text2']);
    expect(controls.BTN_ACTION0.help).toBe('');
    expect([controls.LBL_ACTION0.clickSound, controls.BTN_TARGETUP0.clickSound]).toEqual(['', '']);
  });
});

describe('target bar colours', () => {
  const look = (hostile: boolean, poisoned: boolean) => {
    const selected = { getName: () => 'x', getHP: () => 1, getMaxHP: () => 2, isPoisoned: () => poisoned };
    gs.CursorManager = { selectedObject: selected, isReticleHostile: () => hostile };
    Object.assign(hud, {
      LBL_NAME: control(), LBL_NAMEBG: control(), LBL_HEALTHBG: control(), PB_HEALTH: hud.PB_HEALTH ?? control(),
      tGuiPanel: { getPanelLocalMouse: () => ({ x: -1, y: -1 }) },
      _canShowTargetUI: () => true, getTargetMenuPoint: () => ({ x: 0, y: 0 }), getReticleScreenPoint: () => ({ x: 0, y: 0 }),
      updateArrow(){}, positionTargetMenu: (p: any) => p,
      targetMenuLayout: { menuWidth: 200, healthGap: 2, actionGap: 12, healthHeight: 8, actionButtonHeight: 59 },
    });
    hud.UpdateTargetUIPanels(0.1);
    return [hud.PB_HEALTH.fill, controls.BTN_TARGET0.fill, controls.BTN_TARGET2.fill];
  };

  it('follow the target, and the health bar shows poison', () => {
    expect(look(true, false)).toEqual(['enemy_bar', 'lbl_miscroll_h', 'lbl_miscroll_h']);
    expect(look(false, false)).toEqual(['friend_bar', 'lbl_miscroll_f', 'lbl_miscroll_f']);
    expect(look(true, true)).toEqual(['poison_bar', 'lbl_miscroll_h', 'lbl_miscroll_h']);
  });
});

describe('action queue', () => {
  const order = (icon: string) => ({ iconResRef: icon });
  const pc = (action: any, waiting: any[], roundStarted = false, stance = CreatureStance.NONE): any =>
    ({ stance, combatRound: { action, scheduledActionList: waiting, roundStarted } });

  it('leaves no gap without a current order, and lights the first once its round has begun', () => {
    expect(getQueuedOrders(pc(undefined, [order('a'), order('b')]))).toEqual([{ icon: 'a', opacity: 0.25 }, { icon: 'b', opacity: 1 }]);
    expect(getQueuedOrders(pc(order('c'), [order('a')])).map((o) => o.opacity)).toEqual([0.25, 1]);
    expect(getQueuedOrders(pc(order('c'), [order('a')], true)).map((o) => [o.icon, o.opacity])).toEqual([['c', 1], ['a', 1]]);
    expect(getQueuedOrders(pc(order('1'), ['2', '3', '4', '5'].map(order)))).toHaveLength(4);
  });

  it('shows the defensive stance as the current order', () => {
    expect(getQueuedOrders(pc(undefined, [order('a')], true, CreatureStance.TOTAL_DEFENSE)).map((o) => o.icon)).toEqual(['i_stancedef', 'a']);
  });

  it('gives equipping and unequipping in combat their icons', () => {
    const round = new CombatRound({ id: 1, combatData: {} } as any);
    round.addEquipAction({ id: 2 } as any, 1);
    expect(round.scheduledActionList.map((action) => action.iconResRef)).toEqual(['i_equip']);
    round.addUnequipAction({ id: 2 } as any);
    // Unequipping goes ahead of equipping.
    expect(round.scheduledActionList.map((action) => action.iconResRef)).toEqual(['i_unequip', 'i_equip']);
  });

  it.each([['KotOR', InGameOverlay], ['TSL', TSL_InGameOverlay]])('%s: only shows the orders; Shift and a click on a slot clears them first', async (_name, Type) => {
    // Any control the setup touches, answering whatever it is asked.
    const anything = (known: any = {}): any => {
      const self: any = new Proxy(function(){} as any, {
        get: (_t, key) => key === 'then' || typeof key === 'symbol' ? undefined : key in known ? known[key] : (known[key] = anything()),
        set: (_t, key, value) => { known[key] = value; return true; },
        apply: () => self,
      });
      return self;
    };
    jest.spyOn(GameMenu.prototype, 'menuControlInitializer').mockResolvedValue(undefined as never);
    jest.spyOn(TextureLoader, 'Load').mockResolvedValue(undefined as never);
    make(Type);
    const byName = (name: string) => controls[name] ??= anything();
    const set = new Proxy(hud, { get: (target, key) => typeof key === 'string' && target[key] === undefined && /^(BTN|LBL|TB|PB|LB)_/.test(key) ? byName(key) : Reflect.get(target, key) });
    Object.assign(hud, { getControlByName: byName, tGuiPanel: anything(), xboxHud: anything(), recalculatePosition(){}, hideCombatUI(){}, manager: anything() });
    gs.TLKManager.TLKStrings = new Proxy({}, { get: () => ({ Value: '' }) });
    await set.menuControlInitializer();
    expect([0, 1, 2, 3].map((i) => controls['LBL_QUEUE' + i].listeners.length)).toEqual([0, 0, 0, 0]);

    const done: string[] = [];
    hud.onClearAllButtonPressed = () => done.push('clear');
    jest.spyOn(ActionMenuManager, 'onTargetMenuAction').mockImplementation((i) => { done.push('target' + i); });
    jest.spyOn(ActionMenuManager, 'onSelfMenuAction').mockImplementation((i) => { done.push('self' + i); });
    controls.LBL_TARGET1.click();
    Mouse.shiftKey = true;
    controls.LBL_TARGET1.click();
    controls.LBL_ACTION2.click();
    Mouse.shiftKey = false;
    jest.restoreAllMocks();
    expect(done).toEqual(['target1', 'clear', 'target1', 'clear', 'self2']);
  });

  it('is drawn with its icons and brightness', () => {
    hud.drawActionQueue(pc(undefined, [order('a'), order('b')]));
    expect([0, 1, 2].map((i) => controls['LBL_QUEUE' + i].fill)).toEqual(['a', 'b', '']);
    expect(controls.LBL_QUEUE0.opacity).toBe(0.25);
  });

  it('clearing everything also clears the feedback line and a held message', () => {
    gs.PartyManager = { getCurrentPlayer: (): any => undefined };
    ActionMenuManager.showFeedback(5, 5);
    combatMessageLine.message = CombatMessage.Blocked;
    combatMessageLine.holdTimer = 2;
    hud.onClearAllButtonPressed();
    expect([ActionMenuManager.feedbackTimer, ActionMenuManager.feedbackStrRef]).toEqual([0, -1]);
    expect(combatMessageLine.holdTimer).toBe(-1);
  });
});

it('the description grows upward with its text and fades with the feedback', () => {
  hud.LBL_ACTIONDESC = control({ extent: { left: 0, top: 682, width: 200, height: 23 }, getIdealHeight: () => 41 });
  hud.LBL_ACTIONDESCBG = control({ extent: { left: 0, top: 680, width: 210, height: 26 } });
  ActionMenuManager.showFeedback(7, 1.25);
  hud.UpdateActionDescription();
  expect(hud.LBL_ACTIONDESC.text.text).toBe('text7');
  expect(hud.LBL_ACTIONDESC.extent).toMatchObject({ top: 664, height: 41 });
  expect(hud.LBL_ACTIONDESCBG.extent).toMatchObject({ top: 665, height: 41, width: 210 });
  expect(hud.LBL_ACTIONDESC.text.material.uniforms.opacity.value).toBeCloseTo(0.5);
});

describe.each([['KotOR', InGameOverlay], ['TSL', TSL_InGameOverlay]])('%s: portraits', (_name, Type) => {
  const member = (dead = false) => ({ isDead: () => dead });
  let lead: jest.Mock;
  const click = (portrait: number, party: any[]) => {
    lead = jest.fn();
    gs.PartyManager = { party, SwitchLeaderAtIndex: lead };
    make(Type);
    return hud.leadFromPortrait(portrait);
  };

  it('puts the second member at portrait 2 and the third at 3, or a lone companion at 3', () => {
    expect([0, 1, 2].map((i) => partyPortraitFor(i, 3))).toEqual([1, 2, 3]);
    expect([0, 1].map((i) => partyPortraitFor(i, 2))).toEqual([1, 3]);
  });

  it('gives the lead to the companion shown there', () => {
    click(2, [member(), member(), member()]);
    expect(lead).toHaveBeenCalledWith(1);
    click(3, [member(), member(), member()]);
    expect(lead).toHaveBeenCalledWith(2);
    click(3, [member(), member()]);
    expect(lead).toHaveBeenCalledWith(1);
  });

  it('does nothing for a companion who is down or absent', () => {
    expect(click(2, [member(), member(true), member()])).toBe(false);
    expect(click(3, [member()])).toBe(false);
    expect(lead).not.toHaveBeenCalled();
  });
});
