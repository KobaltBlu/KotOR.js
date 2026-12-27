/**
 * PlayRoomAnimation adds a clip to those already looping in KotOR; in TSL the
 * new one stops the rest, the room's own loops too.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const gameState: any = {};
jest.mock('@engine/runtime/GameState', () => ({ GameState: gameState }));

import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { AreaRoom } from '@engine/module/area/AreaRoom';
import { OdysseyModelAnimation } from '@engine/odyssey';
import { OdysseyModelAnimationManager } from '@engine/odyssey/OdysseyModelAnimationManager';
import { playRoomScriptClips } from '@engine/render/gpu/gpuRoomAnimation';

const clip = (name: string) => Object.assign(Object.create(OdysseyModelAnimation.prototype), {
  type: 'OdysseyModelAnimation', name, length: 5, transition: 0, events: [], nodes: [],
});

function scene(){
  const model: any = { animLoops: ['animloop01'], played: [] as string[] };
  model.animationManager = new OdysseyModelAnimationManager(model);
  model.playOverlay = (name: string) => { model.played.push(name); model.animationManager.playOverlayAnimation(clip(name), undefined, { loop: true, elapsed: 0 }); return true; };
  model.stopOverlay = () => model.animationManager.stopOverlayAnimation();
  const room: any = Object.create(AreaRoom.prototype);
  room.model = { getAnimation: () => ({}) };
  const play = (index: number) => {
    room.playScriptAnimation(index);
    for(let frame = 0; frame < 3; frame++) playRoomScriptClips(model, room.scriptAnimations, gameState.GameKey === GameEngineType.TSL);
    return model.animationManager.runs.map((run: any) => run.animation.name);
  };
  return { model, play };
}

describe('scripted room animations', () => {
  beforeEach(() => { gameState.GameKey = GameEngineType.KOTOR; });

  it('run together in KotOR, the newest on top', () => {
    const { model, play } = scene();
    expect(play(1)).toEqual(['scriptloop01']);
    expect(play(2)).toEqual(['scriptloop01', 'scriptloop02']);
    expect(play(1)).toEqual(['scriptloop02', 'scriptloop01']);
    expect(model.played).toEqual(['scriptloop01', 'scriptloop02']);
    expect(model.animLoops).toEqual(['animloop01']);
  });

  it('run alone in TSL', () => {
    gameState.GameKey = GameEngineType.TSL;
    const { model, play } = scene();
    play(1);
    expect(play(2)).toEqual(['scriptloop02']);
    expect(model.animLoops).toEqual([]);
  });

  it('settle however many a script starts', () => {
    const { model, play } = scene();
    for(let index = 1; index <= 12; index++) play(index);
    expect(model.played).toHaveLength(12);
  });
});
