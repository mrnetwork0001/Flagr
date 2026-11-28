import React from 'react';
import { VariantMetricStats } from '../../src/flagsmith/types';

interface PosteriorChartProps {
  stats: VariantMetricStats[];
  unit: string;
  controlKey: string;
  direction: 'INCREASE' | 'DECREASE';
}

const VARIANT_PALETTE: Record<
  number,
  { stroke: string; fill: string; badge: string; text: string }
> = {
  0: {
    stroke: '#94a3b8',
    fill: 'rgba(148, 163, 184, 0.16)',
    badge: 'bg-slate-800 text-slate-300 border-slate-700',
    text: 'text-slate-300',
  },
  1: {
    stroke: '#6366f1',
    fill: 'rgba(99, 102, 241, 0.22)',
    badge: 'bg-indigo-950/80 text-indigo-300 border-indigo-700/60',
    text: 'text-indigo-300',
  },
  2: {
    stroke: '#10b981',
    fill: 'rgba(16, 185, 129, 0.18)',
    badge: 'bg-emerald-950/80 text-emerald-300 border-emerald-700/60',
    text: 'text-emerald-300',
  },
};

export const PosteriorChart: React.FC<PosteriorChartProps> = ({
  stats,
  unit,
  controlKey,
  direction,
}) => {
  const validStats = stats.filter((s) => s.posterior_curve && s.posterior_curve.length > 1);
  if (validStats.length === 0) {
    return (
      <div className="h-52 flex items-center justify-center text-xs text-slate-500 border border-slate-800/80 rounded-xl bg-slate-950/50">
        Awaiting Flagsmith exposure events...
      </div>
    );
  }

  const allX = validStats.flatMap((s) => s.posterior_curve.map((pt) => pt.x));
  const minX = Math.min(...allX);
  const maxX = Math.max(...allX);
  const spanX = Math.max(0.5, maxX - minX);
  const padMinX = Math.max(0, minX - spanX * 0.08);
  const padMaxX = maxX + spanX * 0.08;
  const totalSpan = Math.max(0.5, padMaxX - padMinX);

  const width = 760;
  const height = 210;
  const padLeft = 36;
  const padRight = 24;
  const padTop = 22;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const toSvgX = (x: number) => padLeft + ((x - padMinX) / totalSpan) * plotW;
  const toSvgY = (y: number) => padTop + plotH - Math.min(1, Math.max(0, y)) * plotH;

  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => padMinX + t * totalSpan);

  return (
    <div className="bg-[#0B0F17] border border-slate-800/90 rounded-xl p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div>
          <span className="text-xs font-semibold uppercase tracking-wider text-indigo-400">
            Bayesian Posterior Probability Density
          </span>
          <p className="text-[11px] text-slate-400">
            Live Monte Carlo conjugate posteriors (4,500 draws/arm) from Flagsmith{' '}
            <code className="text-indigo-300">trackEvent()</code> stream ({direction === 'INCREASE' ? 'Higher is better' : 'Lower is better'})
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {validStats.map((st, idx) => {
            const palette = VARIANT_PALETTE[idx] || VARIANT_PALETTE[1];
            const isCtrl = st.variant_key === controlKey;
            return (
              <div
                key={st.variant_key}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-medium ${palette.badge}`}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full inline-block"
                  style={{ backgroundColor: palette.stroke }}
                />
                <span>{st.variant_key}</span>
                <span className="font-mono font-bold">
                  {unit === '$' ? `$${st.observed_rate_or_mean}` : `${st.observed_rate_or_mean}${unit}`}
                </span>
                {!isCtrl && (
                  <span className="text-[10px] opacity-80">
                    ({st.chance_to_beat_control_pct}% win)
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-48 overflow-visible select-none"
      >
        {/* Grid lines */}
        {[0.25, 0.5, 0.75, 1].map((gy) => {
          const yPos = toSvgY(gy);
          return (
            <line
              key={gy}
              x1={padLeft}
              y1={yPos}
              x2={width - padRight}
              y2={yPos}
              stroke="#1e293b"
              strokeDasharray="3 3"
              strokeWidth={1}
            />
          );
        })}

        {/* Baseline axis */}
        <line
          x1={padLeft}
          y1={padTop + plotH}
          x2={width - padRight}
          y2={padTop + plotH}
          stroke="#334155"
          strokeWidth={1.5}
        />

        {/* X Axis Ticks */}
        {ticks.map((tVal, i) => {
          const tx = toSvgX(tVal);
          return (
            <g key={i}>
              <line
                x1={tx}
                y1={padTop + plotH}
                x2={tx}
                y2={padTop + plotH + 5}
                stroke="#475569"
              />
              <text
                x={tx}
                y={padTop + plotH + 18}
                textAnchor="middle"
                fill="#94a3b8"
                fontSize="10"
                fontFamily="JetBrains Mono, monospace"
              >
                {unit === '$' ? `$${tVal.toFixed(1)}` : `${tVal.toFixed(1)}${unit}`}
              </text>
            </g>
          );
        })}

        {/* Posterior Density Curves */}
        {validStats.map((st, idx) => {
          const palette = VARIANT_PALETTE[idx] || VARIANT_PALETTE[1];
          const pts = st.posterior_curve;
          const lineCoords = pts.map((pt) => `${toSvgX(pt.x).toFixed(1)},${toSvgY(pt.y).toFixed(1)}`);
          const firstX = toSvgX(pts[0].x).toFixed(1);
          const lastX = toSvgX(pts[pts.length - 1].x).toFixed(1);
          const baseY = (padTop + plotH).toFixed(1);
          const areaPath = `M ${firstX},${baseY} L ${lineCoords.join(' L ')} L ${lastX},${baseY} Z`;
          const strokePath = `M ${lineCoords.join(' L ')}`;
          const meanX = toSvgX(st.observed_rate_or_mean);

          return (
            <g key={st.variant_key}>
              <path d={areaPath} fill={palette.fill} />
              <path
                d={strokePath}
                fill="none"
                stroke={palette.stroke}
                strokeWidth={2.4}
                strokeLinecap="round"
              />
              {/* Mean vertical marker */}
              <line
                x1={meanX}
                y1={padTop + 4}
                x2={meanX}
                y2={padTop + plotH}
                stroke={palette.stroke}
                strokeWidth={1.5}
                strokeDasharray="4 2"
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
};
