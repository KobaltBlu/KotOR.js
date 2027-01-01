import * as KotOR from "@apps/forge/KotOR";
import type { Rgb } from "@apps/forge/spell-designer/drawPicture";
import type { PartValues } from "@apps/forge/spell-designer/partValues";
import type { PartKind } from "@apps/forge/spell-designer/parts";
import { PIECE_TYPES, typeOfPart, type PieceType } from "@apps/forge/spell-designer/pieceTypes";

type Model = KotOR.OdysseyModel;
type Part = KotOR.OdysseyModelNode;

/** What someone asked of a layer. What is left out is as the layer came. */
export interface LayerSettings {
  /** What its particles begin as, and what they end as. Without the second they stay the first. */
  color?: Rgb;
  endColor?: Rgb;
  /** These are times as much as it came with. */
  size?: number;
  amount?: number;
  speed?: number;
  /** From one end of a beam or a bolt to the other, or how far a jet goes. */
  length?: number;
  /** In seconds. */
  starts?: number;
  lasts?: number;
  /** Round to one side, and then over toward where they face, in degrees. */
  turn?: number;
  tilt?: number;
  /** The same kind of thing in another shape: each number makes one of its own. */
  shuffle?: number;
  /** The pictures of its particles that have a color of their own, which goes before they take another. */
  colored?: string[];
}

/** A part as it came, and what has to be known to change its timing. */
export interface PartCame {
  kind: PartKind;
  type?: PieceType;
  values: PartValues;
  /** When it is there, in the animation an effect begins with. */
  span?: [from: number, to: number];
  /** The values that say whether it shows, and what the games take them as when the model has none. */
  shows?: { types: number[]; otherwise: number };
}

/** All of a layer's parts as they came, by name. */
export interface LayerCame {
  parts: Record<string, PartCame>;
  /** How long the animation was then. */
  length: number;
}

/** A few parts that make one thing to look at, which are changed together. */
export interface Layer {
  name: string;
  /** What most of it is. */
  type: PieceType;
  /** The names of what hangs on the effect itself. For one that is grouped that is its point. */
  parts: string[];
  settings: LayerSettings;
  /** Its parts hang on a point made to hold them. */
  isGrouped?: boolean;
  /** There once a setting of the effect was changed. Its settings are worked out from this. */
  came?: LayerCame;
}

/** An effect as layers. The model goes along with it. */
export interface LayeredEffect {
  layers: Layer[];
  /** How long it was, and when its bursts went off, before any setting made it longer. */
  came?: { length: number; bursts: number[] };
}

/** All of a model's nodes. Its own list leaves out one of two that have the same name. */
function allNodes(model: Model): Part[] {
  const nodes: Part[] = [];
  const add = (node: Part): void => {
    nodes.push(node);
    node.children?.forEach(add);
  };
  if (model.rootNode) add(model.rootNode);
  return nodes;
}

/** Give parts that share a name one each, as everything that changes a part finds it by name. */
export function separateNames(model: Model): void {
  const seen = new Map<string, number>();
  for (const node of allNodes(model)) {
    const was = node.name.toLowerCase();
    const nth = seen.get(was) ?? 0;
    seen.set(was, nth + 1);
    if (!nth) {
      model.nodes.set(was, node);
      continue;
    }
    const name = KotOR.freeNodeName(model, was, new Set(seen.keys()));
    for (const animation of model.animations) {
      const all = animation.nodes.filter((each) => each.name.toLowerCase() === was);
      // The games go by number. Those made here may have none, and then they come in the same order.
      const isNumbered = all.some(({ nodeNumber }) => nodeNumber >= 0);
      const own = isNumbered ? all.find(({ nodeNumber }) => nodeNumber === node.nodeNumber) : all[1];
      if (own) own.name = name;
    }
    node.name = name;
    if (model.names?.[node.nameIndex]?.toLowerCase() === was) model.names[node.nameIndex] = name;
    model.nodes.set(name, node);
  }
}

const typesUnder = (model: Model, top: Part): PieceType[] => {
  const types: PieceType[] = [];
  const add = (node: Part): void => {
    const type = typeOfPart(model, node);
    if (type) types.push(type);
    node.children?.forEach(add);
  };
  add(top);
  return types;
};

const mostOf = (types: readonly PieceType[]): PieceType => {
  const count = (type: PieceType): number => types.filter((each) => each === type).length;
  return types.reduce((most, type) => (count(type) > count(most) ? type : most));
};

