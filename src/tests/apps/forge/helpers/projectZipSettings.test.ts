import { describe, expect, jest, test } from "@jest/globals";
import { strToU8, zipSync } from "fflate";

jest.mock("@apps/forge/helpers/browserFiles", () => ({}));

import { inspectProjectZip } from "@apps/forge/helpers/projectZip";

const zip = (settings: string) => zipSync({
  ".forge/settings.json": strToU8(settings),
  "end_m01ac.are": strToU8("ARE V3.2"),
});

describe("the settings in a project ZIP", () => {
  test("a project without a name can be imported", () => {
    const result = inspectProjectZip(zip(JSON.stringify({ name: "", game: "KOTOR", type: 1 })));
    expect(result.ok).toBe(true);
    expect(result.settings?.name).toBe("");
    expect(Object.keys(result.files ?? {})).toContain("end_m01ac.are");
  });

  test("settings that can't be read are refused", () => {
    expect(inspectProjectZip(zip("{ not json")).ok).toBe(false);
  });
});
