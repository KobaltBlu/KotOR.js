
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { AnalogInput } from "@engine/controls/AnalogInput";
import { GamePad } from "@engine/controls/GamePad";
import { KeyInput } from "@engine/controls/KeyInput";
import { Keyboard } from "@engine/controls/Keyboard";
import { keyDisplayName } from "@engine/controls/keyNames";
import { KeyMapAction } from "@core/enums/controls/KeyMapAction";
import { TwoDAManager } from "@core/managers/TwoDAManager";
import type { INIConfig } from "@engine/runtime/INIConfig";

type KeymapProcessorCallback = (map: Keymap, delta: number) => void;

/**
 * Keymap class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file Keymap.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class Keymap {

  disabled:     boolean = false;
  actionstrref: number  = -1;
  descstrref:   number  = -1;
  language0:    number  =  0; //keycode?
  /** Language0 from keymap.2da before INI remap (ResetToDefault source). */
  defaultLanguage0: number = 0;
  /** The bound key's name, as game texts show it. */
  character:    string  = '';
  page:         number  =  0;
  sortpos:      number  = -1;
  name:         string  = '';
  remappable:   boolean = false;
  forcedisplay: boolean = false;

  /** Working binding while the key mapper menu is open (committed on Accept). */
  editLanguage0: number = 0;
  editCharacter: string = '';
  editDirty: boolean = false;

  icpc:       boolean = false;
  icminigame: boolean = false;
  icpcgui:    boolean = false;
  icdialog:   boolean = false;
  icfreelook: boolean = false;
  icmovie:    boolean = false;

  /** Held down, the action happens again after `repeatwait` ms and then every `repeatrate` ms. */
  repeatable: boolean = false;
  repeatwait: number = -1;
  repeatrate: number = -1;
  private repeatTimer: number = 0;
  scale:      number =  0;
  scalemag:   number =  0;
  scaleexp:   number =  0;

  keyboardInput: KeyInput;
  gamepadInput: KeyInput|AnalogInput;
  label: string;

  tokenRegEx: RegExp;

  processCallback?: KeymapProcessorCallback;

  setProcessor(callback: KeymapProcessorCallback){
    this.processCallback = callback;
  }

  /** Whether the action happens this frame: on the press and, for a repeating one, while the key stays down. */
  fires(delta: number = 0): boolean {
    if(this.gamepadInput?.pressed) return true;
    if(this.keyboardInput?.pressed){
      this.repeatTimer = this.repeatwait;
      return true;
    }
    if(!this.repeatable || !(this.repeatrate > 0) || !this.keyboardInput?.down) return false;
    this.repeatTimer -= delta * 1000;
    if(this.repeatTimer > 0) return false;
    this.repeatTimer = this.repeatrate;
    return true;
  }

  /** keymap category_flags from ICPC* columns. */
  getCategoryFlags(): number {
    let flags = 0;
    if(this.icpc) flags |= 0x01;
    if(this.icminigame) flags |= 0x02;
    if(this.icpcgui) flags |= 0x04;
    if(this.icdialog) flags |= 0x08;
    if(this.icfreelook) flags |= 0x10;
    if(this.icmovie) flags |= 0x20;
    return flags;
  }

  /** Begin a key-mapper edit session from the live binding. */
  beginEditSession(){
    this.editLanguage0 = this.language0;
    this.editCharacter = keyDisplayName(this.language0);
    this.editDirty = false;
  }

  /** CreateOption visibility: remappable or forcedisplay, not disabled. */
  isKeyMapperVisible(): boolean {
    if(this.disabled) return false;
    return this.remappable || this.forcedisplay;
  }

  static From2DA(row: any = {}){
    const keymap = new Keymap();

    if(typeof row.disabled !== 'undefined')     keymap.disabled     = row.disabled      == '****' ? false : parseInt(row.disabled) ? true : false;
    if(typeof row.actionstrref !== 'undefined') keymap.actionstrref = row.actionstrref  == '****' ? -1    : parseInt(row.actionstrref);
    if(typeof row.descstrref !== 'undefined')   keymap.descstrref   = row.descstrref    == '****' ? -1    : parseInt(row.descstrref);
    if(typeof row.language0 !== 'undefined')    keymap.language0    = row.language0     == '****' ? 0     : parseInt(row.language0);
    if(typeof row.character !== 'undefined')    keymap.character    = row.character     == '****' ? ''    : row.character;
    if(typeof row.page !== 'undefined')         keymap.page         = row.page          == '****' ? 0     : parseInt(row.page);
    if(typeof row.sortpos !== 'undefined')      keymap.sortpos      = row.sortpos       == '****' ? -1    : parseInt(row.sortpos);
    if(typeof row.name !== 'undefined')         keymap.name         = row.name          == '****' ? ''    : row.name;
    if(typeof row.remappable !== 'undefined')   keymap.remappable   = row.remappable    == '****' ? false : parseInt(row.remappable) ? true : false;
    if(typeof row.forcedisplay !== 'undefined') keymap.forcedisplay = row.forcedisplay  == '****' ? false : parseInt(row.forcedisplay) ? true : false;

    keymap.defaultLanguage0 = keymap.language0;
    keymap.editLanguage0 = keymap.language0;
    keymap.editCharacter = keymap.character;
    keymap.editDirty = false;

    if(typeof row.icpc !== 'undefined')         keymap.icpc         = row.icpc          == '****' ? false : parseInt(row.icpc) ? true : false;
    if(typeof row.icminigame !== 'undefined')   keymap.icminigame   = row.icminigame    == '****' ? false : parseInt(row.icminigame) ? true : false;
    if(typeof row.icpcgui !== 'undefined')      keymap.icpcgui      = row.icpcgui       == '****' ? false : parseInt(row.icpcgui) ? true : false;
    if(typeof row.icdialog !== 'undefined')     keymap.icdialog     = row.icdialog      == '****' ? false : parseInt(row.icdialog) ? true : false;
    if(typeof row.icfreelook !== 'undefined')   keymap.icfreelook   = row.icfreelook    == '****' ? false : parseInt(row.icfreelook) ? true : false;
    if(typeof row.icmovie !== 'undefined')      keymap.icmovie      = row.icmovie       == '****' ? false : parseInt(row.icmovie) ? true : false;

    if(typeof row.repeatable !== 'undefined')   keymap.repeatable   = row.repeatable    == '****' ? false : parseInt(row.repeatable) ? true : false;
    if(typeof row.repeatwait !== 'undefined')   keymap.repeatwait   = row.repeatwait    == '****' ? -1    : parseInt(row.repeatwait);
    if(typeof row.repeatrate !== 'undefined')   keymap.repeatrate   = row.repeatrate    == '****' ? -1    : parseInt(row.repeatrate);
    if(typeof row.scale !== 'undefined')        keymap.scale        = row.scale         == '****' ?  0    : parseInt(row.scale);
    if(typeof row.scalemag !== 'undefined')     keymap.scalemag     = row.scalemag      == '****' ? -1    : parseInt(row.scalemag);
    if(typeof row.scaleexp !== 'undefined')     keymap.scaleexp     = row.scaleexp      == '****' ? -1    : parseInt(row.scaleexp);
    if(typeof row.__rowlabel !== 'undefined')   keymap.label        = row.__rowlabel;

    keymap.tokenRegEx = new RegExp(`<${keymap.name}>`, 'gm');

    return keymap;
  }
}

