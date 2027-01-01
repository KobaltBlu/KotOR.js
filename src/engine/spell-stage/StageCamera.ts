import type { Camera } from "@gpu/scene/Camera";
import { CameraShakeManager } from "@engine/managers/CameraShakeManager";
import { Quaternion, Vector3 } from "@math";

/** Where the camera looks: between the two on the stage, at chest height. */
const BETWEEN = new Vector3(0, 0, 1.2);
const UP = new Vector3(0, 0, 1);
/** From the side, a little above: the caster on the left and the target on the right, with room for a ring on the floor around each. */
const START = { turn: 0, tilt: 0.14, distance: 7.5 };
const NEAREST = 1.5;
const FURTHEST = 14;
/** Never under the floor, nor right over their heads. */
const LOWEST = 0.02;
const HIGHEST = 1.5;
/** Radians for each pixel dragged and each press of an arrow key. */
const DRAG = 0.006;
const KEY_TURN = 0.12;
const ZOOM = 1.15;
/** Pixels that count as one notch of the wheel. */
const NOTCH = 100;
/** In a view narrower than this the camera stands back, so both still fit. */
const FULL_WIDTH = 1.4;

const clamp = (value: number, least: number, most: number) => Math.min(most, Math.max(least, value));

/** The spell stage's camera: it goes round the two of them, and nothing in the game moves it. */
export class StageCamera {
  #view = { ...START };
  #start = START;
  readonly #center = BETWEEN.clone();
  readonly #shake = new Quaternion();

  /** @param onMove Told when it was moved by hand. */
  constructor(private readonly onMove: () => void = () => {}){}

  get view(): Readonly<typeof START> { return this.#view; }

  /** Look at this place from this far, now and after a reset. */
  startAt(center: { x: number; y: number; z: number }, distance: number): void {
    this.#center.set(center.x, center.y, center.z);
    this.#start = { ...START, distance: clamp(distance, NEAREST, FURTHEST) };
    this.reset();
  }

  reset(): void {
    this.#view = { ...this.#start };
    this.onMove();
  }

  turn(turn: number, tilt: number): void {
    this.#view.turn += turn;
    this.#view.tilt = clamp(this.#view.tilt + tilt, LOWEST, HIGHEST);
    this.onMove();
  }

  /** More than 1 goes further away. */
  zoom(times: number): void {
    this.#view.distance = clamp(this.#view.distance * times, NEAREST, FURTHEST);
    this.onMove();
  }

  /** Take the camera, after the game has placed it. A shaking effect still shakes it. */
  place(camera: Camera & { aspect?: number }): void {
    const { turn, tilt, distance } = this.#view;
    if (camera === CameraShakeManager.cacheCamera) {
      this.#shake.copy(CameraShakeManager.cache.quaternion).invert().multiply(camera.quaternion);
    } else this.#shake.identity();
    const away = distance * Math.max(1, FULL_WIDTH / (camera.aspect || FULL_WIDTH));
    const flat = Math.cos(tilt) * away;
    camera.up.copy(UP);
    const { x, y, z } = this.#center;
    camera.position.set(x + Math.cos(turn) * flat, y + Math.sin(turn) * flat, z + Math.sin(tilt) * away);
    camera.lookAt(x, y, z);
    camera.quaternion.multiply(this.#shake);
    camera.updateMatrixWorld(true);
  }

  /** Let `element` move it: drag and wheel, or the arrow keys, plus, minus and Home. Returns what stops that. */
  listen(element: HTMLElement): () => void {
    let held: number | undefined;
    const down = (e: PointerEvent) => {
      if (e.button !== 0) return;
      held = e.pointerId;
      element.setPointerCapture?.(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (held === e.pointerId) this.turn(-e.movementX * DRAG, e.movementY * DRAG);
    };
    const up = (e: PointerEvent) => {
      if (held === e.pointerId) held = undefined;
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      this.zoom(ZOOM ** clamp(e.deltaMode ? Math.sign(e.deltaY) : e.deltaY / NOTCH, -2, 2));
    };
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const moves: Record<string, () => void> = {
        ArrowLeft: () => this.turn(-KEY_TURN, 0),
        ArrowRight: () => this.turn(KEY_TURN, 0),
        ArrowUp: () => this.turn(0, KEY_TURN),
        ArrowDown: () => this.turn(0, -KEY_TURN),
        '+': () => this.zoom(1 / ZOOM),
        '=': () => this.zoom(1 / ZOOM),
        '-': () => this.zoom(ZOOM),
        Home: () => this.reset(),
      };
      if (!moves[e.key]) return;
      e.preventDefault();
      moves[e.key]();
    };
    element.addEventListener('pointerdown', down);
    element.addEventListener('pointermove', move);
    element.addEventListener('pointerup', up);
    element.addEventListener('pointercancel', up);
    element.addEventListener('wheel', wheel, { passive: false });
    element.addEventListener('keydown', key);
    return () => {
      element.removeEventListener('pointerdown', down);
      element.removeEventListener('pointermove', move);
      element.removeEventListener('pointerup', up);
      element.removeEventListener('pointercancel', up);
      element.removeEventListener('wheel', wheel);
      element.removeEventListener('keydown', key);
    };
  }
}
