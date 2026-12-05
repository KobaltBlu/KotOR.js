/**
 * AssignCommand posts its action to the module event queue with no delay
 * instead of running it inside the assigning script. TSL 103per's console
 * reply (a_drocondlg_fire) assigns ActionStartConversation to the console as
 * the dialog closes; run inline it lands while the dialog is still open and is
 * dropped, so the voiceprint never opens the airlock.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

class FakeTimedEvent {
  caller: any; object: any; day = 0; time = 0; script: any; offset = 0;
  setCaller(c: any){ this.caller = c; }
  setObject(o: any){ this.object = o; }
  setDay(d: number){ this.day = d; }
  setTime(t: number){ this.time = t; }
  setNWScript(s: any){ this.script = s; }
  setInstructionPtr(p: number){ this.offset = p; }
  getCaller(){ return this.caller; }
  execute(){
    this.script.setCaller(this.getCaller());
    this.script.seekTo(this.offset);
    this.script.runScript();
  }
}

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    module: undefined as any,
    GameEventFactory: { EventTimedEvent: class {} },
  },
}));

import { GameState } from '@engine/runtime/GameState';
import { queueAssignCommand } from '@engine/nwscript/assign-command';

const state = GameState as any;

const fakeModule = (pauseDay = 3, pauseTime = 1500) => ({
  eventQueue: [] as any[],
  timeManager: {
    pauseDay, pauseTime,
    getFutureTimeFromSeconds: (s: number) => ({ pauseDay, pauseTime: pauseTime + s * 1000 }),
    getMilisecondsElapsed(day: number, time: number){
      return (this.pauseDay - day) * 86400000 + (this.pauseTime - time);
    },
  },
});

const action = (log: string[], name: string) => {
  let caller: any;
  return {
    offset: 42,
    script: {
      setCaller: jest.fn((c: any) => { caller = c; }),
      seekTo: jest.fn(),
      runScript: jest.fn(() => { log.push(`${name}@${caller?.tag}`); }),
    },
  };
};

beforeEach(() => {
  state.GameEventFactory.EventTimedEvent = FakeTimedEvent;
  state.module = fakeModule();
});

describe('queueAssignCommand', () => {
  it('queues the action for now instead of running it', () => {
    const log: string[] = [];
    const subject = { tag: 'DroCon' };
    const cmd = action(log, 'start');
    expect(queueAssignCommand(subject as any, cmd as any)).toBe(true);
    expect(log).toEqual([]);
    const [event] = state.module.eventQueue;
    expect(event.caller).toBe(subject);
    expect(event.object).toBe(subject);
    expect([event.day, event.time]).toEqual([3, 1500]);
    expect(event.offset).toBe(42);
  });

  it('runs the action with the subject as caller when the event fires', () => {
    const log: string[] = [];
    queueAssignCommand({ tag: 'DroCon' } as any, action(log, 'start') as any);
    state.module.eventQueue[0].execute();
    expect(log).toEqual(['start@DroCon']);
  });

  it('runs straight away when there is no module to queue on', () => {
    state.module = undefined;
    const log: string[] = [];
    queueAssignCommand({ tag: 'PC' } as any, action(log, 'jump') as any);
    expect(log).toEqual(['jump@PC']);
  });

  it('ignores a missing action', () => {
    expect(queueAssignCommand({ tag: 'PC' } as any, undefined as any)).toBe(false);
    expect(state.module.eventQueue).toHaveLength(0);
  });
});

describe('AssignCommand wiring', () => {
  it('queues instead of running the action inline', () => {
    const fs = require('fs');
    const { srcPath } = require('@/tests/helpers/paths');
    const src = fs.readFileSync(srcPath('engine', 'nwscript', 'NWScriptDefK1.ts'), 'utf8');
    const body = src.match(/name: "AssignCommand"[\s\S]*?\n  \},/)?.[0] ?? '';
    expect(body).toMatch(/queueAssignCommand\(args\[0\], args\[1\]\)/);
    expect(body).not.toMatch(/runScript\(/);
  });
});
