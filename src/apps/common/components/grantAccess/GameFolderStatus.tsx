import React from "react";
import { describeGameFolderProblem, GameFolderProblem } from "@core/filesystem/gameFolderCheck";

export type FolderStatus =
  | { checking: true; problem?: undefined }
  | { checking?: undefined; problem: GameFolderProblem };

/** The line under the grant modal's text: checking the picked folder, or what was wrong with it. */
export const GameFolderStatus = ({ status }: { status?: FolderStatus }) => {
  if(!status) return null;
  if(status.checking){
    return (
      <p className="game-folder-status checking" role="status" aria-live="polite">
        Checking your game folder…
      </p>
    );
  }
  return (
    <p className="game-folder-status problem" role="alert">
      {describeGameFolderProblem(status.problem)}
    </p>
  );
};

export default GameFolderStatus;