interface KeyMapperActions {
  action200: Keymap;
  action201: Keymap;
  action202: Keymap;
  action203: Keymap;
  action204: Keymap;
  action205: Keymap;
  action206: Keymap;
  action207: Keymap;
  action208: Keymap;
  action209: Keymap;
  action210: Keymap;
  action211: Keymap;
  action212: Keymap;
  action213: Keymap;
  action214: Keymap;
  action215: Keymap;
  action216: Keymap;
  action217: Keymap;
  action218: Keymap;
  action219: Keymap;
  action220: Keymap;
  action221: Keymap;
  action222: Keymap;
  action223: Keymap;
  action224: Keymap;
  action225: Keymap;
  action226: Keymap;
  action227: Keymap;
  action228: Keymap;
  action229: Keymap;
  action230: Keymap;
  action231: Keymap;
  action232: Keymap;
  action233: Keymap;
  action234: Keymap;
  action235: Keymap;
  action236: Keymap;
  action237: Keymap;
  action238: Keymap;
  action239: Keymap;
  action240: Keymap;
  action241: Keymap;
  action242: Keymap;
  action243: Keymap;
  action244: Keymap;
  action245: Keymap;
  action246: Keymap;
  action247: Keymap;
  action248: Keymap;
  action249: Keymap;
  action250: Keymap;
  action251: Keymap;
  action252: Keymap;
  action253: Keymap;
  action254: Keymap;
  action255: Keymap;
  action256: Keymap;
  action257: Keymap;
  action258: Keymap;
  action259: Keymap;
  action260: Keymap;
  action261: Keymap;
  action262: Keymap;
  action263: Keymap;
  action264: Keymap;
  action265: Keymap;
  action268: Keymap;

  action280a: Keymap;
  action280b: Keymap;
  action281a: Keymap;
  action281b: Keymap;
  action282a: Keymap;
  action282b: Keymap;
  action283a: Keymap;
  action283b: Keymap;
  action284a: Keymap;
  action284b: Keymap;
  action285a: Keymap;
  action285b: Keymap;
  action286a: Keymap;
  action286b: Keymap;

  action900: Keymap;
  action901: Keymap;

  action1001: Keymap;
  action1002: Keymap;
  action1003: Keymap;
  action1004: Keymap;
  action1005: Keymap;
  action1100: Keymap;

  action901m: Keymap;
}

export class KeyMapper {

  static Actions: KeyMapperActions = {
    action200: undefined,
    action201: undefined,
    action202: undefined,
    action203: undefined,
    action204: undefined,
    action205: undefined,
    action206: undefined,
    action207: undefined,
    action208: undefined,
    action209: undefined,
    action210: undefined,
    action211: undefined,
    action212: undefined,
    action213: undefined,
    action214: undefined,
    action215: undefined,
    action216: undefined,
    action217: undefined,
    action218: undefined,
    action219: undefined,
    action220: undefined,
    action221: undefined,
    action222: undefined,
    action223: undefined,
    action224: undefined,
    action225: undefined,
    action226: undefined,
    action227: undefined,
    action228: undefined,
    action229: undefined,
    action230: undefined,
    action231: undefined,
    action232: undefined,
    action233: undefined,
    action234: undefined,
    action235: undefined,
    action236: undefined,
    action237: undefined,
    action238: undefined,
    action239: undefined,
    action240: undefined,
    action241: undefined,
    action242: undefined,
    action243: undefined,
    action244: undefined,
    action245: undefined,
    action246: undefined,
    action247: undefined,
    action248: undefined,
    action249: undefined,
    action250: undefined,
    action251: undefined,
    action252: undefined,
    action253: undefined,
    action254: undefined,
    action255: undefined,
    action256: undefined,
    action257: undefined,
    action258: undefined,
    action259: undefined,
    action260: undefined,
    action261: undefined,
    action262: undefined,
    action263: undefined,
    action264: undefined,
    action265: undefined,
    action268: undefined,

    action280a: undefined,
    action280b: undefined,
    action281a: undefined,
    action281b: undefined,
    action282a: undefined,
    action282b: undefined,
    action283a: undefined,
    action283b: undefined,
    action284a: undefined,
    action284b: undefined,
    action285a: undefined,
    action285b: undefined,
    action286a: undefined,
    action286b: undefined,

    action900: undefined,
    action901: undefined,

    action1001: undefined,
    action1002: undefined,
    action1003: undefined,
    action1004: undefined,
    action1005: undefined,
    action1100: undefined,
    action901m: undefined,
  };

