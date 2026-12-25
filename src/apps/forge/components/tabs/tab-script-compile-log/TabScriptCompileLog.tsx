import React, { useEffect, useState } from "react";
import { TabScriptCompileLogState, TabTextEditorState } from "@apps/forge/states/tabs";
import { describeNssProblem } from "@apps/forge/helpers/nssSource";
import "@/apps/forge/components/tabs/tab-script-error-log/TabScriptErrorLog.scss";

export const TabScriptCompileLog = function(props: { tab: TabScriptCompileLogState; parentTab: TabTextEditorState }){
  const { tab, parentTab } = props;
  const [entries, setEntries] = useState(tab.entries);

  useEffect(() => {
    const onLogChanged = () => setEntries(tab.entries);
    onLogChanged();
    tab.addEventListener('onLogChanged', onLogChanged);
    return () => { tab.removeEventListener('onLogChanged', onLogChanged); };
  }, [tab]);

  if(!entries.length){
    return (
      <div className="tab-pane-content scroll-y error-list">
        <div className="error-list__empty">Nothing compiled yet.</div>
      </div>
    );
  }

  return (
    <div className="tab-pane-content scroll-y error-list">
      <div className="error-list__items">
        {entries.map((entry) => (
          <React.Fragment key={entry.id}>
            <div className={`error-list__row error-list__row--static error-list__row--${entry.ok ? 'info' : 'error'}`}>
              <span className="error-list__icon" aria-hidden="true">
                <i className={`fa-solid ${entry.ok ? 'fa-circle-check' : 'fa-circle-xmark'}`}></i>
              </span>
              <span className="error-list__body">
                <span className="error-list__message">{entry.message}</span>
                <span className="error-list__meta">
                  <span className="error-list__meta-item">{entry.time.toLocaleTimeString()}</span>
                </span>
              </span>
            </div>
            {entry.problems.filter((problem) => problem.line).map((problem, index) => (
              <button
                type="button"
                key={index}
                className="error-list__row error-list__row--nested"
                onClick={() => parentTab.revealProblem(problem)}
                title={problem.include ? `Open ${problem.include}.nss` : `Go to line ${problem.line}`}
              >
                <span className="error-list__body">
                  <span className="error-list__message">{describeNssProblem(problem)}</span>
                </span>
              </button>
            ))}
            {entry.problems.filter((problem) => !problem.line).map((problem, index) => (
              <div key={`whole-${index}`} className="error-list__row error-list__row--static error-list__row--nested">
                <span className="error-list__body">
                  <span className="error-list__message">{problem.message}</span>
                </span>
              </div>
            ))}
          </React.Fragment>
        ))}
      </div>
    </div>
  );

}
