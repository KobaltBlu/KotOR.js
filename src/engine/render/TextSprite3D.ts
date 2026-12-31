import { Node } from "@gpu/scene/Node";
import { commitWorldTransform } from "@engine/render/worldMatrix";
import { Box3, Color, Sphere, Vector3 } from "@math";
import type { Area } from "@engine/module/area/Area";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { IGUIControlText } from "@engine/interface/gui/IGUIControlText";
import { GUIMaterial } from "@engine/gui/GUIMaterial";
import { createGuiMesh } from "@engine/gui/guiChrome";
// import { createQuadElements as createIndicies } from "@engine/render/quadIndices";
import { TLKManager } from "@core/managers/TLKManager";
import { TextureLoader } from "@engine/loaders/TextureLoader";
import { TextureType } from "@core/enums/loaders/TextureType";
import { TextSprite3DType } from "@engine/enums/engine/TextSprite3DType";
import { isCreature } from "@engine/module/guards/isCreature";
import { GUIFont } from "@engine/gui/GUIFont";
import { fontForSize } from "@engine/gui/interfaceOptions";
import { GUIControlAlignment } from "@core/enums/gui/GUIControlAlignment";
import { OdysseyTexture, isOdysseyTexture } from "@engine/render/odyssey/OdysseyTexture";
import { GUIMesh, GUITextGeometry } from "@engine/gui/GUINode";

const itemSize = 2
const box = { min: [0, 0], max: [0, 0] }

