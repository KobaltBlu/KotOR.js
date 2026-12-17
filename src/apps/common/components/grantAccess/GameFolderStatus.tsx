import React from "react";
import { describeGameFolderProblem, GameFolderProblem } from "@core/filesystem/gameFolderCheck";

export type FolderStatus =
  | { checking: true; problem?: undefined }
  | { checking?: undefined; problem: GameFolderProblem };

export interface GameFolderStatusProps {
  status?: FolderStatus;
  /** A button under the message, e.g. "Open KotOR II with this folder". */
  action?: { label: string; onClick: () => void };
}

/** The line under the grant modal's text: checking the picked folder, or what was wrong with it. */
export const GameFolderStatus = ({ status, action }: GameFolderStatusProps) => {
  if(!status) return null;
  if(status.checking){
    return (
      <p className="game-folder-status checking" role="status" aria-live="polite">
        Checking your game folder…
      </p>
    );
  }
  return (
    <div className="game-folder-status problem" role="alert">
      <p>{describeGameFolderProblem(status.problem)}</p>
      {action && (
        <button type="button" className="game-folder-status__action" onClick={action.onClick}>
          {action.label}
        </button>
      )}
    </div>
  );
};

export default GameFolderStatus;
