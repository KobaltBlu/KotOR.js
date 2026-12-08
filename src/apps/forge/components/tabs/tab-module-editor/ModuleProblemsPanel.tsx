import React, { useEffect, useState } from "react";
import type { TabModuleEditorState } from "@apps/forge/states/tabs/TabModuleEditorState";
import type { ValidationIssue, ValidationReport, ValidationSeverity } from "@apps/forge/module-editor/validation/ModuleValidationTypes";

export interface ModuleProblemsPanelProps {
  tab: TabModuleEditorState;
  /** Hide the panel (it opens again on the next validation). */
  onClose?: () => void;
}

const SEVERITIES: { id: ValidationSeverity; label: string; icon: string }[] = [
  { id: "error", label: "Errors", icon: "fa-circle-xmark" },
  { id: "warning", label: "Warnings", icon: "fa-triangle-exclamation" },
  { id: "info", label: "Info", icon: "fa-circle-info" },
];

/**
 * The module's validation results, like the Problems / Error List windows of
 * other editors: click an issue to select and frame what it is about, use its
 * Fix button for a one-click fix (one undo step), and filter by severity.
 * Once run, it checks again after each edit, undo or redo.
 */
export const ModuleProblemsPanel: React.FC<ModuleProblemsPanelProps> = ({ tab, onClose }) => {
  const [report, setReport] = useState<ValidationReport | undefined>(tab.lastValidation);
  const [busy, setBusy] = useState(false);
  const [fixing, setFixing] = useState<string | undefined>();
  const [activeId, setActiveId] = useState<string | undefined>();
  const [shown, setShown] = useState<Record<ValidationSeverity, boolean>>({ error: true, warning: true, info: true });

  useEffect(() => {
    const onDone = (next: ValidationReport) => {
      setReport({ ...next });
      setBusy(false);
    };
    tab.addEventListener("onValidationCompleted", onDone);
    return () => {
      tab.removeEventListener("onValidationCompleted", onDone);
    };
  }, [tab]);

  const onRun = () => {
    setBusy(true);
    void tab.validateModule().finally(() => setBusy(false));
  };

  /** Select what an issue is about: its objects, or (from extension checks) every object with its tag. */
  const onFocusIssue = (issue: ValidationIssue) => {
    setActiveId(issue.id);
    if (tab.selectIssueObjects(issue)) return;
    if ((!issue.objectUuid && !issue.objectTag) || !tab.module?.area) {
      return;
    }
    const area = tab.module.area;
    const objects = [
      ...(area.creatures || []), ...(area.doors || []), ...(area.placeables || []),
      ...(area.triggers || []), ...(area.encounters || []), ...(area.waypoints || []),
      ...(area.sounds || []), ...(area.stores || []), ...(area.items || []),
    ];
    const tag = issue.objectTag?.toLowerCase();
    const byUuid = issue.objectUuid
      ? objects.find((object: any) => String(object.uuid || object.tag || object.templateResRef) === issue.objectUuid)
      : undefined;
    const matches = byUuid
      ? [byUuid]
      : objects.filter((object: any) => !!tag && String(object.tag || "").toLowerCase() === tag);
    matches.forEach((object, index) => tab.selectGameObject(object, index > 0));
    if (matches.length) tab.focusSelection();
  };

  const onFix = (issue: ValidationIssue) => {
    setFixing(issue.id);
    void tab.applyValidationFix(issue).finally(() => setFixing(undefined));
  };

  const counts: Record<ValidationSeverity, number> = {
    error: report?.errorCount ?? 0,
    warning: report?.warningCount ?? 0,
    info: report?.infoCount ?? 0,
  };
  const visible = report?.issues.filter((issue) => shown[issue.severity]) ?? [];

  return (
    <div className="module-problems-panel" role="region" aria-label="Module problems">
      <div className="module-problems-panel__header">
        <strong>Problems</strong>
        <span className="module-problems-panel__filters">
          {report ? SEVERITIES.map((severity) => (
            <button
              key={severity.id}
              type="button"
              className={`module-problems-panel__filter module-problems-panel__filter--${severity.id} ${shown[severity.id] ? "is-on" : ""}`.trim()}
              aria-pressed={shown[severity.id]}
              title={`${shown[severity.id] ? "Hide" : "Show"} ${severity.label.toLowerCase()}`}
              onClick={() => setShown((prev) => ({ ...prev, [severity.id]: !prev[severity.id] }))}
            >
              <i className={`fa-solid ${severity.icon}`} aria-hidden /> {counts[severity.id]}
            </button>
          )) : <span className="module-problems-panel__counts">Not validated yet</span>}
        </span>
        <button type="button" className="forge-btn forge-btn--sm forge-btn--primary" disabled={busy} onClick={onRun}>
          {busy ? "Validating…" : "Validate"}
        </button>
        {onClose ? (
          <button
            type="button"
            className="module-problems-panel__close"
            onClick={onClose}
            title="Close Problems (opens again on the next validation)"
            aria-label="Close Problems"
          >
            ×
          </button>
        ) : null}
      </div>
      {!report || visible.length === 0 ? (
        <div className="module-problems-panel__empty">
          {!report
            ? "Run validation to check ResRefs, tags, scripts, and geometry."
            : report.issues.length ? "No issues of the shown kinds." : "No issues found."}
        </div>
      ) : (
        <ul className="module-problems-panel__list">
          {visible.map((issue) => {
            const objectCount = issue.objects?.length ?? 0;
            const meta = issue.resource || (objectCount > 1 ? `${objectCount} objects` : issue.objectTag);
            return (
              <li
                key={issue.id}
                className={`module-problems-panel__row ${issue.id === activeId ? "is-active" : ""}`.trim()}
              >
                <button
                  type="button"
                  className={`module-problems-panel__issue module-problems-panel__issue--${issue.severity}`}
                  onClick={() => onFocusIssue(issue)}
                  title={[issue.message, issue.fixHint].filter(Boolean).join("\n")}
                >
                  <span className="module-problems-panel__severity">
                    <i className={`fa-solid ${SEVERITIES.find((s) => s.id === issue.severity)?.icon}`} aria-hidden /> {issue.severity}
                  </span>
                  <span className="module-problems-panel__message">{issue.message}</span>
                  {meta ? <span className="module-problems-panel__meta">{meta}</span> : null}
                </button>
                {issue.fix ? (
                  <button
                    type="button"
                    className="forge-btn forge-btn--sm module-problems-panel__fix"
                    disabled={!!fixing}
                    title={issue.fixHint || issue.fix.label}
                    onClick={() => onFix(issue)}
                  >
                    <i className="fa-solid fa-wand-magic-sparkles" aria-hidden /> {fixing === issue.id ? "Fixing…" : issue.fix.label}
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
