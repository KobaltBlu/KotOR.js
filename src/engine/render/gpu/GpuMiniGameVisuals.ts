import { Matrix4, Quaternion, Vector3 } from "@math";
import type { Mesh, Node } from "@gpu";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import type { GpuParticleSystem } from "@engine/render/gpu/GpuParticles";
import type { GpuTextureCache } from "@engine/render/gpu/GpuTextureCache";
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";

interface Vec3Like { x: number; y: number; z: number }
interface QuatLike extends Vec3Like { w: number }

/** A legacy scene model as a mirror reads it: its MDL, where it hangs and the clip it plays. */
export interface EffectModelSource {
  sourceModel?: OdysseyModel;
  parent?: { name?: string } | null;
  position?: Vec3Like;
  quaternion?: QuatLike;
  scale?: Vec3Like;
  visible?: boolean;
  animationManager?: { currentAnimation?: { name?: string }; currentAnimationState?: { loop?: boolean } };
}

/** Play the clip the source model is playing. */
export function followClip(source: Pick<EffectModelSource, 'animationManager'>, model: GpuOdysseyModel): void {
  const clip = source.animationManager?.currentAnimation?.name?.toLowerCase();
  if (clip && clip !== model.getAnimationName()?.toLowerCase()) {
    model.playAnimation(clip, !!source.animationManager?.currentAnimationState?.loop);
  }
}

/** A node of the game's minigame scene tree: a model (has sourceModel) or a plain holder. */
export interface MiniGameSceneNode extends Omit<EffectModelSource, 'parent'> {
  parent?: MiniGameSceneNode | null;
  children?: MiniGameSceneNode[];
  /** A head grafted under the model's headhook. */
  attachedHead?: { sourceModel?: OdysseyModel } | null;
  /** The model's loader options (Forge: whether it casts and receives shadows). */
  options?: { castShadow?: boolean; receiveShadow?: boolean; attachMdlAabbMesh?: boolean } | null;
  /** The model's nodes by name (Forge mirrors their visibility). */
  nodes?: ReadonlyMap<string, VisibilitySourceNode>;
}

/** A source model node: hidden itself, or only its own mesh hidden (editor layers set `userData.meshVisible`). */
export interface VisibilitySourceNode {
  visible?: boolean;
  userData?: { meshVisible?: boolean };
}

/**
 * Copy the source model's node visibility onto the GPU model by node name:
 * a hidden node hides its subtree (walkmeshes, emitters, lights), a hidden
 * node mesh hides only that node's mesh (trimesh, skin, dangly, saber).
 */
export function mirrorNodeVisibility(nodes: ReadonlyMap<string, VisibilitySourceNode> | undefined, model: GpuOdysseyModel): void {
  if (!nodes) return;
  for (const [name, node] of model.nodes) {
    const from = nodes.get(name);
    if (!from) continue;
    node.visible = from.visible !== false;
    if (node.mesh) node.mesh.visible = from.userData?.meshVisible !== false;
  }
}

/** One minigame model to show, and whether it is the player's camera HUD. */
export interface MiniGameVisual {
  source: MiniGameSceneNode;
  overlay: boolean;
}

/**
 * The minigame's models under the game's creature group: tracks, the
 * player's and enemies' models with the guns hung on them, obstacles and
 * the camera HUD (marked overlay). Models in `skip` (regular objects, shown
 * already) are not descended into.
 */
export function collectMiniGameVisuals(root: MiniGameSceneNode | undefined, hud: unknown, skip: ReadonlySet<unknown>, out: MiniGameVisual[]): void {
  const visit = (node: MiniGameSceneNode, overlay: boolean): void => {
    if (skip.has(node)) return;
    const isHud = overlay || node === hud;
    if (node.sourceModel) out.push({ source: node, overlay: isHud });
    for (const child of node.children ?? []) visit(child, isHud);
  };
  for (const child of root?.children ?? []) visit(child, false);
}

const _pos = new Vector3();
const _quat = new Quaternion();
const _scale = new Vector3();
const _local = new Matrix4();

/** World matrix from the node's and its ancestors' position / quaternion / scale. */
export function composeWorld(node: MiniGameSceneNode, out: Matrix4): Matrix4 {
  out.identity();
  for (let current: MiniGameSceneNode | null | undefined = node; current; current = current.parent) {
    const p = current.position, q = current.quaternion, s = current.scale;
    _pos.set(p?.x ?? 0, p?.y ?? 0, p?.z ?? 0);
    _quat.set(q?.x ?? 0, q?.y ?? 0, q?.z ?? 0, q?.w ?? 1);
    _scale.set(s?.x ?? 1, s?.y ?? 1, s?.z ?? 1);
    out.premultiply(_local.compose(_pos, _quat, _scale));
  }
  return out;
}

/** Visible when it and every ancestor are. */
function visibleChain(node: MiniGameSceneNode): boolean {
  for (let current: MiniGameSceneNode | null | undefined = node; current; current = current.parent) {
    if (current.visible === false) return false;
  }
  return true;
}

interface Entry {
  model: GpuOdysseyModel | null;
  overlay: boolean;
  seen: boolean;
  /** The grafted head this entry was built with (a different one rebuilds it). */
  head: unknown;
}

/**
 * Swoop / turret minigame models on the WebGPU scene: each placed where the
 * game's minigame tree puts it and playing the same clip, the camera HUD
 * drawn in the renderer's overlay pass so speed blur leaves it sharp.
 */