/** A name no other layer has. */
export function layerName(wanted: string, layers: readonly Layer[]): string {
  const taken = new Set(layers.map(({ name }) => name.toLowerCase()));
  for (let i = 1; ; i++) {
    const name = i === 1 ? wanted : `${wanted} ${i}`;
    if (!taken.has(name.toLowerCase())) return name;
  }
}

/** What the name of a point that holds a layer begins with. */
export const POINT = "ly_";
const isPoint = ({ name, nodeType }: Part): boolean => nodeType === KotOR.OdysseyModelNodeType.Header && name.toLowerCase().startsWith(POINT);

/** The layers of an effect whose file says nothing about them: what looks alike goes together. Changes nothing. */
export function findLayers(model: Model): Layer[] {
  const layers: Layer[] = [];
  const byTypes = new Map<string, Layer>();
  for (const top of model.rootNode?.children ?? []) {
    const types = typesUnder(model, top);
    if (!types.length) continue;
    const type = mostOf(types);
    if (isPoint(top)) {
      layers.push({ name: layerName(PIECE_TYPES[type], layers), type, parts: [top.name], isGrouped: true, settings: {} });
      continue;
    }
    const key = [...new Set(types)].sort().join();
    const known = byTypes.get(key);
    if (known) {
      known.parts.push(top.name);
      continue;
    }
    const layer: Layer = { name: layerName(PIECE_TYPES[type], layers), type, parts: [top.name], settings: {} };
    byTypes.set(key, layer);
    layers.push(layer);
  }
  return layers;
}

const find = (model: Model, name: string): Part | undefined => model.nodes.get(name.toLowerCase());

/** The parts of a layer that hang on no other of its parts. */
export const topsOf = (model: Model, layer: Layer): Part[] => layer.parts.map((name) => find(model, name)).filter((node) => node !== undefined);

/** All of a layer's parts, each before those under it. */
export function partsIn(model: Model, layer: Layer): Part[] {
  const parts: Part[] = [];
  const add = (node: Part): void => {
    parts.push(node);
    node.children?.forEach(add);
  };
  topsOf(model, layer).forEach(add);
  return parts;
}

/** The point a grouped layer hangs on, which is none of its parts. */
export const pointOf = (model: Model, layer: Layer): Part | undefined => (layer.isGrouped ? topsOf(model, layer)[0] : undefined);

/** The layers of an effect, each on a point of its own, ready to be changed. */
export function beginLayers(model: Model): Layer[] {
  separateNames(model);
  const layers = findLayers(model);
  groupLayers(model, layers);
  return layers;
}

/** Hang each layer on a point of its own, so that it can be moved as one. Everything stays where it is, and does what it did. */
export function groupLayers(model: Model, layers: readonly Layer[]): void {
  for (const layer of layers) {
    if (pointOf(model, layer)) continue;
    const tops = topsOf(model, layer);
    if (!tops.length) continue;
    const point = KotOR.addNode(model, model.rootNode, "dummy", POINT + layer.type);
    for (const top of tops) KotOR.reparentNode(model, top, point);
    layer.parts = [point.name];
    layer.isGrouped = true;
  }
}

/** Have the layers say what the model has by now: parts that are gone are left out, and new ones become layers. */
export function matchLayers(model: Model, effect: LayeredEffect): void {
  const kept = effect.layers.filter((layer) => {
    layer.parts = layer.parts.filter((name) => find(model, name)?.parent === model.rootNode);
    return layer.parts.length > 0;
  });
  const held = new Set(kept.flatMap(({ parts }) => parts.map((name) => name.toLowerCase())));
  for (const top of model.rootNode?.children ?? []) {
    if (held.has(top.name.toLowerCase())) continue;
    const types = typesUnder(model, top);
    if (!types.length) continue;
    const type = mostOf(types);
    kept.push({ name: layerName(PIECE_TYPES[type], kept), type, parts: [top.name], ...(isPoint(top) && { isGrouped: true }), settings: {} });
  }
  effect.layers = kept;
}

/** A part has another name from now on. */
export function renameInLayers(effect: LayeredEffect, from: string, to: string): void {
  const [was, now] = [from.toLowerCase(), to.toLowerCase()];
  for (const layer of effect.layers) {
    layer.parts = layer.parts.map((name) => (name.toLowerCase() === was ? to : name));
    const { came } = layer;
    if (!came?.parts[was]) continue;
    came.parts[now] = came.parts[was];
    if (now !== was) delete came.parts[was];
  }
}
