import { describe, expect, it } from "@jest/globals";
import {
  endOf, layerFrom, movedTo, newLayerId, readSpell, scriptNameOf, scriptNameProblem, shownTwice, writeSpell,
  type Spell, type SpellLayer,
} from "@apps/forge/spell-builder/spell";
import { isAsExported, missingFunctions, signScript, writeOwnScript, writeSpellScript } from "@apps/forge/spell-builder/writeSpellScript";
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

  it("keeps what a layer does, to whom, and how often", () => {
    const all: SpellLayer[] = [
      layer({ kind: "damage", what: "DAMAGE_TYPE_FIRE", amount: 30, on: "near", near: { around: "target", within: 4, who: "enemies", speed: 6, spares: true }, save: "reflex", saveStops: true }),
      layer({ kind: "stun", what: "stun", seconds: 3, repeats: { times: 2, every: 5 } }),
      layer({ kind: "code", what: "MyCode" }),
    ];
    const read = readSpell(writeSpell({ game: "k1", name: "x", own: "x_own", layers: all }));
    expect(read.own).toBe("x_own");
    expect(read.layers.map(({ id: _id, ...rest }) => rest)).toEqual(all.map(({ id: _id, ...rest }) => rest));
  });

  it("remembers the power it was begun from", () => {
    expect(readSpell(writeSpell({ ...SPELL, like: "FORCE_POWER_CHOKE" })).like).toBe("FORCE_POWER_CHOKE");
    expect(() => readSpell(JSON.stringify({ game: "k1", name: "x", like: 9, layers: [] }))).toThrow("label of a power");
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
    expect(withLayer({ damage: "DAMAGE_TYPE_FIRE", on: "target", at: 0 })).toThrow('"amount"');
    expect(withLayer({ damage: "DAMAGE_TYPE_FIRE", amount: 5, on: "near", at: 0 })).toThrow('"near"');
    expect(withLayer({ heal: true, amount: 5, on: "target", at: 0, save: "will" })).toThrow("saving throw");
    expect(withLayer({ code: "while", on: "target", at: 0 })).toThrow("a function");
    expect(withLayer({ stun: true, seconds: 1, on: "target", at: 0, repeats: { times: 1, every: 1 } })).toThrow('"times"');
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

it("takes along only what a layer can have in its new place", () => {
  const near = movedTo(layer({ kind: "damage", what: "DAMAGE_TYPE_FIRE", amount: 5, save: "will", saveStops: true }), "near");
  expect(near).toMatchObject({ save: "will", near: { who: "enemies" } });
  const caster = movedTo(near, "caster");
  for (const gone of ["near", "save", "saveStops"]) expect(caster).not.toHaveProperty(gone);
  expect(layerFrom({ deed: "heal" }, { on: "near", at: 0, seconds: 1 })).toMatchObject({ amount: 20, near: { who: "friends" } });
});

it("counts every time that a layer repeats", () => {
  const again = layer({ what: "VFX_DUR_A", seconds: 1.5, repeats: { times: 3, every: 1 } });
  expect(endOf([again])).toBe(3.5);
  expect([...shownTwice([again])]).toEqual([again.id]);
  expect(shownTwice([{ ...again, repeats: { times: 3, every: 1.5 } }]).size).toBe(0);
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

// The whole spell. Whoever runs it (OBJECT_SELF) is the caster.
void CastChainShock(object oTarget)
{
    ApplyEffectToObject(DURATION_TYPE_TEMPORARY, EffectBeam(VFX_BEAM_LIGHTNING_DARK_L, OBJECT_SELF, BODY_NODE_HAND), oTarget, CHAIN_SHOCK_LIGHTNING_DARK_L);
    DelayCommand(0.2, ApplyEffectToObject(DURATION_TYPE_INSTANT, EffectVisualEffect(3021), OBJECT_SELF));
    DelayCommand(0.5, ChainShockAt0_5(oTarget));
    DelayCommand(1.25, ApplyEffectAtLocation(DURATION_TYPE_INSTANT, EffectVisualEffect(VFX_FNF_FORCE_WAVE), GetLocation(oTarget)));
}

void main()
{
    CastChainShock(GetSpellTargetObject());
}
`);
  });

  it("gives lengths of the same effect names of their own, and leaves out a target it does not use", () => {
    const twice = [0, 5].map((at) => layer({ what: "VFX_DUR_SPEED", on: "caster", seconds: 1, at }));
    const text = writeSpellScript({ name: "2 fast", layers: twice });
    expect(text).toContain("float SPELL_2_FAST_SPEED = 1.0;");
    expect(text).toContain("float SPELL_2_FAST_SPEED_2 = 1.0;");
    expect(text).not.toContain("oTarget");
    expect(text).toMatch(/void CastSpell2Fast\(\)\n[^]*void main\(\)\n\{\n    CastSpell2Fast\(\);\n\}\n$/);
  });

  it("asks who the target is only in main, so that the rest can be moved to another script", () => {
    const text = writeSpellScript({ name: "Wave", layers: [
      layer({ on: "near", near: { around: "target", within: 5, who: "enemies" }, what: "VFX_IMP_STUN" }),
      layer({ kind: "damage", what: "DAMAGE_TYPE_FIRE", amount: 5, repeats: { times: 2, every: 1 } }),
    ] });
    expect(text.match(/GetSpellTargetObject/g)).toHaveLength(1);
    expect(text.endsWith("void main()\n{\n    CastWave(GetSpellTargetObject());\n}\n")).toBe(true);
  });

  it("keeps the name of its function apart from one's own code", () => {
    const text = writeSpellScript({ name: "Wave", layers: [layer({ kind: "code", what: "CastWave" })] });
    expect(text).toContain("void CastWavePower(object oTarget)\n{\n    CastWave(oTarget);\n}");
  });

  it("settles what can be resisted once for each person, and says what becomes of it", () => {
    const layers = [
      layer({ kind: "damage", what: "DAMAGE_TYPE_ELECTRICAL", amount: 20, save: "will", at: 0.5, repeats: { times: 3, every: 0.5 } }),
      layer({ kind: "stun", what: "stun", seconds: 6, save: "will", at: 1 }),
      layer({ what: "VFX_IMP_STUN", at: 0.5, on: "caster" }),
    ];
    expect(writeSpellScript({ name: "Shock", layers })).toBe(`// Shock
// Made in the Spell Builder, which writes this file again on each export.

int SHOCK_DAMAGE = 20;
int SHOCK_DAMAGE_TIMES = 3;
float SHOCK_DAMAGE_EVERY = 0.5;  // Seconds
float SHOCK_STUN = 6.0;  // Seconds

// What the target can resist.
void ShockHits(object oTarget)
{
    int nTime;

    SignalEvent(oTarget, EventSpellCastAt(OBJECT_SELF, GetSpellId()));
    if (ResistForce(OBJECT_SELF, oTarget) > 0)
    {
        ApplyEffectToObject(DURATION_TYPE_INSTANT, EffectForceResisted(OBJECT_SELF), oTarget);
        return;
    }
    int nWillSave = WillSave(oTarget, GetSpellSaveDC());

    int nDamage = SHOCK_DAMAGE;
    if (nWillSave) nDamage /= 2;
    for (nTime = 0; nTime < SHOCK_DAMAGE_TIMES; nTime++)
        DelayCommand(0.5 + IntToFloat(nTime) * SHOCK_DAMAGE_EVERY, ApplyEffectToObject(DURATION_TYPE_INSTANT, EffectDamage(nDamage, DAMAGE_TYPE_ELECTRICAL), oTarget));
    if (!nWillSave) DelayCommand(1.0, ApplyEffectToObject(DURATION_TYPE_TEMPORARY, EffectStunned(), oTarget, SHOCK_STUN));
}

// The whole spell. Whoever runs it (OBJECT_SELF) is the caster.
void CastShock(object oTarget)
{
    DelayCommand(0.5, ApplyEffectToObject(DURATION_TYPE_INSTANT, EffectVisualEffect(VFX_IMP_STUN), OBJECT_SELF));
    ShockHits(oTarget);
}

void main()
{
    CastShock(GetSpellTargetObject());
}
`);
  });

  it("looks for everyone near once for each area, and gets to the nearest first in a ripple", () => {
    const near = { around: "caster", within: 8, who: "enemies", speed: 10 } as const;
    const layers = [
      layer({ on: "near", near, what: "VFX_IMP_STUN" }),
      layer({ on: "near", near, kind: "knockdown", what: "knockdown", seconds: 2, at: 0.25 }),
      layer({ on: "near", near: { around: "target", within: 5, who: "friends" }, kind: "heal", what: "heal", amount: 5 }),
    ];
    const text = writeSpellScript({ name: "Wave", layers });
    expect(text.match(/GetFirstObjectInShape/g)).toHaveLength(2);
    expect(text).toContain("WaveNear(oNear, GetDistanceBetween(oMiddle, oNear) / WAVE_SPEED);");
    expect(text).toContain("    DelayCommand(fLater, ApplyEffectToObject(DURATION_TYPE_INSTANT, EffectVisualEffect(VFX_IMP_STUN), oTarget));");
    expect(text).toContain("    DelayCommand(fLater + 0.25, ApplyEffectToObject(DURATION_TYPE_TEMPORARY, EffectKnockdown(), oTarget, WAVE_KNOCKDOWN));");
    expect(text).toContain("GetIsFriend(oNear) && !GetIsDead(oNear)");
    expect(text).toContain("    WaveSpreads(OBJECT_SELF);\n    WaveSpreads2(oTarget);");
  });

  it("can reach everyone, and put an effect on the ground under the caster", () => {
    const text = writeSpellScript({ name: "Burst", layers: [
      layer({ on: "ground", under: "caster", what: "VFX_IMP_STUN" }),
      layer({ on: "near", near: { around: "caster", within: 7, who: "everyone", spares: true }, kind: "push", what: "push", seconds: 0.1 }),
    ] });
    expect(text).toContain("EffectVisualEffect(VFX_IMP_STUN), GetLocation(OBJECT_SELF)");
    expect(text).toContain("if (oNear != oMiddle && !GetIsDead(oNear))");
    expect(text).not.toMatch(/GetIsEnemy|GetIsFriend/);
  });

  it("calls one's own code from a script of its own", () => {
    const layers = [layer({ kind: "code", what: "PushAside", at: 1 })];
    const text = writeSpellScript({ name: "Chain Shock Two", layers });
    expect(text).toContain('#include "chain_shock_own"');
    expect(text).toContain("DelayCommand(1.0, PushAside(oTarget));");
    const own = writeOwnScript({ name: "Chain Shock Two", layers });
    expect(missingFunctions({ layers }, own)).toEqual([]);
    expect(missingFunctions({ layers }, "// void PushAside(object oTarget) {}")).toEqual(["PushAside"]);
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
