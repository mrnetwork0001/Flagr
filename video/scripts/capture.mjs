// Records the real Flagr app (local server, real self-hosted Flagsmith, real 0G models) for the film.
//   ONLY=storefront,risky node scripts/capture.mjs   records just those clips (marks/meta are merged)
// Output: .cache/frames/<clip>/ (JPEG screencast + frames.json), .cache/marks.json (event times),
// .cache/meta.json (per clip: element rects in CSS px), stills in public/stills/, and a snapshot of
// the app's live state after each clip in data/live.json (every figure the film quotes).
//
// Writes, all to the local instance: one concierge question and one accepted answer (storefront),
// 360 checkout visitors (risky), 2 x 180 visitors (live), the fault flag on and off with 60
// concierge visitors (fault), two refused approval attempts (gate). The real approval in the gate
// clip is made by a person in their own browser; this script only waits for it and films it.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { launch, sleep } from "./cdp.mjs";

const BASE = process.env.BASE || "http://127.0.0.1:4020";
const HOST = new URL(BASE).host === "127.0.0.1:4020" ? "localhost:4020" : new URL(BASE).host;
const ROOT = resolve(new URL("..", import.meta.url).pathname);
const FRAMES = join(ROOT, ".cache/frames");
const STILLS = join(ROOT, "public/stills");
const LIVE = join(ROOT, "data/live.json");
const SCALE = 2;
const VIEW = { w: 1600, h: 900 };
const ONLY = process.env.ONLY?.split(",");
if (!ONLY) { console.error("Set ONLY=<clip,...>. Each clip writes to the instance, so name the ones to record."); process.exit(1); }
const want = (clip) => ONLY.includes(clip);
mkdirSync(FRAMES, { recursive: true });
mkdirSync(STILLS, { recursive: true });
mkdirSync(join(ROOT, "data"), { recursive: true });

const t0 = Date.now();
const log = (...a) => console.log(`+${((Date.now() - t0) / 1000).toFixed(0)}s`, ...a);
const readJson = (p) => (existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : {});
const marks = readJson(join(ROOT, ".cache/marks.json"));
const meta = readJson(join(ROOT, ".cache/meta.json"));
const live = readJson(LIVE);
const mark = (k) => { marks[k] = Date.now() / 1000; log("mark", k); };
const save = () => {
  writeFileSync(join(ROOT, ".cache/marks.json"), JSON.stringify(marks, null, 1));
  writeFileSync(join(ROOT, ".cache/meta.json"), JSON.stringify(meta, null, 1));
  writeFileSync(LIVE, JSON.stringify(live, null, 1));
};

const state = async () => (await fetch(`${BASE}/api/state`)).json();

/** The figures the film quotes, read from the app's own API right after a clip. */
async function snapshot(clip) {
  const st = await state();
  const pick = (exp) => {
    const rep = st.bayesian_reports.find((r) => r.feature_name === exp.feature_name);
    const off = st.official_results[exp.feature_name];
    return {
      feature: exp.feature_name, title: exp.title, status: exp.status, flagsmithExperiment: exp.flagsmith_experiment_id,
      exposures: rep?.total_exposures ?? 0,
      metrics: Object.fromEntries(exp.metrics.map((m) => [m.label, (rep?.metric_reports[m.id] || []).map((s) => ({
        arm: s.variant_key, n: s.exposures, observed: s.observed_rate_or_mean, chanceLive: s.chance_to_beat_control_pct, breached: s.guardrail_breached,
        flagsmith: off?.metrics?.[m.id]?.find((v) => v.variant_key === s.variant_key) ?? null,
      }))])),
      flagsmithAsOf: off?.as_of ?? null,
    };
  };
  live[clip] = {
    at: new Date().toISOString(),
    flagsmith: { version: st.flagsmith.flagsmith_version, sdk: st.flagsmith.sdk_version, cli: st.flagsmith.cli_version, project: st.flagsmith.project.name, environment: st.flagsmith.environment_name, eventsInWarehouse: st.flagsmith.warehouse?.total_events_received ?? null, eventsRejected: st.flagsmith.events_rejected },
    agents: { model: st.agents.model, provider: st.agents.provider, concierge: st.concierge.model, recent: st.agents.recent.slice(0, 6) },
    totals: st.totals,
    experiments: st.experiments.map(pick),
    changeRequests: st.change_requests.slice(0, 6).map((c) => ({ id: c.id, feature: c.feature_name, title: c.title, status: c.status, by: c.proposed_by, reviewedBy: c.reviewed_by ?? null, command: c.cli_command, justification: c.justification, agent: c.agent ?? null, confirmation: c.flagsmith_confirmation ?? null, execution: c.execution ?? null, createdAt: c.created_at })),
    log: st.audit_log.slice(0, 14).map((a) => ({ at: a.timestamp, actor: a.actor, action: a.action, feature: a.feature_name, details: a.details, command: a.cli_equivalent ?? null })),
  };
  save();
}

