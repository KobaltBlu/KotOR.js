import {
  createTextureFromSource, type Material, MipmapGenerator, TextureLayerPool,
  type TextureSource, type TextureSourceFormat, type UploadedTexture,
} from "@gpu";
import { PixelFormat } from "@core/enums/graphics/tpc/PixelFormat";
import { TXIBlending } from "@core/enums/graphics/txi/TXIBlending";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { TPCObject } from "@core/resource/TPCObject";
import { TXI } from "@core/resource/TXI";
import { decodeTGA } from "@core/utility/TGADecoder";
import { ResourceLoader } from "@core/loaders/ResourceLoader";
import { TextureLoader } from "@engine/loaders/TextureLoader";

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
  uploaded: UploadedTexture;
  txi: TXI;
  alpha: GpuTextureAlpha;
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
export class GpuTextureCache {
  private readonly textures = new Map<string, Promise<GpuTextureEntry | null>>();
  private readonly lightmaps = new Map<string, Promise<GpuLightmapEntry | null>>();
  private readonly pools = new Map<string, TextureLayerPool>();
  /** Materials sampling each pool, with the pool generation they were bound at. */
  private readonly lightmapUsers = new Map<TextureLayerPool, Map<Material, number>>();
  readonly mipmaps: MipmapGenerator;

  constructor(readonly device: GPUDevice, readonly bc: boolean) {
    this.mipmaps = new MipmapGenerator(device);
  }

  load(name: string): Promise<GpuTextureEntry | null> {
    const key = name.toLowerCase();
    let entry = this.textures.get(key);
    if (!entry) {
      entry = this.loadTexture(key).catch((error): null => {
        console.warn(`GpuTextureCache: failed to load ${key}`, error);
        return null;
      });
      this.textures.set(key, entry);
    }
    return entry;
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
    for (const pool of this.pools.values()) pool.dispose();
    this.pools.clear();
    for (const entry of this.textures.values()) void entry.then((e) => e?.uploaded.texture.dispose());
    this.textures.clear();
    this.lightmaps.clear();
  }

  private async loadTexture(name: string): Promise<GpuTextureEntry | null> {
    const found = await findTextureSource(name);
    if (!found) return null;
    const uploaded = createTextureFromSource(this.device, found.source, { bc: this.bc, mipmaps: this.mipmaps });
    return { name, uploaded, txi: found.txi, alpha: resolveAlpha(found) };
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

interface FoundTexture {
  source: TextureSource;
  txi: TXI;
  /** TPC header alphaTest (1 = opaque); undefined for TGA. */
  headerAlphaTest?: number;
  pixelFormat?: PixelFormat;
  hasAlpha: boolean;
}

/** TGA (with optional .txi) first, then TPC, matching TextureLoader. */
async function findTextureSource(name: string): Promise<FoundTexture | null> {
  const tga = await ResourceLoader.loadResource(ResourceTypes.tga, name).catch((): Uint8Array | undefined => undefined);
  if (tga?.length) {
    const decoded = decodeTGA(tga);
    let txi = new TXI('');
    const txiBuffer = await ResourceLoader.loadResource(ResourceTypes.txi, name).catch((): Uint8Array | undefined => undefined);
    if (txiBuffer?.length) txi = new TXI(txiBuffer);
    const layers = decoded.faces
      ? decoded.faces.map((data) => [{ data, width: decoded.width, height: decoded.width }])
      : [[{ data: decoded.data, width: decoded.width, height: decoded.height }]];
    return {
      source: { label: name, format: 'rgba8', width: decoded.width, height: decoded.faces ? decoded.width : decoded.height, layers },
      txi,
      hasAlpha: decoded.hasAlpha,
    };
  }

  const found = await TextureLoader.tpcLoader.findTPC(name).catch((): null => null);
  if (!found?.buffer) return null;
  const tpc = new TPCObject({ filename: name, file: found.buffer, pack: found.pack });
  const dds = tpc.getDDS(true);
  const format = tpcFormat(dds.format);
  const mipCount = Math.max(1, dds.mipmapCount | 0);
  const faceCount = dds.isCubemap ? Math.max(1, Math.floor(dds.mipmaps.length / mipCount)) : 1;
  const layers = [];
  for (let face = 0; face < faceCount; face++) {
    layers.push(dds.mipmaps.slice(face * mipCount, face * mipCount + mipCount).map((m: { data: Uint8Array; width: number; height: number }) => ({ data: m.data, width: m.width, height: m.height })));
  }
  return {
    source: { label: name, format, width: dds.width, height: dds.height, layers, dimension: dds.isCubemap ? 'cube' : '2d' },
    txi: tpc.txi,
    headerAlphaTest: tpc.header.alphaTest,
    pixelFormat: dds.format,
    hasAlpha: format !== 'bc1',
  };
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

/**
 * The alpha rules TextureLoader applies when a texture binds to a material:
 * a TPC header alphaTest below 1 makes the material transparent unless the
 * TXI says punchthrough (or the alpha is an envmap mask); punchthrough and
 * non-DXT5 alpha-tested textures cut out instead of blending.
 */
function resolveAlpha(found: FoundTexture): GpuTextureAlpha {
  const txi = found.txi;
  const additive = txi.blending === TXIBlending.ADDITIVE;
  const punchthrough = txi.blending === TXIBlending.PUNCHTHROUGH;
  const envMask = txi.envMapTexture != null;
  const alpha: GpuTextureAlpha = { transparent: false, alphaTest: 0, ignoreAlpha: !found.hasAlpha || envMask, additive, decal: !!txi.decal };
  const headerAlpha = found.headerAlphaTest;
  if (headerAlpha !== undefined && headerAlpha !== 1 && !envMask) {
    if (!punchthrough) alpha.transparent = true;
    if ((headerAlpha && found.pixelFormat !== PixelFormat.DXT5) || punchthrough) {
      alpha.alphaTest = headerAlpha || 0.5;
      alpha.transparent = false;
    }
  } else if (punchthrough) {
    alpha.alphaTest = 0.5;
  }
  if (alpha.decal) alpha.transparent = true;
  return alpha;
}
