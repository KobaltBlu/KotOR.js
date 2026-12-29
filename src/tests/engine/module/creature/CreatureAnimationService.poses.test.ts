/**
 * @jest-environment node
 *
 * Creatures kneel, sit or fall into a held pose and get up out of it, and
 * fidget now and then while they stand idle.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("@engine/runtime/GameState", () => ({ GameState: {} }));
jest.mock("@engine/nwscript/NWScript", () => ({ NWScript: {} }));
jest.mock("@engine/runtime/ModuleLoadCoordinator", () => ({
  ModuleLoadCoordinator: { LoadModuleWithAreaTransitionFade: jest.fn() },
}));
jest.mock("@core/filesystem/ConfigClient", () => ({
  ConfigClient: { get: jest.fn(() => false) },
}));
jest.mock("@engine/runtime/context/defaultRuntimeContext", () => ({
  ...(jest.requireActual("@engine/runtime/context/defaultRuntimeContext") as object),
  getDefaultRuntimeContext: () => ({
    getMode: () => mockMode, getGameKey: () => "k2", getSWRuleSet: () => ({ animations: mockRows }),
  }),
}));

import "@engine/module/Trigger";
import { setMultiplayerRole } from "@engine/multiplayer/multiplayerRole";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { ModuleCreatureAnimState as S } from "@core/enums/module/ModuleCreatureAnimState";
import { GameObjectType } from "@core/enums/module/GameObjectType";
import { Creature } from "@engine/module/creature/Creature";
import { CreatureAnimationService } from "@engine/module/creature/CreatureAnimationService";
import { tickHeldMovement } from "@engine/controls/heldMovement";
import { holdCorpsePose } from "@engine/module/creature/deathPose";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";

var mockMode: EngineMode;
var mockRows: any[];

const held = { looping: "1", fireforget: "0", stationary: "1" };
const once = { looping: "0", fireforget: "1", stationary: "1" };
const TABLE: Record<number, any> = {
  0: { name: "walk", walking: "1" },
  6: { name: "pause1", ...held, pause: "1" },
  10: { name: "hturnr", ...once },
  11: { name: "hturnl", ...once },
  12: { name: "pausesh", ...once, pause: "1" },
  13: { name: "pausebrd", ...once, pause: "1" },
  20: { name: "sitdown", ...once },
  23: { name: "kneel", ...once },
  24: { name: "meditate", ...held },
  75: { name: "whirlwind", ...held },
  79: { name: "prone", ...held },
  80: { name: "die", ...once },
  81: { name: "dead", ...held },
  85: { name: "g1y1", ...once, dialog: "1" },
  86: { name: "g1z1", ...once },
  249: { name: "g8r1", ...held },
  256: { name: "cpause1", ...held, pause: "1" },
  258: { name: "chturnl", ...once },
  259: { name: "chturnr", ...once },
  266: { name: "whirlwind", ...held },
  272: { name: "ckdbck", ...once },
  273: { name: "cgustandb", ...once },
  316: { name: "animloop01", ...held },
  357: { name: "pause2", ...once, pause: "1" },
  358: { name: "cpause2", ...once, pause: "1" },
  381: { name: "getupdead", ...once },
  382: { name: "getupdead1", ...once },
  383: { name: "kd", ...once },
  384: { name: "kdtlkangry", ...held },
};

let host: any;
let clip: string;
let played: string[];

beforeEach(() => {
  mockMode = EngineMode.INGAME;
  mockRows = [];
  for(const [row, data] of Object.entries(TABLE)) mockRows[+row] = data;
  clip = "";
  played = [];
  const clips = new Map(Object.values(TABLE).map((row) => [row.name, {}]));
  const model: any = Object.create(GpuOdysseyModel.prototype);
  Object.defineProperty(model, "bonesInitialized", { value: false });
  Object.defineProperty(model, "animationManager", { value: { isLeadingBaseNamed: (name: string) => name === clip } });
  Object.defineProperty(model, "odysseyAnimationMap", { get: () => clips });
  model.getAnimationName = () => clip;
  model.playAnimation = (name: string, _loop: boolean, speed: number) => {
    clip = name;
    played.push(speed < 0 ? `-${name}` : name);
  };
  host = Object.create(Creature.prototype);
  Object.assign(host, {
    objectType: GameObjectType.Creature, model, speed: 0, turning: 0, equipment: {},
    combatData: { combatState: false }, creatureAppearance: { modeltype: "F" },
  });
  let simple = false;
  host.setSimple = (is = true) => { simple = is; };
  // A new body has only its own kind's clips, and plays nothing yet.
  host.swapBody = (beast: boolean) => {
    host.setSimple(beast);
    clips.clear();
    for(const row of Object.values(TABLE)) if(row.name.startsWith("c") === beast) clips.set(row.name, {});
    clip = "";
    played = [];
    host.animationService.primeAnimationPose();
  };
  for(const no of ["isDead", "isDebilitated", "isInjured", "isPoisoned", "isDiseased", "isSlowedByStealth"]) host[no] = () => false;
  host.getDebilitatedState = () => 0;
  host.getCombatAnimationWeaponType = () => 0;
  host.isSimpleCreature = () => simple;
  host.syncAnimationFlagSideEffects = () => {};
  host.animationService = new CreatureAnimationService(host);
  host.resetOverlayAnimationState();
  host.resetAnimationState();
});
afterEach(() => { jest.restoreAllMocks(); });

const frames = () => { for(let i = 0; i < 3; i++) host.animationService.updateAnimationState(); };
const clipEnds = () => { clip = ""; frames(); };
const pose = (state: S) => { host.setAnimationState(state); frames(); };
const through = (state: S, clips = 1) => {
  played = [];
  pose(state);
  for(let i = 0; i < clips; i++) clipEnds();
  return played;
};

describe("a creature told to run", () => {
  it.each([
    ["a mouse droid", 2.5, 10, true],
    ["a human", 5.4, 5.4, false],
    ["one just fast enough", 3.7, 10, false],
  ])("%s", (_what, speed, rundist, slowRunner) => {
    host.creatureAppearance = { modeltype: "F", rundist };
    host.getRunSpeed = () => speed;
    expect(host.animationService.getAnimationResolveContext()).toMatchObject({ slowRunner });
  });
});

describe("held poses", () => {
  it.each([
    ["meditating", S.MEDITATE, ["kneel", "meditate"], ["-kneel", "pause1"]],
    ["kneeling to talk", S.KID_TALK_ANGRY, ["kd", "kdtlkangry"], ["-kd", "pause1"]],
    ["lying down", S.PRONE, ["g1y1", "prone"], ["g1z1", "pause1"]],
  ])("%s starts and ends with its own clip", (_what, state, into, outOf) => {
    host.setAnimationState(S.PAUSE);
    expect(through(state)).toEqual(into);
    expect(through(S.PAUSE)).toEqual(outOf);
  });

  it("sits down on a chair, and just gets up", () => {
    expect(through(S.SIT_CHAIR)).toEqual(["sitdown", "animloop01"]);
    expect(through(S.PAUSE, 0)).toEqual(["pause1"]);
  });

  it("falls out of a whirlwind and gets up, beasts and droids too", () => {
    pose(S.WHIRLWIND);
    expect(through(S.PAUSE, 2)).toEqual(["g1y1", "g1z1", "pause1"]);
    host.setSimple();
    pose(S.WHIRLWIND);
    expect(through(S.PAUSE, 2)).toEqual(["ckdbck", "cgustandb", "cpause1"]);
  });

  it.each([
    ["forward", S.KNOCKED_DOWN, false, "getupdead", "pause1"],
    ["backward", S.KNOCKED_DOWN2, false, "getupdead1", "pause1"],
    ["like a beast", S.KNOCKED_DOWN, true, "cgustandb", "cpause1"],
  ])("gets up after being knocked down %s", (_what, fall, beast, getUp, stand) => {
    host.setSimple(beast);
    pose(fall);
    expect(through(S.PAUSE)).toEqual([getUp, stand]);
  });

  it("neither changing stance nor walking off cuts getting up short", () => {
    pose(S.KNOCKED_DOWN);
    pose(S.READY);
    pose(S.PAUSE);
    expect(clip).toBe("getupdead");
    clipEnds();
    expect(clip).toBe("pause1");
    pose(S.KNOCKED_DOWN);
    pose(S.PAUSE);
    pose(S.WALKING);
    expect(clip).toBe("getupdead");
    clipEnds();
    expect(clip).toBe("walk");
  });

  it("someone moving the moment they are free still gets up once, at the usual speed", () => {
    pose(S.KNOCKED_DOWN2);
    const play = jest.spyOn(host.model, "playAnimation");
    host.setAnimationState(S.READY);
    host.setAnimationState(S.WALKING);
    frames();
    expect(play.mock.calls).toEqual([["getupdead1", false, 1]]);
    pose(S.PAUSE);
    expect(clip).toBe("getupdead1");
    clipEnds();
    expect(clip).toBe("pause1");
    pose(S.KNOCKED_DOWN);
    expect(through(S.WALKING)).toEqual(["getupdead", "walk"]);
  });

  it("steering out of a fight cuts getting up short", () => {
    pose(S.KNOCKED_DOWN);
    host.combatData.combatState = true;
    pose(S.READY);
    expect(clip).toBe("getupdead");
    host.playerControl = { active: true };
    pose(S.WALKING);
    expect(clip).toBe("walk");
  });

  it("so does movement held long enough to cancel the character's orders", () => {
    pose(S.KNOCKED_DOWN);
    pose(S.PAUSE);
    Object.assign(host, {
      playerControl: { holdTime: 0 }, actionQueue: [{}], getCommadable: () => true, clearAllActions: () => {},
    });
    tickHeldMovement(host, true, 0.2);
    frames();
    expect(clip).toBe("getupdead");
    tickHeldMovement(host, true, 0.2);
    frames();
    expect(clip).toBe("pause1");
  });

  it("asking again for the pose doesn't cut the kneel short, walking off does", () => {
    pose(S.MEDITATE);
    pose(S.MEDITATE);
    expect(clip).toBe("kneel");
    pose(S.WALKING);
    expect(clip).toBe("walk");
  });

  it("dying on the way down still ends as a corpse", () => {
    pose(S.MEDITATE);
    host.isDead = () => true;
    holdCorpsePose(host);
    frames();
    expect(clip).toBe("dead");
  });
});

describe("standing idle", () => {
  const roll = (value: number) => jest.spyOn(Math, "random").mockReturnValue(value);
  const stand = (seconds: number) => { host.animationService.updateIdleFidget(seconds); frames(); };
  const start = (value: number) => {
    roll(value);
    host.animationService = new CreatureAnimationService(host);
    pose(S.PAUSE);
  };

  it.each([[0, "hturnl"], [1, "hturnr"], [2, "pausesh"], [3, "pausebrd"], [4, "pause2"], [6, "pause2"]])(
    "a roll of %i out of seven plays %s", (value, name) => {
      start((value + 0.5) / 7);
      stand(150);
      expect(clip).toBe(name);
      clipEnds();
      expect(clip).toBe("pause1");
    });

  it.each([[0, "chturnl"], [1, "chturnr"], [2, "cpause2"], [4, "cpause2"]])(
    "a beast's roll of %i out of five plays %s", (value, name) => {
      host.setSimple();
      start((value + 0.5) / 5);
      stand(150);
      expect(clip).toBe(name);
    });

  it("waits a minute at first, then 15 seconds or more, and not in conversation", () => {
    start(0);
    stand(59);
    expect(clip).toBe("pause1");
    mockMode = EngineMode.DIALOG;
    stand(2);
    expect(clip).toBe("pause1");
    mockMode = EngineMode.INGAME;
    stand(0);
    expect(clip).toBe("hturnl");
    clipEnds();
    stand(14);
    expect(clip).toBe("pause1");
    stand(1);
    expect(clip).toBe("hturnl");
  });

  it("starts over when something else is going on", () => {
    start(0);
    stand(59);
    pose(S.MEDITATE);
    stand(1);
    host.animationState.index = S.PAUSE;
    host.animationState.next = undefined;
    pose(S.PAUSE);
    stand(59);
    expect(clip).toBe("pause1");
  });
});

describe("a body swapped for another kind", () => {
  it("idles in the new body's own pose, both ways", () => {
    pose(S.PAUSE);
    host.swapBody(true);
    expect(clip).toBe("cpause1");
    host.swapBody(false);
    expect(clip).toBe("pause1");
  });

  it("drops a one-shot the new body doesn't have", () => {
    host.animationService.playTwoDAAnimation({ name: "g1z1", ...once });
    frames();
    expect(clip).toBe("g1z1");
    host.swapBody(true);
    expect(clip).toBe("cpause1");
  });

  it("stands when the new body has no version of the pose", () => {
    pose(S.MEDITATE);
    clipEnds();
    expect(clip).toBe("meditate");
    host.swapBody(true);
    expect(clip).toBe("cpause1");
  });

  it("keeps a pose the new body has", () => {
    pose(S.MEDITATE);
    clipEnds();
    host.swapBody(false);
    expect(played).toEqual(["meditate"]);
  });
});

describe("landing after being thrown", () => {
  const land = () => {
    host.animationState = { index: S.PRONE, animation: { ...TABLE_FALL, dialog: "1" }, started: false, speed: 1 };
    played = [];
    frames();
    return played;
  };
  const TABLE_FALL = { name: "g1y1", looping: "0", fireforget: "1" };
  afterEach(() => setMultiplayerRole("single"));

  it("is shown on a guest, whom the host tells which clip to play", () => {
    setMultiplayerRole("guest");
    expect(land()).toEqual(["g1y1"]);
  });

  it("is left to the throw itself anywhere else", () => {
    expect(land()).toEqual([]);
  });
});

describe("someone the host says is held", () => {
  it("keeps the pose the host picked, even in a fight", () => {
    host.combatData.combatState = true;
    pose(S.PAUSE);
    host.heldByHost = true;
    played = [];
    host.animationService.promoteIdleCombatAnimation();
    expect(host.animationState.index).toBe(S.PAUSE);
    host.heldByHost = false;
    host.animationService.promoteIdleCombatAnimation();
    expect(host.animationState.index).toBe(S.READY);
  });

  it("stays down until the host lets them up", () => {
    host.isKnockedDown = () => false;
    host.isDebilitated = () => true;
    host.heldByHost = true;
    pose(S.KNOCKED_DOWN);
    clipEnds();
    expect(host.animationState.index).toBe(S.KNOCKED_DOWN);
    host.heldByHost = false;
    clipEnds();
    expect(host.animationState.index).not.toBe(S.KNOCKED_DOWN);
  });
});
