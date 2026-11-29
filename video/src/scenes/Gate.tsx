import React from "react";
import { Sequence, interpolate } from "remotion";
import { C, display, mono, sans } from "../theme";
import { Browser, markOf } from "../ui/Footage";
import { clamp, expo } from "../ui/motion";
import { Fill, In, Kicker, LIVE, Lamp, useCue } from "./common";

/** Three keys: the live read, Flagsmith's result, a human with the token. Refusals, then the real approval. */
export const Gate: React.FC = () => {
  const { f, rel } = useCue("gate");
  const keys = [
    { at: rel("live"), name: "Flagr's live read", sub: "finds a winner" },
    { at: rel("own"), name: "Flagsmith's own result", sub: "95% or more" },
    { at: rel("operator"), name: "A human with the operator token", sub: "not an agent" },
  ];
  const tRefused = rel("refused.");
  const tAll = rel("With");
  const tServes = rel("serves");
  const snap = LIVE.gate;
  const cr = snap?.changeRequests.find((c) => c.status === "APPROVED_AND_APPLIED");
  const agentAt = markOf("gate", "gate.agent");
  const approvedAt = markOf("gate", "gate.approved");
  // Two cuts of the real clip: the refused attempts, then the moment the person's approval lands.
  const cut = tAll - 8;
  const lift = interpolate(f, [rel("An") - 10, rel("An") + 10], [0, 1], { ...clamp, easing: expo });
  return (
    <Fill bg={C.bg}>
      <div style={{ position: "absolute", left: 110, top: 70 }}>
        <In at={0}><Kicker dot={C.hold}>Sign-off · shipping takes three keys</Kicker></In>
      </div>
      <div style={{ position: "absolute", left: 110, top: 150 - lift * 40, display: "flex", gap: 22, transform: `scale(${1 - lift * 0.12})`, transformOrigin: "0 0" }}>
        {keys.map((k, i) => {
          const on = f >= k.at + 4;
          const o = interpolate(f, [k.at - 6, k.at + 8], [0, 1], clamp);
          return (
            <div key={i} style={{ width: 520, padding: "24px 26px", border: `1px solid ${on ? C.go : "rgba(236,240,246,0.18)"}`, background: on ? "rgba(70,208,146,0.07)" : "rgba(19,24,33,0.8)", opacity: o }}>
              <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                <Lamp on={on} size={18} />
                <span style={{ fontFamily: mono, fontSize: 16, color: C.ink3, letterSpacing: "0.1em" }}>KEY {i + 1}</span>
              </div>
              <div style={{ marginTop: 12, fontFamily: display, fontWeight: 700, fontSize: 36, letterSpacing: "-0.02em" }}>{k.name}</div>
              <div style={{ marginTop: 4, fontFamily: sans, fontSize: 22, color: C.ink2 }}>{k.sub}</div>
            </div>
          );
        })}
      </div>
      <Sequence from={40} durationInFrames={cut - 40} layout="none">
        <Browser name="gate" url="localhost:4020/app · sign-off" width={1180} left={110} top={380} startFrom={Math.max(0, agentAt - (rel("An") - 30))}
          cams={[{ f: 0, z: 1.55, rect: "slip" }, { f: 120, z: 1.55, rect: "slip" }]} />
      </Sequence>
      <Sequence from={cut} layout="none">
        <Browser name="gate" url="localhost:4020/app · sign-off" width={1180} left={110} top={380} enter={-30} startFrom={Math.max(0, approvedAt - 20)}
          cams={[{ f: 0, z: 1.45, rect: "slip" }, { f: 90, z: 1.3, rect: "signoff" }]} />
      </Sequence>
      <div style={{ position: "absolute", left: 1340, top: 400, width: 480 }}>
        <In at={tRefused - 6}>
          <div style={{ fontFamily: mono, fontSize: 19, lineHeight: 1.7 }}>
            <div><span style={{ color: C.stop }}>403</span> REJECTED_AGENT_SELF_APPROVAL</div>
            <div><span style={{ color: C.stop }}>403</span> REJECTED_OPERATOR_TOKEN</div>
          </div>
        </In>
        {cr && (
          <In at={tAll + 30} style={{ marginTop: 30 }}>
            <div style={{ fontFamily: mono, fontSize: 19 }}><span style={{ color: C.go }}>200</span> APPROVED_AND_APPLIED · {cr.id}</div>
            <div style={{ marginTop: 12, fontFamily: mono, fontSize: 15, lineHeight: 1.45, color: C.ink2, wordBreak: "break-all" }}>$ {cr.command.replace(/environments\/[A-Za-z0-9]+\//, "environments/…/")}</div>
            {cr.execution && <div style={{ marginTop: 8, fontFamily: mono, fontSize: 16, color: C.go }}>exit {cr.execution.exit_code} in {Math.round(cr.execution.duration_ms)} ms</div>}
          </In>
        )}
        {cr && (
          <In at={tServes - 4} style={{ marginTop: 26 }}>
            <div style={{ fontFamily: display, fontWeight: 800, fontSize: 40, letterSpacing: "-0.02em", lineHeight: 1.1 }}>Flagsmith now serves the winner to <span style={{ color: C.go }}>100%</span>.</div>
            <div style={{ marginTop: 8, fontFamily: sans, fontSize: 19, color: C.ink3 }}>Approved by {cr.reviewedBy}, a person, in their own browser.</div>
          </In>
        )}
      </div>
    </Fill>
  );
};
