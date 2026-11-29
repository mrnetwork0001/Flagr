# Flagr: the demo film

A film of about 2:45 for the judges of Toggle Wars, the Flagsmith Experimentation hackathon. It
shows the problem, what Flagr does about it, the product working for real, and how Flagsmith fits.
Made with Remotion 4.0.530, ElevenLabs (voice, music, sound effects) and ffmpeg.

## What is real

- **Every screen in a browser frame** is a recording of the running app at
  https://flagr.mrnetwork.tech (self-hosted open-source Flagsmith 2.295.2 in Docker, models on 0G
  Compute), made by `scripts/capture.mjs` driving headless Chrome at 1600x900, device scale 2, on
  2026-11-29 between 09:25 and 09:55 UTC. The address bar shows where each clip was recorded.
  Nothing in those clips is mocked or replayed.
- **The public site is locked:** traffic, the fault and new rounds need the operator token. So for
  the risky-winner, traffic, fault and approval clips, a person pressed the buttons in their own
  browser while the recorder filmed the same live console updating (`ONLY=obs_round,risky,fault,live,gate`).
- **Every figure on a card** (exposure counts, timeout rates, payment errors, chance to beat control,
  the change-request ids and the CLI commands, the model's words and how long it took) is read from
  `data/live.json`. `capture.mjs` writes that file from the app's own `/api/state` right after
  each clip, so the cards match the footage they sit beside.
- **The autopilot's "wait"** in the reason scene is the model's real answer (claude-sonnet-5.5 on
  0G Compute), quoted from `data/live.json`. In an earlier local recording of the same scenario,
  with one payment failure in thirty instead of one in twenty-five, the model chose to draft the
  rollout and flag the errors to the approver instead. Both are real; the film shows the run it
  recorded. In the live run the model also held a checkout rollout back once because the arm sizes
  did not match the split (sample-ratio p = 0.0056), and drafted it after more traffic.
- **The approval in the gate scene** was made by a person, in their own browser, with the
  operator token. The capture script never holds or sends the token: it only waits for the approval
  to land and films it.
- **The skill scene's terminal lines and token counts** come from
  `skills/flagsmith-experiment-ops/references/demo-run.md`: a recorded run of the skill, and token
  counts read from claude-opus-5's usage report.

What is simulated, and labelled so in the film:

- **The visitors' buying behaviour.** Whether a simulated visitor buys, upgrades or accepts the
  concierge's answer is drawn from fixed odds per arm. Their assignment, exposures, events and
  results are real Flagsmith data, and the concierge answers they get are real model calls.
- **The fault.** The concierge's slowdown is caused deliberately, by turning the
  `flagr_concierge_fault` flag on in Flagsmith. The delay and the resulting timeouts are real.
- **The refresh timeline** in the problem scene is an illustration, and says so.

Logos: Flagsmith's from `docs/static/img` in github.com/Flagsmith/flagsmith, 0G's from
`static/img` in github.com/0glabs/0g-doc, both unaltered. Flagr's mark is redrawn from
`ui/kit.tsx`; its type is the app's own Archivo file, IBM Plex Sans and Plex Mono.

Voice: ElevenLabs "Eric" (eleven_multilingual_v2). Music and sound effects: ElevenLabs Music and
sound generation, prompts in `scripts/music.mjs` and `scripts/sfx.mjs`.

## Build it

The ElevenLabs key is read at runtime from `ELEVENLABS_API_KEY` or `~/.config/elevenlabs/.env`, and
never printed or stored here. The app must be running (`npm run dev` in the repository root) for
the capture.

```bash
cd video
npm install
npm run vo                                  # voice-over, word timings
npm run timing                              # src/timing.json: every word on a frame
npm run music && npm run sfx && npm run timing
ONLY=storefront,risky,live,fault,landing,cli npm run capture   # writes to the local instance
ONLY=gate npm run capture                   # waits for a person to approve in their own browser
npm run encode                              # clips -> public/footage, src/footage.json
node scripts/stills.mjs 150 560 900         # check stills
npm run draft                               # half-scale draft
npm run render4k && npm run finish          # 4K master, audio to -14 LUFS
npm run poster                              # thumbnail
```
