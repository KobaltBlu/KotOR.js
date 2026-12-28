import { describe, expect, test } from "@jest/globals";
import { ForgeDLG } from "@apps/forge/dlg/ForgeDLG";
import { keepWalk, startWalk, walkBack, walkChoices, walkOn } from "@apps/forge/dlg/dlgWalk";

/** Hello → [Ask → Answer → Hello again], [Bye], with a start only for those met before. */
function talk() {
  const dlg = new ForgeDLG();
  const [met, hello, answer, rude] = [dlg.addEntry(), dlg.addEntry(), dlg.addEntry(), dlg.addEntry()];
  const [ask, bye, back] = [dlg.addReply(), dlg.addReply(), dlg.addReply()];
  dlg.addStartingLink(met.id).active = "c_met";
  dlg.addStartingLink(hello.id);
  dlg.addLink(hello.id, ask.id);
  dlg.addLink(hello.id, bye.id)!.active = "c_bored";
  dlg.addLink(ask.id, answer.id);
  // Never reached: the one before always holds.
  dlg.addLink(ask.id, rude.id);
  dlg.addLink(answer.id, back.id);
  dlg.addLink(back.id, hello.id);
  return { dlg, met, hello, answer, rude, ask, bye, back };
}

describe("walking through a dialog", () => {
  test("starts are chosen between while a condition decides, up to the one that always holds", () => {
    const { dlg, met, hello } = talk();
    const walk = startWalk(dlg);
    expect(walk.trail).toEqual([]);
    expect(walkChoices(dlg, walk).choices.map(({ node, condition }) => [node, condition])).toEqual([[met, "c_met"], [hello, ""]]);
    dlg.removeLink(dlg.startingLinks[0].id);
    expect(startWalk(dlg).trail).toEqual([hello.id]);
  });

  test("a reply goes straight to the entry that must follow, and lines come again on a loop", () => {
    const { dlg, hello, ask, answer, back, bye } = talk();
    let walk = walkOn(dlg, startWalk(dlg), hello.id);
    expect(walkChoices(dlg, walk)).toMatchObject({ kind: "reply", choices: [{ node: ask, condition: "" }, { node: bye, condition: "c_bored" }] });
    walk = walkOn(dlg, walkOn(dlg, walk, ask.id), back.id);
    expect(walk.trail).toEqual([hello.id, ask.id, answer.id, back.id, hello.id]);
    walk = walkOn(dlg, walk, bye.id);
    expect(walkChoices(dlg, walk).choices).toEqual([]);
  });

  test("back goes to the choice before, and stops at the first", () => {
    const { dlg, hello, ask } = talk();
    const first = walkOn(dlg, startWalk(dlg), hello.id);
    const start = walkBack(dlg, first);
    expect(walkBack(dlg, walkOn(dlg, first, ask.id))).toEqual(first);
    expect(start?.trail).toEqual([]);
    expect(walkBack(dlg, start!)).toBeUndefined();
  });

  test("one begun at a line stays from there", () => {
    const { dlg, ask, answer, back, hello } = talk();
    const walk = startWalk(dlg, ask.id);
    expect(walk.trail).toEqual([ask.id, answer.id]);
    expect(walkBack(dlg, walk)).toBeUndefined();
    expect(walkBack(dlg, walkOn(dlg, walk, back.id))).toEqual(walk);
    expect(walkOn(dlg, walk, back.id).trail.at(-1)).toBe(hello.id);
  });

  test("lines that were deleted end it there", () => {
    const { dlg, hello, ask, answer } = talk();
    const walk = walkOn(dlg, walkOn(dlg, startWalk(dlg), hello.id), ask.id);
    expect(keepWalk(dlg, walk)).toBe(walk);
    dlg.deleteNode(answer.id);
    expect(keepWalk(dlg, walk).trail).toEqual([hello.id, ask.id]);
  });
});
