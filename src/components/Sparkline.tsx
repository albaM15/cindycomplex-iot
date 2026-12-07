import { useId } from 'react';

interface SparklineProps {
  values: number[];
  width?: number;
  height?: number;
  min?: number;
  max?: number;
  label: string;
}

export function Sparkline({ values, width = 240, height = 56, min, max, label }: SparklineProps) {
  const gradientId = useId();

  if (values.length < 2) {
    return (
      <div className="sparkline-empty" style={{ height }}>
        Esperando lecturas…
      </div>
    );
  }

  const lo = min ?? Math.min(...values);
  const hi = max ?? Math.max(...values);
  const span = hi - lo || 1;
  const pad = 4;
  const step = (width - pad * 2) / (values.length - 1);

  const points = values.map((v, i) => {
    const clamped = Math.min(hi, Math.max(lo, v));
    const x = pad + i * step;
    const y = pad + (1 - (clamped - lo) / span) * (height - pad * 2);
    return [x, y] as const;
  });

  const line = points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const area = `${line} L${points[points.length - 1][0].toFixed(1)},${height} L${points[0][0].toFixed(1)},${height} Z`;
  const [lastX, lastY] = points[points.length - 1];

  return (
    <svg
      className="sparkline"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={label}
    >
      <defs>
        <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.22" />
          <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${gradientId})`} className="sparkline-area" />
      <path d={line} fill="none" stroke="var(--accent)" strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      <circle cx={lastX} cy={lastY} r="3" fill="var(--accent)" className="sparkline-dot" />
    </svg>
  );
}

interface BarChartProps {
  bars: { label: string; value: number; alert: number }[];
  height?: number;
}

export function ActivityBars({ bars, height = 96 }: BarChartProps) {
  const peak = Math.max(1, ...bars.map((b) => b.value));

  return (
    <div className="activity-bars" style={{ height }} role="img" aria-label="Actividad por hora">
      {bars.map((bar, i) => {
        const total = (bar.value / peak) * 100;
        const alertShare = bar.value ? (bar.alert / bar.value) * 100 : 0;
        return (
          <div key={bar.label} className="activity-bar-col" title={`${bar.label} · ${bar.value} ${bar.value === 1 ? 'evento' : 'eventos'}`}>
            <div className="activity-bar-track">
              <div
                className="activity-bar"
                style={{ height: `${Math.max(total, bar.value ? 6 : 0)}%`, animationDelay: `${i * 30}ms` }}
              >
                {bar.alert > 0 && <span className="activity-bar-alert" style={{ height: `${alertShare}%` }} />}
              </div>
            </div>
            <span className="activity-bar-label tabular">{i % 2 === 0 ? bar.label : ''}</span>
          </div>
        );
      })}
    </div>
  );
}
