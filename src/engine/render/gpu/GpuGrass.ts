import { Box3, Sphere, Vector3, type Frustum } from "@math";
import { toHalf } from "@engine/render/gpu/halfFloat";
import type { GpuGrassLean } from "@engine/render/gpu/GpuGrassLean";
import { Buffer, BufferUsage, Geometry, Group, Instances, Material, Mesh, ShaderStage, Texture, TextureUsage, type ComputeJob, type ShaderLibrary } from "@gpu";
import {
  GRASS_ALPHA_TEST_DEFAULT,
  GRASS_BLADE_SEGMENTS,
  GRASS_CLUMP_CARDS,
  colorFromAreDword,
  grassInstanceRank,
} from "@engine/managers/grass/grassDistribution";
import type { GrassBladePlacement, GrassRoomLayout } from "@engine/managers/grass/grassPlacement";
import type { GrassTrampleField } from "@engine/managers/grass/GrassTrampleField";
import {
  GRASS_CULL_BUCKETS,
  GRASS_CULL_JITTER_SLACK,
  GRASS_CULL_KEEP_SLACK,
  GRASS_CULL_RANGE_U32S,
  GRASS_CULL_REACH,
  collectGrassCullRanges,
  type GrassCullBin,
  type GrassCullRanges,
} from "@engine/render/gpu/grassCulling";
import { GRASS_DETAIL_HIGH, GRASS_DETAIL_PLAIN, GRASS_TRIM_CELLS, GRASS_TRIM_ROWS, GRASS_TRIM_TABLES, grassTrimTables, type GrassDetail } from "@engine/render/gpu/grassDetail";
import type { GpuTextureCache } from "@engine/render/gpu/GpuTextureCache";
import odysseyGrassSource from "@engine/render/gpu/shaders/odysseyGrass.wgsl";
import odysseyGrassCullSource from "@engine/render/gpu/shaders/odysseyGrassCull.wgsl";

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
  /** TSL only. */
  emissive?: number;
}

/**
 * One clump in the clump's own basis: crossed cards 60 degrees apart, each
 * split into vertical segments so the shader can curve it. x/z across, y up
 * (0..quadSize); uv.y is the height along the blade; quadIdx the card.
 * Plain grass is a single flat card.
 */
