import { restingChanges } from './restingChanges';
import type { MaterialSlot } from '../render/MaterialRegistry';
import { Color } from '@math';
import type { ShaderDefineValue } from '../shaders/ShaderComposer';
import type { Texture } from '../core/Texture';

export type MaterialSide = 'front' | 'back' | 'double';
export type MaterialBlending = 'normal' | 'additive' | 'premultiplied' | 'multiply' | 'none';

/** A texture plus how to sample it. */
export interface MaterialTexture {
  texture: Texture;
  sampler?: GPUSamplerDescriptor;
  /** View dimension, e.g. 'cube' for environment maps. */
  dimension?: GPUTextureViewDimension;
}

let _materialId = 0;

/**
 * Surface description for the WebGPU renderer.
 *
 * Changing `shader`, `defines`, `constants` or the render state selects a
 * different pipeline (cached by key): call `markStateChanged()` afterwards.
 * Changing `color`, `opacity`, `params` or `alphaTest` does not: call
 * `markDataChanged()` after editing values in place so the material's storage
 * entry is re-uploaded. `setTexture()` tracks itself.
 */
export class Material {
  readonly isMaterial = true;
  readonly id = _materialId++;
  name = '';
  /** Its place in the registry that drew it last (kept by MaterialRegistry). */
  slot: MaterialSlot | null = null;
  /** The device its textures were last found to belong to, and the textureVersion they had. */
  texturesDevice: GPUDevice | null = null;
  texturesDeviceVersion = -1;
  /** Shader name in the renderer's shader library. */
  shader = 'basic';
  /** Preprocessor defines: change bindings or vertex inputs. */
  defines: Record<string, ShaderDefineValue> = {};
  /** WGSL `override` constants: specialise without changing interfaces. */
  constants: Record<string, number | boolean> = {};

  private _transparent = false;
  private _visible = true;
  /** On a mesh a collector sorted once (set by SceneCollector): what it was sorted by is counted below. */
  collected = false;
  /** On a mesh at rest (RestingObjects): becoming opaque is counted. */
  resting = false;
  /** Bumped when a collected material is shown, hidden, made (non-)transparent or given a texture of another device. */
  static collectChanges = 0;
  blending: MaterialBlending = 'normal';
  depthTest = true;
  depthWrite = true;
  /** False draws depth (and the pick ID) only: an invisible pick proxy or depth occluder. */
  colorWrite = true;
  side: MaterialSide = 'front';
  /** Discard fragments with alpha below this (0 disables). */
  alphaTest = 0;
  /**
   * Transparent materials that sample the opaque scene's depth (frame group
   * binding 7, e.g. soft particles). The renderer then copies depth between
   * the opaque and transparent halves of the forward pass.
   */
  readsSceneDepth = false;
  /**
   * Transparent materials that sample the opaque scene's colour (frame group
   * binding 10, e.g. refracting water). The renderer then copies the colour
   * out between the opaque and transparent halves of the forward pass.
   */
  readsSceneColor = false;
  /**
   * Draw into the distortion mask instead of the scene: the shader gets the
   * DISTORTION_MASK define, and the screen behind every fragment it keeps is
   * warped by the distortion pass (see RenderEnvironment.distortion).
   */
  distortionMask = false;
  /**
   * A light source drawn additively (lightsaber blades): besides the scene,
   * it draws into the glow layer that screen-space reflections march
   * through, so shiny surfaces reflect it although it writes no depth.
   */
  reflectedGlow = false;
  /**
   * Far scenery (skyboxes): it writes no scene normals, so the screen-space
   * effects leave it alone like the cleared background.
   */
  backdrop = false;

  readonly color = new Color(1, 1, 1);
  opacity = 1;
  /** Shader-specific values, packed after color/opacity and alphaTest (MaterialData params0.yzw, params1-11). Light and ambient response (31-33, 35-37) start at full. */
  readonly params = new Float32Array(47).fill(1, 31, 34).fill(1, 35, 38);
  readonly textures = new Map<string, MaterialTexture>();

  /** Drawn from a render bundle (set by StaticBundles): its changes are counted below. */
  bundled = false;
  /** Changes to the textures or state of any bundled material: while it stands, no bundle needs its materials looked at. */
  static bundledChanges = 0;
  /** Changes to the data of any bundled material. */
  static bundledDataChanges = 0;

  /** Bumped by markDataChanged(); the renderer re-uploads material data. */
  version = 0;
  /** Bumped by setTexture(); the renderer rebuilds the texture bind group. */
  textureVersion = 0;
  /**
   * Bumped when the slots or their view dimensions change, which draws depend
   * on; another texture in the same slot (an animation's next frame) is only
   * another bind group.
   */
  textureSlotsVersion = 0;
  /** Bumped by markStateChanged(); the renderer re-resolves the pipeline. */
  stateVersion = 0;

  get transparent(): boolean { return this._transparent; }
  set transparent(value: boolean) {
    if (value === this._transparent) return;
    this._transparent = value;
    if (this.resting) { this.resting = false; restingChanges.count++; }
    if (this.collected) Material.collectChanges++;
  }

  get visible(): boolean { return this._visible; }
  set visible(value: boolean) {
    if (value === this._visible) return;
    this._visible = value;
    if (this.collected) Material.collectChanges++;
  }

  setTexture(slot: string, texture: MaterialTexture | null): this {
    const before = this.textures.get(slot);
    if (texture) this.textures.set(slot, texture);
    else this.textures.delete(slot);
    if (!texture || !before || before === texture || (before.dimension ?? '2d') !== (texture.dimension ?? '2d')) this.textureSlotsVersion++;
    this.texturesTouched();
    return this;
  }

  /** Call after editing `textures` in place. */
  markTexturesChanged(): void {
    this.textureSlotsVersion++;
    this.texturesTouched();
  }

  private texturesTouched(): void {
    this.textureVersion++;
    if (this.bundled) Material.bundledChanges++;
    // Flipping through frames of an animation leaves it on its device.
    if (this.collected) {
      for (const { texture } of this.textures.values()) {
        if (texture.device !== this.texturesDevice) { Material.collectChanges++; break; }
      }
    }
  }

  markDataChanged(): void {
    this.version++;
    if (this.bundled) Material.bundledDataChanges++;
  }

  /** Call after changing shader, defines, constants or render state. */
  markStateChanged(): void {
    this.stateVersion++;
    if (this.bundled) Material.bundledChanges++;
  }

  /** Pipeline-relevant state (excludes values that live in material data). */
  pipelineStateKey(): string {
    const defines = Object.keys(this.defines).sort().map((k) => `${k}=${this.defines[k]}`).join(',');
    const constants = Object.keys(this.constants).sort().map((k) => `${k}=${this.constants[k]}`).join(',');
    const textures = [...this.textures.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([slot, t]) => `${slot}:${t.dimension ?? '2d'}`).join(',');
    return `${this.shader}|${defines}|${constants}|${textures}|${this.transparent ? 1 : 0}${this.blending}|${this.depthTest ? 1 : 0}${this.depthWrite ? 1 : 0}|${this.side}|${this.distortionMask ? 'mask' : ''}${this.colorWrite ? '' : '|nocolor'}${this.backdrop ? '|backdrop' : ''}`;
  }
}
