import { despillBC3, recolorBC3TransparentTexels } from "@engine/render/gpu/bc3TransparentColor";
import { GameFileSystem } from "@core/filesystem/GameFileSystem";
import {
  createTextureFromSource, writeRGBALevel, decodeBC, type Material, MipmapGenerator, Texture, TextureLayerPool, TextureUsage,
  type TextureSource, type TextureSourceFormat, type UploadedTexture,
} from "@gpu";
import { ENCODING } from "@core/enums/graphics/tpc/Encoding";
import { PixelFormat } from "@core/enums/graphics/tpc/PixelFormat";
import { TXIBlending } from "@core/enums/graphics/txi/TXIBlending";
import { TXIPROCEDURETYPE } from "@core/enums/graphics/txi/TXIPROCEDURETYPE";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { PixelManager } from "@core/utility/PixelManager";
import { TPCObject } from "@core/resource/TPCObject";
import { TXI } from "@core/resource/TXI";
import { decodeTGA } from "@core/utility/TGADecoder";
import { ResourceLoader } from "@core/loaders/ResourceLoader";
import { TextureLoader } from "@engine/loaders/TextureLoader";
import { loadTextureSettings } from "@engine/loaders/textureSettings";
import type { FontSheet } from "@engine/gui/realFontPainter";
import type { IAreaDirtProperties } from "@core/interface/area/IAreaDirtProperties";
import { DIRT_TEXTURE_NAMES, generateDirtVolume } from "@engine/managers/dirt/proceduralDirt";
import { GUI_IMAGES } from "@engine/gui/GUIDrawState";
import { GpuTextureUpscaler, TextureUpscaleMode } from "@engine/render/gpu/GpuTextureUpscaler";
import { heightNormalLevels } from "@engine/render/gpu/heightNormalMap";
import { isProceduralTexture, ProceduralTexture } from "@engine/render/gpu/ProceduralTexture";

/** How a texture should affect the material that samples it (TextureLoader's TPC header + TXI rules). */
export interface GpuTextureAlpha {
  /** Draw with blending. */
  transparent: boolean;
  /** Cut out below this alpha (0 = off). */
  alphaTest: number;
  /** Ignore the texture's alpha channel (DXT1, or alpha used as an envmap mask). */
  ignoreAlpha: boolean;
  additive: boolean;
  /** TXI decal: double sided, no depth write. */
  decal: boolean;
}

export interface GpuTextureEntry {
  name: string;
  /** Frame 0 for cycle textures. */
  uploaded: UploadedTexture;
  /** Cycle-texture frames (frame 0 is `uploaded`); a single entry otherwise. */
  frames: UploadedTexture[];
  /** Cycle rate in frames per second. */
  fps: number;
  txi: TXI;
  alpha: GpuTextureAlpha;
  /** Where it came from: TGA sources are height maps when used as bumps, TPC normal maps. */
  kind: 'tga' | 'tpc';
  /** A height map (TXI isbumpmap on one channel) turned into a normal map as it loaded; its alpha keeps the height. */
  normalMap?: boolean;
  /** Set on textures that draw themselves (TXI proceduretype water, arturo, random). */
  procedure?: ProceduralTexture;
}

/** A lightmap packed into a shared texture array. */
export interface GpuLightmapEntry {
  name: string;
  pool: TextureLayerPool;
  layer: number;
}

/**
 * Loads game textures (TGA, then TPC, as TextureLoader does) straight to the
 * GPU: DXT data stays BC-compressed when the device allows it, everything
 * else is uploaded as RGBA8 with generated mips. Lightmaps are packed into
 * texture arrays by size so lightmapped rooms share bind groups.
 */
/**
 * Animated UV offsets wrap at this many tiles. Enhanced water samples the
 * scrolled UVs at other scales too (half size, and a 3-4-5 rotation at 0.8),
 * so a wrap at one tile shifts those layers and the waves snap back. At 50
 * tiles every layer lands on a whole tile (25; 24 and 32), so the wrap is
 * seamless on all of them, and the offset stays small enough to keep its
 * precision. A new water layer scale must divide into it as well.
 */
export const UV_OFFSET_PERIOD = 50;

/** The jitter step count wraps at a whole step (the shader hashes whole steps). */
const UV_JITTER_PERIOD = 65536;

