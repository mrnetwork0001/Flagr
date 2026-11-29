import React from "react";
import { interpolate } from "remotion";
import { C, display, mono, sans } from "../theme";
import { Words } from "../ui/Words";
import { clamp, expo } from "../ui/motion";
import { Fill, In, Kicker, useCue } from "./common";

/** The five-minute refresh, the unseen gap, and the question agents raise. */
export const Problem: React.FC = () => {
  const { f, rel } = useCue("problem");
  const tFive = rel("five");
  const tUntil = rel("Until");
  const tAnd = rel("And");
  const tWho = rel("who");
  const L = 160, W = 1600, top = 640;
  const at = (min: number) => L + (min / 15) * W;
  const breach = 6.2;
  const axis = interpolate(f, [tFive - 10, tFive + 20], [0, 1], { ...clamp, easing: expo });
  const gap = interpolate(f, [tUntil, tUntil + 40], [0, 1], { ...clamp, easing: expo });
  const firstOut = tAnd - 6;
  return (
    <Fill bg={C.paper} color={C.paperInk}>
      <div style={{ position: "absolute", left: 160, top: 96 }}>
        <In at={0}><Kicker color="rgba(13,19,33,0.6)" dot={C.accentDeep}>The problem</Kicker></In>
      </div>
      <div style={{ position: "absolute", left: 160, top: 150, width: 1600, fontFamily: display, fontWeight: 800, fontStretch: "112%", fontSize: 76, letterSpacing: "-0.035em", lineHeight: 1.06 }}>
        <Words text="Flagsmith recomputes results at most once every five minutes." at={8} every={3} out={firstOut} accent={{ "five": C.accentDeep, "minutes.": C.accentDeep }} />
      </div>
      <div style={{ position: "absolute", left: 160, top: 150, width: 1600, fontFamily: display, fontWeight: 800, fontStretch: "112%", fontSize: 76, letterSpacing: "-0.035em", lineHeight: 1.06 }}>
        <Words text="Coding agents run experiments too." at={tAnd} every={4} out={tWho - 6} accent={{ "agents": C.accentDeep }} />
      </div>
      <div style={{ position: "absolute", left: 160, top: 150, width: 1600, fontFamily: display, fontWeight: 800, fontStretch: "112%", fontSize: 96, letterSpacing: "-0.035em", lineHeight: 1.02 }}>
        <Words text="Who is allowed to act on the numbers?" at={tWho} every={4} accent={{ "act": C.accentDeep }} />
      </div>

      {/* The refresh timeline: Flagsmith's recompute points, a breach between two of them, the unseen gap. */}
      <div style={{ position: "absolute", left: 0, top: 0, opacity: interpolate(f, [tWho - 12, tWho], [1, 0.18], clamp) }}>
        <div style={{ position: "absolute", left: L, top, width: W * axis, height: 3, background: C.paperInk }} />
        {[0, 5, 10, 15].map((m) => (
          <div key={m} style={{ position: "absolute", left: at(m) - 12, top: top - 10, opacity: axis * interpolate(f, [tFive + m, tFive + m + 8], [0, 1], clamp) }}>
            <div style={{ width: 24, height: 24, borderRadius: 12, background: C.paperInk }} />
            <div style={{ fontFamily: mono, fontSize: 20, marginTop: 14, marginLeft: -6, color: C.paperMuted, whiteSpace: "nowrap" }}>{m}:00</div>
          </div>
        ))}
        <div style={{ position: "absolute", left: at(breach), top: top - 70, width: (at(10) - at(breach)) * gap, height: 140, background: "rgba(255,112,98,0.14)", borderLeft: `3px solid ${C.stop}` }} />
        <div style={{ position: "absolute", left: at(breach) + 14, top: top - 112, opacity: gap, fontFamily: mono, fontSize: 22, color: "#c8261c", whiteSpace: "nowrap" }}>
          a broken variant keeps serving until the next refresh
        </div>
        <div style={{ position: "absolute", left: L, top: top + 84, opacity: axis, fontFamily: sans, fontSize: 20, color: C.paperMuted, display: "flex", gap: 34, whiteSpace: "nowrap", width: 1600 }}>
          <span><span style={{ display: "inline-block", width: 14, height: 14, borderRadius: 7, background: C.paperInk, marginRight: 10 }} />Flagsmith can recompute</span>
          <span style={{ opacity: gap }}><span style={{ display: "inline-block", width: 16, height: 14, background: "rgba(255,112,98,0.3)", borderLeft: `3px solid ${C.stop}`, marginRight: 10 }} />unseen</span>
          <span style={{ color: "rgba(13,19,33,0.45)" }}>Illustration, minutes since a refresh</span>
        </div>
      </div>
    </Fill>
  );
};
