import React from 'react';
import { VariantMetricStats } from '../../src/flagsmith/types';
import { SERIES, SERIES_TEXT } from '../diagrams';
import { Hollow } from '../kit';

interface PosteriorChartProps {
  stats: VariantMetricStats[];
  unit: string;
  controlKey: string;
  direction: 'INCREASE' | 'DECREASE';
}

const withUnit = (value: number, unit: string, digits = 1) =>
  unit === '$' ? `$${value.toFixed(digits)}` : unit === '%' ? `${value.toFixed(digits)}%` : `${value.toFixed(digits)} ${unit}`;

/**
 * Flagr's live read drawn as a posterior for each arm: where the true value probably lies given
 * the events sent so far. Outlined, not filled solid, because it is an estimate.
 */
export const PosteriorChart: React.FC<PosteriorChartProps> = ({ stats, unit, controlKey, direction }) => {
  const valid = stats.filter((s) => s.posterior_curve && s.posterior_curve.length > 1 && s.exposures > 0);
  if (valid.length === 0) {
    return (
      <div className="flex h-44 items-center justify-center border border-dashed border-rule text-sm text-ink-3">
        No exposures yet. Send some visitors to draw the live read.
      </div>
    );
  }

  const xs = valid.flatMap((s) => s.posterior_curve.map((pt) => pt.x));
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const pad = Math.max(0.5, maxX - minX) * 0.06;
  const x0 = Math.max(0, minX - pad);
  const x1 = maxX + pad;
  const span = Math.max(0.5, x1 - x0);

  const width = 760;
  const height = 200;
  const left = 8;
  const right = 8;
  const top = 14;
  const bottom = 30;
  const plotW = width - left - right;
  const plotH = height - top - bottom;
  const sx = (x: number) => left + ((x - x0) / span) * plotW;
  const sy = (y: number) => top + plotH - Math.min(1, Math.max(0, y)) * plotH;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => x0 + t * span);

  return (
    <figure>
      <figcaption className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <span className="inline-flex items-center gap-1.5 text-sm text-ink-2">
          <Hollow className="text-ink" /> Live read: where each arm&rsquo;s true value probably lies (
          {direction === 'INCREASE' ? 'higher is better' : 'lower is better'})
        </span>
        <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {stats.map((st, i) => (
            <span key={st.variant_key} className={`inline-flex items-center gap-1.5 font-mono text-xs ${SERIES_TEXT[i] ?? 'text-ink'}`}>
              <span className="inline-block h-0.5 w-4 bg-current" />
              {st.variant_key === controlKey ? 'control' : st.variant_key}
            </span>
          ))}
        </span>
      </figcaption>

      <svg viewBox={`0 0 ${width} ${height}`} className="mt-3 w-full select-none" role="img" aria-label="Posterior density for each arm">
        {[0.5, 1].map((g) => (
          <line key={g} x1={left} x2={width - right} y1={sy(g)} y2={sy(g)} stroke="rgb(var(--rule))" strokeDasharray="2 4" />
        ))}
        {stats.map((st, i) => {
          if (!valid.includes(st)) return null;
          const colour = SERIES[i] ?? SERIES[1];
          const pts = st.posterior_curve.map((pt) => `${sx(pt.x).toFixed(1)},${sy(pt.y).toFixed(1)}`);
          const base = (top + plotH).toFixed(1);
          const mean = sx(st.observed_rate_or_mean);
          return (
            <g key={st.variant_key}>
              <path
                d={`M${sx(st.posterior_curve[0].x).toFixed(1)},${base}L${pts.join('L')}L${sx(
                  st.posterior_curve[st.posterior_curve.length - 1].x
                ).toFixed(1)},${base}Z`}
                fill={colour}
                fillOpacity={0.08}
              />
              <path d={`M${pts.join('L')}`} fill="none" stroke={colour} strokeWidth={1.75} strokeLinejoin="round" />
              <line x1={mean} x2={mean} y1={top} y2={top + plotH} stroke={colour} strokeWidth={1} strokeDasharray="3 3" />
              <circle cx={mean} cy={top + plotH} r={3.5} fill="rgb(var(--surface))" stroke={colour} strokeWidth={1.75} />
            </g>
          );
        })}
        <line x1={left} x2={width - right} y1={top + plotH} y2={top + plotH} stroke="rgb(var(--ink))" strokeWidth={1} />
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1={sx(t)} x2={sx(t)} y1={top + plotH} y2={top + plotH + 5} stroke="rgb(var(--ink))" />
            <text
              x={sx(t)}
              y={top + plotH + 19}
              textAnchor={i === 0 ? 'start' : i === ticks.length - 1 ? 'end' : 'middle'}
              fill="rgb(var(--ink-3))"
              fontSize="11"
              fontFamily='"IBM Plex Mono", ui-monospace, monospace'
            >
              {withUnit(t, unit)}
            </text>
          </g>
        ))}
      </svg>
    </figure>
  );
};
