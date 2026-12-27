import { GameState } from "@engine/runtime/GameState";
import { AreaMap, Waypoint } from "@engine/module";
import { OdysseyTexture } from "@engine/render/odyssey/OdysseyTexture";
import type { GUIControl, GUILabel } from "@engine/gui";
import { MapNorthAxis } from "@core/enums/engine/MapNorthAxis";
import { MapMode } from "@core/enums/engine/MapMode";
import { Box2, Color, Vector2, Vector3 } from "@math";
import { TextureLoader } from "@engine/loaders";
import { asExtentInt, truncDiv } from "@engine/gui/GUICoord";
import { commitGuiTransform, flushGuiMatrices, freezeGuiObject } from "@engine/gui/guiMatrix";
import { RenderPerfStats } from "@engine/render/RenderPerfStats";
import { GUI_MASK_PREFIX, GUI_RENDER_TARGETS, GUI_RENDER_TARGET_PREFIX, type GUIMask, type GUISprite } from "@engine/gui/GUIDrawState";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { ApplicationProfile } from "@core/utility/ApplicationProfile";
import { GUIGroup, GUINode } from "@engine/gui/GUINode";

const FOG_SIZE = 64;
const FOG_SIZE_HALF = FOG_SIZE/2;

/**
 * LBL_MapView class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file LBL_MapView.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
const UNIT_RECT = { minX: -0.5, maxX: 0.5, minY: -0.5, maxY: 0.5 };
const NO_FOG = new Uint8Array(1);

export class LBL_MapView {
  private static nextId = 0;
  /** Renderers that draw the view natively find it by its texture name. */
  readonly textureName: string = `${GUI_RENDER_TARGET_PREFIX}mapview_${LBL_MapView.nextId}`;
  readonly guiTargetKind = '2d';
  /** Renderer-neutral draw records for the map art, fog, arrow and markers. */
  private readonly mapSprite: GUISprite = { texture: null, color: { r: 1, g: 1, b: 1 }, opacity: 1, ...UNIT_RECT };
  private readonly fogSprite: GUISprite = { texture: 'blackdot', color: { r: 1, g: 1, b: 1 }, opacity: 1, ...UNIT_RECT, mask: null, tileX: 1, tileY: 1 };
  private readonly arrowSprite: GUISprite = { texture: 'mm_barrow', color: { r: 1, g: 1, b: 1 }, opacity: 1, ...UNIT_RECT };
  private readonly fogMask: GUIMask;

  LBL_MAPVIEW: GUILabel;
  control: GUIControl;

  width: number = 120;
  height: number = 120;

  arrowSize: number = 32;

  mode: MapMode = MapMode.MINIMAP;

  /** The view's draw tree: plain nodes carrying {@link GUISprite} records. */
  scene: GUINode;
  /** An orthographic view: extents around a pan position, in map pixels. */
  camera: { left: number; right: number; top: number; bottom: number; position: Vector3 };
  clearColor: Color;
  currentCamera: LBL_MapView['camera'];

  mapGroup: GUIGroup = new GUIGroup();
  mapPlane: GUINode;
  fogPlane: GUINode;
  arrowPlane: GUINode;
  mapNotes: GUINode[] = [];
  fogGroup: GUIGroup = new GUIGroup();
  partyGroup: GUIGroup = new GUIGroup();

  mapTexture: OdysseyTexture;
  fogTexture: OdysseyTexture;
  noteTexture: OdysseyTexture;
  pmTexture: OdysseyTexture;

  arrowTexture: OdysseyTexture;

  areaMap: AreaMap;
  visible: boolean;

  position: Vector3 = new Vector3(0, 0, 0);
  arrowAngle: number = 0;

  mapNoteSize = 32;
  mapNodeHoverScale = 0.75;
  mapNoteDefaultScale = 0.5;
  mapNoteSelected: Waypoint;
  bounds: Box2 = new Box2();

  _mapCoordinates: Vector2 = new Vector2(0, 0);
  mousePosition: Vector2 = new Vector2(0, 0);

  /** Skip RTT when nothing visible changed. */
  private _rttDirty = true;
  private _lastRttPosX = Number.NaN;
  private _lastRttPosY = Number.NaN;
  private _lastRttAngle = Number.NaN;
  private _lastRttPulse = Number.NaN;
  private _lastRttParty0X = Number.NaN;
  private _lastRttParty0Y = Number.NaN;
  private _lastRttParty1X = Number.NaN;
  private _lastRttParty1Y = Number.NaN;
  private _lastCheatReveal = false;
  private _fillBound = false;

  constructor(
    LBL_MAPVIEW: GUILabel,
  ) {
    this.LBL_MAPVIEW = LBL_MAPVIEW;

    this.visible = true;

    this.scene = new GUINode();
    freezeGuiObject(this.scene);
    this.scene.matrixWorldAutoUpdate = false;
    const halfW = truncDiv(asExtentInt(this.width), 2);
    const halfH = truncDiv(asExtentInt(this.height), 2);
    this.camera = { left: -halfW, right: halfW, top: halfH, bottom: -halfH, position: new Vector3(0, 0, 100) };

    GUI_RENDER_TARGETS.set(this.textureName, this);
    const view = this;
    this.fogMask = {
      name: `${GUI_MASK_PREFIX}mapfog_${LBL_MapView.nextId++}`,
      get data() { return view.areaMap?.fogAlphaPixelData ?? NO_FOG; },
      get width() { return view.areaMap ? view.areaMap.mapResX + 1 : 1; },
      get height() { return view.areaMap ? view.areaMap.mapResY + 1 : 1; },
      get revision() { return view.areaMap?.fogAlphaRevision ?? -1; },
    };
    GUI_RENDER_TARGETS.set(this.fogMask.name, this.fogMask);
    this.clearColor = new Color(0x000000);

    this.currentCamera = this.camera;

    //MAP
    this.mapPlane = new GUINode();
    this.mapPlane.userData.guiSprite = this.mapSprite;
    this.mapPlane.position.set(0, 0, 0);
    commitGuiTransform(this.mapPlane);
    this.mapGroup.add(this.mapPlane);

    //FOG: blackdot tiles masked by the area's explored-cell alpha.
    this.fogPlane = new GUINode();
    this.fogPlane.userData.guiSprite = this.fogSprite;
    this.fogPlane.position.set(0, 0, 0);
    commitGuiTransform(this.fogPlane);
    this.scene.add(this.fogPlane);

    //ARROW
    this.arrowPlane = new GUINode();
    this.arrowPlane.userData.guiSprite = this.arrowSprite;
    this.arrowPlane.position.set(0, 0, 0);
    this.arrowPlane.scale.set(this.arrowSize, this.arrowSize, 0);
    commitGuiTransform(this.arrowPlane);
    this.scene.add(this.arrowPlane);

    const pmSprite: GUISprite = { texture: 'lbl_mapcircle', color: new Color(0xFF7F50), opacity: 1, ...UNIT_RECT };
    for(let i = 0; i < 2; i++){
      const pmCircle = new GUINode();
      pmCircle.userData.guiSprite = pmSprite;
      pmCircle.scale.set(16, 16, 1);
      commitGuiTransform(pmCircle);
      this.partyGroup.add(pmCircle);
    }
    this.scene.add(this.partyGroup);

    this.scene.add(this.mapGroup);
    this.scene.add(this.fogGroup);

    TextureLoader.Load('blackdot').then((texture: OdysseyTexture) => { this.fogTexture = texture; });
    TextureLoader.Load('mm_barrow').then((texture: OdysseyTexture) => { this.arrowTexture = texture; });
    TextureLoader.Load('whitetarget').then((texture: OdysseyTexture) => { this.noteTexture = texture; });
    TextureLoader.Load('lbl_mapcircle').then((texture: OdysseyTexture) => { this.pmTexture = texture; });
  }

  setControl(control: GUIControl){
    this.control = control;
    if(!this.control) return;

    this.bindFillToControl(false);
    this._rttDirty = true;
  }

  /**
   * Bind this view to the GUI fill slot by name. Clears named FILL so
   * initTextures / TextureLoader cannot race-overwrite the procedural map.
   */
  private bindFillToControl(opaque: boolean){
    if(!this.control){ return; }
    if(this.control.border?.fill){ this.control.border.fill.texture = ''; }
    if(this.control.highlight?.fill){ this.control.highlight.fill.texture = ''; }
    this.control.setFillTarget(this.textureName);
    this.control.setFillColor(1, 1, 1);
    this.control.setFillOpaque(opaque);
    this._fillBound = true;
  }

  private ensureFillBound(){
    if(!this.control){ return; }
    const current = this.control.getFillTexture?.();
    if(!this._fillBound || current?.name !== this.textureName){
      // Keep prior bind mode; do not infer from material.transparent
      // (setFillOpaque no longer toggles that flag — see GUIControl).
      this.bindFillToControl(false);
    }
  }

  setVisible(bVisible: boolean){
    this.visible = bVisible;
    this._rttDirty = true;
  }

  setMode(mode: MapMode){
    this.mode = mode;
    this._rttDirty = true;
  }

  setSize(width = 0, height = 0){
    this.width = Math.max(1, asExtentInt(width));
    this.height = Math.max(1, asExtentInt(height));
    this.updateRatio();
    this._rttDirty = true;
  }

  updateRatio(){
    const halfW = truncDiv(asExtentInt(this.width), 2);
    const halfH = truncDiv(asExtentInt(this.height), 2);
    this.camera.left = -halfW;
    this.camera.right = halfW;
    this.camera.top = halfH;
    this.camera.bottom = -halfH;
  }

  /** MapZoom — only applied to HUD minimap (InitializeMap). */
  getMapZoom(): number {
    if(this.mode != MapMode.MINIMAP || !this.areaMap) return 1;
    return Math.max(1, this.areaMap.mapZoom || 1);
  }

  setTexture(texture: OdysseyTexture){
    this.mapTexture = texture;
    this.mapSprite.texture = this.mapTexture?.name || null;
    this._rttDirty = true;
    if(!this.mapTexture) return;

    this.applyMapPlaneScale();
    this._rttDirty = true;
  }

  applyMapPlaneScale(){
    if(!this.mapTexture) return;

    // Pre-e38afcc1: map art uses native texture size; markers/fog use logical scaleSize.
    const zoom = this.getMapZoom();
    const textureSize = this.getMapTextureSize();
    const scaleSize = this.getMapTextureScaleSize();

    this.mapPlane.scale.set(
      Math.max(1, asExtentInt(textureSize.width / zoom)),
      Math.max(1, asExtentInt(textureSize.height / zoom)),
      1
    );
    this.mapGroup.position.x = truncDiv(asExtentInt(textureSize.width / zoom), 2);
    this.mapGroup.position.y = truncDiv(asExtentInt(textureSize.height / zoom), 2);
    commitGuiTransform(this.mapPlane);
    commitGuiTransform(this.mapGroup);

    this.fogPlane.scale.set(
      Math.max(1, asExtentInt(scaleSize.width)),
      Math.max(1, asExtentInt(scaleSize.height)),
      1
    );
    this.fogPlane.position.z = 5;
    this.fogPlane.position.x = truncDiv(asExtentInt(scaleSize.width), 2);
    this.fogPlane.position.y = truncDiv(asExtentInt(scaleSize.height), 2);
    commitGuiTransform(this.fogPlane);
  }

  setAreaMap(areaMap: AreaMap){
    this.areaMap = areaMap;
    this._rttDirty = true;
    if(!this.areaMap) return;

    this.fogSprite.mask = this.fogMask;
    this.fogSprite.tileX = (this.areaMap.mapResX + 1) / 2;
    this.fogSprite.tileY = (this.areaMap.mapResY + 1) / 2;
    this.applyMapPlaneScale();

    if(this.mode == MapMode.FULLMAP){
      this.areaMap.addEventListener('mapNoteAdded', (note: Waypoint) => {
        const noteMesh = new GUINode();
        noteMesh.userData.guiSprite = { texture: 'whitetarget', color: new Color().copy(this.LBL_MAPVIEW.defaultColor), opacity: 1, ...UNIT_RECT } satisfies GUISprite;
        this.mapNotes.push(noteMesh);
        this.scene.add(noteMesh);
        noteMesh.userData.gameObject = note;

        const scaleSize = this.getMapTextureScaleSize();
        const mapPos = this.areaMap.toMapCoordinates(note.position.x, note.position.y);
        noteMesh.position.set(
          asExtentInt(scaleSize.width * mapPos.x),
          asExtentInt(scaleSize.height * mapPos.y),
          10
        );
        const noteScale = Math.max(1, asExtentInt(this.mapNoteSize * this.mapNoteDefaultScale));
        noteMesh.scale.set(noteScale, noteScale, 1);
        commitGuiTransform(noteMesh);
        if(!this.mapNoteSelected) this.mapNoteSelected = note;
      });

      this.areaMap.addEventListener('mapNoteRemoved', (note: Waypoint) => {
        let i = this.mapNotes.length;
        while(i--){
          const mesh = this.mapNotes[i];
          if(!mesh) continue;

          if(mesh.userData.gameObject == note){
            mesh.removeFromParent();
            this.mapNotes.splice(i, 1);
          }
        }
      });
    }
  }

  updateMousePosition(x: number = 0, y: number = 0){
    if(this.mousePosition.x !== x || this.mousePosition.y !== y){
      this._rttDirty = true;
    }
    this.mousePosition.set(x, y);
  }

  onClick(){
    for(let i = 0, len = this.mapNotes.length; i < len; i++){
      const mesh = this.mapNotes[i];
      const note = mesh.userData.gameObject;
      if(note.mapNoteEnabled && this.areaMap.isMapPositionExplored(note.position.x, note.position.y)){
        const half = truncDiv(asExtentInt(this.mapNoteDefaultScale * this.mapNoteSize), 2);
        const mx = asExtentInt(mesh.position.x);
        const my = asExtentInt(mesh.position.y);
        this.bounds.min.set(mx - half, my - half);
        this.bounds.max.set(mx + half, my + half);
        const px = asExtentInt(this.mousePosition.x);
        const py = asExtentInt(this.mousePosition.y);
        if(px >= this.bounds.min.x && px <= this.bounds.max.x &&
           py >= this.bounds.min.y && py <= this.bounds.max.y){
          this.mapNoteSelected = note;
          return note;
        }
      }
    }
  }

  updateFog(){
    if(!this.areaMap) return;
  }

  render(delta: number = 0){
    if(!this.visible || !this.control || !this.areaMap)
      return;

    // Fog reveal can change alpha even when pose is static — always try reveal,
    // then decide whether the RTT needs a redraw.
    this.areaMap.updateParty(GameState.PartyManager.party);

    const pulse = this.mode == MapMode.FULLMAP ? GameState.MenuManager.pulseOpacity : Number.NaN;
    const cheat = !!GameState.cheatRevealMap;
    if(
      !this._rttDirty &&
      this.position.x === this._lastRttPosX &&
      this.position.y === this._lastRttPosY &&
      this.arrowAngle === this._lastRttAngle &&
      pulse === this._lastRttPulse &&
      cheat === this._lastCheatReveal &&
      !this.partyDirty()
    ){
      return;
    }

    if(!this.currentCamera) this.currentCamera = this.camera;

    this.updateFog();

    const drawn = this.areaMap.available && !!this.mapTexture;
    this.mapGroup.visible = drawn;
    this.partyGroup.visible = drawn;
    if(!drawn){
      this.fogPlane.visible = false;
      this.arrowPlane.visible = false;
      for(const note of this.mapNotes) note.visible = false;
      flushGuiMatrices();
      this.ensureFillBound();
      this._rttDirty = false;
      this.captureRttState();
      return;
    }

    if(this.fogPlane){
      this.fogPlane.visible = !GameState.cheatRevealMap;
    }

    this.applyMapPlaneScale();
    const scaleSize = this.getMapTextureScaleSize();

    // Someone off the map stays at the last place they had on it.
    const leaderPos = this.areaMap.getPartyMapCoordinates(0);
    const mapPos = leaderPos ?? this.areaMap.toMapCoordinates(this.position.x, this.position.y);
    this.currentCamera.position.x = asExtentInt(scaleSize.width * mapPos.x);
    this.currentCamera.position.y = asExtentInt(scaleSize.height * mapPos.y);
    const minX = truncDiv(asExtentInt(this.width), 2);
    const maxX = Math.max(minX, asExtentInt(scaleSize.width) - minX);

    if(this.currentCamera.position.x < minX){
      this.currentCamera.position.x = minX;
    }

    if(this.currentCamera.position.x > maxX){
      this.currentCamera.position.x = maxX;
    }

    const minY = truncDiv(asExtentInt(this.height), 2);
    const maxY = Math.max(minY, asExtentInt(scaleSize.height) - minY);

    if(this.currentCamera.position.y < minY){
      this.currentCamera.position.y = minY;
    }

    if(this.currentCamera.position.y > maxY){
      this.currentCamera.position.y = maxY;
    }

    if(this.arrowPlane){
      this.arrowPlane.visible = !!leaderPos;
      this.arrowPlane.position.set(
        asExtentInt(scaleSize.width * mapPos.x),
        asExtentInt(scaleSize.height * mapPos.y),
        10
      );
      this.arrowPlane.rotation.set(0, 0, this.arrowAngle);
      commitGuiTransform(this.arrowPlane);
      if(this.mode == MapMode.FULLMAP){
        this.arrowSprite.opacity = GameState.MenuManager.pulseOpacity;
      }
    }

    // Draw — companion dots for party[1..] on both minimap and full map
    for(let i = 0; i < 2; i++){
      const pm = GameState.PartyManager.party[i+1];
      const mesh = this.partyGroup.children[i];

      const pos = pm ? this.areaMap.getPartyMapCoordinates(i + 1) : undefined;
      if(pos){
        mesh.visible = true;
        mesh.position.set(
          asExtentInt(scaleSize.width * pos.x),
          asExtentInt(scaleSize.height * pos.y),
          9
        );
        commitGuiTransform(mesh);
      }else{
        mesh.visible = false;
      }
    }

    if(this.mode == MapMode.FULLMAP){
      for(let i = 0, len = this.mapNotes.length; i < len; i++){
        const mesh = this.mapNotes[i];
        const color = (mesh.userData.guiSprite as GUISprite).color as Color;
        const note = mesh.userData.gameObject;
        mesh.visible = note.mapNoteEnabled;
        if(this.areaMap.isMapPositionExplored(note.position.x, note.position.y)){
          const half = truncDiv(asExtentInt(this.mapNoteDefaultScale * this.mapNoteSize), 2);
          const mx = asExtentInt(mesh.position.x);
          const my = asExtentInt(mesh.position.y);
          this.bounds.min.set(mx - half, my - half);
          this.bounds.max.set(mx + half, my + half);

          if(this.mapNoteSelected == note){
            color.copy(this.LBL_MAPVIEW.defaultHighlightColor);
            mesh.scale.set(this.mapNoteSize*this.mapNodeHoverScale, this.mapNoteSize*this.mapNodeHoverScale, 1);
            commitGuiTransform(mesh);
          }else if(
            asExtentInt(this.mousePosition.x) >= this.bounds.min.x &&
            asExtentInt(this.mousePosition.x) <= this.bounds.max.x &&
            asExtentInt(this.mousePosition.y) >= this.bounds.min.y &&
            asExtentInt(this.mousePosition.y) <= this.bounds.max.y
          ){
            color.copy(this.LBL_MAPVIEW.defaultHighlightColor);
            mesh.scale.set(this.mapNoteSize*this.mapNoteDefaultScale, this.mapNoteSize*this.mapNoteDefaultScale, 1);
            commitGuiTransform(mesh);
          }else{
            color.copy(this.LBL_MAPVIEW.defaultColor);
            mesh.scale.set(this.mapNoteSize*this.mapNoteDefaultScale, this.mapNoteSize*this.mapNoteDefaultScale, 1);
            commitGuiTransform(mesh);
          }
        }else{
          mesh.visible = false;
        }
      }
    }

    // The WebGPU GUI draws this view natively, keyed by its texture name,
    // from the scene's and camera's world matrices.
    flushGuiMatrices();

    this.ensureFillBound();

    this._rttDirty = false;
    this.captureRttState();
    RenderPerfStats.noteMinimapRtt();
  }

  /**
   * Logical map display size for markers/fog/camera. MINIMAP applies MapZoom (extent /= MapZoom).
   */
  getMapTextureScaleSize(): { width: number, height: number } {
    const textureSize = (ApplicationProfile.GameKey == GameEngineType.TSL) ? this.getMapTextureSize() : AreaMap.getLogicalMapSize();
    const zoom = this.getMapZoom();
    return {
      width: textureSize.width / zoom,
      height: textureSize.height / zoom,
    };
  }

  getMapTextureSize(): { width: number, height: number } {
    let texWidth = 512;
    let texHeight = 256;

    const mip = this.mapTexture.mipmaps?.[0];
    const image = this.mapTexture.image as { width?: number, height?: number } | undefined;
    if(mip){
      texWidth = mip.width;
      texHeight = mip.height;
    }else if(image?.width){
      texWidth = image.width;
      texHeight = image.height;
    }

    return { width: texWidth, height: texHeight };
  }

  setPosition(x: number, y: number){
    if(this.position.x !== x || this.position.y !== y){
      this._rttDirty = true;
    }
    this.position.set(x, y, 0);
  }

  /**
   * GetMapRotateCCWFromWorldOrientation / SetPartyMemberWorldOrientation.
   * `angle` is model/map yaw in radians where 0 faces +Y (creature rotation.z /
   * EngineLocation bearing). HUD must pass FollowerCamera.facing − π/2 because
   * chase facing uses 0 = +X. NorthAxis adds degree offsets as radians.
   */
  setRotation(angle: number = 0){
    if(!this.areaMap){
      if(this.arrowAngle !== angle){ this._rttDirty = true; }
      this.arrowAngle = angle;
      return;
    }
    let next = angle;
    switch(this.areaMap.northAxis){
      case MapNorthAxis.EAST:
        next = angle;
        break;
      case MapNorthAxis.SOUTH:
        next = angle - (Math.PI / 2);
        break;
      case MapNorthAxis.WEST:
        next = angle + (Math.PI / 2);
        break;
      case MapNorthAxis.NORTH:
      default:
        next = angle + Math.PI;
        break;
    }
    if(this.arrowAngle !== next){ this._rttDirty = true; }
    this.arrowAngle = next;
  }

  /** Force next render to redraw the RTT (fog reveal, map note, etc.). */
  markDirty(){
    this._rttDirty = true;
  }

  private partyDirty(): boolean {
    for(let i = 0; i < 2; i++){
      const pm = GameState.PartyManager?.party?.[i + 1];
      const lx = i === 0 ? this._lastRttParty0X : this._lastRttParty1X;
      const ly = i === 0 ? this._lastRttParty0Y : this._lastRttParty1Y;
      if(!pm){
        if(!Number.isNaN(lx) || !Number.isNaN(ly)){ return true; }
        continue;
      }
      if(pm.position.x !== lx || pm.position.y !== ly){ return true; }
    }
    return false;
  }

  private captureRttState(){
    this._lastRttPosX = this.position.x;
    this._lastRttPosY = this.position.y;
    this._lastRttAngle = this.arrowAngle;
    this._lastRttPulse = this.mode == MapMode.FULLMAP ? GameState.MenuManager.pulseOpacity : Number.NaN;
    this._lastCheatReveal = !!GameState.cheatRevealMap;
    for(let i = 0; i < 2; i++){
      const pm = GameState.PartyManager?.party?.[i + 1];
      if(i === 0){
        this._lastRttParty0X = pm ? pm.position.x : Number.NaN;
        this._lastRttParty0Y = pm ? pm.position.y : Number.NaN;
      }else{
        this._lastRttParty1X = pm ? pm.position.x : Number.NaN;
        this._lastRttParty1Y = pm ? pm.position.y : Number.NaN;
      }
    }
  }

}
