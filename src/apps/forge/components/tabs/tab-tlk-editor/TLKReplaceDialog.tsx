import React, { useDeferredValue, useMemo, useState } from "react";
import { ForgeButton, ForgeDialog, ForgeInput } from "@apps/forge/components/ui";
import { ForgeCheckbox } from "@apps/forge/components/forge-checkbox/ForgeCheckbox";
import { findTlkReplacements, type TLKReplacement, type TLKReplaceOptions } from "@apps/forge/helpers/tlkBulk";
import type { TLKString } from "@core/resource/TLKString";

/**
 * Replace text in every string of a talk table, showing what would change first.
 *
 * @file TLKReplaceDialog.tsx
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

const SHOWN = 100;
/** How much of the string is shown on each side of the text. */
const AROUND = 40;

function ReplacementRow({ found, replace }: { found: TLKReplacement; replace: string }) {
  const { before, at, length, count } = found;
  const from = Math.max(0, at - AROUND);
  const end = at + length;
  return (
    <li>
      <span>{found.index}</span>
      <span>
        {from > 0 ? "…" : ""}{before.slice(from, at)}
        <del>{before.slice(at, end)}</del>
        <ins>{replace}</ins>
        {before.slice(end, end + AROUND)}{end + AROUND < before.length ? "…" : ""}
        {count > 1 ? ` (and ${count - 1} more in this string)` : ""}
      </span>
    </li>
  );
}

export function TLKReplaceDialog(props: {
  strings: TLKString[];
  initialFind: string;
  onReplace: (options: TLKReplaceOptions) => void;
  onHide: () => void;
}) {
  const [options, setOptions] = useState<TLKReplaceOptions>({ find: props.initialFind, replace: "", matchCase: false, wholeWords: false });
  const set = (change: Partial<TLKReplaceOptions>) => setOptions((now) => ({ ...now, ...change }));
  const looked = useDeferredValue(options);
  const found = useMemo(() => findTlkReplacements(props.strings, looked), [props.strings, looked]);
  const places = found.reduce((sum, { count }) => sum + count, 0);
  const ready = looked === options && found.length > 0;

  const replaceAll = () => {
    if (!ready) return;
    props.onReplace(options);
    props.onHide();
  };
  const onEnter = (e: React.KeyboardEvent) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    replaceAll();
  };

  return (
    <ForgeDialog show onHide={props.onHide} size="lg">
      <ForgeDialog.Header closeButton>
        <ForgeDialog.Title>Replace text</ForgeDialog.Title>
      </ForgeDialog.Header>
      <ForgeDialog.Body>
        <div className="tab-tlk-editor__field-row">
          <div className="tab-tlk-editor__field">
            <label htmlFor="tlk-replace-find">Find</label>
            <ForgeInput id="tlk-replace-find" type="text" autoFocus value={options.find} onChange={(e) => set({ find: e.target.value })} />
          </div>
          <div className="tab-tlk-editor__field">
            <label htmlFor="tlk-replace-with">Replace with</label>
            <ForgeInput id="tlk-replace-with" type="text" value={options.replace} onChange={(e) => set({ replace: e.target.value })} onKeyDown={onEnter} />
          </div>
        </div>
        <div className="tab-tlk-editor__replace-options">
          <ForgeCheckbox label="Match case" value={!!options.matchCase} onChange={(matchCase) => set({ matchCase })} />
          <ForgeCheckbox label="Whole words" value={!!options.wholeWords} onChange={(wholeWords) => set({ wholeWords })} />
        </div>
        <p aria-live="polite">
          {!looked.find
            ? "Type the text to look for."
            : !found.length
              ? "No string would change."
              : `${places.toLocaleString()} ${places === 1 ? "place" : "places"} in ${found.length.toLocaleString()} ${found.length === 1 ? "string" : "strings"}${found.length > SHOWN ? `. The first ${SHOWN} strings:` : ":"}`}
        </p>
        {found.length ? (
          <ul className="tab-tlk-editor__replace-list">
            {found.slice(0, SHOWN).map((one) => <ReplacementRow key={one.index} found={one} replace={looked.replace} />)}
          </ul>
        ) : null}
      </ForgeDialog.Body>
      <ForgeDialog.Footer>
        <ForgeButton variant="outline-secondary" onClick={props.onHide}>Cancel</ForgeButton>
        <ForgeButton variant="primary" disabled={!ready} onClick={replaceAll}>Replace All</ForgeButton>
      </ForgeDialog.Footer>
    </ForgeDialog>
  );
}
