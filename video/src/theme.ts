import { continueRender, delayRender, staticFile } from "remotion";
import { loadFont as loadSans } from "@remotion/google-fonts/IBMPlexSans";
import { loadFont as loadMono } from "@remotion/google-fonts/IBMPlexMono";
import { loadFont as loadSerif } from "@remotion/google-fonts/InstrumentSerif";

/**
 * Flagr's own type: Archivo (the app's variable file, drawn wide for headlines), IBM Plex Sans for
 * text and IBM Plex Mono for figures, as in ui/main.tsx. Instrument Serif italic is the film's
 * one accent word per line.
 */
export const display = "FlagrArchivo";
if (typeof FontFace !== "undefined" && typeof document !== "undefined") {
  const handle = delayRender("Archivo");
  const face = new FontFace(display, `url(${staticFile("fonts/archivo-latin-standard-normal.woff2")}) format("woff2")`, {
    weight: "100 900",
    stretch: "62% 125%",
  });
  face.load().then((f) => { (document.fonts as unknown as { add: (x: FontFace) => void }).add(f); continueRender(handle); }).catch(() => continueRender(handle));
}
export const sans = loadSans("normal", { weights: ["400", "500", "600"], subsets: ["latin"] }).fontFamily;
export const mono = loadMono("normal", { weights: ["400", "500", "600"], subsets: ["latin"] }).fontFamily;
export const serif = loadSerif("italic", { weights: ["400"], subsets: ["latin"] }).fontFamily;

/** Flagr's palette, from ui/index.css (dark theme, plus the light theme's paper and accent). */
export const C = {
  bg: "#0c0f15",
  surface: "#131821",
  sunken: "#080a0f",
  ink: "#ecf0f6",
  ink2: "#b2bccc",
  ink3: "#7c8799",
  rule: "#28303e",
  accent: "#7a94ff",
  accentDeep: "#1c3fe8",
  stop: "#ff7062",
  hold: "#f0b240",
  go: "#46d092",
  plum: "#e87acc",
  paper: "#f2f4f7",
  paperInk: "#0d1321",
  paperMuted: "#3a4456",
  paperRule: "#d0d6df",
  flagsmith: "#7B51FB",
};

export type Tone = "dark" | "light" | "brand";
export const TONE: Record<Tone, { bg: string; ink: string; muted: string; line: string; pill: string }> = {
  dark: { bg: C.bg, ink: C.ink, muted: "rgba(236,240,246,0.58)", line: "rgba(236,240,246,0.14)", pill: "rgba(12,15,21,0.72)" },
  light: { bg: C.paper, ink: C.paperInk, muted: "rgba(13,19,33,0.55)", line: "rgba(13,19,33,0.12)", pill: "rgba(255,255,255,0.86)" },
  brand: { bg: C.accentDeep, ink: "#ffffff", muted: "rgba(255,255,255,0.74)", line: "rgba(255,255,255,0.24)", pill: "rgba(8,20,110,0.5)" },
};

export const SCENE_TONE: Record<string, Tone> = {
  open: "dark", problem: "light", turn: "brand", flagsmith: "dark", storefront: "dark", live: "dark",
  stop: "dark", reason: "light", gate: "dark", skill: "brand", close: "dark",
};
