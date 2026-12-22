import React, { useEffect, useState } from "react";
import { GameEngineType } from "@core/enums/engine/GameEngineType";

export interface GameFolderHelpProps {
  gameKey?: GameEngineType;
  /** Opens the section, e.g. after the player picked the wrong folder. */
  defaultExpanded?: boolean;
}

/** "Where is my game folder?": the expected layout and how to find it in Steam or GOG Galaxy. */
export const GameFolderHelp = ({ gameKey, defaultExpanded = false }: GameFolderHelpProps) => {
  const [expanded, setExpanded] = useState(defaultExpanded);
  useEffect(() => {
    if(defaultExpanded) setExpanded(true);
  }, [defaultExpanded]);

  const tsl = gameKey === GameEngineType.TSL;
  const steamFolder = tsl ? 'Knights of the Old Republic II' : 'swkotor';

  return (
    <div className="need-kotor-collapsible game-folder-help">
      <button
        type="button"
        className="need-kotor-collapsible__toggle"
        aria-expanded={expanded}
        onClick={() => setExpanded((value) => !value)}
      >
        <span className="need-kotor-collapsible__toggle-label">Where is my game folder?</span>
        <span className="need-kotor-collapsible__toggle-icon" aria-hidden="true">{expanded ? "−" : "+"}</span>
      </button>
      {expanded && (
        <div className="need-kotor-collapsible__content">
          <p>Choose the main install folder, the one with <strong>chitin.key</strong> in it, not a folder inside it:</p>
          <pre className="game-folder-help__tree">
            {`${steamFolder}/\n  data/\n  modules/\n  override/      (if you use mods)\n  `}
            <mark className="game-folder-help__key">chitin.key</mark>
            {`     ← choose the folder that has this\n  dialog.tlk`}
          </pre>
          <p>
            <strong>Steam:</strong> in your Library, right-click the game, choose <em>Properties</em>, then
            <em> Installed Files</em>, then <em>Browse</em>. The folder that opens is the one to choose
            (usually <code>steamapps/common/{steamFolder}</code>).
          </p>
          <p>
            <strong>GOG Galaxy:</strong> open the game, click the settings icon next to <em>Play</em>, then
            <em> Manage installation</em>, then <em>Show folder</em>.
          </p>
          <p>
            <strong>Disc:</strong> the folder you installed to, often <code>{tsl ? 'C:\\Program Files (x86)\\LucasArts\\SWKotOR2' : 'C:\\Program Files (x86)\\LucasArts\\SWKotOR'}</code>.
          </p>
        </div>
      )}
    </div>
  );
};

export default GameFolderHelp;
