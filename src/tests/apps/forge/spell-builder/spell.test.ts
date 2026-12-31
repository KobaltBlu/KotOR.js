import { describe, expect, it } from "@jest/globals";
import { layerFrom, newLayerId, readSpell, scriptNameOf, scriptNameProblem, shownTwice, writeSpell, type Spell, type SpellLayer } from "@apps/forge/spell-builder/spell";
import { isAsExported, signScript, writeSpellScript } from "@apps/forge/spell-builder/writeSpellScript";
import type { StageEffect } from "@apps/forge/spell-builder/effectList";

const layer = (given: Partial<SpellLayer>): SpellLayer => ({ id: newLayerId(), kind: "effect", what: "VFX_IMP_STUN", on: "target", at: 0, ...given });

const SPELL: Spell = {
  game: "k1",
  name: "Chain Shock",
  layers: [
    layer({ kind: "beam", what: "VFX_BEAM_LIGHTNING_DARK_L", seconds: 1.5, from: "hand" }),
    layer({ kind: "sound", what: "v_imp_ltng", at: 0.5 }),
    layer({ kind: "animation", what: "ANIMATION_LOOPING_SPASM", at: 0.5, seconds: 2 }),
    layer({ what: "VFX_FNF_FORCE_WAVE", on: "ground", at: 1.25 }),
    layer({ what: "3021", on: "caster", at: 0.2 }),
    layer({ what: "VFX_IMP_HEAL", muted: true }),
  ],
};
const effect = (given: Partial<StageEffect>) => ({ effect: { id: 7, constant: "VFX_X", kind: "flash", models: ["m"], ...given } as StageEffect });

describe("a spell's file", () => {
  it("comes back as it was", () => {
    const strip = ({ layers, ...rest }: Spell) => ({ ...rest, layers: layers.map(({ id: _id, ...own }) => own) });
    expect(strip(readSpell(writeSpell(SPELL)))).toEqual(strip(SPELL));
  });

  it("says what is wrong with it", () => {
    const withLayer = (entry: object) => () => readSpell(JSON.stringify({ game: "k1", name: "x", layers: [entry] }));
    expect(() => readSpell("{")).toThrow("not JSON");
    expect(() => readSpell("null")).toThrow("no layers");
    expect(() => readSpell('{"game":"k3","name":"x","layers":[]}')).toThrow('"game"');
    expect(withLayer({ at: 0 })).toThrow("Layer 1 has none of");
    expect(withLayer({ effect: 'X"); Bad(', on: "target", at: 0 })).toThrow("can't be the name");
    expect(withLayer({ effect: "VFX_X", on: "sky", at: 0 })).toThrow('"on"');
    expect(withLayer({ effect: "VFX_X", on: "target", at: 99 })).toThrow('"at"');
    expect(withLayer({ sound: "a", on: "ground", at: 0 })).toThrow("ground");
    expect(withLayer({ beam: "VFX_X", on: "target", at: 0 })).toThrow('"seconds"');
  });
});

describe("a layer from the list", () => {
  it("has a length only when the script gives it one", () => {
    const put = { on: "ground", at: 1.234, seconds: 3 } as const;
    expect(layerFrom(effect({}), put)).toEqual({ kind: "effect", what: "VFX_X", on: "ground", at: 1.23 });
    expect(layerFrom(effect({ kind: "lasting", constant: undefined }), put)).toMatchObject({ what: "7", seconds: 3 });
    expect(layerFrom(effect({ kind: "beam" }), put)).toMatchObject({ kind: "beam", on: "target", from: "hand", seconds: 3 });
    expect(layerFrom({ sound: "boom" }, put)).toEqual({ kind: "sound", what: "boom", on: "target", at: 1.23 });
    expect(layerFrom({ animation: "ANIMATION_FIREFORGET_BOW" }, put)).not.toHaveProperty("seconds");
    expect(layerFrom({ animation: "ANIMATION_LOOPING_DANCE" }, put)).toMatchObject({ on: "caster", seconds: 3 });
  });
});

it("finds a lasting effect that someone shows already", () => {
  const first = layer({ what: "VFX_DUR_A", seconds: 2 });
  const during = layer({ what: "VFX_DUR_A", seconds: 2, at: 1 });
  const after = layer({ what: "VFX_DUR_A", seconds: 2, at: 3 });
  const onCaster = layer({ what: "VFX_DUR_A", seconds: 2, at: 1, on: "caster" });
  expect([...shownTwice([during, first, after, onCaster])]).toEqual([during.id]);
  expect(shownTwice([{ ...first, muted: true }, during]).size).toBe(0);
});

it("names the script after the spell until it is given a name", () => {
  expect(scriptNameOf({ name: "Chain Shock: the Second!" })).toBe("chain_shock_the");
  expect(scriptNameOf({ name: "!!" })).toBe("spell");
  expect(scriptNameOf({ name: "Chain", script: "sp_chain" })).toBe("sp_chain");
  expect(scriptNameProblem("sp_chain")).toBeUndefined();
  expect(scriptNameProblem("much_too_long_a_name")).toBeDefined();
});

describe("the script", () => {
  it("is written to be read", () => {
    expect(writeSpellScript(SPELL)).toBe(`// Chain Shock
// Made in the Spell Builder, which writes this file again on each export.

float CHAIN_SHOCK_LIGHTNING_DARK_L = 1.5;  // Seconds
float CHAIN_SHOCK_SPASM = 2.0;  // Seconds

// 0.5 seconds in.
void ChainShockAt0_5(object oTarget)
{
    AssignCommand(oTarget, PlayAnimation(ANIMATION_LOOPING_SPASM, 1.0, CHAIN_SHOCK_SPASM));
    AssignCommand(oTarget, PlaySound("v_imp_ltng"));
}

void main()
{
    object oTarget = GetSpellTargetObject();

    ApplyEffectToObject(DURATION_TYPE_TEMPORARY, EffectBeam(VFX_BEAM_LIGHTNING_DARK_L, OBJECT_SELF, BODY_NODE_HAND), oTarget, CHAIN_SHOCK_LIGHTNING_DARK_L);
    DelayCommand(0.2, ApplyEffectToObject(DURATION_TYPE_INSTANT, EffectVisualEffect(3021), OBJECT_SELF));
    DelayCommand(0.5, ChainShockAt0_5(oTarget));
    DelayCommand(1.25, ApplyEffectAtLocation(DURATION_TYPE_INSTANT, EffectVisualEffect(VFX_FNF_FORCE_WAVE), GetLocation(oTarget)));
}
`);
  });

  it("gives lengths of the same effect names of their own, and leaves out a target it does not use", () => {
    const twice = [0, 5].map((at) => layer({ what: "VFX_DUR_SPEED", on: "caster", seconds: 1, at }));
    const text = writeSpellScript({ name: "2 fast", layers: twice });
    expect(text).toContain("float SPELL_2_FAST_SPEED = 1.0;");
    expect(text).toContain("float SPELL_2_FAST_SPEED_2 = 1.0;");
    expect(text).not.toContain("oTarget");
  });

  it("can be told from one changed by hand", () => {
    const signed = signScript(writeSpellScript(SPELL));
    expect(isAsExported(signed)).toBe(true);
    expect(isAsExported(signed.replace(/\n/g, "\r\n"))).toBe(true);
    expect(isAsExported(signed.replace("1.25", "1.3"))).toBe(false);
    expect(isAsExported(`${signed}void Extra() {}\n`)).toBe(false);
    expect(isAsExported("void main() {}")).toBe(false);
  });
});
