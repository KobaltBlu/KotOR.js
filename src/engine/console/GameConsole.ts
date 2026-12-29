import type { GUIRgb } from "@engine/gui/GUIDrawState";
import { PadOverlayLayer, PAD_OVERLAY_RENDER_ORDER } from "@engine/controls/PadOverlayLayer";
import { ConsoleLine } from "@engine/console/ConsoleLine";
import { consolePosts, POST_CELL_HEIGHT, POST_CELL_WIDTH } from "@engine/console/PostedStrings";
import { CheatConsoleManager } from "@engine/managers/CheatConsoleManager";
import { GameState } from "@engine/runtime/GameState";

/**
 * The cheat console, drawn in the game canvas like the game's own.
 *
 * The console key (the key left of 1) opens the command line while cheats
 * are on (`EnableCheats=1` under Game Options in the INI, or the debug
 * menu's Cheats switch), and does nothing while they are off. The line takes
 * every key: Enter runs it, Escape drops it, Tab completes it, Up and Down
 * step through the history. Running or dropping a line closes it; closing it
 * with the console key keeps what was typed for the next time.
 *
 * Shift with the console key opens and closes the debug menu, cheats on or
 * off. The menu and the line open and close on their own.
 *
 * The line and anything commands post are drawn on the game's text grid
 * (10 × 14 pixel cells from the top-left) in its console font.
 *
 * @file GameConsole.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export const INI_ENABLE_CHEATS = 'Game Options.EnableCheats';

/** Font the console draws in (both games ship it). */
export const CONSOLE_FONT = 'fnt_console';

const WHITE: GUIRgb = { r: 1, g: 1, b: 1 };
const CARET: GUIRgb = { r: 0.7, g: 0.7, b: 0.3 };

/** Most completions listed at once, and how far each Tab moves the list on. */
const COMPLETION_ROWS = 15;
const COMPLETION_STEP = 5;
const COMPLETION_FIRST_ROW = 6;
const COMPLETION_COLUMN = 4;

/** Whether this is a development build (cheats default on). */
function isDevBuild(): boolean {
  // The bundler writes the build mode in place of process.env.NODE_ENV; there is no `process` at run time.
  try{
    return process.env.NODE_ENV === 'development';
  }catch{
    return false;
  }
}

/** Reads the INI value: on only when it is 1; unset is on in development builds. */
export function parseEnableCheats(raw: unknown, devBuild: boolean = isDevBuild()): boolean {
  if(raw === undefined || raw === null || raw === '') return devBuild;
  return Number(raw) === 1;
}

/** Whether a key press opens or closes the console (by the language of the game's text). */
export function isConsoleToggleKey(e: Pick<KeyboardEvent, 'code' | 'key' | 'ctrlKey' | 'altKey' | 'metaKey' | 'shiftKey'>, languageId: number = 0): boolean {
  if(e.shiftKey) return false;
  // Polish copies of the game use Ctrl+C; every other language the key left of 1.
  if(languageId === 5) return e.ctrlKey && !e.altKey && !e.metaKey && e.code === 'KeyC';
  return e.code === 'Backquote' && !e.ctrlKey && !e.altKey && !e.metaKey;
}

/** Whether a key press opens or closes the debug menu: Shift and the key left of 1, in every language. */
export function isDebugMenuKey(e: Pick<KeyboardEvent, 'code' | 'ctrlKey' | 'altKey' | 'metaKey' | 'shiftKey'>): boolean {
  return e.code === 'Backquote' && e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey;
}

export class GameConsoleController {
  private menuState = false;
  private lineState = false;
  private readonly listeners = new Set<(open: boolean) => void>();
  readonly line: ConsoleLine;
  private completionOffset = 0;
  private layer: PadOverlayLayer | undefined;

  constructor(){
    this.line = new ConsoleLine(CheatConsoleManager.interpreter.history);
  }

  /** Whether the debug menu is open. */
  get open(): boolean {
    return this.menuState;
  }

  /** Whether the command line is open and taking keys. */
  get lineActive(): boolean {
    return this.lineState && this.cheatsEnabled;
  }

  get cheatsEnabled(): boolean {
    return parseEnableCheats(GameState.iniConfig?.getProperty?.(INI_ENABLE_CHEATS));
  }

  /** Turn cheats on or off and keep it in the INI. */
  setCheatsEnabled(on: boolean){
    GameState.iniConfig?.setProperty?.(INI_ENABLE_CHEATS, on ? 1 : 0);
    void GameState.iniConfig?.save?.();
    if(!on) this.dropLine();
    this.emit();
  }

