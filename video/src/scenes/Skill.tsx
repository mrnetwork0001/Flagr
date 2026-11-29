import React from "react";
import { interpolate } from "remotion";
import { C, display, mono, sans } from "../theme";
import { Count } from "../ui/Count";
import { clamp, expo } from "../ui/motion";
import { Fill, In, Kicker, useCue } from "./common";

/**
 * The Agent Skill. The terminal lines are from the recorded run in
 * skills/flagsmith-experiment-ops/references/demo-run.md; the token counts are the measured ones
 * in the same file (claude-opus-5's usage report, not bytes divided by four).
 */
const RUN: Array<[string, string]> = [
  ["$ fsx.sh preflight", "warehouse: postgres (connected)"],
  ["$ fsx.sh flag skill_demo_cta \"Start free trial\" bold=… calm=…", "flag skill_demo_cta #7 enabled=true variants: bold#9 calm#10"],
  ["$ fsx.sh metric \"Skill demo signup rate\" skill_demo_signup occurrence up", "created metric m15: occurrence of skill_demo_signup"],
  ["$ fsx.sh experiment skill_demo_cta … bold=33,calm=33 m15:increase,m16:not_increase", "created experiment 6 on skill_demo_cta. NOT started."],
  ["$ fsx.sh start 6", "fsx: this changes what users are served. Ask a human, then pass --approved-by"],
  ["$ fsx.sh results 6 --refresh", "m15: bold lift 157.1% win 99.5%; calm lift -31.8% win 7.6%"],
  ["$ fsx.sh ship 6 calm --approved-by …", "fsx: not shipped: Flagsmith gives calm a 7.6% chance to beat control"],
  ["$ fsx.sh ship 6 bold --approved-by …", "experiment 6 completed: bold is served to 100%"],
];
const SKILL_RUNS = [880, 3481, 5303];
const RAW_RUNS = [14795, 18020, 19159];

export const Skill: React.FC = () => {
  const { f, rel } = useCue("skill");
  const tWhole = rel("whole");
  const tTokens = rel("six");
  const tMeasured = rel("measured");
  const max = 19159;
  const bar = (v: number, at: number) => interpolate(f, [at, at + 30], [0, v / max], { ...clamp, easing: expo });
  return (
    <Fill bg={C.accentDeep} color="#fff">
      <div style={{ position: "absolute", left: 110, top: 80 }}>
        <In at={0}><Kicker color="rgba(255,255,255,0.75)" dot="#fff">Agent Skill · flagsmith-experiment-ops</Kicker></In>
      </div>
      <div style={{ position: "absolute", left: 110, top: 140, width: 980, background: "#0c0f15", border: "1px solid rgba(255,255,255,0.2)", boxShadow: "0 40px 90px rgba(0,0,0,0.4)" }}>
        <div style={{ height: 38, display: "flex", alignItems: "center", gap: 9, padding: "0 16px", borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
          {[0, 1, 2].map((i) => <span key={i} style={{ width: 11, height: 11, borderRadius: 6, background: "rgba(255,255,255,0.18)" }} />)}
          <span style={{ marginLeft: 12, fontFamily: mono, fontSize: 14, color: "rgba(255,255,255,0.5)" }}>recorded run, Flagsmith 2.295.2, CLI 2.0.0</span>
        </div>
        <div style={{ padding: "18px 22px", fontFamily: mono, fontSize: 18, lineHeight: 1.55 }}>
          {RUN.map(([cmd, out], i) => {
            const at = 10 + i * 22;
            const o = interpolate(f, [at, at + 8], [0, 1], clamp);
            const bad = out.startsWith("fsx:");
            return (
              <div key={i} style={{ opacity: o, marginBottom: 8 }}>
                <div style={{ color: "#9fb0ff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{cmd}</div>
                <div style={{ color: bad ? C.hold : "rgba(236,240,246,0.85)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{out}</div>
              </div>
            );
          })}
        </div>
      </div>
      <div style={{ position: "absolute", left: 1150, top: 150, width: 680 }}>
        <In at={tWhole - 4}>
          <div style={{ fontFamily: display, fontWeight: 800, fontStretch: "112%", fontSize: 120, letterSpacing: "-0.04em", lineHeight: 0.95 }}>
            <Count to={13} at={tWhole} dur={24} />
            <span style={{ fontSize: 40, letterSpacing: "-0.02em", marginLeft: 14 }}>commands</span>
          </div>
        </In>
        <In at={tTokens - 4} style={{ marginTop: 18 }}>
          <div style={{ fontFamily: display, fontWeight: 800, fontStretch: "112%", fontSize: 120, letterSpacing: "-0.04em", lineHeight: 0.95 }}>
            <Count to={659} at={tTokens} dur={30} />
            <span style={{ fontSize: 40, letterSpacing: "-0.02em", marginLeft: 14 }}>tokens of output</span>
          </div>
          <div style={{ marginTop: 8, fontFamily: sans, fontSize: 20, color: "rgba(255,255,255,0.75)" }}>counted by the model from its usage report, not estimated</div>
        </In>
        <div style={{ marginTop: 44, opacity: interpolate(f, [tMeasured - 6, tMeasured + 8], [0, 1], clamp) }}>
          <div style={{ fontFamily: mono, fontSize: 16, letterSpacing: "0.1em", color: "rgba(255,255,255,0.75)" }}>COMMAND OUTPUT PER AGENT RUN, TOKENS (CLAUDE-OPUS-5)</div>
          {[...SKILL_RUNS.map((v) => ["with the skill", v, "#ffffff"] as const), ...RAW_RUNS.map((v) => ["raw CLI calls", v, "rgba(255,255,255,0.4)"] as const)].map(([label, v, col], i) => (
            <div key={i} style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 10 }}>
              <span style={{ width: 150, fontFamily: sans, fontSize: 17, color: "rgba(255,255,255,0.8)" }}>{label}</span>
              <div style={{ height: 16, width: 380 * bar(v, tMeasured + i * 5), background: col }} />
              <span style={{ fontFamily: mono, fontSize: 17 }}>{v.toLocaleString("en-US")}</span>
            </div>
          ))}
        </div>
      </div>
    </Fill>
  );
};