  static ACTIONS_ALL: Keymap[] = [];
  static ACTIONS_INGAME: Keymap[] = [];
  static ACTIONS_MINIGAME: Keymap[] = [];
  static ACTIONS_GUI: Keymap[] = [];
  static ACTIONS_DIALOG: Keymap[] = [];
  static ACTIONS_FREELOOK: Keymap[] = [];
  static ACTIONS_MOVIE: Keymap[] = [];

  static Init(){
    const keymap_table = TwoDAManager.datatables.get('keymap');
    if(keymap_table){
      KeyMapper.ACTIONS_INGAME = [];
      KeyMapper.ACTIONS_MINIGAME = [];
      KeyMapper.ACTIONS_GUI = [];
      KeyMapper.ACTIONS_DIALOG = [];
      KeyMapper.ACTIONS_FREELOOK = [];
      KeyMapper.ACTIONS_MOVIE = [];
      const rows = Object.values(keymap_table.rows);
      for(let i = 0; i < rows.length; i++){
        const row: any = rows[i];
        const map = Keymap.From2DA(row);
        (KeyMapper.Actions as any)[row.__rowlabel.toLowerCase()] = map;
                            KeyMapper.ACTIONS_ALL.push(map);
        if(map.icpc)        KeyMapper.ACTIONS_INGAME.push(map);
        if(map.icminigame)  KeyMapper.ACTIONS_MINIGAME.push(map);
        if(map.icpcgui)     KeyMapper.ACTIONS_GUI.push(map);
        if(map.icdialog)    KeyMapper.ACTIONS_DIALOG.push(map);
        if(map.icfreelook)  KeyMapper.ACTIONS_FREELOOK.push(map);
        if(map.icmovie)     KeyMapper.ACTIONS_MOVIE.push(map);
      }

      if(typeof KeyMapper.Actions[KeyMapAction.WALKMODIFY] === 'undefined'){
        this.CreateCustomAction(KeyMapAction.WALKMODIFY, {
          name: 'WALKMODIFY',
          remappable: 0,
          icpc: 1,
        });
      }

      //Custom KeyMappings
      this.CreateCustomAction(KeyMapAction.DialogAbort, {
        name: 'DialogAbort',
        remappable: 0,
        icdialog: 1,
      });

      this.CreateCustomAction(KeyMapAction.DialogSkip, {
        name: 'DialogSkip',
        remappable: 0,
        icdialog: 1,
      });

      this.CreateCustomAction(KeyMapAction.FlyUp, {
        name: 'FlyUp',
        remappable: 0,
        icpc: 1,
      });

      this.CreateCustomAction(KeyMapAction.FlyDown, {
        name: 'FlyDown',
        remappable: 0,
        icpc: 1,
      });

      this.CreateCustomAction(KeyMapAction.ResolutionScaleUp, {
        name: 'ResolutionScaleUp',
        remappable: 0,
        icpc: 1,
      });

      this.CreateCustomAction(KeyMapAction.ResolutionScaleDown, {
        name: 'ResolutionScaleDown',
        remappable: 0,
        icpc: 1,
      });

      this.CreateCustomAction(KeyMapAction.ResolutionScaleReset, {
        name: 'ResolutionScaleReset',
        remappable: 0,
        icpc: 1,
      });

      this.CreateCustomAction(KeyMapAction.MovieSkip, {
        name: 'MovieSkip',
        remappable: 0,
        icmovie: 1,
      });

      // Aspyr TSL GOG — Y opens GamepadMenu (UI deferred; keep action for processors).
      if(typeof KeyMapper.Actions[KeyMapAction.GamepadQuickMenu] === 'undefined'){
        this.CreateCustomAction(KeyMapAction.GamepadQuickMenu, {
          name: 'GamepadQuickMenu',
          remappable: 0,
          icpc: 1,
          icpcgui: 1,
          icfreelook: 1,
        });
      }

      // Ensure action-menu navigate actions exist for Aspyr d-pad (may be absent from keymap.2da).
      const ensureActionMenuNav = (action: KeyMapAction, name: string) => {
        if(typeof KeyMapper.Actions[action] === 'undefined'){
          this.CreateCustomAction(action, {
            name,
            remappable: 0,
            icpc: 1,
          });
        }
      };
      ensureActionMenuNav(KeyMapAction.ActionMenuLeft, 'ActionMenuLeft');
      ensureActionMenuNav(KeyMapAction.ActionMenuRight, 'ActionMenuRight');
      ensureActionMenuNav(KeyMapAction.ActionMenuUp, 'ActionMenuUp');
      ensureActionMenuNav(KeyMapAction.ActionMenuDown, 'ActionMenuDown');

      // LB/RB must run in GUI menus (PrevSWInGameGui / NextSWInGameGui).
      const ensureGuiPadNav = (action: KeyMapAction) => {
        const map = KeyMapper.Actions[action];
        if(!map) return;
        if(!map.icpcgui){
          map.icpcgui = true;
          KeyMapper.ACTIONS_GUI.push(map);
        }
      };
      ensureGuiPadNav(KeyMapAction.PrevMenu);
      ensureGuiPadNav(KeyMapAction.NextMenu);

      if(typeof KeyMapper.Actions[KeyMapAction.SwitchWeaps] === 'undefined'){
        this.CreateCustomAction(KeyMapAction.SwitchWeaps, {
          name: 'SwitchWeaps',
          remappable: 0,
          icpc: 1,
        });
      }

      if(typeof KeyMapper.Actions[KeyMapAction.DefaultAction] === 'undefined'){
        this.CreateCustomAction(KeyMapAction.DefaultAction, {
          name: 'DefaultAction',
          remappable: 0,
          icpc: 1,
        });
      }
    }
  }

