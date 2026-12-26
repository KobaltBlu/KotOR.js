import React, { useEffect, useRef, useState } from "react";
import { loadTexturePreview } from "@apps/forge/helpers/texturePreview";

export interface TextureCanvasProps {
  texture: string;
  width?: number;
  height?: number;
  className?: string;
  onClick?: () => void;
}

export const TextureCanvas: React.FC<TextureCanvasProps> = ({
  texture,
  width,
  height,
  className = "",
  onClick
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [cWidth, setCanvasWidth] = useState<number>(width || 0);
  const [cHeight, setCanvasHeight] = useState<number>(height || 0);

  useEffect(() => {
    let current = true;
    void loadTexturePreview(texture)
      .catch((error): undefined => {
        console.warn(`Failed to load texture: ${texture}`, error);
        return undefined;
      })
      .then((image) => {
        // Another texture has been asked for since.
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d');
        if (!current || !canvas || !ctx) return;

        // The size asked for, else the texture's own. Setting it also clears the picture before.
        canvas.width = width ?? image?.width ?? 0;
        canvas.height = height ?? image?.height ?? 0;
        setCanvasWidth(canvas.width);
        setCanvasHeight(canvas.height);
        if (!image) return;

        const source = document.createElement('canvas');
        source.width = image.width;
        source.height = image.height;
        const sourceCtx = source.getContext('2d');
        if (!sourceCtx) return;
        const imageData = sourceCtx.createImageData(image.width, image.height);
        imageData.data.set(image.rgba);
        sourceCtx.putImageData(imageData, 0, 0);
        ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
      });
    return () => { current = false; };
  }, [texture, width, height]);

  const handleClick = () => {
    if (onClick) {
      onClick();
    }
  };

  return (
    <div 
      className={`iSlot texture-canvas ${className} ${onClick ? 'clickable' : ''}`}
      onClick={onClick ? handleClick : undefined}
      style={onClick ? { cursor: 'pointer' } : {}}
    >
      <canvas ref={canvasRef} style={{ width: `${cWidth}px`, height: `${cHeight}px`, display: 'block' }} />
    </div>
  );
};

