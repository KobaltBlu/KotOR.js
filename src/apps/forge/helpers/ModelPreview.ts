/**
 * Shows a blueprint's model turning on the spot, from in front and a little
 * above, as large as the preview allows at every angle.
 *
 * @file ModelPreview.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { Box3, MathUtils, Vector3 } from "@math";
import type * as KotOR from "@apps/forge/KotOR";
import type { UI3DRenderer } from "@apps/forge/UI3DRenderer";
import { expandFocusBounds, focusNearFar } from "@apps/forge/module-editor/kernel/CameraFocusPolicy";

const stillPreferred = (): boolean =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

const MARGIN = 1.12;
const MIN_DISTANCE = 0.2;

/** How far away the camera has to be for a turning model of `size` to stay in view. */
export function previewDistance(size: { x: number; y: number; z: number }, fovDeg: number, aspect: number): number {
  const slope = Math.tan(MathUtils.degToRad(fovDeg) / 2);
  const radius = Math.hypot(size.x, size.y) / 2;
  const forHeight = size.z / 2 / slope;
  const forWidth = radius / (slope * (aspect > 0 ? aspect : 1));
  return Math.max(MIN_DISTANCE, MARGIN * Math.max(forHeight, forWidth) + radius);
}

export class ModelPreview {
  private readonly center = new Vector3();
  private readonly size = new Vector3();
  private readonly box = new Box3();
  private readonly scratch = new Box3();
  private framed?: KotOR.Gpu.Node;
  private aspect = 0;

  /** Turn `model`, and aim the camera when the model or the preview's shape is new. */
  update(ui: UI3DRenderer, model: KotOR.Gpu.Node | undefined, delta: number = 0): void {
    if (!model || !ui.camera) return;
    if (this.framed !== model) {
      if (!this.measure(model)) return;
      this.framed = model;
      this.aim(ui);
    } else if (this.aspect !== ui.camera.aspect) {
      this.aim(ui);
    }
    // Someone who asked for less motion gets a still model, which they can turn with the mouse.
    if (!stillPreferred()) model.rotation.z += delta;
    const cos = Math.cos(model.rotation.z);
    const sin = Math.sin(model.rotation.z);
    model.position.set(
      -(this.center.x * cos - this.center.y * sin),
      -(this.center.x * sin + this.center.y * cos),
      -this.center.z,
    );
  }

  private measure(model: KotOR.Gpu.Node): boolean {
    model.rotation.z = 0;
    model.position.set(0, 0, 0);
    model.updateWorldMatrix(true, true);
    this.box.makeEmpty();
    expandFocusBounds(model, this.box, this.scratch);
    if (this.box.isEmpty()) return false;
    this.box.getCenter(this.center);
    this.box.getSize(this.size);
    return true;
  }

  private aim(ui: UI3DRenderer): void {
    const camera = ui.camera;
    this.aspect = camera.aspect;
    const distance = previewDistance(this.size, camera.fov, camera.aspect);
    camera.up.set(0, 0, 1);
    camera.position.set(0, 1, 0.25).normalize().multiplyScalar(distance);
    camera.lookAt(0, 0, 0);
    const { near, far } = focusNearFar(distance);
    camera.near = near;
    camera.far = far;
    camera.updateProjectionMatrix();
    ui.orbitControls?.target.set(0, 0, 0);
  }
}
