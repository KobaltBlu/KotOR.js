/**
 * How long a bark stays up, and where its voice comes from.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/gui', () => ({ GameMenu: class { bVisible = false; close(){ this.bVisible = false; } hide(){ this.bVisible = false; } show(){ this.bVisible = true; } update(){} }, commitGuiTransform(){} }));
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
    pauseCurrentSound = jest.fn();
    resumeCurrentSound(){ return this.currentSound = { ...this.currentSound, resumed: true }; }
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

let minimap = true;

/** Left, top, width and height on an 800x600 screen. */
function box(menu: any){
  const { extent, widget } = menu.tGuiPanel;
  return [widget.position.x + 400 - extent.width / 2, 300 - widget.position.y - extent.height / 2, extent.width, extent.height];
}

function bubble(){
  const menu = Object.create(InGameBark.prototype) as any;
  menu.barkAudioGeneration = 0;
  menu.gameStringParse = (text: string) => text;
  menu.scale = 1;
  let text = '';
  // Ten pixels a letter, twenty a row.
  menu.LBL_BARKTEXT = {
    extent: { width: 452, height: 108 }, textSize: new Vector3(), widget: { position: new Vector3() },
    setText(value: string){ text = value; }, getText: () => text, placeText(){},
    updateTextGeometry(){ this.textSize.y = Math.ceil(text.length * 10 / this.extent.width) * 20; },
    addEventListener: jest.fn(),
  };
  menu.tGuiPanel = {
    extent: { left: 48, top: 140, width: 462, height: 118 }, resizeControl(){},
    widget: { position: new Vector3() },
  };
  menu.rememberLayout();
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
    MenuManager: { InGameOverlay: { LBL_MAPBORDER: { isVisible: () => minimap } } },
  });
  minimap = true;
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

  it('waits behind an open menu and comes back with its voice', async () => {
    const node: any = { stop(){} };
    play = async () => node;
    const menu = bubble();
    menu.bark(line('Hi', 'n_vo'));
    menu.pause();
    await settle();
    expect(menu.bVisible).toBe(false);
    expect(emitters[0].pauseCurrentSound).toHaveBeenCalledTimes(2);
    menu.resume();
    expect(menu.bVisible).toBe(true);
    expect(menu.audioNode.resumed).toBe(true);
    menu.update(5);
    expect(menu.currentEntry).toBeDefined();
    menu.audioNode.onended();
    menu.update(0.1);
    expect(menu.currentEntry).toBeUndefined();
  });

  it('does not come back when no bark was held', () => {
    const menu = bubble();
    menu.pause();
    menu.resume();
    expect(menu.bVisible).toBeFalsy();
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

  it('sits at the layout\'s corner, as tall as its text', () => {
    const menu = bubble();
    menu.bark(line('x'.repeat(50)));
    expect(box(menu)).toEqual([48, 140, 462, 50]);
  });

  it('runs the width of the screen while the minimap is off', () => {
    const menu = bubble();
    menu.bark(line('x'.repeat(50)));
    minimap = false;
    menu.update(0.1);
    expect(box(menu)).toEqual([48, 140, 704, 30]);

    // TSL also keeps its right edge 96 pixels in.
    (GameState as any).GameKey = GameEngineType.TSL;
    menu.update(0.1);
    expect(box(menu)).toEqual([48, 140, 656, 30]);
  });

  it('takes a script\'s left and top one by one, and narrows to fit', () => {
    (GameState as any).GameKey = GameEngineType.TSL;
    const menu = bubble();
    menu.bark(line('Hi'), -1, 300);
    expect(box(menu)).toEqual([48, 300, 462, 30]);
    menu.bark(line('Hi'), 400, -1);
    expect(box(menu)).toEqual([400, 140, 304, 30]);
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
