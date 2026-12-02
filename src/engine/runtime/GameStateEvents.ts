/**
 * Game lifecycle / render-frame event bus (init, start, ready, beforeRender,
 * afterUpdate, afterRender). afterUpdate runs once the mode's tick has placed
 * the camera and before the frame is drawn, so a listener may take the camera.
 */
export class GameStateEvents {

  static eventListeners: Record<string, Function[]> = {
    "init": [],
    "start": [],
    "ready": [],
    "beforeRender": [],
    "afterUpdate": [],
    "afterRender": [],
  };

  static addEventListener(event: string, callback: Function){
    if(GameStateEvents.eventListeners.hasOwnProperty(event)){
      const callbacks: Function[] = GameStateEvents.eventListeners[event];
      if(callbacks){
        callbacks.push(callback);
      }
    }
  }

  static removeEventListener(event: string, callback: Function){
    const callbacks = GameStateEvents.eventListeners[event];
    if(!callbacks) return;
    const index = callbacks.indexOf(callback);
    if(index >= 0) callbacks.splice(index, 1);
  }

  static processEventListener(event: string, args: any[] = []){
    if(GameStateEvents.eventListeners.hasOwnProperty(event)){
      const callbacks = GameStateEvents.eventListeners[event];
      if(callbacks && callbacks.length){
        for(let i = 0, len = callbacks.length; i < len; i++){
          const cb = callbacks[i];
          if(typeof cb === 'function')
            cb(...args);
        }
      }
    }
  }

}