export class GpuTextureCache {
  private readonly textures = new Map<string, Promise<GpuTextureEntry | null>>();
  private readonly lightmaps = new Map<string, Promise<GpuLightmapEntry | null>>();
  private readonly pools = new Map<string, TextureLayerPool>();
  /** Cycle textures playing on materials (one clock per texture, as the game keeps). */
  private readonly animations = new Map<GpuTextureEntry, { index: number; accumulator: number; materials: Map<Material, string> }>();
  /** Textures that draw themselves, with the materials showing them: one nobody shows stands still. */
  private readonly moving = new Map<GpuTextureEntry, Set<Material>>();
  /** MDL beaming meshes: their opacity follows the area's beaming projection alpha. */
  private readonly beaming = new Set<Material>();
  private beamingAlpha = 1;
  /** MDL animated UVs: offsets advance by the node's direction once per rendered frame. */
  private readonly uvAnimations = new Map<Material, { dx: number; dy: number; jitter: number; speed: number; x: number; y: number; phase: number }>();
  /** The area's three dirt volumes (TSL), or none. */
  private dirt: Promise<DirtTexture | null>[] = [];
  /** The area's DefaultEnvMap, which TXI envmaps named "DEFAULT" resolve to. */
  defaultEnvMap = '';
  /** Materials sampling each pool, with the pool generation they were bound at. */
  private readonly lightmapUsers = new Map<TextureLayerPool, Map<Material, number>>();
  /** The generation each pool's users were last brought up to. */
  private readonly lightmapsRefreshed = new WeakMap<TextureLayerPool, number>();
  readonly mipmaps: MipmapGenerator;
  /** AI Texture Upscaling: applies to textures loaded from then on. */
  upscaleMode: TextureUpscaleMode = TextureUpscaleMode.Off;
  /** Created the first time a texture is upscaled. */
  upscaler: GpuTextureUpscaler | null = null;

  /** Level 0 alpha of textures read back on the CPU (see alpha()). */
  private readonly alphas = new Map<string, Promise<GpuTextureAlphaChannel | null>>();

  /** Uploaded textures whose TXI asks for additive blending. */
  private readonly additiveTextures = new WeakSet<object>();

  constructor(readonly device: GPUDevice, readonly bc: boolean) {
    this.mipmaps = new MipmapGenerator(device);
  }

  load(name: string): Promise<GpuTextureEntry | null> {
    const key = name.toLowerCase();
    let entry = this.textures.get(key);
    if (!entry) {
      this.loadsStarted++;
      entry = this.loadTexture(key).catch((error): null => {
        console.warn(`GpuTextureCache: failed to load ${key}`, error);
        return null;
      }).finally(() => { this.loadsSettled++; });
      this.textures.set(key, entry);
    }
    return entry;
  }

  private loadsStarted = 0;
  private loadsSettled = 0;

  /** Texture loads finished out of those started, 0..1 (1 with none started). */
  get loadProgress(): number {
    return this.loadsStarted ? this.loadsSettled / this.loadsStarted : 1;
  }

  /**
   * Put an in-memory image under a name, replacing whatever was loaded there:
   * top-down RGBA pixels with their TXI, treated like a TGA (cycle sheets are
   * sliced, the TXI's alpha rules apply). Later loads of the name return it.
   */
  define(name: string, pixels: Uint8Array | Uint8ClampedArray, width: number, height: number, txi: TXI): Promise<GpuTextureEntry | null> {
    const key = name.toLowerCase();
    const previous = this.textures.get(key);
    const entry = Promise.resolve(this.upload(key, imageTextureSource(key, pixels, width, height, txi)));
    this.textures.set(key, entry);
    void previous?.then((old) => {
      if (!old) return;
      this.animations.delete(old);
      this.moving.delete(old);
      for (const frame of old.frames) frame.texture.dispose();
    });
    return entry;
  }

  /** Read a texture's file again the next time it is asked for. What draws with it now keeps the one it has. */
  forget(name: string): void {
    const key = name.toLowerCase();
    this.textures.delete(key);
    this.alphas.delete(key);
  }

  loadLightmap(name: string): Promise<GpuLightmapEntry | null> {
    const key = name.toLowerCase();
    let entry = this.lightmaps.get(key);
    if (!entry) {
      entry = this.loadLightmapLayer(key).catch((error): null => {
        console.warn(`GpuTextureCache: failed to load lightmap ${key}`, error);
        return null;
      });
      this.lightmaps.set(key, entry);
    }
    return entry;
  }

  /** Play a cycle or self-drawing texture on one of a material's slots ('map' by default, 'bumpMap' for water). */
  animate(material: Material, entry: GpuTextureEntry, slot = 'map'): void {
    if (entry.procedure) {
      const users = this.moving.get(entry);
      if (users) users.add(material);
      else this.moving.set(entry, new Set([material]));
      return;
    }
    if (entry.frames.length < 2) return;
    let animation = this.animations.get(entry);
    if (!animation) this.animations.set(entry, animation = { index: 0, accumulator: 0, materials: new Map() });
    animation.materials.set(material, slot);
  }

  /** Make a material a beaming projection: additive, its opacity the area's beaming alpha. */
  addBeaming(material: Material): void {
    this.beaming.add(material);
    material.opacity = this.beamingAlpha;
  }

