import { Box3, Sphere, Vector3 } from "@math";
import { Geometry, Group, Instances, Material, Mesh, Texture, TextureUsage, type ShaderLibrary } from "@gpu";
import {
  GRASS_ALPHA_TEST_DEFAULT,
  GRASS_BLADE_SEGMENTS,
  GRASS_CLUMP_CARDS,
  colorFromAreDword,
  computeGrassLodFraction,
  grassInstanceRank,
  grassVisibleInstanceCount,
} from "@engine/managers/grass/grassHelpers";
import type { GrassBladePlacement, GrassRoomLayout } from "@engine/managers/grass/grassPlacement";
import type { GpuTextureCache } from "@engine/render/gpu/GpuTextureCache";
import odysseyGrassSource from "@engine/render/gpu/shaders/odysseyGrass.wgsl";

export const ODYSSEY_GRASS_SHADER = 'odysseyGrass';

/** Floats per clump in the instance buffer (see GrassInstance in odysseyGrass.wgsl). */
export const GRASS_INSTANCE_FLOATS = 24;

export function registerGrassShader(shaders: ShaderLibrary): void {
  if (!shaders.has(ODYSSEY_GRASS_SHADER)) shaders.register(ODYSSEY_GRASS_SHADER, odysseyGrassSource);
}

/** ARE grass settings the renderer needs. */
export interface GrassLook {
  textureName?: string;
  quadSize?: number;
  ambient?: number;
  diffuse?: number;
}

/**
 * One clump in the clump's own basis: crossed cards 60 degrees apart, each
 * split into vertical segments so the shader can curve it. x/z across, y up
 * (0..quadSize); uv.y is the height along the blade; quadIdx the card.
 */
export function createGrassClumpGeometry(quadSize: number): Geometry {
  const cards = GRASS_CLUMP_CARDS;
  const segs = GRASS_BLADE_SEGMENTS;
  const rows = segs + 1;
  const vertsPerCard = rows * 2;
  const half = quadSize * 0.5;
  const positions = new Float32Array(cards * vertsPerCard * 3);
  const uvs = new Float32Array(cards * vertsPerCard * 2);
  const quadIdx = new Float32Array(cards * vertsPerCard);
  const indices: number[] = [];
  for (let c = 0; c < cards; c++) {
    const angle = (c / cards) * Math.PI;
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);
    // Nudge each card off-centre so clumps don't read as perfect stars.
    const ox = Math.cos(angle + 1.9) * quadSize * 0.08;
    const oz = Math.sin(angle + 1.9) * quadSize * 0.08;
    const base = c * vertsPerCard;
    for (let r = 0; r < rows; r++) {
      const t = r / segs;
      // Cards taper slightly toward the tip.
      const w = half * (1 - 0.12 * t);
      for (let side = 0; side < 2; side++) {
        const v = base + r * 2 + side;
        const sgn = side === 0 ? -1 : 1;
        positions[v * 3] = ox + dx * w * sgn;
        positions[v * 3 + 1] = t * quadSize;
        positions[v * 3 + 2] = oz + dz * w * sgn;
        uvs[v * 2] = side;
        uvs[v * 2 + 1] = t;
        quadIdx[v] = c;
      }
      if (r < segs) {
        const i0 = base + r * 2;
        indices.push(i0, i0 + 1, i0 + 3, i0, i0 + 3, i0 + 2);
      }
    }
  }
  const geometry = new Geometry();
  geometry.name = 'grass-clump';
  geometry.setAttribute('position', positions, 3);
  geometry.setAttribute('uv', uvs, 2);
  geometry.setAttribute('quadIdx', quadIdx, 1);
  geometry.setIndex(Uint16Array.from(indices));
  return geometry;
}

/**
 * Pack a bin's clumps (already shuffled) into GrassInstance records; `bounds`
 * receives their roots' local bounds.
 */
