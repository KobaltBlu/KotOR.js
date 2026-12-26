import type { Texture } from '../core/Texture';
import { TextureUsage } from '../core/constants';
import type { RenderTargets } from './RenderTargets';

/** Scene colour is rendered into, sampled by present and the effects, and copied for the distortion warp. */
const SCENE_COLOR_USAGE = TextureUsage.RENDER_ATTACHMENT | TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_SRC | TextureUsage.COPY_DST;
const NAMES = ['sceneColor', 'sceneColorNext'] as const;

/**
 * The scene colour, in one of two textures. An effect that redraws the whole
 * picture from itself reads the one it is in and draws into the other, which
 * holds the scene from then on, so nothing has to be copied. The second is
 * made when an effect first asks for it.
 */
export class SceneColor {
  private at = 0;

  constructor(private readonly targets: RenderTargets, readonly format: GPUTextureFormat) {}

  /** The texture the scene is in now. It may differ later in the frame, and between frames. */
  get texture(): Texture {
    return this.targets.get(NAMES[this.at], { format: this.format, usage: SCENE_COLOR_USAGE });
  }

  /** Before the scene is drawn: every frame starts in the same texture. */
  start(): Texture {
    this.at = 0;
    return this.texture;
  }

  /** Move the scene to the other texture, which must then be drawn over in full. Returns where it was. */
  replace(): Texture {
    const from = this.texture;
    this.at = 1 - this.at;
    return from;
  }
}
