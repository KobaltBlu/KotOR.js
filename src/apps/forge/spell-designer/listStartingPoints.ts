import * as KotOR from "@apps/forge/KotOR";
import { loadEffects } from "@apps/forge/spell-builder/loadLists";
import { readLook, type ModelPlace } from "@apps/forge/spell-builder/ownEffects";

/** A model that an effect can be made from. */
export interface StartingPoint {
  model: string;
  /** The first effect that shows it. */
  effect?: string;
  /** Where on someone that shows it. */
  place: ModelPlace;
  /** It is the project's, so it is worked on as it is. */
  isOwn: boolean;
}

const PLACES: readonly ModelPlace[] = ["feet", "chest", "head"];

/** Every model an effect shows, by the name of that, and after them those made for effects that none has. */
export function listStartingPoints(table: KotOR.TwoDAObject, models: readonly string[]): StartingPoint[] {
  const known = new Map(models.map((model) => [model.toLowerCase(), model]));
  const starts = new Map<string, StartingPoint>();
  const add = (model: string, start: Pick<StartingPoint, "effect" | "place">): void => {
    if (!starts.has(model)) starts.set(model, { ...start, model, isOwn: !!KotOR.ResourceLoader.ProjectFiles?.has(KotOR.ResourceTypes.mdl, model) });
  };
  for (const { id, name, missing, models: shown } of loadEffects(table)) {
    const look = readLook(table, id);
    for (const model of shown) {
      if (missing.includes(model)) continue;
      add(model, { effect: name, place: PLACES.find((place) => look?.[place].toLowerCase() === model) ?? "feet" });
    }
  }
  for (const model of known.keys()) if (model.startsWith("v_")) add(model, { place: "feet" });
  return [...starts.values()];
}
