import React from "react";
import { interpolate, useCurrentFrame } from "remotion";
import { C, mono } from "../theme";
import { clamp, expo } from "./motion";
import { getLength, getPointAtLength } from "@remotion/paths";

/**
 * The film's motif, taken from Flagr's signal board: one line of traffic in, Flagsmith's points
 * splitting it across the arms, and the two ways out. Line weight is an arm's share; a closed arm
 * is dashed. The sentinel's siding back to control lights red when it is used.
 */
export interface TrackArm { key: string; label: string; color: string; weight: number; state?: "open" | "fail" | "closed" | "win" }

export const Track: React.FC<{
  arms: TrackArm[]; x: number; y: number; w: number; h: number; draw: number; dots?: boolean;
  siding?: number; gate?: number; ink?: string; labels?: boolean; labelSize?: number;
}> = ({ arms, x, y, w, h, draw, dots = true, siding = 0, gate, ink = C.ink, labels = true, labelSize = 22 }) => {
  const f = useCurrentFrame();
  const p = interpolate(f, [draw, draw + 40], [0, 1], { ...clamp, easing: expo });
  const node = { x: x + w * 0.2, y: y + h / 2 };
  const end = x + w * 0.74;
  const yOf = (i: number) => y + (arms.length === 1 ? h / 2 : (i * h) / (arms.length - 1));
  const width = (a: TrackArm) => (a.state === "closed" ? 2 : 3 + a.weight * 0.11);
  const path = (i: number) => {
    const ay = yOf(i);
    return `M${node.x} ${node.y}C${node.x + w * 0.12} ${node.y} ${node.x + w * 0.1} ${ay} ${node.x + w * 0.24} ${ay}H${end}`;
  };
  const controlIdx = arms.length - 1;
  return (
    <svg width={1920} height={1080} style={{ position: "absolute", left: 0, top: 0, overflow: "visible" }}>
      <path d={`M${x} ${node.y}H${node.x}`} stroke={ink} strokeWidth={14} pathLength={1} strokeDasharray="1 1" strokeDashoffset={1 - Math.min(1, p * 2)} />
      {arms.map((a, i) => {
        const col = a.state === "fail" ? C.stop : a.state === "closed" ? "rgba(124,135,153,0.6)" : a.color;
        const ap = Math.min(1, Math.max(0, p * 2 - 0.5 - i * 0.12));
        const id = `trk-${i}-${x}`;
        const pulse = a.state === "fail" ? 0.55 + 0.45 * Math.abs(Math.sin(f / 5)) : 1;
        return (
          <g key={a.key} opacity={pulse}>
            <path id={id} d={path(i)} fill="none" stroke={col} strokeWidth={width(a)} strokeDasharray={a.state === "closed" ? "6 10" : undefined}
              pathLength={a.state === "closed" ? undefined : 1} style={a.state === "closed" ? { opacity: ap } : { strokeDasharray: "1 1", strokeDashoffset: 1 - ap }} />
            {dots && a.state !== "closed" && ap >= 1 && Array.from({ length: Math.max(1, Math.round(a.weight / 15)) }, (_, d) => {
              // Frame-driven (not SMIL), so every render of a frame is identical.
              const t = (((f - draw) / 70 + d / Math.max(1, Math.round(a.weight / 15)) + i * 0.13) % 1 + 1) % 1;
              const d0 = path(i);
              const pt = getPointAtLength(d0, getLength(d0) * t);
              return pt && <circle key={d} cx={pt.x} cy={pt.y} r={6} fill={C.bg} stroke={col} strokeWidth={2.5} />;
            })}
            {labels && (
              <g opacity={ap}>
                <circle cx={end + 22} cy={yOf(i)} r={9} fill={a.state === "closed" ? "transparent" : col} stroke={col} strokeWidth={2} />
                <text x={end + 46} y={yOf(i) + 8} fill={a.state === "closed" ? "rgba(124,135,153,0.9)" : ink} fontFamily={mono} fontSize={labelSize}>{a.label}</text>
                <text x={end + 46} y={yOf(i) + 8 + labelSize * 1.25} fill="rgba(124,135,153,0.95)" fontFamily={mono} fontSize={labelSize * 0.72}>{a.state === "closed" ? "closed" : `${a.weight}% of traffic`}</text>
              </g>
            )}
          </g>
        );
      })}
      {siding > 0 && (() => {
        const sp = interpolate(f, [siding, siding + 26], [0, 1], { ...clamp, easing: expo });
        const sy = yOf(0);
        const cy = yOf(controlIdx);
        return <path d={`M${end - 140} ${sy}C${end - 40} ${sy} ${end - 60} ${cy} ${end} ${cy}`} fill="none" stroke={C.stop} strokeWidth={5} pathLength={1} strokeDasharray="1 1" strokeDashoffset={1 - sp} />;
      })()}
      <circle cx={node.x} cy={node.y} r={13} fill={C.bg} stroke={ink} strokeWidth={4} opacity={p} />
      {gate != null && (() => {
        const gp = interpolate(f, [gate, gate + 18], [0, 1], { ...clamp, easing: expo });
        return <line x1={end - 60} y1={y - 30} x2={end - 60} y2={y - 30 + (h * 0.62 + 30) * gp} stroke={ink} strokeWidth={6} />;
      })()}
    </svg>
  );
};
