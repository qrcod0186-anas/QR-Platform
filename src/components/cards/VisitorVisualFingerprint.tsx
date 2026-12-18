import React, { useMemo } from 'react';
import { generateVisitorFingerprint } from '../../utils/visitorFingerprint';

interface VisitorVisualFingerprintProps {
  visitorDeviceId: string;
  size?: number;
  className?: string;
}

/**
 * Pure declarative SVG visual aid derived deterministically from `visitorDeviceId`.
 * Uses no Canvas, no Audio, no device info, no IP, and no raw HTML injection.
 * Strictly a visual distinction helper — NOT proof of a real person's identity.
 */
export const VisitorVisualFingerprint: React.FC<VisitorVisualFingerprintProps> = ({
  visitorDeviceId,
  size = 44,
  className,
}) => {
  const pattern = useMemo(
    () => generateVisitorFingerprint(visitorDeviceId),
    [visitorDeviceId]
  );

  const padding = 6;
  const cellSpan = (40 - padding * 2) / 5;
  const cellSize = cellSpan * 0.84;
  const cellOffset = (cellSpan - cellSize) / 2;

  return (
    <span
      className={[
        'inline-flex shrink-0 items-center justify-center rounded-xl border',
        className ?? '',
      ]
        .filter(Boolean)
        .join(' ')}
      title="بصمة رسومية ثابتة لتمييز الزائر داخل هذا الكارت فقط — ليست دليلًا على الهوية الشخصية"
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        backgroundColor: pattern.surfaceColor,
        borderColor: pattern.borderColor,
      }}
    >
      <svg
        width={size - 4}
        height={size - 4}
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        {pattern.grid.map((row, rowIndex) =>
          row.map((filled, colIndex) => {
            if (!filled) return null;
            const x = padding + colIndex * cellSpan + cellOffset;
            const y = padding + rowIndex * cellSpan + cellOffset;
            const fill =
              (rowIndex + colIndex) % 2 === 0
                ? pattern.primaryColor
                : pattern.secondaryColor;

            if (pattern.cellShape === 'circle') {
              return (
                <circle
                  key={`${rowIndex}-${colIndex}`}
                  cx={x + cellSize / 2}
                  cy={y + cellSize / 2}
                  r={cellSize / 2}
                  fill={fill}
                />
              );
            }

            if (pattern.cellShape === 'diamond') {
              const cx = x + cellSize / 2;
              const cy = y + cellSize / 2;
              const r = cellSize / 2;
              return (
                <polygon
                  key={`${rowIndex}-${colIndex}`}
                  points={`${cx},${cy - r} ${cx + r},${cy} ${cx},${cy + r} ${cx - r},${cy}`}
                  fill={fill}
                />
              );
            }

            return (
              <rect
                key={`${rowIndex}-${colIndex}`}
                x={x}
                y={y}
                width={cellSize}
                height={cellSize}
                rx={1.2}
                fill={fill}
              />
            );
          })
        )}
      </svg>
    </span>
  );
};
