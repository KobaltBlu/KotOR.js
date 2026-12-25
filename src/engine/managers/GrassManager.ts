import { Vector2, Vector3 } from "@math";
import { GameState } from "@engine/runtime/GameState";
import { GrassTrampleField } from "@engine/managers/grass/GrassTrampleField";

type TrampleBody = {
  position: Vector3;
  area?: unknown;
  isDead?: () => boolean;
  getHitRadius?: () => number;
  getPersonalSpace?: () => number;
};

/**
 * Scene-level grass state: the trample field creatures press into the grass.
 * The WebGPU renderer grows and draws the blades and reads the field's pixels.
 */
export class GrassManager {
  context: any;
  private _camPos = new Vector3();
  private static _instance: GrassManager | null = null;

  /** Persistent trample field shared by every room's grass. */
  readonly trample = new GrassTrampleField();
  /** Whether any room drawn has grass (the renderer says each frame): with none, nothing reads the trample field. */
  grown = true;
  private readonly lastBodyPos = new WeakMap<object, Vector2>();

  init(context: any): void {
    this.context = context;
  }

  clear(): void {
    this.trample.clear();
  }

  /** Per-frame trample simulation around the camera. */
  update(delta: number = 0): void {
    if(!this.grown){
      if(this.trample.activeCount) this.trample.clear();
      return;
    }
    const cam = GameState.currentCamera;
    if(cam){
      cam.getWorldPosition(this._camPos);
    }else{
      this._camPos.copy(GameState.currentCameraPosition || this._camPos);
    }
    this.updateTrample(delta);
  }

  private updateTrample(delta: number): void {
    const field = this.trample;
    field.setFocus(this._camPos.x, this._camPos.y);

    // Paused: keep the window on the camera but don't stamp or simulate.
    if(!(delta > 0)){
      field.update(0);
      return;
    }

    const area = GameState.module?.area as any;
    const bodies = new Set<TrampleBody>();
    const creatures: TrampleBody[] | undefined = area?.creatures;
    if(creatures){
      for(let i = 0; i < creatures.length; i++) bodies.add(creatures[i]);
    }
    const party: TrampleBody[] | undefined = (GameState.PartyManager as any)?.party;
    if(party){
      for(let i = 0; i < party.length; i++) bodies.add(party[i]);
    }

    const dt = Math.max(delta, 1e-4);
    for(const body of bodies){
      if(!body?.position) continue;
      if(area && body.area && body.area !== area) continue;
      const pos = body.position;
      let last = this.lastBodyPos.get(body);
      if(!last){
        last = new Vector2(pos.x, pos.y);
        this.lastBodyPos.set(body, last);
      }
      let vx = (pos.x - last.x) / dt;
      let vy = (pos.y - last.y) / dt;
      // Teleports / spawns are not footsteps.
      if(vx * vx + vy * vy > 30 * 30){
        vx = 0;
        vy = 0;
      }
      last.set(pos.x, pos.y);

      const dead = body.isDead?.() === true;
      const radius = this.bodyFootprint(body) * (dead ? 1.4 : 1);
      // Moving feet press hard; standing bodies still flatten what's under them.
      const speed = Math.hypot(vx, vy);
      const weight = dead ? 0.95 : Math.min(1, 0.7 + speed * 0.15);
      field.stamp(pos.x, pos.y, radius, vx, vy, weight, delta);
    }

    field.update(delta);
  }

  private bodyFootprint(body: TrampleBody): number {
    let r = 0.5;
    try{
      const hit = body.getHitRadius?.();
      const personal = body.getPersonalSpace?.();
      r = Math.max(typeof hit === "number" ? hit : 0, typeof personal === "number" ? personal : 0, 0.3);
    }catch(_e){
      r = 0.5;
    }
    // Legs and body part grass well beyond the collision radius.
    return Math.min(Math.max(r * 2.2, 0.7), 3.5);
  }

  static setInstance(manager: GrassManager): void {
    GrassManager._instance = manager;
  }

  static getInstance(): GrassManager | null {
    return GrassManager._instance;
  }
}
