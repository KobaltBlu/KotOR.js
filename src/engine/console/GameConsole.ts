import type { GuiRgb } from "@engine/gui/GuiDrawState";
import { PadOverlayLayer, PAD_OVERLAY_RENDER_ORDER } from "@engine/controls/PadOverlayLayer";
import { ConsoleLine } from "@engine/console/ConsoleLine";
import { consolePosts, POST_CELL_HEIGHT, POST_CELL_WIDTH } from "@engine/console/PostedStrings";
import { CheatConsoleManager } from "@engine/managers/CheatConsoleManager";
import { GameState } from "@engine/runtime/GameState";

/**
 * The cheat console, drawn in the game canvas like the game's own.
 *
 * The console key (the key left of 1) opens the debug menu at any time. When
 * cheats are on (`EnableCheats=1` under Game Options in the INI, or the
 * debug menu's Cheats switch) it also opens the command line, which then
 * takes every key: Enter runs the line, Escape drops it, Tab completes it,
 * Up and Down step through the history. Running or dropping a line closes
 * the console and the debug menu with it.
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

const WHITE: GuiRgb = { r: 1, g: 1, b: 1 };
const CARET: GuiRgb = { r: 0.7, g: 0.7, b: 0.3 };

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
export function isConsoleToggleKey(e: Pick<KeyboardEvent, 'code' | 'key' | 'ctrlKey' | 'altKey' | 'metaKey'>, languageId: number = 0): boolean {
  // Polish copies of the game use Ctrl+C; every other language the key left of 1.
  if(languageId === 5) return e.ctrlKey && !e.altKey && !e.metaKey && e.code === 'KeyC';
  return e.code === 'Backquote' && !e.ctrlKey && !e.altKey && !e.metaKey;
}

export class GameConsoleController {
  private openState = false;
  private readonly listeners = new Set<(open: boolean) => void>();
  readonly line: ConsoleLine;
  private completionOffset = 0;
  private layer: PadOverlayLayer | undefined;

  constructor(){
    this.line = new ConsoleLine(CheatConsoleManager.interpreter.history);
  }

  /** Whether the debug menu (and, with cheats on, the command line) is open. */
  get open(): boolean {
    return this.openState;
  }

  /** Whether the command line is taking keys. */
  get lineActive(): boolean {
    return this.openState && this.cheatsEnabled;
  }

  get cheatsEnabled(): boolean {
    return parseEnableCheats(GameState.iniConfig?.getProperty?.(INI_ENABLE_CHEATS));
  }

  /** Turn cheats on or off and keep it in the INI. */
  setCheatsEnabled(on: boolean){
    GameState.iniConfig?.setProperty?.(INI_ENABLE_CHEATS, on ? 1 : 0);
    void GameState.iniConfig?.save?.();
    if(!on) this.line.clear();
    this.emit();
  }

  /** Listen for the console opening and closing. Returns an unsubscribe. */
  onChange(listener: (open: boolean) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  setOpen(open: boolean){
    if(this.openState === open) return;
    this.openState = open;
    if(!open){
      this.line.clear();
      this.completionOffset = 0;
    }
    this.emit();
  }

  toggle(){
    this.setOpen(!this.openState);
  }

  private emit(){
    for(const listener of [...this.listeners]) listener(this.openState);
  }

  /**
   * Handle a key press. Returns whether the console took it (the game then
   * ignores it).
   */
  handleKeyDown(e: KeyboardEvent): boolean {
    const languageId = GameState.TLKManager?.TLKObject?.LanguageID ?? 0;
    if(!e.repeat && isConsoleToggleKey(e, languageId)){
      this.toggle();
      return true;
    }
    if(!this.openState) return false;
    if(!this.lineActive){
      // The debug menu alone: Escape closes it; the game keeps every other key.
      if(e.key === 'Escape'){
        this.setOpen(false);
        return true;
      }
      return false;
    }
    switch(e.key){
      case 'Escape': this.setOpen(false); break;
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

  /** Run the line, show it and its result, and close the console. */
  submit(){
    const text = this.line.text;
    consolePosts.post('* ', 0, 0, 5);
    consolePosts.post(text, 2, 0, 5);
    this.setOpen(false);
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
    if(!GameState.scene_gui) return;
    const active = this.lineActive;
    if(!consolePosts.posts.length && !active){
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

  private drawAt(layer: PadOverlayLayer, text: string, column: number, row: number, color: GuiRgb){
    if(!text) return;
    layer.text(text, column * POST_CELL_WIDTH, row * POST_CELL_HEIGHT + POST_CELL_HEIGHT / 2, color);
  }
}

let instance: GameConsoleController | undefined;

/** The game's console (created on first use). */
export function gameConsole(): GameConsoleController {
  return instance ??= new GameConsoleController();
}
