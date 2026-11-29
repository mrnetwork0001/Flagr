import React from 'react';
import { SERIES } from './diagrams';

/**
 * The hero diagram: one experiment drawn as a piece of railway signalling, from live state.
 *
 * Traffic enters on the left, Flagsmith's points split it across the arms, and the two ways an
 * experiment can end sit on the right. The sentinel's siding leads back to control and is always
 * open to it. The rollout line is closed by a gate that takes three keys. Nothing here is
 * decorative: line weight is the arm's live share, a dashed line is an arm that serves nobody,
 * and each lamp is read from the instance.
 */

export interface BoardArm {
  key: string;
  isControl: boolean;
  /** Share of traffic Flagsmith is serving this arm right now, in percent. */
  weight: number;
  /** Live chance to beat control, when there is traffic. */
  chance: number | null;
}

export type BoardState = 'RUNNING' | 'GUARDRAIL_HALTED' | 'PROMOTED_WINNER' | 'PAUSED' | 'NOT_STARTED';

interface SignalBoardProps {
  arms: BoardArm[];
  state: BoardState;
  /** The three keys a rollout needs, in order: live read, Flagsmith, a human. */
  keys: boolean[];
  className?: string;
}

const W = 720;
const H = 380;
const NODE = { x: 118, y: 190 };
const ARM_END = 470;
const GATE_X = 512;

const MONO = "'IBM Plex Mono', ui-monospace, monospace";
const INK = 'rgb(var(--ink))';
const MUTED = 'rgb(var(--ink-3))';
const RULE = 'rgb(var(--rule))';
const GO = 'rgb(var(--go))';
const STOP = 'rgb(var(--stop))';
const HOLD = 'rgb(var(--hold))';