  static CreateCustomAction(action: KeyMapAction, props: any = {}){
    KeyMapper.Actions[action] = Keymap.From2DA(props);
    if(KeyMapper.Actions[action].icpc)        KeyMapper.ACTIONS_INGAME.push(KeyMapper.Actions[action]);
    if(KeyMapper.Actions[action].icminigame)  KeyMapper.ACTIONS_MINIGAME.push(KeyMapper.Actions[action]);
    if(KeyMapper.Actions[action].icpcgui)     KeyMapper.ACTIONS_GUI.push(KeyMapper.Actions[action]);
    if(KeyMapper.Actions[action].icdialog)    KeyMapper.ACTIONS_DIALOG.push(KeyMapper.Actions[action]);
    if(KeyMapper.Actions[action].icfreelook)  KeyMapper.ACTIONS_FREELOOK.push(KeyMapper.Actions[action]);
    if(KeyMapper.Actions[action].icmovie)     KeyMapper.ACTIONS_MOVIE.push(KeyMapper.Actions[action]);
  }

  static ProcessMappings(mode: EngineMode, delta: number = 0){
    switch(mode){
      case EngineMode.INGAME:
        KeyMapper.ACTIONS_INGAME.map( keymap => {
          if(typeof keymap.processCallback === 'function'){
            keymap.processCallback(keymap, delta);
          }
        });
      break;
      case EngineMode.MINIGAME:
        KeyMapper.ACTIONS_MINIGAME.map( keymap => {
          if(typeof keymap.processCallback === 'function'){
            keymap.processCallback(keymap, delta);
          }
        });
      break;
      case EngineMode.GUI:
        KeyMapper.ACTIONS_GUI.map( keymap => {
          if(typeof keymap.processCallback === 'function'){
            keymap.processCallback(keymap, delta);
          }
        });
      break;
      case EngineMode.DIALOG:
        KeyMapper.ACTIONS_DIALOG.map( keymap => {
          if(typeof keymap.processCallback === 'function'){
            keymap.processCallback(keymap, delta);
          }
        });
      break;
      case EngineMode.FREELOOK:
        KeyMapper.ACTIONS_FREELOOK.map( keymap => {
          if(typeof keymap.processCallback === 'function'){
            keymap.processCallback(keymap, delta);
          }
        });
      break;
      case EngineMode.MOVIE:
        KeyMapper.ACTIONS_MOVIE.map( keymap => {
          if(typeof keymap.processCallback === 'function'){
            keymap.processCallback(keymap, delta);
          }
        });
      break;
    }
  }

