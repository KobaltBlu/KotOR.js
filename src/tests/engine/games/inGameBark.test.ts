/**
 * How long a bark stays up, and where its voice comes from.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/gui', () => ({ GameMenu: class { close(){} show(){} update(){} }, commitGuiTransform(){} }));
jest.mock('@engine/audio/AudioEngine', () => ({ AudioEngine: { GetAudioEngine: () => ({}) } }));
const emitters: any[] = [];
let play: (resref: string) => Promise<any>;
jest.mock('@engine/audio/AudioEmitter', () => ({
  AudioEmitter: class {
    currentSound: any;
    constructor(){ emitters.push(this); }
    setPriorityGroupId = jest.fn();
    setVolume = jest.fn();
    setPosition = jest.fn();
    load = jest.fn();
    destroy = jest.fn();
    async playStreamWave(resref: string){ return this.currentSound = await play(resref); }
  },
}));

import { Vector3 } from '@math';
import { GameState } from '@engine/runtime/GameState';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { AudioEmitterType } from '@core/enums/audio/AudioEmitterType';
import { InGameBark } from '@engine/games/kotor/menu/InGameBark';

const leader = { position: new Vector3() };
const speaker = { position: new Vector3(3, 0, 0), destroyed: false } as any;

function bubble(){
  const menu = Object.create(InGameBark.prototype) as any;
  menu.barkAudioGeneration = 0;
  menu.gameStringParse = (text: string) => text;
  menu.LBL_BARKTEXT = { setText(){}, text: { geometry: {} } };
  menu.tGuiPanel = {
    extent: { width: 100, height: 0 }, resizeControl(){},
    widget: { position: { x: 0, y: 0 }, updateMatrix(){}, updateMatrixWorld(){}, children: [] },
  };
  return menu;
}

function line(text: string, sound = ''){
  return { text, getOwnText: () => text, getBarkSoundResRef: () => sound, loadLIP: jest.fn(), resetLIP: jest.fn() } as any;
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

beforeEach(() => {
  emitters.length = 0;
  play = async () => undefined;
  leader.position.set(0, 0, 0);
  speaker.position.set(3, 0, 0);
  speaker.destroyed = false;
  Object.assign(GameState as any, {
    GameKey: GameEngineType.KOTOR,
    PartyManager: { party: [leader] },
    ResolutionManager: { getViewportWidth: () => 800, getViewportHeight: () => 600 },
  });
});

describe('bark bubble', () => {
  it('leaves a silent line up for its reading time', () => {
    const menu = bubble();
    menu.bark(line('x'.repeat(50)));
    menu.update(6.4);
    expect(menu.currentEntry).toBeDefined();
    menu.update(0.2);
    expect(menu.currentEntry).toBeUndefined();
  });

  it('stays until the voice ends, however long that takes', async () => {
    const node: any = { stop(){} };
    play = async () => node;
    const menu = bubble();
    menu.bark(line('Hi', 'n_vo'));
    await settle();
    menu.update(30);
    expect(menu.currentEntry).toBeDefined();
    node.onended();
    menu.update(0.1);
    expect(menu.currentEntry).toBeUndefined();
  });

  it('counts the time a missing voice took to fail', async () => {
    const menu = bubble();
    menu.bark(line('x'.repeat(10), 'n_missing'));
    menu.update(2);
    await settle();
    menu.update(0.2);
    expect(menu.currentEntry).toBeUndefined();
  });

  it('closes when the leader is 6 metres away or the speaker is gone', () => {
    const menu = bubble();
    menu.bark(line('Hello there'), -1, -1, { speaker });
    leader.position.set(-2.9, 0, 0);
    menu.update(0.1);
    expect(menu.currentEntry).toBeDefined();
    leader.position.set(-3, 0, 0);
    menu.update(0.1);
    expect(menu.currentEntry).toBeUndefined();

    leader.position.set(0, 0, 0);
    menu.bark(line('Hello there'), -1, -1, { speaker });
    speaker.destroyed = true;
    menu.update(0.1);
    expect(menu.currentEntry).toBeUndefined();
  });

  it('keeps to no range when told to, or without a speaker', () => {
    leader.position.set(-50, 0, 0);
    const menu = bubble();
    menu.bark(line('Hello there'), -1, -1, { speaker, ignoreRange: true });
    menu.update(0.1);
    expect(menu.currentEntry).toBeDefined();
    menu.bark(line('Hello there'));
    menu.update(0.1);
    expect(menu.currentEntry).toBeDefined();
  });

  it('plays the voice where the speaker stands, half a metre up in TSL', () => {
    const menu = bubble();
    menu.bark(line('Hi', 'n_vo'), -1, -1, { speaker });
    expect(emitters[0].type).toBe(AudioEmitterType.POSITIONAL);
    expect(emitters[0].setPosition).toHaveBeenCalledWith(3, 0, 0);

    (GameState as any).GameKey = GameEngineType.TSL;
    menu.bark(line('Hi', 'n_vo'), -1, -1, { speaker });
    expect(emitters[0].destroy).toHaveBeenCalled();
    expect(emitters[1].setPosition).toHaveBeenCalledWith(3, 0, 0.5);

    menu.bark(line('Hi', 'n_vo'));
    expect(emitters[2].type).toBe(AudioEmitterType.GLOBAL);
    expect(emitters[2].setPosition).not.toHaveBeenCalled();
  });
});
