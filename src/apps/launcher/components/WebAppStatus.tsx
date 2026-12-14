import React, { useEffect, useState } from "react";
import { InstallPrompt } from "@apps/launcher/installPrompt";
import { WebAppOffline } from "@core/utility/WebAppOffline";
import type { WebAppUpdateWaiting } from "@core/utility/WebAppOffline";

/** Top-bar button that installs KotOR.js as an app, shown only when the browser offers it. */
export const InstallAppButton = function InstallAppButton() {
  const [available, setAvailable] = useState(InstallPrompt.available);
  useEffect(() => InstallPrompt.subscribe(setAvailable), []);
  if (!available) return null;

  const onClick = (e: React.MouseEvent<HTMLLIElement>) => {
    e.preventDefault();
    InstallPrompt.show();
  };

  return (
    <li
      className="tab-btn install-app"
      role="button"
      aria-label="Install KotOR.js as an app"
      title="Install KotOR.js as an app"
      onClick={onClick}
    >
      <i className="fas fa-download"></i> <span>Install</span>
    </li>
  );
};

/** Notice shown while a new release waits for the game and Forge windows to close. */
export const UpdateNotice = function UpdateNotice() {
  const [update, setUpdate] = useState<WebAppUpdateWaiting | null>(WebAppOffline.updateWaiting);
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => WebAppOffline.onUpdateWaiting((next) => {
    setUpdate(next);
    setDismissed(false);
  }), []);
  if (!update || dismissed) return null;

  const pages = update.otherPages === 1 ? 'the other KotOR.js window' : `the other ${update.otherPages} KotOR.js windows`;
  return (
    <div className="update-notice" role="status">
      <i className="fas fa-arrow-circle-up" aria-hidden></i>
      <span>A KotOR.js update is ready. Close {pages} and it installs automatically.</span>
      <button type="button" aria-label="Dismiss" title="Dismiss" onClick={() => setDismissed(true)}>
        <i className="fas fa-times" aria-hidden></i>
      </button>
    </div>
  );
};
