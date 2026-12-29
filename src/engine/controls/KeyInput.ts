import { AnalogInput } from "@engine/controls/AnalogInput";

/**
 * KeyInput class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file KeyInput.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class KeyInput {

  static RepeatThreshold = 0.5;
  label: string;
  down: boolean;
  pDown: boolean;
  pressed: boolean;
  buttonIndex: number;
  /** When false, a held button fires `pressed` once only (no auto-repeat). */
  repeatEnabled: boolean = true;
  /** Held, but no longer repeating until it is let go. */
  private repeatStopped: boolean = false;
  repeating: boolean;
  repeatTimer: number;
  repeatPulseTimer: number;
  reapeatSpeed: number;

  keyCode: number;

  constructor( label = 'N/A', keyCode: number = 0 ){
    //Input label
    this.label = label;
    //Stores the current down value
    this.down = false;
    //Stores the previous down value
    this.pDown = false;

    //This should only trigger once at the beginning of a button press event
    this.pressed = false;
    //the index of the button object on the gamepad's buttons array
    this.buttonIndex = -1;

    this.repeating = false;
    this.repeatTimer = 0;
    this.repeatPulseTimer = 0;

    this.keyCode = keyCode;
  }

  update(gamePad: Gamepad, delta = 0){
    if( gamePad instanceof Gamepad && gamePad.buttons[this.buttonIndex] ){
      this.updateDown(!!gamePad.buttons[this.buttonIndex].pressed, delta);
      return;
    }
    this.pressed = false;
    this.repeating = false;
    this.pDown = this.down;
  }

  /**
   * Run press / repeat detection on a held state worked out elsewhere (for
   * example a D-pad read from a hat axis).
   */
  updateDown(down: boolean, delta = 0){
    this.pressed = false;
    this.repeating = false;
    this.pDown = this.down;
    this.down = down;

    //If the key is pressed, but was previously not pressed then set the pressed value to true
    if( !this.pDown && this.down ){
      this.pressed = true;
    }

    if( !this.down ) this.repeatStopped = false;

    if( this.down && this.repeatEnabled && !this.repeatStopped ){
      this.repeatTimer += delta;
      this.reapeatSpeed = Math.floor(this.repeatTimer / AnalogInput.RepeatThreshold) < 5 ? 1 : 2;
      if( this.repeatTimer >= KeyInput.RepeatThreshold ){
        if( !this.repeatPulseTimer ){
          this.pressed = true;
          this.repeating = true;
          this.repeatPulseTimer += delta;
        }else{
          this.repeatPulseTimer += delta;
          if( this.repeatPulseTimer >= (0.1 / this.reapeatSpeed) ){
            this.repeatPulseTimer = 0;
          }
        }
      }
    }else{
      this.repeatTimer = 0;
      this.repeatPulseTimer = 0;
    }
  }

  /** Stop repeating until the input is let go and pressed again. */
  stopRepeat(){
    if(this.down) this.repeatStopped = true;
  }

  /** Release the input (pad disconnected or missing for a frame). */
  reset(){
    this.down = false;
    this.repeatStopped = false;
    this.pDown = false;
    this.pressed = false;
    this.repeating = false;
    this.repeatTimer = 0;
    this.repeatPulseTimer = 0;
  }

  keyDown(){
    this.down = true;
    if(!this.pressed) this.pressed = true;
  }

  /**
   * A press made and released between two frames still counts for the next
   * frame; Keyboard.onFrameEnd clears `pressed`.
   */
  keyUp(){
    this.down = false;
  }

}