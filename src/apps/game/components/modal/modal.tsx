import React, { useEffect, useState } from "react";
import "@/apps/game/components/modal/modal.scss";
import { useApp } from "@apps/game/context/AppContext";
import type { StartupStep } from "@apps/game/states/AppState";

const STEP_LABELS: Record<StartupStep, string> = {
  notice: 'Notice',
  compatibility: 'Compatibility',
  folder: 'Game folder',
  begin: 'Begin',
};

export interface KotORModalProps {
  children: React.ReactNode;
  show: boolean;
  title: string;
  className?: string;
  enableCancel?: boolean;
  enableOk?: boolean;
  cancelText?: string;
  okText?: string;
  /** Shows a spinner in the OK button while work it started is running. */
  okBusy?: boolean;
  /** A startup modal: the header names the game and shows this visit's setup steps. */
  step?: StartupStep;
  onCancel?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onOk?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  gameKey?: string;
}

/** "Notice ✓ › Game folder › Begin" in a startup modal's header. */
const StartupSteps = ({ steps, index }: { steps: StartupStep[]; index: number }) => {
  if(steps.length < 2) return null;
  return (
    <ol className="modal-steps" aria-label={`Step ${index + 1} of ${steps.length}`}>
      {steps.map((step, i) => (
        <li
          key={step}
          className={`modal-steps__step ${i < index ? 'done' : ''} ${i === index ? 'current' : ''}`}
          aria-current={i === index ? 'step' : undefined}
        >
          <span className="modal-steps__marker" aria-hidden="true">{i < index ? '✓' : i + 1}</span>
          <span className="modal-steps__label">{STEP_LABELS[step]}</span>
        </li>
      ))}
    </ol>
  );
};

export const KotORModal = ({
  children,
  show,
  title,
  className = "",
  enableCancel = true,
  enableOk = true,
  cancelText = "CANCEL",
  okText = "OK",
  okBusy = false,
  step,
  onCancel,
  onOk
}: KotORModalProps) => {
  const appContext = useApp();
  const [appState] = appContext.appState;
  const [gameKey] = appContext.gameKey;
  const [isVisible, setIsVisible] = useState(show);

  useEffect(() => {
    setIsVisible(!!show);
  }, [show, title]);

  const handleCancel = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    // setIsVisible(false);
    if(typeof onCancel === "function") {
      onCancel(e);
    }
  };

  const handleOk = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    // setIsVisible(false);
    if(typeof onOk === "function") {
      onOk(e);
    }
  };

  const gameName = step ? String(appState.appProfile?.full_name || appState.appProfile?.name || '') : '';
  const position = step ? appState.startupStepPosition(step) : undefined;

  return (
    isVisible && <div className={`kotor-modal-backdrop ${gameKey} ${className} ${isVisible ? "visible" : ""}`}>
      <div className="kotor-modal" role="dialog" aria-modal="true" aria-label={title}>
        <header className="modal-header">
          <div className="modal-header__titles">
            {gameName && <p className="modal-game">{gameName}</p>}
            <h2 className="modal-heading">{title}</h2>
          </div>
          {position && <StartupSteps steps={position.steps} index={position.index} />}
        </header>
        <div className="modal-content">{children}</div>
        <div className="modal-actions">
          {enableCancel && <button className="modal-button" onClick={handleCancel}>{cancelText}</button>}
          {enableOk && (
            <button className={`modal-button ${okBusy ? 'busy' : ''}`} onClick={handleOk} aria-busy={okBusy || undefined}>
              {okBusy && <span className="modal-spinner" aria-hidden="true" />}
              {okText}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
