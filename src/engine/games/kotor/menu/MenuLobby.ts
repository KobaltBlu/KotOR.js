import { GFFObject } from "@core/resource/GFFObject";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { GameMenu } from "@engine/gui";
import type { GUIButton, GUIControl, GUILabel, GUIListBox } from "@engine/gui";
import { guiTextPalette } from "@engine/gui/guiTextPalette";
import { TextureLoader } from "@engine/loaders";
import { MultiplayerManager } from "@engine/multiplayer/game/MultiplayerManager";
import { pictureOf } from "@engine/multiplayer/lobby/campaignPicture";
import { Lobby } from "@engine/multiplayer/lobby/Lobby";
import { settingsRows } from "@engine/multiplayer/lobby/lobbyRows";
import { lobbyView } from "@engine/multiplayer/lobby/lobbyView";
import type { PlayerCard, Tone } from "@engine/multiplayer/lobby/lobbyView";
import { readModFile } from "@engine/multiplayer/mods/multiplayerMods";
import { asksBeforeLeaving } from "@engine/multiplayer/multiplayerRole";
import { GameState } from "@engine/runtime/GameState";
import { ModuleSaveTable } from "@engine/save/ModuleSaveTable";
import type { SaveGame } from "@engine/save/SaveGame";
import { SWRuleSet } from "@engine/rules/SWRuleSet";

const NOBODY = 'po_no';
const READY = { r: 0.35, g: 0.95, b: 0.4 };
const MAX_CHAT = 120;

