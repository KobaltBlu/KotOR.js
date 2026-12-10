/**
 * Module / project validation types.
 *
 * @file ModuleValidationTypes.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import type { ForgeGameObject } from "@apps/forge/module-editor/ForgeGameObject";

export type ValidationSeverity = "error" | "warning" | "info";

export type ValidationCategory =
  | "resref"
  | "tag"
  | "template"
  | "dlg"
  | "jrl"
  | "tlk"
  | "script"
  | "geometry"
  | "lyt"
  | "vis"
  | "pth"
  | "map"
  | "transition"
  | "wok"
  | "export"
  | "other";

export interface ValidationIssue {
  id: string;
  severity: ValidationSeverity;
  category: ValidationCategory;
  message: string;
  resource?: string;
  field?: string;
  objectUuid?: string;
  objectTag?: string;
  fixHint?: string;
  /** The objects the issue is about: clicking it selects them. */
  objects?: ForgeGameObject[];
  /** A one-click fix the module editor can apply (as an undoable step). */
  fix?: ValidationFix;
}

/**
 * Quick fixes: what to do, applied by the module editor.
 * - `rename-tags`: give each object in `renames` its new tag.
 * - `delete-objects`: remove the issue's objects.
 * - `create-layout`: build the area's LYT and VIS from its rooms.
 * - `compile-scripts`: compile the project's scripts.
 * - `copy-blueprint`: copy a blueprint from a module archive into the project, under the same name.
 */
export type ValidationFix =
  | { kind: "rename-tags"; label: string; renames: Map<ForgeGameObject, string> }
  | { kind: "delete-objects"; label: string }
  | { kind: "create-layout"; label: string }
  | { kind: "compile-scripts"; label: string }
  | { kind: "edit-path"; label: string }
  | { kind: "generate-path"; label: string }
  | { kind: "generate-map"; label: string }
  | { kind: "copy-blueprint"; label: string; resref: string; ext: string };

export interface ValidationReport {
  issues: ValidationIssue[];
  errorCount: number;
  warningCount: number;
  infoCount: number;
  ranAt: number;
  durationMs: number;
}

export function emptyValidationReport(durationMs = 0): ValidationReport {
  return {
    issues: [],
    errorCount: 0,
    warningCount: 0,
    infoCount: 0,
    ranAt: Date.now(),
    durationMs,
  };
}

export function summarizeIssues(issues: ValidationIssue[], durationMs: number): ValidationReport {
  let errorCount = 0;
  let warningCount = 0;
  let infoCount = 0;
  for (const issue of issues) {
    if (issue.severity === "error") errorCount += 1;
    else if (issue.severity === "warning") warningCount += 1;
    else infoCount += 1;
  }
  return {
    issues,
    errorCount,
    warningCount,
    infoCount,
    ranAt: Date.now(),
    durationMs,
  };
}
