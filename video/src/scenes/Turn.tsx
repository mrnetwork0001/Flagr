import React from "react";
import { interpolate } from "remotion";
import { C, display } from "../theme";
import { clamp, expo } from "../ui/motion";
import { Fill, Wordmark, useCue } from "./common";

/** The turn: the mark draws on, then the line in outline (what an agent may do) and solid (what a person signs). */
export const Turn: React.FC = () => {
  const { f, rel } = useCue("turn");
  const tName = rel("Flagr.");
  const tAgent = rel("An");
  const tOnly = rel("Only");
  const mark = interpolate(f, [tName - 14, tName + 22], [0, 1], { ...clamp, easing: expo });
  const up = interpolate(f, [tAgent - 6, tAgent + 14], [0, 1], { ...clamp, easing: expo });
  const a = interpolate(f, [tAgent, tAgent + 18], [0, 1], { ...clamp, easing: expo });
  const b = interpolate(f, [tOnly, tOnly + 18], [0, 1], { ...clamp, easing: expo });
  const line: React.CSSProperties = { fontFamily: display, fontWeight: 800, fontStretch: "125%", fontSize: 92, letterSpacing: "-0.035em", lineHeight: 1.04 };
  return (
    <Fill bg={C.accentDeep} color="#fff">
      <div style={{ position: "absolute", left: 0, right: 0, top: 360 - up * 190, display: "flex", justifyContent: "center", transform: `scale(${1 - up * 0.32})` }}>
        <Wordmark size={170} p={mark} color="#fff" dot="#ffffff" />
      </div>
      <div style={{ position: "absolute", left: 140, right: 140, top: 470, textAlign: "center" }}>
        <div style={{ ...line, color: "transparent", WebkitTextStroke: "2.5px #ffffff", opacity: a, transform: `translateY(${(1 - a) * 30}px)`, filter: a < 1 ? `blur(${(1 - a) * 8}px)` : undefined }}>An agent can stop your experiment.</div>
        <div style={{ ...line, color: "#fff", marginTop: 18, opacity: b, transform: `translateY(${(1 - b) * 30}px)`, filter: b < 1 ? `blur(${(1 - b) * 8}px)` : undefined }}>Only a human can ship it.</div>
      </div>
    </Fill>
  );
};
