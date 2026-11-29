import React from "react";
import { interpolate } from "remotion";
import { C, mono, sans } from "../theme";
import { Browser } from "../ui/Footage";
import { clamp } from "../ui/motion";
import { Fill, FlagsmithLogo, In, Kicker, LIVE, useCue } from "./common";

/** How Flagsmith fits: each part it plays, named as it is spoken, beside the real CLI reading it. */
export const Flagsmith: React.FC = () => {
  const { f, rel } = useCue("flagsmith");
  const snap = LIVE.live ?? LIVE.storefront;
  const parts = [
    { at: rel("Multivariate"), name: "Multivariate flags + remote config", api: "3 experiment flags, each arm's config is the flag value" },
    { at: rel("Assignment"), name: "Assignment and exposures", api: "getExperimentFlag(), official Node SDK" },
    { at: rel("Events,"), name: "Events and ten metrics", api: "trackEvent(), occurrence, mean, sum, count" },
    { at: rel("results."), name: "Its own results", api: "lift, interval, chance to beat control" },
    { at: rel("self-hosted,"), name: "Self-hosted, open source", api: "Docker, Experimentation enabled" },
    { at: rel("CLI."), name: "Flagsmith CLI v2", api: "every admin action, including ending an experiment" },
  ];
  return (
    <Fill bg={C.bg}>
      <div style={{ position: "absolute", left: 110, top: 86, display: "flex", alignItems: "center", gap: 26 }}>
        <In at={0}><FlagsmithLogo height={46} /></In>
        <In at={8}><Kicker dot={C.flagsmith}>runs the experiment</Kicker></In>
      </div>
      <div style={{ position: "absolute", left: 110, top: 190, width: 720 }}>
        {parts.map((p, i) => {
          const o = interpolate(f, [p.at - 4, p.at + 10], [0, 1], clamp);
          return (
            <div key={i} style={{ opacity: o, transform: `translateX(${(1 - o) * -24}px)`, borderTop: "1px solid rgba(236,240,246,0.14)", padding: "18px 0" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 16, fontFamily: sans, fontSize: 32, fontWeight: 500 }}>
                <span style={{ width: 12, height: 12, borderRadius: 6, background: C.flagsmith, boxShadow: `0 0 10px ${C.flagsmith}` }} />{p.name}
              </div>
              <div style={{ fontFamily: mono, fontSize: 18, color: C.ink3, marginTop: 6, marginLeft: 28 }}>{p.api}</div>
            </div>
          );
        })}
      </div>
      <Browser name="cli" url="localhost:4020/app · the real Flagsmith CLI" width={960} left={880} top={200} startFrom={10}
        cams={[{ f: 0, z: 1 }, { f: 140, z: 1.25, rect: { x: 300, y: 150, w: 1000, h: 600 } }]} />
      {snap && (
        <div style={{ position: "absolute", left: 880, top: 820, fontFamily: mono, fontSize: 19, color: C.ink2, opacity: interpolate(f, [rel("self-hosted,") - 6, rel("self-hosted,") + 10], [0, 1], clamp) }}>
          Flagsmith {snap.flagsmith.version} · @flagsmith/nodejs {snap.flagsmith.sdk} · CLI {snap.flagsmith.cli} · project {snap.flagsmith.project}
        </div>
      )}
    </Fill>
  );
};
