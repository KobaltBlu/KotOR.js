import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { Vector3 } from '@math';
import { EditorOrbitControls, OrbitAction, FLY_SPEED_MAX } from '@apps/forge/controls/EditorOrbitControls';

type Listener = (event: any) => void;

/** A minimal event target: listeners by type, capture ones first. */
function eventTarget() {
  const listeners: { type: string; fn: Listener; capture: boolean }[] = [];
  return {
    addEventListener: (type: string, fn: Listener, options?: boolean | { capture?: boolean }): void => {
      listeners.push({ type, fn, capture: options === true || (typeof options === 'object' && !!options?.capture) });
    },
    removeEventListener: (type: string, fn: Listener, options?: boolean | { capture?: boolean }): void => {
      const capture = options === true || (typeof options === 'object' && !!options?.capture);
      const i = listeners.findIndex((l) => l.type === type && l.fn === fn && l.capture === capture);
      if (i >= 0) listeners.splice(i, 1);
    },
    /** Dispatch: capture listeners first; stopPropagation keeps the rest from running. */
    fire(type: string, init: Record<string, unknown> = {}) {
      let stopped = false;
      const event = { type, ...init, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { stopped = true; } };
      const ordered = [...listeners.filter((l) => l.type === type && l.capture), ...listeners.filter((l) => l.type === type && !l.capture)];
      for (const l of ordered) {
        l.fn(event);
        if (stopped) break;
      }
      return { event, stopped };
    },
    count: (type: string): number => listeners.filter((l) => l.type === type).length,
  };
}

let win: ReturnType<typeof eventTarget>;
beforeEach(() => {
  win = eventTarget();
  (globalThis as any).window = win;
});
afterEach(() => {
  delete (globalThis as any).window;
});

function setup() {
  const el = eventTarget();
  const element = Object.assign(el, { clientWidth: 800, clientHeight: 600, style: {} as Record<string, string> }) as unknown as HTMLElement & typeof el;
  // Camera at the origin's south, looking north (+Y), Z up.
  const camera = {
    position: new Vector3(0, -10, 0),
    up: new Vector3(0, 0, 1),
    matrix: { elements: [1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1] },
    lookAt: (): void => undefined,
    updateMatrix: (): void => undefined,
    isPerspectiveCamera: true,
    fov: 50,
  };
  const controls = new EditorOrbitControls(camera, element);
  controls.enableFly = true;
  controls.mouseButtons.RIGHT = OrbitAction.FLY;
  const press = (x = 100, y = 100, extra: Record<string, unknown> = {}) =>
    element.fire('pointerdown', { button: 2, pointerId: 1, clientX: x, clientY: y, shiftKey: false, ...extra });
  const move = (x: number, y: number, extra: Record<string, unknown> = {}) =>
    element.fire('pointermove', { pointerId: 1, clientX: x, clientY: y, shiftKey: false, ...extra });
  const release = () => element.fire('pointerup', { pointerId: 1 });
  const key = (type: 'keydown' | 'keyup', code: string, extra: Record<string, unknown> = {}) =>
    win.fire(type, { code, key: code.replace('Key', '').toLowerCase(), shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...extra });
  return { camera, controls, element, press, move, release, key };
}

describe('EditorOrbitControls fly', () => {
  it('flies forward with W, moving the camera and its target together', () => {
    const { camera, controls, press, key, release } = setup();
    press();
    expect(controls.flying).toBe(true);
    key('keydown', 'KeyW');
    controls.update(0.5);
    expect(camera.position.y).toBeCloseTo(-10 + controls.flySpeed * 0.1, 5); // a long frame is capped at 0.1s
    controls.update(0.05);
    expect(camera.position.y).toBeCloseTo(-10 + controls.flySpeed * 0.15, 5);
    expect(controls.target.y - camera.position.y).toBeCloseTo(10, 5);
    key('keyup', 'KeyW');
    release();
    expect(controls.flying).toBe(false);
  });

  it('strafes with A/D and rises with E', () => {
    const { camera, controls, press, key } = setup();
    press();
    key('keydown', 'KeyD');
    controls.update(0.1);
    expect(camera.position.x).toBeGreaterThan(0);
    key('keyup', 'KeyD');
    key('keydown', 'KeyE');
    const z = camera.position.z;
    controls.update(0.1);
    expect(camera.position.z).toBeGreaterThan(z);
  });

  it('goes faster with Shift', () => {
    const { camera, controls, press, key } = setup();
    press();
    key('keydown', 'KeyW', { shiftKey: true });
    controls.update(0.1);
    expect(camera.position.y).toBeCloseTo(-10 + controls.flySpeed * 3 * 0.1, 5);
  });

  it('turns the view in place with the mouse', () => {
    const { camera, controls, press, move } = setup();
    press(100, 100);
    move(200, 100); // drag right: turn right (towards +X)
    controls.update(0.016);
    expect(camera.position.x).toBeCloseTo(0, 5);
    expect(camera.position.y).toBeCloseTo(-10, 5);
    expect(controls.target.x).toBeGreaterThan(0);
    move(200, 50); // drag up: look up
    controls.update(0.016);
    expect(controls.target.z).toBeGreaterThan(0);
    expect(controls.target.distanceTo(camera.position as Vector3)).toBeCloseTo(10, 4);
  });

  it('swallows fly keys while flying, so editor shortcuts do not run', () => {
    const { press, key, release } = setup();
    let toolKey = 0;
    win.addEventListener('keydown', () => { toolKey++; });
    press();
    expect(key('keydown', 'KeyW').stopped).toBe(true);
    expect(key('keydown', 'KeyF').stopped).toBe(false);
    release();
    expect(key('keydown', 'KeyW').stopped).toBe(false);
    expect(toolKey).toBe(2); // F while flying, and W after
    expect(win.count('keydown')).toBe(1); // the fly listener is gone
  });

  it('counts a still press as a click, and a drag or a key as a fly', () => {
    const { controls, press, move, release, key } = setup();
    press(100, 100); move(102, 101); release();
    expect(controls.flew).toBe(false);
    press(100, 100); move(130, 100); release();
    expect(controls.flew).toBe(true);
    press(100, 100); key('keydown', 'KeyS'); key('keyup', 'KeyS'); release();
    expect(controls.flew).toBe(true);
  });

  it('sets the speed with the wheel while flying, within limits', () => {
    const { controls, element, press } = setup();
    let changes = 0;
    controls.onFlyChange = () => { changes++; };
    press();
    const start = controls.flySpeed;
    element.fire('wheel', { deltaY: -100 });
    expect(controls.flySpeed).toBeCloseTo(start * 1.25, 5);
    for (let i = 0; i < 100; i++) element.fire('wheel', { deltaY: -100 });
    expect(controls.flySpeed).toBe(FLY_SPEED_MAX);
    expect(changes).toBeGreaterThan(1);
  });

  it('pans instead where flying is off or the view cannot rotate', () => {
    const { camera, controls, press, move, release } = setup();
    controls.enableFly = false;
    press(100, 100); move(150, 100);
    expect(controls.flying).toBe(false);
    controls.update(0.016);
    expect(camera.position.x).not.toBeCloseTo(0, 3);
    release();

    controls.enableFly = true;
    controls.enableRotate = false;
    press(100, 100);
    expect(controls.flying).toBe(false);
  });
});