  /** The area's beaming projection alpha (0 hides beaming meshes). */
  setBeamingAlpha(alpha: number): void {
    if (alpha === this.beamingAlpha) return;
    this.beamingAlpha = alpha;
    for (const material of this.beaming) {
      material.opacity = alpha;
      material.markDataChanged();
    }
  }

  /**
   * Scroll a material's UVs like an MDL animated-UV mesh: the offset grows by
   * (dirX, dirY) every rendered frame, and each vertex's UV wanders about it.
   *
   * The game's wander is a random walk per vertex: every frame it moves by up
   * to half the jitter times the jitter speed either way, and stays within
   * half the jitter of the scrolled UV. A speed of 0 never moves it. The
   * shader replays that walk from a hash of the vertex and the step count,
   * one step a frame at speed 1. Other speeds take speed squared steps of the
   * full size a frame instead, which wanders the same distance over time.
   *
   * Written to material params[7..10] (MaterialData.params2: offset xy,
   * jitter, steps).
   */
  animateUV(material: Material, dirX: number, dirY: number, jitter: number, jitterSpeed: number): void {
    const wander = jitterSpeed > 0 ? jitter : 0;
    this.uvAnimations.set(material, { dx: dirX, dy: dirY, jitter: wander, speed: jitterSpeed * jitterSpeed, x: 0, y: 0, phase: 0 });
    material.params[9] = wander;
  }

  /** A material's UV scroll a frame (MDL animated UVs), or null when it does not scroll. */
  uvScroll(material: Material): { dx: number; dy: number } | null {
    const uv = this.uvAnimations.get(material);
    return uv ? { dx: uv.dx, dy: uv.dy } : null;
  }

  /**
   * Stop animating a material that is no longer drawn: its UV scroll, cycle
   * textures and beaming fade. Each model releases its own materials when it
   * goes, so a model built before an area change keeps its animations.
   */
  release(material: Material): void {
    this.uvAnimations.delete(material);
    this.beaming.delete(material);
    for (const [entry, users] of this.moving) {
      if (users.delete(material) && !users.size) this.moving.delete(entry);
    }
    for (const [entry, animation] of this.animations) {
      if (animation.materials.delete(material) && !animation.materials.size) this.animations.delete(entry);
    }
  }

  /** Stop scrolling a material's UVs (it is no longer drawn). */
  stopUVAnimation(material: Material): void {
    this.uvAnimations.delete(material);
  }

  /**
   * Advance animated UVs by one frame, and cycle textures: after 1/fps
   * seconds a texture steps to its next frame (the accumulator resets rather
   * than carrying over, as the game's cycle controller does). Delta is the
   * world's time: 0 while the game is paused, which holds both still.
   */
  updateAnimations(delta: number): void {
    if (delta <= 0) return;
    for (const [material, uv] of this.uvAnimations) {
      // Wrap the offset so it never loses float precision, at a period that
      // is seamless for every scale the shaders sample it at.
      uv.x = (uv.x + uv.dx) % UV_OFFSET_PERIOD;
      uv.y = (uv.y + uv.dy) % UV_OFFSET_PERIOD;
      uv.phase = (uv.phase + uv.speed) % UV_JITTER_PERIOD;
      const params = material.params;
      params[7] = uv.x; params[8] = uv.y; params[9] = uv.jitter; params[10] = uv.phase;
      material.markDataChanged();
    }
    for (const [entry, animation] of this.animations) {
      animation.accumulator += delta;
      if (animation.accumulator <= 1 / entry.fps) continue;
      animation.accumulator = 0;
      animation.index = (animation.index + 1) % entry.frames.length;
      const frame = entry.frames[animation.index];
      for (const [material, slot] of animation.materials) {
        const current = material.textures.get(slot);
        material.setTexture(slot, { ...current, texture: frame.texture, dimension: '2d' });
      }
    }
    for (const entry of this.moving.keys()) this.redraw(entry, delta);
  }

  /** Move a self-drawing texture on by `delta` seconds and upload it if its picture changed. */
  redraw(entry: GpuTextureEntry, delta: number): void {
    const { procedure, uploaded: { texture } } = entry;
    if (!procedure?.update(delta)) return;
    const { texels, width, height, single } = procedure;
    const normals = entry.normalMap ? heightNormalLevels(texels, width, height, bumpScaling(entry.txi)) : null;
    if (normals) {
      normals.forEach((level, i) => writeRGBALevel(this.device, texture.handle, level.data, level.width, level.height, i, 0));
      return;
    }
    writeRGBALevel(this.device, texture.handle, single ? greyTexels(texels) : texels, width, height, 0, 0);
    if (texture.handle.mipLevelCount > 1) this.mipmaps.generate(texture);
  }

