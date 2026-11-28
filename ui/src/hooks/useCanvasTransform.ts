import { useCallback, useState } from 'react';

export interface Transform {
  scale: number;
  x: number;
  y: number;
}

const MIN_SCALE = 0.25;
const MAX_SCALE = 20;

export const useCanvasTransform = (initialScale = 1) => {
  const [transform, setTransform] = useState<Transform>({ scale: initialScale, x: 0, y: 0 });

  const zoomToFactor = useCallback((factor: number, anchorX: number, anchorY: number) => {
    setTransform((prev) => {
      const newScale = Math.min(Math.max(prev.scale * factor, MIN_SCALE), MAX_SCALE);
      const ratio = newScale / prev.scale;
      return {
        scale: newScale,
        x: anchorX - (anchorX - prev.x) * ratio,
        y: anchorY - (anchorY - prev.y) * ratio,
      };
    });
  }, []);

  const handleZoom = useCallback(
    (deltaY: number, anchorX: number, anchorY: number, deltaMode = 0) => {
      const normalized = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY;
      const clamped = Math.max(-240, Math.min(240, normalized));
      const factor = Math.exp(-clamped * 0.0018);
      zoomToFactor(factor, anchorX, anchorY);
    },
    [zoomToFactor]
  );

  const handlePan = useCallback((dx: number, dy: number) => {
    setTransform((prev) => ({
      ...prev,
      x: prev.x + dx,
      y: prev.y + dy,
    }));
  }, []);

  const resetTransform = useCallback(() => {
    setTransform({ scale: 1, x: 0, y: 0 });
  }, []);

  return { transform, setTransform, handleZoom, zoomToFactor, handlePan, resetTransform };
};
