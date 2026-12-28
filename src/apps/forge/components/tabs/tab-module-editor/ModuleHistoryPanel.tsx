import { pressable } from "@apps/forge/helpers/pressable";
import React, { useEffect, useRef, useState } from "react";
import type { TabModuleEditorState } from "@apps/forge/states/tabs/TabModuleEditorState";

export interface ModuleHistoryPanelProps {
  tab: TabModuleEditorState;
}

/**
 * The module's undo history by name, like the Undo History windows of Unity
 * and Photoshop: the state the module opened in, each step since, and the
 * steps that can be redone (greyed). Clicking a row goes back or forward to
 * just after that step.
 */
export const ModuleHistoryPanel = function(props: ModuleHistoryPanelProps){
  const { tab } = props;
  const [history, setHistory] = useState(tab.undoHistory);
  const currentRef = useRef<HTMLLIElement>(null);

  useEffect(() => {
    const update = () => setHistory(tab.undoHistory);
    update();
    tab.addEventListener('onHistoryChanged', update);
    return () => tab.removeEventListener('onHistoryChanged', update);
  }, [tab]);

  useEffect(() => {
    currentRef.current?.scrollIntoView({ block: 'nearest' });
  }, [history]);

  const done = history.undo.length;
  /** Rows: the opened state, every step done, then every step that can be redone. */
  const rows = ['Opened', ...history.undo, ...history.redo];
  const goTo = (index: number) => {
    if(index < done){
      tab.undoSteps(done - index);
    }else if(index > done){
      tab.redoSteps(index - done);
    }
  };

  return (
    <div className="module-history">
      <div className="module-history__toolbar">
        <button
          type="button"
          className="module-history__btn"
          disabled={!done}
          title={done ? `Undo ${history.undo[done - 1]} (Ctrl+Z)` : 'Nothing to undo'}
          onClick={() => tab.undo()}
        >
          <i className="fa-solid fa-rotate-left" aria-hidden /> Undo
        </button>
        <button
          type="button"
          className="module-history__btn"
          disabled={!history.redo.length}
          title={history.redo.length ? `Redo ${history.redo[0]} (Ctrl+Y)` : 'Nothing to redo'}
          onClick={() => tab.redo()}
        >
          <i className="fa-solid fa-rotate-right" aria-hidden /> Redo
        </button>
        <span className="module-history__count">{done} {done === 1 ? 'step' : 'steps'}</span>
      </div>
      <ol className="module-history__list" role="listbox" aria-label="Undo history">
        {rows.map((label, index) => {
          const state = index === done ? 'current' : index > done ? 'redo' : 'done';
          return (
            <li
              key={index}
              ref={index === done ? currentRef : undefined}
              className={`module-history__row module-history__row--${state}`}
              title={index === done ? 'Current state' : index < done ? `Go back to after "${label}"` : `Redo up to "${label}"`}
              {...pressable(() => goTo(index))}
              role="option"
              aria-selected={index === done}
            >
              <i
                className={`fa-solid ${index === 0 ? 'fa-folder-open' : state === 'redo' ? 'fa-rotate-right' : 'fa-check'} module-history__icon`}
                aria-hidden
              />
              <span className="module-history__label">{label}</span>
            </li>
          );
        })}
      </ol>
      {!done && !history.redo.length ? (
        <div className="module-history__hint">Changes you make appear here. Click a step to go back to it.</div>
      ) : null}
    </div>
  );
};
