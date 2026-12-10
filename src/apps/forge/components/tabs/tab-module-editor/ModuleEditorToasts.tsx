/**
 * Short notices over the module editor's viewport: what an edit made
 * elsewhere did here, such as a saved blueprint reaching the objects made
 * from it. Each fades after a few seconds and can be closed.
 *
 * @file ModuleEditorToasts.tsx
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import React, { useEffect, useRef, useState } from "react";
import type { TabModuleEditorState } from "@apps/forge/states/tabs/TabModuleEditorState";

interface Toast {
  id: number;
  title: string;
  detail: string;
}

/** How long a notice stays, in milliseconds. */
export const TOAST_LIFETIME = 4000;

/** The notice for a blueprint saved or reset while `count` objects here use it. */
export function blueprintPropagatedToast(resref: string, ext: string, count: number): { title: string; detail: string } {
  return {
    title: 'Blueprint Updated',
    detail: `${resref}.${ext}: changes applied to ${count} placed object${count === 1 ? '' : 's'}`,
  };
}

export const ModuleEditorToasts = function(props: { tab: TabModuleEditorState }){
  const { tab } = props;
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(0);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const close = (id: number) => {
    const timer = timers.current.get(id);
    if(timer) clearTimeout(timer);
    timers.current.delete(id);
    setToasts((list) => list.filter((toast) => toast.id !== id));
  };

  useEffect(() => {
    const onPropagated = (resref: string, ext: string, count: number) => {
      if(!count) return;
      const id = ++nextId.current;
      setToasts((list) => [...list.slice(-2), { id, ...blueprintPropagatedToast(resref, ext, count) }]);
      timers.current.set(id, setTimeout(() => close(id), TOAST_LIFETIME));
    };
    tab.addEventListener('onBlueprintPropagated', onPropagated);
    return () => {
      tab.removeEventListener('onBlueprintPropagated', onPropagated);
      timers.current.forEach((timer) => clearTimeout(timer));
      timers.current.clear();
    };
  }, [tab]);

  if(!toasts.length) return null;
  return (
    <div className="module-editor-toasts" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className="module-editor-toast">
          <i className="fa-solid fa-circle-check module-editor-toast__icon" aria-hidden="true" />
          <span className="module-editor-toast__text"><b>{toast.title}</b> — {toast.detail}</span>
          <button type="button" className="module-editor-toast__close" aria-label="Close" onClick={() => close(toast.id)}>
            <i className="fa-solid fa-xmark" aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
};
