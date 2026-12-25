import { describe, expect, jest, test } from "@jest/globals";
import { strToU8, zipSync } from "fflate";

jest.mock("@apps/forge/helpers/browserFiles", () => ({}));

import { inspectProjectZip, materializeProjectZip } from "@apps/forge/helpers/projectZip";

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

describe("files that would land outside the project", () => {
  test.each(["../../evil.txt", "scripts/../../evil.txt", "..\\evil.txt", "C:/evil.txt"])("%s is refused", async (path) => {
    const settings = strToU8(JSON.stringify({ name: "x", game: "KOTOR", type: 1 }));
    const result = inspectProjectZip(zipSync({ ".forge/settings.json": settings, [path]: strToU8("x") }));
    expect(result.ok).toBe(false);
    expect(result.reason).toContain("outside the project");

    const writeFile = jest.fn(async () => true);
    expect((await materializeProjectZip({ files: { [path]: strToU8("x") }, writeFile, mkdir: async () => true })).ok).toBe(false);
    expect(writeFile).not.toHaveBeenCalled();
  });

  test("dots within a name are fine", () => {
    const settings = strToU8(JSON.stringify({ name: "x", game: "KOTOR", type: 1 }));
    expect(inspectProjectZip(zipSync({ ".forge/settings.json": settings, "notes..old.txt": strToU8("x") })).ok).toBe(true);
  });
});