export function packGrassInstances(clumps: readonly GrassBladePlacement[], bounds: Box3): Float32Array {
  const data = new Float32Array(clumps.length * GRASS_INSTANCE_FLOATS);
  bounds.makeEmpty();
  const root = new Vector3();
  for (let i = 0; i < clumps.length; i++) {
    const clump = clumps[i];
    const e = clump.matrix.elements;
    const o = i * GRASS_INSTANCE_FLOATS;
    data[o] = e[0]; data[o + 1] = e[1]; data[o + 2] = e[2]; data[o + 3] = e[12];
    data[o + 4] = e[4]; data[o + 5] = e[5]; data[o + 6] = e[6]; data[o + 7] = e[13];
    data[o + 8] = e[8]; data[o + 9] = e[9]; data[o + 10] = e[10]; data[o + 11] = e[14];
    data[o + 12] = clump.grassQuads[0]; data[o + 13] = clump.grassQuads[1]; data[o + 14] = clump.grassQuads[2];
    data[o + 15] = grassInstanceRank(i, clumps.length);
    data[o + 16] = clump.seed; data[o + 17] = clump.brightness; data[o + 18] = clump.dryness;
    data[o + 20] = clump.lightmapUV.x; data[o + 21] = clump.lightmapUV.y;
    bounds.expandByPoint(root.set(e[12], e[13], e[14]));
  }
  return data;
}

/** The ARE grass tint: halfway between ambient and diffuse, white when both are unset. */
export function grassTint(look: GrassLook): [number, number, number] {
  const ambient = colorFromAreDword(look.ambient ?? 0);
  const diffuse = colorFromAreDword(look.diffuse ?? 0);
  if (ambient.r + ambient.g + ambient.b < 1e-4 && diffuse.r + diffuse.g + diffuse.b < 1e-4) return [1, 1, 1];
  return [(ambient.r + diffuse.r) / 2, (ambient.g + diffuse.g) / 2, (ambient.b + diffuse.b) / 2];
}

const GRASS_SAMPLER: GPUSamplerDescriptor = {
  magFilter: 'linear',
  minFilter: 'linear',
  mipmapFilter: 'linear',
  addressModeU: 'clamp-to-edge',
  addressModeV: 'clamp-to-edge',
};

const TRAMPLE_SAMPLER: GPUSamplerDescriptor = {
  magFilter: 'linear',
  minFilter: 'linear',
  addressModeU: 'repeat',
  addressModeV: 'repeat',
};

/** The area's trample field as a texture every grass material samples. */
export class GpuGrassTrample {
  readonly texture: Texture;
  private version = -1;

  constructor(readonly device: GPUDevice, readonly size: number) {
    this.texture = new Texture(device, {
      label: 'grass-trample',
      size: [size, size],
      format: 'rgba8unorm',
      usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST,
    });
  }

  /** Upload the field's texels when they changed. */
  sync(pixels: Uint8Array, version: number): void {
    if (version === this.version) return;
    this.version = version;
    this.device.queue.writeTexture({ texture: this.texture.handle }, pixels as Uint8Array<ArrayBuffer>, { bytesPerRow: this.size * 4 }, [this.size, this.size]);
  }

  dispose(): void {
    this.texture.dispose();
  }
}

/** Gusts grass bends away from at once (the rest are ignored). */
export const MAX_GRASS_GUSTS = 16;

/**
 * Point-source gusts (explosion blasts) as a 16 x 2 rgba16float texture every
 * grass material reads: row 0 centre relative to `origin` + radius, row 1
 * strength. Centres are stored near the camera so half floats keep them
 * precise; the origin and count go in each material's params3.
 */
export class GpuGrassGusts {
  readonly texture: Texture;
  readonly origin = new Vector3();
  count = 0;
  private readonly data = new Uint16Array(MAX_GRASS_GUSTS * 2 * 4);

