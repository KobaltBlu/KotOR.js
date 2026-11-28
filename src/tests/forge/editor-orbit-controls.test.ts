import { describe, expect, it } from '@jest/globals';
import { Vector3 } from '@math';
import { EditorOrbitControls, OrbitAction } from '@apps/forge/controls/EditorOrbitControls';

function setup() {
  const element = {
    clientWidth: 800, clientHeight: 600, style: {} as Record<string, string>,
    addEventListener: (): void => undefined, removeEventListener: (): void => undefined,
  } as unknown as HTMLElement;
  // Camera right along +X and up along +Z (looking down +Y).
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
  return { camera, controls };
}

describe('EditorOrbitControls', () => {
  it('orbits around the target about the camera up axis, keeping the distance', () => {
    const { camera, controls } = setup();
    controls.rotateBy(150, 0); // a quarter turn across the 600px height
    expect(controls.update()).toBe(true);
    expect(camera.position.length()).toBeCloseTo(10, 5);
    expect(camera.position.z).toBeCloseTo(0, 5);
    expect(Math.abs(camera.position.x)).toBeCloseTo(10, 4);
  });

  it('dollies towards the target and pans target and camera together', () => {
    const { camera, controls } = setup();
    controls.dollyBy(0.5);
    controls.update();
    expect(camera.position.y).toBeCloseTo(-5, 5);

    controls.panBy(-100, 0); // drag left: the view moves right (+X)
    controls.update();
    expect(controls.target.x).toBeGreaterThan(0);
    expect(camera.position.x).toBeCloseTo(controls.target.x, 5);
    expect(camera.position.y).toBeCloseTo(-5, 5);
  });

  it('eases out with damping and reports no motion once settled', () => {
    const { camera, controls } = setup();
    controls.enableDamping = true;
    controls.rotateBy(30, 0);
    controls.update();
    const after1 = camera.position.clone();
    controls.update();
    expect(camera.position.distanceTo(after1)).toBeGreaterThan(0);
    for (let i = 0; i < 2000; i++) controls.update();
    expect(controls.update()).toBe(false);
    expect(controls.mouseButtons.LEFT).toBe(OrbitAction.ROTATE);
  });
});
