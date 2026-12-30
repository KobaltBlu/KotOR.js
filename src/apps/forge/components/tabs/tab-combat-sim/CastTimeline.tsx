import React, { useEffect, useMemo, useRef, useState } from "react";
import type * as KotOR from "@apps/forge/KotOR";
import { layOutTimeline, type TimelineSpan } from "@apps/forge/combat-sim/layOutTimeline";
import { numberIn } from "@apps/forge/combat-sim/sourceValues";
import type { TunedValue } from "@apps/forge/combat-sim/tunedValues";
import { ValueField } from "@apps/forge/components/tabs/tab-combat-sim/ValueField";
import { ForgeButton } from "@apps/forge/components/ui";
import { functionAt } from "@apps/forge/helpers/nssSource";
import type { TabCombatSimState } from "@apps/forge/states/tabs/TabCombatSimState";

const ROW = 22;
/** An effect ends a step or two of the game after its time is up. */
const SAME_LENGTH = 0.15;
/** Lines of source shown on each side of the one picked. */
const AROUND = 3;

interface Mark extends TimelineSpan {
  key: string;
  kind: 'phase' | 'run' | 'wait' | 'effect' | 'refused' | 'hit' | 'healed';
  title: string;
  command?: number;
  /** It will last another time in the next cast. */
  changed?: boolean;
  /** How long it was asked to last, for the ones that were. */
  lasts?: number;
}

/** An end of a mark on its way to somewhere else. */
interface Drag {
  key: string;
  value: TunedValue;
  /** Where the pointer began, and what the value was. */
  from: number;
  was: number;
  lasts: number;
  scale: number;
}

interface Lane {
  name: string;
  marks: Mark[];
}

const seconds = (time: number) => `${time.toFixed(2)} s`;

/** Commands that do something, as against the ones that only ask. */
const acts = (command: KotOR.CastCommand) => command.answer === undefined;

function lanesOf(record: KotOR.CastRecord, nameOf: (piece: KotOR.CastPiece) => string): Lane[] {
  const { length, commands, pieces } = record;
  const ours = (command?: number) => command === undefined || !pieces[commands[command].piece].unrelated;
  const lanes: Lane[] = [];
  if (record.phases.length) {
    lanes.push({
      name: 'Casting',
      marks: record.phases.map(({ name, at, until = length }) => ({
        key: name, kind: 'phase', at, until, label: name === 'conjuring' ? 'Conjuring' : 'Casting', title: `${seconds(at)} to ${seconds(until)}`,
      })),
    });
  }
  lanes.push({
    name: 'Script',
    marks: [
      ...pieces.filter((piece) => !piece.unrelated).map((piece): Mark => ({
        key: `run-${piece.id}`, kind: 'run', at: piece.at, until: piece.at, label: nameOf(piece),
        title: `${seconds(piece.at)}: ${nameOf(piece)}, run by ${piece.by}`,
        command: commands.find((command) => command.piece === piece.id)?.id,
      })),
      ...record.waits.filter((wait) => wait.due !== undefined && ours(wait.command)).map((wait): Mark => {
        const until = wait.ran ?? Math.min(wait.due!, Math.max(length, wait.at));
        const planned = wait.due! - wait.at;
        return {
          key: `wait-${wait.id}`, kind: 'wait', at: wait.at, until, label: `Wait ${Number(planned.toFixed(2))} s`,
          title: `Asked to wait ${seconds(planned)} at ${seconds(wait.at)}${wait.ran === undefined ? ', and has not run' : `, ran at ${seconds(wait.ran)}`}`,
          command: wait.command,
          lasts: planned,
        };
      }),
    ],
  });
  for (const { id, name } of record.people) {
    const marks = [
      ...record.effects.filter((effect) => effect.on === id && ours(effect.command)).map((effect): Mark => ({
        key: `effect-${effect.id}`, kind: effect.refused ? 'refused' : 'effect', at: effect.at, until: effect.until ?? length,
        label: effect.refused ? `${effect.name}: no effect` : effect.name,
        title: `${effect.name} at ${seconds(effect.at)}${effect.refused ? '. It did not take hold' : effect.until === undefined ? ', still on' : effect.until > effect.at ? `, for ${seconds(effect.until - effect.at)}` : ''}`,
        command: effect.command,
        lasts: !effect.refused && effect.until !== undefined && effect.until > effect.at ? effect.until - effect.at : undefined,
      })),
      ...record.hits.filter((hit) => hit.on === id).map((hit, i): Mark => ({
        key: `hit-${i}`, kind: hit.amount > 0 ? 'hit' : 'healed', at: hit.at, until: hit.at,
        label: hit.amount > 0 ? `-${hit.amount}` : `+${-hit.amount}`,
        title: `${hit.amount > 0 ? `Lost ${hit.amount}` : `Gained ${-hit.amount}`} vitality at ${seconds(hit.at)}, ${hit.left} left${hit.command === undefined ? '. From the fight itself, not a command of the script' : ''}`,
        command: hit.command,
      })),
    ];
    if (marks.length || id === record.caster || id === record.target) lanes.push({ name, marks });
  }
  const placed = record.effects.filter((effect) => effect.on === undefined && ours(effect.command));
  if (placed.length) {
    lanes.push({
      name: 'On the ground',
      marks: placed.map((effect) => ({
        key: `effect-${effect.id}`, kind: 'effect', at: effect.at, until: effect.at, label: effect.name,
        title: `${effect.name} at ${seconds(effect.at)}`, command: effect.command,
      })),
    });
  }
  return lanes;
}

