import { GamePad, radialDeadZone } from "@engine/controls/GamePad";
import { detectPadFamily, glyphName, resolvePadFamily, type PadButton, type PadFamily } from "@engine/controls/gamepadGlyphs";
import { GameState } from "@engine/runtime/GameState";
import { AnalogInput } from "@engine/controls/AnalogInput";
import { KeyInput } from "@engine/controls/KeyInput";
import { describeDpadSource, DpadReader, hatStepName, type DpadSource, type DpadState } from "@engine/controls/DpadReader";
import { describePadLayout, padLayout, slotOfButton } from "@engine/controls/padLayout";

/**
 * Debug helpers for game controllers: what the browser reports, what the
 * engine reads from it after dead zones, and the prompt / glyph settings.
 * Used by the debug console panel and the `pad*` console commands.
 *
 * @file gamepadDebug.ts
 */

export const INI_CONTROLLER_GLYPHS = 'Game Options.Controller Glyphs';
export const INI_CONTROLLER_PROMPTS = 'Game Options.Controller Prompts';

/** Standard-layout button index → symbol key. Index 16 is the home button. */
export const STANDARD_BUTTONS: (PadButton | 'home')[] = [
  'a', 'b', 'x', 'y',
  'lb', 'rb', 'lt', 'rt',
  'back', 'start',
  'ls', 'rs',
  'dpad_up', 'dpad_down', 'dpad_left', 'dpad_right',
  'home',
];

export interface PadButtonState {
  index: number;
  name: string;
  pressed: boolean;
  value: number;
  /** What the game does with this button, or '' when it is unused. */
  action: string;
}

export interface PadAxisState {
  index: number;
  value: number;
  /** What the game does with this axis, or '' when it is unused. */
  action: string;
  /** For the D-pad hat axis: the direction its value means. */
  hat?: string;
}

/**
 * What each pad input does in game, by `GamePad` field. The button / axis
 * index comes from the live `GamePad` mapping, so this stays right if the
 * indices change.
 */
export const PAD_INPUT_ACTIONS: Record<string, string> = {
  button_a: 'Confirm / default action',
  button_b: 'Cancel / back',
  button_x: 'Change character',
  button_y: 'Quick menu / skip movie',
  button_bumper_l: 'Previous target / menu tab',
  button_bumper_r: 'Next target / menu tab',
  trigger_l: 'Previous target',
  trigger_r: 'Next target',
  button_back: 'Options menu',
  button_start: 'Pause',
  stick_l: 'Flourish weapon',
  stick_r: 'Free look',
  button_d_up: 'D-pad up (action menu, menus)',
  button_d_down: 'D-pad down (action menu, menus)',
  button_d_left: 'D-pad left (action menu, menus)',
  button_d_right: 'D-pad right (action menu, menus)',
  stick_l_x: 'Move: left stick X',
  stick_l_y: 'Move: left stick Y',
  stick_r_x: 'Camera: right stick X',
  stick_r_y: 'Camera: right stick Y',
};

const DPAD_FIELDS = ['button_d_up', 'button_d_down', 'button_d_left', 'button_d_right'];

export interface PadInputActions {
  buttons: Map<number, string>;
  axes: Map<number, string>;
}

/**
 * Which game action each button and axis index drives, for a pad whose D-pad
 * is at `dpadSource`.
 */
export function padInputActions(gamePad: GamePad, dpadSource: DpadSource = { kind: 'buttons' }): PadInputActions {
  const buttons = new Map<number, string>();
  const axes = new Map<number, string>();
  const add = (map: Map<number, string>, index: number, action: string) => {
    if(index < 0) return;
    map.set(index, map.has(index) ? `${map.get(index)}; ${action}` : action);
  };
  for(const [field, action] of Object.entries(PAD_INPUT_ACTIONS)){
    const input = (gamePad as any)[field];
    const isDpad = DPAD_FIELDS.includes(field);
    if(isDpad && dpadSource.kind === 'hat') continue;
    if(input instanceof AnalogInput){
      if(input.axes) add(axes, input.axesIndex, action);
      else add(buttons, input.buttonIndex, action);
    }else if(input instanceof KeyInput){
      add(buttons, input.buttonIndex, action);
    }
  }
  if(dpadSource.kind === 'hat'){
    add(axes, dpadSource.axis, 'D-pad (hat)');
  }else if(dpadSource.kind === 'axes'){
    add(axes, dpadSource.xAxis, 'D-pad left / right');
    add(axes, dpadSource.yAxis, 'D-pad up / down');
  }
  return { buttons, axes };
}

