import * as KotOR from "@apps/forge/KotOR";
import { copyLayer } from "@apps/forge/spell-designer/copyLayer";
import { placeLayer, renameLayer } from "@apps/forge/spell-designer/editLayers";
import { saveEffectFile } from "@apps/forge/spell-designer/effectFile";
import type { LayeredEffect } from "@apps/forge/spell-designer/layers";
import { layerAsCame, particlePictures, tintsOf } from "@apps/forge/spell-designer/layerSettings";
import { emptyEffect } from "@apps/forge/spell-designer/parts";
import { forgePieces } from "@apps/forge/spell-designer/pieces";
import { coloredOf, putTints } from "@apps/forge/spell-designer/putTints";
import { freeEffectName, loadedEngine, putPicture, writeModel } from "@apps/forge/spell-designer/startEffect";
import type { Starter } from "@apps/forge/spell-designer/starters";

/** Put an effect that comes with Forge into the project, with its pictures and what its layers are. Returns where the model is. */
export async function startFromStarter({ model: wanted, layers }: Starter, taken: readonly string[]): Promise<string> {
  const engine = loadedEngine();
  const all = forgePieces(engine);
  const pieces = layers.map(({ piece }) => {
    const found = all.find(({ name }) => name === piece);
    if (!found) throw new Error(`Forge has no ${piece}.`);
    return found;
  });
  for (const picture of new Set(pieces.flatMap(({ pictures = [] }) => pictures))) await putPicture(picture);
  await KotOR.ResourceLoader.ProjectFiles?.refresh();

  const name = freeEffectName(wanted, taken);
  const model = emptyEffect(name, engine);
  const effect: LayeredEffect = { layers: [] };
  const tints = new Set<string>();
  for (const [i, { settings = {}, place, name: layerName }] of layers.entries()) {
    const { from, layer } = pieces[i];
    const came = layerAsCame(from, layer);
    const colored = settings.color ? await coloredOf(particlePictures(came)) : undefined;
    const all = { ...settings, ...(colored && { colored }) };
    for (const made of await putTints(tintsOf(came, all))) tints.add(made);
    const copy = copyLayer(from, layer, model, effect, all);
    if (place) placeLayer(model, effect, copy.name, place);
    if (layerName) renameLayer(effect, copy.name, layerName);
  }
  const path = await writeModel(model, name);
  await saveEffectFile(path, { ...effect, tints: [...tints] });
  return path;
}