export function createGrassClumpGeometry(quadSize: number, plain = false): Geometry {
  const cards = plain ? 1 : GRASS_CLUMP_CARDS;
  const segs = plain ? 1 : GRASS_BLADE_SEGMENTS;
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
    const nudge = plain ? 0 : quadSize * 0.08;
    const ox = Math.cos(angle + 1.9) * nudge;
    const oz = Math.sin(angle + 1.9) * nudge;
    const base = c * vertsPerCard;
    for (let r = 0; r < rows; r++) {
      const t = r / segs;
      // Cards taper slightly toward the tip.
      const w = plain ? half : half * (1 - 0.12 * t);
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

/**
 * The light grass has of its own, added to the lightmap of the ground under
 * it: in TSL the area's third grass colour as it is (the other two do nothing),
 * in K1 Grass_Ambient in the area's ambient light. Black in every K1 area.
 */
export function grassLight(look: GrassLook): { color: [number, number, number]; inAmbient: boolean } {
  const inAmbient = look.emissive === undefined;
  const { r, g, b } = colorFromAreDword((inAmbient ? look.ambient : look.emissive) ?? 0);
  return { color: [r, g, b], inAmbient };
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
  private pixels: Uint8Array<ArrayBuffer> | null = null;

  constructor(readonly device: GPUDevice, readonly size: number) {
    this.texture = new Texture(device, {
      label: 'grass-trample',
      size: [size, size],
      format: 'rgba8unorm',
      usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST,
    });
  }

  /** Upload the field's texels when they changed. */
  sync(field: GrassTrampleField): void {
    if (field.version === this.version) return;
    this.pixels = field.pixels as Uint8Array<ArrayBuffer>;
    field.takeChanges(this.version, this.upload);
    this.version = field.version;
  }

  private readonly upload = (x: number, y: number, width: number, height: number): void => {
    const row = this.size * 4;
    this.device.queue.writeTexture({ texture: this.texture.handle, origin: [x, y] }, this.pixels!, { offset: y * row + x * 4, bytesPerRow: row }, [width, height]);
  };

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

/** Bytes of a GrassInstance record. */
const GRASS_INSTANCE_BYTES = GRASS_INSTANCE_FLOATS * 4;
/** Floats in the cull pass's CullParams uniform (see odysseyGrassCull.wgsl). */
const GRASS_CULL_PARAM_FLOATS = 44;
const GRASS_CULL_WORKGROUP = 64;
/**
 * Grass draws after the scene's other solid meshes, which hide some of it, and
 * the nearest room first: added to each room's distance from the camera.
 */
export const GRASS_RENDER_ORDER = 1000;

/** A room's cull dispatch. */
export interface GrassCullWork {
  group: GPUBindGroup;
  /** Cleared before the dispatch. */
  buckets: GPUBuffer;
  ranges: number;
  /** Clumps in the largest range. */
  widest: number;
}

/**
 * The compute job that culls every room's grass on the GPU (see
 * grassCulling.ts): rooms schedule themselves from `update` each frame, and
 * `begin` forgets last frame's.
 */
export class GpuGrassCuller implements ComputeJob {
  readonly layout: GPUBindGroupLayout;
  /** Sort clumps into distance buckets, find where each begins, copy the clumps there. */
  private readonly pipelines: readonly { pipeline: GPUComputePipeline; perClump: boolean }[];
  private readonly scheduled = new Set<GpuGrass>();
  private readonly jobs: GrassCullWork[] = [];

  constructor(readonly device: GPUDevice) {
    const module = device.createShaderModule({ label: 'odyssey-grass-cull', code: odysseyGrassCullSource });
    this.layout = device.createBindGroupLayout({
      label: 'odyssey-grass-cull',
      entries: [
        { binding: 0, visibility: ShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 1, visibility: ShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: ShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 3, visibility: ShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 4, visibility: ShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 5, visibility: ShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 6, visibility: ShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ],
    });
    const layout = device.createPipelineLayout({ bindGroupLayouts: [this.layout] });
    this.pipelines = ['cs_count', 'cs_starts', 'cs_place'].map((entryPoint) => ({
      pipeline: device.createComputePipeline({ label: `odyssey-grass-cull:${entryPoint}`, layout, compute: { module, entryPoint } }),
      perClump: entryPoint !== 'cs_starts',
    }));
  }

  /** A new frame: no room is culled until it updates. */
  begin(): void {
    this.scheduled.clear();
  }

  schedule(grass: GpuGrass): void {
    this.scheduled.add(grass);
  }

  unschedule(grass: GpuGrass): void {
    this.scheduled.delete(grass);
  }

  encode(encoder: GPUCommandEncoder, timestampWrites?: (label: string) => GPUComputePassTimestampWrites | undefined): void {
    const jobs = this.jobs;
    jobs.length = 0;
    for (const grass of this.scheduled) {
      const work = grass.cullWork;
      if (!work) continue;
      encoder.clearBuffer(work.buckets);
      jobs.push(work);
    }
    if (!jobs.length) return;
    const pass = encoder.beginComputePass({ label: 'odyssey-grass-cull', timestampWrites: timestampWrites?.('grass') });
    for (const { pipeline, perClump } of this.pipelines) {
      pass.setPipeline(pipeline);
      for (const { group, ranges, widest } of jobs) {
        pass.setBindGroup(0, group);
        if (perClump) pass.dispatchWorkgroups(Math.ceil(widest / GRASS_CULL_WORKGROUP), ranges);
        else pass.dispatchWorkgroups(1);
      }
    }
    pass.end();
  }
}

/**
 * A room's grass: every clump in one storage buffer, drawn as one instanced
 * mesh whose instances the GPU culls and packs each frame. `update` picks
 * the LOD prefix of each bin in view and feeds the wind and trample window;
 * the cull pass keeps the clumps that can still draw a pixel.
 */
export class GpuGrass {
  readonly group = new Group();
  readonly material = new Material();
  private readonly mesh: Mesh;
  private readonly instances: Instances;
  private readonly bins: GrassCullBin[] = [];
  private readonly total: number;
  private gusts: GpuGrassGusts | null = null;
  private readonly source: Buffer;
  private readonly packed: Buffer;
  private readonly args: Buffer;
  private readonly params: Buffer;
  private readonly rangeBuffer: Buffer;
  private readonly buckets: Buffer;
  private readonly bucketOf: Buffer;
  /** World bounds of every clump's root. */
  private readonly bounds = new Box3();
  private readonly cullGroup: GPUBindGroup;
  private readonly rangeData: Uint32Array;
  private readonly paramData = new Float32Array(GRASS_CULL_PARAM_FLOATS);
  private readonly zero = new Uint32Array(1);
  private quadSize = 0;
  private detail: GrassDetail = GRASS_DETAIL_HIGH;
  /** The atlas's trim table (see computeGrassTrim), when it has alpha. */
  private trimTexture: Texture | null = null;
  private ranges: GrassCullRanges = { ranges: 0, candidates: 0, widest: 0 };
  private disposed = false;
  /** The originals' grass (see plainGrassBlades). */
  readonly plain: boolean;

  private constructor(geometry: Geometry, layout: GrassRoomLayout, private readonly culler: GpuGrassCuller) {
    this.plain = !!layout.plain;
    this.group.name = 'grass';
    this.group.position.copy(layout.offset);
    const material = this.material;
    material.name = 'grass';
    material.shader = ODYSSEY_GRASS_SHADER;
    material.defines.USE_SHADOWS = true;
    material.side = 'double';
    material.visible = false;

    // Each bin's clumps (already shuffled) back to back.
    this.total = layout.bins.reduce((sum, clumps) => sum + clumps.length, 0);
    const data = new Float32Array(this.total * GRASS_INSTANCE_FLOATS);
    // Roots plus the tallest (widened, bent) blade.
    const reach = geometryHeight(geometry) * 2.4;
    const roomBox = new Box3();
    let start = 0;
    for (const clumps of layout.bins) {
      const box = new Box3();
      data.set(packGrassInstances(clumps, box), start * GRASS_INSTANCE_FLOATS);
      roomBox.union(box);
      const sphere = box.getBoundingSphere(new Sphere());
      sphere.radius += reach;
      sphere.center.add(layout.offset);
      this.bins.push({ start, total: clumps.length, box: box.clone().translate(layout.offset), sphere });
      start += clumps.length;
    }

    const device = culler.device;
    const bytes = Math.max(GRASS_INSTANCE_BYTES, this.total * GRASS_INSTANCE_BYTES);
    this.source = new Buffer(device, { label: 'grass-clumps', size: bytes, usage: BufferUsage.STORAGE | BufferUsage.COPY_DST });
    this.source.write(data);
    this.packed = new Buffer(device, { label: 'grass-visible', size: bytes, usage: BufferUsage.STORAGE });
    this.args = new Buffer(device, { label: 'grass-draw', size: 20, usage: BufferUsage.INDIRECT | BufferUsage.STORAGE | BufferUsage.COPY_DST });
    this.params = new Buffer(device, { label: 'grass-cull', size: GRASS_CULL_PARAM_FLOATS * 4, usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });
    this.rangeData = new Uint32Array(Math.max(1, this.bins.length) * GRASS_CULL_RANGE_U32S);
    this.rangeBuffer = new Buffer(device, { label: 'grass-ranges', size: this.rangeData.byteLength, usage: BufferUsage.STORAGE | BufferUsage.COPY_DST });
    this.buckets = new Buffer(device, { label: 'grass-buckets', size: GRASS_CULL_BUCKETS * 4, usage: BufferUsage.STORAGE | BufferUsage.COPY_DST });
    this.bucketOf = new Buffer(device, { label: 'grass-bucket-of', size: Math.max(1, this.total) * 4, usage: BufferUsage.STORAGE });
    this.cullGroup = device.createBindGroup({
      label: 'grass-cull',
      layout: culler.layout,
      entries: [
        { binding: 0, resource: { buffer: this.params.handle } },
        { binding: 1, resource: { buffer: this.rangeBuffer.handle } },
        { binding: 2, resource: { buffer: this.source.handle } },
        { binding: 3, resource: { buffer: this.packed.handle } },
        { binding: 4, resource: { buffer: this.args.handle } },
        { binding: 5, resource: { buffer: this.buckets.handle } },
        { binding: 6, resource: { buffer: this.bucketOf.handle } },
      ],
    });

    const instances = this.instances = Instances.fromBuffer(this.packed.handle, this.total, GRASS_INSTANCE_FLOATS);
    instances.indirect = this.args.handle;
    this.bounds.copy(roomBox).translate(layout.offset);
    const sphere = roomBox.getBoundingSphere(new Sphere());
    sphere.radius += reach;
    instances.boundingSphere = sphere;
    const mesh = this.mesh = new Mesh(geometry, material);
    mesh.name = 'grass-clumps';
    mesh.instances = instances;
    this.group.add(mesh);
  }

  /** Grass for a room layout: the atlas, the AABB lightmap (when the clumps have UVs) and the trample field. */
  static async create(layout: GrassRoomLayout, look: GrassLook, textures: GpuTextureCache, culler: GpuGrassCuller, trample: GpuGrassTrample | null, gusts: GpuGrassGusts | null = null, lean: GpuGrassLean | null = null): Promise<GpuGrass | null> {
    const quadSize = look.quadSize ?? 0;
    if (!(quadSize > 0) || !layout.bins.length) return null;
    const name = (look.textureName || '').trim().toLowerCase() || 'grass';
    const lightmapName = (layout.lightmap ?? '').toLowerCase();
    const [atlas, lightmap, alpha] = await Promise.all([
      textures.load(name),
      lightmapName && lightmapName !== 'null' ? textures.load(lightmapName) : Promise.resolve(null),
      typeof textures.alpha === 'function' ? textures.alpha(name) : Promise.resolve(null),
    ]);
    if (!atlas || atlas.uploaded.dimension === 'cube') return null;
    const grass = new GpuGrass(createGrassClumpGeometry(quadSize, layout.plain), layout, culler);
    grass.quadSize = quadSize;
    const material = grass.material;
    const { color, inAmbient } = grassLight(look);
    material.color.setRGB(...color);
    material.alphaTest = GRASS_ALPHA_TEST_DEFAULT;
    material.params[0] = quadSize;
    material.params[1] = 1;
    // Full density and draw distance until update() says otherwise.
    material.params[15] = 1;
    material.params[16] = 1;
    material.params[18] = inAmbient ? 1 : 0;
    if (grass.plain) material.defines.PLAIN_GRASS = true;
    if (alpha && !grass.plain) {
      // The atlas may be uploaded larger than its source (AI Texture Upscaling).
      const finer = Math.log2((atlas.uploaded.texture.width || alpha.width) / alpha.width);
      const trim = grassTrimTables(alpha.alpha, alpha.width, alpha.height, GRASS_ALPHA_TEST_DEFAULT, finer);
      const rows = GRASS_TRIM_CELLS * GRASS_TRIM_TABLES;
      const texture = grass.trimTexture = new Texture(culler.device, {
        label: 'grass-trim',
        size: [GRASS_TRIM_ROWS, rows],
        format: 'rgba8unorm',
        usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST,
      });
      culler.device.queue.writeTexture({ texture: texture.handle }, trim as Uint8Array<ArrayBuffer>, { bytesPerRow: GRASS_TRIM_ROWS * 4 }, [GRASS_TRIM_ROWS, rows]);
      material.setTexture('trimMap', { texture, dimension: '2d' });
      material.defines.USE_TRIM = true;
    }
    material.setTexture('map', { texture: atlas.uploaded.texture, dimension: '2d', sampler: GRASS_SAMPLER });
    if (lightmap && lightmap.uploaded.dimension !== 'cube') {
      material.setTexture('lightmap', { texture: lightmap.uploaded.texture, dimension: '2d', sampler: { magFilter: 'linear', minFilter: 'linear' } });
      material.defines.USE_LIGHTMAP = true;
    }
    if (trample && !grass.plain) {
      material.setTexture('trampleMap', { texture: trample.texture, dimension: '2d', sampler: TRAMPLE_SAMPLER });
      material.defines.USE_TRAMPLE = true;
    }
    if (grass.plain && lean) {
      material.setTexture('leanMap', { texture: lean.texture, dimension: '2d' });
      material.defines.USE_LEAN = true;
    }
    if (gusts && !grass.plain) {
      material.setTexture('gustMap', { texture: gusts.texture, dimension: '2d' });
      material.defines.USE_GUSTS = true;
    }
    grass.gusts = grass.plain ? null : gusts;
    material.visible = true;
    material.markStateChanged();
    material.markDataChanged();
    return grass;
  }

  /** Clumps across every bin. */
  get clumpCount(): number {
    return this.total;
  }

  /** Clumps handed to the cull pass after the last update (the most that draw). */
  get drawnCount(): number {
    return this.mesh.visible ? this.ranges.candidates : 0;
  }

  /** This frame's cull dispatch, or null when no clump is a candidate. */
  get cullWork(): GrassCullWork | null {
    const { ranges, widest } = this.ranges;
    return ranges > 0 && !this.disposed ? { group: this.cullGroup, buckets: this.buckets.handle, ranges, widest } : null;
  }

  /**
   * Per-frame LOD and culling from the camera, the area wind, the trample
   * window (xy min corner, z size, w 1 when on) and the detail level.
   * Without a frustum every bin the LOD keeps is a candidate.
   */
  update(camera: Vector3, frustum: Frustum | null, wind: { x: number; y: number; z: number }, trampleWindow: { x: number; y: number; z: number; w: number } | null, detail: GrassDetail = GRASS_DETAIL_HIGH): void {
    if (this.plain) detail = GRASS_DETAIL_PLAIN;
    this.detail = detail;
    const ranges = this.ranges = collectGrassCullRanges(this.bins, camera, frustum, this.rangeData, detail);
    this.mesh.visible = ranges.ranges > 0;
    this.mesh.renderOrder = GRASS_RENDER_ORDER + this.bounds.distanceToPoint(camera);
    if (this.mesh.visible && !this.disposed) {
      this.instances.count = ranges.candidates;
      this.rangeBuffer.write(this.rangeData.subarray(0, ranges.ranges * GRASS_CULL_RANGE_U32S));
      this.writeCullParams(camera, frustum);
      // The renderer zeroes the count too when it draws the room; a room it
      // culls still runs the pass, so start from zero either way.
      this.args.write(this.zero, 4);
      this.culler.schedule(this);
    }
    const params = this.material.params;
    params[2] = detail.trim && this.trimTexture ? 1 : 0;
    params[15] = detail.density;
    params[16] = 1 / detail.distanceScale;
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

  private writeCullParams(camera: Vector3, frustum: Frustum | null): void {
    const p = this.paramData;
    this.group.updateMatrixWorld();
    p.set(this.group.matrixWorld.elements, 0);
    p[16] = camera.x; p[17] = camera.y; p[18] = camera.z; p[19] = this.quadSize;
    for (let i = 0; i < 4; i++) {
      const o = 20 + i * 4;
      const plane = frustum?.planes[i];
      // No frustum: planes every point is far inside.
      if (plane) { p[o] = plane.normal.x; p[o + 1] = plane.normal.y; p[o + 2] = plane.normal.z; p[o + 3] = plane.constant; }
      else { p[o] = 0; p[o + 1] = 0; p[o + 2] = 0; p[o + 3] = 1; }
    }
    p[36] = GRASS_CULL_REACH; p[37] = GRASS_CULL_JITTER_SLACK; p[38] = GRASS_CULL_KEEP_SLACK; p[39] = 0;
    p[40] = this.detail.density; p[41] = 1 / this.detail.distanceScale; p[42] = this.plain ? 1 : 0; p[43] = 0;
    this.params.write(p);
  }

  /** Free the room's buffers and stop culling it. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.culler.unschedule(this);
    this.mesh.visible = false;
    this.source.dispose();
    this.packed.dispose();
    this.args.dispose();
    this.params.dispose();
    this.rangeBuffer.dispose();
    this.buckets.dispose();
    this.bucketOf.dispose();
    this.trimTexture?.dispose();
  }
}

function geometryHeight(geometry: Geometry): number {
  const box = geometry.boundingBox ?? geometry.computeBoundingBox();
  return Math.max(box.max.y - box.min.y, 1e-3);
}