export const SignalBoard: React.FC<SignalBoardProps> = ({ arms, state, keys, className = '' }) => {
  // Challengers on top, control on the bottom line: control runs straight through to "known good".
  const challengers = arms.filter((a) => !a.isControl);
  const control = arms.find((a) => a.isControl);
  const ordered = [...challengers, ...(control ? [control] : [])];
  const controlY = 318;
  const yFor = (i: number) => {
    if (ordered[i].isControl) return controlY;
    return challengers.length === 1 ? 128 : 78 + i * 104;
  };

  // The siding leaves from the challenger nearest the control line.
  const sidingY = challengers.length ? yFor(challengers.length - 1) : controlY;
  const halted = state === 'GUARDRAIL_HALTED';
  const shipped = state === 'PROMOTED_WINNER';
  const live = state === 'RUNNING' || halted || shipped;
  const gateOpen = shipped;
  const keyCount = keys.filter(Boolean).length;
  const widthFor = (weight: number) => (weight > 0 ? 2 + weight * 0.075 : 1.25);
  const colourFor = (arm: BoardArm) => SERIES[arms.findIndex((a) => a.key === arm.key)] ?? SERIES[1];

  const armPath = (y: number, end: number) => `M${NODE.x} ${NODE.y}C${NODE.x + 78} ${NODE.y} ${NODE.x + 74} ${y} ${NODE.x + 156} ${y}H${end}`;

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className={`block w-full ${className}`}
      role="img"
      aria-label={`Traffic split for this experiment: ${ordered
        .map((a) => `${a.key} ${a.weight}%`)
        .join(', ')}. ${halted ? 'The sentinel ended it on control.' : shipped ? 'A winner was rolled out.' : `${keyCount} of 3 rollout keys are in.`}`}
    >
      {/* incoming traffic */}
      <text x={18} y={NODE.y - 16} fill={MUTED} fontSize={10} fontFamily={MONO} letterSpacing="0.09em">
        VISITORS
      </text>
      <path d={`M18 ${NODE.y}H${NODE.x}`} stroke={INK} strokeWidth={widthFor(100)} />

      {/* the sentinel's siding: any challenger back to control */}
      <path
        d={`M${ARM_END - 40} ${sidingY}C${ARM_END + 6} ${sidingY} ${ARM_END + 6} ${controlY} ${ARM_END + 62} ${controlY}`}
        fill="none"
        stroke={halted ? STOP : MUTED}
        strokeOpacity={halted ? 1 : 0.5}
        strokeWidth={halted ? 2.25 : 1.25}
        strokeDasharray={halted ? undefined : '2 5'}
      />
      <text
        x={ARM_END + 4}
        y={controlY - 50}
        textAnchor="middle"
        fill={halted ? STOP : MUTED}
        stroke="rgb(var(--surface))"
        strokeWidth={5}
        paintOrder="stroke"
        fontSize={10}
        fontFamily={MONO}
        letterSpacing="0.06em"
      >
        {halted ? 'SENTINEL: ENDED ON CONTROL' : 'sentinel may end on control'}
      </text>

      {/* arms */}
      {ordered.map((arm, i) => {
        const y = yFor(i);
        const open = arm.weight > 0;
        const colour = open ? colourFor(arm) : MUTED;
        const end = arm.isControl ? W - 152 : gateOpen && open ? W - 152 : ARM_END;
        const id = `board-arm-${i}`;
        const dots = live && open ? Math.max(1, Math.min(6, Math.round(arm.weight / 14))) : 0;
        const dur = 3.4;
        return (
          <g key={arm.key}>
            <path
              id={id}
              d={arm.isControl || !(gateOpen && open) ? armPath(y, end) : `${armPath(y, GATE_X)}C${GATE_X + 30} ${y} ${GATE_X + 30} 86 ${W - 152} 86`}
              fill="none"
              stroke={colour}
              strokeOpacity={open ? 1 : 0.5}
              strokeWidth={widthFor(arm.weight)}
              strokeDasharray={open ? undefined : '3 5'}
              strokeLinecap="butt"
            />
            {Array.from({ length: dots }, (_, d) => (
              <circle key={d} r={2.6} fill="rgb(var(--paper))" stroke={colour} strokeWidth={1.4} className="board-dot">
                <animateMotion dur={`${dur}s`} begin={`${-(d * dur) / dots - i * 0.4}s`} repeatCount="indefinite" rotate="0">
                  <mpath href={`#${id}`} />
                </animateMotion>
              </circle>
            ))}
            {/* signal */}
            <circle cx={NODE.x + 178} cy={y} r={7} fill="rgb(var(--paper))" stroke={RULE} strokeWidth={1} />
            <circle cx={NODE.x + 178} cy={y} r={4} fill={open ? GO : halted && !arm.isControl ? STOP : MUTED} />
            {/* readout */}
            <text x={NODE.x + 198} y={y - 12} fill={open ? INK : MUTED} fontSize={12.5} fontWeight={500} fontFamily={MONO}>
              {arm.key}
            </text>
            <text x={NODE.x + 198} y={y + 20} fill={MUTED} fontSize={10.5} fontFamily={MONO}>
              {arm.weight}% &middot;{' '}
              {arm.isControl ? 'control, the known-good arm' : arm.chance === null ? 'collecting' : `${arm.chance}% to beat control`}
            </text>
          </g>
        );
      })}

      {/* Flagsmith's points */}
      <circle cx={NODE.x} cy={NODE.y} r={6.5} fill="rgb(var(--paper))" stroke={INK} strokeWidth={2} />
      <text x={18} y={NODE.y + 26} fill={MUTED} fontSize={10} fontFamily={MONO} letterSpacing="0.09em">
        FLAGSMITH
      </text>
      <text x={18} y={NODE.y + 40} fill={MUTED} fontSize={10} fontFamily={MONO} letterSpacing="0.09em">
        ASSIGNS
      </text>

      {/* the gate across the rollout line */}
      <g>
        <line
          x1={GATE_X}
          y1={gateOpen ? 40 : 44}
          x2={gateOpen ? GATE_X + 60 : GATE_X}
          y2={gateOpen ? 40 : challengers.length === 1 ? 172 : 226}
          stroke={gateOpen ? GO : keyCount === 3 ? HOLD : INK}
          strokeWidth={3}
        />
        <text x={GATE_X + 10} y={36} fill={gateOpen ? GO : MUTED} fontSize={10} fontFamily={MONO} letterSpacing="0.09em">
          {gateOpen ? 'GATE OPEN' : 'GATE'}
        </text>
      </g>

      {/* rollout terminal */}
      <g>
        <rect x={W - 152} y={52} width={144} height={92} fill="rgb(var(--surface))" stroke={gateOpen ? GO : RULE} />
        <text x={W - 140} y={72} fill={INK} fontSize={11} fontWeight={600} fontFamily={MONO} letterSpacing="0.08em">
          ROLLOUT
        </text>
        {['live read', 'Flagsmith', 'a human'].map((name, k) => (
          <g key={name}>
            <circle cx={W - 136} cy={90 + k * 17} r={3.5} fill={keys[k] ? GO : 'none'} stroke={keys[k] ? GO : MUTED} strokeWidth={1.2} />
            <text x={W - 126} y={93.5 + k * 17} fill={keys[k] ? INK : MUTED} fontSize={10.5} fontFamily={MONO}>
              {name}
            </text>
          </g>
        ))}
      </g>

      {/* control terminal */}
      <g>
        <rect x={W - 152} y={controlY - 32} width={144} height={64} fill="rgb(var(--surface))" stroke={halted ? STOP : RULE} />
        <text x={W - 140} y={controlY - 10} fill={INK} fontSize={11} fontWeight={600} fontFamily={MONO} letterSpacing="0.08em">
          CONTROL
        </text>
        <text x={W - 140} y={controlY + 8} fill={MUTED} fontSize={10.5} fontFamily={MONO}>
          {halted ? 'serving everyone' : 'always reachable'}
        </text>
      </g>
    </svg>
  );
};
