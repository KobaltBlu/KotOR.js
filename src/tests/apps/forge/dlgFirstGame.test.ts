import { describe, expect, jest, test } from "@jest/globals";

jest.mock("@engine/runtime/GameState", () => ({ GameState: { NWScript: { Load: jest.fn() } } }));

import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { GFFField } from "@core/resource/GFFField";
import { GFFObject } from "@core/resource/GFFObject";
import { ForgeDLG } from "@apps/forge/dlg/ForgeDLG";

const reopened = (dlg: ForgeDLG) => ForgeDLG.fromGFF(new GFFObject(dlg.getExportBuffer()));
const labels = (struct: any): string[] => struct.fields.map((field: any) => field.label);
const list = (struct: any, label: string) => struct.getFieldByLabel(label).getChildStructs();
const SECOND_GAME = ["Script2", "ActionParam1", "Emotion", "Active2", "Logic", "Not", "Param1", "ParamStrA", "Not2", "Param1b"];

describe("a conversation for the first game", () => {
  test("OldHitCheck doesn't make it one for the second", () => {
    const gff = ForgeDLG.createUntitled(false).toGFF();
    expect(gff.RootNode.hasField("OldHitCheck")).toBe(true);
    expect(ForgeDLG.fromGFF(gff).k2Present).toBe(false);
  });

  test("new lines, links and starts have none of the second game's fields", () => {
    const dlg = reopened(ForgeDLG.createUntitled(false));
    const entry = dlg.addEntry();
    const reply = dlg.addReply();
    dlg.addLink(entry.id, reply.id);
    dlg.addStartingLink(entry.id);
    const root = dlg.toGFF().RootNode;
    const made = [
      ...list(root, "EntryList"), ...list(root, "ReplyList"), ...list(root, "StartingList"),
      ...list(root, "EntryList").flatMap((node: any) => list(node, "RepliesList")),
    ];
    const found = new Set(made.flatMap(labels));
    expect(SECOND_GAME.filter((label) => found.has(label))).toEqual([]);
  });

  test("condition parameters a file already has are left alone", () => {
    const gff = ForgeDLG.createUntitled(false).toGFF();
    const link = list(list(gff.RootNode, "EntryList")[0], "RepliesList")[0];
    link.addField(new GFFField(GFFDataType.INT, "Param1", 7));
    const dlg = ForgeDLG.fromGFF(gff);
    expect(dlg.k2Present).toBe(false);
    dlg.entries[0].links[0].active = "c_test";
    const saved = list(list(dlg.toGFF().RootNode, "EntryList")[0], "RepliesList")[0];
    expect(saved.getFieldByLabel("Param1").getValue()).toBe(7);
    expect(saved.getFieldByLabel("Active").getValue()).toBe("c_test");
  });

  test("opened while the second game is loaded, its new fields can be set and are saved", () => {
    const buffer = ForgeDLG.createUntitled(false).getExportBuffer();
    (globalThis as any).KotOR = { ApplicationProfile: { GameKey: "TSL" } };
    try {
      const dlg = ForgeDLG.fromBuffer(buffer);
      expect(dlg.k2Present).toBe(true);
      dlg.entries[0].links[0].active2 = "c_second";
      expect(reopened(dlg).entries[0].links[0].active2).toBe("c_second");
    } finally {
      delete (globalThis as any).KotOR;
    }
  });
});

describe("starts and links that would change nothing", () => {
  test("a line is a start once", () => {
    const dlg = ForgeDLG.createUntitled(false);
    const first = dlg.startingLinks[0];
    expect(dlg.addStartingLink(first.targetId)).toBe(first);
    expect(dlg.startingLinks).toHaveLength(1);
    const other = dlg.addEntry();
    const second = dlg.addStartingLink(other.id);
    expect(dlg.retargetLink(second.id, first.targetId)).toBe(false);
    expect(second.targetId).toBe(other.id);
  });

  test("the ends of a list can't be moved past", () => {
    const dlg = ForgeDLG.createUntitled(false);
    const [entry] = dlg.entries;
    const last = dlg.addLink(entry.id, dlg.addReply().id)!;
    expect(dlg.canReorderLink(entry.id, entry.links[0].id, -1)).toBe(false);
    expect(dlg.canReorderLink(entry.id, last.id, 1)).toBe(false);
    expect(dlg.canReorderLink(entry.id, last.id, -1)).toBe(true);
    expect(dlg.canReorderLink("start", dlg.startingLinks[0].id, 1)).toBe(false);
  });
});
