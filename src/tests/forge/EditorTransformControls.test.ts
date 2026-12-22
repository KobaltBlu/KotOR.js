import { describe, expect, it, jest } from '@jest/globals';
import { Matrix4, Quaternion, Vector3 } from '@math';

jest.mock('@apps/forge/KotOR', () => jest.requireActual('@engine/render/gpu/TransformGizmoShapes'));

import { EditorTransformControls, type TransformTarget } from '@apps/forge/controls/EditorTransformControls';

const W = 800, H = 600;

function camera() {
  // At (0, -10, 0) looking down +Y, Z up; 50° fov.
  const matrixWorld = new Matrix4().makeBasis(new Vector3(1, 0, 0), new Vector3(0, 0, 1), new Vector3(0, -1, 0)).setPosition(0, -10, 0);
  const near = 0.1, far = 1000, top = near * Math.tan((25 * Math.PI) / 180), right = top * (W / H);
  const projectionMatrix = new Matrix4().makePerspective(-right, right, top, -top, near, far);
  return {
    matrixWorld, matrixWorldInverse: matrixWorld.clone().invert(),
    projectionMatrix, projectionMatrixInverse: projectionMatrix.clone().invert(),
    fov: 50, isPerspectiveCamera: true, updateMatrixWorld: (): void => undefined,
  };
}

function target(): TransformTarget {
  const t = {
    position: new Vector3(), quaternion: new Quaternion(), scale: new Vector3(1, 1, 1),
    parent: null as TransformTarget["parent"], matrixWorld: new Matrix4(),
    updateWorldMatrix() { t.matrixWorld.compose(t.position, t.quaternion, t.scale); },
  };
  return t;
}

function element(): HTMLElement {
  return {
    clientWidth: W, clientHeight: H,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: W, height: H }),
    addEventListener: (): void => undefined, removeEventListener: (): void => undefined,
  } as unknown as HTMLElement;
}

const pointer = (x: number, y: number, button = 0) => ({ clientX: x, clientY: y, button, pointerId: 1 }) as PointerEvent;

describe('EditorTransformControls', () => {
  it('hovers the X axis to the right of centre and drags the object along it only', () => {
    const controls = new EditorTransformControls(camera(), element());
    const object = target();
    controls.attach(object);
    expect(controls.getHelper().visible).toBe(true);

    expect(controls.hitTest(W / 2 + 60, H / 2)).toBe('X');
    expect(controls.hitTest(W / 2, H / 2 - 60)).toBe('Z');
    expect(controls.hitTest(W / 2 + 200, H / 2 + 200)).toBe(null);

    const events: string[] = [];
    for (const type of ['mouseDown', 'dragging-changed', 'objectChange', 'mouseUp']) controls.addEventListener(type, (e) => events.push(`${type}:${e.value ?? ''}`));
    (controls as any).pointerDown(pointer(W / 2 + 60, H / 2));
    expect(controls.dragging).toBe(true);
    (controls as any).pointerMove(pointer(W / 2 + 110, H / 2 - 50));
    const half = object.position.x;
    (controls as any).pointerMove(pointer(W / 2 + 160, H / 2 - 50));
    // Twice the screen distance from the grab point, twice the travel.
    expect(object.position.x).toBeCloseTo(half * 2, 4);
    expect(half).toBeGreaterThan(0.1);
    expect(object.position.y).toBeCloseTo(0, 5);
    expect(object.position.z).toBeCloseTo(0, 5);
    (controls as any).pointerUp(pointer(W / 2 + 160, H / 2 - 50));
    expect(events).toEqual(['mouseDown:', 'dragging-changed:true', 'objectChange:', 'objectChange:', 'mouseUp:', 'dragging-changed:false']);
  });

  it('snaps world translation and rotates about Y (facing the camera) by the cursor angle', () => {
    const controls = new EditorTransformControls(camera(), element());
    const object = target();
    controls.attach(object);
    controls.setTranslationSnap(1);
    (controls as any).pointerDown(pointer(W / 2 + 60, H / 2));
    (controls as any).pointerMove(pointer(W / 2 + 150, H / 2));
    expect(Number.isInteger(Math.round(object.position.x * 1e6) / 1e6)).toBe(true);
    (controls as any).pointerUp(pointer(W / 2 + 150, H / 2));

    object.position.set(0, 0, 0);
    controls.mode = 'rotate';
    // The Y ring faces the camera (a circle on screen); X and Z are edge-on
    // lines through the centre, so look along the diagonal.
    const d = Math.SQRT1_2;
    let r = 0;
    for (let k = 1; k < 300 && !r; k++) if (controls.hitTest(W / 2 + k * d, H / 2 - k * d) === 'Y') r = k + 3;
    expect(r).toBeGreaterThan(0);
    const at = (a: number) => pointer(W / 2 + r * Math.cos(a), H / 2 - r * Math.sin(a));
    (controls as any).pointerDown(at(Math.PI / 4));
    expect(controls.axis).toBe('Y');
    // A quarter turn counter-clockwise on screen: X (right) ends up where Z (up) was.
    for (let i = 1; i <= 9; i++) (controls as any).pointerMove(at(Math.PI / 4 + (i / 9) * (Math.PI / 2)));
    const x = new Vector3(1, 0, 0).applyQuaternion(object.quaternion as Quaternion);
    expect(x.x).toBeCloseTo(0, 4);
    expect(x.z).toBeCloseTo(1, 4);
  });
});
