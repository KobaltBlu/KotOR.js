import { Matrix4, Quaternion, Vector3 } from "@math";
import type { Node } from "@gpu";
import type { GameObject } from "@engine/module/GameObject";
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import type { GpuParticleSystem } from "@engine/render/gpu/GpuParticles";
import type { GpuTextureCache } from "@engine/render/gpu/GpuTextureCache";

interface Vec3Like { x: number; y: number; z: number }
interface QuatLike extends Vec3Like { w: number }

/** An effect's model as the game holds it: its MDL, the node it hangs on and the clip it plays. */
export interface EffectModelSource {
  sourceModel?: OdysseyModel;
  parent?: { name?: string } | null;
  position?: Vec3Like;
  quaternion?: QuatLike;
  scale?: Vec3Like;
  visible?: boolean;
  animationManager?: { currentAnimation?: { name?: string }; currentAnimationState?: { loop?: boolean } };
}

/** One effect model to show: on `host` (under the node it hangs on), aimed at `target` for beams. */
export interface EffectVisual {
  source: EffectModelSource;
  host: GameObject;
  /** Beam end (lightning / point-to-point emitters retarget to its impact node). */
  target?: GameObject;
}

interface EffectLike {
  object?: GameObject;
  getCaster?: () => GameObject | undefined;
  model?: EffectModelSource;
  impact_model?: EffectModelSource;
  impact_root_model?: EffectModelSource;
  impact_head_model?: EffectModelSource;
}

const IMPACT_KEYS = ['impact_model', 'impact_root_model', 'impact_head_model'] as const;

/**
 * The effect models on an object: visual effects' impact models (on a hook,
 * the root or the head) and beams, which hang on their caster and end at
 * the object they were applied to.
 */
export function collectEffectVisuals(object: GameObject, out: EffectVisual[]): void {
  for (const effect of (object.effects ?? []) as unknown as EffectLike[]) {
    for (const key of IMPACT_KEYS) {
      const source = effect[key];
      if (source?.sourceModel) out.push({ source, host: object });
    }
    const beam = effect.getCaster && effect.model;
    if (beam && beam.sourceModel && beam.parent) {
      const caster = effect.getCaster!();
      if (caster) out.push({ source: beam, host: caster, target: object });
    }
  }
}

/** A spell being cast: its caster and the hand, head and ground visuals hung on them. */
export interface SpellCastLike {
  owner?: GameObject;
  casthandmodel?: EffectModelSource;
  castheadmodel?: EffectModelSource;
  castgrndmodel?: EffectModelSource;
}

const CAST_KEYS = ['casthandmodel', 'castheadmodel', 'castgrndmodel'] as const;

/** Cast visuals of spells in progress, on their casters. */
export function collectCastVisuals(casts: readonly SpellCastLike[] | undefined, out: EffectVisual[]): void {
  for (const cast of casts ?? []) {
    const owner = cast?.owner;
    if (!owner) continue;
    for (const key of CAST_KEYS) {
      const source = cast[key];
      if (source?.sourceModel && source.parent) out.push({ source, host: owner });
    }
  }
}

/** The host node an effect model hangs on: its parent's name, or '' for the model root. */
export function effectAttachNode(source: EffectModelSource, hostModel: unknown): string {
  const parent = source.parent;
  if (!parent || parent === hostModel) return '';
  return (parent.name ?? '').toLowerCase();
}

/** A free-standing effect model in the world (projectile, muzzle flash, location impact). */
export interface WorldEffectVisual {
  source: EffectModelSource;
  /** Placeholder the model hangs under (a location's impacts), composed before the model's own transform. */
  holder: EffectModelSource | null;
}

/** The game's effects group with its children (each a model, or a placeholder holding models). */
export interface EffectGroupLike {
  children: (EffectModelSource & { children?: EffectModelSource[] })[];
}

/** World effect models in the game's effects group: its models, and models one level under placeholders. */
export function collectWorldEffectVisuals(group: EffectGroupLike | undefined, out: WorldEffectVisual[]): void {
  for (const child of group?.children ?? []) {
    if (child.sourceModel) {
      out.push({ source: child, holder: null });
      continue;
    }
    for (const inner of child.children ?? []) {
      if (inner.sourceModel) out.push({ source: inner, holder: child });
    }
  }
}

const _pos = new Vector3();
const _quat = new Quaternion();
const _scale = new Vector3();
const _holder = new Matrix4();

/** Local matrix from a game object's position / quaternion / scale. */
function composeLocal(source: EffectModelSource, out: Matrix4): Matrix4 {
  const p = source.position, q = source.quaternion, s = source.scale;
  _pos.set(p?.x ?? 0, p?.y ?? 0, p?.z ?? 0);
  _quat.set(q?.x ?? 0, q?.y ?? 0, q?.z ?? 0, q?.w ?? 1);
  _scale.set(s?.x ?? 1, s?.y ?? 1, s?.z ?? 1);
  return out.compose(_pos, _quat, _scale);
}

