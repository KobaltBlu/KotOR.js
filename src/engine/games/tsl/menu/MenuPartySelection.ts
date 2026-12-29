import { GameState } from "@engine/runtime/GameState";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import { GameModels } from "@engine/render/gpu/GameModels";
import { LBL_3DView } from "@engine/gui";
import type { GUIControl, GUILabel, GUICheckBox, GUIButton } from "@engine/gui";
import { MDLLoader } from "@engine/loaders";
import { Creature } from "@engine/module/creature/Creature";
import { OdysseyModel } from "@engine/odyssey";
import { mostCompanions } from "@engine/multiplayer/hero/companionPick";
import { MenuPartySelection as K1_MenuPartySelection, type PartySelectionColours } from "@engine/games/kotor/menu/MenuPartySelection";
import { TSL_TEXT_PALETTE } from "@engine/gui/guiTextPalette";

const TLK_AVAILABLE = 1564;

/** [Hanharr, Mira] and [the Disciple, the Handmaiden]. */
const SHARED_SLOTS = [[10, 7], [11, 4]] as const;

/** TSL's dull khaki for a picked portrait's border and the greyed-out Add button's border. */
const KHAKI = { r: 0.4, g: 0.4, b: 0.3 };

/**
 * MenuPartySelection class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * TSL's party screen (partyselect_p): KotOR's flow with 12 slots, a 3D
 * preview of the focused member, and an optional Back for scripts.
 *
 * @file MenuPartySelection.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuPartySelection extends K1_MenuPartySelection {

  declare LBL_NAMEBACK: GUILabel;
  declare LBL_BAR2: GUILabel;
  declare LBL_BAR1: GUILabel;
  declare LBL_CHAR8: GUILabel;
  declare LBL_CHAR7: GUILabel;
  declare LBL_CHAR6: GUILabel;
  declare LBL_CHAR3: GUILabel;
  declare LBL_CHAR4: GUILabel;
  declare LBL_CHAR5: GUILabel;
  declare LBL_CHAR2: GUILabel;
  declare LBL_CHAR9: GUILabel;
  declare LBL_CHAR1: GUILabel;
  declare LBL_CHAR0: GUILabel;
  declare BTN_NPC0: GUICheckBox;
  declare BTN_NPC1: GUICheckBox;
  declare BTN_NPC2: GUICheckBox;
  declare BTN_NPC9: GUICheckBox;
  declare BTN_NPC3: GUICheckBox;
  declare BTN_NPC4: GUICheckBox;
  declare BTN_NPC5: GUICheckBox;
  declare BTN_NPC6: GUICheckBox;
  declare BTN_NPC7: GUICheckBox;
  declare BTN_NPC8: GUICheckBox;
  declare LBL_NA8: GUILabel;
  declare LBL_NA5: GUILabel;
  declare LBL_NA2: GUILabel;
  declare LBL_NA9: GUILabel;
  declare LBL_NA6: GUILabel;
  declare LBL_NA3: GUILabel;
  declare LBL_NA0: GUILabel;
  declare LBL_NA1: GUILabel;
  declare LBL_NA4: GUILabel;
  declare LBL_NA7: GUILabel;
  declare LBL_3D: GUILabel;
  declare LBL_TITLE: GUILabel;
  declare LBL_COUNT: GUILabel;
  declare LBL_BEVEL_M: GUILabel;
  declare LBL_NPC_NAME: GUILabel;
  declare LBL_NPC_LEVEL: GUILabel;
  declare LBL_BEVEL_L: GUILabel;
  declare BTN_ACCEPT: GUIButton;
  declare LBL_BAR3: GUILabel;
  declare LBL_BAR4: GUILabel;
  declare LBL_BAR5: GUILabel;
  declare LBL_CHAR11: GUILabel;
  declare LBL_CHAR10: GUILabel;
  declare BTN_NPC11: GUICheckBox;
  declare BTN_NPC10: GUICheckBox;
  declare LBL_NA11: GUILabel;
  declare LBL_NA10: GUILabel;
  declare BTN_BACK: GUIButton;
  declare BTN_DONE: GUIButton;

  protected playerLeadsOnOpen = false;
  protected framesEveryPortrait = true;

  char: Creature;
  previewNpcId: number = -1;
  LBL_3D_VIEW: any;
  charrec_light: OdysseyModel;
  previewLoadToken = 0;
  /** The pointer has moved off the portraits. */
  private previewLeft = false;

  constructor(){
    super();
    this.gui_resref = 'partyselect_p';
    this.background = 'blackfill';
    this.voidFill = true;
    this.readOnlyWhenUnescapable = true;
  }

  /** Q and E go on to the screens either side, unless a script asked for the party. */
  triggerControllerBumperLPress() {
    if(!this.requireAccept) this.manager.MenuTop.BTN_ABI.click();
  }

  triggerControllerBumperRPress() {
    if(!this.requireAccept) this.manager.MenuTop.BTN_JOU.click();
  }

  /** Y hands control to the next member still standing. */
  triggerControllerYPress() {
    this.playGuiSound('gui_scroll');
    const next = GameState.PartyManager.party.findIndex((member, i) => i > 0 && !member.isDead());
    if(next > 0) GameState.PartyManager.SwitchLeaderAtIndex(next);
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer(true);
    if(skipInit) return;
    return new Promise<void>((resolve, reject) => {
      this.childMenu = this.manager.MenuTop;

      for(let i = 0; i < 12; i++){
        this.wireNpcButton(i);
      }

      this.BTN_DONE.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onDone();
      });

      this.BTN_BACK.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onBackPressed();
      });

      this.BTN_ACCEPT.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onToggleFocused();
      });

      this.LBL_3D_VIEW = new LBL_3DView(this.LBL_3D.extent.width, this.LBL_3D.extent.height);
      this.LBL_3D_VIEW.setControl(this.LBL_3D);

      MDLLoader.loader.load('charrec_light')
      .then((mdl: OdysseyModel) => {
        this.charrec_light = mdl;

        GameModels.create(this.charrec_light, {
          context: this.LBL_3D_VIEW
        }).then((model: GpuOdysseyModel) => {
          this.LBL_3D_VIEW.model = model;
          this.LBL_3D_VIEW.addModel(this.LBL_3D_VIEW.model);

          this.LBL_3D_VIEW.camerahook = this.LBL_3D_VIEW.model.findNode('camerahook');

          if(this.LBL_3D_VIEW.camerahook){
            this.LBL_3D_VIEW.camera.position.copy(
              this.LBL_3D_VIEW.camerahook.position
            );
            this.LBL_3D_VIEW.camera.quaternion.copy(
              this.LBL_3D_VIEW.camerahook.quaternion
            );
          }
          this.LBL_3D_VIEW.camera.position.z = 1;

          this.LBL_3D_VIEW.camera.updateProjectionMatrix();
          this.LBL_3D_VIEW.visible = true;
          this.LBL_3D_VIEW.model.playAnimation(0, true);
          this.LBL_3D_VIEW.model.update(1.0);
          resolve();
        }).catch(() => {
          resolve();
        });
      }).catch(() => {
        resolve();
      });
    });
  }

  /**
   * Do not override forceNPC / script from show params — open already stored them.
   * Parent show handles init; we only refresh 3D for the focused NPC.
   */
  async show() {
    await super.show();
  }

  hide() {
    this.clearPreview();
    super.hide();
  }

  update(delta: number) {
    super.update(delta);
    if(!this.bVisible) return;

    if(this.char instanceof Creature){
      this.char.update(delta);
      try {
        this.LBL_3D_VIEW.render(delta);
      }catch(e: any){}
    }
  }

  /**
   * Two pairs of companions share a place on the screen, and only one of each
   * pair is shown: Hanharr or the Disciple once they have joined, otherwise
   * Mira or the Handmaiden.
   */
  protected isSlotShown(npcId: number): boolean {
    for(const [first, other] of SHARED_SLOTS){
      const joined = GameState.PartyManager.IsAvailable(first);
      if(npcId === first) return joined;
      if(npcId === other) return !joined;
    }
    return true;
  }

  /** Khaki for picked portraits, teal otherwise; dark teal when Add is off. */
  protected partyColours(): PartySelectionColours {
    const p = TSL_TEXT_PALETTE;
    return {
      selectedBorder: KHAKI,
      selectedHighlight: p.highlight,
      unselectedBorder: p.selectBorder,
      unselectedHighlight: p.standard,
      acceptText: p.standard,
      acceptBorder: p.selectBorder,
      disabledText: p.selectBorder,
      disabledBorder: KHAKI,
    };
  }

  updateCount() {
    const remaining = mostCompanions() - this.selectedCount;
    const available = GameState.TLKManager.GetStringById(TLK_AVAILABLE)?.Value ?? '';
    this.LBL_COUNT.setText(`${remaining} ${available}`.trim());
  }

  /** The model goes once something other than a portrait is pointed at, and comes back with its portrait. */
  setWidgetHoverActive(control: GUIControl, bActive: boolean = false, silent: boolean = false){
    if(bActive && !/^BTN_NPC\d+$/.test(control?.name) && !this.previewLeft){
      this.previewLeft = true;
      this.previewLoadToken++;
      this.clearPreview();
    }
    return super.setWidgetHoverActive(control, bActive, silent);
  }

  onHoverNpc(npcId: number){
    if(this.previewLeft && npcId === this.selectedNPC){
      void this.onEnterNPC(npcId);
      return;
    }
    super.onHoverNpc(npcId);
  }

  protected clearPreview(){
    this.previewNpcId = -1;
    if(this.char instanceof Creature){
      try {
        this.char.destroy();
      }catch(e){}
      this.char = undefined;
    }
  }

  /**
   * Show the focused member as a 3D model in LBL_3D.
   */
  protected async updatePreview(npcId: number, _creature: Creature){
    this.previewLeft = false;
    if(this.previewNpcId == npcId && this.char instanceof Creature){
      this.LBL_3D.show();
      return;
    }

    const token = ++this.previewLoadToken;
    this.LBL_3D.show();

    GameState.PartyManager.LoadPartyMemberCreature(npcId, (creature: Creature) => {
      if(token != this.previewLoadToken){
        if(creature instanceof Creature){
          try { creature.destroy(); }catch(e){}
        }
        return;
      }
      if(!(creature instanceof Creature)){
        this.clearPreview();
        return;
      }
      if(this.char instanceof Creature){
        try { this.char.destroy(); }catch(e){}
      }
      this.char = creature;
      this.previewNpcId = npcId;
      creature.position.set(0, 0, 0);
      if(creature.model){
        creature.model.rotation.z = -Math.PI / 2;
        this.LBL_3D_VIEW.group.creatures.add(creature.model);
      }
    });
  }

  protected onEnterUnavailable(){
    super.onEnterUnavailable();
    this.clearPreview();
    if(this.LBL_3D) this.LBL_3D.hide();
  }

}
