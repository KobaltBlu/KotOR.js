import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import { GpuOdysseyModel, type GpuOdysseyModelOptions } from "@engine/render/gpu/GpuOdysseyModel";
import type { GpuTextureCache } from "@engine/render/gpu/GpuTextureCache";
import type { GpuParticleSystem } from "@engine/render/gpu/GpuParticles";

/** What game code may pass when loading an object's model. */
export type GameModelOptions = GpuOdysseyModelOptions & {
  /** Game context the model belongs to (the module, a menu's 3D view). */
  context?: unknown;
  /** Its owner advances it (see GpuOdysseyModel.animatedByOwner). */
  animatedByOwner?: boolean;
};

/**
 * Stand-in texture cache with no GPU behind it (tests, tools): models load
 * their node trees and animations, and their meshes stay untextured.
 */
const headlessTextures = {
  load: async (): Promise<null> => null,
  loadLightmap: async (): Promise<null> => null,
  define: async (): Promise<null> => null,
  dirtTexture: async (): Promise<null> => null,
  animate: (): void => undefined,
  animateUV: (): void => undefined,
  stopUVAnimation: (): void => undefined,
  release: (): void => undefined,
  addBeaming: (): void => undefined,
  bindLightmap: (): void => undefined,
  isAdditive: (): boolean => false,
} as unknown as GpuTextureCache;

/**
 * Loads the models game objects own (creatures, their heads and equipment,
 * placeables, doors). They are the models the renderer draws: built on its
 * texture cache, with emitters in its particle system.
 */
export class GameModels {
  private static textures: GpuTextureCache | null = null;
  private static particles: GpuParticleSystem | null = null;
  /** The particle system for models built for a context of their own (a GUI 3D view), else the area's. */
  static particlesFor: ((context: unknown) => GpuParticleSystem | null) | null = null;

  /** The renderer's texture cache and particle system (the area view binds them at startup). */
  static bind(textures: GpuTextureCache | null, particles: GpuParticleSystem | null): void {
    GameModels.textures = textures;
    GameModels.particles = particles;
  }

  static async create(mdl: OdysseyModel, options: GameModelOptions = {}): Promise<GpuOdysseyModel> {
    const { context, animatedByOwner, ...build } = options;
    const model = await GpuOdysseyModel.create(mdl, GameModels.textures ?? headlessTextures, {
      particles: (context != null ? GameModels.particlesFor?.(context) : null) ?? GameModels.particles ?? undefined,
      ...build,
    });
    model.context = context;
    model.animatedByOwner = !!animatedByOwner;
    model.options = { ...options };
    return model;
  }

  /** A model with no nodes (an object whose MDL is missing). */
  static empty(): GpuOdysseyModel {
    return GpuOdysseyModel.empty();
  }
}
