import React, { useEffect, useRef, useState } from "react";
import * as KotOR from "@apps/forge/KotOR";
import { TLKSearchModal } from "@apps/forge/components/tlk-search-modal";
import { forgeTlkLookup } from "@apps/forge/dlg/dlgLocString";
import {
  mainStringIndex,
  ownStrings,
  withMainText,
  withString,
  withStringAdded,
  withStringRemoved,
  withTalkString,
} from "@apps/forge/helpers/locStringEdits";
import {
  FORGE_LOC_GENDERS,
  FORGE_LOC_LANGUAGES,
  getLocalizationSettings,
  locStringId,
} from "@apps/forge/settings/forgeLocalizationSettings";
import { forgeBlueprintsSettings } from "@apps/forge/settings/forgeEditorsSettings";
import "@/apps/forge/components/cexolocstring-editor/CExoLocStringEditor.scss";

export interface CExoLocStringEditorProps {
  /** Names the text for screen readers, where no visible label is tied to it. */
  ariaLabel?: string;
  value: KotOR.CExoLocString;
  /** Called with each change as it is made, typing included. */
  onChange: (value: KotOR.CExoLocString) => void;
  label?: string;
  /** What the talk table says, where the caller already looked it up (e.g. the dialog text cache). */
  preview?: string;
}

const LANGUAGES = FORGE_LOC_LANGUAGES;
const GENDERS = FORGE_LOC_GENDERS;

