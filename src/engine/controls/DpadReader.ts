/**
 * Where a pad reports its D-pad, and how to read it from there.
 *
 * Pads with the browser's "standard" mapping put the D-pad on buttons 12-15.
 * Pads the browser does not recognise come through with no mapping, and many
 * of those report the D-pad on an axis instead:
 *
 * - a hat axis (often axis 9 in Chrome): one value per direction, in eighths
 *   from -1 (up) clockwise to 1 (up-left), and a value outside -1..1 (such as
 *   1.29 or 3.29) when nothing is held;
 * - an X / Y axis pair (often axes 6 and 7, mostly Firefox and Linux): -1, 0
 *   or 1 on each axis.
 *
 * The reader watches the raw values to find which of these the pad uses, so
 * it works by behaviour rather than by controller name.
 *
 * @file DpadReader.ts
 */

export interface DpadState {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
}

export type DpadSource =
  | { kind: 'buttons' }
  | { kind: 'hat'; axis: number }
  | { kind: 'axes'; xAxis: number; yAxis: number };

/** Raw button index of each D-pad direction; -1 when the pad has none. */
export interface DpadButtons { up: number; down: number; left: number; right: number; }

/** Standard-mapping D-pad button indices. */
export const DPAD_BUTTONS: DpadButtons = { up: 12, down: 13, left: 14, right: 15 };

/** Axes before this index are sticks and triggers, never a hat. */
const FIRST_HAT_AXIS = 4;
/** X / Y axis pair used for the D-pad by pads that report it on two axes. */
export const DPAD_AXIS_PAIR = { xAxis: 6, yAxis: 7 } as const;

const NO_DIRECTION: DpadState = { up: false, down: false, left: false, right: false };

/** Hat steps clockwise from up: up, up-right, right, down-right, down, down-left, left, up-left. */
const HAT_STEPS: DpadState[] = [
  { up: true, down: false, left: false, right: false },
  { up: true, down: false, left: false, right: true },
  { up: false, down: false, left: false, right: true },
  { up: false, down: true, left: false, right: true },
  { up: false, down: true, left: false, right: false },
  { up: false, down: true, left: true, right: false },
  { up: false, down: false, left: true, right: false },
  { up: true, down: false, left: true, right: false },
];

/**
 * Hat step 0-7 for a hat axis value, or -1 when it is not on a step (nothing
 * held). Steps are 2/7 apart starting at -1.
 */
export function hatStep(value: number): number {
  if(!Number.isFinite(value)) return -1;
  const step = (value + 1) * 3.5;
  const nearest = Math.round(step);
  if(nearest < 0 || nearest > 7 || Math.abs(step - nearest) > 0.25) return -1;
  return nearest;
}

/** Directions held for a hat axis value. */
export function hatDirection(value: number): DpadState {
  const step = hatStep(value);
  return step < 0 ? { ...NO_DIRECTION } : { ...HAT_STEPS[step] };
}

const HAT_STEP_NAMES = ['up', 'up-right', 'right', 'down-right', 'down', 'down-left', 'left', 'up-left'];

/** "up-left", or "neutral" when nothing is held. */
export function hatStepName(value: number): string {
  const step = hatStep(value);
  return step < 0 ? 'neutral' : HAT_STEP_NAMES[step];
}

/** A hat's resting value: outside -1..1 but not wildly so. */
function isHatRest(value: number): boolean {
  const mag = Math.abs(value);
  return Number.isFinite(value) && mag > 1.05 && mag < 5;
}

function isDigital(value: number): boolean {
  return Number.isFinite(value) && (Math.abs(value) < 0.01 || Math.abs(Math.abs(value) - 1) < 0.01);
}

function padKey(pad: Gamepad): string {
  return `${pad.index}|${pad.id}|${pad.mapping}|${pad.axes.length}`;
}

/**
 * Finds and reads one pad's D-pad. Keep one reader per pad; it resets itself
 * when a different pad is passed in.
 */
export class DpadReader {
  #key = '';
  /** Axes seen at a hat's resting value. */
  #hatAxes = new Set<number>();
  /** Axis pair 6/7 has rested at 0 and only ever read -1, 0 or 1. */
  #pairSeenAtRest = false;
  #pairRuledOut = false;

  /** Forget what was learned about the previous pad. */
  reset(){
    this.#key = '';
    this.#hatAxes.clear();
    this.#pairSeenAtRest = false;
    this.#pairRuledOut = false;
  }

  /** Look at this frame's raw values and return where the D-pad is. */
  observe(pad: Gamepad): DpadSource {
    const key = padKey(pad);
    if(key !== this.#key){
      this.reset();
      this.#key = key;
    }
    if(pad.mapping === 'standard') return { kind: 'buttons' };

    const axes = pad.axes || [];
    for(let i = FIRST_HAT_AXIS; i < axes.length; i++){
      if(isHatRest(axes[i])) this.#hatAxes.add(i);
    }
    if(this.#hatAxes.size){
      return { kind: 'hat', axis: Math.min(...this.#hatAxes) };
    }

    const { xAxis, yAxis } = DPAD_AXIS_PAIR;
    if(axes.length > yAxis && !this.#pairRuledOut){
      const x = axes[xAxis], y = axes[yAxis];
      if(!isDigital(x) || !isDigital(y)){
        this.#pairRuledOut = true;
      }else if(Math.abs(x) < 0.01 && Math.abs(y) < 0.01){
        this.#pairSeenAtRest = true;
      }
      if(this.#pairSeenAtRest && !this.#pairRuledOut){
        return { kind: 'axes', xAxis, yAxis };
      }
    }
    return { kind: 'buttons' };
  }

  /** Find the D-pad source for this frame and read which directions are held. */
  read(pad: Gamepad, buttons: DpadButtons = DPAD_BUTTONS): { source: DpadSource; state: DpadState } {
    const source = this.observe(pad);
    return { source, state: readDpad(pad, source, buttons) };
  }
}

/** Directions held on `pad` when its D-pad is at `source`. */
export function readDpad(pad: Gamepad, source: DpadSource, dpadButtons: DpadButtons = DPAD_BUTTONS): DpadState {
  if(source.kind === 'hat'){
    return hatDirection(pad.axes[source.axis]);
  }
  const held = (i: number) => i >= 0 && !!pad.buttons[i]?.pressed;
  const buttons: DpadState = {
    up: held(dpadButtons.up),
    down: held(dpadButtons.down),
    left: held(dpadButtons.left),
    right: held(dpadButtons.right),
  };
  if(source.kind === 'axes'){
    // An idle axis pair also looks like this, so buttons 12-15 still count.
    const x = pad.axes[source.xAxis] ?? 0;
    const y = pad.axes[source.yAxis] ?? 0;
    return {
      up: buttons.up || y < -0.5,
      down: buttons.down || y > 0.5,
      left: buttons.left || x < -0.5,
      right: buttons.right || x > 0.5,
    };
  }
  return buttons;
}

/** Short text for the debug panel. */
export function describeDpadSource(source: DpadSource): string {
  if(source.kind === 'hat') return `hat on axis ${source.axis}`;
  if(source.kind === 'axes') return `axes ${source.xAxis} / ${source.yAxis} (and buttons 12-15)`;
  return 'buttons 12-15';
}
