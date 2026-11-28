import type { GameObject } from "@engine/module/GameObject";
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import type { GpuParticleSystem } from "@engine/render/gpu/GpuParticles";
import type { GpuTextureCache } from "@engine/render/gpu/GpuTextureCache";

/** An effect's model as the game holds it: its MDL, the node it hangs on and the clip it plays. */
export interface EffectModelSource {
  sourceModel?: OdysseyModel;
  parent?: { name?: string } | null;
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

/** The host node an effect model hangs on: its parent's name, or '' for the model root. */
export function effectAttachNode(source: EffectModelSource, hostModel: unknown): string {
  const parent = source.parent;
  if (!parent || parent === hostModel) return '';
  return (parent.name ?? '').toLowerCase();
}

interface Entry {
  model: GpuOdysseyModel | null;
  host: GpuOdysseyModel | null;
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

  constructor(private readonly textures: GpuTextureCache, private readonly particles: GpuParticleSystem) {}

  /** Follow this frame's effects; call after the host models have updated. */
  sync(objects: ReadonlyMap<GameObject, GpuOdysseyModel>): void {
    for (const entry of this.entries.values()) entry.seen = false;
    const visuals = this.visuals;
    visuals.length = 0;
    for (const object of objects.keys()) collectEffectVisuals(object, visuals);
    for (const visual of visuals) {
      const host = objects.get(visual.host);
      if (!host) continue;
      let entry = this.entries.get(visual.source);
      if (!entry) {
        entry = { model: null, host: null, seen: true };
        this.entries.set(visual.source, entry);
        void this.build(visual, entry);
      }
      entry.seen = true;
      const model = entry.model;
      if (!model) continue;
      if (entry.host !== host) this.attach(entry, model, host, effectAttachNode(visual.source, visual.host.model));
      const target = visual.target ? objects.get(visual.target) : undefined;
      model.emitterTarget = target ? (target.nodes.get('impact') ?? target) : null;
      const clip = visual.source.animationManager?.currentAnimation?.name?.toLowerCase();
      if (clip && clip !== model.getAnimationName()?.toLowerCase()) {
        model.playAnimation(clip, !!visual.source.animationManager?.currentAnimationState?.loop);
      }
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

  private async build(visual: EffectVisual, entry: Entry): Promise<void> {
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
    model.disposeEmitters();
    entry.model = null;
    entry.host = null;
  }
}