/**
 * TextSprite3D class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file TextSprite3D.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class TextSprite3D {

  /** Pixels between the point over the object and the bottom of its text. */
  static readonly RISE = 32;

  /** Newer texts on the same object it takes to push a text off. */
  static readonly MAX_RAISES = 5;

  /** Text sprites not yet disposed (floating text and object labels), for the renderer. */
  static readonly live = new Set<TextSprite3D>();

  /**
   * Text meshes of live sprites that are shown: in the `root` scene with
   * every ancestor visible, built and not expired.
   */
  static visibleTextMeshes(root: Node | null | undefined, out: Node[] = []): Node[] {
    if(!root) return out;
    for(const sprite of TextSprite3D.live){
      if(!sprite.ready || sprite.expired) continue;
      let node: Node | null = sprite.text.mesh;
      let shown = true;
      while(node && node !== root){
        if(!node.visible){ shown = false; break; }
        node = node.parent;
      }
      if(!shown || node !== root) continue;
      // The interface draws it and settles no matrices of its own.
      sprite.text.mesh.updateWorldMatrix(true, false);
      out.push(sprite.text.mesh);
    }
    return out;
  }

  container: Node = new Node();
  area: Area;
  owner: GameObject;
  target: GameObject;

  guiFont: GUIFont;

  text: IGUIControlText;
  color: Color = new Color(1, 1, 1);

  force: Vector3 = new Vector3(0, 0, 1);
  speed: number = 1;
  /** Interface pixels for each pixel of the font. */
  scale: number = 1;
  textScale: number = 1;
  wordWrap: boolean = false;
  maxLineWidth: number = Infinity;

  timer: number = 3000;
  currentTimer: number = 3000;
  ready: boolean = false;
  expired: boolean = false;
  disposed: boolean = false;
  position: Vector3 = new Vector3(0, 0, 0);
  private raises: number = 0;
  /** Where the creature this text belongs to stood last frame. */
  private ownerAt: Vector3 | undefined;

  constructor( text: string = '', type: TextSprite3DType = TextSprite3DType.NEUTRAL ){

    switch(type){
      case TextSprite3DType.FRIENDLY:
        this.color.setRGB(0.28, 0.92, 0.11);
      break;
      case TextSprite3DType.HOSTILE:
        this.color.setRGB(0.74, 0.11, 0);
      break;
      case TextSprite3DType.INFORMATION:
        this.color.setRGB(0.95, 0, 0.85);
      break;
      case TextSprite3DType.LEVEL:
        this.color.setRGB(0.98, 0.45, 0);
      break;
      default:
        this.color.setRGB(1, 1, 1);
      break;
    }

    this.text = {
      color: this.color,
      font: '', //fnt_d16x16b
      strref: -1,
      text: text,
      alignment: GUIControlAlignment.HorizontalCenter | GUIControlAlignment.VerticalCenter, //9 //18 //17
      pulsing: 0,
      geometry: new GUITextGeometry(),
      mesh: undefined as unknown as GUIMesh<GUIMaterial>,
      material: undefined as unknown as GUIMaterial,
      texture: {} as OdysseyTexture,
    };

    this.text.material = new GUIMaterial();
    this.text.material.name = 'TextSprite3D';
    this.text.material.defines = { BILLBOARD: '' };
    this.text.material.uniforms.diffuse.value = this.text.color;
    this.text.mesh = createGuiMesh( this.text.material );
    this.text.mesh.frustumCulled = false;

    this.text.mesh.scale.setScalar(this.scale);
    this.text.mesh.userData.guiText = this.text;
    TextSprite3D.live.add(this);

    TextureLoader.enQueue(fontForSize('fnt_d16x16'), this.text.material, TextureType.TEXTURE, (texture: OdysseyTexture) => {
      this.guiFont = new GUIFont(texture);
      this.text.texture = texture;
      this.updateRise();
      this.text.material.transparent = true;
      this.text.material.uniforms.alphaTest.value = 0;
      this.text.material.uniformsNeedUpdate = true;
      this.buildText();
      // The world scene does not auto-update matrices; place the new mesh.
      commitWorldTransform(this.container);
      this.ready = true;
    });

    this.container.add(this.text.mesh);
  }

  /** Each newer text moves this one up a whole line on screen. */
  private updateRise(){
    if(!this.owner || !this.guiFont) return;
    this.text.rise = TextSprite3D.RISE + this.guiFont.height * (this.raises + 0.5);
  }

  setColor(color: Color){
    this.color.copy(color);
  }

  setTimer(timer: number = 3000){
    this.currentTimer = this.timer = timer;
  }

  update(delta: number = 0){
    if(this.expired){
      if(!this.disposed) this.dispose();
      return;
    }

    if(!this.ready) return;

    if(this.currentTimer <= 0){
      this.currentTimer = 0;
      this.expired = true;
      this.text.material.uniforms.opacity.value = 0;
    }else{
      // const speed = this.speed * delta;
      // this.container.position.x += this.force.x * speed;
      // this.container.position.y += this.force.y * speed;
      // this.container.position.z += this.force.z * speed;
      this.text.material.uniforms.opacity.value = (this.currentTimer/this.timer);
      this.currentTimer -= (delta * 1000);
    }
  }

  addToArea(area: Area){
    if(!area)
      return;
    area.attachTextSprite3D(this);
  }

  buildText(){
    if(!this.text.texture)
      return;

    if(this.text.mesh.parent)
      this.text.mesh.parent.remove(this.text.mesh);

    this.container.add(this.text.mesh);

    let texture = this.text.texture;

    texture.flipY = false;
    texture.needsUpdate = true;

    if(this.text.text != '' || (this.text.strref != 0 && typeof TLKManager.TLKStrings[this.text.strref] != 'undefined'))
      this.updateTextGeometry(this.text.text != '' ? this.text.text : TLKManager.TLKStrings[this.text.strref].Value);

    // this.text.geometry.computeBoundingBox;
    // this.text.geometry.computeBoundingSphere;
    // const tSize = new Vector3;
    // this.text.geometry.boundingBox.getSize(tSize);
    // this.text.mesh.position.x = -tSize.x/2;
  }

  updateTextGeometry(text: string){
    if(!isOdysseyTexture(this.text.texture))
      return;

    if(!this.guiFont)
      return;

    this.text.layout = this.guiFont.buildGeometry(this.text.geometry, text, this.text.alignment);
  }

  bounds(positions: number[] = []) {
    let count = positions.length / itemSize
    box.min[0] = positions[0]
    box.min[1] = positions[1]
    box.max[0] = positions[0]
    box.max[1] = positions[1]

    for (let i = 0; i < count; i++) {
      let x = positions[i * itemSize + 0]
      let y = positions[i * itemSize + 1]
      box.min[0] = Math.min(x, box.min[0])
      box.min[1] = Math.min(y, box.min[1])
      box.max[0] = Math.max(x, box.max[0])
      box.max[1] = Math.max(y, box.max[1])
    }
  }

  computeBox(positions: number[] = [], output: Box3) {
    this.bounds(positions)
    output.min.set(box.min[0], box.min[1], 0)
    output.max.set(box.max[0], box.max[1], 0)
  }


  dispose(){
    if(this.disposed) return;
    this.disposed = true;
    TextSprite3D.live.delete(this);

    this.text.geometry.dispose();
    if(this.text.mesh) this.text.mesh.removeFromParent();
    this.container.removeFromParent();
  }

  static CreateOnObject(object: GameObject, text: string = '', type: TextSprite3DType = TextSprite3DType.NEUTRAL, timer: number = 3000){
    if(!object) return;

    if(object.area){
      const textSprite = new TextSprite3D(text, type);
      textSprite.setTimer(timer);
      textSprite.owner = object;
      textSprite.text.outline = true;
      textSprite.text.fixed = !isCreature(object);
      const reticleNode = object.getReticleNode();
      if(reticleNode){
        reticleNode.getWorldPosition(textSprite.container.position);
      }
      textSprite.setInitialPosition(textSprite.container.position);
      textSprite.followOwner();
      textSprite.addToArea(object.area);
      return textSprite;
    }

  }

  setInitialPosition(position: Vector3) {
    this.position.copy(position);
  }

  /** Text over a creature goes along with it; over a door or placeable it stays put on screen. */
  followOwner(){
    const at = this.owner?.position;
    if(!at || !isCreature(this.owner)) return;
    if(this.ownerAt) this.position.add(at).sub(this.ownerAt);
    this.ownerAt = (this.ownerAt ?? new Vector3()).copy(at);
  }

  /** A newer text came up under this one: move up a line, or go once pushed too far. */
  raise(){
    this.raises++;
    this.updateRise();
    if(this.raises >= TextSprite3D.MAX_RAISES) this.expired = true;
  }

}