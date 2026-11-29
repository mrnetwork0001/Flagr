import React from "react";
import { AbsoluteFill, Img, interpolate, staticFile, useCurrentFrame } from "remotion";
import { scene, wordAt } from "../timing";
import { C, display, mono, sans } from "../theme";
import { clamp, expo, pop } from "../ui/motion";
import liveRaw from "../../data/live.json";

/** Scene-local frame and word cues: rel("word", n) is when the nth "word" is spoken, scene-local. */
export function useCue(id: string) {
  const s = scene(id);
  const f = useCurrentFrame();
  const rel = (w: string, n = 0) => wordAt(id, w, n) - s.from;
  return { s, f, rel, dur: s.durationInFrames };
}

export const Fill: React.FC<{ bg: string; children: React.ReactNode; color?: string }> = ({ bg, children, color = C.ink }) => (
  <AbsoluteFill style={{ background: bg, fontFamily: sans, color, overflow: "hidden" }}>{children}</AbsoluteFill>
);

/** Small mono kicker with a lamp, as the app labels its panels. */
export const Kicker: React.FC<{ children: React.ReactNode; color?: string; dot?: string; size?: number; style?: React.CSSProperties }> = ({ children, color = "rgba(236,240,246,0.62)", dot = C.go, size = 16, style }) => (
  <div style={{ fontFamily: mono, fontSize: size, letterSpacing: "0.14em", textTransform: "uppercase", color, display: "flex", alignItems: "center", gap: 12, ...style }}>
    <span style={{ width: 9, height: 9, borderRadius: 5, background: dot, boxShadow: `0 0 10px ${dot}` }} />{children}
  </div>
);

/** Fade, rise and un-blur for any block. */
export const In: React.FC<{ at: number; dur?: number; y?: number; x?: number; children: React.ReactNode; style?: React.CSSProperties; out?: number }> = ({ at, dur = 16, y = 26, x = 0, children, style, out }) => {
  const f = useCurrentFrame();
  const p = interpolate(f, [at, at + dur], [0, 1], { ...clamp, easing: expo });
  const o = out != null ? interpolate(f, [out, out + 10], [1, 0], clamp) : 1;
  return <div style={{ opacity: p * o, transform: `translate(${(1 - p) * x}px, ${(1 - p) * y}px)`, filter: p < 1 ? `blur(${(1 - p) * 7}px)` : undefined, ...style }}>{children}</div>;
};

/** A panel that pops in at `at`, drawn like the app's bordered panels. */
export const Card: React.FC<{ at: number; left: number; top: number; width: number; light?: boolean; accent?: string; children: React.ReactNode; style?: React.CSSProperties; out?: number }> = ({ at, left, top, width, light, accent = C.accent, children, style, out }) => {
  const f = useCurrentFrame();
  const p = pop(f, at);
  const o = interpolate(f, [at, at + 8], [0, 1], clamp) * (out != null ? interpolate(f, [out, out + 10], [1, 0], clamp) : 1);
  return (
    <div style={{
      position: "absolute", left, top, width, opacity: o, transform: `translateY(${(1 - p) * 28}px) scale(${0.95 + 0.05 * p})`, transformOrigin: "50% 100%",
      background: light ? "rgba(255,255,255,0.94)" : "rgba(19,24,33,0.94)", color: light ? C.paperInk : C.ink, padding: "22px 26px",
      border: `1px solid ${light ? C.paperRule : "rgba(236,240,246,0.16)"}`, borderTop: `3px solid ${accent}`,
      boxShadow: light ? "0 26px 60px rgba(13,19,33,0.14)" : "0 30px 70px rgba(0,0,0,0.5)", fontFamily: sans, ...style,
    }}>{children}</div>
  );
};

/** The Flagr mark (ui/kit.tsx), drawn on: the flat line, the switch up, the accent dot. */
export const Mark: React.FC<{ size?: number; p?: number; color?: string; dot?: string }> = ({ size = 64, p = 1, color = C.ink, dot = C.accent }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" style={{ overflow: "visible" }}>
    <path d="M2 16h20" stroke={color} strokeWidth="2.2" strokeLinecap="round" opacity="0.35" pathLength={1} strokeDasharray="1 1" strokeDashoffset={1 - Math.min(1, p * 1.6)} />
    <path d="M2 16h7c3 0 3-8 6-8h3" stroke={color} strokeWidth="2.2" strokeLinecap="round" pathLength={1} strokeDasharray="1 1" strokeDashoffset={1 - Math.min(1, Math.max(0, p * 1.6 - 0.3))} />
    <circle cx="19.5" cy="8" r={2.6 * Math.min(1, Math.max(0, p * 2 - 1))} fill={dot} />
  </svg>
);

