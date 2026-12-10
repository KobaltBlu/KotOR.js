/**
 * What a placed object sets for itself over its blueprint.
 *
 * A placed object keeps some fields of its own in the area's instance list
 * (a door's tag and transition, a waypoint's name and map note). Where the
 * blueprint has the same field and the values differ, the object overrides
 * it. Fields only a placed object has (its position, its facing) are never
 * overrides: there is no blueprint value for them to differ from.
 *
 * @file instanceOverrides.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import * as KotOR from "@apps/forge/KotOR";

/** A field a placed object may hold for itself, and the blueprint field it stands over. */
export interface OverridableField {
  /** The property on the placed object. */
  propertyName: string;
  /** What the inspector calls it. */
  label: string;
  /** The field's label in both the instance list and the blueprint. */
  gffLabel: string;
  type: 'string' | 'number' | 'boolean' | 'CExoLocString';
}

export interface InstanceOverride {
  field: OverridableField;
  /** The object's value and the blueprint's, as shown. */
  instanceText: string;
  blueprintText: string;
  /** The blueprint's value, in the form the object's property takes. */
  blueprintValue: unknown;
}

/** Fields that always belong to the placed object or name its blueprint: never overrides. */
const NEVER = new Set(['TemplateResRef', 'ResRef']);

/** Fields a placed object of each kind may hold over its blueprint, beside those its inspector shows. */
const EXTRA_FIELDS: Record<string, OverridableField[]> = {
  ForgeDoor: [
    { propertyName: 'linkedTo', label: 'Linked To', gffLabel: 'LinkedTo', type: 'string' },
    { propertyName: 'linkedToModule', label: 'Linked To Module', gffLabel: 'LinkedToModule', type: 'string' },
    { propertyName: 'linkedToFlags', label: 'Link Kind', gffLabel: 'LinkedToFlags', type: 'number' },
    { propertyName: 'transitionDestin', label: 'Transition Name', gffLabel: 'TransitionDestin', type: 'CExoLocString' },
  ],
  ForgeTrigger: [
    { propertyName: 'linkedTo', label: 'Linked To', gffLabel: 'LinkedTo', type: 'string' },
    { propertyName: 'linkedToModule', label: 'Linked To Module', gffLabel: 'LinkedToModule', type: 'string' },
    { propertyName: 'linkedToFlags', label: 'Link Kind', gffLabel: 'LinkedToFlags', type: 'number' },
    { propertyName: 'transitionDestin', label: 'Transition Name', gffLabel: 'TransitionDestin', type: 'CExoLocString' },
  ],
};

/** The fields of `className` that may override its blueprint: `shown` (from the inspector) and the kind's own. */
export function overridableFields(className: string, shown: OverridableField[]): OverridableField[] {
  const out: OverridableField[] = [];
  const seen = new Set<string>();
  for (const field of [...shown, ...(EXTRA_FIELDS[className] ?? [])]) {
    if (NEVER.has(field.gffLabel) || seen.has(field.gffLabel)) continue;
    seen.add(field.gffLabel);
    out.push(field);
  }
  return out;
}

function locKey(value: KotOR.CExoLocString | undefined): string {
  if (!value) return '-1|';
  const strings = (value.getStrings?.() ?? []).map((s) => `${s.GetStringID()}:${s.getString()}`);
  return `${value.getRESREF?.() ?? -1}|${strings.join('|')}`;
}

function locText(value: KotOR.CExoLocString | undefined): string {
  if (!value) return '';
  try {
    const text = String(value.getValue?.() ?? '');
    if (text) return text;
  } catch {
    // An unresolved string reference: show the reference instead.
  }
  const ref = value.getRESREF?.() ?? -1;
  return ref > -1 ? `#${ref}` : '';
}

/** A copy of a localized string, so the object and the blueprint never share one. */
export function copyLocString(value: KotOR.CExoLocString): KotOR.CExoLocString {
  const copy = new KotOR.CExoLocString(value.getRESREF?.() ?? -1);
  for (const s of value.getStrings?.() ?? []) copy.addSubString(new KotOR.CExoLocSubString(s.GetStringID(), s.getString()));
  return copy;
}

function readBlueprint(root: KotOR.GFFStruct, field: OverridableField): { value: unknown; key: string; text: string } | undefined {
  if (!root.hasField(field.gffLabel)) return undefined;
  const gff = root.getFieldByLabel(field.gffLabel);
  switch (field.type) {
    case 'CExoLocString': {
      const value = gff.getCExoLocString();
      return { value, key: locKey(value), text: locText(value) };
    }
    case 'boolean': {
      const value = !!gff.getValue();
      return { value, key: String(value), text: value ? 'Yes' : 'No' };
    }
    case 'number': {
      const value = Number(gff.getValue()) || 0;
      return { value, key: String(value), text: String(value) };
    }
    default: {
      const value = String(gff.getValue() ?? '');
      return { value, key: value.toLowerCase(), text: value };
    }
  }
}

function readInstance(object: any, field: OverridableField): { key: string; text: string } {
  const value = object?.[field.propertyName];
  switch (field.type) {
    case 'CExoLocString': return { key: locKey(value), text: locText(value) };
    case 'boolean': return { key: String(!!value), text: value ? 'Yes' : 'No' };
    case 'number': { const n = Number(value) || 0; return { key: String(n), text: String(n) }; }
    default: { const s = String(value ?? ''); return { key: s.toLowerCase(), text: s }; }
  }
}

/** The fields where `object` holds a value of its own that differs from its blueprint's (`root`). */
export function instanceOverrides(object: object, root: KotOR.GFFStruct | undefined, fields: OverridableField[]): InstanceOverride[] {
  if (!root) return [];
  const out: InstanceOverride[] = [];
  for (const field of fields) {
    if (!(field.propertyName in object)) continue;
    const blueprint = readBlueprint(root, field);
    if (!blueprint) continue;
    const instance = readInstance(object, field);
    if (instance.key === blueprint.key) continue;
    out.push({ field, instanceText: instance.text, blueprintText: blueprint.text, blueprintValue: blueprint.value });
  }
  return out;
}

/** The blueprint's value, ready to put on the object (a localized string is copied). */
export function revertValue(override: InstanceOverride): unknown {
  const value = override.blueprintValue;
  return value instanceof KotOR.CExoLocString ? copyLocString(value) : value;
}
