import type { PadControlGlyph } from "@engine/gui/GameMenu";
import { GameModels } from "@engine/render/gpu/GameModels";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import { GameState } from "@engine/runtime/GameState";
import { Mouse } from "@engine/controls/Mouse";
import { GameMenu, LBL_3DView } from "@engine/gui";
import type { GUILabel, GUIButton, GUISlider, GUIControl } from "@engine/gui";
import { MDLLoader, TextureLoader } from "@engine/loaders";
import type { Creature } from "@engine/module/creature/Creature";
import { Box3 } from "@math";
import { OdysseyModel } from "@engine/odyssey";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { getEffectBonusSum, getSavingThrowEffectBonus } from "@engine/effects/effectBonuses";
import { armourDexLimit } from "@engine/items/armourDexLimit";
import {
  CHARACTER_EFFECT_ICON_SLOTS,
  formatCharacterModifier,
  labelChangeButtons,
  nextLevelExperience,
  statBonusColour,
} from "@engine/games/characterMenu";

import { CrewSwitcher } from "@engine/games/crewSwitcher";
import { formatTlkWithCustoms } from "@engine/world/tlkTokens";

/** "This will automatically level you up from level X to level Y. Are you sure?" */
const STRREF_AUTO_LEVEL_UP = 36811;

/** How far one step turns the model, and how often a held button repeats it. */
const PORTRAIT_TURN_DEGREES = 10;
const PORTRAIT_TURN_SECONDS = 0.1;

