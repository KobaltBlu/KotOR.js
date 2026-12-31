import React, { useEffect, useId, useReducer, useRef } from "react";
import type * as KotOR from "@apps/forge/KotOR";
import { BaseTabProps } from "@apps/forge/interfaces/BaseTabProps";
import { ForgeButton, ForgeProgress, ForgeSelect } from "@apps/forge/components/ui";
import { CastPanel } from "@apps/forge/components/tabs/tab-combat-sim/CastPanel";
import { MakePanel } from "@apps/forge/components/tabs/tab-combat-sim/MakePanel";
import { CheckpointList } from "@apps/forge/components/tabs/tab-combat-sim/CheckpointList";
import { PlayedBy } from "@apps/forge/components/tabs/tab-combat-sim/PlayedBy";
import { ReportPanel } from "@apps/forge/components/tabs/tab-combat-sim/ReportPanel";
import { ReportView } from "@apps/forge/components/tabs/tab-combat-sim/ReportView";
import { TuningPanel } from "@apps/forge/components/tabs/tab-combat-sim/TuningPanel";
import { CastTimeline } from "@apps/forge/components/tabs/tab-combat-sim/CastTimeline";
import type { TabCombatSimState } from "@apps/forge/states/tabs/TabCombatSimState";
import "@/apps/forge/components/tabs/tab-combat-sim/TabCombatSim.scss";

const SPEEDS = [0.1, 0.25, 0.5, 1, 2, 4, 8];
/** How often time and vitality are read while a fight runs. */
const REFRESH_MS = 200;

function Fighter({ fighter }: { fighter: KotOR.CombatSimFighter }) {
  const { name, tag, health, maxHealth, force, maxForce } = fighter;
  return (
    <li>
      <span className="tab-combat-sim__name" title={tag}>{name}</span>
      <span className="tab-combat-sim__health">{health} / {maxHealth}</span>
      <meter min={0} max={Math.max(1, maxHealth)} value={health} aria-label={`Vitality of ${name}`} />
      {maxForce > 0 && <span className="tab-combat-sim__force">Force {force} / {maxForce}</span>}
    </li>
  );
}

function Fighters({ title, fighters }: { title: string; fighters: KotOR.CombatSimFighter[] }) {
  if (!fighters.length) return null;
  return (
    <section>
      <h3>{title}</h3>
      <ul>{fighters.map((fighter, i) => <Fighter key={`${fighter.tag}-${i}`} fighter={fighter} />)}</ul>
    </section>
  );
}

const ORDERS: { order: KotOR.HeroOrder; label: string; title: string }[] = [
  { order: 'attack', label: 'Attack', title: 'Fight the foe you fight or have picked, or the nearest one' },
  { order: 'flank', label: 'Go Behind Foe', title: 'Run to the other side of that foe and fight it from there' },
  { order: 'stay', label: 'Stay', title: 'Stop, and do nothing more' },
];

/** Nobody plays the second hero, so they are told what to do here. */
function SecondHeroOrders({ tab, disabled }: { tab: TabCombatSimState; disabled: boolean }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <h3 id={id}>Second Hero</h3>
      <div className="tab-combat-sim__orders">
        {ORDERS.map(({ order, label, title }) => (
          <ForgeButton key={order} size="sm" title={title} disabled={disabled} onClick={() => tab.orderSecondHero(order)}>{label}</ForgeButton>
        ))}
      </div>
    </section>
  );
}

const PHASES: Record<KotOR.CombatSimPhase, string> = {
  loading: 'Loading',
  fighting: 'Running',
  over: 'The party has fallen',
  left: 'The hero left the module',
  stopped: 'Stopped',
};

