import { describe, expect, it } from "@jest/globals";
import { aimOf } from "@apps/forge/spell-builder/powerList";

jest.mock("@apps/forge/KotOR", () => ({}));
jest.mock("@apps/forge/combat-sim/powerTable", () => ({}));

const aim = (row: Record<string, string>) => aimOf((column) => row[column] ?? "");

describe("whom a power is used on", () => {
  it("is the target for one meant for enemies, whether or not it makes them hostile", () => {
    expect(aim({ hostilesetting: "1" })).toBe("target");
    expect(aim({ hostilesetting: "0", forcehostile: "27" })).toBe("target");
  });

  it("is the caster for the others", () => {
    expect(aim({ hostilesetting: "0", forcefriendly: "2" })).toBe("caster");
  });
});
