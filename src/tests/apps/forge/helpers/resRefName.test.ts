import { describe, expect, test } from "@jest/globals";
import { resRefProblem, sanitizeResRef } from "@apps/forge/helpers/resRefName";
import { mergeResRefCatalog, resRefFromPath } from "@apps/forge/helpers/resRefCatalog";
import { mergeScriptCatalog } from "@apps/forge/helpers/scriptResRefCatalog";
import { collectNssIncludeResrefs } from "@apps/forge/helpers/nssIncludeResref";
import { archiveNameFor } from "@apps/forge/helpers/archiveEdit";

/** Files the games have. */
const GAME_NAMES = ["p_hk-47_atk1", "k_con_cred50-", "k_pkas_morph++", "k_pkor_las36!plt"];

describe("names of the games' own files", () => {
  test.each(GAME_NAMES)("%s stays as it is", (name) => {
    expect(sanitizeResRef(name.toUpperCase())).toBe(name);
    expect(resRefProblem(name)).toBeUndefined();
    expect(mergeResRefCatalog([{ source: "game", resrefs: [name] }]).map((entry) => entry.resref)).toEqual([name]);
    expect(mergeScriptCatalog([{ source: "game", resrefs: [name] }]).map((entry) => entry.resref)).toEqual([name]);
    expect(resRefFromPath(`streamsounds/${name}.wav`, ["wav"])).toBe(name);
    expect(archiveNameFor(`${name}.ncs`)).toMatchObject({ resRef: name });
    expect(collectNssIncludeResrefs(`#include "${name}"`)).toEqual([name]);
  });

  test("what no file name has is still dropped", () => {
    expect(sanitizeResRef("My File.wav")).toBe("myfilewav");
    expect(resRefProblem("my file")).toContain("letters");
    expect(resRefProblem("")).toBeDefined();
  });
});
