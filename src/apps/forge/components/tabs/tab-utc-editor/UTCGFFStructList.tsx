/**
 * Compact GFF LIST editor: labeled number columns plus add/remove rows.
 *
 * @file UTCGFFStructList.tsx
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import React from "react";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { fitNumber } from "@apps/forge/helpers/gffForm";
import { ForgeButton, ForgeInput } from "@apps/forge/components/ui";
import "@/apps/forge/components/tabs/tab-utc-editor/UTCGFFStructList.scss";

export interface UTCGFFNumberColumn<K extends string = string> {
  key: K;
  label: string;
  min?: number;
  /** How the file stores it. */
  type: GFFDataType;
}

export interface UTCGFFStructListProps<T extends Record<string, number>> {
  columns: UTCGFFNumberColumn<Extract<keyof T, string>>[];
  rows: T[];
  createRow: () => T;
  onChange: (rows: T[]) => void;
  listLabel?: string;
  addLabel?: string;
}

export function UTCGFFStructList<T extends Record<string, number>>(props: UTCGFFStructListProps<T>) {
  const onFieldChange = (rowIndex: number, column: UTCGFFNumberColumn<Extract<keyof T, string>>, raw: string) => {
    const next = props.rows.map((row, index) => {
      if (index !== rowIndex) {
        return row;
      }
      return {
        ...row,
        [column.key]: fitNumber(column.type, parseInt(raw, 10) || 0),
      };
    });
    props.onChange(next);
  };

  const onRemove = (rowIndex: number) => {
    props.onChange(props.rows.filter((_, index) => index !== rowIndex));
  };

  const onAdd = () => {
    props.onChange(props.rows.concat(props.createRow()));
  };

  return (
    <div className="utc-gff-list">
      {props.listLabel ? <div className="utc-gff-list__caption">{props.listLabel}</div> : null}
      <table className="utc-gff-list__table">
        <thead>
          <tr>
            <th className="utc-gff-list__index">#</th>
            {props.columns.map((column) => (
              <th key={column.key}>{column.label}</th>
            ))}
            <th className="utc-gff-list__actions" />
          </tr>
        </thead>
        <tbody>
          {props.rows.length ? (
            props.rows.map((row, rowIndex) => (
              <tr key={rowIndex}>
                <td className="utc-gff-list__index">{rowIndex}</td>
                {props.columns.map((column) => (
                  <td key={column.key}>
                    <ForgeInput
                      type="number"
                      min={column.min ?? 0}
                      value={row[column.key] ?? 0}
                      aria-label={`${column.label} ${rowIndex}`}
                      onChange={(e) => onFieldChange(rowIndex, column, e.target.value)}
                    />
                  </td>
                ))}
                <td className="utc-gff-list__actions">
                  <ForgeButton size="sm" variant="ghost" onClick={() => onRemove(rowIndex)}>
                    Remove
                  </ForgeButton>
                </td>
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan={props.columns.length + 2} className="utc-gff-list__empty">
                No structs. Add a LIST entry to match the GFF field.
              </td>
            </tr>
          )}
        </tbody>
      </table>
      <ForgeButton size="sm" variant="secondary" onClick={onAdd}>
        {props.addLabel || "Add"}
      </ForgeButton>
    </div>
  );
}