  static BindKeyboard(keyboard: Keyboard, iniConfig: INIConfig){
    // Earlier saves here used lower-case names; one still there is the player's latest choice.
    const mapping = iniConfig.getProperty('Keymapping') || {};
    const isLower = (name: string) => name === name.toLowerCase();
    const remappedKeys = Object.fromEntries(
      Object.keys(mapping).sort((a, b) => Number(isLower(a)) - Number(isLower(b))).map((k) => [k.toLowerCase(), mapping[k]])
    );
    const unassigned = new Set<Keymap>();
    for(let i = 0; i < KeyMapper.ACTIONS_ALL.length; i++){
      const keyMap = KeyMapper.ACTIONS_ALL[i];

      if(typeof remappedKeys[keyMap.label] === 'number'){
        keyMap.language0 = remappedKeys[keyMap.label] as number;
      }
      keyMap.character = keyDisplayName(keyMap.language0);

      const action: KeyInput = (keyboard.action as any)[language0ToKeyCode(keyMap.language0)];
      if(action){
        keyMap.keyboardInput = action;
      }else if(remappedKeys[keyMap.label] === 0){
        // The player gave its key to another action: it answers to none until it gets a new one.
        keyMap.keyboardInput = undefined;
        unassigned.add(keyMap);
      }
    }

    // swoop/turret defaults when keymap.2da/INI left MG actions unbound
    // (language0 failed to resolve to a KeyInput).
    const bindMgDefault = (action: KeyMapAction, key: KeyInput | undefined) => {
      if(!key){ return; }
      const map = KeyMapper.Actions[action];
      if(map && !map.keyboardInput && !unassigned.has(map)){
        map.keyboardInput = key;
      }
    };
    bindMgDefault(KeyMapAction.MGActionUp, keyboard.action.KeyW);
    bindMgDefault(KeyMapAction.MGActionDown, keyboard.action.KeyS);
    bindMgDefault(KeyMapAction.MGActionLeft, keyboard.action.KeyA);
    bindMgDefault(KeyMapAction.MGActionRight, keyboard.action.KeyD);
    bindMgDefault(KeyMapAction.MGshoot, keyboard.action.Space);
    bindMgDefault(KeyMapAction.PauseMinigame, keyboard.action.Escape);
    // Dialog: Enter skips the line or picks the highlighted reply.
    bindMgDefault(KeyMapAction.DialogSkip, keyboard.action.Enter);

    //Movement
    /*KeyMapper.Actions[KeyMapAction.ActionUp].keyboardInput = keyboard.action.KeyW;
    KeyMapper.Actions[KeyMapAction.ActionDown].keyboardInput = keyboard.action.KeyS;
    KeyMapper.Actions[KeyMapAction.ActionLeft].keyboardInput = keyboard.action.KeyZ;
    KeyMapper.Actions[KeyMapAction.ActionRight].keyboardInput = keyboard.action.KeyC;
    KeyMapper.Actions[KeyMapAction.CameraRotateLeft].keyboardInput = keyboard.action.KeyA;
    KeyMapper.Actions[KeyMapAction.CameraRotateRight].keyboardInput = keyboard.action.KeyD;
    KeyMapper.Actions[KeyMapAction.Freelook].keyboardInput = keyboard.action.CapsLock;
    KeyMapper.Actions[KeyMapAction.LeftLookabout].keyboardInput = keyboard.action.ControlLeft;
    KeyMapper.Actions[KeyMapAction.GUI].keyboardInput = keyboard.action.Escape;
    KeyMapper.Actions[KeyMapAction.SelectPrev].keyboardInput = keyboard.action.KeyQ;
    KeyMapper.Actions[KeyMapAction.SelectNext].keyboardInput = keyboard.action.KeyE;
    KeyMapper.Actions[KeyMapAction.WALKMODIFY].keyboardInput = keyboard.action.KeyB;*/

    //Game
    /*KeyMapper.Actions[KeyMapAction.Pause].keyboardInput = keyboard.action.Pause;
    KeyMapper.Actions[KeyMapAction.Pause1].keyboardInput = keyboard.action.Space;
    KeyMapper.Actions[KeyMapAction.DefaultAction].keyboardInput = keyboard.action.KeyR;

    KeyMapper.Actions[KeyMapAction.TargetLeftAct].keyboardInput = keyboard.action.Digit1;
    KeyMapper.Actions[KeyMapAction.TargetMiddleAct].keyboardInput = keyboard.action.Digit2;
    KeyMapper.Actions[KeyMapAction.TargetRightAct].keyboardInput = keyboard.action.Digit3;

    KeyMapper.Actions[KeyMapAction.PersonalPowerAct].keyboardInput = keyboard.action.Digit4;
    KeyMapper.Actions[KeyMapAction.PersonalMedicalAct].keyboardInput = keyboard.action.Digit5;
    KeyMapper.Actions[KeyMapAction.PersonalOtherAct].keyboardInput = keyboard.action.Digit6;
    KeyMapper.Actions[KeyMapAction.PersonalMinesAct].keyboardInput = keyboard.action.Digit7;

    KeyMapper.Actions[KeyMapAction.Messages].keyboardInput = keyboard.action.KeyJ;
    KeyMapper.Actions[KeyMapAction.Map].keyboardInput = keyboard.action.KeyM;
    KeyMapper.Actions[KeyMapAction.Quests].keyboardInput = keyboard.action.KeyL;
    KeyMapper.Actions[KeyMapAction.SkillsAndFeats].keyboardInput = keyboard.action.KeyK;
    KeyMapper.Actions[KeyMapAction.Options].keyboardInput = keyboard.action.KeyO;
    KeyMapper.Actions[KeyMapAction.Character].keyboardInput = keyboard.action.KeyP;
    KeyMapper.Actions[KeyMapAction.Inventory].keyboardInput = keyboard.action.KeyI;
    KeyMapper.Actions[KeyMapAction.Equip].keyboardInput = keyboard.action.KeyU;

    KeyMapper.Actions[KeyMapAction.CancleCombat].keyboardInput = keyboard.action.KeyF;
    KeyMapper.Actions[KeyMapAction.ChangeChar].keyboardInput = keyboard.action.Tab;
    KeyMapper.Actions[KeyMapAction.PartyActive].keyboardInput = keyboard.action.KeyV;
    KeyMapper.Actions[KeyMapAction.STEALTH].keyboardInput = keyboard.action.KeyG;
    KeyMapper.Actions[KeyMapAction.Flourish].keyboardInput = keyboard.action.KeyX;
    KeyMapper.Actions[KeyMapAction.ToolTips].keyboardInput = keyboard.action.KeyT;

    KeyMapper.Actions[KeyMapAction.Quicksave].keyboardInput = keyboard.action.F4;
    KeyMapper.Actions[KeyMapAction.QUICKLOAD].keyboardInput = keyboard.action.F5;

    KeyMapper.Actions[KeyMapAction.PrevMenu].keyboardInput = keyboard.action.KeyQ;
    KeyMapper.Actions[KeyMapAction.NextMenu].keyboardInput = keyboard.action.KeyE;
    KeyMapper.Actions[KeyMapAction.ClearOneAction].keyboardInput = keyboard.action.KeyY;*/

    //MiniGame
    /*KeyMapper.Actions[KeyMapAction.MGActionUp].keyboardInput = keyboard.action.KeyW;
    KeyMapper.Actions[KeyMapAction.MGActionDown].keyboardInput = keyboard.action.KeyS;
    KeyMapper.Actions[KeyMapAction.MGActionLeft].keyboardInput = keyboard.action.KeyA;
    KeyMapper.Actions[KeyMapAction.MGActionRight].keyboardInput = keyboard.action.KeyD;
    KeyMapper.Actions[KeyMapAction.MGshoot].keyboardInput = keyboard.action.Space;
    KeyMapper.Actions[KeyMapAction.PauseMinigame].keyboardInput = keyboard.action.Escape;*/

    //Dialog
    /*KeyMapper.Actions[KeyMapAction.Dialog1].keyboardInput = keyboard.action.Digit1;
    KeyMapper.Actions[KeyMapAction.Dialog2].keyboardInput = keyboard.action.Digit2;
    KeyMapper.Actions[KeyMapAction.Dialog3].keyboardInput = keyboard.action.Digit3;
    KeyMapper.Actions[KeyMapAction.Dialog4].keyboardInput = keyboard.action.Digit4;
    KeyMapper.Actions[KeyMapAction.Dialog5].keyboardInput = keyboard.action.Digit5;
    KeyMapper.Actions[KeyMapAction.Dialog6].keyboardInput = keyboard.action.Digit6;
    KeyMapper.Actions[KeyMapAction.Dialog7].keyboardInput = keyboard.action.Digit7;
    KeyMapper.Actions[KeyMapAction.Dialog8].keyboardInput = keyboard.action.Digit8;
    KeyMapper.Actions[KeyMapAction.Dialog9].keyboardInput = keyboard.action.Digit9;
    KeyMapper.Actions[KeyMapAction.DialogSkip].keyboardInput = keyboard.action.Space;*/

    //Custom Mappings
    KeyMapper.Actions[KeyMapAction.FlyUp].keyboardInput = keyboard.action.NumpadAdd;
    KeyMapper.Actions[KeyMapAction.FlyDown].keyboardInput = keyboard.action.NumpadSubtract;
    KeyMapper.Actions[KeyMapAction.ResolutionScaleUp].keyboardInput = keyboard.action.NumpadAdd;
    KeyMapper.Actions[KeyMapAction.ResolutionScaleDown].keyboardInput = keyboard.action.NumpadSubtract;
    KeyMapper.Actions[KeyMapAction.ResolutionScaleReset].keyboardInput = keyboard.action.Numpad0;

    //Movie
    KeyMapper.Actions[KeyMapAction.MovieSkip].keyboardInput = keyboard.action.Escape;

  }