export function TabCombatSim(props: BaseTabProps) {
  const tab = props.tab as TabCombatSimState;
  const id = useId();
  const [, refresh] = useReducer((count: number) => count + 1, 0);
  const hostRef = useRef<HTMLDivElement>(null);
  const { running } = tab;

  useEffect(() => {
    tab.host = hostRef.current;
    tab.onChange = refresh;
    refresh();
    return () => {
      tab.host = null;
      tab.onChange = undefined;
    };
  }, [tab]);

  useEffect(() => {
    if (!running) return undefined;
    const timer = setInterval(() => {
      if (!tab.visible) return;
      tab.showReach();
      refresh();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [tab, running]);

  const { scenario, builds, problems } = tab.loaded;
  const { session, busy } = tab;
  const status = running ? session?.status() : undefined;
  const live = !!status && !busy && status.phase !== 'left';
  const heroes = builds?.slice(0, tab.solo ? 1 : undefined).map(({ name, classes }) => {
    const levels = classes.map((entry) => `${entry.class} ${entry.levels}`).join(' / ');
    return name ? `${name}, ${levels}` : levels;
  });

  return (
    <div className="tab-combat-sim">
      <div className="tab-combat-sim__bar">
        <ForgeButton variant="primary" disabled={!!busy || !!problems.length} onClick={() => void tab.startFight()}>
          {running ? 'Restart Fight' : 'Start Fight'}
        </ForgeButton>
        {(scenario?.heroes.length ?? 1) > 1 && !tab.lacksSecondHero && (
          <>
            <label htmlFor={`${id}-heroes`}>Heroes</label>
            <ForgeSelect
              id={`${id}-heroes`}
              value={tab.solo ? 1 : 2}
              disabled={!!busy}
              title="How many heroes the next start has"
              onChange={(e) => tab.setSolo(e.target.value === '1')}
            >
              <option value={1}>1</option>
              <option value={2}>2</option>
            </ForgeSelect>
          </>
        )}
        {running && (
          <>
            <ForgeButton disabled={!live} onClick={() => tab.togglePause()}>{status?.paused ? 'Resume' : 'Pause'}</ForgeButton>
            <ForgeButton disabled={!live} title="Pause, and let one sixtieth of a second go by" onClick={() => session?.step()}>Step</ForgeButton>
            <label htmlFor={`${id}-speed`}>Speed</label>
            <ForgeSelect
              id={`${id}-speed`}
              value={status?.speed ?? 1}
              disabled={!live}
              onChange={(e) => session?.setSpeed(Number(e.target.value))}
            >
              {SPEEDS.map((speed) => <option key={speed} value={speed}>{speed}x</option>)}
            </ForgeSelect>
            <ForgeButton
              disabled={!live || status?.phase !== 'fighting' || !!session?.casting}
              title={session?.casting ? 'Wait for the cast to end' : 'Keep the fight as it is now, to go back to'}
              onClick={() => void tab.saveCheckpoint()}
            >
              Save Checkpoint
            </ForgeButton>
            <ForgeButton disabled={!!busy} onClick={() => tab.stopFight()}>Stop</ForgeButton>
          </>
        )}
        <span className="tab-combat-sim__status" role="status">
          {busy ? `${busy}...` : status ? `${status.paused && status.phase === 'fighting' ? 'Paused' : PHASES[status.phase]}` : ''}
        </span>
        {live && <span className="tab-combat-sim__time">{status.elapsed.toFixed(1)} s</span>}
        {tab.scenarioPath && <ForgeButton className="tab-combat-sim__edit" onClick={() => tab.editScenario()}>Edit Scenario</ForgeButton>}
      </div>

      <div className="tab-combat-sim__body">
        <div className="tab-combat-sim__game" ref={hostRef}>
          {tab.reporting && (
            <div className="tab-combat-sim__idle">
              <h2>Fighting without showing it</h2>
              <p>{tab.reporting.done} of {tab.reporting.of} fights are over.</p>
              <ForgeProgress value={tab.reporting.done * 100 / tab.reporting.of} aria-label="Fights that are over" />
              <div><ForgeButton onClick={() => tab.stopReport()}>Stop Report</ForgeButton></div>
            </div>
          )}
          {!running && !busy && (
            <div className="tab-combat-sim__idle">
              {problems.length ? (
                <>
                  <h2>The scenario needs fixing</h2>
                  <ul>{problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>
                </>
              ) : scenario && (
                <>
                  <h2>{scenario.name ?? scenario.module}</h2>
                  <p>
                    {heroes?.join('; ')}, in {scenario.module}.
                    {scenario.scripts.length > 0 && ` Scripts from ${scenario.scripts.join(', ')}.`}
                  </p>
                </>
              )}
            </div>
          )}
        </div>

        <aside className="tab-combat-sim__side" aria-label="Fight details">
          {tab.outOfDate && (
            <p className="tab-combat-sim__message is-warning">The scenario was saved since this fight began. Restart the fight to use it.</p>
          )}
          {tab.lacksSecondHero && (
            <p className="tab-combat-sim__message is-warning">This scenario has two heroes. The second one needs multiplayer, so only the first one plays.</p>
          )}
          {live && !tab.hasHeroesChosen && (
            <p className="tab-combat-sim__message is-warning">Restart the fight to play it with {tab.solo ? 'one hero' : 'two heroes'}.</p>
          )}
          {live && <PlayedBy tab={tab} />}
          {live && session?.hasSecondHero && !session.drivers[1] && <SecondHeroOrders tab={tab} disabled={status.phase !== 'fighting' || !!session.casting} />}
          {live && <CastPanel tab={tab} />}
          {live && <MakePanel tab={tab} />}
          {running && <CheckpointList tab={tab} />}
          {scenario && <ReportPanel tab={tab} />}
          <TuningPanel tab={tab} />
          {running && problems.map((problem) => <p key={problem} className="tab-combat-sim__message is-problem">{problem}</p>)}
          {status && <Fighters title="Party" fighters={status.heroes} />}
          {status && <Fighters title="Foes" fighters={status.foes} />}
          {live && status.waitingFor.length > 0 && status.elapsed > 5 && (
            <p className="tab-combat-sim__message is-warning">Not in the module yet: {status.waitingFor.join(', ')}.</p>
          )}
          {tab.messages.length > 0 && (
            <section>
              <h3>Messages</h3>
              {tab.messages.map(({ id: key, kind, text }) => (
                <p key={key} className={`tab-combat-sim__message is-${kind}`}>{text}</p>
              ))}
            </section>
          )}
          {!running && !tab.messages.length && (
            <p className="tab-combat-sim__message">Scripts you save while the fight runs go straight into it.</p>
          )}
        </aside>
      </div>
      {tab.report && <ReportView tab={tab} report={tab.report} />}
      {live && !tab.report && session?.castRecord && <CastTimeline tab={tab} record={session.castRecord} />}
    </div>
  );
}