export type PadInputEvent =
  | { kind: 'press' | 'release'; index: number; value: number; action: string }
  | { kind: 'axis'; index: number; value: number; action: string; hat?: string };

/** Axis moves smaller than this since the last logged value are not logged. */
export const AXIS_LOG_STEP = 0.2;

/**
 * Button presses / releases and axis moves between two readings. `prevAxes`
 * holds the last logged axis values; the returned `axes` is the new baseline.
 */
export function diffPadInputs(
  prevPressed: boolean[] | undefined,
  prevAxes: number[] | undefined,
  buttons: PadButtonState[],
  axisStates: PadAxisState[],
  step: number = AXIS_LOG_STEP,
): { events: PadInputEvent[]; axes: number[] } {
  const events: PadInputEvent[] = [];
  for(const b of buttons){
    const was = !!prevPressed?.[b.index];
    if(b.pressed !== was){
      events.push({ kind: b.pressed ? 'press' : 'release', index: b.index, value: b.value, action: b.action });
    }
  }
  const axes = axisStates.map((a) => a.value);
  for(const a of axisStates){
    const last = prevAxes?.[a.index];
    if(last === undefined){
      continue;
    }
    const moved = a.hat !== undefined
      ? hatStepName(last) !== a.hat
      : Math.abs(a.value - last) >= step || (a.value === 0) !== (last === 0);
    if(moved){
      events.push({ kind: 'axis', index: a.index, value: a.value, action: a.action, hat: a.hat });
    }else{
      axes[a.index] = last;
    }
  }
  return { events, axes };
}

export interface PadDebugInfo {
  index: number;
  id: string;
  mapping: string;
  connected: boolean;
  active: boolean;
  family: PadFamily;
  buttonCount: number;
  axisCount: number;
  canRumble: boolean;
}

export interface ActivePadDebugState extends PadDebugInfo {
  /** Family after the glyph setting is applied. */
  shownFamily: PadFamily;
  buttons: PadButtonState[];
  axes: number[];
  leftStick: { x: number; y: number };
  rightStick: { x: number; y: number };
  leftTrigger: number;
  rightTrigger: number;
  /** Every axis with what the game does with it. */
  axisStates: PadAxisState[];
  /** Where the game reads the D-pad from on this pad. */
  dpadSource: DpadSource;
  dpadSourceText: string;
  /** How the pad's buttons are laid out (standard or Switch-style). */
  layoutText: string;
  /** D-pad directions the game currently sees as held. */
  dpadHeld: DpadState;
}

export interface GamepadDebugSnapshot {
  supported: boolean;
  pads: PadDebugInfo[];
  active?: ActivePadDebugState;
  glyphOverride: number;
  promptsEnabled: boolean;
  /** Family of the simulated pad, or undefined when it is off. */
  simulatedFamily?: PadFamily;
  /** The pad is the current input (software cursor hidden, prompts shown). */
  padIsActiveInput: boolean;
}

/** Real pads the browser reports, plus the simulated one while it is on. */
function listPads(): Gamepad[] {
  const real = typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function'
    ? Array.from(navigator.getGamepads() || []).filter((p): p is Gamepad => !!p && p.connected)
    : [];
  return GamePad.simulatedFamily ? [...real, GamePad.getSimulatedPad()] : real;
}

/** D-pad detection for pads the game is not reading yet (debug view only). */
const debugDpadReader = new DpadReader();
let debugGamePad: GamePad | undefined;

function canRumble(pad: Gamepad): boolean {
  return typeof (pad as any).vibrationActuator?.playEffect === 'function';
}

export function getGlyphOverride(): number {
  const raw = Number(GameState.iniConfig?.getProperty?.(INI_CONTROLLER_GLYPHS));
  return raw === 1 || raw === 2 || raw === 3 ? raw : 0;
}

