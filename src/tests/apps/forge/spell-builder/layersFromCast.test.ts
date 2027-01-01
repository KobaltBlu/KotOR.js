import { describe, expect, it } from "@jest/globals";
import { GameEffectSetStateType } from "@core/enums/effects/GameEffectSetStateType";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import type { CastCommand, CastEffect, CastReach } from "@engine/combat-sim/CastRecord";
import type { StageCast, StageRole } from "@engine/spell-stage/SpellStage";
import type { StageEffect } from "@apps/forge/spell-builder/effectList";
import { layersFromCast, type CastNames } from "@apps/forge/spell-builder/layersFromCast";

jest.mock("@apps/forge/KotOR", () => ({
  ...jest.requireActual<object>("@core/enums/effects/GameEffectType"),
  ...jest.requireActual<object>("@core/enums/effects/GameEffectSetStateType"),
}));

const PEOPLE: [StageRole, number, number][] = [["caster", 0, -3], ["target", 0, 3], ["enemy", 0, 7], ["friend", -2, -2]];
const [CASTER, TARGET, ENEMY, FRIEND] = [0, 1, 2, 3];
/** The script begins this long after the cast. */
const BEGINS = 0.2;

const NAMES: CastNames = {
  effects: [{ id: 5, constant: "VFX_IMP_STUN" }, { id: 6, constant: "VFX_BEAM" }] as unknown as StageEffect[],
  animations: new Map([[3, "ANIMATION_LOOPING_SPASM"]]),
  damageTypes: new Map([[8, "DAMAGE_TYPE_UNIVERSAL"], [16, "DAMAGE_TYPE_FIRE"]]),
};

type Thing = Partial<CastEffect> & Pick<CastEffect, "type" | "numbers">;
const damage = (amount: number, type = 16): Thing => ({ type: GameEffectType.EffectDamage, numbers: Object.assign(Array(19).fill(-1), { 14: amount, 17: type }) });
const flash: Thing = { type: GameEffectType.EffectVisualEffect, numbers: [5] };
const stunned: Thing = { type: GameEffectType.EffectSetState, numbers: [GameEffectSetStateType.CUT_SCENE_STUNNED], seconds: 6 };

/** A cast that does things at some seconds into its script to someone, or at a place. */
function cast(
  things: [thing: Thing, at: number, on: number | [number, number]][],
  { commands = [], reaches = [], target = TARGET }: { commands?: Partial<CastCommand>[]; reaches?: Partial<CastReach>[]; target?: number } = {},
): StageCast {
  const all = [...commands, ...things.map(() => ({ name: "ApplyEffectToObject" }))]
    .map((each, id): CastCommand => ({ id, at: BEGINS, piece: 0, name: "", args: [] as string[], address: 0, from: [] as number[], refused: false, ...each }));
  return {
    people: new Map(PEOPLE.map(([role, x, y], id) => [id, { role, position: [x, y, 0] }])),
    record: {
      caster: CASTER, target, people: [], phases: [], waits: [], hits: [], length: 10, commands: all,
      pieces: [{ id: 0, at: BEGINS, script: "k_sp1_generic", by: "Caster", caller: CASTER, unrelated: false }],
      reaches: reaches.map((reach): CastReach => ({ command: 0, at: BEGINS, outline: [] as CastReach["outline"], shape: "circle", asked: [] as CastReach["asked"], ...reach })),
      effects: things.map(([thing, at, on], id) => ({
        id, name: "Something", at: BEGINS + at, refused: false, command: commands.length + id,
        ...(typeof on === "number" ? { on } : { place: [...on, 0] as [number, number, number] }), ...thing,
      })),
    },
  };
}
const copy = (failed: StageCast, passed = failed) => layersFromCast(failed, passed, NAMES);

