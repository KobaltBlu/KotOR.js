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
/** A model whose size differs by no more than this part of it fits the view of the one before. */
const SAME_SIZE = 0.05;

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
      // Undo and a new look swap the model: it goes on from the angle and the view there were.
      const angle = this.framed?.rotation.z ?? 0;
      const oldSize = this.framed && this.size.clone();
      if (!this.measure(model)) return;
      model.rotation.z = angle;
      this.framed = model;
      if (!oldSize) this.aim(ui);
      else if (oldSize.distanceTo(this.size) > SAME_SIZE * oldSize.length()) this.aim(ui, true);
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

  /** Fit the model in view: from in front, or with `keepSide` from where the camera is. */
  private aim(ui: UI3DRenderer, keepSide = false): void {
    const camera = ui.camera;
    const side = new Vector3(0, 1, 0.25);
    if (keepSide && ui.orbitControls) side.subVectors(camera.position, ui.orbitControls.target);
    if (side.lengthSq() === 0) side.set(0, 1, 0.25);
    this.aspect = camera.aspect;
    const distance = previewDistance(this.size, camera.fov, camera.aspect);
    camera.up.set(0, 0, 1);
    camera.position.copy(side).normalize().multiplyScalar(distance);
    camera.lookAt(0, 0, 0);
    const { near, far } = focusNearFar(distance);
    camera.near = near;
    camera.far = far;
    camera.updateProjectionMatrix();
    ui.orbitControls?.target.set(0, 0, 0);
  }
}