function Ruler({ length, scale }: { length: number; scale: number }) {
  const step = [0.1, 0.25, 0.5, 1, 2, 5, 10].find((each) => each * scale >= 50) ?? 10;
  return (
    <div className="cast-timeline__ruler" aria-hidden="true">
      {Array.from({ length: Math.floor(length / step) + 1 }, (_, i) => (
        <span key={i} style={{ left: i * step * scale }}>{Number((i * step).toFixed(2))}</span>
      ))}
    </div>
  );
}

function Lanes({ tab, record, nameOf }: { tab: TabCombatSimState; record: KotOR.CastRecord; nameOf: (piece: KotOR.CastPiece) => string }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  useEffect(() => {
    if (!box.current) return undefined;
    const watch = new ResizeObserver(([entry]) => setWidth(Math.max(200, entry.contentRect.width)));
    watch.observe(box.current);
    return () => watch.disconnect();
  }, []);
  const [drag, setDrag] = useState<Drag>();
  const lanes = lanesOf(record, nameOf);
  const values = new Map<string, TunedValue>();
  if (record.ended) {
    for (const mark of lanes.flatMap((lane) => lane.marks)) {
      const value = mark.lasts === undefined || mark.command === undefined ? undefined : tab.lengthOf(record.commands[mark.command]);
      if (!value) continue;
      values.set(mark.key, value);
      const next = drag?.key === mark.key ? drag.lasts : numberIn(value.token.text);
      if (drag?.key !== mark.key && Math.abs(next - mark.lasts!) <= SAME_LENGTH) continue;
      mark.until = mark.at + next;
      mark.changed = true;
      mark.label = `${mark.kind === 'wait' ? 'Wait' : `${mark.label},`} ${next} s (was ${Number(mark.lasts!.toFixed(1))} s)`;
    }
  }
  const length = Math.max(1, record.length, ...lanes.flatMap((lane) => lane.marks.filter((mark) => mark.key !== drag?.key).map((mark) => mark.until)));
  // The ruler keeps still under the pointer.
  const scale = drag?.scale ?? width / length;

  const handle = (key: string, value: TunedValue, left: number, top: number) => (
    <span
      className="cast-timeline__end"
      style={{ left, top }}
      title={`Drag to change ${value.label}`}
      aria-hidden="true"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        const was = numberIn(value.token.text);
        setDrag({ key, value, from: e.clientX, was, lasts: was, scale });
      }}
      onPointerMove={(e) => {
        if (drag?.key !== key) return;
        const lasts = Math.max(0, Number((drag.was + (e.clientX - drag.from) / drag.scale).toFixed(1)));
        if (lasts !== drag.lasts) setDrag({ ...drag, lasts });
      }}
      onPointerUp={() => {
        if (drag?.key !== key) return;
        setDrag(undefined);
        if (drag.lasts !== drag.was) tab.setNumber(drag.value, drag.lasts);
      }}
      onPointerCancel={() => setDrag(undefined)}
    />
  );

  return (
    <div className="cast-timeline__lanes">
      <div className="cast-timeline__lane">
        <span className="cast-timeline__who">Seconds</span>
        <div className="cast-timeline__track" ref={box}><Ruler length={length} scale={scale} /></div>
      </div>
      {lanes.map(({ name, marks }, i) => {
        const { placed, rows } = layOutTimeline(marks, scale, width);
        return (
          <div className="cast-timeline__lane" key={`${name}-${i}`} role="group" aria-label={name}>
            <span className="cast-timeline__who" title={name}>{name}</span>
            <div className="cast-timeline__track" style={{ height: Math.max(1, rows) * ROW }}>
              {placed.map(({ span, row, left, width: wide }) => {
                const style = { left, top: row * ROW, width: wide };
                const className = `cast-timeline__mark is-${span.kind}${span.changed ? ' is-changed' : ''}`;
                const value = values.get(span.key);
                if (span.command === undefined) return <span key={span.key} className={className} style={style} title={span.title}>{span.label}</span>;
                const picked = span.command === tab.picked;
                return (
                  <React.Fragment key={span.key}>
                    <button
                      type="button"
                      className={`${className}${picked ? ' is-picked' : ''}`}
                      style={style}
                      title={span.title}
                      aria-pressed={picked}
                      onClick={() => tab.pick(picked ? undefined : span.command)}
                    >
                      {span.label}
                    </button>
                    {value && handle(span.key, value, left + wide, row * ROW)}
                  </React.Fragment>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Reach({ reach }: { reach: KotOR.CastReach }) {
  return (
    <p>
      {reach.size === undefined ? 'Distance measured' : `${reach.shape === 'distance' ? 'Within' : `A ${reach.shape} of`} ${Number(reach.size.toFixed(2))} m`}:{' '}
      {reach.asked.map(({ name, distance, inside }) => `${name} at ${distance.toFixed(1)} m${reach.size === undefined ? '' : inside ? ' (inside)' : ' (outside)'}`).join(', ')}
    </p>
  );
}

function Details({ tab, record, command }: { tab: TabCombatSimState; record: KotOR.CastRecord; command: KotOR.CastCommand }) {
  const site = tab.siteOf(command);
  const reaches = record.reaches.filter((reach) => reach.command === command.id);
  const first = site && Math.max(1, site.line - AROUND);
  const [own, ...callers] = tab.linesOf(command);
  return (
    <div className="cast-timeline__details">
      {command.refused && <p>The one it was given to would not take the order.</p>}
      {reaches.map((reach) => <Reach key={reach.command} reach={reach} />)}
      {site && first ? (
        <>
          <pre>
            {site.source.slice(first - 1, site.line + AROUND).map((text, i) => (
              <span key={i} className={first + i === site.line ? 'is-line' : undefined}>{String(first + i).padStart(5)}  {text.trimEnd() || ' '}{'\n'}</span>
            ))}
          </pre>
          {own?.values.map((value) => <ValueField key={`${value.file}-${value.token.line}-${value.token.index}`} tab={tab} value={value} />)}
          {(own?.moved || callers.some((line) => line.moved)) && <p>The script has other lines since this cast. Cast again to change values here.</p>}
          {callers.map((line, i) => (
            <div key={i} className="cast-timeline__caller">
              <p>From {line.site.file}.nss line {line.site.line}: <code>{line.site.source[line.site.line - 1]?.trim()}</code></p>
              {line.values.map((value) => <ValueField key={`${value.file}-${value.token.line}-${value.token.index}`} tab={tab} value={value} />)}
            </div>
          ))}
          {site.sites.partial && <p>The game's source for this script is a slightly different version. This command is the same in both.</p>}
          <ForgeButton size="sm" onClick={() => void tab.openLine(command)}>Open {site.file}.nss at line {site.line}</ForgeButton>
        </>
      ) : (
        <p>{record.ended ? 'Its line can\'t be told. The script has no source, or the source is another version here.' : 'Its line is shown once the cast has ended.'}</p>
      )}
    </div>
  );
}

/** What the cast did, moment by moment, with each command's place in its script. */
export function CastTimeline({ tab, record }: { tab: TabCombatSimState; record: KotOR.CastRecord }) {
  const [asking, setAsking] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const { picked } = tab;

  useEffect(() => {
    if (picked !== undefined) list.current?.querySelector('[aria-expanded="true"]')?.closest('li')?.scrollIntoView({ block: 'nearest' });
  }, [picked]);

  const { commands, pieces } = record;
  const nameOf = (piece: KotOR.CastPiece): string => {
    const sites = tab.sites.get(piece.script);
    if (piece.wait !== undefined && piece.begins === undefined) {
      const own = byPiece.get(piece.id) ?? [];
      const last = own.at(-1);
      // What it was given is worked out first, then it goes into the function that was left for later.
      const depth = Math.min(...own.map(({ from }) => from.length));
      const inside = sites && last && last.from.length > depth ? functionAt(sites, last.from[depth + 1] ?? last.address) : undefined;
      return inside ?? last?.name ?? piece.script;
    }
    const inside = sites && piece.begins !== undefined ? functionAt(sites, piece.begins) : undefined;
    // The script's own start says less than the script's name does.
    return !inside || inside === 'main' ? piece.script : inside;
  };
  const byPiece = useMemo(() => {
    const groups = new Map<number, KotOR.CastCommand[]>();
    for (const command of commands) groups.set(command.piece, [...groups.get(command.piece) ?? [], command]);
    return groups;
  }, [commands, commands.length]);
  const ours = pieces.filter((piece) => !piece.unrelated);
  const measured = new Set(record.reaches.map((reach) => reach.command));

  return (
    <section className="cast-timeline" aria-label="Recorded cast">
      <div className="cast-timeline__bar">
        <h3>{tab.castName}</h3>
        <span>
          {seconds(record.length)}{record.ended === 'too long' && ', cut off there'}{record.ended === 'stopped' && ', stopped'}{!record.ended && ', recording'}
        </span>
        <label><input type="checkbox" checked={asking} onChange={(e) => setAsking(e.target.checked)} /> Show what it asked</label>
      </div>
      <div className="cast-timeline__body">
        <Lanes tab={tab} record={record} nameOf={nameOf} />
        <div className="cast-timeline__steps" ref={list}>
          {!ours.length && <p>{record.ended ? 'No script ran. The cast was not finished, or the power has no script.' : 'No script has run yet.'}</p>}
          {ours.map((piece) => {
            const own = byPiece.get(piece.id) ?? [];
            const idle = !own.some(acts);
            const last = own[own.length - 1];
            return (
              <div key={piece.id}>
                <h4>{seconds(piece.at)}  {nameOf(piece)}, by {piece.by}</h4>
                {idle && <p>It did nothing. The last thing it asked:</p>}
                <ul>
                  {own.filter((command) => asking || acts(command) || measured.has(command.id) || command.id === picked || (idle && command === last)).map((command) => (
                    <li key={command.id}>
                      <button type="button" aria-expanded={command.id === picked} onClick={() => tab.pick(command.id === picked ? undefined : command.id)}>
                        <span className="cast-timeline__line">{tab.siteOf(command)?.line ?? ''}</span>
                        {command.name}({command.args.join(', ')}){command.answer !== undefined && ` = ${command.answer}`}{command.refused && ' (refused)'}
                      </button>
                      {command.id === picked && <Details tab={tab} record={record} command={command} />}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
