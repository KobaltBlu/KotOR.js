import React, { useEffect, useRef } from "react";
import { ForgeCheckbox } from "@apps/forge/components/forge-checkbox/ForgeCheckbox";
import { ForgeButton } from "@apps/forge/components/ui";
import type { ForgeDLG } from "@apps/forge/dlg/ForgeDLG";
import type { ForgeDLGNode } from "@apps/forge/dlg/ForgeDLGTypes";
import { formatDlgNodeLine } from "@apps/forge/dlg/dlgLocString";
import { startWalk, walkBack, walkChoices, walkOn, type DLGWalk } from "@apps/forge/dlg/dlgWalk";
import { useSoundPreview } from "@apps/forge/helpers/useSoundPreview";
import { forgeDlgSettings } from "@apps/forge/settings/forgeEditorsSettings";
import { useForgeSettings } from "@apps/forge/settings/useForgeSettings";

/**
 * The conversation as it goes in the game, under whichever view is open.
 *
 * @file DLGWalkthrough.tsx
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export function DLGWalkthrough(props: {
  dlg: ForgeDLG;
  texts: Map<string, string>;
  walk: DLGWalk;
  selectedId: string | undefined;
  onWalk: (walk: DLGWalk) => void;
  onSelect: (id: string) => void;
  onClose: () => void;
}) {
  const { dlg, texts, walk, onWalk } = props;
  const [{ walkVoices }, setSettings] = useForgeSettings(forgeDlgSettings);
  const { playing, error, play, stop } = useSoundPreview();
  const panelRef = useRef<HTMLDivElement>(null);
  const linesRef = useRef<HTMLOListElement>(null);

  const { kind, choices } = walkChoices(dlg, walk);
  const back = walkBack(dlg, walk);
  const current = dlg.getNode(walk.trail[walk.trail.length - 1] ?? "");
  // The game takes the sound before the voice clip.
  const soundOf = (node: ForgeDLGNode | undefined) => node?.sound || node?.voResRef || "";

  const go = (next: DLGWalk) => {
    onWalk(next);
    // The button that was pressed may be gone.
    panelRef.current?.focus();
  };

  // Another object after an edit is still the same walk.
  const at = walk.trail.join(" ");
  const playRef = useRef(() => {});
  playRef.current = () => {
    stop();
    if (walkVoices && soundOf(current)) void play(soundOf(current));
  };
  useEffect(() => playRef.current(), [at]);

  useEffect(() => {
    const list = linesRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [at]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const choice = choices[Number(e.key) - 1];
    if (choice) go(walkOn(dlg, walk, choice.node.id));
    else if (e.key === "Backspace" && back) go(back);
    else return;
    e.preventDefault();
  };

  const text = (node: ForgeDLGNode) => formatDlgNodeLine(node, texts) || (node.links.length ? "(continue)" : "(end)");

  return (
    <section className="dlg-walk" aria-label="Walkthrough" tabIndex={-1} ref={panelRef} onKeyDown={onKeyDown}>
      <div className="dlg-walk__bar">
        <strong>Walkthrough</strong>
        <ForgeButton type="button" size="sm" title="To the choice before (Backspace)" disabled={!back} onClick={() => { if (back) go(back); }}>Back</ForgeButton>
        <ForgeButton type="button" size="sm" disabled={!back} onClick={() => go(startWalk(dlg, walk.from))}>Restart</ForgeButton>
        <ForgeCheckbox label="Play voices" value={walkVoices} onChange={(on) => { setSettings({ walkVoices: on }); if (!on) stop(); }} />
        {error ? <span className="dlg-walk__error" role="status">{error}</span> : null}
        <ForgeButton type="button" size="sm" className="dlg-walk__close" title="Stop the walkthrough" aria-label="Stop the walkthrough" onClick={props.onClose}>
          <i className="fa-solid fa-xmark" aria-hidden />
        </ForgeButton>
      </div>
      <div className="dlg-walk__body">
        <ol className="dlg-walk__lines" ref={linesRef} aria-label="Lines so far">
          {walk.trail.map((id, i) => {
            const node = dlg.getNode(id);
            if (!node) return null;
            const isLast = i === walk.trail.length - 1;
            return (
              // A line can come again in the same walk.
              <li key={i} className={`dlg-walk__line dlg-walk__line--${node.kind}${isLast ? " is-last" : ""}`}>
                <button
                  type="button"
                  className={`dlg-walk__text${props.selectedId === id ? " is-selected" : ""}`}
                  title="Select this line"
                  onClick={() => props.onSelect(id)}
                >
                  <strong>{dlg.lineName(id)} {node.speaker || (node.kind === "reply" ? "Player" : "Owner")}:</strong> {text(node)}
                </button>
                {isLast && soundOf(node) ? (
                  <ForgeButton
                    type="button"
                    size="sm"
                    title={playing ? "Stop" : "Play"}
                    aria-label={playing ? "Stop" : "Play"}
                    onClick={() => { if (playing) stop(); else void play(soundOf(node)); }}
                  >
                    <i className={`fa-solid ${playing ? "fa-stop" : "fa-play"}`} aria-hidden />
                  </ForgeButton>
                ) : null}
              </li>
            );
          })}
        </ol>
        <div className="dlg-walk__choices">
          {!choices.length ? <div className="dlg-walk__hint">{current ? "The conversation ends here." : "The conversation has no start."}</div> : null}
          {choices.length && kind === "entry" ? (
            <div className="dlg-walk__hint">The game goes to the first of these whose condition holds.</div>
          ) : null}
          {choices.map(({ linkId, node, condition }, i) => (
            <button key={linkId} type="button" className={`dlg-walk__choice dlg-walk__choice--${node.kind}`} onClick={() => go(walkOn(dlg, walk, node.id))}>
              <span className="dlg-walk__number">{i + 1}.</span>
              <span className="dlg-walk__choice-text">{text(node)}</span>
              {condition ? <span className="dlg-chip dlg-chip--cond" title={`Only if ${condition}`}>if {condition}</span> : null}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
