import React from "react";

export interface ReconnectGameFolderInfoProps {
  folderName: string;
  readOnly: boolean;
  onChooseDifferent: () => void;
}

/** Shown when a remembered game folder only needs the browser's permission again. */
export const ReconnectGameFolderInfo = ({ folderName, readOnly, onChooseDifferent }: ReconnectGameFolderInfoProps) => (
  <div className="grant-access-info">
    <p>
      Your browser needs your permission again to {readOnly ? 'read' : 'use'} your game folder
      {folderName ? <> (<strong>{folderName}</strong>)</> : null}. You don’t need to find it again: press
      RECONNECT and allow access when the browser asks.
    </p>
    <p>
      <button type="button" className="grant-access-more" onClick={onChooseDifferent}>
        Choose a different folder
      </button>
    </p>
  </div>
);

export default ReconnectGameFolderInfo;
