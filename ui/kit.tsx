import React, { useEffect, useState } from 'react';

/**
 * Shared interface pieces. The visual language is small on purpose:
 *
 * - `Lamp`: a signal lamp. Colour means state and nothing else (go, hold, stop, or the accent
 *   for "selected / informational").
 * - `Hollow` and `Solid`: the two marks for the two reads. Hollow is Flagr's live estimate,
 *   solid is Flagsmith's own result. They appear in legends, gauges and tables.
 */

export type Signal = 'go' | 'hold' | 'stop' | 'accent' | 'off';

const LAMP_FILL: Record<Signal, string> = {
  go: 'bg-go',
  hold: 'bg-hold',
  stop: 'bg-stop',
  accent: 'bg-accent',
  off: 'bg-ink-3/40',
};
const LAMP_RING: Record<Signal, string> = {
  go: 'ring-go/25',
  hold: 'ring-hold/25',
  stop: 'ring-stop/25',
  accent: 'ring-accent/25',
  off: 'ring-transparent',
};

export const Lamp: React.FC<{ signal: Signal; pulse?: boolean; className?: string }> = ({
  signal,
  pulse,
  className = '',
}) => (
  <span
    aria-hidden="true"
    className={`relative inline-block h-2 w-2 shrink-0 rounded-full ring-[3px] ${LAMP_FILL[signal]} ${LAMP_RING[signal]} ${className}`}
  >
    {pulse && <span className={`absolute inset-0 animate-ping rounded-full opacity-60 ${LAMP_FILL[signal]}`} />}
  </span>
);

const TAG_TONE: Record<Signal | 'neutral', string> = {
  neutral: 'border-rule text-ink-2',
  go: 'border-go/40 text-go bg-go/[0.07]',
  hold: 'border-hold/40 text-hold bg-hold/[0.08]',
  stop: 'border-stop/40 text-stop bg-stop/[0.07]',
  accent: 'border-accent/40 text-accent bg-accent/[0.07]',
  off: 'border-rule text-ink-3',
};

export const Tag: React.FC<{ tone?: Signal | 'neutral'; children: React.ReactNode; className?: string }> = ({
  tone = 'neutral',
  children,
  className = '',
}) => (
  <span
    className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-sm border px-1.5 py-px font-mono text-2xs uppercase tracking-wider ${TAG_TONE[tone]} ${className}`}
  >
    {children}
  </span>
);

type ButtonVariant = 'primary' | 'accent' | 'outline' | 'ghost' | 'hold' | 'stop';

const BUTTON_VARIANT: Record<ButtonVariant, string> = {
  primary: 'bg-ink text-paper hover:bg-ink/85 border border-ink',
  accent: 'bg-accent text-accent-ink hover:bg-accent/90 border border-accent',
  outline: 'bg-transparent text-ink border border-ink/25 hover:border-ink',
  ghost: 'bg-transparent text-ink-2 border border-transparent hover:text-ink hover:bg-ink/5',
  hold: 'bg-transparent text-hold border border-hold/50 hover:bg-hold/10',
  stop: 'bg-transparent text-stop border border-stop/40 hover:bg-stop/[0.07]',
};

const BUTTON_SIZE = {
  sm: 'h-7 px-2.5 text-xs gap-1.5',
  md: 'h-9 px-3.5 text-sm gap-2',
  lg: 'h-11 px-5 text-base gap-2.5',
};

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: keyof typeof BUTTON_SIZE;
  block?: boolean;
}

export const Button: React.FC<ButtonProps> = ({
  variant = 'outline',
  size = 'md',
  block,
  className = '',
  children,
  type = 'button',
  ...rest
}) => (
  <button
    type={type}
    className={`inline-flex items-center justify-center rounded-sm font-medium transition-colors disabled:opacity-45 ${BUTTON_VARIANT[variant]} ${BUTTON_SIZE[size]} ${block ? 'w-full' : ''} ${className}`}
    {...rest}
  >
    {children}
  </button>
);

/** The Flagr mark: a set of points. One line in, a diverging route, a lamp on the route taken. */
export const Mark: React.FC<{ className?: string }> = ({ className = 'h-6 w-6' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
    <path d="M2 16h20" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" opacity="0.35" />
    <path d="M2 16h7c3 0 3-8 6-8h3" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    <circle cx="19.5" cy="8" r="2.6" fill="rgb(var(--accent))" />
  </svg>
);

export const Wordmark: React.FC<{ className?: string }> = ({ className = '' }) => (
  <span className={`inline-flex items-center gap-2 ${className}`}>
    <Mark />
    <span className="display text-xl leading-none">Flagr</span>
  </span>
);

/** Hollow mark: Flagr's live read, an estimate that moves with every visitor. */
export const Hollow: React.FC<{ className?: string }> = ({ className = '' }) => (
  <span
    aria-hidden="true"
    className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full border-[1.5px] border-current bg-transparent ${className}`}
  />
);