/**
 * MenuLobby class.
 *
 * Where players meet, before a game and during it: who is in and who they play,
 * what is played or about to be, and what was said. The layout comes with the multiplayer
 * mod, one for each game with the same controls in it.
 *
 * @file MenuLobby.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuLobby extends GameMenu {

  LBL_INVITE: GUILabel;
  LBL_CODE: GUILabel;
  BTN_COPY: GUIButton;
  LBL_FACE1: GUILabel;
  LBL_FACE2: GUILabel;
  LBL_NAME1: GUILabel;
  LBL_NAME2: GUILabel;
  LBL_HERO1: GUILabel;
  LBL_HERO2: GUILabel;
  LBL_CLASS1: GUILabel;
  LBL_CLASS2: GUILabel;
  LBL_STATE1: GUILabel;
  LBL_STATE2: GUILabel;
  LBL_GAME: GUILabel;
  LBL_PICTURE: GUILabel;
  LBL_INFO1: GUILabel;
  LBL_INFO2: GUILabel;
  LBL_INFO3: GUILabel;
  LBL_INFO4: GUILabel;
  LBL_NOTE: GUILabel;
  BTN_CAMPAIGN: GUIButton;
  LB_CHAT: GUIListBox;
  BTN_CHAT: GUIButton;
  BTN_LAUNCH: GUIButton;
  BTN_SETTINGS: GUIButton;
  BTN_BACK: GUIButton;

  /** What each label was last given, and how tall one line of it is. */
  private written = new Map<GUIControl, string>();
  private lineHeights = new Map<GUIControl, number>();
  private shownLines?: string[];
  private shownPicture = '';

  constructor(){
    super();
    this.gui_resref = 'mp_lobby';
    this.background = '1600x1200back';
    this.voidFill = true;
  }

  /** No module is loaded yet, so the layout is read from the mod itself. */
  async loadMenu(): Promise<GameMenu> {
    this.tGuiPanel = null;
    try{
      const layout = await readModFile(this.gui_resref, ResourceTypes.gui);
      if(!layout) return this;
      await this.loadBackground();
      this.menuGFF = new GFFObject(layout);
      await this.buildMenu(this.menuGFF);
    }catch(e){
      this.tGuiPanel = null;
      console.error('Could not open the lobby screen', e);
    }
    return this;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    const onClick = (button: GUIButton, act: () => void) => button.addEventListener('click', (e) => {
      e.stopPropagation();
      act();
    });
    onClick(this.BTN_COPY, () => void Lobby.copyInvite(Lobby.invite[0]));
    onClick(this.BTN_CAMPAIGN, () => {
      if(Lobby.isHost) this.manager.MenuSaveLoad.pick((save) => void Lobby.choose(save));
      else MultiplayerManager.guest?.makeHero();
    });
    onClick(this.BTN_CHAT, () => this.manager.MenuTextEntry.ask('Message', '', MAX_CHAT, (text) => Lobby.chat(text)));
    onClick(this.BTN_LAUNCH, () => {
      if(GameState.module) this.goBack();
      else if(Lobby.isHost) Lobby.launch();
      else Lobby.toggleReady();
    });
    onClick(this.BTN_SETTINGS, () => this.manager.MenuMultiplayer.openPage('Lobby Settings', settingsRows));
    onClick(this.BTN_BACK, () => {
      // Nobody else is affected yet.
      if(Lobby.isHost && !Lobby.players.some((p) => !p.isHost && p.connected)) Lobby.leave();
      else if(Lobby.isHost || !GameState.module) asksBeforeLeaving(() => {});
      else asksBeforeLeaving(() => GameState.GameOverManager.QuitToMainMenu());
    });
    this._button_a = this.BTN_LAUNCH;
    this._button_b = this.BTN_BACK;
    this._button_x = this.BTN_CHAT;
    this._button_y = this.BTN_SETTINGS;
  }

  show(): void {
    super.show();
    this.selectedControl = this.BTN_LAUNCH;
    Lobby.onChanged = () => this.refresh();
    this.refresh();
  }

  hide(): void {
    super.hide();
    Lobby.onChanged = undefined;
  }

  /** Back to the game's own options. The list of ways to play lies between them, and would open this again. */
  private goBack(): void {
    this.manager.MenuMultiplayer.close();
    this.close();
  }

  /** Shows the lobby as it is now, or goes away with it. */
  refresh(): void {
    if(!this.bVisible) return;
    if(!Lobby.isActive){
      this.close();
      return;
    }
    const { campaign, isHost } = Lobby;
    const { module } = GameState;
    const view = lobbyView({
      isHost, campaign, selfId: Lobby.self?.id ?? -1, players: Lobby.players, invite: Lobby.invite,
      hasHero: !!MultiplayerManager.guest?.heroName, now: Date.now() / 1000,
      linkOf: (player) => Lobby.linkOf(player),
      playing: module && { place: ModuleSaveTable.getAreaNameForModule(module.filename) || module.area?.getName() || '', seconds: GameState.time },
    });
    // Going back must not end a game that is on.
    this._button_b = module ? this.BTN_LAUNCH : this.BTN_BACK;
    this.write(this.LBL_INVITE, view.inviteLabel);
    this.write(this.LBL_CODE, view.code);
    this.toggle(this.BTN_COPY, view.canCopy);
    this.showCard(view.cards[0], this.LBL_FACE1, this.LBL_NAME1, this.LBL_HERO1, this.LBL_CLASS1, this.LBL_STATE1);
    this.showCard(view.cards[1], this.LBL_FACE2, this.LBL_NAME2, this.LBL_HERO2, this.LBL_CLASS2, this.LBL_STATE2);
    this.write(this.LBL_GAME, view.game);
    [this.LBL_INFO1, this.LBL_INFO2, this.LBL_INFO3, this.LBL_INFO4].forEach((label, i) => this.write(label, view.info[i]));
    this.write(this.LBL_NOTE, view.note);
    this.BTN_CAMPAIGN.setText(view.change);
    this.toggle(this.BTN_CAMPAIGN, !!view.change);
    this.BTN_LAUNCH.setText(view.main.label);
    const { r, g, b } = view.main.isReady ? READY : this.BTN_LAUNCH.defaultColor;
    this.BTN_LAUNCH.setTextColor(r, g, b);
    this.BTN_BACK.setText(view.back);
    this.showChat();
    if(module) void this.showPicture(0, `load_${module.filename.toLowerCase()}`);
    else void this.showPicture(campaign.picture, campaign.art, Lobby.save);
  }

  private toggle(control: GUIControl, isShown: boolean): void {
    if(isShown) control.show();
    else control.hide();
  }

  private showCard(card: PlayerCard, face: GUILabel, name: GUILabel, hero: GUILabel, cls: GUILabel, state: GUILabel): void {
    face.setFillTextureName(card.face || NOBODY);
    void TextureLoader.Load(card.face || NOBODY);
    this.write(name, card.name);
    this.write(hero, card.hero);
    const className = card.classId === undefined ? undefined : SWRuleSet.classes[card.classId]?.getName();
    this.write(cls, className ? `${className} ${card.level}` : '');
    this.write(state, card.state, card.tone);
  }

  /** One line; what does not fit is cut short. */
  private write(label: GUILabel, text: string, tone: Tone = 'plain'): void {
    if(tone !== 'plain'){
      const { r, g, b } = tone === 'ready' ? READY : guiTextPalette().highlight;
      label.setTextColor(r, g, b);
    }
    // The game reads <...> in its text as a token to fill in.
    let shown = text.replace(/[<>]/g, '');
    if(this.written.get(label) === shown) return;
    this.written.set(label, shown);
    if(!this.lineHeights.has(label)){
      label.setText('A');
      this.lineHeights.set(label, label.textSize.y);
    }
    label.setText(shown);
    while(shown.length > 1 && label.textSize.y > this.lineHeights.get(label)! * 1.5){
      shown = shown.slice(0, -1).trimEnd();
      label.setText(`${shown}...`);
    }
  }

  private showChat(): void {
    if(this.shownLines === Lobby.lines) return;
    this.shownLines = Lobby.lines;
    this.LB_CHAT.setItems(Lobby.lines);
    this.LB_CHAT.scroll = this.LB_CHAT.maxScroll;
  }

  /** The host has the save itself; guests are sent its picture. */
  private async showPicture(id: number, art: string, save?: SaveGame): Promise<void> {
    const sent = pictureOf(id);
    const key = `${save?.directory ?? ''} ${art} ${sent?.name ?? ''}`;
    if(key === this.shownPicture) return;
    this.shownPicture = key;
    const picture = sent ?? await (save ? save.getThumbnail() : art ? TextureLoader.Load(art) : undefined);
    if(key === this.shownPicture) this.LBL_PICTURE.setFillTexture(picture);
  }
}
