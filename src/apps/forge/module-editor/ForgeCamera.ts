import { ForgeGameObject } from "@apps/forge/module-editor/ForgeGameObject";
import * as KotOR from "@apps/forge/KotOR";
import { MathUtils, Matrix4, Quaternion, Vector3 } from "@math";
import {
  cameraOrientationFromYaw,
  setCameraOrientationFromYaw,
  yawFromCameraOrientation,
} from "@apps/forge/helpers/cameraOrientation";

/** The lens box: drawn and picked around the camera at its height. */
const CAMERA_HELPER_SHAPE: KotOR.MarkerShape = { kind: 'box', x: 0.5, y: 0.5, z: 0.5 };
const _lensLocal = new Matrix4();
const _lens = new Vector3();
const _invTurn = new Quaternion();

export class ForgeCamera extends ForgeGameObject {
  aspectRatio: number = 1;
  cameraID: number = -1;
  fov: number = 45;
  height: number = 0;
  micRange: number = 0;
  pitch: number = 90;

  /** GIT Orientation (yaw-only). Not the container display quaternion. */
  orientation: Quaternion = cameraOrientationFromYaw(0);

  /** The authored camera; the viewport draws its frustum (see UI3DRenderer.attachCamera). */
  perspectiveCamera: KotOR.Gpu.PerspectiveCamera;

  constructor(){
    super();
    this.aspectRatio = 1920 / 1080;
    this.addEventListener('onPropertyChange', this.onPropertyChange.bind(this));
  }
  
  getEditorName(): string {
    return `Camera ${this.cameraID}`;
  }

  /**
   * Compose container display pose from authored Pitch + Orientation (YZX).
   * Does not bake pitch into Orientation.
   */
  applyEditorPose(): void {
    this.rotation.reorder('YZX');
    this.rotation.x = MathUtils.degToRad(this.pitch);
    this.rotation.y = 0;
    this.rotation.z = yawFromCameraOrientation(this.orientation);
    // Object3D keeps quaternion in sync from Euler; do not setFromEuler back
    // onto the aliased container quaternion (can flip equivalent Eulers).

    if(this.perspectiveCamera){
      this.perspectiveCamera.position.copy(this.lensLocalOffset());
      this.perspectiveCamera.rotation.set(0, 0, 0);
      this.perspectiveCamera.updateMatrix();
    }
    this.updateLensHelper();
    this.updateBoundingBox();
  }

  /**
   * The game puts the lens Height straight up from Position, whatever the
   * camera's heading and tilt. The lens is a child of the turned container,
   * so that offset is given in the container's own axes.
   */
  lensLocalOffset(out: Vector3 = new Vector3()): Vector3 {
    _invTurn.setFromEuler(this.rotation).invert();
    return out.set(0, 0, this.height || 0).applyQuaternion(_invTurn);
  }

  private updateLensHelper(): void {
    const lens = this.lensLocalOffset(_lens);
    this.setHelperBounds('camera-helper', [lens.x - 0.25, lens.y - 0.25, lens.z - 0.25], [lens.x + 0.25, lens.y + 0.25, lens.z + 0.25]);
  }

  /**
   * After the rotate gizmo mutates container Euler, split back into Pitch + Orientation.
   */
  syncAuthoredFieldsFromDisplayPose(): void {
    this.rotation.reorder('YZX');
    this.pitch = MathUtils.radToDeg(this.rotation.x);
    setCameraOrientationFromYaw(this.orientation, this.rotation.z);
    this.applyEditorPose();
  }

  onPropertyChange(property: string, _value: any, _old: any): void {
    if(property === 'pitch' || property === 'orientation' || property === 'height'){
      this.applyEditorPose();
    }
  }

  async load(){
    if(this.cameraID === -1 && this.area){
      this.cameraID = this.area.getNextCameraId();
    }

    if(this.perspectiveCamera){
      this.perspectiveCamera.removeFromParent();
      this.context?.detachCamera?.(this.perspectiveCamera);
    }

    this.applyEditorPose();

    // Child camera stays local so gizmo moves on the container are not doubled.
    this.perspectiveCamera = new KotOR.Gpu.PerspectiveCamera(this.fov, this.aspectRatio, 0.1, 100);
    this.perspectiveCamera.position.copy(this.lensLocalOffset());
    this.perspectiveCamera.rotation.set(0, 0, 0);
    this.perspectiveCamera.updateMatrix();
    this.perspectiveCamera.userData.forgeGameObject = this;

    this.container.add(this.perspectiveCamera);
    // Selection framing and picking use a small box around the lens.
    this.updateLensHelper();
    this.context?.attachCamera?.(this.perspectiveCamera);
    this.updateBoundingBox();
  }

  /** A wireframe box around the lens (the frustum is drawn as editor lines); picking it selects the camera. */
  gpuMarkers(): KotOR.ForgeMarker[] {
    this.container.updateWorldMatrix(true, false);
    const marker = this.helperMarker('camera-helper', CAMERA_HELPER_SHAPE, 0xffaa00, _lensLocal.makeTranslation(this.lensLocalOffset(_lens).x, _lens.y, _lens.z));
    return marker ? [marker] : [];
  }

  getGITInstance(): KotOR.GFFStruct {
    const instance = new KotOR.GFFStruct(14);
    instance.addField(new KotOR.GFFField(KotOR.GFFDataType.INT, 'CameraID', this.cameraID));
    instance.addField(new KotOR.GFFField(KotOR.GFFDataType.FLOAT, 'FieldOfView', this.fov));
    instance.addField(new KotOR.GFFField(KotOR.GFFDataType.FLOAT, 'Height', this.height));
    instance.addField(new KotOR.GFFField(KotOR.GFFDataType.FLOAT, 'MicRange', this.micRange));
    instance.addField(new KotOR.GFFField(KotOR.GFFDataType.ORIENTATION, 'Orientation', this.orientation));
    instance.addField(new KotOR.GFFField(KotOR.GFFDataType.FLOAT, 'Pitch', this.pitch));
    instance.addField(new KotOR.GFFField(KotOR.GFFDataType.VECTOR, 'Position', this.position));
    return instance;
  }

  setGITInstance(strt: KotOR.GFFStruct){
    this.cameraID = (strt.getFieldByLabel('CameraID')?.getValue() ?? this.cameraID) as number;
    this.fov = (strt.getFieldByLabel('FieldOfView')?.getValue() ?? this.fov) as number;
    this.height = (strt.getFieldByLabel('Height')?.getValue() ?? this.height) as number;
    this.micRange = (strt.getFieldByLabel('MicRange')?.getValue() ?? this.micRange) as number;
    this.orientation.copy((strt.getFieldByLabel('Orientation')?.getOrientation() ?? this.orientation) as Quaternion);
    this.pitch = (strt.getFieldByLabel('Pitch')?.getValue() ?? this.pitch) as number;
    this.position.copy((strt.getFieldByLabel('Position')?.getVector() ?? this.position) as Vector3);
    this.applyEditorPose();
  }

  /** Sidebar helper: facing yaw in degrees from authored Orientation. */
  getFacingYawDegrees(): number {
    return MathUtils.radToDeg(yawFromCameraOrientation(this.orientation));
  }

  setFacingYawDegrees(degrees: number): void {
    setCameraOrientationFromYaw(this.orientation, MathUtils.degToRad(degrees));
    this.applyEditorPose();
  }

}
