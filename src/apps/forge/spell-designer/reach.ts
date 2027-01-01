import { Matrix4, Vector3 } from "@math";
import * as KotOR from "@apps/forge/KotOR";
import { partsIn, type Layer } from "@apps/forge/spell-designer/layers";
import { kindOf, partsOf, readValue } from "@apps/forge/spell-designer/parts";

const { OdysseyModelControllerType: Values } = KotOR;
type Model = KotOR.OdysseyModel;
type Part = KotOR.OdysseyModelNode;

/** A beam that goes less far forward than this is not meant for someone else. */
const LEAST = 1;
/** A jet of particles slower than this, or that spreads wider, goes to nobody. */
const FAST = 2;
const NARROW = 0.8;
/** How much of a jet's way has to be forward. */
const MOSTLY = 0.7;

/** Meters in front of who an effect is on, from where a beam begins to its far end. */
export interface Reach { from: number; to: number }

/** Where a part is at rest, in the model. */
function restOf(model: Model, node: Part): Matrix4 {
  const all = new Matrix4();
  for (let at: Part | undefined = node; at && at !== model.rootNode; at = at.parent as Part | undefined) {
    const { position, quaternion } = at;
    all.premultiply(new Matrix4().compose(new Vector3(position.x, position.y, position.z), quaternion, new Vector3(1, 1, 1)));
  }
  return all;
}

const placeOf = (model: Model, node: Part): Vector3 => new Vector3().setFromMatrixPosition(restOf(model, node));

function furthest(model: Model, nodes: readonly Part[]): Reach | undefined {
  let best: Reach | undefined;
  for (const node of nodes) {
    if (kindOf(node) !== "end" || !node.parent) continue;
    const [from, to] = [placeOf(model, node.parent as Part), placeOf(model, node)];
    const way = to.clone().sub(from);
    if (way.y < LEAST || way.y < way.length() * MOSTLY) continue;
    if (!best || to.y > best.to) best = { from: from.y, to: to.y };
  }
  return best;
}

/** How far forward a layer's beams go. Nothing when it has none, or when they go another way. */
export const reachOf = (model: Model, layer: Layer): Reach | undefined => furthest(model, partsIn(model, layer));

function isJetForward(model: Model, node: Part): boolean {
  if (kindOf(node) !== "stream") return false;
  const most = (type: number): number => readValue(model, node, type).rest?.[0] ?? 0;
  if (most(Values.Velocity) < FAST || most(Values.Spread) > NARROW) return false;
  // Particles leave an emitter along its own way up.
  return new Vector3(0, 0, 1).transformDirection(restOf(model, node)).y > MOSTLY;
}

/** Whether something in the effect goes to whoever is in front, as a beam or a jet does. */
export function goesToSomeone(model: Model): boolean {
  const nodes = partsOf(model).map(({ node }) => node);
  return !!furthest(model, nodes) || nodes.some((node) => isJetForward(model, node));
}

/** What a layer's length has to be for its beams to go `apart` meters. */
export const lengthFor = ({ from, to }: Reach, length: number, apart: number): number => length * (apart - from) / (to - from);
