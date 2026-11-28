import React from 'react';
import { Lamp, Signal, Tag } from './kit';

export type ExperimentStatus = 'RUNNING' | 'GUARDRAIL_HALTED' | 'PROMOTED_WINNER' | 'PAUSED' | 'NOT_STARTED';

export interface TrackArm {
  key: string;
  label?: string;
  /** Share of traffic currently routed to this arm, in percent. */
  weight: number;
  isControl?: boolean;
  /** Right-hand readout for the row, for example exposures or a win probability. */
  detail?: React.ReactNode;
}

/** Series colours, in arm order: control is grey, then the accent, then plum. */
export const SERIES = ['rgb(var(--ink-3))', 'rgb(var(--accent))', 'rgb(var(--plum))'];
export const SERIES_TEXT = ['text-ink-3', 'text-accent', 'text-plum'];

function armLamp(arm: TrackArm, status: ExperimentStatus): Signal {
  if (status === 'NOT_STARTED' || status === 'PAUSED') return 'off';
  if (arm.weight > 0) return 'go';
  return status === 'GUARDRAIL_HALTED' ? 'stop' : 'off';
}

/**
 * A traffic split drawn as a set of points: one line of traffic in, one route per arm. Line
 * width is the arm's share, so a rollout shows as one full-width route and a stop shows as
 * every challenger closed.
 */
export const TrackDiagram: React.FC<{
  arms: TrackArm[];
  status: ExperimentStatus;
  rowHeight?: number;
  className?: string;
}> = ({ arms, status, rowHeight = 44, className = '' }) => {
  const width = 104;
  const height = arms.length * rowHeight;
  const mid = height / 2;
  const widthFor = (weight: number) => (weight > 0 ? 2 + weight * 0.09 : 1.25);

  return (
    <div className={`flex min-w-0 ${className}`}>
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="shrink-0" aria-hidden="true">
        <path d={`M0 ${mid}H22`} stroke="rgb(var(--ink))" strokeWidth={widthFor(100)} strokeLinecap="butt" />
        {arms.map((arm, i) => {
          const y = rowHeight * (i + 0.5);
          const open = arm.weight > 0;
          return (
            <path
              key={arm.key}
              d={`M22 ${mid}C54 ${mid} 48 ${y} 82 ${y}H${width}`}
              fill="none"
              stroke={open ? SERIES[i] ?? SERIES[1] : 'rgb(var(--ink-3))'}
              strokeOpacity={open ? 1 : 0.55}
              strokeWidth={widthFor(arm.weight)}
              strokeDasharray={open ? undefined : '3 4'}
              strokeLinecap="butt"
            />
          );
        })}
        <circle cx={22} cy={mid} r={4} fill="rgb(var(--paper))" stroke="rgb(var(--ink))" strokeWidth={1.75} />
      </svg>
      <ul className="min-w-0 flex-1">
        {arms.map((arm) => (
          <li
            key={arm.key}
            style={{ height: rowHeight }}
            className="flex items-center gap-2.5 border-b border-rule/70 pl-2.5 last:border-b-0"
          >
            <Lamp signal={armLamp(arm, status)} />
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2">
                <span className={`truncate font-mono text-sm font-medium ${arm.weight > 0 ? 'text-ink' : 'text-ink-3'}`}>
                  {arm.key}
                </span>
                {arm.isControl && <Tag>control</Tag>}
              </span>
              {arm.label && <span className="block truncate text-xs text-ink-3">{arm.label}</span>}
            </span>
            <span className={`num w-12 shrink-0 text-right text-sm ${arm.weight > 0 ? 'text-ink' : 'text-ink-3'}`}>
              {arm.weight}%
            </span>
            {arm.detail !== undefined && <span className="shrink-0 text-right">{arm.detail}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
};

/**
 * Illustration for the landing page: Flagsmith's five-minute refresh cadence, a guardrail
 * breach that lands between two refreshes, and when each party can see it.
 */
export const RefreshTimeline: React.FC<{ className?: string }> = ({ className = '' }) => {
  const span = 15; // minutes shown
  const at = (minutes: number) => `${(minutes / span) * 100}%`;
  const breach = 6 + 10 / 60;

  return (
    <figure className={className}>
      <div className="relative h-36">
        {/* exposure window: breach until the next refresh */}
        <div
          className="absolute top-[52px] h-7 border-x border-stop/60 bg-stop/10"
          style={{ left: at(breach), width: `calc(${at(10)} - ${at(breach)})` }}
        />
        <div
          className="absolute top-[22px] -translate-x-1/2 whitespace-nowrap font-mono text-2xs text-stop"
          style={{ left: at((breach + 10) / 2) }}
        >
          3 min 50 s unseen
        </div>

        {/* axis */}
        <div className="absolute inset-x-0 top-[66px] h-px bg-ink" />
        {Array.from({ length: span + 1 }, (_, m) => (
          <div
            key={m}
            className={`absolute w-px bg-ink ${m % 5 === 0 ? 'top-[58px] h-[17px]' : 'top-[63px] h-[7px] opacity-40'}`}
            style={{ left: at(m) }}
          />
        ))}

        {/* Flagsmith refreshes */}
        {[0, 5, 10, 15].map((m) => (
          <div key={m} className="absolute top-[82px] -translate-x-1/2 text-center" style={{ left: at(m) }}>
            <span className="mx-auto block h-2.5 w-2.5 rounded-full bg-ink" />
            <span className="num mt-1.5 block text-2xs text-ink-3">{m}:00</span>
          </div>
        ))}

        {/* the breach, and Flagr seeing it */}
        <div className="absolute top-[46px] -translate-x-1/2" style={{ left: at(breach) }}>
          <span className="block h-10 w-px bg-stop" />
        </div>
        <div className="absolute top-[82px] -translate-x-1/2 text-center" style={{ left: at(breach) }}>
          <span className="mx-auto block h-2.5 w-2.5 rounded-full border-[1.5px] border-ink bg-paper" />
          <span className="num mt-1.5 block text-2xs text-stop">6:10</span>
        </div>
      </div>
      <figcaption className="mt-1 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-ink-2">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-ink" /> Flagsmith can recompute
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full border-[1.5px] border-ink" /> Flagr sees the breach
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-3 border-x border-stop/60 bg-stop/10" /> a broken variant keeps serving
        </span>
        <span className="text-ink-3">Illustration, minutes since the last refresh.</span>
      </figcaption>
    </figure>
  );
};

/** Two sizes drawn to one scale. */
export const ByteBars: React.FC<{
  rows: Array<{ label: string; bytes: number; tone?: 'ink' | 'muted' }>;
  unit?: string;
}> = ({ rows, unit = 'bytes' }) => {
  const max = Math.max(...rows.map((r) => r.bytes));
  return (
    <div className="space-y-3">
      {rows.map((row) => (
        <div key={row.label}>
          <div className="flex items-baseline justify-between gap-4 text-sm">
            <span className="text-ink-2">{row.label}</span>
            <span className="num text-ink">{row.bytes.toLocaleString()} {unit}</span>
          </div>
          <div className="mt-1.5 h-2 bg-sunken">
            <div
              className={row.tone === 'muted' ? 'h-full bg-ink-3/60' : 'h-full bg-ink'}
              style={{ width: `${(row.bytes / max) * 100}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  );
};