export function getPromptsEnabled(): boolean {
  const raw = GameState.iniConfig?.getProperty?.(INI_CONTROLLER_PROMPTS);
  return raw === undefined || raw === null || raw === '' || Number(raw) !== 0;
}

/** Button name for a standard-layout index, in the given family's terms. */
export function padButtonName(index: number, family: PadFamily, padId?: string): string {
  const key = STANDARD_BUTTONS[index];
  if(!key) return `Button ${index}`;
  if(key === 'home') return family === 'playstation' ? 'PS' : family === 'nintendo' ? 'Home' : 'Guide';
  return glyphName(key, family, padId);
}

function describePad(pad: Gamepad, activeIndex: number): PadDebugInfo {
  return {
    index: pad.index,
    id: pad.id,
    mapping: pad.mapping || '(none)',
    connected: pad.connected,
    active: pad.index === activeIndex,
    family: detectPadFamily(pad.id),
    buttonCount: pad.buttons.length,
    axisCount: pad.axes.length,
    canRumble: canRumble(pad),
  };
}

/** One reading of every connected pad plus the live state of the active one. */
export function getGamepadDebugSnapshot(): GamepadDebugSnapshot {
  const supported = typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function';
  const pads = listPads();
  const activeIndex = GamePad.CurrentGamePadIndex;
  const glyphOverride = getGlyphOverride();
  const controls: any = GameState.controls;
  const snapshot: GamepadDebugSnapshot = {
    supported,
    pads: pads.map((p) => describePad(p, activeIndex)),
    glyphOverride,
    promptsEnabled: getPromptsEnabled(),
    simulatedFamily: GamePad.simulatedFamily,
    padIsActiveInput: (!!controls?.controllerHidesCursor || !!GamePad.simulatedFamily) && !controls?.touchInputActive,
  };
  const pad = pads.find((p) => p.index === activeIndex);
  if(pad){
    const shownFamily = resolvePadFamily(pad.id, glyphOverride);
    const axis = (i: number) => Number.isFinite(pad.axes[i]) ? pad.axes[i] : 0;
    // Prefer the game's own pad reader, so the panel shows what the game sees.
    const live: GamePad | undefined = controls?.gamePad instanceof GamePad && controls.gamePad.gamePad?.index === pad.index
      ? controls.gamePad
      : undefined;
    const gamePad = live ?? (debugGamePad ??= new GamePad());
    if(!live) gamePad.setGamePad(pad);
    const layout = padLayout(pad);
    const dpad = live ? { source: live.dpadSource, state: {
      up: live.button_d_up.down, down: live.button_d_down.down,
      left: live.button_d_left.down, right: live.button_d_right.down,
    } } : debugDpadReader.read(pad, gamePad.dpadButtons);
    // A button's name is known when the pad is standard or its layout is.
    const knownLayout = pad.mapping === 'standard' || layout.kind !== 'standard';
    const buttonName = (i: number) => {
      const slot = slotOfButton(layout, i);
      if(!knownLayout) return `Button ${i}`;
      if(slot < 0) return layout.kind === 'nintendo-raw' && i === 13 ? 'Capture' : `Button ${i}`;
      return padButtonName(slot, shownFamily, pad.id);
    };
    const actions = padInputActions(gamePad, dpad.source);
    snapshot.active = {
      ...describePad(pad, activeIndex),
      shownFamily,
      buttons: pad.buttons.map((b, i) => ({
        index: i,
        // Without a known layout the browser keeps the pad's own numbering,
        // so a standard name could be wrong.
        name: buttonName(i),
        pressed: !!b?.pressed,
        value: b?.value ?? 0,
        action: actions.buttons.get(i) ?? '',
      })),
      axes: pad.axes.map((_, i) => axis(i)),
      axisStates: pad.axes.map((_, i) => {
        const state: PadAxisState = { index: i, value: axis(i), action: actions.axes.get(i) ?? '' };
        if(dpad.source.kind === 'hat' && dpad.source.axis === i) state.hat = hatStepName(axis(i));
        return state;
      }),
      dpadSource: dpad.source,
      dpadSourceText: describeDpadSource(dpad.source),
      layoutText: describePadLayout(layout),
      dpadHeld: dpad.state,
      leftStick: radialDeadZone(axis(0), axis(1)),
      rightStick: radialDeadZone(axis(2), axis(3)),
      leftTrigger: pad.buttons[gamePad.trigger_l.buttonIndex]?.value ?? 0,
      rightTrigger: pad.buttons[gamePad.trigger_r.buttonIndex]?.value ?? 0,
    };
  }
  return snapshot;
}

