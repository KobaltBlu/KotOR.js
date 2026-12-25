import { GameState } from "@engine/runtime/GameState";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import { GameModels } from "@engine/render/gpu/GameModels";
import { LBL_3DView } from "@engine/gui";
import type { GUILabel, GUIButton, GUISlider } from "@engine/gui";
import { MDLLoader, TextureLoader } from "@engine/loaders";
import { OdysseyModel } from "@engine/odyssey";
import { MenuCharacter as K1_MenuCharacter } from "@engine/games/kotor/menu/MenuCharacter";
import type { Creature } from "@engine/module/creature/Creature";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { forceMasteryStrRef } from "@engine/games/characterMenu";

/**
 * MenuCharacter class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuCharacter.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuCharacter extends K1_MenuCharacter {

  declare LBL_BAR6: GUILabel;
  declare LBL_STATSBORDER: GUILabel;
  declare LBL_MORE_BACK: GUILabel;
  declare LBL_XP_BACK: GUILabel;
  declare LBL_3DCHAR: GUILabel;
  declare BTN_3DCHAR: GUIButton;
  declare SLD_ALIGN: GUISlider;
  declare LBL_STR: GUILabel;
  declare LBL_FORTITUDE_STAT: GUILabel;
  declare LBL_REFLEX_STAT: GUILabel;
  declare LBL_WILL_STAT: GUILabel;
  declare LBL_DEFENSE_STAT: GUILabel;
  declare LBL_FORCE_STAT: GUILabel;
  declare LBL_VITALITY_STAT: GUILabel;
  declare LBL_DEX: GUILabel;
  declare LBL_CON: GUILabel;
  declare LBL_INT: GUILabel;
  declare LBL_CHA: GUILabel;
  declare LBL_WIS: GUILabel;
  declare LBL_STR_MOD: GUILabel;
  declare LBL_DEX_MOD: GUILabel;
  declare LBL_CON_MOD: GUILabel;
  declare LBL_INT_MOD: GUILabel;
  declare LBL_WIS_MOD: GUILabel;
  declare LBL_CHA_MOD: GUILabel;
  declare LBL_EXPERIENCE_STAT: GUILabel;
  declare LBL_NEEDED_XP: GUILabel;
  declare LBL_STRENGTH: GUILabel;
  declare LBL_DEXTERITY: GUILabel;
  declare LBL_CONSTITUTION: GUILabel;
  declare LBL_INTELLIGENCE: GUILabel;
  declare LBL_CHARISMA: GUILabel;
  declare LBL_REFLEX: GUILabel;
  declare LBL_WILL: GUILabel;
  declare LBL_EXPERIENCE: GUILabel;
  declare LBL_NEXT_LEVEL: GUILabel;
  declare LBL_FORCE: GUILabel;
  declare LBL_VITALITY: GUILabel;
  declare LBL_DEFENSE: GUILabel;
  declare LBL_FORTITUDE: GUILabel;
  declare LBL_BEVEL: GUILabel;
  declare LBL_WISDOM: GUILabel;
  declare LBL_BEVEL2: GUILabel;
  declare LBL_LIGHT: GUILabel;
  declare LBL_DARK: GUILabel;
  declare LBL_BAR1: GUILabel;
  declare LBL_BAR5: GUILabel;
  declare LBL_BAR2: GUILabel;
  declare LBL_BAR3: GUILabel;
  declare LBL_BAR4: GUILabel;
  declare LBL_TITLE: GUILabel;
  declare BTN_EXIT: GUIButton;
  declare BTN_SCRIPTS: GUIButton;
  declare BTN_AUTO: GUIButton;
  declare BTN_LEVELUP: GUIButton;
  declare LBL_FORCEMASTERY: GUILabel;

  constructor(){
    super();
    this.gui_resref = 'character_p';
    this.background = 'blackfill';
    this.voidFill = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer(true);
    if(skipInit) return;
    return new Promise<void>((resolve, reject) => {
      this.SLD_ALIGN?.setVertical();
      if(this.SLD_ALIGN) this.SLD_ALIGN.disableSelection = true;

      this.BTN_EXIT.addEventListener('click', (e) => {
        e.stopPropagation();
        this.close();
      });
      this._button_b = this.BTN_EXIT;

      this.BTN_AUTO.addEventListener('click', (e) => {
        e.stopPropagation();
        if(GameState.PartyManager.getCurrentPlayer().canLevelUp()){
          GameState.LevelUpManager.autoLevelUp(GameState.PartyManager.getCurrentPlayer());
          this.updateCharacterStats(GameState.PartyManager.getCurrentPlayer());
        }
      });
      this._button_x = this.BTN_AUTO;

      this.BTN_LEVELUP?.addEventListener('click', (e) => {
        e.stopPropagation();
        // From the character screen the level-up can be cancelled.
        GameState.LevelUpManager?.showLevelUpGUI?.(GameState.PartyManager.getCurrentPlayer(), true);
      });

      // TSL skips K1 init, so re-wire the scripts button here.
      this.BTN_SCRIPTS?.addEventListener('click', (e) => {
        e.stopPropagation();
        const creature = GameState.PartyManager?.party?.[0];
        if(!creature) return;
        GameState.guiAudioEmitter?.playSoundFireAndForget?.('gui_click');
        this.manager.MenuScriptSelect?.openForCreature?.(creature);
      });

      this.BTN_CHANGE1?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (GameState.PartyManager.party.length > 1) {
          GameState.PartyManager.SwitchLeaderAtIndex(1);
          this.updateCharacterPortrait(GameState.PartyManager.party[0]);
          this.updateCharacterStats(GameState.PartyManager.party[0]);
          this.updatePartyMemberPortraitButtons();
        }
      });
      this.BTN_CHANGE2?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (GameState.PartyManager.party.length > 2) {
          GameState.PartyManager.SwitchLeaderAtIndex(2);
          this.updateCharacterPortrait(GameState.PartyManager.party[0]);
          this.updateCharacterStats(GameState.PartyManager.party[0]);
          this.updatePartyMemberPortraitButtons();
        }
      });

      // Clicking the model turns it, as in the first game.
      this.BTN_3DCHAR?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.rotatePortrait(10);
      });

      GameState.PartyManager.AddEventListener('change', () => {
        if (!this.bVisible) return;
        this.updateCharacterPortrait(GameState.PartyManager.party[0]);
        this.updateCharacterStats(GameState.PartyManager.party[0]);
        this.updatePartyMemberPortraitButtons();
      });

      MDLLoader.loader.load('charmain_light').then((mdl: OdysseyModel) => {
        this._3dView = new LBL_3DView(this.LBL_3DCHAR.extent.width, this.LBL_3DCHAR.extent.height);
        this._3dView.setControl(this.LBL_3DCHAR);
        this._3dView.setViewAngle();
        this._3dView.visible = true;
        this.LBL_3DCHAR.setFillOpaque(true);

        GameModels.create(mdl, {
          context: this._3dView,
        }).then((model: GpuOdysseyModel) => {
          try{
            this._3dViewModel = model;
            this._3dView.addModel(this._3dViewModel);
            this.attachPortraitCamera();
          }catch(e){
            console.error(e);
            resolve();
            return;
          }

          TextureLoader.LoadQueue().then(() => {
            this._3dViewModel.playAnimation(0, true);
            this._3dViewModel.update(1.0);
            resolve();
          });
        }).catch( (e: any) => {
          console.error(e);
          resolve();
        });
      }).catch( (e: any) => {
        console.error(e);
        resolve();
      });
    });
  }

  updateCharacterStats(character: Creature) {
    super.updateCharacterStats(character);
    this.updateForceMastery(character);
  }

  /**
   * A Jedi at the height of the light or dark side shows the bonus their class
   * gets for it; everyone else shows nothing.
   */
  protected updateForceMastery(character: Creature) {
    const label = this.LBL_FORCEMASTERY;
    if(!label || !character) return;
    const effects = character.effects || [];
    const light = effects.some((e) => e?.type === GameEffectType.EffectPureGoodPowers);
    const dark = !light && effects.some((e) => e?.type === GameEffectType.EfffectPureEvilPowers);
    const classes = character.classes.filter(Boolean);
    const classId = classes[classes.length - 1]?.id ?? -1;
    const strRef = light || dark ? forceMasteryStrRef(classId, dark) : undefined;
    if(strRef === undefined){
      label.hide();
      return;
    }
    label.setText(GameState.TLKManager.GetStringById(strRef).Value);
    label.show();
  }

  show() {
    super.show();
    try {
      this.recalculatePosition();
    } catch (e) {
      console.error(e);
    }
  }

}
