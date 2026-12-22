import { Vector3 } from "@math";
import type { Area } from "@engine/module/area/Area";
import { degreesFromYaw, yawFromDegrees } from "@engine/movement/facing";

/**
 * EngineLocation class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file EngineLocation.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export default class EngineLocation {
  position: Vector3;
  rotation: Vector3;
  area?: Area;
  facing: number;

  constructor(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, area?: Area){
    this.position = new Vector3(x, y, z);
    this.rotation = new Vector3(rx, ry, rz);
    this.area = area;
    this.updateFacing();
  }

  getPosition(){
    return this.position;
  }

  setPosition(x = 0, y = 0, z = 0){
    this.position.set(x, y, z);
  }

  getRotation(){
    return this.rotation;
  }

  setRotation(rx = 0, ry = 0, rz = 0){
    this.rotation.set(rx, ry, rz);
    this.updateFacing();
  }

  //Set rotation from bearing in degrees counter-clockwise from east
  setBearing( bearing = 0 ){
    this.setFacing(yawFromDegrees(bearing));
  }

  //Bearing is facing in degrees counter-clockwise from east, [0, 360)
  getBearing(){
    return degreesFromYaw(this.facing);
  }

  //Set the facing value and then update the rotation values
  // Orientation vector matches creature forward: (-sin(θ), cos(θ)).
  setFacing( facing = 0 ){
    this.facing = facing;
    this.rotation.x = -Math.sin(facing);
    this.rotation.y = Math.cos(facing);
    this.rotation.z = 0;
  }

  //Bearing is facing in radians
  getFacing(){
    return this.facing;
  }

  //Use the rotation values to update the facing value
  // Yaw: atan2(-x, y) — matches Creature loadPlayer facing.
  updateFacing(){
    this.facing = -Math.atan2(this.rotation.x, this.rotation.y);
  }

  getArea(){
    return this.area;
  }

  setArea(area: Area){
    this.area = area;
  }

  //HACK
  getModel(){
    return this;
  }

}