describe("a cast as layers", () => {
  it("counts from when the script begins, and names what it knows", () => {
    const { layers } = copy(cast([
      [flash, 0, TARGET], [damage(12), 0.4, TARGET], [{ type: GameEffectType.EffectBeam, numbers: [6, 1], seconds: 1 }, 0, TARGET],
      [{ type: GameEffectType.EffectVisualEffect, numbers: [77], seconds: 3 }, 1, CASTER], [{ type: GameEffectType.EffectHeal, numbers: [9] }, 1, CASTER],
    ]));
    expect(layers).toEqual([
      { kind: "effect", what: "VFX_IMP_STUN", on: "target", at: 0 },
      { kind: "beam", what: "VFX_BEAM", on: "target", at: 0, seconds: 1, from: "chest" },
      { kind: "damage", what: "DAMAGE_TYPE_FIRE", amount: 12, on: "target", at: 0.4 },
      { kind: "effect", what: "77", on: "caster", at: 1, seconds: 3 },
      { kind: "heal", what: "heal", amount: 9, on: "caster", at: 1 },
    ]);
  });

  it("copies sounds and animations of whoever has them", () => {
    const { layers } = copy(cast([], { commands: [{ name: "PlaySound", args: ['"v_imp_ltng"'] }, { name: "PlayAnimation", args: ["3", "1.0", "2.5"] }] }));
    expect(layers).toEqual([
      { kind: "sound", what: "v_imp_ltng", on: "caster", at: 0 },
      { kind: "animation", what: "ANIMATION_LOOPING_SPASM", on: "caster", at: 0, seconds: 2.5 },
    ]);
  });

  it("puts what is at a place on the ground under whoever is closer to it", () => {
    const { layers } = copy(cast([[flash, 0, [0, 3]], [flash, 1, [0, -3]]]));
    expect(layers.map(({ on, under, at }) => [on, under, at])).toEqual([["ground", undefined, 0], ["ground", "caster", 1]]);
  });

  it("makes one that repeats of three or more evenly apart", () => {
    const times = (...at: number[]) => copy(cast(at.map((each) => [damage(5), each, TARGET]))).layers.map((layer) => [layer.at, layer.repeats]);
    expect(times(1, 3, 5)).toEqual([[1, { times: 3, every: 2 }]]);
    expect(times(1, 3)).toEqual([[1, undefined], [3, undefined]]);
    expect(times(1, 3, 6)).toEqual([[1, undefined], [3, undefined], [6, undefined]]);
  });

  it("makes one for everyone near of what happens to several", () => {
    const asked = [CASTER, TARGET, ENEMY].map((id) => ({ id, name: "", position: [0, 0, 0] as [number, number, number], distance: [6, 0, 4][id], inside: true }));
    const { layers } = copy(cast([[damage(8), 0, TARGET], [damage(8), 0.4, ENEMY]], {
      commands: [{ name: "GetFirstObjectInShape" }], reaches: [{ size: 5, asked }],
    }));
    expect(layers).toEqual([
      { kind: "damage", what: "DAMAGE_TYPE_FIRE", amount: 8, on: "near", at: 0, near: { around: "target", within: 5, who: "enemies", speed: 10 } },
    ]);
  });

  it("spares the one in the middle when the power does", () => {
    const asked = [CASTER, TARGET, ENEMY].map((id) => ({ id, name: "", position: [0, 0, 0] as [number, number, number], distance: [6, 0, 4][id], inside: true }));
    const { layers } = copy(cast([[flash, 0, ENEMY]], { commands: [{ name: "GetFirstObjectInShape" }], reaches: [{ size: 5, asked }] }));
    expect(layers[0].near).toEqual({ around: "target", within: 5, who: "enemies", spares: true });
  });

  it("keeps friends and enemies apart", () => {
    const { layers } = copy(cast([[flash, 0, TARGET], [flash, 0, ENEMY], [flash, 0, CASTER], [flash, 0, FRIEND]]));
    expect(layers.map(({ near }) => [near?.who, near?.around])).toEqual([["enemies", "caster"], ["friends", "caster"]]);
  });

  it("finds out by the other cast what a saving throw does", () => {
    const rolled = { commands: [{ name: "ReflexSave" }] };
    const { layers, notes } = copy(
      cast([[flash, 0, TARGET], [damage(20), 0.4, TARGET], [damage(20, 8), 0, TARGET], [stunned, 0.4, TARGET]], rolled),
      cast([[flash, 0, TARGET], [damage(10), 0, TARGET]], rolled),
    );
    const saves = Object.fromEntries(layers.map(({ kind, what, save, saveStops }) => [kind === "damage" ? what : kind, [save, saveStops]]));
    expect(saves).toEqual({
      effect: [undefined, undefined], DAMAGE_TYPE_FIRE: ["reflex", undefined], DAMAGE_TYPE_UNIVERSAL: ["reflex", true], stun: ["reflex", undefined],
    });
    expect(notes).toEqual([]);
  });

  it("tells one saving throw against the same effect on enemies from the one on friends", () => {
    const both = cast([[flash, 0, TARGET], [flash, 0, ENEMY], [flash, 0, CASTER], [flash, 0, FRIEND]], { commands: [{ name: "WillSave" }] });
    const { layers } = copy(both, cast([[flash, 0, CASTER], [flash, 0, FRIEND]]));
    expect(layers.map(({ near, save }) => [near?.who, save])).toEqual([["enemies", "will"], ["friends", undefined]]);
  });

  it("says what it could not copy", () => {
    const { layers, leftOut, notes } = copy(cast([
      [{ type: GameEffectType.EffectAbilityDecrease, numbers: [], name: "Ability Decrease" }, 0, TARGET],
      [{ type: GameEffectType.EffectIcon, numbers: [1], name: "Icon" }, 0, TARGET],
      [{ ...flash, seconds: 36 }, 0, CASTER], [damage(3), 25, TARGET],
    ]));
    expect(leftOut).toEqual(["Ability Decrease"]);
    expect(layers).toEqual([{ kind: "effect", what: "VFX_IMP_STUN", on: "caster", at: 0, seconds: 20 }]);
    expect(notes.sort()).toEqual([
      "3 fire damage comes 25.0 seconds in, which is later than a layer can begin.",
      "VFX_IMP_STUN lasts 36 seconds in the game, and 20 here.",
    ]);
  });

  it("does not count what nobody's script did", () => {
    expect(copy(cast([[{ ...damage(4), command: undefined }, 0, TARGET]]))).toEqual({ layers: [], leftOut: [], notes: [] });
  });
});
