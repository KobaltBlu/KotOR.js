import { CONSOLE_HISTORY_LINE_MAX } from "@engine/console/ConsoleInterpreter";

/**
 * The line being typed at the cheat console, edited the way the game's is:
 * characters go in at the caret, Backspace takes the one before it, Left
 * and Right move the caret, Up and Down step through the history (Down past
 * the newest line clears it), and Right on an empty line brings back the
 * last one. The line holds up to 500 characters.
 *
 * @file ConsoleLine.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export const CONSOLE_LINE_MAX = 500;

export class ConsoleLine {
  text = '';
  caret = 0;
  /** Where Up and Down are in the history; its length means past the newest line. */
  historyPosition = 0;

  constructor(readonly history: string[]){
    this.historyPosition = history.length;
  }

  /** Start over after a line is run or the console is closed. */
  clear(){
    this.text = '';
    this.caret = 0;
    this.historyPosition = this.history.length;
  }

  /** Set the whole line, caret at its end. */
  set(text: string){
    this.text = text.slice(0, CONSOLE_LINE_MAX);
    this.caret = this.text.length;
  }

  insert(char: string){
    if(this.text.length >= CONSOLE_LINE_MAX) return;
    this.text = this.text.slice(0, this.caret) + char + this.text.slice(this.caret);
    this.caret += char.length;
  }

  backspace(){
    if(this.caret <= 0) return;
    this.text = this.text.slice(0, this.caret - 1) + this.text.slice(this.caret);
    this.caret--;
  }

  left(){
    if(this.caret > 0) this.caret--;
  }

  right(){
    if(!this.text && this.history.length){
      if(this.historyPosition >= this.history.length) this.historyPosition = this.history.length - 1;
      this.recall();
      return;
    }
    if(this.caret < this.text.length) this.caret++;
  }

  up(){
    if(!this.history.length) return;
    this.historyPosition = Math.max(0, this.historyPosition - 1);
    this.recall();
  }

  down(){
    if(!this.history.length) return;
    this.historyPosition++;
    if(this.historyPosition >= this.history.length){
      this.historyPosition = this.history.length;
      this.text = '';
      this.caret = 0;
      return;
    }
    this.recall();
  }

  private recall(){
    this.set((this.history[this.historyPosition] || '').slice(0, CONSOLE_HISTORY_LINE_MAX));
  }
}
