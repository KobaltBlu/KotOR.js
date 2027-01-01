import * as KotOR from "@apps/forge/KotOR";
import { setBends } from "@apps/forge/spell-designer/parts";
import { copyLayer } from "@apps/forge/spell-designer/copyLayer";
import { groupLayers, layerName, partsIn, pointOf, topsOf, type Layer, type LayeredEffect, type LayerSettings } from "@apps/forge/spell-designer/layers";
import { applySettings, changeSettings, settingsFor, timesOf } from "@apps/forge/spell-designer/layerSettings";
import { PIECE_TYPES } from "@apps/forge/spell-designer/pieceTypes";

type Model = KotOR.OdysseyModel;
export type Place = readonly [x: number, y: number, z: number];

export function cloneModel(model: Model): Model {
  const { mdl, mdx } = KotOR.OdysseyModelBinaryWriter.write(model, { preferSourceMdl: false, game: model.engine });
  return KotOR.OdysseyModel.FromBuffers(mdl, mdx, { preserveSourceBinary: false });
}

/** Without the number that tells it from others of its name. */
const stem = (name: string): string => name.replace(/ \d+$/, "");

export function findLayer(effect: LayeredEffect, name: string): Layer {
  const layer = effect.layers.find((each) => each.name === name);
  if (!layer) throw new Error(`${name} is not in the effect any more.`);
  return layer;
}

/** Put a layer at another place in the order, which is also the order they are drawn in. */
export function moveLayer(model: Model, effect: LayeredEffect, name: string, to: number): void {
  const layer = findLayer(effect, name);
  const others = effect.layers.filter((each) => each !== layer);
  others.splice(Math.max(0, to), 0, layer);
  effect.layers = others;
  // Parts of an effect that was only just taken apart can be in another order than its layers.
  const tops = others.flatMap((each) => topsOf(model, each));
  const now = model.rootNode.children.filter((child) => tops.includes(child));
  if (tops.some((top, i) => top !== now[i])) for (const top of tops) KotOR.reparentNode(model, top, model.rootNode);
}

export function deleteLayer(model: Model, effect: LayeredEffect, name: string): void {
  const layer = findLayer(effect, name);
  for (const top of topsOf(model, layer)) KotOR.deleteNode(model, top);
  effect.layers = effect.layers.filter((each) => each !== layer);
  if (layer.type === "bend" && !effect.layers.some(({ type }) => type === "bend")) setBends(model, false);
  applySettings(model, effect);
}

export function renameLayer(effect: LayeredEffect, name: string, to: string): void {
  const layer = findLayer(effect, name);
  const wanted = to.trim();
  if (!wanted) throw new Error("A layer needs a name.");
  if (effect.layers.some((each) => each !== layer && each.name.toLowerCase() === wanted.toLowerCase())) throw new Error(`There is a layer called ${wanted} already.`);
  layer.name = wanted;
}

/** Another of a layer, right after it, whose settings go back to how the first one came. */
export function duplicateLayer(model: Model, effect: LayeredEffect, name: string): Layer {
  const layer = findLayer(effect, name);
  const copy = copyLayer(cloneModel(model), { ...layer, name: stem(layer.name) }, model, effect);
  if (layer.came) {
    const partNames = (of: Layer): string[] => {
      const point = pointOf(model, of);
      return partsIn(model, of).filter((node) => node !== point).map((node) => node.name.toLowerCase());
    };
    const names = partNames(copy);
    const came = Object.fromEntries(partNames(layer).map((was, i) => [names[i], structuredClone(layer.came!.parts[was])]));
    copy.came = { ...layer.came, parts: came };
    copy.settings = structuredClone(layer.settings);
    applySettings(model, effect);
  }
  moveLayer(model, effect, copy.name, effect.layers.indexOf(layer) + 1);
  return copy;
}

/** How far a layer is from where it came, in meters. */
export function placeOf(model: Model, layer: Layer): Place {
  const { x, y, z } = pointOf(model, layer)?.position ?? { x: 0, y: 0, z: 0 };
  return [x, y, z];
}

export function placeLayer(model: Model, effect: LayeredEffect, name: string, [x, y, z]: Place): void {
  const layer = findLayer(effect, name);
  groupLayers(model, [layer]);
  KotOR.setNodeRestPosition(pointOf(model, layer)!, { x, y, z });
}

/** Where the middle of a layer is from the point it hangs on. */
export function middleOf(model: Model, layer: Layer): Place {
  const tops = pointOf(model, layer)?.children ?? topsOf(model, layer);
  const mean = (axis: "x" | "y" | "z"): number => tops.reduce((sum, { position }) => sum + position[axis], 0) / (tops.length || 1);
  return [mean("x"), mean("y"), mean("z")];
}

/**
 * Have another effect's layer take the place of one: where it is, when it begins, its settings, and its name if it was given one.
 * `colored` are the pictures of the new one that have a color of their own.
 */
export function swapLayer(model: Model, effect: LayeredEffect, name: string, from: Model, piece: Layer, colored?: string[]): Layer {
  const was = findLayer(effect, name);
  const at = effect.layers.indexOf(was);
  const place = placeOf(model, was);
  const times = timesOf(model, was);
  const next = copyLayer(from, piece, model, effect);
  for (const top of topsOf(model, was)) KotOR.deleteNode(model, top);
  effect.layers = effect.layers.filter((each) => each !== was);
  moveLayer(model, effect, next.name, at);
  placeLayer(model, effect, next.name, place);
  const isNamed = stem(was.name) !== PIECE_TYPES[was.type];
  next.name = layerName(isNamed ? was.name : stem(next.name), effect.layers.filter((each) => each !== next));

  const offered = settingsFor(model, next);
  const kept = Object.fromEntries(Object.entries(was.settings).filter(([key]) => offered.has(key as keyof LayerSettings))) as LayerSettings;
  changeSettings(model, effect, next, { ...kept, ...(times && offered.has("starts") && { starts: times.starts }), ...(colored && { colored }) });
  return next;
}
