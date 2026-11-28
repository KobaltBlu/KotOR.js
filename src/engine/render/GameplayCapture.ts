import { GameState } from "@engine/runtime/GameState";
import { TGAObject } from "@core/resource/TGAObject";
import { pixelsToOffscreenCanvas } from "@engine/render/framebufferCapture";
import { GpuAreaView } from "@engine/render/gpu/GpuAreaView";

/**
 * Gameplay frame / thumbnail capture for saves and UI, read back from the
 * WebGPU view.
 */
export class GameplayCapture {

  private static view(): GpuAreaView {
    const view = GpuAreaView.instance;
    if (!view) throw new Error('GameplayCapture: the WebGPU view is not running');
    return view;
  }

  /**
   * Draw the full frame (scene, effects and GUI, without the cursor) and
   * read it into an OffscreenCanvas.
   */
  static async captureScreen(width: number, height: number): Promise<OffscreenCanvas> {
    const cursor = GameState.scene_cursor_holder;
    const cursorVisible = cursor.visible;
    cursor.visible = false;
    let pending: Promise<Uint8ClampedArray<ArrayBuffer>>;
    try {
      // The frame is drawn before capture() first awaits, so the cursor can come back after.
      pending = GameplayCapture.view().capture(width, height, true);
    } finally {
      cursor.visible = cursorVisible;
    }
    return pixelsToOffscreenCanvas(await pending, width, height);
  }

  /**
   * Get a screenshot of the current game from the view of the player camera:
   * the bare scene, no effects or GUI.
   */
  static async GetScreenShot(width = 256, height = 256): Promise<TGAObject> {
    const pixels = await GameplayCapture.view().capture(width, height, false);
    return TGAObject.FromCanvas(pixelsToOffscreenCanvas(pixels, width, height));
  }
}
