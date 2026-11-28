import * as THREE from "three";
import { GameState } from "@engine/runtime/GameState";
import { TGAObject } from "@core/resource/TGAObject";
import { flipYForceOpaque, pixelsToOffscreenCanvas } from "@engine/render/framebufferCapture";
import { GpuAreaView } from "@engine/render/gpu/GpuAreaView";
import { OdysseyRenderPipeline } from "@engine/render/OdysseyRenderPipeline";

/**
 * Gameplay framebuffer / thumbnail capture for saves and UI.
 */
export class GameplayCapture {
  private static lastGameplayThumb?: OffscreenCanvas;
  private static lastGameplayThumbCtx?: OffscreenCanvasRenderingContext2D;
  private static lastGameplayThumbRT?: THREE.WebGLRenderTarget;

  /**
   * Read the current default framebuffer into an OffscreenCanvas.
   * Caller must have already rendered (e.g. composer.render) — drawing
   * buffer is not preserved across frames.
   */
  static captureFramebufferToOffscreenCanvas(width: number, height: number): OffscreenCanvas {
    const gl = GameState.renderer.getContext() as WebGL2RenderingContext;
    const prevRT = GameState.renderer.getRenderTarget();
    GameState.renderer.setRenderTarget(null);

    const pixels = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);

    GameState.renderer.setRenderTarget(prevRT);

    const flipped = flipYForceOpaque(pixels, width, height);
    return pixelsToOffscreenCanvas(flipped, width, height);
  }

  /**
   * Draw the full frame (scene, effects and GUI, without the cursor) and
   * read it into an OffscreenCanvas.
   */
  static async captureScreen(width: number, height: number): Promise<OffscreenCanvas> {
    const cursor = GameState.scene_cursor_holder;
    const cursorVisible = cursor.visible;
    cursor.visible = false;
    let pending: Promise<Uint8ClampedArray<ArrayBuffer>> | null = null;
    try {
      // The frame is drawn before capture() first awaits, so the cursor can come back after.
      const view = GpuAreaView.instance;
      if (view) {
        pending = view.capture(width, height, true);
      } else {
        GameState.renderer.clear();
        OdysseyRenderPipeline.composer.render(0);
      }
    } finally {
      cursor.visible = cursorVisible;
    }
    if (pending) return pixelsToOffscreenCanvas(await pending, width, height);
    return GameplayCapture.captureFramebufferToOffscreenCanvas(width, height);
  }

  /**
   * Get a screenshot of the current game from the view of the player camera.
   */
  static async GetScreenShot(width = 256, height = 256): Promise<TGAObject> {
    const view = GpuAreaView.instance;
    if (view) {
      // The bare scene, no effects or GUI.
      return TGAObject.FromCanvas(pixelsToOffscreenCanvas(await view.capture(width, height, false), width, height));
    }

    if (!GameplayCapture.lastGameplayThumb) {
      GameplayCapture.lastGameplayThumb = new OffscreenCanvas(width, height);
      GameplayCapture.lastGameplayThumbCtx = GameplayCapture.lastGameplayThumb.getContext('2d')!;
    }else{
      GameplayCapture.lastGameplayThumb.width = width;
      GameplayCapture.lastGameplayThumb.height = height;
    }

    if (!GameplayCapture.lastGameplayThumbRT) {
      GameplayCapture.lastGameplayThumbRT = new THREE.WebGLRenderTarget(width, height, {
        depthBuffer: true,
        stencilBuffer: false,
      });
    }else{
      GameplayCapture.lastGameplayThumbRT.setSize(width, height);
      GameplayCapture.lastGameplayThumbRT.texture.needsUpdate = true;
    }

    const prevRT = GameState.renderer.getRenderTarget();
    GameState.renderer.setRenderTarget(GameplayCapture.lastGameplayThumbRT);
    GameState.renderer.clear(true, true, true);
    GameState.renderer.render(GameState.scene, GameState.camera);
    GameState.renderer.setRenderTarget(prevRT);

    const pixels = new Uint8Array(width * height * 4);
    GameState.renderer.readRenderTargetPixels(GameplayCapture.lastGameplayThumbRT, 0, 0, width, height, pixels);

    const flipped = flipYForceOpaque(pixels, width, height);
    GameplayCapture.lastGameplayThumbCtx!.putImageData(
      new ImageData(flipped as unknown as ImageDataArray, width, height),
      0,
      0,
    );

    return TGAObject.FromCanvas(GameplayCapture.lastGameplayThumb);
  }
}