  /**
   * Aspyr TSL GOG default gamepad layout (shared K1/K2).
   * LS locomotion / RS chase look are handled in IngameControls.Update.
   * LB/RB → target cycle in play, menu tabs in menus; LT/RT also cycle targets in play.
   */
  static BindGamepad(gamepad: GamePad){
    const clearPad = (action: KeyMapAction) => {
      const map = this.Actions[action];
      if(map) map.gamepadInput = undefined;
    };

    // Unbind prior / non-Aspyr pad routes
    clearPad(KeyMapAction.STEALTH);
    clearPad(KeyMapAction.Pause);
    clearPad(KeyMapAction.AlternateActions);
    clearPad(KeyMapAction.ClearOneAction);
    clearPad(KeyMapAction.ActionUp);
    clearPad(KeyMapAction.ActionDown);
    clearPad(KeyMapAction.ActionLeft);
    clearPad(KeyMapAction.ActionRight);
    clearPad(KeyMapAction.CameraRotateLeft);
    clearPad(KeyMapAction.CameraRotateRight);
    clearPad(KeyMapAction.MoveForward);
    clearPad(KeyMapAction.MoveBack);
    clearPad(KeyMapAction.StrafeLeft);
    clearPad(KeyMapAction.StrafeRight);
    clearPad(KeyMapAction.Options);

    // Face buttons — OnA/B/X/YButtonPressed
    if(this.Actions[KeyMapAction.DefaultAction]){
      this.Actions[KeyMapAction.DefaultAction].gamepadInput = gamepad.button_a;
    }
    if(this.Actions[KeyMapAction.CancleCombat]){
      this.Actions[KeyMapAction.CancleCombat].gamepadInput = gamepad.button_b;
    }
    if(this.Actions[KeyMapAction.ChangeChar]){
      this.Actions[KeyMapAction.ChangeChar].gamepadInput = gamepad.button_x;
    }
    if(this.Actions[KeyMapAction.GamepadQuickMenu]){
      this.Actions[KeyMapAction.GamepadQuickMenu].gamepadInput = gamepad.button_y;
    }

    // Shoulders in play — SelectPrev / SelectNext (the triggers do the same, see IngameControls)
    if(this.Actions[KeyMapAction.SelectPrev]){
      this.Actions[KeyMapAction.SelectPrev].gamepadInput = gamepad.button_bumper_l;
    }
    if(this.Actions[KeyMapAction.SelectNext]){
      this.Actions[KeyMapAction.SelectNext].gamepadInput = gamepad.button_bumper_r;
    }

    // D-pad — action-panel slot cycle (L/R) and within-slot cycle (U/D)
    if(this.Actions[KeyMapAction.ActionMenuLeft]){
      this.Actions[KeyMapAction.ActionMenuLeft].gamepadInput = gamepad.button_d_left;
    }
    if(this.Actions[KeyMapAction.ActionMenuRight]){
      this.Actions[KeyMapAction.ActionMenuRight].gamepadInput = gamepad.button_d_right;
    }
    if(this.Actions[KeyMapAction.ActionMenuUp]){
      this.Actions[KeyMapAction.ActionMenuUp].gamepadInput = gamepad.button_d_up;
    }
    if(this.Actions[KeyMapAction.ActionMenuDown]){
      this.Actions[KeyMapAction.ActionMenuDown].gamepadInput = gamepad.button_d_down;
    }

    // Shoulders — PrevSWInGameGui / NextSWInGameGui when a menu is open
    if(this.Actions[KeyMapAction.PrevMenu]){
      this.Actions[KeyMapAction.PrevMenu].gamepadInput = gamepad.button_bumper_l;
    }
    if(this.Actions[KeyMapAction.NextMenu]){
      this.Actions[KeyMapAction.NextMenu].gamepadInput = gamepad.button_bumper_r;
    }

    // Start → pause toggle, same as Space and the overlay pause button
    if(this.Actions[KeyMapAction.Pause1]){
      this.Actions[KeyMapAction.Pause1].gamepadInput = gamepad.button_start;
    }

    // Back → what Escape does (Options in play); L3 Flourish; R3 Freelook
    if(this.Actions[KeyMapAction.GUI]){
      this.Actions[KeyMapAction.GUI].gamepadInput = gamepad.button_back;
    }
    if(this.Actions[KeyMapAction.Flourish]){
      this.Actions[KeyMapAction.Flourish].gamepadInput = gamepad.stick_l;
    }
    if(this.Actions[KeyMapAction.Freelook]){
      this.Actions[KeyMapAction.Freelook].gamepadInput = gamepad.stick_r;
    }

    // Minigame — mode-gated lists only; stick still drives UpdateAxis in Update.
    const bindPadIfEmpty = (action: KeyMapAction, input: AnalogInput | KeyInput) => {
      const map = this.Actions[action];
      if(map && !map.gamepadInput){
        map.gamepadInput = input;
      }
    };
    bindPadIfEmpty(KeyMapAction.MGActionLeft, gamepad.button_d_left);
    bindPadIfEmpty(KeyMapAction.MGActionRight, gamepad.button_d_right);
    bindPadIfEmpty(KeyMapAction.MGActionUp, gamepad.button_d_up);
    bindPadIfEmpty(KeyMapAction.MGActionDown, gamepad.button_d_down);
    bindPadIfEmpty(KeyMapAction.MGshoot, gamepad.button_a);
    bindPadIfEmpty(KeyMapAction.PauseMinigame, gamepad.button_start);

    // Movie — Y skips (INGAME uses GamepadQuickMenu on the same button via mode lists)
    if(this.Actions[KeyMapAction.MovieSkip]){
      this.Actions[KeyMapAction.MovieSkip].gamepadInput = gamepad.button_y;
    }
  }

}

