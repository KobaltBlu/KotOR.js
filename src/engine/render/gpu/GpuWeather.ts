import { Vector3 } from "@math";
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import type { WeatherVisualState } from "@engine/module/area/AreaWeather";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import type { GpuParticleSystem } from "@engine/render/gpu/GpuParticles";
import type { GpuTextureCache } from "@engine/render/gpu/GpuTextureCache";

const _axisZ = new Vector3(0, 0, 1);

export type WeatherModelLoader = (resref: string) => Promise<OdysseyModel | undefined>;

/** Where weather models are added (the area view's scene). */
export interface WeatherParent {
  add(model: GpuOdysseyModel): unknown;
  remove(model: GpuOdysseyModel): unknown;
}

/**
 * Draws the area's weather from its render-free state: one rain or snow FX
 * model per slot, posed around the camera each frame and looping its weather
 * animation, with every emitter marked as weather so its particles wrap
 * around the camera; plus the lightning overlay, flashing on each strike.
 */
export class GpuWeather {
  private slots: GpuOdysseyModel[] = [];
  private slotModel = '';
  private loadingModel = '';
  private lightning: GpuOdysseyModel | null = null;
  private loadingLightning = false;
  private flashSerial = 0;
  private generation = 0;

  constructor(
    private readonly scene: WeatherParent,
    private readonly textures: GpuTextureCache,
    private readonly particles: GpuParticleSystem,
    private readonly load: WeatherModelLoader,
  ) {}

  update(state: WeatherVisualState | undefined, delta: number): void {
    const wanted = state && state.visible && state.intensity > 0 ? state.model : '';
    if (wanted !== this.slotModel) this.swapSlots(wanted, state?.slots.length ?? 0);
    if (state) {
      for (let i = 0; i < this.slots.length; i++) {
        const model = this.slots[i];
        const pose = state.slots[i];
        if (!pose) continue;
        model.visible = true;
        model.position.set(pose.x, pose.y, pose.z);
        model.quaternion.setFromAxisAngle(_axisZ, pose.yaw);
        if (state.animation && model.getAnimationName()?.toLowerCase() !== state.animation) model.playAnimation(state.animation, true);
        model.update(delta);
        model.prepareFrame(delta);
      }
    }
    this.updateLightning(state, delta);
  }

  /**
   * Weather models whose MDL lights light the area this frame: the lightning
   * model while a strike plays (its light is the flash).
   */
  litModels(): GpuOdysseyModel[] {
    return this.lightning?.visible ? [this.lightning] : [];
  }

  /** Drop every weather model (area switch). */
  clear(): void {
    this.generation++;
    this.swapSlots('', 0);
    if (this.lightning) this.release(this.lightning);
    this.lightning = null;
    this.loadingLightning = false;
    this.flashSerial = 0;
  }

  private swapSlots(resref: string, count: number): void {
    for (const model of this.slots) this.release(model);
    this.slots = [];
    this.slotModel = resref;
    if (!resref || this.loadingModel === resref) return;
    this.loadingModel = resref;
    const generation = this.generation;
    void this.build(resref, count).then((models) => {
      if (this.loadingModel === resref) this.loadingModel = '';
      if (generation !== this.generation || this.slotModel !== resref) {
        for (const model of models) this.release(model);
        return;
      }
      this.slots = models;
    });
  }

  private async build(resref: string, count: number): Promise<GpuOdysseyModel[]> {
    const source = await this.load(resref).catch((): undefined => undefined);
    if (!source) return [];
    const models: GpuOdysseyModel[] = [];
    for (let i = 0; i < count; i++) models.push(await this.createModel(source));
    return models;
  }

  private async createModel(source: OdysseyModel): Promise<GpuOdysseyModel> {
    const model = await GpuOdysseyModel.create(source, this.textures, { particles: this.particles });
    for (const { emitter } of model.emitters) emitter.control.weather = true;
    model.visible = false;
    this.scene.add(model);
    return model;
  }

  private updateLightning(state: WeatherVisualState | undefined, delta: number): void {
    const lightning = state?.lightning;
    if (!lightning?.active || !state?.visible) {
      if (this.lightning) this.lightning.visible = false;
      return;
    }
    if (!this.lightning) {
      if (this.loadingLightning) return;
      this.loadingLightning = true;
      const generation = this.generation;
      void this.load(lightning.model).then(async (source) => {
        if (!source || generation !== this.generation) return;
        const model = await this.createModel(source);
        if (generation !== this.generation) { this.release(model); return; }
        this.lightning = model;
        this.flashSerial = 0;
      }).catch((): void => undefined).finally(() => { if (generation === this.generation) this.loadingLightning = false; });
      return;
    }
    const model = this.lightning;
    if (lightning.flashSerial !== this.flashSerial) {
      this.flashSerial = lightning.flashSerial;
      model.position.set(lightning.x, lightning.y, lightning.z);
      if (lightning.flash) model.playAnimation(lightning.flash, false);
    }
    model.visible = lightning.visible;
    if (model.visible) {
      model.update(delta);
      model.prepareFrame(delta);
    }
  }

  private release(model: GpuOdysseyModel): void {
    this.scene.remove(model);
    model.disposeEmitters();
  }
}
