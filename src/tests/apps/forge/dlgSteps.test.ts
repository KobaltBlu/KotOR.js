import { describe, expect, jest, test } from "@jest/globals";

jest.mock("@engine/runtime/GameState", () => ({ GameState: { NWScript: { Load: jest.fn() } } }));

import { ForgeDLG } from "@apps/forge/dlg/ForgeDLG";
import { parentOf, stepLine } from "@apps/forge/dlg/dlgSteps";

/** hello -> yes, no; other -> yes. Both entries are starts. */
function talk() {
  const dlg = ForgeDLG.createUntitled(false);
  const [hello] = dlg.entries;
  const [yes] = dlg.replies;
  const no = dlg.addReply();
  dlg.addLink(hello.id, no.id);
  const other = dlg.addEntry();
  dlg.addStartingLink(other.id);
  dlg.addLink(other.id, yes.id);
  return { dlg, hello, yes, no, other };
}

describe("moving along the links", () => {
  test("out to the first line, back in, and to the conversation above a start", () => {
    const { dlg, hello, yes } = talk();
    expect(stepLine(dlg, "root", "out")).toBe(hello.id);
    expect(stepLine(dlg, hello.id, "out")).toBe(yes.id);
    expect(stepLine(dlg, yes.id, "in")).toBe(hello.id);
    expect(stepLine(dlg, hello.id, "in")).toBe("root");
    expect(stepLine(dlg, yes.id, "out")).toBeUndefined();
    expect(stepLine(dlg, "root", "in")).toBeUndefined();
  });

  test("beside, as far as the line's links go", () => {
    const { dlg, hello, yes, no, other } = talk();
    expect(stepLine(dlg, yes.id, "next")).toBe(no.id);
    expect(stepLine(dlg, no.id, "next")).toBeUndefined();
    expect(stepLine(dlg, no.id, "previous")).toBe(yes.id);
    expect(stepLine(dlg, hello.id, "next")).toBe(other.id);
  });

  test("a line two lead to goes back to the one it was reached from", () => {
    const { dlg, hello, yes, other } = talk();
    expect(parentOf(dlg, yes.id, other.id)).toBe(other.id);
    expect(parentOf(dlg, yes.id)).toBe(hello.id);
    expect(stepLine(dlg, yes.id, "next", other.id)).toBeUndefined();
  });

  test("a line nothing leads to has nowhere to go but on", () => {
    const { dlg } = talk();
    const alone = dlg.addEntry();
    expect(parentOf(dlg, alone.id)).toBeUndefined();
    expect(stepLine(dlg, alone.id, "in")).toBeUndefined();
    expect(stepLine(dlg, alone.id, "next")).toBeUndefined();
  });
});
