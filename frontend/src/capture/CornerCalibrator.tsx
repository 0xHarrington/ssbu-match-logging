// Four draggable rings over the camera preview, one per TV corner.
import { useRef } from 'react';
import type { PointerEvent } from 'react';
import type { Point, Quad } from './homography';

const LABELS = ['Top left', 'Top right', 'Bottom right', 'Bottom left'] as const;
const TOUCH_PX = 44;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

interface CornerCalibratorProps {
  quad: Quad;
  usable: boolean;
  onChange: (quad: Quad) => void;
}

export default function CornerCalibrator({ quad, usable, onChange }: CornerCalibratorProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef<number | null>(null);

  const moveCorner = (index: number, to: Point) => {
    onChange(quad.map((p, i) => (i === index ? to : p)) as unknown as Quad);
  };

  const onPointerMove = (e: PointerEvent) => {
    const box = boxRef.current?.getBoundingClientRect();
    if (draggingRef.current === null || !box) return;
    moveCorner(draggingRef.current, {
      x: clamp01((e.clientX - box.left) / box.width),
      y: clamp01((e.clientY - box.top) / box.height),
    });
  };

  const color = usable ? 'var(--aqua)' : 'var(--red, #fb4934)';

  return (
    <div ref={boxRef} style={{ position: 'absolute', inset: 0 }}>
      <svg
        viewBox="0 0 1 1"
        preserveAspectRatio="none"
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
      >
        <polygon
          points={quad.map((p) => `${p.x},${p.y}`).join(' ')}
          fill="none"
          stroke={color}
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      {quad.map((p, i) => (
        <button
          key={LABELS[i]}
          type="button"
          aria-label={`${LABELS[i]} corner of the TV`}
          onPointerDown={(e) => {
            draggingRef.current = i;
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={onPointerMove}
          onPointerUp={() => {
            draggingRef.current = null;
          }}
          onPointerCancel={() => {
            draggingRef.current = null;
          }}
          style={{
            position: 'absolute',
            left: `calc(${p.x * 100}% - ${TOUCH_PX / 2}px)`,
            top: `calc(${p.y * 100}% - ${TOUCH_PX / 2}px)`,
            width: TOUCH_PX,
            height: TOUCH_PX,
            padding: 0,
            borderRadius: '50%',
            border: `2px solid ${color}`,
            // A small centre dot marks the exact point; the ring stays hollow
            // so the TV corner is visible while dragging.
            background: `radial-gradient(circle, ${color} 0 2.5px, transparent 3px)`,
            cursor: 'grab',
            touchAction: 'none',
          }}
        />
      ))}
    </div>
  );
}
