import { useState } from 'react';
import { fmtNum, formatDate } from '../lib/format';

export interface Point {
  t: number;
  v: number;
  label: string;
}

/** Tiny dependency-free line chart. */
export function ProgressChart({
  points,
  unit,
  emptyMessage = 'Log this exercise twice to see a progress chart.',
}: {
  points: Point[];
  unit: string;
  emptyMessage?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  if (points.length < 2) return <p className="muted small">{emptyMessage}</p>;

  const W = 340;
  const H = 150;
  const pad = { l: 34, r: 10, t: 12, b: 22 };
  const vs = points.map((p) => p.v);
  let min = Math.min(...vs);
  let max = Math.max(...vs);
  if (min === max) {
    min -= 5;
    max += 5;
  }
  const span = max - min;
  min -= span * 0.1;
  max += span * 0.1;
  const t0 = points[0].t;
  const t1 = points[points.length - 1].t;
  const x = (t: number) => pad.l + ((t - t0) / (t1 - t0 || 1)) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - (v - min) / (max - min)) * (H - pad.t - pad.b);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  const ticks = [min + (max - min) * 0.1, (min + max) / 2, max - (max - min) * 0.1];
  const h = hover != null ? points[hover] : points[points.length - 1];

  return (
    <div className="chart">
      <div className="chart-readout">
        <strong>
          {fmtNum(Math.round(h.v * 10) / 10)} {unit}
        </strong>{' '}
        <span className="muted small">
          {h.label} · {formatDate(h.t)}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Progress chart"
        onPointerLeave={() => setHover(null)}
        onPointerMove={(e) => {
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const px = ((e.clientX - r.left) / r.width) * W;
          let best = 0;
          points.forEach((p, i) => {
            if (Math.abs(x(p.t) - px) < Math.abs(x(points[best].t) - px)) best = i;
          });
          setHover(best);
        }}
      >
        {ticks.map((tv) => (
          <g key={tv}>
            <line x1={pad.l} x2={W - pad.r} y1={y(tv)} y2={y(tv)} className="grid" />
            <text x={pad.l - 6} y={y(tv) + 4} textAnchor="end" className="axis">
              {Math.round(tv)}
            </text>
          </g>
        ))}
        <text x={pad.l} y={H - 4} className="axis">
          {formatDate(t0)}
        </text>
        <text x={W - pad.r} y={H - 4} textAnchor="end" className="axis">
          {formatDate(t1)}
        </text>
        <path d={d} className="line" />
        {points.map((p, i) => (
          <circle key={i} cx={x(p.t)} cy={y(p.v)} r={hover === i ? 5 : 3} className="pt" />
        ))}
      </svg>
    </div>
  );
}
