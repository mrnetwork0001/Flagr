import React from "react";
import { interpolate } from "remotion";
import { C, display, mono, sans } from "../theme";
import { Browser, markOf } from "../ui/Footage";
import { Words } from "../ui/Words";
import { clamp, expo } from "../ui/motion";
import { Fill, In, Kicker, LIVE, ZeroGLogo, exp, pct, useCue } from "./common";

/** The agents are models inside coded limits: the autopilot's real "wait", in its own words. */
export const Reason: React.FC = () => {
  const { f, rel } = useCue("reason");
  const tShown = rel("Shown");
  const tWait = rel("wait,");
  const tWhy = rel("explained");
  const tCrossed = rel("crossed");
  const snap = LIVE.risky;
  const verdict = snap?.agents.recent.find((v) => v.role === "autopilot" && v.decision === "wait") ?? snap?.agents.recent.find((v) => v.role === "autopilot");
  const e = exp("risky", "exp_checkout_architecture");
  const errs = e?.metrics["Payment errors"]?.find((a) => a.arm === "variant_a_ai_drawer");
  const errCtl = e?.metrics["Payment errors"]?.find((a) => a.arm.startsWith("control"));
  const buy = e?.metrics["Purchase rate"]?.find((a) => a.arm === "variant_a_ai_drawer");
  const decidedAt = markOf("risky", "risky.decided");
  const q = interpolate(f, [tWhy - 4, tWhy + 16], [0, 1], { ...clamp, easing: expo });
  const quote = verdict?.rationale ?? "";
  const shownChars = Math.round(quote.length * interpolate(f, [tWhy, tWhy + 110], [0, 1], clamp));
  return (
    <Fill bg={C.paper} color={C.paperInk}>
      <div style={{ position: "absolute", left: 110, top: 80, display: "flex", alignItems: "center", gap: 22 }}>
        <In at={0}><Kicker color="rgba(13,19,33,0.6)" dot={C.accentDeep}>Both agents reason with a model on</Kicker></In>
        <In at={rel("0G") - 4}><ZeroGLogo height={46} light /></In>
        <In at={rel("0G") + 4}><span style={{ fontFamily: mono, fontSize: 18, color: C.paperMuted }}>{snap?.agents.model ?? ""} · inside limits written in code</span></In>
      </div>
      <div style={{ position: "absolute", left: 110, top: 150 }}>
        <Browser name="risky" url="localhost:4020/app · decision log" width={960} left={0} top={0} light startFrom={Math.max(0, decidedAt - tWait - 10)}
          cams={[{ f: 0, z: 1 }, { f: tShown, z: 1.2, rect: "results" }, { f: tWait - 6, z: 1.75, rect: "log" }]} />
      </div>
      {buy && errs && (
        <div style={{ position: "absolute", left: 1120, top: 170, width: 690, opacity: interpolate(f, [tShown - 4, tShown + 12], [0, 1], clamp) }}>
          <div style={{ fontFamily: mono, fontSize: 16, letterSpacing: "0.1em", color: C.paperMuted }}>THE WINNER THE STATISTICS CLEARED</div>
          <div style={{ display: "flex", gap: 46, marginTop: 10 }}>
            <div><div style={{ fontFamily: display, fontWeight: 800, fontSize: 64, letterSpacing: "-0.03em" }}>{pct(buy.chanceLive)}</div><div style={{ fontSize: 19, color: C.paperMuted }}>chance to beat control</div></div>
            <div style={{ opacity: interpolate(f, [rel("payment") - 4, rel("payment") + 10], [0, 1], clamp) }}>
              <div style={{ fontFamily: display, fontWeight: 800, fontSize: 64, letterSpacing: "-0.03em", color: "#c8261c" }}>{pct(errs.observed, 2)}</div>
              <div style={{ fontSize: 19, color: C.paperMuted }}>payment errors, control {pct(errCtl?.observed ?? 0, 2)}</div>
            </div>
          </div>
        </div>
      )}
      {verdict && (
        <div style={{ position: "absolute", left: 1120, top: 400, width: 690, opacity: q, transform: `translateY(${(1 - q) * 20}px)` }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <span style={{ fontFamily: mono, fontSize: 18 }}>@flagr-autopilot</span>
            <span style={{ fontFamily: mono, fontSize: 17, letterSpacing: "0.12em", padding: "3px 10px", border: `2px solid ${C.hold}`, color: "#a86200", textTransform: "uppercase" }}>{verdict.decision ?? "no answer"}</span>
          </div>
          <div style={{ marginTop: 14, borderLeft: `4px solid ${C.paperInk}`, paddingLeft: 20, fontFamily: sans, fontSize: 25, lineHeight: 1.42 }}>
            &ldquo;{quote.slice(0, shownChars)}&rdquo;
          </div>
          <div style={{ marginTop: 10, fontFamily: mono, fontSize: 16, color: C.paperMuted }}>{verdict.model}, decided in {(verdict.latency_ms / 1000).toFixed(1)} s</div>
        </div>
      )}
      <div style={{ position: "absolute", left: 1120, top: 830, width: 700, fontFamily: display, fontWeight: 800, fontStretch: "112%", fontSize: 44, letterSpacing: "-0.03em", lineHeight: 1.1 }}>
        <Words text="A crossed limit stops it anyway." at={tCrossed} every={4} accent={{ "anyway.": C.accentDeep }} />
      </div>
    </Fill>
  );
};