  constructor(readonly device: GPUDevice) {
    this.texture = new Texture(device, {
      label: 'grass-gusts',
      size: [MAX_GRASS_GUSTS, 2],
      format: 'rgba16float',
      usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST,
    });
    this.device.queue.writeTexture({ texture: this.texture.handle }, this.data, { bytesPerRow: MAX_GRASS_GUSTS * 8 }, [MAX_GRASS_GUSTS, 2]);
  }

  /** Repack the frame's gusts around `origin` (the camera). */
  update(sources: readonly { position: { x: number; y: number; z: number }; radius: number; strength: number }[], origin: Vector3): void {
    const count = Math.min(sources.length, MAX_GRASS_GUSTS);
    if (count === 0 && this.count === 0) return;
    this.count = count;
    this.origin.copy(origin);
    const data = this.data;
    data.fill(0);
    for (let i = 0; i < count; i++) {
      const s = sources[i];
      const o = i * 4;
      data[o] = toHalf(s.position.x - origin.x);
      data[o + 1] = toHalf(s.position.y - origin.y);
      data[o + 2] = toHalf(s.position.z - origin.z);
      data[o + 3] = toHalf(s.radius);
      data[MAX_GRASS_GUSTS * 4 + o] = toHalf(s.strength);
    }
    this.device.queue.writeTexture({ texture: this.texture.handle }, data, { bytesPerRow: MAX_GRASS_GUSTS * 8 }, [MAX_GRASS_GUSTS, 2]);
  }

  dispose(): void {
    this.texture.dispose();
  }
}

const _f32 = new Float32Array(1);
const _u32 = new Uint32Array(_f32.buffer);
/** IEEE half-float bits (round to nearest, overflow to infinity). */
export function toHalf(value: number): number {
  _f32[0] = value;
  const x = _u32[0];
  const sign = (x >>> 16) & 0x8000;
  const exp = ((x >>> 23) & 0xff) - 127 + 15;
  const mantissa = x & 0x7fffff;
  if (exp <= 0) {
    if (exp < -10) return sign;
    const m = (mantissa | 0x800000) >>> (1 - exp);
    return sign | ((m + 0x1000) >>> 13);
  }
  if (exp >= 31) return sign | 0x7c00;
  return (sign | (exp << 10) | (mantissa >>> 13)) + ((mantissa >>> 12) & 1);
}

interface GrassBin {
  mesh: Mesh;
  instances: Instances;
  /** World-space bounds of the clump roots (nearest-distance LOD). */
  box: Box3;
  total: number;
}

const _closest = new Vector3();

/**
 * A room's grass: one instanced mesh per spatial bin, sharing the clump
 * geometry and the room's grass material. Each frame `update` draws the
 * prefix of each bin its distance keeps (bins are shuffled, so a prefix is
 * an even thinning) and feeds the wind and trample window.
 */
export class GpuGrass {
  readonly group = new Group();
  readonly material = new Material();
  private readonly bins: GrassBin[] = [];
  private gusts: GpuGrassGusts | null = null;

  private constructor(geometry: Geometry, layout: GrassRoomLayout) {
    this.group.name = 'grass';
    this.group.position.copy(layout.offset);
    const material = this.material;
    material.name = 'grass';
    material.shader = ODYSSEY_GRASS_SHADER;
    material.side = 'double';
    material.visible = false;
    for (const clumps of layout.bins) {
      const box = new Box3();
      const instances = new Instances(packGrassInstances(clumps, box), GRASS_INSTANCE_FLOATS);
      // Roots plus the tallest (widened, bent) blade.
      const sphere = new Sphere();
      box.getBoundingSphere(sphere);
      sphere.radius += geometryHeight(geometry) * 2.4;
      instances.boundingSphere = sphere;
      const mesh = new Mesh(geometry, material);
      mesh.name = 'grass-bin';
      mesh.instances = instances;
      this.group.add(mesh);
      this.bins.push({ mesh, instances, box: box.clone().translate(layout.offset), total: clumps.length });
    }
  }

