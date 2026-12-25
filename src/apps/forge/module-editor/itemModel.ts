const clean = (value: unknown): string => String(value ?? "").replace(/\0[\s\S]*$/g, "").trim().toLowerCase();

/** The model an item shows in the world and in hand; empty when its base item has none. */
export function itemModelName(baseItemRow: Record<string, any> | undefined, modelVariation: number): string {
  const defaultModel = clean(baseItemRow?.defaultmodel);
  if (!defaultModel || defaultModel === "i_null") return "";
  const variation = String(modelVariation);
  const name = defaultModel.slice(0, Math.max(0, defaultModel.length - variation.length)) + variation;
  if (parseInt(name.slice(-3))) return name;
  return `${clean(baseItemRow?.itemclass)}_${variation.padStart(3, "0")}`;
}
