/**
 * Search inside the project's and the game's files.
 *
 * @file TabSearch.tsx
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import React, { FormEvent, useCallback, useEffect, useId, useRef, useState } from "react";
import { BaseTabProps } from "@apps/forge/interfaces/BaseTabProps";
import { ForgeButton, ForgeInput, ForgeSelect } from "@apps/forge/components/ui";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { MAX_HITS_PER_FILE } from "@apps/forge/search/contentSearch";
import { FileHits, openSearchFile, searchFiles, SearchScope } from "@apps/forge/search/searchSources";
import { ForgeState } from "@apps/forge/states/ForgeState";
import type { TabSearchState } from "@apps/forge/states/tabs/TabSearchState";
import "@/apps/forge/components/tabs/tab-search/TabSearch.scss";

const SCOPES: Array<{ id: string; label: string; scopes: SearchScope[]; needs: "project" | "game" }> = [
  { id: "project", label: "Project", scopes: ["project"], needs: "project" },
  { id: "project+override", label: "Project and Override", scopes: ["project", "override"], needs: "project" },
  { id: "override", label: "Override", scopes: ["override"], needs: "game" },
  { id: "all", label: "Project, Override and game archives (slow)", scopes: ["project", "override", "game"], needs: "game" },
];

type Status =
  | { state: "idle" }
  | { state: "running"; done: number; total: number }
  | { state: "done"; searched: number; unreadable: number; truncated: boolean; stopped: boolean };

const plural = (count: number, word: string) => `${count.toLocaleString()} ${word}${count === 1 ? "" : "s"}`;

export function TabSearch(props: BaseTabProps) {
  const tab = props.tab as TabSearchState;
  const id = useId();
  const canUse = (needs: "project" | "game") => (needs === "project" ? ProjectFileSystem.hasRoot() : ForgeState.hasGameData);
  const [text, setText] = useState(tab.request?.text ?? "");
  const [wholeName, setWholeName] = useState(tab.request?.wholeName ?? false);
  const [matchCase, setMatchCase] = useState(false);
  const [scopeId, setScopeId] = useState(() => (SCOPES.find((scope) => canUse(scope.needs)) ?? SCOPES[0]).id);
  const [results, setResults] = useState<FileHits[]>([]);
  const [searchedFor, setSearchedFor] = useState("");
  const [status, setStatus] = useState<Status>({ state: "idle" });
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const abort = useRef<AbortController | undefined>(undefined);
  const inputRef = useRef<HTMLInputElement>(null);

  const run = useCallback(async (query: { text: string; wholeName: boolean; matchCase: boolean }, scopes: SearchScope[]) => {
    abort.current?.abort();
    if (!query.text.trim()) return;
    const controller = new AbortController();
    abort.current = controller;
    const found: FileHits[] = [];
    setResults([]);
    setClosed(new Set());
    setSearchedFor(query.text.trim());
    setStatus({ state: "running", done: 0, total: 0 });
    const outcome = await searchFiles({
      query: { ...query, text: query.text.trim() },
      scopes,
      signal: controller.signal,
      onFound: (result) => { found.push(result); },
      onProgress: (done, total) => {
        if (abort.current !== controller) return;
        setStatus({ state: "running", done, total });
        setResults([...found]);
      },
    });
    // A newer search took over.
    if (abort.current !== controller) return;
    setResults(found);
    setStatus({ state: "done", ...outcome, stopped: controller.signal.aborted });
  }, []);

  const scopesOf = (scope: string) => (SCOPES.find((entry) => entry.id === scope) ?? SCOPES[0]).scopes;

  useEffect(() => {
    tab.onRequest = () => {
      const request = tab.request;
      if (request) {
        setText(request.text);
        setWholeName(request.wholeName);
        void run({ ...request, matchCase: false }, scopesOf(scopeId));
      }
      inputRef.current?.focus();
    };
    return () => { tab.onRequest = undefined; };
  }, [tab, run, scopeId]);

  useEffect(() => {
    if (tab.request) tab.onRequest?.();
    else inputRef.current?.focus();
    return () => abort.current?.abort();
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run({ text, wholeName, matchCase }, scopesOf(scopeId));
  };

  const hitCount = results.reduce((total, result) => total + result.hits.length, 0);
  const running = status.state === "running";
  const available = SCOPES.some((scope) => canUse(scope.needs));

  return (
    <div className="tab-search">
      <form className="tab-search__form" role="search" onSubmit={submit}>
        <div className="tab-search__row">
          <label htmlFor={`${id}-text`}>Find</label>
          <ForgeInput
            id={`${id}-text`}
            ref={inputRef}
            value={text}
            placeholder="Text, a tag, or the name of a file"
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setText(e.target.value)}
          />
          <label htmlFor={`${id}-scope`}>In</label>
          <ForgeSelect id={`${id}-scope`} value={scopeId} onChange={(e) => setScopeId(e.target.value)}>
            {SCOPES.map((scope) => (
              <option key={scope.id} value={scope.id} disabled={!canUse(scope.needs)}>{scope.label}</option>
            ))}
          </ForgeSelect>
          {running ? (
            <ForgeButton type="button" onClick={() => abort.current?.abort()}>Stop</ForgeButton>
          ) : (
            <ForgeButton type="submit" variant="primary" disabled={!text.trim() || !available}>Search</ForgeButton>
          )}
        </div>
        <div className="tab-search__row">
          <label className="tab-search__check">
            <input type="checkbox" checked={wholeName} onChange={(e) => setWholeName(e.target.checked)} />
            Whole name only
          </label>
          <label className="tab-search__check">
            <input type="checkbox" checked={matchCase} onChange={(e) => setMatchCase(e.target.checked)} />
            Match case
          </label>
        </div>
      </form>

      <p className="tab-search__status" role="status">
        {running ? `Searching${status.total ? `, ${status.done.toLocaleString()} of ${plural(status.total, "file")}` : ""}…` : null}
        {status.state === "done" && results.length ? `${plural(hitCount, "match").replace(/matchs$/, "matches")} in ${plural(results.length, "file")}.` : null}
        {status.state === "done" && !results.length ? `Nothing found for "${searchedFor}" in ${plural(status.searched, "file")}.` : null}
        {status.state === "done" && status.stopped ? " The search was stopped." : null}
        {status.state === "done" && status.truncated ? " Only the first files are listed: search for something more exact." : null}
        {status.state === "done" && status.unreadable ? ` ${plural(status.unreadable, "file")} could not be read.` : null}
        {status.state === "idle" && !available ? "Open a project or load your game directory to search their files." : null}
        {status.state === "idle" && available ? "Looks in scripts, blueprints, conversations, areas, tables, talk tables and models, as last saved." : null}
      </p>

      <ul className="tab-search__results">
        {results.map(({ file, hits }) => {
          const open = !closed.has(file.path);
          return (
            <li key={file.path}>
              <div className="tab-search__file">
                <button
                  type="button"
                  className="tab-search__toggle"
                  aria-expanded={open}
                  aria-label={`Matches in ${file.name}`}
                  onClick={() => setClosed((prev) => {
                    const next = new Set(prev);
                    if (open) next.add(file.path);
                    else next.delete(file.path);
                    return next;
                  })}
                >
                  <i className={`fa-solid ${open ? "fa-chevron-down" : "fa-chevron-right"}`} aria-hidden="true" />
                </button>
                <button type="button" className="tab-search__open" onClick={() => void openSearchFile(file)}>
                  <span className="tab-search__name">{file.name}</span>
                  <span className="tab-search__source">{file.source}</span>
                </button>
                <span className="tab-search__count">{hits.length >= MAX_HITS_PER_FILE ? `${MAX_HITS_PER_FILE}+` : hits.length}</span>
              </div>
              {open ? (
                <ul className="tab-search__hits">
                  {hits.map((hit, i) => (
                    <li key={i}>
                      <button type="button" className="tab-search__hit" onClick={() => void openSearchFile(file, hit.line)}>
                        <span className="tab-search__where">{hit.where}</span>
                        <span className="tab-search__text">{hit.text}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
