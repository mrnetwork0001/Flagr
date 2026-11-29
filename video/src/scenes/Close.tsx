import React from "react";
import { interpolate } from "remotion";
import { C, display, mono } from "../theme";
import { Track } from "../ui/Track";
import { clamp, expo } from "../ui/motion";
import { Fill, FlagsmithLogo, In, Wordmark, useCue } from "./common";

/** The close: the track resolves to one safe line, the mark, the line, the logos. */
export const Close: React.FC = () => {
  const { f, rel } = useCue("close");
  const mark = interpolate(f, [0, 30], [0, 1], { ...clamp, easing: expo });
  const tStop = rel("Agents");
  const tShip = rel("Humans");
  const tOpen = rel("Open");
  return (
    <Fill bg={C.bg}>
      <div style={{ opacity: 0.35 }}>
        <Track draw={-30} x={0} y={880} w={1920} h={120} labels={false} arms={[
          { key: "a", label: "", color: C.accent, weight: 100 },
          { key: "c", label: "", color: C.ink3, weight: 0, state: "closed" },
        ]} />
      </div>
      <div style={{ position: "absolute", left: 0, right: 0, top: 260, display: "flex", justifyContent: "center" }}>
        <Wordmark size={150} p={mark} />
      </div>
      <div style={{ position: "absolute", left: 0, right: 0, top: 470, textAlign: "center", fontFamily: display, fontWeight: 800, fontStretch: "125%", fontSize: 76, letterSpacing: "-0.035em", lineHeight: 1.1 }}>
        <span style={{ opacity: interpolate(f, [tStop - 2, tStop + 10], [0, 1], clamp), color: "transparent", WebkitTextStroke: "2px #ecf0f6" }}>Agents can stop. </span>
        <span style={{ opacity: interpolate(f, [tShip - 2, tShip + 10], [0, 1], clamp), color: C.accent }}>Humans ship.</span>
      </div>
      <In at={tOpen} style={{ position: "absolute", left: 0, right: 0, top: 640, display: "flex", justifyContent: "center", alignItems: "center", gap: 40 }}>
        <span style={{ fontFamily: mono, fontSize: 22, color: C.ink2 }}>open source, on</span>
        <FlagsmithLogo height={50} />
      </In>
      <In at={tOpen + 14} style={{ position: "absolute", left: 0, right: 0, top: 740, textAlign: "center", fontFamily: mono, fontSize: 24, color: C.ink }}>
        <div style={{ fontSize: 34, color: C.accent }}>flagr.mrnetwork.tech</div>
        <div style={{ marginTop: 8 }}>github.com/mrnetwork0001/Flagr</div>
        <div style={{ marginTop: 10, fontSize: 17, color: C.ink3, letterSpacing: "0.12em" }}>TOGGLE WARS · THE FLAGSMITH EXPERIMENTATION HACKATHON</div>
      </In>
    </Fill>
  );
};