  /** Grass for a room layout: the atlas, the AABB lightmap (when the clumps have UVs) and the trample field. */
  static async create(layout: GrassRoomLayout, look: GrassLook, textures: GpuTextureCache, trample: GpuGrassTrample | null, gusts: GpuGrassGusts | null = null): Promise<GpuGrass | null> {
    const quadSize = look.quadSize ?? 0;
    if (!(quadSize > 0) || !layout.bins.length) return null;
    const grass = new GpuGrass(createGrassClumpGeometry(quadSize), layout);
    const material = grass.material;
    const [r, g, b] = grassTint(look);
    material.color.setRGB(r, g, b);
    material.alphaTest = GRASS_ALPHA_TEST_DEFAULT;
    material.params[0] = quadSize;
    material.params[1] = 1;
    const name = (look.textureName || '').trim().toLowerCase() || 'grass';
    const lightmapName = (layout.lightmap ?? '').toLowerCase();
    const [atlas, lightmap] = await Promise.all([
      textures.load(name),
      lightmapName && lightmapName !== 'null' ? textures.load(lightmapName) : Promise.resolve(null),
    ]);
    if (!atlas || atlas.uploaded.dimension === 'cube') return null;
    material.setTexture('map', { texture: atlas.uploaded.texture, dimension: '2d', sampler: GRASS_SAMPLER });
    if (lightmap && lightmap.uploaded.dimension !== 'cube') {
      material.setTexture('lightmap', { texture: lightmap.uploaded.texture, dimension: '2d', sampler: { magFilter: 'linear', minFilter: 'linear' } });
      material.defines.USE_LIGHTMAP = true;
    }
    if (trample) {
      material.setTexture('trampleMap', { texture: trample.texture, dimension: '2d', sampler: TRAMPLE_SAMPLER });
      material.defines.USE_TRAMPLE = true;
    }
    if (gusts) {
      material.setTexture('gustMap', { texture: gusts.texture, dimension: '2d' });
      material.defines.USE_GUSTS = true;
    }
    grass.gusts = gusts;
    material.visible = true;
    material.markStateChanged();
    material.markDataChanged();
    return grass;
  }

  /** Clumps across every bin. */
  get clumpCount(): number {
    return this.bins.reduce((sum, bin) => sum + bin.total, 0);
  }

  /** Clumps drawn after the last update. */
  get drawnCount(): number {
    return this.bins.reduce((sum, bin) => sum + (bin.mesh.visible ? bin.instances.count : 0), 0);
  }

  /**
   * Per-frame LOD from the camera, the area wind and the trample window
   * (xy min corner, z size, w 1 when on).
   */
  update(camera: Vector3, wind: { x: number; y: number; z: number }, trampleWindow: { x: number; y: number; z: number; w: number } | null): void {
    for (const bin of this.bins) {
      bin.box.clampPoint(camera, _closest);
      const keep = computeGrassLodFraction(_closest.distanceTo(camera));
      bin.instances.count = grassVisibleInstanceCount(bin.total, keep);
      bin.mesh.visible = bin.instances.count > 0;
    }
    const params = this.material.params;
    params[3] = wind.x; params[4] = wind.y; params[5] = wind.z;
    if (trampleWindow) {
      params[7] = trampleWindow.x; params[8] = trampleWindow.y; params[9] = trampleWindow.z; params[10] = trampleWindow.w;
    } else {
      params[10] = 0;
    }
    const gusts = this.gusts;
    params[11] = gusts?.count ?? 0;
    if (gusts) { params[12] = gusts.origin.x; params[13] = gusts.origin.y; params[14] = gusts.origin.z; }
    this.material.markDataChanged();
  }
}

function geometryHeight(geometry: Geometry): number {
  const box = geometry.boundingBox ?? geometry.computeBoundingBox();
  return Math.max(box.max.y - box.min.y, 1e-3);
}
