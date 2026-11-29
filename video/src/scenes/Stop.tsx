import React from "react";
import { Sequence, interpolate } from "remotion";
import { C, display, mono } from "../theme";
import { Browser, markOf } from "../ui/Footage";
import { Words } from "../ui/Words";
import { clamp } from "../ui/motion";
import { Card, Fill, In, Kicker, LIVE, exp, pct, useCue } from "./common";

/** The fault flag turns on, one agent really slows down, and the sentinel ends the test on control. */
export const Stop: React.FC = () => {
  const { f, rel } = useCue("stop");
  const tFlag = rel("flag");
  const tOut = rel("out.");
  const tEnds = rel("ends");
  const tStopping = rel("Stopping");
  const e = exp("fault", "exp_ai_concierge_strategy");
  const t = e?.metrics["Timeouts and errors"]?.find((a) => a.arm === "variant_b_aggressive_upsell");
  const stopCr = LIVE.fault?.changeRequests.find((c) => c.by === "@flagr-sentinel");
  const flagLog = LIVE.fault?.log.find((l) => l.action === "FAULT_FLAG_ENABLED");
  // The click on "Inject a fault" lands on "flag"; the sentinel's stop lands on "ends".
  const clickAt = markOf("fault", "fault.click");
  const doneAt = markOf("fault", "fault.done");
  const start = Math.max(0, clickAt - tFlag + 4);
  // The wave itself runs about a minute and a half: the film jumps from the click to the stop.
  const cut = tEnds - 30;
  const exitBig = tStopping - 10;
  const red = interpolate(f, [tEnds, tEnds + 20], [0, 1], clamp);
  return (
    <Fill bg={C.bg}>
      <div style={{ position: "absolute", inset: 0, background: `radial-gradient(60% 60% at 70% 45%, rgba(255,112,98,${0.18 * red}), transparent 70%)` }} />
      <div style={{ position: "absolute", left: 110, top: 70 }}>
        <In at={0}><Kicker dot={f > tOut ? C.stop : C.hold}>Fault test · exp_ai_concierge_strategy</Kicker></In>
      </div>
      <Sequence from={0} durationInFrames={cut} layout="none">
        <Browser name="fault" url="localhost:4020/app · experiments" width={1280} left={110} top={128} startFrom={start}
          cams={[{ f: 0, z: 1.3, rect: { x: 300, y: 0, w: 1300, h: 140 } }, { f: 60, z: 1 }]} />
      </Sequence>
      <Sequence from={cut} layout="none">
        <Browser name="fault" url="localhost:4020/app · experiments" width={1280} left={110} top={128} startFrom={Math.max(0, doneAt - 40)} enter={-30} exit={exitBig - cut}
          cams={[{ f: 0, z: 1.15, rect: "signoff" }, { f: 60, z: 1.4, rect: "signoff" }]} />
      </Sequence>
      <Card at={tFlag + 6} left={1430} top={150} width={400} accent={C.hold} out={exitBig}>
        <div style={{ fontFamily: mono, fontSize: 15, letterSpacing: "0.1em", color: C.ink3 }}>A REAL FLAGSMITH FLAG</div>
        <div style={{ marginTop: 8, fontFamily: mono, fontSize: 24 }}>flagr_concierge_fault</div>
        <div style={{ marginTop: 6, fontSize: 20, color: C.ink2 }}>{flagLog ? flagLog.details.replace("The fault flag is on in Flagsmith with a value of ", "on, value ").replace(": the upsell agent now waits that many milliseconds before every answer.", " ms of delay") : "on"}</div>
      </Card>
      {t && (
        <Card at={tOut} left={1430} top={360} width={400} accent={C.stop} out={exitBig}>
          <div style={{ fontFamily: mono, fontSize: 15, letterSpacing: "0.1em", color: C.ink3 }}>UPSELL ARM · TIMEOUTS AND ERRORS</div>
          <div style={{ marginTop: 6, fontFamily: mono, fontSize: 56, color: C.stop }}>{pct(t.observed)}</div>
          <div style={{ fontSize: 19, color: C.ink2 }}>against a 4.5% limit, over {t.n} visitors</div>
        </Card>
      )}
      {stopCr && (
        <Card at={tEnds} left={1430} top={600} width={400} accent={C.stop} out={exitBig}>
          <div style={{ fontFamily: mono, fontSize: 15, letterSpacing: "0.1em", color: C.stop }}>ENDED ON CONTROL · {stopCr.id}</div>
          <div style={{ marginTop: 10, fontFamily: mono, fontSize: 15, lineHeight: 1.45, color: C.ink2, wordBreak: "break-all" }}>$ {stopCr.command.replace(/environments\/[A-Za-z0-9]+\//, "environments/…/")}</div>
          {stopCr.execution && <div style={{ marginTop: 8, fontFamily: mono, fontSize: 16, color: C.go }}>exit {stopCr.execution.exit_code} in {Math.round(stopCr.execution.duration_ms)} ms</div>}
        </Card>
      )}
      <div style={{ position: "absolute", left: 110, right: 110, top: 400, textAlign: "center", fontFamily: display, fontWeight: 800, fontStretch: "112%", fontSize: 88, letterSpacing: "-0.035em", lineHeight: 1.05 }}>
        <Words text="Stopping is the one thing an agent may do alone." at={tStopping} every={4} accent={{ "alone.": C.stop }} />
      </div>
    </Fill>
  );
};