  /**
   * Load the area's dirt volumes (dirtytex, dirtytex2, dirtytex3): each is a
   * TXI dirty procedure, generated from the matching ARE dirt layer. Null
   * clears them (areas without dirt).
   */
  setDirt(dirt: IAreaDirtProperties | null): void {
    const previous = this.dirt;
    this.dirt = dirt ? DIRT_TEXTURE_NAMES.map((name, slot) => this.loadDirtTexture(name, dirt.layers?.[slot]).catch((error): null => {
      console.warn(`GpuTextureCache: failed to load dirt ${name}`, error);
      return null;
    })) : [];
    for (const old of previous) void old.then((t) => t?.texture.dispose());
  }

  /** An area dirt volume by slot (0..2), or null. */
  dirtTexture(slot: number): Promise<DirtTexture | null> {
    return this.dirt[slot] ?? Promise.resolve(null);
  }

  private async loadDirtTexture(name: string, layer: IAreaDirtProperties['layers'][number] | undefined): Promise<DirtTexture | null> {
    if (!layer || !isDirtProcedure(await loadLoneTxi(name))) return null;
    const volume = generateDirtVolume(layer);
    if (!volume) return null;
    const texture = new Texture(this.device, {
      label: name,
      size: [volume.size, volume.size, volume.size],
      dimension: '3d',
      format: 'rgba8unorm',
      usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST,
    });
    this.device.queue.writeTexture(
      { texture: texture.handle },
      volume.data,
      { bytesPerRow: volume.size * 4, rowsPerImage: volume.size },
      [volume.size, volume.size, volume.size],
    );
    return { texture, add: volume.add };
  }

  /** Bind a lightmap's array to a material's 'lightmap' slot; kept current if the pool grows. */
  bindLightmap(material: Material, entry: GpuLightmapEntry): void {
    material.setTexture('lightmap', { texture: entry.pool.texture, dimension: '2d-array' });
    let users = this.lightmapUsers.get(entry.pool);
    if (!users) this.lightmapUsers.set(entry.pool, users = new Map());
    users.set(material, entry.pool.generation);
  }

  /** Re-point materials at pools that grew since they were bound. Call once per frame. */
  refreshLightmapBindings(): void {
    for (const [pool, users] of this.lightmapUsers) {
      // Materials bind at the pool's current generation, so none is behind until it moves.
      if (this.lightmapsRefreshed.get(pool) === pool.generation) continue;
      this.lightmapsRefreshed.set(pool, pool.generation);
      for (const [material, generation] of users) {
        if (generation === pool.generation) continue;
        material.setTexture('lightmap', { texture: pool.texture, dimension: '2d-array' });
        users.set(material, pool.generation);
      }
    }
  }

  /** Lightmap array pools (for stats and bind-group invalidation). */
  get lightmapPools(): readonly TextureLayerPool[] {
    return [...this.pools.values()];
  }

  dispose(): void {
    this.setDirt(null);
    for (const pool of this.pools.values()) pool.dispose();
    this.pools.clear();
    for (const entry of this.textures.values()) void entry.then((e) => e?.uploaded.texture.dispose());
    this.textures.clear();
    this.lightmaps.clear();
    this.upscaler?.dispose();
    this.upscaler = null;
  }

  private async loadTexture(name: string): Promise<GpuTextureEntry | null> {
    const found = await findTextureSource(name);
    if (!found) return null;
    const mode = this.upscaleMode;
    const upscaler = found.upscale && mode !== TextureUpscaleMode.Off ? await this.loadUpscaler() : null;
    return this.upload(name, found, upscaler ? mode : TextureUpscaleMode.Off);
  }

  private async loadUpscaler(): Promise<GpuTextureUpscaler | null> {
    if (this.upscaler) return this.upscaler;
    try {
      const anime4k = await GpuTextureUpscaler.load();
      return this.upscaler ??= new GpuTextureUpscaler(this.device, this.mipmaps, anime4k);
    } catch (error) {
      console.warn('GpuTextureCache: texture upscaler unavailable', error);
      this.upscaleMode = TextureUpscaleMode.Off;
      return null;
    }
  }

