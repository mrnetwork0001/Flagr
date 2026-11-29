import React from "react";
import { C, mono } from "../theme";
import { Sequence } from "remotion";
import { Browser, Cam, markOf } from "../ui/Footage";
import { Card, Fill, In, Kicker, useCue } from "./common";

/** The app under test: a visitor's arms from the SDK, then a real question to the live concierge. */
export const Storefront: React.FC = () => {
  const { rel } = useCue("storefront");
  const tVisitor = rel("visitor");
  const tTime = rel("time");
  // Three shots of one real session: the click on a visitor, the question being typed and sent,
  // then the answer arriving. Only the model's wait between the last two is skipped.
  const visitorAt = markOf("storefront", "storefront.visitor");
  const askAt = markOf("storefront", "storefront.ask");
  const answerAt = markOf("storefront", "storefront.answer");
  const cutB = 230;
  const cutC = 330;
  const frame = (from: number, dur: number | undefined, startFrom: number, cams: Cam[]) => (
    <Sequence from={from} durationInFrames={dur} layout="none">
      <Browser name="storefront" url="storefront" width={1360} left={110} top={128} startFrom={Math.max(0, startFrom)} enter={from === 0 ? 0 : -30} cams={cams} />
    </Sequence>
  );
  return (
    <Fill bg={C.bg}>
      <div style={{ position: "absolute", left: 110, top: 70 }}>
        <In at={0}><Kicker>The app under test · storefront</Kicker></In>
      </div>
      {frame(0, cutB, visitorAt - tVisitor, [{ f: 0, z: 1 }, { f: tVisitor + 10, z: 1.35, rect: "visitors" }])}
      {frame(cutB, cutC - cutB, askAt - (cutC - cutB) + 6, [{ f: 0, z: 1.55, rect: "concierge" }])}
      {frame(cutC, undefined, answerAt - (tTime + 20 - cutC), [{ f: 0, z: 1.55, rect: "concierge" }])}
      <Card at={rel("identity,") - 4} left={1500} top={170} width={330}>
        <div style={{ fontFamily: mono, fontSize: 15, letterSpacing: "0.1em", color: C.ink3 }}>EVERY VISITOR</div>
        <div style={{ marginTop: 8, fontSize: 25, lineHeight: 1.3 }}>a real Flagsmith identity, its arm from <span style={{ fontFamily: mono, color: C.accent }}>getExperimentFlag()</span></div>
      </Card>
      <Card at={rel("prompt,") - 4} left={1500} top={420} width={330} accent={C.plum}>
        <div style={{ fontFamily: mono, fontSize: 15, letterSpacing: "0.1em", color: C.ink3 }}>THE FLAG PICKS THE PROMPT</div>
        <div style={{ marginTop: 8, fontSize: 25, lineHeight: 1.3 }}>two sentences, a plan comparison, or a step-by-step upsell</div>
      </Card>
      <Card at={tTime - 4} left={1500} top={670} width={330} accent={C.go}>
        <div style={{ fontFamily: mono, fontSize: 15, letterSpacing: "0.1em", color: C.ink3 }}>RESPONSE_LATENCY_MS</div>
        <div style={{ marginTop: 8, fontSize: 25, lineHeight: 1.3 }}>the measured time of the real model call, sent with <span style={{ fontFamily: mono, color: C.accent }}>trackEvent()</span></div>
      </Card>
    </Fill>
  );
};
