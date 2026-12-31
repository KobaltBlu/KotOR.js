import type { StageEffect } from "@apps/forge/spell-builder/effectList";

/** Who or what an effect is put on. */
export type EffectPlace = "target" | "caster" | "ground";

/** A number as a script needs it where it takes a float. */
const float = (value: number): string => {
  const text = String(Number(value.toFixed(3)));
  return text.includes(".") ? text : `${text}.0`;
};

/** Where an effect can be put. A beam has both its ends already, and one without a model of its own only changes how someone looks. */
export function placesFor({ kind, models }: Pick<StageEffect, "kind" | "models">): EffectPlace[] {
  if (kind === "beam") return ["target"];
  return models.length ? ["target", "caster", "ground"] : ["target", "caster"];
}

/** The line of script that shows an effect, for a spell script with its target in `oTarget`. */
export function effectLine(effect: Pick<StageEffect, "id" | "constant" | "kind">, place: EffectPlace, seconds: number): string {
  const name = effect.constant ?? String(effect.id);
  const isBeam = effect.kind === "beam";
  const made = isBeam ? `EffectBeam(${name}, OBJECT_SELF, BODY_NODE_HAND)` : `EffectVisualEffect(${name})`;
  const duration = effect.kind === "flash" ? "DURATION_TYPE_INSTANT" : "DURATION_TYPE_TEMPORARY";
  const lasts = effect.kind === "flash" ? "" : `, ${float(seconds)}`;
  if (place === "ground") return `ApplyEffectAtLocation(${duration}, ${made}, GetLocation(oTarget)${lasts});`;
  return `ApplyEffectToObject(${duration}, ${made}, ${place === "caster" ? "OBJECT_SELF" : "oTarget"}${lasts});`;
}

export const soundLine = (resref: string): string => `PlaySound("${resref}");`;

/** A whole spell script around one line. */
export const spellScript = (line: string): string => `void main()
{
    object oTarget = GetSpellTargetObject();
    ${line}
}
`;
