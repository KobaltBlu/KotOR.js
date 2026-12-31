import type { Box3, Matrix4, Sphere, Vector3 } from "@math";

/**
 * Where a debug primitive is drawn. Each channel maps to a renderer group
 * whose visibility follows the matching debug toggle.
 */
export enum DebugDrawChannel {
  /** Trigger / encounter polygons (shown per entry via `Game.debug.trigger_geometry_show`). */
  TRIGGERS = 'triggers',
  /** Area path graph and computed creature paths (EngineDebugType.PATH_FINDING). */
  PATHS = 'paths',
  /** Collision boxes and spheres (EngineDebugType.COLLISION_HELPERS). */
  COLLISION = 'collision',
  /** The debugger's scene overview pins (shown while the overview asks for them). */
  OVERVIEW = 'overview',
  /** What a script's area checks reach (shown while a cast is being recorded or looked at). */
  REACH = 'reach',
}

interface DebugDrawEntryBase {
  readonly id: string;
  channel: DebugDrawChannel;
  visible: boolean;
  /** Bumped whenever the entry's geometry or colors change. */
  revision: number;
  /**
   * Optional live local-to-world transform, read by the renderer every frame.
   * Without it the primitive is in world space.
   */
  matrix?: Matrix4;
}

/** Line segments: `positions` holds xyz pairs, `colors` per-vertex rgb (same length) or none. */
export interface DebugDrawLines extends DebugDrawEntryBase {
  kind: 'lines';
  positions: Float32Array;
  colors?: Float32Array;
  color: number;
}

/** Filled, double-sided polygon in the XY plane (triangulated by the renderer). */
export interface DebugDrawPolygon extends DebugDrawEntryBase {
  kind: 'polygon';
  points: Vector3[];
  color: number;
  opacity: number;
}

/** Sphere; `sphere` is read live every frame, so callers just mutate it. */
export interface DebugDrawSphere extends DebugDrawEntryBase {
  kind: 'sphere';
  sphere: Sphere;
  color: number;
  opacity: number;
}

/** Wire box; `box` is read live every frame, so callers just mutate it. */
export interface DebugDrawBox extends DebugDrawEntryBase {
  kind: 'box';
  box: Box3;
  color: number;
}

export type DebugDrawEntry = DebugDrawLines | DebugDrawPolygon | DebugDrawSphere | DebugDrawBox;

type Options = { visible?: boolean; matrix?: Matrix4 };

/**
 * Renderer-independent store of debug primitives. Game logic describes what to
 * draw here with `@math` data only; a render backend mirrors the entries into
 * its own objects each frame (see GpuDebugLines).
 */
export class DebugDraw {
  private static readonly entries = new Map<string, DebugDrawEntry>();
  private static nextId = 1;
  /** Bumped when entries are added or removed. */
  static revision = 0;

  /** A unique id with a readable prefix, for owners without a stable id. */
  static newId(prefix: string): string {
    return `${prefix}:${DebugDraw.nextId++}`;
  }

  static lines(id: string, channel: DebugDrawChannel, positions: Float32Array, colors?: Float32Array, color = 0xffffff, options: Options = {}): DebugDrawLines {
    return DebugDraw.put<DebugDrawLines>(id, { kind: 'lines', channel, positions, colors, color }, options);
  }

  static polygon(id: string, channel: DebugDrawChannel, points: Vector3[], color: number, opacity = 1, options: Options = {}): DebugDrawPolygon {
    return DebugDraw.put<DebugDrawPolygon>(id, { kind: 'polygon', channel, points: points.slice(), color, opacity }, options);
  }

  static sphere(id: string, channel: DebugDrawChannel, sphere: Sphere, color: number, opacity = 1, options: Options = {}): DebugDrawSphere {
    return DebugDraw.put<DebugDrawSphere>(id, { kind: 'sphere', channel, sphere, color, opacity }, options);
  }

  static box(id: string, channel: DebugDrawChannel, box: Box3, color: number, options: Options = {}): DebugDrawBox {
    return DebugDraw.put<DebugDrawBox>(id, { kind: 'box', channel, box, color }, options);
  }

  static get(id: string): DebugDrawEntry | undefined {
    return DebugDraw.entries.get(id);
  }

  static has(id: string): boolean {
    return DebugDraw.entries.has(id);
  }

  /** Mark an entry's data as changed after mutating its arrays in place. */
  static touch(id: string): void {
    const entry = DebugDraw.entries.get(id);
    if(entry) entry.revision++;
  }

  static setVisible(id: string, visible: boolean): void {
    const entry = DebugDraw.entries.get(id);
    if(entry) entry.visible = visible;
  }

  static isVisible(id: string): boolean {
    return !!DebugDraw.entries.get(id)?.visible;
  }

  static remove(id: string): void {
    if(DebugDraw.entries.delete(id)){
      DebugDraw.revision++;
    }
  }

  static clearChannel(channel: DebugDrawChannel): void {
    for(const [id, entry] of DebugDraw.entries){
      if(entry.channel === channel){
        DebugDraw.entries.delete(id);
        DebugDraw.revision++;
      }
    }
  }

  static clear(): void {
    if(DebugDraw.entries.size){
      DebugDraw.entries.clear();
      DebugDraw.revision++;
    }
  }

  static all(): IterableIterator<DebugDrawEntry> {
    return DebugDraw.entries.values();
  }

  /**
   * Insert or replace `id`. Replacing keeps the entry object (so renderers keep
   * their resources) and bumps its revision; a kind change counts as a new entry.
   */
  private static put<T extends DebugDrawEntry>(id: string, data: Omit<T, 'id' | 'visible' | 'revision' | 'matrix'>, options: Options): T {
    const existing = DebugDraw.entries.get(id);
    if(existing && existing.kind === data.kind){
      Object.assign(existing, data);
      if(options.visible !== undefined) existing.visible = options.visible;
      if(options.matrix !== undefined) existing.matrix = options.matrix;
      existing.revision++;
      return existing as T;
    }
    const entry = {
      ...data,
      id,
      visible: options.visible ?? true,
      revision: 0,
      matrix: options.matrix,
    } as unknown as T;
    DebugDraw.entries.set(id, entry);
    DebugDraw.revision++;
    return entry;
  }
}
