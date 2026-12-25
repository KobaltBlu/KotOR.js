import React, { useLayoutEffect, useRef } from "react";
import { useEffectOnce } from "@apps/forge/helpers/useEffectOnce";
import { UI3DRenderer } from "@apps/forge/UI3DRenderer";

export interface UI3DRendererViewProps {
  context: UI3DRenderer;
  children?: any;
  onMouseWheel?: Function;
}

export const UI3DRendererView = function(props: UI3DRendererViewProps){
  const canvasRef: React.RefObject<HTMLCanvasElement> = useRef<HTMLCanvasElement>(null);
  const context = props.context;

  useEffectOnce(() => {
    if(!(props.context instanceof UI3DRenderer)){
      props.context = new UI3DRenderer(canvasRef.current as any);
    }
    return () => {
      if(props.context){
        // props.context.destroy;
      }
    }
  });

  // Refs do not trigger re-renders; [canvasRef.current] in deps never re-fires after the canvas mounts.
  // useLayoutEffect runs after DOM commit so the canvas ref is set before parent useEffect (e.g. openFile/loadHead).
  useLayoutEffect( () => {
    const canvas = canvasRef.current;
    if(!canvas) return;
    props.context.setCanvas(canvas);
    if(!canvas.dataset.uuid){
      canvas.dataset.uuid = crypto.randomUUID();
    }
  }, [props.context]);

  return (
    <div className="UI3DRendererView-container" style={{position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,}}>
      <canvas 
        ref={canvasRef} 
        className="UI3DRendererView-canvas" 
        tabIndex={1} 
        style={{ 
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          width: '100%',
          height: '100%',
        }} 
      />
      {props.children}
    </div>
  );

}
