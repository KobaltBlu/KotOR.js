import { describe, expect, it } from "@jest/globals";
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import type { OdysseyModelAnimation } from "@engine/odyssey/OdysseyModelAnimation";
import { matchClipBones, matchClipBonesOnce } from "@engine/odyssey/matchClipBones";

type Tree = [name: string, number: number | undefined, ...children: Tree[]];

let place = 0;
const grow = ([name, nodeNumber, ...children]: Tree): any => ({ name, nodeNumber, nodePosition: ++place * 100, children: children.map(grow) });

/** The nodes the clip moves, as "bone>node", for a model whose clips start at the node named `root`. */
function matches(model: Tree, clip: Tree, root = model[0]): string[] {
  const rootNode = grow(model);
  const find = (node: any): any => node.name === root ? node : node.children.map(find).find(Boolean);
  const pairs: string[] = [];
  matchClipBones(
    { rootNode, modelHeader: { animRootOffset: find(rootNode)?.nodePosition ?? 0 } } as unknown as OdysseyModel,
    { rootNode: grow(clip) } as unknown as OdysseyModelAnimation,
    (bone, node) => pairs.push(`${bone.name}>${node.name}`),
  );
  return pairs;
}

describe("matchClipBones", () => {
  it("goes by number, whatever the bones are called", () => {
    expect(matches(["body", 0, ["pelvis", 5]], ["super", 0, ["hips", 5]])).toEqual(["super>body", "hips>pelvis"]);
  });

  it("leaves a bone still when only its name is found, and all below it", () => {
    // A player body's own neck hangs from its headhook under numbers of its own.
    const body: Tree = ["body", 0, ["torso", 4, ["headhook", 41, ["neck", 469, ["jaw", 45]]]]];
    const clip: Tree = ["super", 0, ["torso", 4, ["headhook", 41], ["neck", 44, ["jaw", 45]]]];
    expect(matches(body, clip)).toEqual(["super>body", "torso>torso", "headhook>headhook"]);
  });

  it("is worked out once for each model and clip, and gives every creature the same pairs", () => {
    const model = { rootNode: grow(["body", 0, ["pelvis", 5]]), modelHeader: { animRootOffset: 0 } } as unknown as OdysseyModel;
    const clip = (tree: Tree) => ({ rootNode: grow(tree) }) as unknown as OdysseyModelAnimation;
    const pairs = (of: OdysseyModelAnimation) => { const out: string[] = []; matchClipBonesOnce(model, of, (bone, node) => out.push(`${bone.name}>${node.name}`)); return out; };
    const walk = clip(["super", 0, ["hips", 5]]);
    expect(pairs(walk)).toEqual(["super>body", "hips>pelvis"]);
    model.rootNode.children.length = 0;
    expect(pairs(walk)).toEqual(["super>body", "hips>pelvis"]);
    expect(pairs(clip(["super", 0, ["hips", 5]]))).toEqual(["super>body"]);
  });

  it("moves nothing above the model's animation root", () => {
    const head: Tree = ["head", 0, ["torso", 4, ["neck", 44, ["jaw", 45]]]];
    expect(matches(head, head, "neck")).toEqual(["neck>neck", "jaw>jaw"]);
  });

  it("pairs siblings that share a number in order, or all with the only one there is", () => {
    const hand: Tree = ["hand", 0, ["a", 29], ["b", 29]];
    expect(matches(hand, ["hand", 0, ["x", 29], ["y", 29]])).toEqual(["hand>hand", "x>a", "y>b"]);
    expect(matches(hand, ["hand", 0, ["x", 29]])).toEqual(["hand>hand", "x>a", "x>b"]);
  });

  it("never matches a bone without a number, but goes by name in a model written as text", () => {
    expect(matches(["body", 0, ["mesh", 0xffff]], ["body", 0, ["mesh", 0xffff]])).toEqual(["body>body"]);
    expect(matches(["body", undefined, ["Arm", undefined]], ["body", undefined, ["arm", undefined]])).toEqual(["body>body", "arm>Arm"]);
  });
});
