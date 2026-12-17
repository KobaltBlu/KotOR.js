import React, { useState } from "react";
import type { GameDirectoryAccess } from "@core/filesystem/handles/GameHandles";

export interface GrantAccessInfoProps {
  /** The access modes this browser can offer. Empty: no folder picker at all. */
  accessModes?: GameDirectoryAccess[];
  access?: GameDirectoryAccess;
  onAccessChange?: (access: GameDirectoryAccess) => void;
  /** Set when a read-only folder from an earlier session has to be picked again. */
  reselectName?: string;
}

/** A folder with a pencil (full access) or a padlock (read-only). */
const FolderIcon = ({ kind }: { kind: GameDirectoryAccess }) => (
  <svg className="grant-access-mode__icon" viewBox="0 0 32 32" width="32" height="32" aria-hidden="true">
    <path
      d="M3 8.5A2.5 2.5 0 0 1 5.5 6h6.2l2.6 2.8h12.2A2.5 2.5 0 0 1 29 11.3v12.2a2.5 2.5 0 0 1-2.5 2.5h-21A2.5 2.5 0 0 1 3 23.5z"
      fill="currentColor" opacity="0.18" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"
    />
    {kind === 'readwrite' ? (
      <path d="M13 22.5l1-3.6 6.4-6.4a1.5 1.5 0 0 1 2.1 2.1L16.1 21z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    ) : (
      <>
        <rect x="12" y="17" width="8" height="6" rx="1.2" fill="currentColor" />
        <path d="M13.8 17v-2a2.2 2.2 0 0 1 4.4 0v2" fill="none" stroke="currentColor" strokeWidth="1.5" />
      </>
    )}
  </svg>
);

export const GrantAccessInfo = ({ accessModes = ['readwrite'], access = 'readwrite', onAccessChange, reselectName }: GrantAccessInfoProps) => {
  const canChoose = accessModes.length > 1 && !!onAccessChange;
  const onlyReadOnly = accessModes.length === 1 && accessModes[0] === 'readonly';
  const [showMore, setShowMore] = useState(false);

  if(!accessModes.length){
    return (
      <div className="grant-access-info">
        <p>This browser can’t open a folder from your computer, so it can’t read your game files.</p>
        <p>Use a current version of Firefox, Chrome or Edge on a Windows, macOS or Linux computer.</p>
      </div>
    );
  }

  return (
    <div className="grant-access-info">
      {reselectName ? (
        <p>
          Choose your game folder again (<strong>{reselectName}</strong>). This browser can’t remember a folder
          between sessions, but your saves are still here.
        </p>
      ) : (
        <p>Choose the folder where you installed a legal copy of the game (Steam, GOG, or disc PC version).</p>
      )}

      {canChoose && (
        <div className="grant-access-modes" role="radiogroup" aria-label="Folder access">
          <label className={`grant-access-mode ${access === 'readwrite' ? 'selected' : ''}`}>
            <input type="radio" name="grant-access-mode" checked={access === 'readwrite'} onChange={() => onAccessChange!('readwrite')} />
            <FolderIcon kind="readwrite" />
            <span className="grant-access-mode__text">
              <span className="grant-access-mode__title">
                <strong>Full access</strong>
                <span className="grant-access-badge">Recommended</span>
              </span>
              Works like the original game. Saves go in your game folder.
            </span>
          </label>
          <label className={`grant-access-mode ${access === 'readonly' ? 'selected' : ''}`}>
            <input type="radio" name="grant-access-mode" checked={access === 'readonly'} onChange={() => onAccessChange!('readonly')} />
            <FolderIcon kind="readonly" />
            <span className="grant-access-mode__text">
              <span className="grant-access-mode__title"><strong>Read-only</strong></span>
              Never changes your install. Saves stay in this browser.
            </span>
          </label>
        </div>
      )}

      {access === 'readonly' ? (
        <>
          <p>
            Your game files stay on this computer; the game only reads them. Saves you make here are kept in this
            browser, so clearing its site data for this page deletes them.
            {" "}
            <button type="button" className="grant-access-more" aria-expanded={showMore} onClick={() => setShowMore(!showMore)}>
              {showMore ? 'Show less' : 'Read more'}
            </button>
          </p>
          {showMore && (
            <p>
              {onlyReadOnly && (
                <>
                  The folder dialog may label its button “Upload”. That’s the browser’s own wording, and pages can’t
                  change it. Pressing it gives this page read access to the folder; nothing is sent to a server,
                  because the whole game runs in your browser.{" "}
                </>
              )}
              Read-only mode never changes your install, so saves and screenshots go into this site’s browser
              storage instead of the game folder. Saves made by the original game in that folder still show up and
              can be loaded.
            </p>
          )}
        </>
      ) : (
        <p>
          The browser asks for permission to the folder you choose. The game reads its resources there and writes
          saves and screenshots back into it. Nothing is uploaded.
        </p>
      )}
    </div>
  );
};

export default GrantAccessInfo;
