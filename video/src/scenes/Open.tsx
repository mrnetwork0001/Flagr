import React from "react";
import { interpolate } from "remotion";
import { C, display, mono } from "../theme";
import { Track } from "../ui/Track";
import { Words } from "../ui/Words";
import { clamp } from "../ui/motion";
import { Fill, In, Kicker, exp, pct, useCue } from "./common";

/** Cold open: the concierge experiment on the track, and one arm going red for real. */
export const Open: React.FC = () => {
  const { f, rel } = useCue("open");
  const tTiming = rel("timing");
  const tBuyers = rel("Buyers");
  const fault = exp("fault", "exp_ai_concierge_strategy");
  const upsell = fault?.metrics["Timeouts and errors"]?.find((a) => a.arm === "variant_b_aggressive_upsell");
  const latency = fault?.metrics["Response latency"]?.find((a) => a.arm === "variant_b_aggressive_upsell");
  const failing = f >= tTiming;
  const shake = failing ? Math.sin(f * 1.7) * interpolate(f, [tTiming, tTiming + 10, tTiming + 26], [0, 3, 0], clamp) : 0;
  return (
    <Fill bg={C.bg}>
      <div style={{ position: "absolute", left: 110, top: 90 }}>
        <In at={2}><Kicker dot={failing ? C.stop : C.go}>exp_ai_concierge_strategy · Flagsmith experiment · live</Kicker></In>
      </div>
      <div style={{ position: "absolute", left: 110, top: 150, width: 1500, fontFamily: display, fontWeight: 800, fontStretch: "112%", fontSize: 84, letterSpacing: "-0.035em", lineHeight: 1.05 }}>
        <Words text="An A/B test is live." at={8} every={4} out={tBuyers - 8} accent={{ "live.": C.accent }} />
      </div>
      <div style={{ position: "absolute", left: 110, top: 150, width: 1500, fontFamily: display, fontWeight: 800, fontStretch: "112%", fontSize: 84, letterSpacing: "-0.035em", lineHeight: 1.05 }}>
        <Words text="Buyers wait. It keeps serving." at={tBuyers} every={5} accent={{ "serving.": C.stop }} />
      </div>
      <div style={{ transform: `translateX(${shake}px)` }}>
        <Track draw={20} x={110} y={420} w={1500} h={420} arms={[
          { key: "b", label: "step-by-step upsell", color: C.plum, weight: 33, state: failing ? "fail" : "open" },
          { key: "a", label: "plan comparison", color: C.accent, weight: 33 },
          { key: "c", label: "two-sentence answer (control)", color: C.ink3, weight: 34 },
        ]} />
      </div>
      {failing && upsell && (
        <div style={{ position: "absolute", left: 1262, top: 478, opacity: interpolate(f, [tTiming + 6, tTiming + 16], [0, 1], clamp), fontFamily: mono, color: C.stop }}>
          <div style={{ fontSize: 18, letterSpacing: "0.12em" }}>TIMEOUTS AND ERRORS</div>
          <div style={{ fontSize: 54, fontWeight: 600, marginTop: 4 }}>{pct(upsell.observed)} <span style={{ fontSize: 22, color: "rgba(255,112,98,0.75)" }}>limit 4.5%</span></div>
          {latency && <div style={{ fontSize: 20, marginTop: 6, color: "rgba(236,240,246,0.7)" }}>mean answer time {(latency.observed / 1000).toFixed(1)} s</div>}
        </div>
      )}
      <div style={{ position: "absolute", left: 110, bottom: 60, fontFamily: mono, fontSize: 15, color: "rgba(236,240,246,0.45)", opacity: interpolate(f, [tTiming, tTiming + 12], [0, 1], clamp) }}>
        Recorded on our self-hosted Flagsmith. The delay was injected through a Flagsmith flag.
      </div>
    </Fill>
  );
};