export const CExoLocStringEditor: React.FC<CExoLocStringEditorProps> = ({
  ariaLabel,
  value,
  onChange,
  label,
  preview,
}) => {
  const [expanded, setExpanded] = useState(() => forgeBlueprintsSettings.get().autoExpandLocString);
  const [showTLKModal, setShowTLKModal] = useState(false);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const [focusText, setFocusText] = useState(false);

  // What is shown until the owner hands the edited text back, which some do only on their next render.
  const [edit, setEdit] = useState({ of: value, now: value });
  // Forgotten once it is back, so an undo to the text before it shows that text.
  if (edit.of !== value) setEdit({ of: value, now: value });
  const loc = edit.of === value ? edit.now : value;
  const commit = (next: KotOR.CExoLocString) => {
    setEdit({ of: value, now: next });
    onChange(next);
  };

  const { language, gender } = getLocalizationSettings();
  const stringId = locStringId(language, gender);
  const resref = loc.RESREF;
  const substrings = ownStrings(loc);
  const mainIndex = mainStringIndex(loc, stringId);
  // The next language to add text for: the user's, or the first that has none.
  const unusedId = [language, ...LANGUAGES.map((lang) => lang.id)]
    .map((lang) => locStringId(lang, gender))
    .find((id) => !substrings.some((sub) => sub.GetStringID() === id)) ?? stringId;
  // With no text of its own, it says what the talk table does.
  const fromTalkTable = resref > -1 && mainIndex < 0;
  const talkText = resref > -1 ? forgeTlkLookup(resref) : undefined;

  useEffect(() => {
    if (!focusText) return;
    setFocusText(false);
    textRef.current?.focus();
  }, [focusText]);

  const writeOwn = () => {
    commit(talkText ? withMainText(loc, stringId, talkText) : withTalkString(loc, -1));
    setFocusText(true);
  };

  return (
    <div className="cexoloc-editor">
      {label && <label className="cexoloc-label">{label}</label>}
      
      <div className="cexoloc-container">
        <div className="cexoloc-main-input-row">
          <textarea
            ref={textRef}
            rows={1}
            maxLength={1024}
            value={fromTalkTable ? talkText || preview || `{StrRef ${resref}}` : substrings[mainIndex]?.str ?? ""}
            readOnly={fromTalkTable}
            onChange={(e) => commit(withMainText(loc, stringId, e.target.value))}
            className={`cexoloc-display-input${fromTalkTable ? " is-talk" : ""}`}
            aria-label={ariaLabel}
            placeholder="(empty)"
          />
          <button
            type="button"
            onClick={() => setExpanded(!expanded)}
            className="cexoloc-toggle-button"
            aria-expanded={expanded}
            title="Other languages, and strings from the talk table"
          >
            {expanded ? "Less" : "More"}
          </button>
        </div>
        {fromTalkTable ? (
          <div className="cexoloc-talk-row">
            <span>Talk table string {resref}</span>
            <button type="button" className="cexoloc-link-button" onClick={writeOwn} title="Give this its own text, starting from the talk table's">
              Edit as own text
            </button>
          </div>
        ) : null}

        {/* Expanded editor */}
        {expanded && (
          <div className="cexoloc-expanded">
            <div className="cexoloc-resref-section">
              <label className="cexoloc-resref-label">
                Talk table string:
              </label>
              
              <div className="cexoloc-resref-display">
                {resref > -1 ? (
                  <div className="cexoloc-tlk-current">
                    <div className="cexoloc-tlk-info">
                      <span className="cexoloc-tlk-index">[{resref}]</span>
                      <span className="cexoloc-tlk-text">{talkText || `{StrRef ${resref}}`}</span>
                    </div>
                    <div className="cexoloc-tlk-actions">
                      <button 
                        type="button"
                        onClick={() => setShowTLKModal(true)}
                        className="cexoloc-inline-button cexoloc-search-icon-button"
                        title="Search the talk table"
                        aria-label="Search the talk table"
                      >
                        <i className="fa-solid fa-search"></i>
                      </button>
                      <button 
                        type="button"
                        onClick={() => commit(withTalkString(loc, -1))}
                        className="cexoloc-inline-button cexoloc-clear-icon-button"
                        title="Stop using the talk table string"
                        aria-label="Stop using the talk table string"
                      >
                        <i className="fa-solid fa-times"></i>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="cexoloc-tlk-custom">
                    <div className="cexoloc-tlk-info">
                      <span className="cexoloc-tlk-text">Not used</span>
                    </div>
                    <div className="cexoloc-tlk-actions">
                      <button 
                        type="button"
                        onClick={() => setShowTLKModal(true)}
                        className="cexoloc-inline-button cexoloc-search-icon-button"
                        title="Search the talk table"
                        aria-label="Search the talk table"
                      >
                        <i className="fa-solid fa-search"></i>
                      </button>
                    </div>
                  </div>
                )}
              </div>
              
              <small className="cexoloc-resref-hint">
                {resref > -1 
                  ? 'The text comes from the talk table. Search for a different string, or clear it to write your own.' 
                  : 'The text is its own. Add other languages below, or search the talk table for a string to use instead.'}
              </small>
            </div>

            <div className="cexoloc-substrings-section">
              <div className="cexoloc-substrings-header">
                <label className="cexoloc-substrings-label">
                  Own text ({substrings.length}):
                </label>
                <button 
                  type="button"
                  onClick={() => commit(withStringAdded(loc, unusedId))}
                  className="cexoloc-add-button"
                  disabled={resref > -1}
                  title={resref > -1 ? "Not while a talk table string is used" : "Add text for another language"}
                >
                  + Add language
                </button>
              </div>

              {substrings.length === 0 && (
                <div className="cexoloc-empty-state">
                  {resref > -1 
                    ? 'The talk table string is used. Clear it to write your own text.'
                    : 'No text yet.'}
                </div>
              )}

              {substrings.map((substring, index) => (
                <div 
                  key={index}
                  className="cexoloc-substring"
                >
                  <div className="cexoloc-substring-controls">
                    <div className="cexoloc-substring-field">
                      <label className="cexoloc-substring-field-label">
                        Language:
                      </label>
                      <select 
                        aria-label="Language"
                        value={substring.language}
                        onChange={(e) => commit(withString(loc, index, { language: Number(e.target.value) }))}
                        className="cexoloc-substring-select"
                      >
                        {LANGUAGES.map(lang => (
                          <option key={lang.id} value={lang.id}>{lang.name}</option>
                        ))}
                      </select>
                    </div>
                    <div className="cexoloc-substring-field">
                      <label className="cexoloc-substring-field-label">
                        Gender:
                      </label>
                      <select 
                        aria-label="Gender"
                        value={substring.gender}
                        onChange={(e) => commit(withString(loc, index, { gender: Number(e.target.value) }))}
                        className="cexoloc-substring-select"
                      >
                        {GENDERS.map(gender => (
                          <option key={gender.id} value={gender.id}>{gender.name}</option>
                        ))}
                      </select>
                    </div>
                    <div className="cexoloc-substring-remove-wrapper">
                      <button 
                        type="button"
                        onClick={() => commit(withStringRemoved(loc, index))}
                        className="cexoloc-remove-button"
                        title="Remove this language"
                        aria-label="Remove this language"
                      >
                        ×
                      </button>
                    </div>
                  </div>
                  <div className="cexoloc-substring-text">
                    <label className="cexoloc-substring-text-label">
                      Text (max 1024 chars):
                    </label>
                    <textarea 
                      aria-label="Text"
                      value={substring.str}
                      onChange={(e) => commit(withString(loc, index, { str: e.target.value }))}
                      maxLength={1024}
                      rows={2}
                      className="cexoloc-substring-textarea"
                      placeholder="Enter text..."
                    />
                    <small className="cexoloc-char-counter">
                      {substring.str.length} / 1024 characters
                    </small>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <TLKSearchModal 
        isOpen={showTLKModal}
        onClose={() => setShowTLKModal(false)}
        onSelect={(index) => commit(withTalkString(loc, index))}
        currentResref={resref}
      />
    </div>
  );
};