// A visible pointer (headless Chrome draws none), a click ring and an eased scroll helper.
const OVERLAY = `(() => {
  window.__ease = (el, prop, to, ms) => new Promise((done) => {
    const from = el[prop]; const start = performance.now();
    const f = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    const step = (now) => { const p = Math.min(1, (now - start) / ms); el[prop] = from + (to - from) * f(p); if (p < 1) requestAnimationFrame(step); else done(el[prop]); };
    requestAnimationFrame(step);
  });
  if (document.getElementById('__cur')) return;
  const s = document.createElement('style');
  s.textContent = 'html{scroll-behavior:auto!important}#__cur{position:fixed;left:-40px;top:-40px;width:20px;height:20px;margin:-10px 0 0 -10px;border-radius:50%;background:rgba(255,255,255,.96);box-shadow:0 0 0 2px rgba(122,148,255,.85),0 4px 16px rgba(0,0,0,.5);z-index:2147483647;pointer-events:none;opacity:0;transition:opacity .3s ease,transform .12s ease-out,left .8s cubic-bezier(.22,1,.36,1),top .8s cubic-bezier(.22,1,.36,1)}#__cur.down{transform:scale(.7)}.__ring{position:fixed;width:48px;height:48px;margin:-24px 0 0 -24px;border-radius:50%;border:2px solid rgba(122,148,255,.95);z-index:2147483646;pointer-events:none;animation:__r .6s ease-out forwards}@keyframes __r{from{transform:scale(.3);opacity:1}to{transform:scale(1.6);opacity:0}}';
  document.head.appendChild(s);
  const c = document.createElement('div'); c.id = '__cur'; document.body.appendChild(c);
})()`;

