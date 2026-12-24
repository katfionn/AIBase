import { useEffect, useRef } from 'react';

export type PerformanceMode = 'high' | 'low';

interface OgRaytraceBackdropProps {
  perfMode: PerformanceMode;
}

/**
 * Volumetric raytrace ambient backdrop adapted from katfionn/AIveo3 into Obsidian Glass UI.
 * When `perfMode === 'low'`, all animated beams and rAF cursor tracking unmount completely.
 */
export function OgRaytraceBackdrop({ perfMode }: OgRaytraceBackdropProps) {
  const glowRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (perfMode === 'low') return;
    let rafId = 0;
    let targetX = typeof window !== 'undefined' ? window.innerWidth * 0.5 : 640;
    let targetY = typeof window !== 'undefined' ? window.innerHeight * 0.25 : 220;
    let currentX = targetX;
    let currentY = targetY;

    const onMove = (e: PointerEvent) => {
      targetX = e.clientX;
      targetY = e.clientY;
    };

    const tick = () => {
      currentX += (targetX - currentX) * 0.08;
      currentY += (targetY - currentY) * 0.08;
      if (glowRef.current) {
        glowRef.current.style.transform = `translate3d(${currentX - 170}px, ${currentY - 170}px, 0)`;
      }
      rafId = window.requestAnimationFrame(tick);
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.removeEventListener('pointermove', onMove);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [perfMode]);

  return (
    <div id="raytrace-backdrop" aria-hidden="true">
      {perfMode === 'high' && (
        <>
          <div className="rt-beam rt-beam-1" />
          <div className="rt-beam rt-beam-2" />
          <div ref={glowRef} className="rt-cursor-glow" />
        </>
      )}
    </div>
  );
}
