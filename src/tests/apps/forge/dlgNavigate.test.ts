import { describe, expect, jest, test } from "@jest/globals";

jest.mock("@engine/runtime/GameState", () => ({ GameState: { NWScript: { Load: jest.fn() } } }));

import { ForgeDLG } from "@apps/forge/dlg/ForgeDLG";
import { changedLine } from "@apps/forge/dlg/dlgChange";
import { nextHit, searchDlgNodes, searchDlgSettings } from "@apps/forge/dlg/dlgSearch";
import { DLGVisits } from "@apps/forge/dlg/dlgVisits";

function talk() {
  const dlg = ForgeDLG.createUntitled(false);
  const [hello] = dlg.entries;
  const [bye] = dlg.replies;
  hello.text.addSubString("Hello there", 0);
  bye.text.addSubString("Goodbye", 0);
  const more = dlg.addReply();
  more.text.addSubString("Tell me more", 0);
  const link = dlg.addLink(hello.id, more.id)!;
  return { dlg, hello, bye, more, link };
}
const ids = (dlg: ForgeDLG, query: string) => searchDlgNodes(dlg, query).map(({ node }) => node.id);

describe("searching a conversation", () => {
  test("a line is found by its text, and by its number in the file", () => {
    const { dlg, hello, more } = talk();
    expect(ids(dlg, "hello")).toEqual([hello.id]);
    expect(ids(dlg, "r1")).toEqual([more.id]);
    expect(ids(dlg, "")).toHaveLength(3);
  });

  test("a condition finds the line it guards, on a start too, and says so", () => {
    const { dlg, hello, more, link } = talk();
    link.active = "c_has_met";
    link.comment = "only later";
    dlg.startingLinks[0].active2 = "c_has_met";
    expect(searchDlgNodes(dlg, "has_met")).toEqual([
      { node: hello, why: "Condition: c_has_met" },
      { node: more, why: "Condition: c_has_met" },
    ]);
    expect(ids(dlg, "only later")).toEqual([more.id]);
  });

  test("the conversation's own scripts are found", () => {
    const { dlg } = talk();
    dlg.endConversation = "k_end_talk";
    expect(searchDlgSettings(dlg, "end_talk")).toBe("End script: k_end_talk");
    expect(searchDlgSettings(dlg, "")).toBeUndefined();
  });

  test("stepping goes around the ends, and starts at the first or last", () => {
    expect(nextHit(["a", "b"], "b", 1)).toBe("a");
    expect(nextHit(["a", "b"], "a", -1)).toBe("b");
    expect(nextHit(["a", "b"], "z", 1)).toBe("a");
    expect(nextHit([], "z", 1)).toBeUndefined();
  });
});

test("lines are numbered as in the file, also after one is deleted", () => {
  const { dlg, hello, bye, more } = talk();
  expect([hello, bye, more].map(({ id }) => dlg.lineName(id))).toEqual(["E0", "R0", "R1"]);
  dlg.deleteNode(bye.id);
  expect(dlg.lineName(more.id)).toBe("R0");
  expect(dlg.lineName(dlg.addReply().id)).toBe("R1");
});

describe("what an undo shows", () => {
  test("the line that was edited", () => {
    const { dlg, more } = talk();
    const before = dlg.clone();
    more.speaker = "carth";
    expect(changedLine(dlg, before)).toBe(more.id);
  });

  test("a line that comes back, rather than the one that leads to it", () => {
    const { dlg, more } = talk();
    const before = dlg.clone();
    dlg.deleteNode(more.id);
    expect(changedLine(dlg, before)).toBe(more.id);
  });

  test("the line a new one was added to, or the conversation for a start", () => {
    const { dlg, bye } = talk();
    const before = dlg.clone();
    const entry = dlg.addEntry();
    dlg.addLink(bye.id, entry.id);
    expect(changedLine(dlg, before)).toBe(bye.id);
    const started = dlg.clone();
    dlg.addStartingLink(entry.id);
    expect(changedLine(dlg, started)).toBe("root");
  });

  test("of several, the one that was selected; and nothing when nothing changed", () => {
    const { dlg, hello, more } = talk();
    const before = dlg.clone();
    hello.comment = "a";
    more.comment = "b";
    expect(changedLine(dlg, before, more.id)).toBe(more.id);
    expect(changedLine(before, before.clone())).toBeUndefined();
  });
});

describe("back and forward", () => {
  const all = () => true;

  test("retraces the lines, and a new one ends the way forward", () => {
    const visits = new DLGVisits();
    ["a", "b", "b", "c"].forEach((id) => visits.visit(id));
    expect(visits.go(-1, all)).toBe("b");
    expect(visits.go(-1, all)).toBe("a");
    expect(visits.go(-1, all)).toBeUndefined();
    expect(visits.go(1, all)).toBe("b");
    visits.visit("d");
    expect(visits.peek(1, all)).toBeUndefined();
    expect(visits.go(-1, all)).toBe("b");
  });

  test("passes over lines that are gone", () => {
    const visits = new DLGVisits();
    ["a", "gone", "a", "c"].forEach((id) => visits.visit(id));
    expect(visits.go(-1, (id) => id !== "gone")).toBe("a");
    expect(visits.peek(-1, (id) => id !== "gone")).toBeUndefined();
  });
});