/** Solid mark: Flagsmith's own result, the system of record. */
export const Solid: React.FC<{ className?: string }> = ({ className = '' }) => (
  <span aria-hidden="true" className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-current ${className}`} />
);

export const ReadLegend: React.FC<{ className?: string; asOf?: string | null }> = ({ className = '', asOf }) => (
  <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-2 ${className}`}>
    <span className="inline-flex items-center gap-1.5">
      <Solid className="text-ink" /> Flagsmith{asOf ? `, as of ${asOf}` : ''}
    </span>
    <span className="inline-flex items-center gap-1.5">
      <Hollow className="text-ink" /> Flagr live read
    </span>
  </div>
);

/**
 * One arm's chance to beat control, read two ways on the same 0 to 100% scale, with the 95%
 * line a rollout has to clear. Hollow is the live read; solid is Flagsmith.
 */
export const ReadGauge: React.FC<{
  live: number | null;
  official: number | null;
  threshold?: number;
  className?: string;
}> = ({ live, official, threshold = 95, className = '' }) => {
  const clamp = (v: number) => Math.min(100, Math.max(0, v));
  const cleared = official !== null && official >= threshold;
  return (
    <div className={`h-7 px-1.5 ${className}`}>
     <div className="relative h-full">
      <div className="absolute inset-x-0 top-1/2 h-px bg-rule" />
      {[0, 25, 50, 75, 100].map((t) => (
        <div key={t} className="absolute top-1/2 h-1.5 w-px -translate-y-1/2 bg-rule" style={{ left: `${t}%` }} />
      ))}
      <div
        className="absolute top-0 bottom-0 w-px bg-ink"
        style={{ left: `${threshold}%` }}
        title={`${threshold}% needed to roll out`}
      />
      {official !== null && (
        <div
          className={`absolute top-1/2 h-px -translate-y-1/2 ${cleared ? 'bg-go' : 'bg-ink'}`}
          style={{ left: 0, width: `${clamp(official)}%`, height: 3 }}
        />
      )}
      {live !== null && (
        <span
          className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-[1.5px] border-ink bg-paper"
          style={{ left: `${clamp(live)}%` }}
          title={`Flagr live read: ${live}%`}
        />
      )}
      {official !== null && (
        <span
          className={`absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ${cleared ? 'bg-go' : 'bg-ink'}`}
          style={{ left: `${clamp(official)}%` }}
          title={`Flagsmith: ${official}%`}
        />
      )}
     </div>
    </div>
  );
};

/** A terminal printout. Dark in both themes, like paper from a line printer. */
export const Terminal: React.FC<{ title?: string; children: React.ReactNode; className?: string }> = ({
  title,
  children,
  className = '',
}) => (
  <div className={`overflow-hidden rounded-sm bg-term text-term-ink ${className}`}>
    {title && (
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-2 font-mono text-2xs uppercase tracking-wider text-term-ink/55">
        <span>{title}</span>
      </div>
    )}
    <div className="scroll-thin overflow-x-auto px-4 py-3.5 font-mono text-xs leading-relaxed">{children}</div>
  </div>
);

/** A line in a terminal block. `$` lines are commands, `#` lines are remarks, the rest is output. */
export const Line: React.FC<{ kind?: 'cmd' | 'out' | 'note' | 'err' | 'ok'; children: React.ReactNode }> = ({
  kind = 'out',
  children,
}) => {
  const tone =
    kind === 'cmd'
      ? 'text-term-ink'
      : kind === 'note'
      ? 'text-term-ink/45'
      : kind === 'err'
      ? 'text-[#ff8f84]'
      : kind === 'ok'
      ? 'text-[#6fdcab]'
      : 'text-term-ink/70';
  return (
    <div className={`whitespace-pre-wrap break-words ${tone}`}>
      {kind === 'cmd' && <span className="select-none text-term-ink/40">$ </span>}
      {children}
    </div>
  );
};

export type Theme = 'light' | 'dark';

function currentTheme(): Theme {
  const set = document.documentElement.dataset.theme;
  if (set === 'light' || set === 'dark') return set;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export const ThemeToggle: React.FC<{ className?: string }> = ({ className = '' }) => {
  const [theme, setTheme] = useState<Theme>(() => currentTheme());

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const flip = () => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    try {
      localStorage.setItem('flagr.theme', next);
    } catch {
      // Private browsing: the choice still holds for this page.
    }
    setTheme(next);
  };

  return (
    <button
      type="button"
      onClick={flip}
      aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
      title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
      className={`inline-flex h-9 w-9 items-center justify-center rounded-sm border border-transparent text-ink-2 hover:border-rule hover:text-ink ${className}`}
    >
      <svg viewBox="0 0 20 20" className="h-4 w-4" aria-hidden="true">
        <circle cx="10" cy="10" r="6.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M10 3.75a6.25 6.25 0 0 1 0 12.5z" fill="currentColor" />
      </svg>
    </button>
  );
};

/** Formats an ISO timestamp as a local clock time, or a dash when there is none. */
export const clock = (iso: string | null | undefined): string =>
  iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—';

export const fmt = (n: number | null | undefined, digits = 1): string =>
  n === null || n === undefined || Number.isNaN(n) ? '—' : n.toLocaleString(undefined, { maximumFractionDigits: digits });