export function language0ToKeyCode(language0: number): string {
  switch(language0){
    case 9:
      return 'ArrowUp'; 
    case 7:
      return 'ArrowLeft'; 
    case 8:
      return 'ArrowRight'; 
    case 10:
      return 'ArrowDown'; 
    case 11:
      return 'Numpad1'; 
    case 12:
      return 'Numpad2'; 
    case 13:
      return 'Numpad3'; 
    case 14:
      return 'Numpad4'; 
    case 15:
      return 'Numpad5'; 
    case 16:
      return 'Numpad6'; 
    case 17:
      return 'Numpad7'; 
    case 18:
      return 'Numpad8'; 
    case 19:
      return 'Numpad9'; 
    case 20:
      return 'Numpad0'; 
    case 21:
      return 'NumpadDecimal'; 
    case 22:
      return 'NumpadSubtract'; 
    case 23:
      return 'NumpadAdd'; 
    case 24:
      return 'ShiftLeft'; 
    case 25:
      return 'ShiftRight'; 
    case 26:
      return 'AltLeft';
    case 27:
      return 'AltRight';
    case 28:
      return 'ControlLeft'; 
    case 29:
      return 'ControlRight'; 
    case 30:
      return 'Tab'; 
    case 31:
      return 'Escape'; 
    case 32:
      return 'Home'; 
    case 33:
      return 'End';  
    case 34:
      return 'PageUp'; 
    case 35:
      return 'PageDown'; 
    case 36:
      return 'Insert'; 
    case 37:
      return 'Delete'; 
    case 38:
      return 'PrintScreen';
    case 39:
      return 'F1'; 
    case 40:
      return 'F2'; 
    case 41:
      return 'F3'; 
    case 42:
      return 'F4'; 
    case 43:
      return 'F5'; 
    case 44:
      return 'F6'; 
    case 45:
      return 'F7'; 
    case 46:
      return 'F8'; 
    case 47:
      return 'F9'; 
    case 48:
      return 'F10'; 
    case 49:
      return 'F11'; 
    case 50:
      return 'F12'; 
    case 51:
      return 'KeyA'; 
    case 52:
      return 'KeyB'; 
    case 53:
      return 'KeyC'; 
    case 54:
      return 'KeyD'; 
    case 55:
      return 'KeyE'; 
    case 56:
      return 'KeyF'; 
    case 57:
      return 'KeyG'; 
    case 58:
      return 'KeyH'; 
    case 59:
      return 'KeyI'; 
    case 60:
      return 'KeyJ'; 
    case 61:
      return 'KeyK'; 
    case 62:
      return 'KeyL'; 
    case 63:
      return 'KeyM'; 
    case 64:
      return 'KeyN'; 
    case 65:
      return 'KeyO'; 
    case 66:
      return 'KeyP'; 
    case 67:
      return 'KeyQ'; 
    case 68:
      return 'KeyR'; 
    case 69:
      return 'KeyS'; 
    case 70:
      return 'KeyT'; 
    case 71:
      return 'KeyU'; 
    case 72:
      return 'KeyV'; 
    case 73:
      return 'KeyW'; 
    case 74:
      return 'KeyX'; 
    case 75:
      return 'KeyY'; 
    case 76:
      return 'KeyZ'; 
    case 77:
      return 'Digit1'; 
    case 78:
      return 'Digit2'; 
    case 79:
      return 'Digit3'; 
    case 80:
      return 'Digit4'; 
    case 81:
      return 'Digit5'; 
    case 82:
      return 'Digit6'; 
    case 83:
      return 'Digit7'; 
    case 84:
      return 'Digit8'; 
    case 85:
      return 'Digit9'; 
    case 86:
      return 'Digit0'; 
    case 87:
      return 'Space'; 
    case 88:
      return 'NumpadEnter';
    case 89:
      return 'CapsLock'; 
    case 90:
      return 'Pause';
    case 91:
      return 'F13';
    case 92:
      return 'F14';
    case 93:
      return 'F15';
    case 94:
      return 'Minus'; 
    case 95:
      return 'Equal';
    case 96:
      return 'Backspace'; 
    case 97:
      return 'BracketLeft';
    case 98:
      return 'BracketRight';
    case 99:
      return 'Semicolon'; 
    case 100:
      return 'Quote';
    case 101:
      return 'Backquote';
    case 102:
      return 'Backslash';
    case 103:
      return 'Comma'; 
    case 104:
      return 'Period'; 
    case 105:
      return 'Slash';
    case 106:
      return 'NumpadMultiply';
    case 107:
      return 'NumpadComma';
    case 108:
      return 'NumpadDivide';
  }
  return undefined;
}