  private upload(name: string, found: FoundTexture, upscale = TextureUpscaleMode.Off): GpuTextureEntry {
    const options = { bc: this.bc, mipmaps: this.mipmaps };
    const sources = found.frames ?? [found.source];
    const normals = found.oneChannel && found.txi.isbumpmap ? heightMapSources(sources, bumpScaling(found.txi)) : null;
    const frames = (normals ?? sources).map((source) => {
      if (upscale !== TextureUpscaleMode.Off && this.upscaler && GpuTextureUpscaler.accepts(source)) {
        try {
          return this.upscaler.upscale(source, upscale);
        } catch (error) {
          console.warn(`GpuTextureCache: failed to upscale ${name}`, error);
        }
      }
      // A font atlas, or a texture whose settings say so, keeps its full-size
      // level alone: no levels built below it.
      const levels = isFontAtlas(found.txi) || !found.txi.mipMap
        ? { ...source, generateMipmaps: false, layers: source.layers.map((layer) => layer.slice(0, 1)) }
        : source;
      return createTextureFromSource(this.device, levels, options);
    });
    const fps = found.txi.fps > 0 ? found.txi.fps : 1;
    const alpha = resolveAlpha(found);
    if (alpha.additive) for (const frame of frames) this.additiveTextures.add(frame.texture);
    const entry: GpuTextureEntry = { name, uploaded: frames[0], frames, fps, txi: found.txi, alpha, kind: found.kind, normalMap: !!normals };
    const { source } = found;
    const base = source.layers.length === 1 ? source.layers[0][0] : undefined;
    // Only uncompressed pictures draw themselves; a compressed one stays as it is.
    if (isProceduralTexture(found.txi) && source.format === 'rgba8' && base) {
      entry.procedure = new ProceduralTexture(found.txi, base.data, source.width, source.height, !!found.oneChannel);
    }
    return entry;
  }

  /**
   * A texture's level 0 alpha on the CPU (rows as uploaded, so row y is
   * v = (y + 0.5) / height), or null when it has none. Read from the source
   * again rather than kept from the upload.
   */
  alpha(name: string): Promise<GpuTextureAlphaChannel | null> {
    const key = name.toLowerCase();
    let entry = this.alphas.get(key);
    if (!entry) {
      entry = findTextureSource(key).then((found) => found ? alphaChannel(found) : null).catch((): null => null);
      this.alphas.set(key, entry);
    }
    return entry;
  }

  /** Whether a texture loaded here is drawn additively (TXI `blending additive`). */
  isAdditive(texture: object | null | undefined): boolean {
    return !!texture && this.additiveTextures.has(texture);
  }

  private async loadLightmapLayer(name: string): Promise<GpuLightmapEntry | null> {
    const found = await findTextureSource(name);
    if (!found) return null;
    const source = { ...found.source, layers: [found.source.layers[0]] };
    const key = TextureLayerPool.keyFor(source, this.bc);
    let pool = this.pools.get(key);
    if (!pool) {
      const compressed = key.startsWith('bc');
      pool = new TextureLayerPool(this.device, {
        label: `lightmaps:${key}`,
        width: source.width,
        height: source.height,
        format: compressed ? bcGpuFormat(source.format) : 'rgba8unorm',
        mipLevelCount: compressed ? Math.max(1, source.layers[0].length) : undefined,
        initialLayers: 16,
      }, compressed ? undefined : this.mipmaps);
      this.pools.set(key, pool);
    }
    return { name, pool, layer: pool.add(source) };
  }
}

/** One texture level's alpha, a byte per texel. */
export interface GpuTextureAlphaChannel {
  width: number;
  height: number;
  alpha: Uint8Array;
}

function alphaChannel(found: FoundTexture): GpuTextureAlphaChannel | null {
  const source = found.source;
  const level = source.layers[0]?.[0];
  if (!found.hasAlpha || !level || source.format === 'bc1') return null;
  const { width, height } = level;
  const rgba = source.format === 'rgba8' || source.format === 'bgra8' ? level.data : decodeBC(source.format, level.data, width, height);
  const alpha = new Uint8Array(width * height);
  for (let i = 0; i < alpha.length; i++) alpha[i] = rgba[i * 4 + 3];
  return { width, height, alpha };
}

interface FoundTexture {
  source: TextureSource;
  /** Cycle-texture frames, frame 0 first. */
  frames?: TextureSource[];
  txi: TXI;
  /** TPC header alphaTest: the texture's average alpha (1 = opaque); undefined for TGA. */
  headerAlphaTest?: number;
  hasAlpha: boolean;
  kind: 'tga' | 'tpc';
  /** The file holds one value a texel (rgba8 here, the same in every colour): a height map when its TXI says isbumpmap. */
  oneChannel?: boolean;
  /** A game texture AI Texture Upscaling may double (not painted GUI images, screenshots or bump maps). */
  upscale?: boolean;
}

/** Whether a game texture is one AI Texture Upscaling applies to: a bump map's values are not an image, and a moving texture is redrawn at its own size. */
function upscalable(txi: TXI): boolean {
  return !txi.isbumpmap && !isFontAtlas(txi) && !isProceduralTexture(txi);
}

function bumpScaling(txi: TXI): number {
  return typeof txi.bumpMapScaling === 'number' ? txi.bumpMapScaling : 1;
}