  /** Listen for the debug menu opening and closing. Returns an unsubscribe. */
  onChange(listener: (open: boolean) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Open or close the debug menu. */
  setOpen(open: boolean){
    if(this.menuState === open) return;
    this.menuState = open;
    this.emit();
  }

  /** Open or close the debug menu. */
  toggle(){
    this.setOpen(!this.menuState);
  }

  /** Open or close the command line (it only opens while cheats are on). */
  setLineOpen(open: boolean){
    const next = open && this.cheatsEnabled;
    if(this.lineState === next) return;
    this.lineState = next;
  }

  /** Empty the line and close it. */
  private dropLine(){
    this.line.clear();
    this.completionOffset = 0;
    this.setLineOpen(false);
  }

  private emit(){
    for(const listener of [...this.listeners]) listener(this.menuState);
  }

  /**
   * Handle a key press. Returns whether the console took it (the game then
   * ignores it).
   */
  handleKeyDown(e: KeyboardEvent): boolean {
    if(!e.repeat && isDebugMenuKey(e)){
      this.toggle();
      return true;
    }
    const languageId = GameState.TLKManager?.TLKObject?.LanguageID ?? 0;
    if(!e.repeat && isConsoleToggleKey(e, languageId) && (this.lineState || this.cheatsEnabled)){
      this.setLineOpen(!this.lineState);
      return true;
    }
    if(!this.lineActive){
      // The debug menu alone: Escape closes it; the game keeps every other key.
      if(this.menuState && e.key === 'Escape'){
        this.setOpen(false);
        return true;
      }
      return false;
    }
    switch(e.key){
      case 'Escape': this.dropLine(); break;
      case 'Enter': this.submit(); break;
      case 'Backspace': this.line.backspace(); break;
      case 'Tab': this.complete(); break;
      case 'ArrowLeft': this.line.left(); break;
      case 'ArrowRight': this.line.right(); break;
      case 'ArrowUp': this.line.up(); break;
      case 'ArrowDown': this.line.down(); break;
      default:
        if(e.key.length === 1 && !e.ctrlKey && !e.metaKey) this.line.insert(e.key);
    }
    return true;
  }

  /** Run the line, show it and its result, and close the line. */
  submit(){
    const text = this.line.text;
    consolePosts.post('* ', 0, 0, 5);
    consolePosts.post(text, 2, 0, 5);
    this.dropLine();
    const result = CheatConsoleManager.processCommand(text);
    consolePosts.post(result.text, 0, 1, 5);
  }

  /** Tab: complete the line and list what matched. */
  complete(){
    const { line, matches } = CheatConsoleManager.interpreter.complete(this.line.text);
    this.line.set(line);
    consolePosts.post('', 0, 1, 1);
    if(matches.length < 2) return;
    const life = matches.length > COMPLETION_ROWS ? 4 : 1;
    if(matches.length < COMPLETION_ROWS) this.completionOffset = 0;
    for(let i = 0; i < matches.length && i < COMPLETION_ROWS; i++){
      consolePosts.post(matches[(this.completionOffset + i) % matches.length], COMPLETION_COLUMN, COMPLETION_FIRST_ROW + i, life);
    }
    this.completionOffset += COMPLETION_STEP;
  }

  /** Age posted text and draw the console for this frame. */
  update(delta: number){
    consolePosts.tick(delta);
    const active = this.lineActive;
    const showing = active || consolePosts.posts.length > 0;
    // The stats panel sits over the corner the console draws in.
    GameState.stats?.setConcealed(showing);
    if(!GameState.scene_gui) return;
    if(!showing){
      this.layer?.hide();
      return;
    }
    const layer = this.layer ??= new PadOverlayLayer(PAD_OVERLAY_RENDER_ORDER + 10, CONSOLE_FONT);
    layer.begin();
    for(const post of consolePosts.posts){
      if(active && post.row === 0) continue;
      this.drawAt(layer, post.text, post.column, post.row, WHITE);
    }
    if(active){
      this.drawAt(layer, '>', 0, 0, WHITE);
      const start = 2 * POST_CELL_WIDTH;
      layer.text(this.line.text, start, POST_CELL_HEIGHT / 2, WHITE);
      const before = layer.measure(this.line.text.slice(0, this.line.caret)).width;
      layer.text('_', start + before, POST_CELL_HEIGHT / 2, CARET);
    }
    layer.end();
  }

  private drawAt(layer: PadOverlayLayer, text: string, column: number, row: number, color: GUIRgb){
    if(!text) return;
    layer.text(text, column * POST_CELL_WIDTH, row * POST_CELL_HEIGHT + POST_CELL_HEIGHT / 2, color);
  }
}

let instance: GameConsoleController | undefined;

/** The game's console (created on first use). */
export function gameConsole(): GameConsoleController {
  return instance ??= new GameConsoleController();
}
