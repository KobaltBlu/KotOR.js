/**
 * The form of a GFF editor: a tab for each section, a row for each field.
 *
 * @file GffFormEditor.tsx
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import React, { useEffect, useReducer } from "react";
import * as KotOR from "@apps/forge/KotOR";
import { CExoLocStringEditor } from "@apps/forge/components/cexolocstring-editor/CExoLocStringEditor";
import { ForgeCheckbox } from "@apps/forge/components/forge-checkbox/ForgeCheckbox";
import { FormField } from "@apps/forge/components/form-field/FormField";
import { ResRefInput } from "@apps/forge/components/resref-input/ResRefInput";
import { ScriptResRefInput } from "@apps/forge/components/script-resref-input/ScriptResRefInput";
import { SubTabHost } from "@apps/forge/components/sub-tab-host";
import { ForgeButton, ForgeColorField, ForgeInput, ForgeNumberField, ForgeSelect, ForgeTextArea, ForgeTwoDAIndexField } from "@apps/forge/components/ui";
import { dwordToRgb01, rgb01ToDword } from "@apps/forge/helpers/forgeColor";
import { GffFormField, listStructs, readGffField } from "@apps/forge/helpers/gffForm";
import { useForgeHasGameData } from "@apps/forge/helpers/useForgeHasGameData";
import type { GffFormTabState } from "@apps/forge/states/tabs/GffFormTabState";
import "@/apps/forge/components/gff-form/GffFormEditor.scss";

function FieldControl(props: { tab: GffFormTabState; root: KotOR.GFFStruct; field: GffFormField; keyPrefix?: string; name?: string }) {
  const { tab, root, field } = props;
  const value = readGffField(root, field);
  const change = (next: string | number | boolean | KotOR.CExoLocString) =>
    tab.change(root, field, next, `${props.keyPrefix ?? ""}${field.path}${field.bit ?? ""}`);
  const text = String(value ?? "");
  const number = Number(value) || 0;
  switch (field.kind) {
    case "loc":
      return <CExoLocStringEditor value={value instanceof KotOR.CExoLocString ? value : new KotOR.CExoLocString()} onChange={change} />;
    case "comment":
      return <ForgeTextArea rows={4} value={text} onChange={(e) => change(e.target.value)} />;
    case "script":
      return <ScriptResRefInput value={text} onChange={(e) => change(e.target.value)} />;
    case "texture":
      return <ResRefInput kind="texture" value={text} placeholder="Texture ResRef" onChange={(e) => change(e.target.value)} />;
    case "check":
      return props.name
        ? <input type="checkbox" aria-label={props.name} checked={!!value} onChange={(e) => change(e.target.checked)} />
        : <ForgeCheckbox label="On" value={!!value} onChange={change} />;
    case "color":
      return <ForgeColorField label={field.label} value={dwordToRgb01(number)} onChange={(rgb) => change(rgb01ToDword(rgb))} />;
    case "choice":
      return (
        <ForgeSelect value={number} onChange={(e) => change(Number(e.target.value))}>
          {field.choices?.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          {field.choices?.some(([id]) => id === number) ? null : <option value={number}>{number}</option>}
        </ForgeSelect>
      );
    case "table":
      return <ForgeTwoDAIndexField table={field.table as string} value={number} emptyLabel={`${field.table}.2da is not loaded`} onChange={change} />;
    case "number":
      return <ForgeNumberField className="forge-input" step={String(field.step ?? 1)} value={number} title={props.name} onCommit={change} />;
    default:
      return <ForgeInput type="text" aria-label={props.name} maxLength={field.maxLength} value={text} onChange={(e) => change(e.target.value)} />;
  }
}

export function GffFormEditor(props: { tab: GffFormTabState }) {
  const { tab } = props;
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useForgeHasGameData();

  useEffect(() => {
    tab.addEventListener("onFormChanged", redraw);
    tab.addEventListener("onEditorFileLoad", redraw);
    redraw();
    return () => {
      tab.removeEventListener("onFormChanged", redraw);
      tab.removeEventListener("onEditorFileLoad", redraw);
    };
  }, [tab]);

  const root = tab.gff.RootNode;
  const tsl = KotOR.ApplicationProfile.GameKey === KotOR.GameEngineType.TSL;
  const shown = (field: GffFormField) => tsl || !field.tslOnly || readGffField(root, field) !== undefined;

  return (
    <SubTabHost
      defaultTab={tab.sections[0].id}
      tabs={[
        ...tab.sections.map((section) => {
          const rows = section.list ? listStructs(root, section.list.path) : [];
          return {
            id: section.id,
            label: section.label,
            headerIcon: section.icon,
            headerTitle: section.label,
            content: (
              <>
                {section.fields.length ? (
                  <table className="gff-form"><tbody>
                    {section.fields.filter(shown).map((field) => (
                      <FormField key={`${field.path}${field.bit ?? ""}`} label={field.label} info={field.info}>
                        <FieldControl tab={tab} root={root} field={field} />
                      </FormField>
                    ))}
                  </tbody></table>
                ) : null}
                {section.list && !rows.length ? <p className="gff-form__empty">{section.list.empty}</p> : null}
                {section.list && rows.length ? (
                  <table className="gff-form gff-form--list">
                    <thead><tr>{section.list.columns.map((column) => <th key={column.path} scope="col" title={column.info}>{column.label}</th>)}</tr></thead>
                    <tbody>
                      {rows.map((row, i) => (
                        <tr key={i}>
                          {section.list?.columns.map((column) => (
                            <td key={column.path}>
                              <FieldControl tab={tab} root={row} field={column} keyPrefix={`${section.list?.path}[${i}].`} name={`${column.label}, row ${i + 1}`} />
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
              </>
            ),
          };
        }),
        {
          id: "raw",
          label: "All fields",
          headerIcon: "fa-list-tree",
          headerTitle: "All fields",
          content: (
            <div className="gff-form__empty">
              <p>Every field in the file, the ones not listed here included, can be edited in the GFF editor.</p>
              <ForgeButton onClick={() => tab.openAsRawGff()}>Open in GFF Editor</ForgeButton>
            </div>
          ),
        },
      ]}
    />
  );
}
