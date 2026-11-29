import React from "react";
import { AbsoluteFill, Audio, Freeze, Sequence, interpolate, staticFile, useCurrentFrame } from "remotion";
import { T, scene, wordAt } from "./timing";
import { C } from "./theme";
import { Captions } from "./ui/Captions";
import { Grain } from "./ui/Grain";
import { clamp } from "./ui/motion";
import { Open } from "./scenes/Open";
import { Problem } from "./scenes/Problem";
import { Turn } from "./scenes/Turn";
import { Flagsmith } from "./scenes/Flagsmith";
import { Storefront } from "./scenes/Storefront";
import { Live } from "./scenes/Live";
import { Stop } from "./scenes/Stop";
import { Reason } from "./scenes/Reason";
import { Gate } from "./scenes/Gate";
import { Skill } from "./scenes/Skill";
import { Close } from "./scenes/Close";

const SCENES: Record<string, React.FC> = {
  open: Open, problem: Problem, turn: Turn, flagsmith: Flagsmith, storefront: Storefront, live: Live,
  stop: Stop, reason: Reason, gate: Gate, skill: Skill, close: Close,
};
const OVERLAP = 12; // frames each scene starts early, to dissolve over the last

/** Each scene eases in (a short rise, un-blur and settle) over the tail of the previous one, holding its first frame. */
const SceneIn: React.FC<{ S: React.FC; first: boolean }> = ({ S, first }) => {
  const f = useCurrentFrame();
  if (first) return <S />;
  const p = interpolate(f, [0, OVERLAP], [0, 1], { ...clamp, easing: (t) => 1 - Math.pow(1 - t, 3) });
  const body = f < OVERLAP ? <Freeze frame={0}><S /></Freeze> : <Sequence from={OVERLAP} layout="none"><S /></Sequence>;
  return <AbsoluteFill style={{ opacity: p, transform: `scale(${1.04 - 0.04 * p})`, filter: p < 1 ? `blur(${(1 - p) * 12}px)` : undefined }}>{body}</AbsoluteFill>;
};

// --- Music, ducked under every spoken line.
const LINES = T.scenes.flatMap((s) => s.lines.map((l) => [l.startFrame, l.words[l.words.length - 1].end] as const));
const DUCK: number[] = (() => {
  const v = new Array<number>(T.totalFrames + 1).fill(0);
  for (let f = 0; f <= T.totalFrames; f++) {
    let d = 0;
    for (const [a, b] of LINES) d = Math.max(d, interpolate(f, [a - 10, a, b, b + 14], [0, 1, 1, 0], clamp));
    v[f] = d;
  }
  return v;
})();
const musicVolume = (f: number) => {
  const end = T.totalFrames;
  const fadeIn = interpolate(f, [0, 20], [0, 1], clamp);
  const fadeOut = interpolate(f, [end - 50, end], [1, 0], clamp);
  return (0.6 - 0.4 * DUCK[Math.min(end, Math.max(0, f))]) * fadeIn * fadeOut;
};

