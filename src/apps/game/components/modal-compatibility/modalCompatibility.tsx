import React, { useState } from "react";
import { KotORModal } from "@apps/game/components/modal/modal";
import { useApp } from "@apps/game/context/AppContext";
import {
  COMPAT_CHECKS, CompatResult, verdictText,
  describeBrowser, describeGpu, formatCompatReport,
} from "@apps/common/compat/browserCompatibility";
import * as KotOR from "@apps/game/KotOR";
import "@/apps/game/components/modal-compatibility/modalCompatibility.scss";

const STATE_LABEL = { pass: 'Passed', warn: 'Warning', fail: 'Failed' };
const STATE_ICON = { pass: '✓', warn: '!', fail: '✕' };

const CheckRow = ({ result }: { result: CompatResult }) => {
  const def = COMPAT_CHECKS.find((c) => c.id === result.id)!;
  return (
    <li className={`compat-row compat-row--${result.state}`}>
      <span className="compat-row__icon" aria-label={STATE_LABEL[result.state]}>{STATE_ICON[result.state]}</span>
      <div className="compat-row__body">
        <p className="compat-row__label">{def.label}</p>
        <p className="compat-row__detail">{result.detail}</p>
        {result.state !== 'pass' && <p className="compat-row__why">{def.why}</p>}
        {result.fix && <p className="compat-row__fix">{result.fix}</p>}
      </div>
    </li>
  );
};

/**
 * Shown before the grant-access modal when the startup compatibility check
 * finds a required feature missing (or WebGPU running on a software adapter).
 */
export const ModalCompatibility = () => {
  const appContext = useApp();
  const [appState] = appContext.appState;
  const report = appState.compatReport;
  const [copied, setCopied] = useState(false);
  const [showDetails, setShowDetails] = useState(false);

  if(!report) return null;
  const unsupported = report.verdict === 'unsupported';
  const reportText = formatCompatReport(report);
  const verdict = verdictText(report.verdict, report.desktopApp);

  const required = report.results.filter((r) => COMPAT_CHECKS.find((c) => c.id === r.id)?.required);
  const optional = report.results.filter((r) => !COMPAT_CHECKS.find((c) => c.id === r.id)?.required);
  // Problems first, so the reason the modal opened is at the top.
  const order = { fail: 0, warn: 1, pass: 2 };
  const byState = (a: CompatResult, b: CompatResult) => order[a.state] - order[b.state];

  const onCopy = async () => {
    try{
      await navigator.clipboard.writeText(reportText);
      setCopied(true);
    }catch{
      setShowDetails(true);
    }
  };

  const onCancel = () => {
    KotOR.EventManager.FireEvent('compat.quit');
    appState.quit();
  };

  const onOk = () => {
    KotOR.EventManager.FireEvent('compat.continue');
    appState.acknowledgeCompat();
  };

  return (
    <KotORModal
      title="Compatibility"
      show={true}
      className="forge-style-modal compat-modal"
      step="compatibility"
      onCancel={onCancel}
      onOk={onOk}
      enableOk={!unsupported}
      cancelText="QUIT"
      okText="CONTINUE ANYWAY"
    >
      <div className={`compat-verdict compat-verdict--${report.verdict}`}>
        <h3>{verdict.title}</h3>
        <p>{verdict.text}</p>
        <dl className="compat-facts">
          <div><dt>{report.desktopApp ? 'App' : 'Browser'}</dt><dd>{describeBrowser(report.browser)}</dd></div>
          <div><dt>Graphics</dt><dd>{describeGpu(report.gpu)}</dd></div>
        </dl>
      </div>

      <h4 className="compat-group">Required</h4>
      <ul className="compat-list">{[...required].sort(byState).map((r) => <CheckRow key={r.id} result={r} />)}</ul>
      <h4 className="compat-group">Nice to have</h4>
      <ul className="compat-list">{[...optional].sort(byState).map((r) => <CheckRow key={r.id} result={r} />)}</ul>

      <div className="compat-report">
        <div className="compat-report__actions">
          <button type="button" className="compat-link" onClick={onCopy}>{copied ? 'Report copied' : 'Copy report'}</button>
          <button type="button" className="compat-link" onClick={() => setShowDetails(!showDetails)}>
            {showDetails ? 'Hide system details' : 'Show system details'}
          </button>
        </div>
        <p className="compat-report__hint">
          Still stuck? Copy the report and paste it into a{" "}
          <a href="https://github.com/KobaltBlu/KotOR.js/issues" target="_blank" rel="noopener noreferrer">GitHub issue</a>.
          {!report.desktopApp && (
            <> See <a href="https://swkotor.net/browser-support" target="_blank" rel="noopener noreferrer">browser support</a> for which browsers work.</>
          )}
        </p>
        {showDetails && <pre className="compat-report__text">{reportText}</pre>}
      </div>
    </KotORModal>
  );
};