/** Make the pad at `index` the one the game reads. Returns false if it is not connected. */
export function selectActivePad(index: number): boolean {
  const pad = listPads().find((p) => p.index === index);
  if(!pad) return false;
  // Picking a real pad turns the simulated one off, since it would win otherwise.
  if(index !== GamePad.SIMULATED_PAD_INDEX) GamePad.setSimulatedFamily(undefined);
  GamePad.CurrentGamePadIndex = pad.index;
  GamePad.CurrentGamePad = pad;
  return true;
}

/**
 * Pretend a pad of `family` is plugged in (undefined turns it off). It sends
 * no input; it only makes the game show pad prompts and button symbols.
 */
export function setSimulatedPad(family: PadFamily | undefined){
  GamePad.setSimulatedFamily(family);
}

/** 0 = follow the pad, 1 = Xbox, 2 = PlayStation, 3 = Nintendo. Saved to the ini. */
export function setGlyphOverride(value: number){
  const v = value === 1 || value === 2 || value === 3 ? value : 0;
  GameState.iniConfig?.setProperty?.(INI_CONTROLLER_GLYPHS, v);
  GameState.iniConfig?.save?.();
}

export function setPromptsEnabled(enabled: boolean){
  GameState.iniConfig?.setProperty?.(INI_CONTROLLER_PROMPTS, enabled ? 1 : 0);
  GameState.iniConfig?.save?.();
}

/**
 * Rumble the active pad. Resolves false when there is no pad or it cannot
 * rumble.
 */
export async function rumbleActivePad(durationMs: number = 400, strong: number = 1, weak: number = 1): Promise<boolean> {
  const pad = GamePad.pollActive();
  const actuator: any = pad && (pad as any).vibrationActuator;
  if(!actuator || typeof actuator.playEffect !== 'function') return false;
  const clamp = (n: number) => Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0));
  try{
    await actuator.playEffect('dual-rumble', {
      startDelay: 0,
      duration: Math.max(0, Math.min(5000, durationMs | 0)),
      strongMagnitude: clamp(strong),
      weakMagnitude: clamp(weak),
    });
    return true;
  }catch(e){
    console.warn('rumbleActivePad failed', e);
    return false;
  }
}

/** Text lines describing the pads, for the console. */
export function describeGamepadsForConsole(snapshot: GamepadDebugSnapshot = getGamepadDebugSnapshot()): string[] {
  if(!snapshot.supported) return ['Gamepad: not supported by this browser'];
  const glyphs = ['auto', 'xbox', 'playstation', 'nintendo'][snapshot.glyphOverride] ?? 'auto';
  const sim = snapshot.simulatedFamily ? `, simulating ${snapshot.simulatedFamily}` : '';
  const lines = [
    `Gamepads: ${snapshot.pads.length} connected${sim}, glyphs ${glyphs}, prompts ${snapshot.promptsEnabled ? 'on' : 'off'}, pad input ${snapshot.padIsActiveInput ? 'active' : 'idle'}`,
  ];
  if(!snapshot.pads.length){
    lines.push('  No pad seen yet. Press a button on the pad so the browser reports it.');
  }
  for(const p of snapshot.pads){
    lines.push(`  ${p.active ? '*' : ' '}[${p.index}] ${p.id} (${p.mapping}, ${p.family}, ${p.buttonCount} buttons, ${p.axisCount} axes${p.canRumble ? ', rumble' : ''})`);
  }
  const a = snapshot.active;
  if(a){
    const held = a.buttons.filter((b) => b.pressed).map((b) => b.name);
    const f = (n: number) => n.toFixed(2);
    lines.push(`  Held: ${held.length ? held.join(', ') : 'none'}`);
    lines.push(`  L (${f(a.leftStick.x)}, ${f(a.leftStick.y)})  R (${f(a.rightStick.x)}, ${f(a.rightStick.y)})  LT ${f(a.leftTrigger)}  RT ${f(a.rightTrigger)}`);
  }
  return lines;
}
