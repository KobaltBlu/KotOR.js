import { expect, test } from "@jest/globals";
import { dlgConditionLabel } from "@apps/forge/dlg/dlgConditionLabel";
import type { ForgeDLGLink } from "@apps/forge/dlg/ForgeDLGTypes";

const link = (value: object) => value as ForgeDLGLink;

test("a condition that must fail says so", () => {
  expect(dlgConditionLabel(link({ active: "c_has_item", params: { not: 1 }, active2: "c_credits", params2: { not: 0 } })))
    .toBe("not c_has_item AND c_credits");
  expect(dlgConditionLabel(link({ active: "c_a", active2: "c_b", params2: { not: 1 }, logic: 1 }))).toBe("c_a OR not c_b");
  expect(dlgConditionLabel(link({ active: "", active2: "" }))).toBe("");
});