interface Entry {
  model: GpuOdysseyModel | null;
  host: GpuOdysseyModel | null;
  /** In the scene on its own (world effects), updated here. */
  world: boolean;
  seen: boolean;
}

/**
 * Effect models on the WebGPU scene: each game effect model gets a native
 * model hung on the same node of its host's model, playing the same clip,
 * with beams retargeted at their victim. Models whose effect ended (or whose
 * host left) are removed.
 */
export class GpuEffectVisuals {
  private readonly entries = new Map<EffectModelSource, Entry>();
  private readonly visuals: EffectVisual[] = [];
  private readonly worldVisuals: WorldEffectVisual[] = [];

  constructor(private readonly textures: GpuTextureCache, private readonly particles: GpuParticleSystem, private readonly scene: Node) {}

  /**
   * Follow this frame's effects (call after the host models have updated):
   * effect models on objects, and free-standing ones in the game's effects group.
   */
  sync(objects: ReadonlyMap<GameObject, GpuOdysseyModel>, world: EffectGroupLike | undefined, delta: number, casts?: readonly SpellCastLike[]): void {
    for (const entry of this.entries.values()) entry.seen = false;
    this.syncWorld(world, delta);
    const visuals = this.visuals;
    visuals.length = 0;
    for (const object of objects.keys()) collectEffectVisuals(object, visuals);
    collectCastVisuals(casts, visuals);
    for (const visual of visuals) {
      const host = objects.get(visual.host);
      if (!host) continue;
      let entry = this.entries.get(visual.source);
      if (!entry) {
        entry = { model: null, host: null, world: false, seen: true };
        this.entries.set(visual.source, entry);
        void this.build(visual, entry);
      }
      entry.seen = true;
      const model = entry.model;
      if (!model) continue;
      if (entry.host !== host) this.attach(entry, model, host, effectAttachNode(visual.source, visual.host.model));
      const target = visual.target ? objects.get(visual.target) : undefined;
      model.emitterTarget = target ? (target.nodes.get('impact') ?? target) : null;
      followClip(visual.source, model);
    }
    for (const [source, entry] of this.entries) {
      if (entry.seen) continue;
      this.release(entry);
      this.entries.delete(source);
    }
  }

  /** Remove every effect model (area switch). */
  clear(): void {
    for (const entry of this.entries.values()) this.release(entry);
    this.entries.clear();
  }

  private syncWorld(group: EffectGroupLike | undefined, delta: number): void {
    const visuals = this.worldVisuals;
    visuals.length = 0;
    collectWorldEffectVisuals(group, visuals);
    for (const visual of visuals) {
      let entry = this.entries.get(visual.source);
      if (!entry) {
        entry = { model: null, host: null, world: true, seen: true };
        this.entries.set(visual.source, entry);
        void this.build(visual, entry);
      }
      entry.seen = true;
      const model = entry.model;
      if (!model) continue;
      if (!model.parent) this.scene.add(model);
      model.visible = visual.source.visible !== false && visual.holder?.visible !== false;
      composeLocal(visual.source, model.matrix);
      if (visual.holder) model.matrix.premultiply(composeLocal(visual.holder, _holder));
      model.matrixAutoUpdate = false;
      model.matrixWorldNeedsUpdate = true;
      followClip(visual.source, model);
      model.update(delta);
      model.prepareFrame(delta);
    }
  }

  private async build(visual: { source: EffectModelSource }, entry: Entry): Promise<void> {
    const mdl = visual.source.sourceModel!;
    const model = await GpuOdysseyModel.create(mdl, this.textures, { particles: this.particles });
    if (this.entries.get(visual.source) !== entry) {
      model.disposeEmitters();
      return;
    }
    entry.model = model;
  }

  /** Hang the model on its host's node (the root when the host lacks it); the host updates it. */
  private attach(entry: Entry, model: GpuOdysseyModel, host: GpuOdysseyModel, node: string): void {
    entry.host?.detachFromHook(model);
    if (!node || !host.attachToHook(node, model)) {
      host.add(model);
      host.attachments.push(model);
    }
    entry.host = host;
  }

  private release(entry: Entry): void {
    const model = entry.model;
    if (!model) return;
    entry.host?.detachFromHook(model);
    if (entry.world) model.removeFromParent();
    model.disposeEmitters();
    entry.model = null;
    entry.host = null;
  }
}

/** Play the clip the game's copy of the model is playing. */
export function followClip(source: Pick<EffectModelSource, 'animationManager'>, model: GpuOdysseyModel): void {
  const clip = source.animationManager?.currentAnimation?.name?.toLowerCase();
  if (clip && clip !== model.getAnimationName()?.toLowerCase()) {
    model.playAnimation(clip, !!source.animationManager?.currentAnimationState?.loop);
  }
}