interface Fx { file: string; at: number; vol: number; dur?: number }
function effects(): Fx[] {
  const sc = (id: string) => scene(id).from;
  const w = (id: string, word: string, n = 0) => wordAt(id, word, n);
  const fx: Fx[] = [
    { file: "tick", at: 6, vol: 0.28 }, { file: "tick", at: 36, vol: 0.28 }, { file: "tick", at: 66, vol: 0.28 },
    { file: "switch", at: 20, vol: 0.4 },
    { file: "alarm", at: w("open", "timing") - 2, vol: 0.32 },
    { file: "glitch", at: w("open", "out.") + 4, vol: 0.3 },
    { file: "whoosh", at: sc("problem") - 8, vol: 0.3 },
    ...[0, 5, 10, 15].map((m) => ({ file: "tick", at: w("problem", "five") + m, vol: 0.32 })),
    { file: "glitch", at: w("problem", "Until") + 4, vol: 0.28 },
    { file: "riser", at: sc("turn") - 80, vol: 0.38 },
    { file: "impact", at: w("turn", "Flagr.") - 4, vol: 0.55 },
    { file: "whoosh", at: sc("flagsmith") - 8, vol: 0.3 },
    ...["Multivariate", "Assignment", "Events,", "results.", "self-hosted,", "CLI."].map((x) => ({ file: "pop", at: w("flagsmith", x) - 4, vol: 0.32 })),
    { file: "whoosh", at: sc("storefront") - 8, vol: 0.3 },
    { file: "click", at: w("storefront", "visitor") + 6, vol: 0.4 },
    { file: "typing", at: w("storefront", "concierge") + 4, vol: 0.22 },
    { file: "chime", at: w("storefront", "latency") - 2, vol: 0.28 },
    { file: "whoosh", at: sc("live") - 8, vol: 0.3 },
    { file: "click", at: w("live", "Send") + 6, vol: 0.4 },
    { file: "data", at: w("live", "traffic,") + 10, vol: 0.3 },
    { file: "pop", at: w("live", "Solid") - 4, vol: 0.35 }, { file: "pop", at: w("live", "Hollow") - 4, vol: 0.35 },
    { file: "chime", at: w("live", "match,") - 2, vol: 0.3 },
    { file: "whoosh", at: sc("stop") - 8, vol: 0.3 },
    { file: "click", at: w("stop", "flag") + 4, vol: 0.45 },
    { file: "alarm", at: w("stop", "out.") - 2, vol: 0.35 },
    { file: "switch", at: w("stop", "ends") - 2, vol: 0.5 },
    { file: "stamp", at: w("stop", "control.") - 2, vol: 0.55 },
    { file: "impact", at: w("stop", "Stopping") - 4, vol: 0.3 },
    { file: "swoosh_up", at: sc("reason") - 8, vol: 0.32 },
    { file: "denied", at: w("reason", "wait,") - 2, vol: 0.4 },
    { file: "typing", at: w("reason", "explained") + 2, vol: 0.2 },
    { file: "whoosh", at: sc("gate") - 8, vol: 0.3 },
    ...["live", "own", "operator"].map((x) => ({ file: "key", at: w("gate", x) + 2, vol: 0.45 })),
    { file: "denied", at: w("gate", "refused.") - 4, vol: 0.45 },
    { file: "chime", at: w("gate", "With") + 30, vol: 0.4 },
    { file: "impact", at: w("gate", "serves") - 4, vol: 0.25 },
    { file: "swoosh_up", at: sc("skill") - 8, vol: 0.35 },
    { file: "typing", at: sc("skill") + 10, vol: 0.2 },
    { file: "pop", at: w("skill", "whole") - 2, vol: 0.38 },
    { file: "data", at: w("skill", "six") - 2, vol: 0.32 },
    { file: "whoosh", at: sc("close") - 8, vol: 0.3 },
    { file: "chime", at: w("close", "Flagr.") - 2, vol: 0.45 },
  ];
  return fx.filter((x) => x.at >= 0 && x.at < T.totalFrames);
}

export const Film: React.FC = () => {
  // Captions sit out where big type already carries the words.
  const hideCaptions = (f: number) => {
    const s = T.scenes.find((x) => f >= x.from && f < x.from + x.durationInFrames);
    return !s || ["open", "problem", "turn", "close"].includes(s.id) || (s.id === "stop" && f >= wordAt("stop", "Stopping") - 6);
  };
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      {T.scenes.map((s, i) => {
        const S = SCENES[s.id];
        const from = i === 0 ? s.from : s.from - OVERLAP;
        const dur = s.durationInFrames + (i === 0 ? 0 : OVERLAP);
        return S ? (
          <Sequence key={s.id} from={from} durationInFrames={dur} name={s.id}>
            <SceneIn S={S} first={i === 0} />
          </Sequence>
        ) : null;
      })}
      <Grain opacity={0.06} />
      <Captions hidden={hideCaptions} />
      <Audio src={staticFile("audio/music.mp3")} volume={musicVolume} />
      {T.scenes.flatMap((s) => s.lines).map((l, i) => (
        <Sequence key={`vo${i}`} from={l.startFrame} durationInFrames={l.durationFrames} name={`vo ${l.text.slice(0, 18)}`}>
          <Audio src={staticFile(l.file)} volume={1} />
        </Sequence>
      ))}
      {effects().map((x, i) => (
        <Sequence key={`fx${i}`} from={x.at} durationInFrames={x.dur ?? 150} name={`fx ${x.file}`}>
          <Audio src={staticFile(`audio/sfx/${x.file}.mp3`)} volume={(f) => x.vol * (x.dur ? interpolate(f, [0, 8, x.dur - 20, x.dur], [0, 1, 1, 0], clamp) : 1)} />
        </Sequence>
      ))}
    </AbsoluteFill>
  );
};
