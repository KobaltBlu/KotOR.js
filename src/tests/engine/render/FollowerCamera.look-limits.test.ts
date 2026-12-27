/**
 * How far the view tilts, in each game, and what turns it in a fight.
 * @jest-environment node
 */
import '@engine/module';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { MathUtils, Vector3 } from '@math';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { ClientCameraMode } from '@engine/enums/engine/ClientCameraMode';
import { FollowerCamera } from '@engine/render/FollowerCamera';
import { GameState } from '@engine/runtime/GameState';
import { Mouse } from '@engine/controls/Mouse';

const gs = GameState as any;
const TSL_DEFAULT = { distance: '3.2', pitch: '83', height: '0.45', tiltup: '10', tiltdown: '-10', tiltspeed: '30',
  fl_pc_tiltspeed: '100', fl_pc_rotatespeed: '180', fl_lookup: '15', fl_lookdown: '20' };
const K1_DEFAULT = { distance: '3.2', pitch: '83', height: '0.45', tiltup: '0', tiltdown: '0', tiltspeed: '30',
  fl_tiltspeed: '12', fl_rotatespeed: '25', fl_lookup: '15', fl_lookdown: '20' };
const pitch = () => MathUtils.radToDeg(FollowerCamera.pitch);
const look = (dy: number, times = 60) => {
  for(let i = 0; i < times; i++) FollowerCamera.applyMouseLookDelta(0, dy, 5);
};
const wait = (seconds: number) => {
  for(let t = 0; t < seconds; t += 0.05) (FollowerCamera as any).narrowMouseLookTilt(0.05);
};

function use(game: GameEngineType, style: object){
  gs.GameKey = game;
  gs.clientCameraMode = ClientCameraMode.ON_A_STICK;
  gs.TwoDAManager = { datatables: new Map([['camerastyle', { rows: { 0: style, 8: { pitch: '76', tiltup: '0', tiltdown: '0' } } }]]) };
  FollowerCamera.setCameraStyle(style);
}

describe('the view\'s tilt', () => {
  beforeEach(() => { gs.iniConfig = undefined; });
  afterEach(() => {
    Mouse.leftDown = false;
    jest.restoreAllMocks();
  });

  it('is the style\'s own angle in the first game, and the mouse leaves it', () => {
    use(GameEngineType.KOTOR, K1_DEFAULT);
    expect(pitch()).toBeCloseTo(83, 4);
    look(-50);
    expect(pitch()).toBeCloseTo(83, 4);
  });

  it('comes from the tilt columns in the second game, and the mouse looks up and down', () => {
    use(GameEngineType.TSL, TSL_DEFAULT);
    expect(pitch()).toBeCloseTo(80, 4);
    look(-50);
    expect(pitch()).toBeCloseTo(110, 4);
    look(50);
    expect(pitch()).toBeCloseTo(75, 4);
    wait(1);
    expect(pitch()).toBeCloseTo(80, 4);
  });

  it('levels in the second game while both mouse buttons are held', () => {
    use(GameEngineType.TSL, TSL_DEFAULT);
    jest.spyOn(Mouse, 'isCameraHoldDesired').mockReturnValue(true);
    look(-50);
    wait(1);
    expect(pitch()).toBeCloseTo(110, 4);
    Mouse.leftDown = true;
    wait(1);
    expect(pitch()).toBeCloseTo(80, 4);
    look(-50);
    expect(pitch()).toBeCloseTo(80, 4);
    Mouse.leftDown = false;
    look(-50);
    expect(pitch()).toBeCloseTo(110, 4);
  });

  it('is level in the second game for a style without tilt', () => {
    use(GameEngineType.TSL, { ...TSL_DEFAULT, tiltup: '0', tiltdown: '0' });
    expect(pitch()).toBeCloseTo(90, 4);
  });

  it('does not change with the mouse in a fight, which still turns the camera', () => {
    use(GameEngineType.TSL, TSL_DEFAULT);
    gs.clientCameraMode = ClientCameraMode.COMBAT;
    FollowerCamera.applyCombatStyleRow();
    expect(pitch()).toBeCloseTo(76, 4);
    look(-50);
    expect(pitch()).toBeCloseTo(76, 4);
    const facing = FollowerCamera.facing;
    FollowerCamera.applyMouseLookDelta(50, 0, 5);
    expect(FollowerCamera.facing).not.toBeCloseTo(facing, 4);
  });

  it('uses each game\'s own free look speeds', () => {
    use(GameEngineType.TSL, TSL_DEFAULT);
    expect([FollowerCamera.flTiltSpeed, FollowerCamera.flRotateSpeed]).toEqual([100, 180]);
    use(GameEngineType.KOTOR, K1_DEFAULT);
    expect([FollowerCamera.flTiltSpeed, FollowerCamera.flRotateSpeed]).toEqual([12, 25]);
  });
});

describe('the camera in a fight', () => {
  it('stays where the player turned it while the target moves', () => {
    use(GameEngineType.KOTOR, K1_DEFAULT);
    const target = { position: new Vector3(0, 5, 0) };
    const leader: any = { position: new Vector3(), getFacing: () => 0, combatData: { lastAttackTarget: target } };
    gs.PartyManager = { getCurrentPlayer: () => leader, party: [leader] };
    gs.clientCameraMode = ClientCameraMode.COMBAT;
    gs.CameraDebugZoom = 1;
    FollowerCamera.speed = 0;
    FollowerCamera.facing = 1;
    const area: any = { rooms: [], doors: [], creatures: [] };
    for(let i = 0; i < 20; i++){
      target.position.x += 1;
      FollowerCamera.update(0.05, area);
    }
    expect(FollowerCamera.facing).toBeCloseTo(1, 5);
  });
});
