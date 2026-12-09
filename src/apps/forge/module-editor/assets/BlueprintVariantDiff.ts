/**
 * Blueprint variant / override diff helpers.
 *
 * @file BlueprintVariantDiff.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import * as KotOR from "@apps/forge/KotOR";

export interface BlueprintFieldDiff {
  label: string;
  inherited: string;
  override: string;
  changed: boolean;
}

/** Whether two fields hold different values, lists and structs included. */
function fieldsDiffer(a?: KotOR.GFFField, b?: KotOR.GFFField): boolean {
  if (!a || !b) return !!a !== !!b;
  try {
    return JSON.stringify(a.toJSON()) !== JSON.stringify(b.toJSON());
  } catch {
    return fieldPreview(a) !== fieldPreview(b);
  }
}

function fieldPreview(field?: KotOR.GFFField): string {
  if (!field) return "";
  try {
    if (field.getType?.() === KotOR.GFFDataType.CEXOLOCSTRING) {
      return field.getCExoLocString()?.getValue?.() || "";
    }
    if (field.getType?.() === KotOR.GFFDataType.LIST) {
      const count = field.getChildStructs?.()?.length ?? 0;
      return `${count} entr${count === 1 ? "y" : "ies"}`;
    }
    if (field.getType?.() === KotOR.GFFDataType.STRUCT) {
      return "(struct)";
    }
    const value = field.getValue?.();
    if (value == null) return "";
    return String(value);
  } catch {
    return "";
  }
}

/**
 * Compare a project override GFF against a /base template GFF.
 * Marks fields that differ as overrides; identical fields are inherited.
 */
export function diffBlueprintGff(
  base: KotOR.GFFObject | undefined,
  override: KotOR.GFFObject | undefined,
): BlueprintFieldDiff[] {
  if (!override?.RootNode) {
    return [];
  }
  const labels = new Set<string>();
  for (const field of override.RootNode.getFields?.() || []) {
    labels.add(field.getLabel());
  }
  if (base?.RootNode) {
    for (const field of base.RootNode.getFields?.() || []) {
      labels.add(field.getLabel());
    }
  }
  const diffs: BlueprintFieldDiff[] = [];
  for (const label of Array.from(labels).sort()) {
    const baseField = base?.RootNode?.getFieldByLabel?.(label);
    const field = override.RootNode.getFieldByLabel(label);
    diffs.push({
      label,
      inherited: fieldPreview(baseField),
      override: fieldPreview(field),
      changed: fieldsDiffer(baseField, field),
    });
  }
  return diffs;
}

export function countOverrides(diffs: BlueprintFieldDiff[]): number {
  return diffs.filter((diff) => diff.changed).length;
}