export const Wordmark: React.FC<{ size?: number; p?: number; color?: string; dot?: string }> = ({ size = 120, p = 1, color = C.ink, dot = C.accent }) => (
  <div style={{ display: "flex", alignItems: "center", gap: size * 0.18 }}>
    <Mark size={size} p={p} color={color} dot={dot} />
    <span style={{ fontFamily: display, fontWeight: 800, fontStretch: "112%", fontSize: size * 0.86, letterSpacing: "-0.035em", lineHeight: 1, color, opacity: Math.min(1, Math.max(0, p * 2 - 0.6)) }}>Flagr</span>
  </div>
);

/** Partner logos, unaltered, from their own repositories (public/brand). */
export const FlagsmithLogo: React.FC<{ height?: number; light?: boolean }> = ({ height = 44, light }) =>
  <Img src={staticFile("brand/flagsmith-full-logo.svg")} style={{ height: light ? height : height * 0.9 }} />;
export const ZeroGLogo: React.FC<{ height?: number; light?: boolean }> = ({ height = 44, light }) => (
  <Img src={staticFile(light ? "brand/0G-Logo-Light.svg" : "brand/0G-Logo-Dark.svg")} style={{ height }} />
);

/** Big headline in the app's display face. */
export const Head: React.FC<{ children: React.ReactNode; size?: number; style?: React.CSSProperties }> = ({ children, size = 96, style }) => (
  <div style={{ fontFamily: display, fontWeight: 800, fontStretch: "112%", fontSize: size, letterSpacing: "-0.035em", lineHeight: 1.0, ...style }}>{children}</div>
);

/** Hollow is Flagr's live read; solid is Flagsmith's record. The app's two marks. */
export const Hollow: React.FC<{ size?: number; color?: string }> = ({ size = 16, color = C.ink }) => (
  <span style={{ display: "inline-block", width: size, height: size, borderRadius: size, border: `${Math.max(2, size / 7)}px solid ${color}` }} />
);
export const Solid: React.FC<{ size?: number; color?: string }> = ({ size = 16, color = C.ink }) => (
  <span style={{ display: "inline-block", width: size, height: size, borderRadius: size, background: color }} />
);

export const Lamp: React.FC<{ on: boolean; color?: string; size?: number }> = ({ on, color = C.go, size = 14 }) => (
  <span style={{ display: "inline-block", width: size, height: size, borderRadius: size, background: on ? color : "transparent", border: `2px solid ${on ? color : "rgba(236,240,246,0.35)"}`, boxShadow: on ? `0 0 12px ${color}` : undefined }} />
);

// ---------------------------------------------------------------- the live data
export interface Arm { arm: string; n: number; observed: number; chanceLive: number; breached: boolean; flagsmith: { n?: number; mean?: number; lift_pct?: number | null; chance_to_win_pct?: number | null } | null }
export interface Exp { feature: string; title: string; status: string; flagsmithExperiment: number; exposures: number; metrics: Record<string, Arm[]>; flagsmithAsOf: string | null }
export interface Snap {
  at: string;
  flagsmith: { version: string; sdk: string; cli: string; project: string; environment: string; eventsInWarehouse: number | null; eventsRejected: number };
  agents: { model: string; provider: string; concierge: string; recent: Array<{ role: string; decision: string | null; rationale: string; model: string; latency_ms: number; decided_at: string }> };
  totals: { exposures: number; tracked_events: number };
  experiments: Exp[];
  changeRequests: Array<{ id: string; feature: string; title: string; status: string; by: string; reviewedBy: string | null; command: string; justification: string; agent: { model: string; rationale: string; latency_ms: number } | null; confirmation: { status: string; chance_to_beat_control_pct?: number } | null; execution: { exit_code: number; duration_ms: number } | null }>;
  log: Array<{ at: string; actor: string; action: string; feature: string; details: string; command: string | null }>;
}
export const LIVE = liveRaw as unknown as Record<string, Snap | undefined>;
export const exp = (clip: string, feature: string) => LIVE[clip]?.experiments.find((e) => e.feature === feature);
/** Short arm names for cards. */
export const armName = (k: string) => k.replace(/^variant_[ab]_/, "").replace(/^control_/, "").replace(/_/g, " ");
export const pct = (v: number | null | undefined, d = 1) => (v == null ? "n/a" : `${v.toFixed(d)}%`);
