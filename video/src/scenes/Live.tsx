import React from "react";
import { C, mono, sans } from "../theme";
import { Browser, markOf } from "../ui/Footage";
import { Count } from "../ui/Count";
import { Card, Fill, Hollow, In, Kicker, Solid, armName, exp, LIVE, useCue } from "./common";

/** Traffic in, two reads of the same data, and counts that match arm for arm. */
export const Live: React.FC = () => {
  const { rel } = useCue("live");
  const tSend = rel("Send");
  const tMatch = rel("exposure");
  // Counts after both waves, once Flagsmith had recomputed (read right after the gate clip).
  const snap = LIVE.gate ?? LIVE.live;
  const e = exp("gate", "exp_pricing_packaging_engine") ?? exp("live", "exp_pricing_packaging_engine");
  const rows = e?.metrics["Upgrade rate"] ?? [];
  // Show the click, a stretch of the waves, then the results table the camera ends on.
  const clickAt = markOf("live", "live.send1");
  const resultsAt = markOf("live", "live.results");
  return (
    <Fill bg={C.bg}>
      <div style={{ position: "absolute", left: 110, top: 70 }}>
        <In at={0}><Kicker>Experiments · exp_pricing_packaging_engine</Kicker></In>
      </div>
      <Browser name="live" url="localhost:4020/app · experiments" width={1280} left={110} top={128} startFrom={Math.max(0, clickAt - tSend - 8)}
        stopAt={resultsAt + 160}
        cams={[{ f: 0, z: 1.25, rect: { x: 300, y: 0, w: 1300, h: 140 } }, { f: 70, z: 1 }, { f: rel("Solid") - 10, z: 1.3, rect: "results" }, { f: rel("Hollow"), z: 1.4, rect: "results" }]} />
      <div style={{ position: "absolute", left: 1430, top: 150, width: 400 }}>
        <In at={rel("Solid") - 6}>
          <div style={{ display: "flex", alignItems: "center", gap: 14, fontFamily: sans, fontSize: 28 }}><Solid size={20} /> Flagsmith, the record</div>
        </In>
        <In at={rel("Hollow") - 6} style={{ marginTop: 18 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14, fontFamily: sans, fontSize: 28 }}><Hollow size={20} /> Flagr, the live read</div>
        </In>
      </div>
      {snap && (
        <Card at={tSend + 30} left={1430} top={330} width={400} accent={C.accent}>
          <div style={{ fontFamily: mono, fontSize: 15, letterSpacing: "0.1em", color: C.ink3 }}>SENT TO FLAGSMITH THIS ROUND</div>
          <div style={{ marginTop: 8, display: "flex", gap: 26, alignItems: "baseline" }}>
            <div><Count to={snap.totals.exposures} at={tSend + 34} style={{ fontFamily: mono, fontSize: 46 }} /><div style={{ fontSize: 17, color: C.ink3 }}>exposures</div></div>
            <div><Count to={snap.totals.tracked_events} at={tSend + 40} style={{ fontFamily: mono, fontSize: 46 }} /><div style={{ fontSize: 17, color: C.ink3 }}>events</div></div>
          </div>
        </Card>
      )}
      {rows.length > 0 && (
        <Card at={tMatch - 4} left={1430} top={560} width={400} accent={C.go}>
          <div style={{ fontFamily: mono, fontSize: 15, letterSpacing: "0.1em", color: C.ink3 }}>EXPOSURES PER ARM</div>
          {rows.map((r) => (
            <div key={r.arm} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 12, fontFamily: mono, fontSize: 22 }}>
              <span style={{ color: C.ink2 }}>{armName(r.arm)}</span>
              <span><Hollow size={13} /> {r.n} <span style={{ marginLeft: 14 }}><Solid size={13} /> {r.flagsmith?.n ?? "…"}</span></span>
            </div>
          ))}
        </Card>
      )}
    </Fill>
  );
};