let b;
const js = (e) => b.js(e);
async function overlay() { await js(OVERLAY); }
async function glide(x, y, settle = 900) {
  await js(`(() => { const k = document.getElementById('__cur'); if (k) { k.style.opacity = '1'; k.style.left = '${x}px'; k.style.top = '${y}px'; } })()`);
  await sleep(820);
  await b.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  await sleep(Math.max(0, settle - 820));
}
async function cursorHide() { await js(`(() => { const k = document.getElementById('__cur'); if (k) k.style.opacity = '0'; })()`); }
async function clickAt(x, y) {
  await js(`(() => { const k = document.getElementById('__cur'); k?.classList.add('down'); const r = document.createElement('div'); r.className = '__ring'; r.style.left = '${x}px'; r.style.top = '${y}px'; document.body.appendChild(r); setTimeout(() => { k?.classList.remove('down'); r.remove(); }, 650); })()`);
  await b.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 });
  await sleep(90);
  await b.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1 });
}
const centerOf = (finder) => js(`(() => { const e = ${finder}; if (!e) return null; const r = e.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
/** Rect in page CSS px of the viewport the footage shows (viewport-relative). */
const rectOf = async (finder) => { const r = await b.rectOf(finder); return r ? { x: r.x, y: r.y, w: r.width, h: r.height } : null; };
const docY = (finder) => js(`(() => { const e = ${finder}; return e ? Math.round(e.getBoundingClientRect().top + scrollY) : null; })()`);
const scrollTo = (y, ms) => js(`window.__ease(document.scrollingElement, 'scrollTop', ${y}, ${ms})`);
const parkMouse = () => b.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: VIEW.w - 4, y: VIEW.h - 4 });
async function press(finder, settle = 700) {
  const p = await centerOf(finder);
  if (!p) throw new Error("press: not found " + finder.slice(0, 90));
  await glide(p.x, p.y, 1000);
  await clickAt(p.x, p.y);
  await sleep(settle);
  return p;
}
async function typeText(text, cps = 18) {
  for (const ch of text) {
    await b.send("Input.insertText", { text: ch });
    await sleep(1000 / cps + Math.random() * 25);
  }
}
const byText = (sel, text) => `[...document.querySelectorAll(${JSON.stringify(sel)})].find((e) => e.textContent.trim().replace(/\\s+/g, ' ').startsWith(${JSON.stringify(text)}))`;
const heading = (text) => byText("h1,h2,h3", text);
const section = (h) => `((${heading(h)})?.closest('section') || (${heading(h)})?.parentElement?.parentElement)`;
async function waitFor(cond, ms = 30000, what = cond) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await js(`!!(${cond})`).catch(() => false)) return true; await sleep(400); }
  throw new Error("timed out waiting for " + String(what).slice(0, 120));
}
async function waitState(test, ms, what) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (test(await state())) return true; await sleep(1000); }
  throw new Error("timed out waiting for " + what);
}

let stopRec = null;
async function rec(name) {
  const dir = join(FRAMES, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  stopRec = await b.screencast(dir);
  if (meta[name]) meta[name].rects = {};
  mark(`${name}:start`);
}
async function endRec(name) {
  if (!stopRec) return;
  mark(`${name}:end`);
  const frames = await stopRec();
  stopRec = null;
  const span = frames.length > 1 ? frames[frames.length - 1].t - frames[0].t : 0;
  log(`${name}: ${frames.length} frames over ${span.toFixed(1)}s`);
}
function setMeta(clip, data) {
  const prev = meta[clip] || {};
  meta[clip] = { deviceScale: SCALE, viewport: VIEW, ...prev, ...data, rects: { ...(prev.rects || {}), ...(data.rects || {}) } };
}
async function still(name, finder) { await b.shot(join(STILLS, `${name}.png`), finder); log("still", name); }

async function open(route, settle = 5000) {
  await b.goto(BASE + route, settle);
  await overlay();
  await parkMouse();
  await js(`window.scrollTo(0, 0)`);
}
const tab = (feature) => byText("button", feature);

// ---------------------------------------------------------------- clips
const CLIPS = {};

/** The landing page: the live signal board and the latest model decision. */
CLIPS.landing = async () => {
  await open("/", 6000);
  setMeta("landing", { url: HOST, rects: {
    hero: await rectOf(`document.querySelector('h1')`),
    board: await rectOf(`document.querySelector('svg[role=img]')?.closest('.border')`),
  } });
  await rec("landing");
  await sleep(3500);
  mark("landing.board");
  for (const f of ["pricing_packaging_engine", "ai_concierge_strategy", "checkout_architecture"]) {
    await press(byText("button", f), 2600);
  }
  await cursorHide();
  const stripY = await docY(byText("dt", "Exposures sent"));
  if (stripY) { await scrollTo(stripY - 420, 2200); }
  await sleep(1200);
  setMeta("landing", { rects: { decision: await rectOf(`(${byText("span", "Latest decision")})?.closest('div')`), strip: await rectOf(`(${byText("dt", "Exposures sent")})?.closest('dl')`) } });
  mark("landing.decision");
  await sleep(4500);
  await endRec("landing");
  await still("landing");
};

/** The storefront: a visitor's arms from Flagsmith, then a real question to the live concierge. */
CLIPS.storefront = async () => {
  await open("/app?tab=storefront", 6000);
  setMeta("storefront", { url: HOST + "/app · storefront" });
  await rec("storefront");
  await sleep(1800);
  mark("storefront.visitor");
  await press(byText("button", "Elena Rostova"), 2600);
  setMeta("storefront", { rects: {
    visitors: await rectOf(`(${byText("button", "Elena Rostova")}).parentElement`),
    checkout: await rectOf(section("Checkout")),
    concierge: await rectOf(section("AI concierge")),
  } });
  const input = `document.getElementById('question')`;
  await press(input, 300);
  await js(`(() => { const el = ${input}; const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(el, ''); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  mark("storefront.type");
  await typeText("We are 40 engineers and need an uptime guarantee. What fits?");
  await sleep(500);
  mark("storefront.ask");
  await press(byText("button", "Ask the concierge"), 200);
  await waitFor(`document.querySelector('.whitespace-pre-wrap') || /No answer in time|model call failed/.test(document.body.innerText)`, 40000, "concierge answer");
  mark("storefront.answer");
  await sleep(3200);
  await press(byText("button", "Accept the recommendation"), 2600);
  mark("storefront.accept");
  await cursorHide();
  await sleep(2000);
  await endRec("storefront");
  await still("storefront");
};

/** A winner the statistics clear but the autopilot's model holds back. */
CLIPS.risky = async () => {
  await open("/app", 6000);
  setMeta("risky", { url: HOST + "/app · experiments" });
  const before = (await state()).agents.recent.length;
  await rec("risky");
  await sleep(1500);
  mark("risky.click");
  await press(byText("button", "Send a risky winner"), 500);
  await cursorHide();
  await waitState((st) => st.agents.recent.length > before && st.agents.recent.some((v) => v.role === "autopilot"), 120000, "the autopilot's decision");
  mark("risky.decided");
  await sleep(1500);
  setMeta("risky", { rects: {
    log: await rectOf(`(${heading("Decision log")})?.parentElement?.parentElement`),
    notice: await rectOf(`document.querySelector('[role=status]')`),
    results: await rectOf(section("Results")),
  } });
  await sleep(4000);
  await endRec("risky");
  await still("risky");
};

/** Traffic in, both reads side by side, the autopilot's draft with Flagsmith checking it. */
CLIPS.live = async () => {
  await open("/app", 6000);
  await press(tab("exp_pricing_packaging_engine"), 300);
  await parkMouse();
  setMeta("live", { url: HOST + "/app · experiments" });
  await rec("live");
  await sleep(1500);
  mark("live.send1");
  await press(byText("button", "Send 180 visitors"), 300);
  await cursorHide();
  await waitFor(`!/Sending…/.test(document.body.innerText)`, 240000, "first wave");
  mark("live.sent1");
  await sleep(1500);
  mark("live.send2");
  await press(byText("button", "Send 180 visitors"), 300);
  await cursorHide();
  await waitFor(`!/Sending…/.test(document.body.innerText)`, 240000, "second wave");
  mark("live.sent2");
  await sleep(6000);
  const resultsY = await docY(heading("Results"));
  if (resultsY) await scrollTo(resultsY - 90, 2200);
  await sleep(800);
  setMeta("live", { rects: {
    traffic: await rectOf(section("Traffic")),
    results: await rectOf(section("Results")),
    signoff: await rectOf(`(${heading("Sign-off")})?.parentElement?.parentElement`),
  } });
  mark("live.results");
  await sleep(6000);
  await endRec("live");
  await still("live");
};

/** The fault flag: one agent slows down for real, the sentinel ends the experiment on control. */
CLIPS.fault = async () => {
  await open("/app", 6000);
  await press(tab("exp_ai_concierge_strategy"), 300);
  await parkMouse();
  setMeta("fault", { url: HOST + "/app · experiments" });
  await rec("fault");
  await sleep(1500);
  mark("fault.click");
  await press(byText("button", "Inject a fault"), 400);
  await cursorHide();
  await waitFor(`!/Fault flag on, calling the model/.test(document.body.innerText)`, 300000, "fault test");
  mark("fault.done");
  await sleep(1500);
  setMeta("fault", { rects: {
    tabs: await rectOf(`(${tab("exp_ai_concierge_strategy")})?.parentElement`),
    signoff: await rectOf(`(${heading("Sign-off")})?.parentElement?.parentElement`),
    log: await rectOf(`(${heading("Decision log")})?.parentElement?.parentElement`),
    notice: await rectOf(`document.querySelector('[role=status]')`),
  } });
  await sleep(6000);
  await endRec("fault");
  await still("fault");
};

/** The read-only Flagsmith CLI: a real read, then a write refused before it reaches the CLI. */
CLIPS.cli = async () => {
  await open("/app?tab=cli", 5000);
  setMeta("cli", { url: HOST + "/app · flagsmith cli" });
  await rec("cli");
  await sleep(1500);
  const presets = await js(`[...document.querySelectorAll('button')].map((b) => b.textContent.trim()).filter(Boolean)`);
  log("cli buttons:", presets.join(" | ").slice(0, 400));
  const read = presets.find((t) => /Flags in this environment/i.test(t)) || presets.find((t) => /^Flags/i.test(t));
  if (read) { mark("cli.read"); await press(byText("button", read), 3500); }
  const write = presets.find((t) => /^A write/i.test(t));
  if (write) { mark("cli.write"); await press(byText("button", write), 3000); }
  await cursorHide();
  await sleep(2500);
  await endRec("cli");
  await still("cli");
};

/**
 * The gate: two refused attempts, then a person approves in their own browser. This clip only
 * waits for that approval (it never holds or sends the operator token) and films the result.
 */
CLIPS.gate = async () => {
  let cr = null;
  for (const end = Date.now() + 600_000; !cr && Date.now() < end; await sleep(3000)) {
    const st0 = await state();
    cr = st0.change_requests.find((c) => c.status === "PENDING_HUMAN_APPROVAL" && c.flagsmith_confirmation?.status === "CONFIRMED") ?? null;
  }
  if (!cr) throw new Error("no rollout that Flagsmith has confirmed is waiting for a human");
  await open("/app", 6000);
  await press(tab(cr.feature_name), 400);
  await parkMouse();
  setMeta("gate", { url: HOST + "/app · sign-off", cr: cr.id, feature: cr.feature_name });
  await rec("gate");
  await sleep(1500);
  const slip = `(${byText("span", cr.id)})?.closest('article, li, section, div.border')`;
  setMeta("gate", { rects: { slip: await rectOf(slip), signoff: await rectOf(`(${heading("Sign-off")})?.parentElement?.parentElement`) } });
  mark("gate.agent");
  await press(byText("button", "as the agent"), 2600);
  mark("gate.notoken");
  await press(byText("button", "as a human, no token"), 2600);
  await cursorHide();
  mark("gate.waiting");
  say(`STEP 5: on the ${cr.feature_name} tab, approve ${cr.id} with the operator token`);
  await waitState((st) => st.change_requests.some((c) => c.id === cr.id && c.status === "APPROVED_AND_APPLIED"), 1_200_000, `approval of ${cr.id}`);
  mark("gate.approved");
  await sleep(1500);
  setMeta("gate", { rects: { slip: await rectOf(slip), notice: await rectOf(`document.querySelector('[role=status]')`) } });
  await sleep(5500);
  await endRec("gate");
  await still("gate");
};

// ------------------------------------------------- observer clips (a person presses, we film)
// On the public site the actions below need the operator token, which only a person holds. These
// clips film the live console while that person presses the buttons in their own browser; each
// waits (up to 15 minutes) for the action to land in the app's state.
const say = (msg) => console.log(`>>> ${msg}`);
const expIds = async () => (await state()).experiments.map((e) => e.flagsmith_experiment_id).join(",");

CLIPS.obs_round = async () => {
  const before = await expIds();
  say("STEP 1: in your browser press 'New round', then 'Start a new round' (enter the token if asked)");
  const end = Date.now() + 900_000;
  while (Date.now() < end && (await expIds()) === before) await sleep(1500);
  say("new round started");
};

CLIPS.risky = async () => {
  await open("/app", 6000);
  await press(tab("exp_checkout_architecture"), 300);
  await cursorHide();
  setMeta("risky", { url: HOST + "/app · experiments" });
  const before = (await state()).agents.recent.length;
  await rec("risky");
  mark("risky.click");
  say("STEP 2: press 'Send a risky winner' (checkout tab is fine)");
  await waitState((st) => st.agents.recent.length > before && st.agents.recent.some((v) => v.role === "autopilot"), 900_000, "the autopilot's decision");
  mark("risky.decided");
  const v = (await state()).agents.recent.find((x) => x.role === "autopilot");
  say(`autopilot decided: ${v?.decision}`);
  await sleep(2500);
  setMeta("risky", { rects: {
    log: await rectOf(`(${heading("Decision log")})?.parentElement?.parentElement`),
    results: await rectOf(section("Results")),
  } });
  await sleep(4000);
  await endRec("risky");
};

CLIPS.fault = async () => {
  await open("/app", 6000);
  await press(tab("exp_ai_concierge_strategy"), 300);
  await cursorHide();
  setMeta("fault", { url: HOST + "/app · experiments" });
  await rec("fault");
  mark("fault.click");
  say("STEP 3: press 'Inject a fault' (it runs about two minutes)");
  await waitState((st) => st.audit_log.some((a) => a.action === "FAULT_FLAG_ENABLED" && Date.parse(a.timestamp) > marks["fault:start"] * 1000 - 2000), 900_000, "the fault flag");
  mark("fault.on");
  await waitState((st) => st.experiments.find((e) => e.feature_name === "exp_ai_concierge_strategy")?.status !== "RUNNING", 600_000, "the sentinel's stop");
  await sleep(2500);
  mark("fault.done");
  say("fault test done");
  setMeta("fault", { rects: {
    signoff: await rectOf(`(${heading("Sign-off")})?.parentElement?.parentElement`),
    log: await rectOf(`(${heading("Decision log")})?.parentElement?.parentElement`),
  } });
  await sleep(6000);
  await endRec("fault");
};

CLIPS.live = async () => {
  await open("/app", 6000);
  await press(tab("exp_pricing_packaging_engine"), 300);
  await cursorHide();
  setMeta("live", { url: HOST + "/app · experiments" });
  const n0 = (await state()).totals.exposures;
  await rec("live");
  mark("live.send1");
  say("STEP 4: press 'Send 180 visitors', wait for it to finish, then press it once more");
  await waitState((st) => st.totals.exposures > n0, 900_000, "first wave");
  const n1 = (await state()).totals.exposures;
  mark("live.sent1");
  await waitState((st) => st.totals.exposures > n1, 900_000, "second wave");
  mark("live.sent2");
  say("both waves in");
  await sleep(6000);
  const resultsY = await docY(heading("Results"));
  if (resultsY) await scrollTo(resultsY - 90, 2200);
  await sleep(800);
  setMeta("live", { rects: {
    traffic: await rectOf(section("Traffic")),
    results: await rectOf(section("Results")),
    signoff: await rectOf(`(${heading("Sign-off")})?.parentElement?.parentElement`),
  } });
  mark("live.results");
  await sleep(6000);
  await endRec("live");
};

// ---------------------------------------------------------------- run
const order = ONLY.filter((c) => CLIPS[c]);
b = await launch({ width: VIEW.w, height: VIEW.h, extraArgs: [`--force-device-scale-factor=${SCALE}`] });
await b.send("Emulation.setDeviceMetricsOverride", { width: VIEW.w, height: VIEW.h, deviceScaleFactor: SCALE, mobile: false });
const hardStop = setTimeout(() => { log("HARD TIMEOUT"); b.close(); process.exit(2); }, 2_700_000);
try {
  await b.goto(BASE + "/?theme=dark", 2500);
  for (const name of order) {
    log("clip", name);
    try { await CLIPS[name](); await snapshot(name); } catch (e) { log(`CLIP ${name} FAILED`, e.message); if (stopRec) await endRec(name); }
    save();
  }
} finally {
  save();
  if (b.consoleLines.length) log("console:", b.consoleLines.slice(0, 12).join("\n"));
  clearTimeout(hardStop);
  b.close();
}
