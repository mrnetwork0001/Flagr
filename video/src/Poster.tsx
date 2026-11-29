import React from "react";
import { AbsoluteFill } from "remotion";
import { C, display, mono } from "./theme";
import { Track } from "./ui/Track";
import { FlagsmithLogo, Wordmark } from "./scenes/common";

/** YouTube thumbnail: the line in outline and solid, the motif, the mark. */
export const Poster: React.FC = () => (
  <AbsoluteFill style={{ background: C.bg, color: C.ink, overflow: "hidden" }}>
    <AbsoluteFill style={{ background: "radial-gradient(50% 60% at 78% 70%, rgba(122,148,255,0.28), transparent 70%)" }} />
    <div style={{ opacity: 0.9 }}>
      <Track draw={-200} x={980} y={640} w={940} h={320} dots={false} labels={false} siding={-100} arms={[
        { key: "b", label: "", color: C.stop, weight: 33, state: "fail" },
        { key: "a", label: "", color: C.accent, weight: 33 },
        { key: "c", label: "", color: C.ink3, weight: 34 },
      ]} />
    </div>
    <div style={{ position: "absolute", left: 90, top: 70 }}><Wordmark size={96} /></div>
    <div style={{ position: "absolute", left: 90, top: 250, fontFamily: display, fontWeight: 800, fontStretch: "125%", fontSize: 150, letterSpacing: "-0.045em", lineHeight: 0.95 }}>
      <div style={{ color: "transparent", WebkitTextStroke: "4px #ecf0f6" }}>Agents stop.</div>
      <div style={{ color: C.accent }}>Humans ship.</div>
    </div>
    <div style={{ position: "absolute", left: 96, top: 600, fontFamily: mono, fontSize: 34, color: C.ink2 }}>guardrails + sign-off for</div>
    <div style={{ position: "absolute", left: 96, top: 660 }}><FlagsmithLogo height={70} /></div>
  </AbsoluteFill>
);