export enum KeyCodeToLanguage0 {
  AltLeft =         26,
  AltRight =        27,
  NumLock =         undefined, //UNUSED
  MetaLeft =        undefined, //UNUSED
  PrintScreen =     38,
  ArrowUp =         9,  //Up
  ArrowLeft =       7, //Left
  ArrowRight =      8, //Right
  ArrowDown =       10,  //Down
  Numpad1 =         11, //NUM 1
  Numpad2 =         12, //NUM 2
  Numpad3 =         13, //NUM 3
  Numpad4 =         14, //NUM 4
  Numpad5 =         15, //NUM 5
  Numpad6 =         16, //NUM 6
  Numpad7 =         17, //NUM 7
  Numpad8 =         18, //NUM 8
  Numpad9 =         19, //NUM 9 
  Numpad0 =         20, //NUM 0
  NumpadDecimal =   21, //Num Del
  NumpadSubtract =  22, //- 
  NumpadAdd =       23, //+
  ShiftLeft =       24, 
  ShiftRight =      25, 
  ControlLeft =     28, 
  ControlRight =    29, 
  Tab =             30, 
  Escape =          31, 
  Home =            32, 
  End =             33,  
  PageUp =          34, 
  PageDown =        35, 
  Insert =          36, 
  Delete =          37, 
  F1 =              39, 
  F2 =              40, 
  F3 =              41, 
  F4 =              42, 
  F5 =              43, 
  F6 =              44, 
  F7 =              45, 
  F8 =              46, 
  F9 =              47, 
  F10 =             48, 
  F11 =             49, 
  F12 =             50, 
  KeyA =            51, 
  KeyB =            52, 
  KeyC =            53, 
  KeyD =            54, 
  KeyE =            55, 
  KeyF =            56, 
  KeyG =            57, 
  KeyH =            58, 
  KeyI =            59, 
  KeyJ =            60, 
  KeyK =            61, 
  KeyL =            62, 
  KeyM =            63, 
  KeyN =            64, 
  KeyO =            65, 
  KeyP =            66, 
  KeyQ =            67, 
  KeyR =            68, 
  KeyS =            69, 
  KeyT =            70, 
  KeyU =            71, 
  KeyV =            72, 
  KeyW =            73, 
  KeyX =            74, 
  KeyY =            75, 
  KeyZ =            76, 
  Digit1 =          77, 
  Digit2 =          78, 
  Digit3 =          79, 
  Digit4 =          80, 
  Digit5 =          81, 
  Digit6 =          82, 
  Digit7 =          83, 
  Digit8 =          84, 
  Digit9 =          85, 
  Digit0 =          86, 
  Space =           87, 
  NumpadEnter =     88, //NUM Enter 
  // Enter = 88, 
  CapsLock =        89, 
  Pause =           90,
  F13 =             91,
  F14 =             92,
  F15 =             93,
  Minus =           94, 
  Equal =           95,
  Backspace =       96, 
  BracketLeft =     97,
  BracketRight =    98,
  Semicolon =       99, 
  Quote =           100,
  Backquote =       101,
  Backslash =       102, // \
  Comma =           103, 
  Period =          104, 
  Slash =           105, // /
  NumpadMultiply =  106,  //*
  NumpadComma =     107,
  NumpadDivide =    108,  //Num /
}