/**
 * MenuCharacter class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuCharacter.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuCharacter extends GameMenu {

  LBL_3DCHAR: GUILabel;
  BTN_3DCHAR: GUIButton;
  LBL_ADORN: GUILabel;
  SLD_ALIGN: GUISlider;
  LBL_STR: GUILabel;
  LBL_FORTITUDE_STAT: GUILabel;
  LBL_REFLEX_STAT: GUILabel;
  LBL_WILL_STAT: GUILabel;
  LBL_DEFENSE_STAT: GUILabel;
  LBL_FORCE_STAT: GUILabel;
  LBL_VITALITY_STAT: GUILabel;
  LBL_DEX: GUILabel;
  LBL_CON: GUILabel;
  LBL_INT: GUILabel;
  LBL_CHA: GUILabel;
  LBL_WIS: GUILabel;
  LBL_STR_MOD: GUILabel;
  LBL_DEX_MOD: GUILabel;
  LBL_CON_MOD: GUILabel;
  LBL_INT_MOD: GUILabel;
  LBL_WIS_MOD: GUILabel;
  LBL_CHA_MOD: GUILabel;
  LBL_CLASS1: GUILabel;
  LBL_EXPERIENCE_STAT: GUILabel;
  LBL_NAME: GUILabel;
  LBL_NEEDED_XP: GUILabel;
  LBL_STRENGTH: GUILabel;
  LBL_DEXTERITY: GUILabel;
  LBL_CONSTITUTION: GUILabel;
  LBL_INTELLIGENCE: GUILabel;
  LBL_CHARISMA: GUILabel;
  LBL_REFLEX: GUILabel;
  LBL_WILL: GUILabel;
  LBL_EXPERIENCE: GUILabel;
  LBL_NEXT_LEVEL: GUILabel;
  LBL_FORCE: GUILabel;
  LBL_VITALITY: GUILabel;
  LBL_DEFENSE: GUILabel;
  LBL_FORTITUDE: GUILabel;
  LBL_BEVEL: GUILabel;
  LBL_CLASS2: GUILabel;
  LBL_WISDOM: GUILabel;
  LBL_CLASS: GUILabel;
  LBL_LEVEL: GUILabel;
  LBL_LEVEL1: GUILabel;
  LBL_LEVEL2: GUILabel;
  LBL_GOOD1: GUIButton;
  LBL_GOOD2: GUIButton;
  LBL_GOOD3: GUIButton;
  LBL_GOOD4: GUIButton;
  LBL_GOOD5: GUIButton;
  LBL_GOOD6: GUIButton;
  LBL_GOOD7: GUIButton;
  LBL_GOOD8: GUIButton;
  LBL_GOOD9: GUIButton;
  LBL_GOOD10: GUIButton;
  LBL_BEVEL2: GUILabel;
  LBL_MORE: GUILabel;
  LBL_LIGHT: GUILabel;
  LBL_DARK: GUILabel;
  BTN_EXIT: GUIButton;
  BTN_SCRIPTS: GUIButton;
  BTN_AUTO: GUIButton;
  BTN_LEVELUP: GUIButton;
  BTN_CHANGE1: GUIButton;
  BTN_CHANGE2: GUIButton;
  _3dViewModel: GpuOdysseyModel;
  _3dView: LBL_3DView;
  char: GpuOdysseyModel;
  /** Invalidate overlapping async portrait loads (prevents duplicate meshes). */
  portraitGen: number = 0;
  /** How far BTN_3DCHAR and the right stick have turned the model. */
  portraitYaw: number = 0;
  /** The turn repeating while a mouse button is held on the model: -1 left button, 1 right, 0 none. */
  protected portraitTurn: number = 0;
  protected portraitTurnTimer: number = 0;
  /** Whose model was last put in the view. */
  protected portraitOf?: Creature;
  /** Whose sheet is on show. */
  crew = new CrewSwitcher();

  constructor(){
    super();
    this.gui_resref = 'character';
    this.background = '1600x1200back';
    this.voidFill = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    this.LBL_LIGHT?.setTextOutline(true);
    this.LBL_DARK?.setTextOutline(true);
    if(skipInit) return;
    this.childMenu = this.manager.MenuTop;
    return new Promise<void>((resolve, reject) => {
      this.SLD_ALIGN.setVertical();
      this.SLD_ALIGN.disableSelection = true;

      this.BTN_EXIT.addEventListener('click', (e) => {
        e.stopPropagation();
        this.close();
      });
      this._button_b = this.BTN_EXIT;

      this.BTN_AUTO.addEventListener('click', (e) => {
        e.stopPropagation();
        this.askAutoLevelUp();
      });
      this._button_x = this.BTN_AUTO;

      this.BTN_LEVELUP?.addEventListener('click', (e) => {
        e.stopPropagation();
        GameState.LevelUpManager?.showLevelUpGUI?.(GameState.PartyManager.getCurrentPlayer());
      });

      // The scripts button opens the AI script picker.
      this.BTN_SCRIPTS?.addEventListener('click', (e) => {
        e.stopPropagation();
        const creature = this.crew.creature();
        if(!creature) return;
        GameState.guiAudioEmitter?.playSoundFireAndForget?.('gui_click');
        this.manager.MenuScriptSelect?.openForCreature?.(creature);
      });

      this.BTN_CHANGE1?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (this.crew.isActive()) return;
        if (GameState.PartyManager.party.length > 1) {
          GameState.PartyManager.SwitchLeaderAtIndex(1);
          this.updateCharacterPortrait(this.crew.creature());
          this.updateCharacterStats(this.crew.creature());
          this.updatePartyMemberPortraitButtons();
        }
      });
      this.BTN_CHANGE2?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (this.crew.isActive()) return;
        if (GameState.PartyManager.party.length > 2) {
          GameState.PartyManager.SwitchLeaderAtIndex(2);
          this.updateCharacterPortrait(this.crew.creature());
          this.updateCharacterStats(this.crew.creature());
          this.updatePartyMemberPortraitButtons();
        }
      });

      labelChangeButtons(this);

      this.crew.bind(this, () => this.showCharacter());

      this.bindPortraitTurning();

      GameState.PartyManager.AddEventListener('change', () => {
        if (!this.bVisible) return;
        this.showCharacter();
      });

      MDLLoader.loader.load('charrec_light').then((mdl: OdysseyModel) => {

        this._3dView = new LBL_3DView(this.LBL_3DCHAR.extent.width, this.LBL_3DCHAR.extent.height);
        this._3dView.setControl(this.LBL_3DCHAR);
        this._3dView.setViewAngle();
        this._3dView.visible = true;

        this.BTN_AUTO?.hide();
        this.BTN_LEVELUP?.hide();

        GameModels.create(mdl, {
          // manageLighting: false,
          context: this._3dView
        }).then((model: GpuOdysseyModel) => {
          //console.log('Model Loaded', model);
          this._3dViewModel = model;
          this._3dView.addModel(this._3dViewModel);
          this.attachPortraitCamera();

          TextureLoader.LoadQueue().then(() => {
            this._3dViewModel.playAnimation(0, true);
            this._3dViewModel.update(1.0);
            resolve();
          });

        }).catch((e: any) => {
          resolve();
        });
      }).catch((e: any) => {
        resolve();
      });
    });
  }

  /** Put the character on show into the 3D view and the stat labels. */
  protected showCharacter() {
    this.updateCharacterPortrait(this.crew.creature());
    this.updateCharacterStats(this.crew.creature());
    this.updatePartyMemberPortraitButtons();
  }

  /** The change-character key: true when it moved on to the next of the crew. */
  nextCrewMember(): boolean {
    if(!this.crew.isActive()) return false;
    this.crew.next();
    GameState.guiAudioEmitter?.playSoundFireAndForget?.('gui_scroll');
    this.showCharacter();
    return true;
  }

  /** Whether the character on show can level up here; only the leader can. */
  protected canLevelUpHere(): boolean {
    return !this.crew.crewMember() && !!GameState.PartyManager.getCurrentPlayer()?.canLevelUp();
  }

  /** Name the level the experience reaches, and level up only once accepted. */
  protected askAutoLevelUp() {
    const character = GameState.PartyManager.getCurrentPlayer();
    if(!this.canLevelUpHere()) return;
    const levels = [character.getTotalClassLevel(), character.getEffectiveLevel()].map(String);
    this.manager.InGameConfirm.showConfirmString(formatTlkWithCustoms(STRREF_AUTO_LEVEL_UP, levels), () => {
      GameState.LevelUpManager.autoLevelUp(character, false);
      this.updateCharacterStats(character);
    });
  }

  /** Companions whose build needs a camera hook of its own, by tag. */
  protected portraitCameraHooks(): Record<string, string> {
    return { t3m4: 'camerahookt', hk47: 'camerahookh', zaalbar: 'camerahookz' };
  }

  /** Droids that stand still in the 3D view, whatever their alignment. */
  protected portraitDroidTags(): string[] {
    return ['t3m4', 'hk47'];
  }

  /** Hang the view camera from the model's camera hook at the character's head height. */
  attachPortraitCamera(creature?: Creature) {
    if(!this._3dView || !this._3dViewModel?.camerahook) return;
    const headHeight = creature?.getCameraHeight?.() ?? 1.5;
    const ownHook = this.portraitCameraHooks()[creature?.getTag?.().toLowerCase() ?? ''];
    this._3dView.attachCameraToHook(
      (ownHook && this._3dViewModel.nodes.get(ownHook)) || this._3dViewModel.camerahook,
      { x: 0, y: 0, z: headHeight },
      true,
    );
  }

  /** The left button turns the model one way and the right the other, at once and then again and again while held. */
  protected bindPortraitTurning() {
    this.BTN_3DCHAR?.addEventListener('click', (e) => e.stopPropagation());
    this.BTN_3DCHAR?.addEventListener('mouseDown', () => this.startPortraitTurn(-1));
    this.BTN_3DCHAR?.addEventListener('rightMouseDown', () => this.startPortraitTurn(1));
  }

  protected startPortraitTurn(direction: number) {
    this.portraitTurn = direction;
    this.portraitTurnTimer = PORTRAIT_TURN_SECONDS;
    this.rotatePortrait(direction * PORTRAIT_TURN_DEGREES);
  }

  protected updatePortraitTurn(delta: number) {
    if(!this.portraitTurn) return;
    if(!(this.portraitTurn < 0 ? Mouse.leftDown : Mouse.rightDown)){
      this.portraitTurn = 0;
      return;
    }
    this.portraitTurnTimer -= delta;
    while(this.portraitTurnTimer < 0){
      this.portraitTurnTimer += PORTRAIT_TURN_SECONDS;
      this.rotatePortrait(this.portraitTurn * PORTRAIT_TURN_DEGREES);
    }
  }

  /** Turn the character model about its upright axis. */
  rotatePortrait(yawDeg: number) {
    if(!this.char) return;
    this.portraitYaw += (yawDeg * Math.PI) / 180;
    this.char.rotation.z = -Math.PI / 2 + this.portraitYaw;
  }

  clearPortraitChar() {
    this.portraitGen++;
    if(this.char){
      try{ this.char.removeFromParent(); }catch(e){}
      try{ this.char.dispose?.(); }catch(e){}
      this.char = undefined;
    }
  }

  update(delta = 0) {
    super.update(delta);
    if (!this.bVisible)
      return;
    this.updatePortraitTurn(delta);
    if (this.char)
      this.char.update(delta);
    try {
      this._3dView.render(delta);
    } catch (e: any) {
    }
  }

  updateCharacterStats(character: Creature) {
    if(!character) return;
    this.LBL_NAME?.setText(character.getName?.() ?? '');
    this.updateClassLabels(character);

    this.LBL_VITALITY_STAT?.setText(character.getHP() + '/' + character.getMaxHP());
    this.LBL_DEFENSE_STAT?.setText(character.getDisplayedAC());
    this.colourStat(this.LBL_DEFENSE_STAT, this.defenseColourDelta(character));
    this.colourStat(this.LBL_VITALITY_STAT, getEffectBonusSum(character, GameEffectType.EffectTemporaryHitPoints, GameEffectType.EffectTemporaryHitPoints, 0));

    // Only Jedi have Force points to show.
    const jedi = character.classes.some((c) => c?.isJedi?.());
    if(jedi){
      this.LBL_FORCE?.show();
      this.LBL_FORCE_STAT?.show();
      this.LBL_FORCE_STAT?.setText(character.getFP() + '/' + character.getMaxFP());
      this.colourStat(this.LBL_FORCE_STAT, character.temporaryForce || 0);
    }else{
      this.LBL_FORCE?.hide();
      this.LBL_FORCE_STAT?.hide();
    }

    this.updateAbility(this.LBL_STR, this.LBL_STR_MOD, character.getSTR(), character.getSTR(false));
    this.updateAbility(this.LBL_DEX, this.LBL_DEX_MOD, character.getDEX(), character.getDEX(false), this.armourDexCap(character));
    this.updateAbility(this.LBL_CON, this.LBL_CON_MOD, character.getCON(), character.getCON(false));
    this.updateAbility(this.LBL_INT, this.LBL_INT_MOD, character.getINT(), character.getINT(false));
    this.updateAbility(this.LBL_WIS, this.LBL_WIS_MOD, character.getWIS(), character.getWIS(false));
    this.updateAbility(this.LBL_CHA, this.LBL_CHA_MOD, character.getCHA(), character.getCHA(false));

    this.LBL_FORTITUDE_STAT?.setText(character.getFortitudeSave());
    this.colourStat(this.LBL_FORTITUDE_STAT, getSavingThrowEffectBonus(character, 1));
    this.LBL_REFLEX_STAT?.setText(character.getReflexSave());
    this.colourStat(this.LBL_REFLEX_STAT, getSavingThrowEffectBonus(character, 2));
    this.LBL_WILL_STAT?.setText(character.getWillSave());
    this.colourStat(this.LBL_WILL_STAT, getSavingThrowEffectBonus(character, 3));

    this.LBL_EXPERIENCE_STAT?.setText(String(character.experience | 0));
    // At the level cap there is no next level to show.
    const neededXp = nextLevelExperience(character.getTotalClassLevel(), GameState.SWRuleSet?.expTable?.expList);
    const hasNextLevel = neededXp >= 0;
    this.LBL_NEEDED_XP?.setText(hasNextLevel ? String(neededXp) : '');
    if(hasNextLevel){
      this.LBL_NEEDED_XP?.show();
      this.LBL_NEXT_LEVEL?.show();
    }else{
      this.LBL_NEEDED_XP?.hide();
      this.LBL_NEXT_LEVEL?.hide();
    }

    if (character.canLevelUp() && !this.crew.crewMember()) {
      this.BTN_AUTO?.show();
      this.BTN_LEVELUP?.show();
    } else {
      this.BTN_AUTO?.hide();
      this.BTN_LEVELUP?.hide();
    }

    this.updateEffectIcons(character);
  }

  /** The newest class goes on the first line, the starting class under it. */
  protected updateClassLabels(character: Creature) {
    const classes = character.classes.filter(Boolean);
    const first = classes.length > 1 ? classes[1] : classes[0];
    const second = classes.length > 1 ? classes[0] : undefined;
    this.LBL_CLASS1?.setText(first ? first.getName() : '');
    this.LBL_LEVEL1?.setText(first ? String(first.level) : '');
    this.LBL_CLASS2?.setText(second ? second.getName() : '');
    this.LBL_LEVEL2?.setText(second ? String(second.level) : '');
    for(const label of [this.LBL_CLASS1, this.LBL_LEVEL1]) first ? label?.show() : label?.hide();
    for(const label of [this.LBL_CLASS2, this.LBL_LEVEL2]) second ? label?.show() : label?.hide();
  }

  /** Colour a stat green (or orange) for a bonus and red for a penalty. */
  protected colourStat(label: GUIControl | undefined, delta: number) {
    if(!label) return;
    const c = statBonusColour(delta);
    label.setTextColor(c.r, c.g, c.b);
  }

  /** How far effects move Defense. TSL never colours it. */
  protected defenseColourDelta(character: Creature): number {
    if(GameState.GameKey === GameEngineType.TSL) return 0;
    return getEffectBonusSum(character, GameEffectType.EffectACIncrease, GameEffectType.EffectACDecrease, 1);
  }

  /** The most DEX bonus the worn armour allows, if it limits it. */
  protected armourDexCap(character: Creature): number | undefined {
    return armourDexLimit(character.equipment?.ARMOR);
  }

  /**
   * An ability score and its modifier, coloured by how far effects and items move
   * the score from its base. When only the armour limits the modifier, the modifier
   * shows as a penalty.
   */
  protected updateAbility(label: GUIControl | undefined, modLabel: GUIControl | undefined, score: number, base: number, modCap?: number) {
    const fullMod = Math.floor((score - 10) / 2);
    const mod = modCap !== undefined ? Math.min(fullMod, modCap) : fullMod;
    label?.setText(String(score));
    modLabel?.setText(formatCharacterModifier(mod));
    const delta = score - base;
    this.colourStat(label, delta);
    this.colourStat(modLabel, delta !== 0 ? delta : mod - fullMod);
  }

  /** Show the character's effect icons in LBL_GOOD1–10; LBL_MORE when there are more. */
  protected updateEffectIcons(character: Creature) {
    const icons = character.effectIconList || [];
    for(let i = 0; i < CHARACTER_EFFECT_ICON_SLOTS; i++){
      const slot = this.getControlByName('LBL_GOOD' + (i + 1));
      if(!slot) continue;
      const icon = icons[i];
      if(icon){
        if(slot.getFillTextureName() !== icon.resref) slot.setFillTextureName(icon.resref);
        slot.show();
      }else{
        slot.hide();
      }
    }
    if(icons.length > CHARACTER_EFFECT_ICON_SLOTS) this.LBL_MORE?.show();
    else this.LBL_MORE?.hide();
  }

  /**
   * Refresh the party member portrait buttons (BTN_CHANGE1, BTN_CHANGE2) to match current party order.
   */
  updatePartyMemberPortraitButtons() {
    if(this.crew.isActive()){
      this.crew.draw(this);
      return;
    }
    this.crew.drawArrows(this, false);
    this.BTN_CHANGE1?.hide();
    this.BTN_CHANGE2?.hide();
    let btn_change: GUIControl;
    for (let i = 0; i < GameState.PartyManager.party.length; i++) {
      btn_change = this.getControlByName('BTN_CHANGE' + i);
      if (btn_change) {
        const partyMember = GameState.PartyManager.party[i];
        const portraitResRef = partyMember.getPortraitResRef();
        if (i) {
          btn_change.show();
          if (btn_change.getFillTextureName() != portraitResRef) {
            btn_change.setFillTextureName(portraitResRef);
          }
        }
      }
    }
  }

  show() {
    super.show();
    this.manager.MenuTop.LBLH_CHA.onHoverIn();
    this.recalculatePosition();
    this.portraitYaw = 0;
    this.crew.reset();
    this.crew.refresh();
    this.showCharacter();
  }

  hide() {
    if(this.manager?.MenuScriptSelect?.isVisible?.()){
      this.manager.MenuScriptSelect.close();
    }
    this.clearPortraitChar();
    this.portraitTurn = 0;
    this.portraitOf = undefined;
    super.hide();
  }

  /**
   * Show the character in the 3D view: a separate copy of its appearance in a
   * neutral pose, never the live party model.
   */
  updateCharacterPortrait( creature: Creature ){
    if(!creature || !this._3dView) return;

    // Each character starts out facing the player.
    if(creature !== this.portraitOf) this.portraitYaw = 0;
    this.portraitOf = creature;

    // Light side at the top of the slider.
    const goodEvil = creature.getGoodEvil?.() ?? creature.goodEvil | 0;
    this.SLD_ALIGN?.setValue(goodEvil / 100);

    this.clearPortraitChar();
    const gen = this.portraitGen;
    this.attachPortraitCamera(creature);
    this.playCharRecAlignmentAnim(goodEvil);

    const objectCreature = new GameState.Module.Area.Creature();
    objectCreature.setAppearance(creature.appearance);
    objectCreature.goodEvil = goodEvil;
    objectCreature.setContext(this._3dView);
    if (creature.equipment?.ARMOR) {
      objectCreature.equipment.ARMOR = new GameState.Module.Area.Item(creature.equipment.ARMOR.template);
    }

    void objectCreature.loadModel().then( (model: GpuOdysseyModel) => {
      if(gen !== this.portraitGen || !this.bVisible){
        try{ model?.dispose?.(); }catch(e){}
        return;
      }
      model.position.set(0, 0, 0);
      // Facing offset for charrec_light camerahook space (+ optional BTN_3DCHAR yaw)
      model.rotation.set(0, 0, -Math.PI / 2 + this.portraitYaw);
      model.box = new Box3().setFromObject(model);
      this.char = model;
      const portraitAttachRoot = this._3dViewModel?.getRootOdysseyNode?.() || this._3dViewModel;
      portraitAttachRoot?.add(this.char);
      void TextureLoader.LoadQueue().then(() => {
        if(gen !== this.portraitGen || !this.char) return;
        this.char.playAnimation(this.getPortraitIdleAnim(goodEvil, creature), true);
        this.char.update(1.0);
      });
    });
  }

  /** The light-room animation for the character's alignment. */
  playCharRecAlignmentAnim(goodEvil: number) {
    if(!this._3dViewModel) return;
    let anim = `align${Math.floor(goodEvil / 5) + 1}`;
    if(goodEvil <= 0) anim = 'evil';
    else if(goodEvil >= 100) anim = 'good';
    if(!this._3dViewModel.playAnimation(anim)) this._3dViewModel.playAnimation(this.getPortraitIdleAnim(goodEvil));
    this._3dViewModel.update(1.0);
  }

  /** The character's idle pose: good, neutral or evil. Some droids have only their ordinary one. */
  getPortraitIdleAnim(goodEvil: number, creature?: Creature): string {
    if (this.portraitDroidTags().includes(creature?.getTag?.().toLowerCase() ?? '')) return 'pause1';
    if (goodEvil >= 60) return 'good';
    if (goodEvil >= 40) return 'neutral';
    return 'evil';
  }

  triggerControllerBumperLPress() {
    this.manager.MenuTop.BTN_INV.click();
  }

  triggerControllerBumperRPress() {
    this.manager.MenuTop.BTN_ABI.click();
  }

  /** A levels up when a level is waiting; otherwise presses the focused control. */
  triggerControllerAPress() {
    if(this.BTN_LEVELUP?.isVisible() && this.canLevelUpHere()){
      this.BTN_LEVELUP.click();
      return;
    }
    super.triggerControllerAPress();
  }

  /** Right stick left / right turns the character model. */
  triggerControllerRStickXPress(positive = false) {
    this.rotatePortrait(positive ? -10 : 10);
  }


  /** Pad button symbols drawn on this menu's controls. */
  getPadButtonGlyphs(): PadControlGlyph[] {
    const glyphs = super.getPadButtonGlyphs();
    const canLevelUp = this.canLevelUpHere();
    this.addPadGlyph(glyphs, 'a', canLevelUp ? this.BTN_LEVELUP : undefined);
    return glyphs;
  }

}