/** Height map pictures (rgba8, the height in every colour) as normal maps with their smaller levels, or null when one can't convert. */
function heightMapSources(sources: TextureSource[], scaling: number): TextureSource[] | null {
  const out: TextureSource[] = [];
  for (const source of sources) {
    if (source.format !== 'rgba8' || source.layers.length !== 1) return null;
    const { data } = source.layers[0][0];
    const heights = new Uint8Array(source.width * source.height);
    for (let i = 0; i < heights.length; i++) heights[i] = data[i * 4];
    const levels = heightNormalLevels(heights, source.width, source.height, scaling);
    if (!levels) return null;
    out.push({ ...source, width: levels[0].width, height: levels[0].height, layers: [levels], generateMipmaps: false });
  }
  return out;
}

/** One value a texel as opaque grey. */
function greyTexels(values: Uint8Array): Uint8Array {
  const out = new Uint8Array(values.length * 4);
  for (let i = 0; i < values.length; i++) {
    out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = values[i];
    out[i * 4 + 3] = 255;
  }
  return out;
}

/** Whether every texel is a grey: an in-memory picture that could have come from a one-channel file. */
function isGrey(data: Uint8Array): boolean {
  for (let i = 0; i < data.length; i += 4) if (data[i] !== data[i + 1] || data[i] !== data[i + 2]) return false;
  return true;
}

/**
 * A font atlas (TXI numchars): its glyphs sit edge to edge. The GUI filters
 * each glyph from the shipped level within the glyph's own rect (and averages
 * taps itself when text is drawn small); smaller levels or an upscaled copy
 * would average neighbouring glyphs together, so neither is built.
 */
function isFontAtlas(txi: TXI): boolean {
  return txi.numchars > 0;
}

