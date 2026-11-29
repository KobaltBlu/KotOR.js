import * as KotOR from "@apps/forge/KotOR";

/** A viewport that builds the models it draws (UI3DRenderer). */
interface ModelViewport {
  createModel(mdl: KotOR.OdysseyModel, options?: KotOR.GameModelOptions): Promise<KotOR.GpuOdysseyModel>;
}

function isModelViewport(context: unknown): context is ModelViewport {
  return !!context && typeof (context as ModelViewport).createModel === 'function';
}

/**
 * The model for `mdl` as `context` (an editor viewport) draws it. Without a
 * viewport (bounds helpers, tools) the model loads its nodes and animations
 * with untextured meshes.
 */
export function createForgeModel(context: unknown, mdl: KotOR.OdysseyModel, options: KotOR.GameModelOptions = {}): Promise<KotOR.GpuOdysseyModel> {
  if (isModelViewport(context)) return context.createModel(mdl, options);
  return KotOR.GameModels.create(mdl, { context, ...options });
}

/** Load `resref` and build its model for `context`; null when the MDL is missing. */
export async function loadForgeModel(context: unknown, resref: string, options: KotOR.GameModelOptions = {}): Promise<KotOR.GpuOdysseyModel | null> {
  const mdl = await KotOR.MDLLoader.loader.load(resref).catch((): null => null);
  if (!mdl) return null;
  return createForgeModel(context, mdl, options);
}

/** A model with no nodes, standing in for an object whose MDL is missing. */
export function emptyForgeModel(): KotOR.GpuOdysseyModel {
  return KotOR.GameModels.empty();
}