export class GpuMiniGameVisuals {
  private readonly entries = new Map<MiniGameSceneNode, Entry>();
  private readonly building = new Set<Promise<void>>();
  private readonly visuals: MiniGameVisual[] = [];
  /** Build models as their loader options say (Forge): shadows cast and received, walkmesh nodes drawn. */
  shadowOptions = false;
  /** Follow the source models' node and mesh visibility (Forge's layer toggles). */
  mirrorVisibility = false;
  /** Aim every model's lightning and point-to-point emitters here (Forge's reference node); null uses their MDL reference. */
  emitterTarget: { matrixWorld: Matrix4 } | null = null;

  constructor(private readonly textures: GpuTextureCache, private readonly particles: GpuParticleSystem, private readonly scene: Node) {}

  /** Follow this frame's minigame tree (nothing while no minigame runs). */
  sync(root: MiniGameSceneNode | undefined, hud: unknown, skip: ReadonlySet<unknown>, delta: number): void {
    for (const entry of this.entries.values()) entry.seen = false;
    const visuals = this.visuals;
    visuals.length = 0;
    collectMiniGameVisuals(root, hud, skip, visuals);
    for (const visual of visuals) {
      let entry = this.entries.get(visual.source);
      if (entry && entry.head !== (visual.source.attachedHead ?? null)) {
        this.release(entry);
        this.entries.delete(visual.source);
        entry = undefined;
      }
      if (!entry) {
        entry = { model: null, overlay: visual.overlay, seen: true, head: visual.source.attachedHead ?? null };
        this.entries.set(visual.source, entry);
        const build = this.build(visual.source, entry);
        this.building.add(build);
        void build.finally(() => this.building.delete(build));
      }
      entry.seen = true;
      const model = entry.model;
      if (!model) continue;
      if (entry.overlay !== visual.overlay) setOverlay(model, entry.overlay = visual.overlay);
      if (!model.parent) this.scene.add(model);
      model.visible = visibleChain(visual.source);
      composeWorld(visual.source, model.matrix);
      model.matrixAutoUpdate = false;
      model.matrixWorldNeedsUpdate = true;
      followClip(visual.source, model);
      model.emitterTarget = this.emitterTarget;
      if (this.mirrorVisibility) {
        mirrorNodeVisibility(visual.source.nodes, model);
        const head = visual.source.attachedHead as { nodes?: ReadonlyMap<string, VisibilitySourceNode> } | null | undefined;
        if (model.head) mirrorNodeVisibility(head?.nodes, model.head);
      }
      model.update(delta);
      model.prepareFrame(delta);
    }
    for (const [source, entry] of this.entries) {
      if (entry.seen) continue;
      this.release(entry);
      this.entries.delete(source);
    }
  }

  /** Resolves once every model started so far is built and its textures are bound. */
  async whenBuilt(): Promise<void> {
    while (this.building.size) await Promise.all([...this.building]);
    await Promise.all([...this.entries.values()].map((entry) => entry.model?.ready));
  }

  /** The scene node whose model drew `node` (a mesh of one of its models or its head), if any. */
  sourceOf(node: object | null): MiniGameSceneNode | null {
    for (let n = node as { parent?: unknown } | null; n; n = (n.parent as typeof n) ?? null) {
      for (const [source, entry] of this.entries) if (entry.model === n) return source;
    }
    return null;
  }

  /** The built models of every source at or below `root` in the scene tree. */
  *modelsUnder(root: unknown): Generator<GpuOdysseyModel> {
    for (const [source, entry] of this.entries) {
      if (!entry.model) continue;
      for (let n: MiniGameSceneNode | null | undefined = source; n; n = n.parent) {
        if (n === root) { yield entry.model; break; }
      }
    }
  }

  /**
   * The built models area lights reach: every placed model except the camera
   * HUD, which stays unlit. Each is placed by its world matrix (`matrix`).
   */
  *litModels(): Generator<GpuOdysseyModel> {
    for (const entry of this.entries.values()) {
      if (entry.model && !entry.overlay && entry.model.parent) yield entry.model;
    }
  }

  /** Remove every minigame model (area switch). */
  clear(): void {
    for (const entry of this.entries.values()) this.release(entry);
    this.entries.clear();
  }

  private async build(source: MiniGameSceneNode, entry: Entry): Promise<void> {
    const headSource = source.attachedHead?.sourceModel;
    const editor = this.shadowOptions ? source.options : null;
    const options = {
      particles: this.particles,
      castShadow: !!editor?.castShadow,
      receiveShadow: !!editor?.receiveShadow,
      aabbMeshes: !!editor?.attachMdlAabbMesh,
    };
    const [model, head] = await Promise.all([
      GpuOdysseyModel.create(source.sourceModel!, this.textures, options),
      headSource ? GpuOdysseyModel.create(headSource, this.textures, options) : undefined,
    ]);
    if (this.entries.get(source) !== entry) {
      model.disposeEmitters();
      head?.disposeEmitters();
      return;
    }
    if (head) model.attachHead(head);
    if (entry.overlay) setOverlay(model, true);
    entry.model = model;
  }

  private release(entry: Entry): void {
    entry.model?.removeFromParent();
    entry.model?.disposeEmitters();
    entry.model = null;
  }
}

/** Draw every mesh of the model in the overlay pass (or back in the scene). */
export function setOverlay(model: GpuOdysseyModel, overlay: boolean): void {
  model.traverse((node) => {
    const mesh = node as Mesh;
    if (mesh.isMesh) {
      mesh.overlay = overlay;
      if (overlay) mesh.castShadow = false;
    }
  });
}