/** Whether a texture name is a file in the game folder (a save's Screen.tga) rather than a resref. */
export function isLocalTexturePath(name: string): boolean {
  return /[\\/]/.test(name) && /\.tga(#\d+)?$/i.test(name);
}

/** Top-down RGBA pixels as a texture, treated like a TGA. */
function imageTextureSource(key: string, pixels: Uint8Array | Uint8ClampedArray, width: number, height: number, txi: TXI): FoundTexture {
  const data = flipRows(pixels, width, height);
  const source: TextureSource = { label: key, format: 'rgba8', width, height, layers: [[{ data, width, height }]] };
  return { source, frames: sliceTGACycle(key, data, width, height, 2, txi), txi, hasAlpha: true, kind: 'tga', oneChannel: txi.isbumpmap && isGrey(data) };
}

/** An area dirt volume and whether it adds to the diffuse colour (else subtracts). */
export interface DirtTexture {
  texture: Texture;
  add: boolean;
}

/** The dirt and film noise textures ship as a TXI alone (no image): the procedure is the texture. */
async function loadLoneTxi(name: string): Promise<TXI | null> {
  const buffer = await ResourceLoader.loadResource(ResourceTypes.txi, name).catch((): Uint8Array | undefined => undefined);
  return buffer?.length ? new TXI(buffer) : null;
}

export function isDirtProcedure(txi: TXI | null): boolean {
  const procedure = txi?.procedureType;
  return procedure === TXIPROCEDURETYPE.DIRTY || procedure === TXIPROCEDURETYPE.DIRTY2 || procedure === TXIPROCEDURETYPE.DIRTY3;
}

/**
 * The mouse cursor looks: blue, white and black art with no green of its own,
 * drawn only as the cursor, where alpha is always transparency.
 */
function isCursorArt(name: string): boolean {
  return /^gui_mp_/i.test(name);
}

/** A texture that is a TXI alone but draws itself (the film noise): blank until its first picture. */
function blankProcedureSource(name: string, txi: TXI | null): FoundTexture | null {
  if (!txi || !isProceduralTexture(txi)) return null;
  const width = txi.defaultWidth, height = txi.defaultHeight;
  if (!(width > 0) || !(height > 0)) return null;
  const data = new Uint8Array(width * height * 4);
  return { source: { label: name, format: 'rgba8', width, height, layers: [[{ data, width, height }]], generateMipmaps: false }, txi, hasAlpha: true, kind: 'tga' };
}

/** A font sheet's full-size picture and letter cells, with its pixels as stored (compressed or not). */
export async function loadFontSheet(name: string): Promise<(FontSheet & { stored: Uint8Array }) | null> {
  const found = await findTextureSource(name);
  const level = found?.source.layers[0]?.[0];
  if (!found || !level) return null;
  const { format } = found.source, { width, height } = level;
  const stored = level.data as Uint8Array;
  const rgba = format === 'rgba8' ? stored : format === 'bc1' || format === 'bc2' || format === 'bc3' ? decodeBC(format, stored, width, height) : null;
  if (!rgba) return null;
  return { width, height, rgba, stored, upperLeft: found.txi.upperleftcoords, lowerRight: found.txi.lowerrightcoords };
}

async function findTextureSource(name: string): Promise<FoundTexture | null> {
  const painted = GUI_IMAGES.get(name);
  if (painted) return imageTextureSource(name, painted.pixels, painted.width, painted.height, new TXI(painted.oneLevel ? 'mipmap 0' : ''));
  if (isLocalTexturePath(name)) {
    // A trailing #n only makes the name unique (a rewritten save screenshot).
    const local = await GameFileSystem.readFile(name.replace(/#\d+$/, '')).catch((): Uint8Array | undefined => undefined);
    return local?.length ? tgaTextureSource(name, local, new TXI('')) : null;
  }
  const tga = await TextureLoader.tpcLoader.prefersTPC(name) ? undefined : await ResourceLoader.loadResource(ResourceTypes.tga, name).catch((): Uint8Array | undefined => undefined);
  if (tga?.length) {
    const txi = await loadTextureSettings(name);
    return { ...tgaTextureSource(name, tga, txi), upscale: upscalable(txi) };
  }

  const found = await TextureLoader.tpcLoader.findPicture(name).catch((): null => null);
  if (!found?.buffer) return blankProcedureSource(name, await loadLoneTxi(name));
  const tpc = new TPCObject({ filename: name, file: found.buffer, pack: found.pack });
  const dds = tpc.getDDS(true);
  const txi = await loadTextureSettings(name, found.converted ? undefined : tpc.txi);
  const format = tpcFormat(dds.format);
  if (format === 'bc3' && isCursorArt(name)) {
    for (const m of dds.mipmaps as { data: Uint8Array; width: number; height: number }[]) {
      despillBC3(m.data, m.width, m.height);
      recolorBC3TransparentTexels(m.data, m.width, m.height);
    }
  }
  const mipCount = Math.max(1, dds.mipmapCount | 0);
  const faceCount = dds.isCubemap ? Math.max(1, Math.floor(dds.mipmaps.length / mipCount)) : 1;
  const frameCount = Math.max(1, dds.frameCount | 0);
  const oneChannel = !tpc.header.compressed && tpc.header.encoding === ENCODING.GRAY;
  if (tpc.txi.procedureType === TXIPROCEDURETYPE.CYCLE && frameCount > 1) {
    // Each frame is its own mip chain, frame after frame.
    const frames: TextureSource[] = [];
    for (let f = 0; f < frameCount; f++) {
      const levels = dds.mipmaps.slice(f * mipCount, f * mipCount + mipCount).map((m: { data: Uint8Array; width: number; height: number }) => ({ data: m.data, width: m.width, height: m.height }));
      frames.push({ label: `${name}#${f}`, format, width: dds.width, height: dds.height, layers: [levels] });
    }
    return { source: frames[0], frames, txi, headerAlphaTest: tpc.header.alphaTest, hasAlpha: format !== 'bc1', kind: 'tpc', oneChannel, upscale: upscalable(txi) && !isCursorArt(name) };
  }
  const layers = [];
  for (let face = 0; face < faceCount; face++) {
    layers.push(dds.mipmaps.slice(face * mipCount, face * mipCount + mipCount).map((m: { data: Uint8Array; width: number; height: number }) => ({ data: m.data, width: m.width, height: m.height })));
  }
  return {
    source: { label: name, format, width: dds.width, height: dds.height, layers, dimension: dds.isCubemap ? 'cube' : '2d' },
    txi,
    headerAlphaTest: tpc.header.alphaTest,
    hasAlpha: format !== 'bc1',
    kind: 'tpc',
    oneChannel,
    upscale: upscalable(txi) && !isCursorArt(name),
  };
}

/** The cube side each of a TGA's six pictures goes to, and its clockwise quarter turns on the way (both games). */
const TGA_CUBE_SIDES = [1, 0, 2, 3, 4, 5];
const TGA_CUBE_TURNS = [3, 1, 0, 2, 2, 0];

/** A TGA's six pictures as the sides of a cube map. */
export function arrangeCubeFaces(pictures: readonly Uint8Array[], size: number): Uint8Array[] {
  const sides: Uint8Array[] = [];
  pictures.forEach((picture, i) => {
    let side = picture;
    for (let turn = 0; turn < TGA_CUBE_TURNS[i]; turn++) side = PixelManager.Rotate90deg(side, 4, size, size);
    sides[TGA_CUBE_SIDES[i]] = side;
  });
  return sides;
}

/** An uncompressed TGA (cubemaps and cycle sheets included) as an upload source. */
function tgaTextureSource(name: string, tga: Uint8Array, txi: TXI): FoundTexture {
  const decoded = decodeTGA(tga);
  const layers = decoded.faces
    ? arrangeCubeFaces(decoded.faces, decoded.width).map((data) => [{ data, width: decoded.width, height: decoded.width }])
    : [[{ data: decoded.data, width: decoded.width, height: decoded.height }]];
  const source: TextureSource = { label: name, format: 'rgba8', width: decoded.width, height: decoded.faces ? decoded.width : decoded.height, layers };
  return { source, frames: decoded.faces ? undefined : sliceTGACycle(name, decoded.data, decoded.width, decoded.height, decoded.origin, txi), txi, hasAlpha: decoded.hasAlpha, kind: 'tga', oneChannel: tga[2] === 3 || tga[2] === 11 };
}

/**
 * Cut an uncompressed cycle contact sheet into frames: frame i is cell
 * (i % numx, i / numx), counted from the bottom row for bottom-origin files
 * and from the top row otherwise (rows here are bottom-up).
 */
export function sliceTGACycle(name: string, data: Uint8Array, width: number, height: number, origin: number, txi: TXI): TextureSource[] | undefined {
  if (txi.procedureType !== TXIPROCEDURETYPE.CYCLE) return undefined;
  const numx = txi.numx | 0, numy = txi.numy | 0;
  if (numx < 1 || numy < 1 || numx * numy < 2) return undefined;
  const frameW = Math.floor(width / numx), frameH = Math.floor(height / numy);
  if (frameW < 1 || frameH < 1) return undefined;
  const bottomOrigin = origin === 0 || origin === 1;
  const frames: TextureSource[] = [];
  for (let i = 0; i < numx * numy; i++) {
    const col = i % numx;
    const rowFromIndex = Math.floor(i / numx);
    const cellRow = bottomOrigin ? rowFromIndex : numy - 1 - rowFromIndex;
    const out = new Uint8Array(frameW * frameH * 4);
    for (let y = 0; y < frameH; y++) {
      const src = ((cellRow * frameH + y) * width + col * frameW) * 4;
      out.set(data.subarray(src, src + frameW * 4), y * frameW * 4);
    }
    frames.push({ label: `${name}#${i}`, format: 'rgba8', width: frameW, height: frameH, layers: [[{ data: out, width: frameW, height: frameH }]] });
  }
  return frames;
}

/** Top-down rows to the bottom-up order decoded TGAs use. */
function flipRows(pixels: Uint8Array | Uint8ClampedArray, width: number, height: number): Uint8Array {
  const row = width * 4;
  const out = new Uint8Array(row * height);
  for (let y = 0; y < height; y++) out.set(pixels.subarray((height - 1 - y) * row, (height - y) * row), y * row);
  return out;
}

function tpcFormat(format: PixelFormat): TextureSourceFormat {
  switch (format) {
    case PixelFormat.DXT1: return 'bc1';
    case PixelFormat.DXT3: return 'bc2';
    case PixelFormat.DXT5: return 'bc3';
    case PixelFormat.B8G8R8A8: return 'bgra8';
    default: return 'rgba8';
  }
}

function bcGpuFormat(format: TextureSourceFormat): GPUTextureFormat {
  return format === 'bc1' ? 'bc1-rgba-unorm' : format === 'bc2' ? 'bc2-rgba-unorm' : 'bc3-rgba-unorm';
}

/** "blending punchthrough" textures draw only where their alpha is above this. */
export const PUNCHTHROUGH_ALPHA = 0.35;

/** Blended textures leave out their fully clear texels, which then hide nothing. */
export const BLENDED_ALPHA = 1 / 512;

/**
 * How a texture's alpha draws. The number in the TPC header is the texture's
 * average alpha: below 1 it has see-through texels and blends. It is never the
 * cut-off: punchthrough textures all cut out at the same level. Alpha that
 * masks an envmap does neither.
 */
export function resolveAlpha(found: Pick<FoundTexture, 'txi' | 'hasAlpha' | 'headerAlphaTest'>): GpuTextureAlpha {
  const txi = found.txi;
  const additive = txi.blending === TXIBlending.ADDITIVE;
  const punchthrough = txi.blending === TXIBlending.PUNCHTHROUGH;
  const envMask = txi.envMapTexture != null;
  const alpha: GpuTextureAlpha = { transparent: false, alphaTest: 0, ignoreAlpha: !found.hasAlpha || envMask, additive, decal: !!txi.decal };
  const averageAlpha = found.headerAlphaTest;
  if (punchthrough) {
    alpha.alphaTest = PUNCHTHROUGH_ALPHA;
  } else if (averageAlpha !== undefined && averageAlpha !== 1 && !alpha.ignoreAlpha) {
    alpha.transparent = true;
    if (!additive) alpha.alphaTest = BLENDED_ALPHA;
  }
  if (alpha.decal) alpha.transparent = true;
  return alpha;
}
