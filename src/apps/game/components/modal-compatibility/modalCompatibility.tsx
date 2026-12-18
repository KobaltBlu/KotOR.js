import React, { useState } from "react";
import { KotORModal } from "@apps/game/components/modal/modal";
import { useApp } from "@apps/game/context/AppContext";
import {
  COMPAT_CHECKS, CompatReport, CompatResult, verdictText,
  describeBrowser, describeGpu, formatCompatReport,
} from "@apps/common/compat/browserCompatibility";
import {
  GPU_DRAWBACKS, GPU_GUIDE_URL, GPU_STILL_INTEGRATED, GuideStep, gpuGuideFor,
} from "@apps/common/compat/gpuGuides";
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

const CopyText = ({ value }: { value: string }) => {
  const [copied, setCopied] = useState(false);
  const onCopy = async () => {
    try{
      await navigator.clipboard.writeText(value);
      setCopied(true);
    }catch{ /* the text is still there to select */ }
  };
  return (
    <span className="compat-copy">
      <code>{value}</code>
      <button type="button" className="compat-link" onClick={onCopy}>{copied ? 'Copied' : 'Copy'}</button>
    </span>
  );
};

const StepText = ({ step }: { step: GuideStep }) => (
  <>
    {step.text}
    {step.copy && <> <CopyText value={step.copy} /></>}
  </>
);

/** Why integrated graphics matters, and how to switch this browser or app to the graphics card. */
const GpuAdvice = ({ report }: { report: CompatReport }) => {
  const guide = gpuGuideFor({ browser: report.browser.name, os: report.browser.os, desktopShell: report.desktopShell });
  return (
    <div className="compat-gpu">
      <h4 className="compat-group">What this means</h4>
      <ul className="compat-gpu__drawbacks">{GPU_DRAWBACKS.map((t) => <li key={t}>{t}</li>)}</ul>
      <p className="compat-gpu__only">
        Only have one graphics chip? Then this is the best your computer can do. Press <strong>Continue</strong> and
        KotOR.js won’t warn about this GPU again.
      </p>

      <details className="compat-gpu__guide" open>
        <summary>How to switch to your graphics card: {guide.title}</summary>
        <ol>{guide.steps.map((step, i) => <li key={i}><StepText step={step} /></li>)}</ol>
        {guide.verify && <p className="compat-gpu__verify"><strong>Check it worked:</strong> <StepText step={guide.verify} /></p>}
        <p className="compat-gpu__restart">
          The browser only changes GPU after it restarts: fully quit it, reopen KotOR.js, and this warning
          won’t come back if it worked.
        </p>
        <details className="compat-gpu__more">
          <summary>Still on integrated graphics?</summary>
          <ul>{GPU_STILL_INTEGRATED.map((t) => <li key={t}>{t}</li>)}</ul>
        </details>
        <p className="compat-report__hint">
          Full guide for every browser: <a href={GPU_GUIDE_URL} target="_blank" rel="noopener noreferrer">swkotor.net/browser-support</a>
        </p>
      </details>
    </div>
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
  // Integrated graphics alone opens the modal with a ready verdict: say why instead of "Ready to play".
  const gpuOnly = report.verdict === 'ready' && report.integratedGpu;
  const verdict = gpuOnly
    ? { title: 'Running on integrated graphics', text: 'KotOR.js will run, but it isn’t using a dedicated graphics card. If your computer has one, switching to it makes the game much smoother.' }
    : verdictText(report.verdict, report.desktopApp);
  const verdictClass = gpuOnly ? 'integrated' : report.verdict;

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
      okText={gpuOnly ? "CONTINUE" : "CONTINUE ANYWAY"}
    >
      <div className={`compat-verdict compat-verdict--${verdictClass}`}>
        <h3>{verdict.title}</h3>
        <p>{verdict.text}</p>
        <dl className="compat-facts">
          <div><dt>{report.desktopApp ? 'App' : 'Browser'}</dt><dd>{describeBrowser(report.browser)}</dd></div>
          <div><dt>Graphics</dt><dd>{describeGpu(report.gpu)}</dd></div>
        </dl>
      </div>

      {report.integratedGpu && !unsupported && <GpuAdvice report={report} />}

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
