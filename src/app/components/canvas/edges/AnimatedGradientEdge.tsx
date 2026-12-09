import { BaseEdge, EdgeProps, getBezierPath } from '@xyflow/react';

export function AnimatedGradientEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  style = {},
  markerEnd,
}: EdgeProps) {
  const [edgePath] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  return (
    <>
      <BaseEdge id={id} path={edgePath} markerEnd={markerEnd} style={{ ...style, stroke: '#ffffff30', strokeWidth: 2 }} />
      <circle r="4" fill="#3b82f6" style={{ filter: 'drop-shadow(0 0 6px #3b82f6)' }}>
        <animateMotion dur="2.5s" repeatCount="indefinite" path={edgePath} />
      </circle>
    </>
  );
}
