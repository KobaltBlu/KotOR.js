import { expect, test } from "@jest/globals";
import { ForgeDLG } from "@apps/forge/dlg/ForgeDLG";
import { dialogNames } from "@apps/forge/dlg/dlgNames";

test("names come from who speaks, listens, moves and stands in, the most used first", () => {
  const dlg = new ForgeDLG();
  const [a, b] = [dlg.addEntry(), dlg.addReply()];
  a.speaker = "Bastila";
  a.listener = "Carth";
  b.speaker = "carth ";
  b.animations.push({ animation: 0, participant: "HK47" });
  dlg.stuntList.push({ participant: "Malak", stuntModel: "" });
  expect(dialogNames(dlg)).toEqual(["Carth", "Bastila", "HK47", "Malak", "OWNER", "PLAYER"]);
  expect(dialogNames(dlg, "CARTH")).not.toContain("Carth");
});
